import { addDaysToYmd } from "../dates";
import { headOf } from "./accepted-roadmap";
import { APP_CALL_TIMEOUT_MS, coachConfigForApp, coachConfigForProposal } from "./app-config";
import { CoachConfigError } from "./config";
import { storedLedger, type CoachStore } from "./coach-store";
import { isRunId } from "./ids";
import { askCoach, CoachProviderError, type AzureConfig, type ProviderDeps, type SpendLedger } from "./provider";
import { applyReply, basisOf, MAX_REPLY_CHARS, NOT_HELD, readReply } from "./reply";
import type { ReplyStore, StoredSeasonProposal, StoredWeekProposal } from "./reply-store";
import { previewRecordOf, readingLines, type PreviewRecord } from "./reply-view";
import { reviseFromProposal, stateWith } from "./season-proposal";
import { sharedSeedCatalog } from "./seed-catalog";
import { layoutFits, weekBasisOf } from "./week-layout";
import { MIN_PROPOSAL_MS, REQUEST_BUDGET_MS } from "./write-note-request";
import type { DayLabel } from "@/components/coach/coach-view";
import type { Ask } from "./week-run";

export type ReplyRequest = { status: number; body: { kind: string; [key: string]: unknown } };

export type ReplyDeps = {
  /** The coach's state and spend, read for the athlete the request is for. */
  store: CoachStore;
  replies: ReplyStore;
  /** The athlete's own export, read with their own client. */
  readExport: () => Promise<{ ok: true; payload: Record<string, unknown> } | { ok: false }>;
  env: Record<string, string | undefined>;
  /** The athlete's own date format, for the words kept of what a change says. */
  day: DayLabel;
  ask?: (config: AzureConfig, call: Parameters<Ask>[0], deps: ProviderDeps) => ReturnType<Ask>;
};

/** The id of a question, as the page names them: q0, q1, … with no leading zero. */
const QUESTION = /^q(0|[1-9]\d?)$/;
const reply = (status: number, kind: string, more: Record<string, unknown> = {}): ReplyRequest => ({ status, body: { kind, ...more } });

/** What the model is given of a reply: a short answer, not a plan, so the lighter setting of the routine tier. */
const replyConfig = (env: ReplyDeps["env"]): AzureConfig => ({ ...coachConfigForApp(env), maxOutputTokens: 6000, reasoningEffort: "medium" });

/**
 * Reads what the athlete wrote to the coach, works out what it comes to and keeps both for the page to show. Nothing is changed in the athlete's plan: a change is applied only when they say so.
 * The browser is told what happened and which proposal was made, never what was said or what was read of it, which the page reads from where it is kept.
 */
export async function tellRequest(deps: ReplyDeps, body: unknown): Promise<ReplyRequest> {
  const started = Date.now();
  const input = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
  const said = typeof input["text"] === "string" ? input["text"].trim() : "";
  if (said === "" || said.length > MAX_REPLY_CHARS) return reply(400, "invalid");
  const noteId = isRunId(input["noteId"]) ? input["noteId"] : null;
  const questionId = typeof input["questionId"] === "string" && QUESTION.test(input["questionId"]) ? input["questionId"] : null;

  const state = await deps.store.state();
  if (!state) return reply(404, "no_coach");
  if (!state.shared) return reply(200, "stopped", { reason: "not_shared" });
  let config: AzureConfig;
  try {
    config = replyConfig(deps.env);
  } catch (error) {
    if (error instanceof CoachConfigError) return reply(503, "not_set_up");
    throw error;
  }

  // The question an answer answers is the one the coach asked, as it was kept: what the browser says it was is not taken.
  let quote: string | null = null;
  if (noteId && questionId) {
    const kept = (await deps.store.notes(8)).find((run) => run.id === noteId);
    quote = kept?.note.questions[Number(questionId.slice(1))] ?? null;
  }
  const answers = quote ? { noteId, questionId } : { noteId: null, questionId: null };

  const exported = await deps.readExport();
  if (!exported.ok) return reply(503, "failed", { code: "export" });

  // What the model costs is counted as it is billed, and not from what comes back: a reply that was paid for and then refused has a cost and no result.
  let billed = 0;
  const ledger: SpendLedger = { ...storedLedger(deps.store), addUsd: async (_day, amount) => { billed += amount; } };
  const ask: Ask = (call) => (deps.ask ?? askCoach)(config, call, { ledger });
  // Drawing the season again is the long call, as a change the coach proposes in a note is: it has the time the request has left, is asked once, and is not asked for when too little is left.
  const askRedraw: Ask = async (call) => {
    const left = REQUEST_BUDGET_MS - (Date.now() - started);
    if (left < MIN_PROPOSAL_MS) throw new CoachProviderError("timeout", "Too little of the request is left to draw the season again.");
    return (deps.ask ?? askCoach)(coachConfigForProposal(deps.env, Math.min(APP_CALL_TIMEOUT_MS, left)), call, { ledger });
  };
  // Whatever goes wrong in the reading, what the model was billed is kept: a reply paid for and then lost to an error has a cost and no result.
  let read: Awaited<ReturnType<typeof readReply>>;
  try {
    read = await readReply({ raw: exported.payload, state, said, answering: quote, ask, askRedraw });
  } catch {
    await deps.replies.keepCost(billed).catch(() => undefined);
    return reply(200, "failed", { code: "error" });
  }
  if (read.status === "stopped") return reply(200, "stopped", { reason: read.reason });
  if (read.status === "failed") {
    await deps.replies.keepCost(Math.max(read.costUsd, billed)).catch(() => undefined);
    return reply(200, "failed", { code: read.code });
  }

  const { considered, unclear } = read;
  // The second call is counted even when nothing came of it, so that what was billed is what is kept.
  const costUsd = Math.max(read.costUsd, billed);
  const kept = { text: said, ...answers, quote, costUsd };
  try {
    if (considered.effect === "none") {
      await deps.replies.keep({ ...kept, reading: "nothing", lines: readingLines(considered, unclear, deps.day) });
      return reply(200, "nothing");
    }
    const preview: PreviewRecord = previewRecordOf(considered, unclear, deps.day);
    const { proposalId } = await deps.replies.keep({ ...kept, reading: "proposal", basis: considered.basis, tells: considered.taken, preview, ...(read.redraw ? { redraw: read.redraw } : {}) });
    return reply(200, "previewed", { proposalId });
  } catch {
    await deps.replies.keepCost(costUsd).catch(() => undefined);
    return reply(503, "failed", { code: "not_kept" });
  }
}

/**
 * Applies a proposal the athlete was shown. What it comes to is worked out again from the state as it is now, and it is kept only if that is what they were shown and the state has not changed
 * since it was read: otherwise it is stale and nothing is kept. The intake and the season are kept together or not at all.
 */
/** `today` is the athlete's own day, which a change to the season is held against: once its first week is over it is not one to apply. */
export async function applyRequest(deps: Pick<ReplyDeps, "store" | "replies" | "readExport"> & { today?: string }, body: unknown): Promise<ReplyRequest> {
  const id = typeof body === "object" && body !== null ? (body as Record<string, unknown>)["proposalId"] : undefined;
  if (!isRunId(id)) return reply(400, "invalid");
  const season = await deps.replies.seasonProposal(id);
  if (season) return applySeason(deps, season);
  const week = await deps.replies.weekProposal(id);
  if (week) return applyWeek(deps, week);
  const proposal = await deps.replies.proposal(id);
  if (!proposal) return reply(404, "gone");
  if (proposal.status !== "pending") return reply(200, "decided", { status: proposal.status });

  const state = await deps.store.state();
  if (!state) return reply(404, "no_coach");
  const exported = await deps.readExport();
  if (!exported.ok) return reply(503, "failed", { code: "export" });

  const applied = applyReply({ raw: exported.payload, state, tells: proposal.tells, basis: proposal.basis, ...(proposal.redraw ? { redraw: proposal.redraw } : {}) });
  if (applied.status === "blocked") return reply(200, "blocked", { reason: applied.reason });
  const stale = async () => { await deps.replies.decide(id, "stale"); return reply(200, "stale"); };
  if (applied.status === "stale" || !state.updatedAt) return stale();

  const { considered } = applied;
  const kept = await deps.replies.keepTold({ intake: considered.told, roadmap: considered.revised, expectedUpdatedAt: state.updatedAt });
  // A write that lost to another one is not decided here: the other may be this same proposal applied from another tab, and the page shows an open proposal against a changed plan as stale on its own.
  if (!kept) return reply(200, "stale");
  // What they told the coach is kept by now: that it could not be marked as decided does not undo it.
  await deps.replies.decide(id, "approved").catch(() => false);
  return reply(200, "applied");
}

/**
 * Accepts the coach's layout of a week. Nothing of the athlete's is written: no program, session or day they see changes, and no state is kept. Accepting marks the proposal approved, which is the coach's own record of the week, read
 * against what they did by the next layout and the next note. It is accepted only while the week is not over, the plan's first week is still this one on the revision it was laid out for, and what the athlete has stated since
 * still holds it (a day or kind they cannot train, a limit on a session, runs set elsewhere); otherwise it is stale.
 */
async function applyWeek(deps: Pick<ReplyDeps, "store" | "replies"> & { today?: string }, proposal: StoredWeekProposal): Promise<ReplyRequest> {
  if (proposal.status !== "pending") return reply(200, "decided", { status: proposal.status });
  const state = await deps.store.state();
  if (!state) return reply(404, "no_coach");
  const stale = async () => { await deps.replies.decide(proposal.id, "stale"); return reply(200, "stale"); };
  if (!state.roadmap) return stale();
  const head = headOf(state.roadmap.roadmap);
  if (weekBasisOf(head) !== proposal.basis) return stale();
  if (deps.today && addDaysToYmd(proposal.weekStart, 6) < deps.today) return stale();
  // The days before today are not held against it: they were the coming days when it was laid out. What the athlete has stated since is: when it no longer fits, it is final as stale and the page says so in its own line.
  const from = deps.today ?? proposal.weekStart;
  if (!layoutFits(proposal.layout, head, state.intake, from, sharedSeedCatalog())) { await deps.replies.decide(proposal.id, "stale"); return reply(200, "stale", { reason: "stated" }); }
  if (await deps.replies.decide(proposal.id, "approved")) return reply(200, "applied");
  return reply(200, "decided", { status: (await deps.replies.weekProposal(proposal.id))?.status ?? "approved" });
}

/**
 * Applies a change to the season the coach proposed in a note. It is worked out again from the season as it stands, with no model and no read of the athlete's export, by the same working that
 * made the preview, and it is kept only if the season and what the athlete had told the coach are as they were when it was proposed: otherwise it is stale and nothing is kept.
 */
async function applySeason(deps: Pick<ReplyDeps, "store" | "replies"> & { today?: string }, proposal: StoredSeasonProposal): Promise<ReplyRequest> {
  // A change the checks refused when it was proposed is shown and never applied.
  if (proposal.preview.blocked !== null) return reply(200, "blocked", { reason: proposal.preview.blocked });
  if (proposal.status !== "pending") return reply(200, "decided", { status: proposal.status });
  const state = await deps.store.state();
  if (!state) return reply(404, "no_coach");
  const stale = async () => { await deps.replies.decide(proposal.id, "stale"); return reply(200, "stale"); };
  if (!state.roadmap || !state.updatedAt || basisOf(headOf(state.roadmap.roadmap).id, state.intake) !== proposal.basis) return stale();
  // Once the first week of the season is over the next note carries it forward from what was lived, and weeks that are lived are not for a change to rewrite.
  if (deps.today && addDaysToYmd(headOf(state.roadmap.roadmap).facts.start, 6) <= deps.today) return stale();

  // The day it was proposed, and not today: what is kept is what was shown.
  const revised = reviseFromProposal(state.roadmap, proposal, proposal.createdAt.slice(0, 10));
  if (!revised.committed) return revised.reason === "stale" ? stale() : reply(200, "blocked", { reason: NOT_HELD });
  const kept = await deps.replies.keepTold({ intake: state.intake, roadmap: stateWith(state.roadmap, revised.roadmap, proposal.candidate), expectedUpdatedAt: state.updatedAt });
  // A write that lost to another one is not decided here: the other may be this same proposal applied from another tab.
  if (!kept) return reply(200, "stale");
  await deps.replies.decide(proposal.id, "approved").catch(() => false);
  return reply(200, "applied");
}