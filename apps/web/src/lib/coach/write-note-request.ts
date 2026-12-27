import { addDaysToYmd, mondayOfYmd, ymdInTimezone } from "../dates";
import { headOf } from "./accepted-roadmap";
import { decisionFamily, decisionsFor, type Commitment } from "./coach-decisions";
import { reviewForWeek } from "./block-review";
import { APP_CALL_TIMEOUT_MS, coachConfigForApp, coachConfigForProposal, coachConfigForReview, reviewIsOn } from "./app-config";
import { CoachConfigError } from "./config";
import type { CoachStore } from "./coach-store";
import { billingReplies, storedLedger } from "./coach-store";
import { runWeekNote, type RunOutcome } from "./coach-run";
import { EFFORT_WEEKS, exportDay } from "./effort-facts";
import { syncTry, watchRecordEnds, type WatchRecord } from "./garmin-health";
import { ATHLETE_WORDS, conversationOf, conversationSince, EARLIER_NOTES, type ChangeStatus, type Conversation } from "./conversation";
import { basisOf } from "./reply";
import { openReportsOf, performanceOf, reportRef } from "./follow-up";
import { noteKey, notesFromIntake } from "./intake";
import type { CoachState, StoredNote } from "./coach-state";
import { completeWeeks } from "./lived-vs-roadmap";
import { roadmapForNote } from "./note-start";
import { askUntil, CoachProviderError, type AzureConfig, type ProviderDeps } from "./provider";
import { MIN_REVIEW_MS } from "./revision-review";
import { missingFamilies, reviewHistory } from "./review-history";
import type { ReplyStore, StoredEffort, StoredReply } from "./reply-store";
import { proposeSeason } from "./season-proposal";
import type { KeptLayout } from "./week-layout";
import type { AnsweredChange } from "./weekly-note";
import type { Ask } from "./week-run";
import type { DayLabel } from "@/components/coach/coach-view";

export type NoteRequest = { status: number; body: { kind: string; [key: string]: unknown } };

export type NoteRequestDeps = {
  deadline?: number;
  store: CoachStore;
  /** The athlete's own export, read with their own client. */
  readExport: () => Promise<{ ok: true; payload: Record<string, unknown> } | { ok: false }>;
  env: Record<string, string | undefined>;
  ask?: (config: AzureConfig, call: Parameters<Ask>[0], deps: ProviderDeps) => ReturnType<Ask>;
  now?: Date;
  /** A day as the athlete reads one, for saying when the next note is ready. */
  weekday?: DayLabel;
  /** Brings what the coach reads up to date before it reads it, and says why it could not: a note is not written from data that is out of date. */
  freshen?: () => Promise<{ ok: true } | { ok: false; code: string }>;
  /** Where a change to the season the coach proposes in its note is kept, written with the athlete's own client, and the athlete's date format for what it says. Without it no change is proposed. */
  proposing?: { replies: ReplyStore; day: DayLabel; /** The athlete's timezone, for the day a reply was written on. */ timezone?: string };
};

/** What a request has in all, which is what the function is given less a margin, and what a proposal needs at least to be worth asking for. */
export const REQUEST_BUDGET_MS = 170_000;
export const MIN_PROPOSAL_MS = 30_000;

/** What came of asking the coach to turn the suggestion in its note into a change to the season. */
export type ProposalOutcome = "made" | "none" | "refused" | "failed" | "skipped";

/** How many of the changes the coach proposed before, and how far back, it is told the answers to; more are read than are told, since some that were answered are not the athlete's to answer. */
const ANSWERED_LIMIT = 6;
const DECLINED_LIMIT = 12;
const ANSWERED_READ = 30;
const ANSWERED_DAYS = 120;
const EVER = "1970-01-01T00:00:00Z";
const NOTES_READ = 26;

// Read each outcome independently: a run of approvals must not evict a refusal.
async function priorChoices(replies: ReplyStore, day: (stamp: string) => string,
  decisions: readonly Commitment[], basis?: string): Promise<{
    choices: NonNullable<Conversation["priorChoices"]>; changeStatus?: ReadonlyMap<string, ChangeStatus>;
  }> {
  try {
    const [approved, declined, pending] = await Promise.all([
      replies.seasonProposals(EVER, ANSWERED_READ, ["approved"]),
      replies.seasonProposals(EVER, ANSWERED_READ, ["rejected"]),
      basis ? replies.seasonProposals(EVER, ANSWERED_READ, ["pending"]) : [],
    ]);
    const missing = approved.length === ANSWERED_READ
      ? missingFamilies(decisions, approved.flatMap((row) => row.adjustment?.commitments ?? [])) : [];
    const matches = await Promise.all(missing.map((filter) => replies.seasonProposals(EVER, 3, ["approved"], filter)));
    const all = [...new Map([...approved, ...matches.flat(), ...declined].map((row) => [row.id, row])).values()];
    const ids = all.filter((row) => row.status === "approved").map((row) => row.id);
    const back = new Set((await replies.undone(EVER, ids.length, ids)).map((entry) => entry.proposalId));
    const changeStatus = new Map<string, ChangeStatus>();
    for (const row of [...all, ...pending].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
      changeStatus.set(row.noteId, row.preview.blocked || back.has(row.id) ? "not applied" :
        row.status === "approved" ? "accepted" : row.status === "rejected" ? "declined" :
        row.basis === basis && !row.needsRefresh ? "awaiting approval" : "not applied");
    }
    const active = new Set(decisions.map(decisionFamily));
    const choices = all.filter((entry) => entry.preview.blocked === null && !back.has(entry.id))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((entry) => {
        const commitments = entry.adjustment?.commitments ?? [];
        const scope = commitments.flatMap(({ modality, from, until }) => from && until ? [{ modality, from, until }] : []);
        const related = commitments.find((item) => active.has(decisionFamily(item)));
        const reason = (related ?? commitments[0])?.why;
        return { related, choice: { proposedOn: day(entry.createdAt), change: entry.suggestion,
          answer: entry.status === "approved" ? "accepted" as const : "declined" as const,
          ...(reason && { coachReason: reason }), ...(scope.length && { scope }) } };
      });
    const retained = new Set(choices.filter(({ choice }) => choice.answer === "declined").slice(-DECLINED_LIMIT));
    const relevant = new Set(choices.filter(({ related, choice }) => related && choice.answer === "accepted").slice(-3));
    return { changeStatus, choices: choices.filter((entry, index) => retained.has(entry) || relevant.has(entry) || index >= choices.length - ANSWERED_LIMIT)
      .map(({ choice }) => choice) };
  } catch {
    console.warn(JSON.stringify({ event: "coach_prior_choices_unread" }));
    return { choices: [] };
  }
}

/** Look back for comparable sessions without sending the archive. */
const LAYOUT_READ = 26;

/** The marks of the runs and rides the athlete rated are read as far back as the weeks the note reads their efforts over, and a day more: a mark is dated by the day of the session, and is made after it. */
const EFFORT_READ = 200;

/** The efforts the athlete rated in the app, for the weeks the note reads them over. Ones that cannot be read are left out, and the note is written with the ratings on their watch alone. */
async function ratedEfforts(replies: ReplyStore, today: string | null): Promise<StoredEffort[]> {
  if (today === null) return [];
  const since = `${addDaysToYmd(mondayOfYmd(today), -(EFFORT_WEEKS * 7 + 1))}T00:00:00Z`;
  try {
    return await replies.effortMarks(since, EFFORT_READ);
  } catch {
    console.warn(JSON.stringify({ event: "coach_efforts_unread" }));
    return [];
  }
}

/** The layouts of a week the athlete accepted, which are the coach's record of those weeks. One that cannot be read is left out, and the note is written without it. */
async function acceptedLayouts(replies: ReplyStore): Promise<KeptLayout[]> {
  return replies.weekProposals(EVER, LAYOUT_READ, ["approved"]).catch(() => {
    console.warn(JSON.stringify({ event: "coach_layouts_unread" }));
    return [];
  });
}

/** Page follow-ups separately from the bounded search for historical statements. */
const WORDS_READ = ATHLETE_WORDS * 2;
const HISTORY_READ = ATHLETE_WORDS * 4;

/** Page only statements that open or update a question, independently of the recent chat window. */
export async function followUps(replies: ReplyStore): Promise<StoredReply[]> {
  const rows: StoredReply[] = [];
  for (;;) {
    const before = rows[0];
    const page = await replies.replies("1970-01-01T00:00:00Z", WORDS_READ, { chatOnly: true, followUpsOnly: true, ...(before ? { before } : {}) });
    rows.unshift(...page);
    if (page.length < WORDS_READ) return rows;
  }
}

export async function conversationFor(store: CoachStore, replies: ReplyStore, timezone: string | undefined, options?: { interpreting?: true; planningWeek?: string; state?: CoachState; now?: Date; query?: string }): Promise<Conversation | null> {
  const day = timezone ? localDay(timezone) : (stamp: string) => stamp.slice(0, 10);
  let open: ReturnType<typeof openReportsOf> = [];
  try {
    const reports = await followUps(replies);
    const now = options?.now?.getTime() ?? Date.now();
    const recent = day(new Date(now - 30 * 86_400_000).toISOString());
    open = openReportsOf(reports, day).filter((report) => report.symptom || (options?.interpreting && report.on >= recent));
    const roadmap = options?.state?.roadmap?.roadmap;
    const head = roadmap && headOf(roadmap);
    const weekStart = options?.planningWeek ?? head?.facts.start;
    const decisions = head && weekStart ? decisionsFor(head.intents, weekStart) : [];
    const phase = weekStart && head?.intents.find(({ from, until }) => from <= weekStart && weekStart <= until);
    const query = options?.query ?? [phase && phase.objective, ...decisions.flatMap(({ modality, slug, then, review }) =>
      [modality, slug, then, review])].join(" ").trim();
    const notes = (await store.notes(NOTES_READ)).map((run) => {
      if (!roadmap || roadmap.revisions.some(({ id }) => id === run.note.roadmap?.to)) return run;
      // Keep the question with the athlete's answer even if the plan it reviewed was undone.
      return { ...run, note: { ...run.note, decisionReviews: undefined, blockReview: undefined, suggestion: null, change: null } };
    });
    // A weekly question can outlive the athlete's answer if both are cut at
    // the oldest visible note. Keep the chat window independent of note cadence.
    const anchor = notes[0] ? Date.parse(notes[0].createdAt) : now;
    const windowStart = new Date(anchor - ANSWERED_DAYS * 86_400_000).toISOString();
    const oldest = conversationSince(notes.slice(0, EARLIER_NOTES));
    const since = oldest && oldest < windowStart ? oldest : windowStart;
    // What the athlete put back is not carried into the next note: the plan is as it was before they said it, and a workout they removed was not done as saved. A message that came to two things, a change to the plan and a workout, is
    // left out only when everything that was applied from it was put back.
    const from = query ? EVER : since;
    const [said, putBack, proposed, logged, { choices, changeStatus }, history] = await Promise.all([
      replies.replies(from, HISTORY_READ, { chatOnly: true }),
      replies.undone(EVER, HISTORY_READ).catch(() => { console.warn(JSON.stringify({ event: "coach_undone_unread" })); return null; }),
      replies.proposals(from, HISTORY_READ).catch(() => { console.warn(JSON.stringify({ event: "coach_proposals_unread" })); return null; }),
      replies.logProposals(from, HISTORY_READ).catch(() => { console.warn(JSON.stringify({ event: "coach_logs_unread" })); return null; }),
      roadmap ? priorChoices(replies, day, decisions, head && options?.state && notes.slice(0, EARLIER_NOTES).some((run) => run.note.change)
        ? basisOf(head.id, options.state.intake) : undefined) : { choices: [], changeStatus: undefined },
      roadmap && weekStart ? reviewHistory(store, replies, roadmap, notes, weekStart, decisions, notes.length === NOTES_READ) : { notes, feedback: [] },
    ]);
    const back = new Set(putBack?.map((entry) => entry.proposalId));
    const changes = [...(proposed ?? []), ...(logged ?? [])];
    const applied = new Map<string, { all: number; back: number }>();
    for (const entry of changes) {
      if (entry.status !== "approved" || !entry.statementId) continue;
      const tally = applied.get(entry.statementId) ?? { all: 0, back: 0 };
      applied.set(entry.statementId, { all: tally.all + 1, back: tally.back + (back.has(entry.id) ? 1 : 0) });
    }
    const taken = new Set([...applied].flatMap(([statementId, tally]) => (tally.back === tally.all ? [statementId] : [])));
    for (const { statementId } of putBack ?? []) if (statementId && !applied.has(statementId)) taken.add(statementId);
    const rejected = new Set(changes.filter((entry) => entry.status === "rejected").map((entry) => entry.statementId));
    const rejectedProposals = said.filter((row) => row.recordedAt >= since && rejected.has(row.id) && !taken.has(row.id))
      .slice(-ANSWERED_LIMIT).map((row) => ({ on: day(row.recordedAt), request: row.text }));
    const ignored = new Set([...taken, ...[...rejected].filter((id): id is string => !!id && !applied.has(id))]);
    const standing = new Set(notesFromIntake(options?.state?.intake ?? {}).map(({ text }) => noteKey(text)));
    for (const entry of changes) {
      if (!entry.statementId) continue;
      if (entry.status === "superseded" && !applied.has(entry.statementId)) ignored.add(entry.statementId);
      if (!weekStart || entry.status !== "approved" || !("tells" in entry) || back.has(entry.id)) continue;
      if (entry.tells.every((tell) => ("until" in tell && !!tell.until && tell.until < weekStart) ||
        ((tell.kind === "note" || tell.kind === "replace-note") && !standing.has(noteKey(tell.text))))) ignored.add(entry.statementId);
    }
    const ignoredRefs = new Set([...ignored].map(reportRef));
    const openReports = open.filter((report) => !ignoredRefs.has(report.ref) || report.symptom);
    // If an archive read filled its page, only recall words newer than its
    // oldest row. A truncated undo history must not revive a withdrawn change.
    const coveredFrom = [
      putBack?.length === HISTORY_READ && putBack.at(-1)?.recordedAt,
      proposed?.length === HISTORY_READ && proposed[0]?.createdAt,
      logged?.length === HISTORY_READ && logged[0]?.createdAt,
    ].filter((stamp): stamp is string => !!stamp).sort().at(-1);
    const excludeOlder = new Set(changes.flatMap(({ statementId }) => statementId ? [statementId] : []));
    if (coveredFrom) for (const row of said) if (row.recordedAt <= coveredFrom) excludeOlder.add(row.id);
    const conversation = conversationOf(history.notes, said.filter((row) => !ignored.has(row.id)), day, {
      since, weekStart, decisions, changeStatus, feedback: history.feedback, query: putBack && proposed && logged ? query : "", excludeOlder,
    });
    const performance = performanceOf(reports.filter((row) => !ignored.has(row.id)), day, options?.state)
      .filter((item) => options?.interpreting || item.answer || item.question);
    const blockReview = weekStart && reviewForWeek(notes[0]?.note.blockReview, weekStart);
    if (!performance.length && !openReports.length && !rejectedProposals.length && !blockReview && !choices.length) return conversation;
    return { ...(conversation ?? { yourEarlierNotes: [], theyWrote: [] }), ...(performance.length ? { performance } : {}),
      ...(choices.length ? { priorChoices: choices } : {}),
      ...(blockReview ? { blockReview } : {}), ...(openReports.length ? { openReports } : {}), ...(rejectedProposals.length ? { rejectedProposals } : {}) };
  } catch {
    console.warn(JSON.stringify({ event: "coach_conversation_unread" }));
    return open.length ? { yourEarlierNotes: [], theyWrote: [], openReports: open } : null;
  }
}

/** The day a stamp falls on in the athlete's timezone, and its UTC day when the zone is not one that can be read. */
const localDay = (timezone: string) => (stamp: string): string => {
  try {
    return ymdInTimezone(new Date(stamp), timezone);
  } catch {
    return stamp.slice(0, 10);
  }
};

/** What the browser is told of a run: what happened and, for a failure, its code. Never the note, which the page reads from where it is kept, and never what was sent. */
export function describeOutcome(outcome: RunOutcome): NoteRequest["body"] {
  switch (outcome.kind) {
    case "written": return { kind: "written" };
    case "already": return { kind: "already", status: outcome.run.status };
    case "nothing_new": return { kind: "nothing_new" };
    case "stopped": return { kind: "stopped", reason: outcome.reason };
    case "failed": return { kind: "failed", code: outcome.code };
  }
}

/**
 * Writes this week's note for the athlete the store is for. Nothing is read or asked unless the athlete has a coach and has chosen to share, and a model that is not configured is said to be
 * so before anything is read. The routes are thin: who the athlete is, and the clients, are theirs to give.
 */
export async function writeNoteRequest(deps: NoteRequestDeps): Promise<NoteRequest> {
  const deadline = deps.deadline ?? Date.now() + REQUEST_BUDGET_MS;
  const state = await deps.store.state();
  if (!state) return { status: 404, body: { kind: "no_coach" } };
  if (!state.shared) return { status: 200, body: { kind: "stopped", reason: "not_shared" } };
  if (state.roadmap && state.roadmap.roadmap.reviewedFinalHead === headOf(state.roadmap.roadmap).id) return { status: 200, body: { kind: "nothing_new" } };

  let config: AzureConfig;
  try {
    config = coachConfigForApp(deps.env);
  } catch (error) {
    if (error instanceof CoachConfigError) return { status: 503, body: { kind: "not_set_up" } };
    throw error;
  }
  let exported = await deps.readExport();
  if (!exported.ok) return { status: 503, body: { kind: "failed", code: "export" } };
  // Only a note that can be written is written from fresh data: while no week of the plan is over the answer does not depend on Garmin, and is given as it is. When Garmin cannot be reached the note is written from what is stored, if
  // anything is, with the day the watch's record ends: the weeks the record does not cover are not read as weeks the athlete did little in, and the plan is carried forward from the last week it does cover. With nothing stored there is no record to carry forward from.
  const today = exportDay(exported.payload);
  let record: WatchRecord | null = null;
  if (deps.freshen && state.roadmap && today && completeWeeks(headOf(roadmapForNote(state.roadmap.roadmap, today)), today).length > 0) {
    const fresh = await deps.freshen().catch((): { ok: false; code: string } => ({ ok: false, code: "error" }));
    if (fresh.ok) {
      exported = await deps.readExport();
      if (!exported.ok) return { status: 503, body: { kind: "failed", code: "export" } };
    } else {
      const timeZone = deps.proposing?.timezone ?? "UTC";
      const endsOn = watchRecordEnds(exported.payload, timeZone);
      if (endsOn === null) return { status: 200, body: { kind: "stopped", reason: "data_not_fresh", code: fresh.code } };
      record = { endsOn, tried: syncTry(deps.now ?? new Date(), fresh.code, timeZone) };
    }
  }
  const conversation = deps.proposing ? await conversationFor(deps.store, deps.proposing.replies, deps.proposing.timezone, { state, now: deps.now }) : null;
  const cutoff = addDaysToYmd((deps.now ?? new Date()).toISOString().slice(0, 10), -ANSWERED_DAYS);
  const answered: AnsweredChange[] = (conversation?.priorChoices ?? []).filter((entry) => entry.proposedOn >= cutoff)
    .slice(-ANSWERED_LIMIT).map(({ proposedOn, change, answer }) => ({ proposedOn, change, answer }));
  const layouts = deps.proposing ? await acceptedLayouts(deps.proposing.replies) : [];
  const efforts = deps.proposing ? await ratedEfforts(deps.proposing.replies, today) : [];

  // What the calls of this request are billed is counted as it is billed, so that a reply that was paid for and then not used (empty or cut short) still has its cost.
  let billed = 0;
  const ledger = storedLedger(deps.store, (amount) => { billed += amount; });
  const ask: Ask = (call) => askUntil(deadline, deps.ask)(config, call, { ledger });
  const outcome = await runWeekNote({ store: deps.store, raw: exported.payload, ask, billed: () => billed, answered, ...(conversation ? { conversation } : {}), ...(layouts.length > 0 ? { layouts } : {}), ...(efforts.length > 0 ? { efforts } : {}), ...(record ? { record } : {}), ...(deps.now ? { now: deps.now } : {}) });
  if (outcome.kind === "written" || outcome.kind === "failed") ledger.persisted(outcome.costUsd);
  const body = describeOutcome(outcome);
  if (outcome.kind === "written" && outcome.note.adjustmentFailed) {
    console.warn(JSON.stringify({ event: "coach_weekly_adjustment_invalid" }));
    return { status: 200, body: { ...body, proposal: "failed" } };
  }
  if (outcome.kind === "written" && outcome.note.change && deps.proposing) {
    const blockReview = outcome.note.blockReview;
    const proposal = await proposeAfterNote({ deps, raw: exported.payload, noteId: outcome.id, suggestion: outcome.note.change, adjustment: outcome.note.adjustment, deadline,
      conversation: conversation || blockReview ? { ...(conversation ?? { yourEarlierNotes: [], theyWrote: [] }), blockReview } : null });
    return { status: 200, body: { ...body, proposal } };
  }
  // Nothing new is that no week of the plan is over yet: the day its first week ends is the day a note can be written of it.
  if (outcome.kind === "nothing_new" && state.roadmap && deps.weekday) {
    const over = addDaysToYmd(headOf(state.roadmap.roadmap).facts.start, 6);
    if (today && over > today) return { status: 200, body: { ...body, readyOn: deps.weekday(over) } };
  }
  return { status: 200, body };
}

/**
 * Asks the coach to turn the suggestion in the note just kept into a change to the season, and keeps it for the athlete to accept or decline. The note is kept by now and stands whatever comes of this:
 * a call that fails, a refusal of how the coach wrote the phases, or a change that moves no week leaves the change in the note as advice, as the page shows it; a change a check of the weeks refused is kept to be shown
 * with its reason; and what the call cost is counted whatever came of it.
 */
async function proposeAfterNote(input: { deps: NoteRequestDeps; raw: Record<string, unknown>; noteId: string; suggestion: string; adjustment?: StoredNote["adjustment"]; deadline: number; conversation: Conversation | null }): Promise<ProposalOutcome> {
  const { deps, noteId, deadline } = input;
  const { day } = deps.proposing!;
  if (deadline - Date.now() < MIN_PROPOSAL_MS) return "skipped";
  let billed = 0;
  const ledger = storedLedger(deps.store, (amount) => { billed += amount; });
  const replies = billingReplies(deps.proposing!.replies, ledger);
  try {
    const state = await deps.store.state();
    if (!state) return "failed";
    const config = coachConfigForProposal(deps.env, Math.min(APP_CALL_TIMEOUT_MS, deadline - Date.now()));
    // The second reader has what the request has left, and is not asked for when too little is.
    const review: Ask | undefined = reviewIsOn(deps.env) ? async (call) => {
      const left = deadline - Date.now();
      if (left < MIN_REVIEW_MS) throw new CoachProviderError("timeout", "Too little of the request is left to read the change.");
      return askUntil(deadline, deps.ask)(coachConfigForReview(deps.env, Math.min(APP_CALL_TIMEOUT_MS, left)), call, { ledger });
    } : undefined;
    const proposed = await proposeSeason({ raw: input.raw, state, suggestion: input.suggestion, adjustment: input.adjustment,
      ...(input.adjustment ? { correctionDeadline: deadline } : {}), day, ...(input.conversation ? { conversation: input.conversation } : {}), ask: (call) => askUntil(deadline, deps.ask)(config, call, { ledger }), ...(review ? { review } : {}) });
    if (proposed.status === "stopped") return "none";
    const costUsd = Math.max(proposed.costUsd, billed);
    // A change a check of the weeks refused is kept to be shown with its reason; one the coach wrote badly is only paid for.
    if (proposed.status === "proposed" || (proposed.status === "refused" && proposed.proposal)) {
      await replies.keepSeason({ noteId, proposal: proposed.proposal!, costUsd });
      return proposed.status === "proposed" ? "made" : "refused";
    }
    await replies.keepCost(costUsd, "season").catch(() => console.error("Coach cost not saved"));
    return proposed.status;
  } catch {
    await replies.keepCost(billed, "season").catch(() => console.error("Coach cost not saved"));
    return "failed";
  }
}