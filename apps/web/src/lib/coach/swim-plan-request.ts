import { headOf } from "./accepted-roadmap";
import { addDaysToYmd } from "../dates";
import { coachConfigForWeekLayout, APP_CALL_TIMEOUT_MS } from "./app-config";
import { athleteSkeleton } from "./athlete-skeleton";
import { assembleCoachContext } from "./context";
import { CoachConfigError } from "./config";
import { SWIM_GENERATOR_VERSION } from "@hta/engine";
import { storedLedger } from "./coach-store";
import { withoutCoachsWords } from "./conversation";
import { exportDay } from "./effort-facts";
import { watchRecordEnds } from "./garmin-health";
import { contextInputFromExport } from "./export-input";
import { intakeToLedger, runScheduleFromIntake, runSourceFromIntake, watchRulesFromIntake } from "./intake";
import { usualTrainingDays, programDaysFromExport } from "./layout-lived";
import { fusedSessionsWithSources } from "./load-fusion";
import { prepareModelPayload } from "./outbound";
import { askCoach, CoachProviderError, type AzureConfig, type CoachResult, type SpendLedger } from "./provider";
import { basisOf } from "./reply";
import type { ReplyStore, StoredSwimPlan } from "./reply-store";
import { checkSwimDraft, completeSwimFacts, parseSwimReply, previewDigestOf, setupFactsOf, smallerThanRecent, storedPreviewOf, swimFormOf, swimPlanBrief, swimStartOf, SWIM_PLAN_SYSTEM, SWIM_PLAN_TASK, SWIM_WEEKS, type SwimForm } from "./swim-choice";
import { currentPoolFromExport, recentSwimsFromExport } from "./swim-facts";
import { statedTexts } from "./swim-stated";
import { numbersNotGiven } from "./weekly-note";
import { carriedToThisWeek } from "./week-in-progress";
import { runDaysOf } from "./week-layout";
import type { Ask } from "./week-run";
import { conversationFor, MIN_PROPOSAL_MS, REQUEST_BUDGET_MS, type NoteRequest, type NoteRequestDeps } from "./write-note-request";
import type { CoachStore } from "./coach-store";

/** What the swimming module's own preview of a setup came to: the plan it would write, or why it would not. */
export type SwimPreviewed =
  | { ok: true; preview: Parameters<typeof storedPreviewOf>[0] }
  | { ok: false; reason: "off" | "guidance" | "invalid" | "failed" };

export type SwimPlanDeps = {
  store: CoachStore;
  /** Where the proposal is kept, written with the athlete's own client. */
  replies: ReplyStore;
  /** The athlete's own export, read with their own client. */
  readExport: NoteRequestDeps["readExport"];
  env: Record<string, string | undefined>;
  ask?: NoteRequestDeps["ask"];
  freshen?: NoteRequestDeps["freshen"];
  timezone?: string;
  /** Asks the swimming module for its own preview of a setup: nothing is written. */
  previewSwim: (form: SwimForm) => Promise<SwimPreviewed>;
};

/** The proposals kept, read for the one still open for the athlete's state. */
const READ_LIMIT = 50;
/** How far back what the athlete wrote to the coach is read for their words about how they swim, and how many of their messages. */
const SAID_DAYS = 60;
const SAID_READ = 60;
/** What a swimming plan with no swimming in the season is, and a season shorter than the shortest plan. */
const MIN_PLAN_WEEKS = SWIM_WEEKS.min;

const poolLabel = (metres: number): string => (metres === 25 ? "25 m" : metres === 50 ? "50 m" : Math.abs(metres - 22.86) < 0.15 ? "25 yd" : `${metres} m`);
const askedBefore = (kept: readonly { ask: readonly string[] }[]): string[] => kept.filter((entry) => entry.ask.length > 0).at(-1)?.ask.slice() ?? [];

/**
 * Sets up a swimming plan for the athlete the store is for and keeps it for them to accept or decline, or keeps the questions it needs answered first. The coach decides what is the head coach's to decide: the days, the length of a swim, the weeks
 * and what the plan is for. The swimming module writes the swims, and previews them. Nothing is written before the athlete accepts. It is asked of the model once, with the time the request has left, and what the call cost is counted whatever comes of it.
 */
export async function swimPlanRequest(deps: SwimPlanDeps): Promise<NoteRequest> {
  const started = Date.now();
  let state = await deps.store.state();
  if (!state) return { status: 404, body: { kind: "no_coach" } };
  if (!state.shared) return { status: 200, body: { kind: "stopped", reason: "not_shared" } };

  let config: AzureConfig;
  try {
    config = coachConfigForWeekLayout(deps.env);
  } catch (error) {
    if (error instanceof CoachConfigError) return { status: 503, body: { kind: "not_set_up" } };
    throw error;
  }
  if (!state.roadmap) return { status: 200, body: { kind: "stopped", reason: "no_roadmap" } };
  let exported = await deps.readExport();
  if (!exported.ok) return { status: 503, body: { kind: "failed", code: "export" } };
  const today = exportDay(exported.payload);
  if (!today) return { status: 200, body: { kind: "stopped", reason: "no_date" } };

  // A plan an earlier note moved past the week in progress is brought back to it before the swims are planned, so that the plan's first week is the week in progress.
  const carried = await carriedToThisWeek({ store: deps.store, state, raw: exported.payload, today, readExport: deps.readExport, ...(deps.freshen ? { freshen: deps.freshen } : {}), ...(deps.timezone ? { timezone: deps.timezone } : {}) });
  if (carried) state = carried;
  if (!state.roadmap) return { status: 200, body: { kind: "stopped", reason: "no_roadmap" } };

  const head = headOf(state.roadmap.roadmap);
  const start = swimStartOf(today);
  const weeks = head.skeleton.weeks.filter((week) => week.weekStart >= start);
  const maxWeeks = Math.min(SWIM_WEEKS.max, weeks.length);
  if (maxWeeks < MIN_PLAN_WEEKS) return { status: 200, body: { kind: "stopped", reason: "no_season" } };
  if (weeks.slice(0, maxWeeks).every((week) => (week.minutes.swim ?? 0) === 0)) return { status: 200, body: { kind: "stopped", reason: "no_swim" } };
  // The module holds one active swimming plan at a time. One that has not ended is the athlete's. One that is over and was never finished, which the module does not do on its own, is replaced by the plan the athlete accepts, as the module's own replacing does.
  const planned = Array.isArray(exported.payload["swim_plans"]) ? (exported.payload["swim_plans"] as Record<string, unknown>[]) : [];
  const active = planned.find((plan) => plan["status"] === "active");
  const replacing = active && typeof active["ends_on"] === "string" && active["ends_on"] < today && typeof active["id"] === "string" ? { id: active["id"], endedOn: active["ends_on"] } : null;
  if (active && !replacing) return { status: 200, body: { kind: "stopped", reason: "has_plan" } };

  const basis = basisOf(head.id, state.intake);
  let kept: Awaited<ReturnType<ReplyStore["swimProposals"]>>;
  try {
    kept = await deps.replies.swimProposals("1970-01-01T00:00:00Z", READ_LIMIT);
  } catch {
    return { status: 503, body: { kind: "failed", code: "not_read" } };
  }
  // A plan whose first day has gone cannot be written (the module takes a start of today or later) and cannot be accepted: it is decided stale, so that it does not stand for a plan that can be.
  for (const entry of kept) if (entry.status === "pending" && entry.plan !== null && entry.plan.start < today) await deps.replies.decide(entry.id, "stale").catch(() => false);
  const standing = kept.filter((entry) => entry.status === "pending" && entry.basis === basis && entry.plan !== null && entry.plan.start >= today).at(-1);
  if (standing) return { status: 200, body: { kind: "already", status: standing.status } };

  let garminEndsOn: string | null = null;
  if (deps.freshen) {
    const fresh = await deps.freshen().catch((): { ok: false; code: string } => ({ ok: false, code: "error" }));
    if (fresh.ok) {
      exported = await deps.readExport();
      if (!exported.ok) return { status: 503, body: { kind: "failed", code: "export" } };
    } else {
      // A plan is a proposal the athlete accepts: with Garmin out of reach it is made from what is stored, and the coach is told where the watch's record ends.
      garminEndsOn = watchRecordEnds(exported.payload, deps.timezone ?? "UTC");
    }
  }
  const raw = exported.payload;
  const rules = watchRulesFromIntake(state.intake);
  const poolM = currentPoolFromExport(raw, rules);
  if (poolM === null) return { status: 200, body: { kind: "stopped", reason: "no_pool" } };
  const left = REQUEST_BUDGET_MS - (Date.now() - started);
  if (left < MIN_PROPOSAL_MS) return { status: 200, body: { kind: "failed", code: "no_time" } };

  const externalRuns = runSourceFromIntake(state.intake) !== undefined;
  let athlete: ReturnType<typeof athleteSkeleton>;
  try {
    athlete = athleteSkeleton(raw, state.intake, { asOf: today, externalRuns });
  } catch {
    return { status: 200, body: { kind: "failed", code: "facts" } };
  }
  const sessions = fusedSessionsWithSources(raw, rules);
  const conversation = await conversationFor(deps.store, deps.replies, deps.timezone);
  const memory = intakeToLedger(state.intake, today);
  // What they answered the coach and wrote to it lately is theirs too, and is read for the same facts as what they put in their intake. When it cannot be read the plan is made from the rest.
  const said = await deps.replies.replies(`${addDaysToYmd(today, -SAID_DAYS)}T00:00:00Z`, SAID_READ).catch(() => []);
  const texts = [...statedTexts(memory, today), ...said.map((reply) => reply.text)];
  // What they wrote after the coach first asked them, since the last plan it made, is read as the answer to it: the questions are put again when something is still missing, and what they answered stands.
  const sincePlan = kept.slice(kept.map((entry) => entry.plan !== null).lastIndexOf(true) + 1).find((entry) => entry.plan === null);
  const answers = sincePlan ? said.filter((reply) => Date.parse(reply.recordedAt) > Date.parse(sincePlan.createdAt)).map((reply) => reply.text) : [];
  const recent = recentSwimsFromExport(raw, rules);
  const skeleton = weeks.slice(0, maxWeeks).map((week) => ({ weekStart: week.weekStart, kind: week.kind, swimMinutes: week.minutes.swim ?? 0, total: week.total }));
  const runDays = externalRuns ? runDaysOf(state.intake, athlete.runner.usualRunDays) : [];
  const runKinds = new Map(runScheduleFromIntake(state.intake).map((run) => [run.day, run.kind]));
  const runSource = runSourceFromIntake(state.intake) ?? "another coach";
  const held = runDays.map((day) => ({ day, kind: `run set by ${runSource}${runKinds.get(day) ? `: ${runKinds.get(day)}` : ""}` }));
  const profile = (raw["profile"] ?? {}) as Record<string, unknown>;
  const prepared = prepareModelPayload({
    today, context: assembleCoachContext(contextInputFromExport(raw), memory), memory, limitations: athlete.avoid,
    identity: [typeof profile["display_name"] === "string" ? (profile["display_name"] as string) : ""],
    brief: swimPlanBrief({
      today, start, maxWeeks, skeleton, recent, poolM, unavailable: athlete.unavailable, sessionLimits: athlete.sessionLimits,
      ...(externalRuns ? { held } : {}),
      program: programDaysFromExport(raw, start), usualDays: usualTrainingDays(sessions, start), conversation, asked: askedBefore(kept),
      ...(garminEndsOn ? { garminEndsOn } : {}),

    }),
  }, { granted: true, garmin: true });

  let billed = 0;
  const ledger: SpendLedger = { ...storedLedger(deps.store), addUsd: async (_day, amount) => { billed += amount; } };
  const asked: Ask = (call) => (deps.ask ?? askCoach)({ ...config, timeoutMs: Math.min(APP_CALL_TIMEOUT_MS, left) }, call, { ledger });
  try {
    let result: CoachResult;
    try {
      result = await asked({ system: SWIM_PLAN_SYSTEM, task: SWIM_PLAN_TASK, prepared, day: today });
    } catch (error) {
      await deps.replies.keepCost(billed, "swim").catch(() => undefined);
      return { status: 200, body: { kind: "failed", code: error instanceof CoachProviderError ? error.code : "error" } };
    }
    const costUsd = Math.max(result.costUsd, billed);
    const read = parseSwimReply(result.text);
    if ("errors" in read) {
      await deps.replies.keepCost(costUsd, "swim").catch(() => undefined);
      return { status: 200, body: { kind: "failed", code: "not_read" } };
    }
    // The plan was read before the model was asked, and the athlete may have changed it, or turned sharing off, since: what is made for a state that is not theirs now is paid for and not kept.
    const stillTheirs = async (): Promise<boolean> => {
      const now = await deps.store.state();
      return !!now && now.shared && !!now.roadmap && basisOf(headOf(now.roadmap.roadmap).id, now.intake) === basis;
    };
    const keepQuestions = async (questions: readonly string[]): Promise<NoteRequest> => {
      if (!(await stillTheirs())) {
        await deps.replies.keepCost(costUsd, "swim").catch(() => undefined);
        return { status: 200, body: { kind: "failed", code: "state_changed" } };
      }
      const stored = await deps.replies.keepSwim({ basis, ask: questions, costUsd });
      return stored.already ? { status: 200, body: { kind: "already", status: stored.status } } : { status: 200, body: { kind: "asked" } };
    };
    if ("ask" in read) return await keepQuestions(read.ask);

    const checked = checkSwimDraft(read.draft, { start, maxWeeks, poolM, sessionLimits: athlete.sessionLimits, unavailable: athlete.unavailable, skeleton, texts, answers });
    if (!checked.ok) {
      console.error(JSON.stringify({ event: "coach_swim_refused", reasons: checked.reasons.slice(0, 8).map((reason) => reason.slice(0, 160)) }));
      await deps.replies.keepCost(costUsd, "swim").catch(() => undefined);
      return { status: 200, body: { kind: "refused" } };
    }
    // The swimming module needs how far they swim without stopping, their strokes, their equipment and their level, and none has a default: each they have not said is asked for, all in one go.
    const complete = completeSwimFacts(checked.facts);
    if ("ask" in complete) return await keepQuestions(complete.ask);
    const facts = complete.facts;
    // The module makes no pool plan from less than one length without stopping: that is said, and is not retried as a plan that could not be made.
    if (facts.comfortableMetres.value < poolM) {
      await deps.replies.keepCost(costUsd, "swim").catch(() => undefined);
      return { status: 200, body: { kind: "stopped", reason: "too_short" } };
    }

    const form = swimFormOf(checked.choice, facts, start, replacing?.id);
    const previewed = await deps.previewSwim(form);
    if (!previewed.ok) {
      console.error(JSON.stringify({ event: "coach_swim_not_previewed", reason: previewed.reason }));
      await deps.replies.keepCost(costUsd, "swim").catch(() => undefined);
      if (previewed.reason === "off") return { status: 503, body: { kind: "not_set_up" } };
      return previewed.reason === "guidance" ? { status: 200, body: { kind: "stopped", reason: "too_short" } } : { status: 200, body: { kind: "refused" } };
    }
    const preview = storedPreviewOf(previewed.preview);
    if (!(await stillTheirs())) {
      await deps.replies.keepCost(costUsd, "swim").catch(() => undefined);
      return { status: 200, body: { kind: "failed", code: "state_changed" } };
    }
    // Figures in the reasons that are in neither what the coach was given nor the plan itself, for the athlete to look at.
    const given = JSON.parse(withoutCoachsWords(prepared.body)) as Record<string, unknown>;
    delete given["catalog"];
    const unmatched = numbersNotGiven({ summary: checked.choice.reasons.join("\n"), questions: [], suggestion: null }, JSON.stringify({ given, choice: { ...checked.choice, reasons: [] }, preview }));
    const plan: StoredSwimPlan = {
      form, start, weekdays: checked.choice.weekdays, sessionMinutes: checked.choice.sessionMinutes, weeks: checked.choice.weeks, goal: checked.choice.goal,
      setup: setupFactsOf(facts, poolLabel), preview, digest: previewDigestOf(preview), reasons: checked.choice.reasons, notes: checked.notes,
      smaller: smallerThanRecent(preview, recent?.medianMetres ?? null), unmatched, generator: SWIM_GENERATOR_VERSION,
      ...(replacing ? { replaces: { endedOn: replacing.endedOn } } : {}),
    };
    const stored = await deps.replies.keepSwim({ basis, plan, costUsd });
    return stored.already ? { status: 200, body: { kind: "already", status: stored.status } } : { status: 200, body: { kind: "made" } };
  } catch {
    await deps.replies.keepCost(billed, "swim").catch(() => undefined);
    return { status: 200, body: { kind: "failed", code: "error" } };
  }
}

