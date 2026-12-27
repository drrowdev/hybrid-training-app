import { headOf } from "./accepted-roadmap";
import { courseWeekRequests } from "@/lib/swim/model";
import { addDaysToYmd, isoWeekdayYmd, mondayOfYmd } from "../dates";
import { decisionsFor, decisionWarnings, discretionarySports, loggedSessions, sessionCheck, shortfall } from "./coach-decisions";
import { decisionGaps, improves } from "./correction-quality";
import { DAYS } from "./plan-eval";
import { coachConfigForWeekLayout, APP_CALL_TIMEOUT_MS } from "./app-config";
import { athleteSkeleton } from "./athlete-skeleton";
import { assembleCoachContext } from "./context";
import { CoachConfigError } from "./config";
import { billingReplies, storedLedger } from "./coach-store";
import { phaseRaceFocus } from "./competition-review";
import { withoutCoachsWords } from "./conversation";
import { exportDay } from "./effort-facts";
import { watchRecordEnds } from "./garmin-health";
import { contextInputFromExport } from "./export-input";
import { commitmentsFromIntake, intakeToLedger, isExternallyProgrammed, runScheduleFromIntake, runSourceFromIntake, watchRulesFromIntake } from "./intake";
import { completedWeek, usualTrainingDays, programDaysFromExport } from "./layout-lived";
import { eventBrief, isOngoingGoal, ongoingGoalBrief, relevantFrom, withOngoingGoals } from "./events";
import { movedRunDays, toldRunsInWeek, toldRunsOf } from "./told-runs";
import { bookedWeek } from "./week-write";
import { materialWeekGap } from "./week-read";
import { changedVisits, sportShortfalls } from "./sport-balance";
import { MAX_PROGRAM_WORKOUTS_PER_DAY } from "./coach-program";
import { fusedSessionsWithSources } from "./load-fusion";
import { limitOn, unavailableOn } from "./limits";
import { prescriptionResponse } from "./modality-progress";
import { prepareModelPayload } from "./outbound";
import { askUntil, CoachProviderError, MAX_TASK_CHARS, type AzureConfig, type CoachResult } from "./provider";
import { basisOf } from "./reply";
import { keySessionBrief } from "./roadmap-candidate";
import type { ReplyStore, StoredSwimPlan } from "./reply-store";
import { swimAskAnswered } from "./swim-ask";
import { swimAvailability, swimTimeConflicts, swimTimeFits } from "./swim-availability";
import { BLOCK_REPEATS_SAYS, checkSwimBlock, COACH_SWIM_WRITER, dayNamesOf, parseSwimBlock, poolCourseOf, previousSwimsOf, swimBlockBrief, swimBlockRetryTask, swimLimitations, SWIM_BLOCK_SYSTEM, SWIM_BLOCK_TASK, type BlockCheck } from "./swim-block";
import { currentSwimDraft, swimPlanWeek, swimRevisionOf } from "./swim-plan";
import { replacementScope } from "./swim-writer";
import { checkSwimDraft, completeSwimFacts, parseSwimReply, previewDigestOf, setupFactsOf, smallerThanRecent, storedPreviewOf, swimFormOf, swimPlanBrief, swimStartOf, SWIM_PLAN_SYSTEM, SWIM_PLAN_TASK, SWIM_WEEKS, withProfileFacts, type SwimChoice, type SwimForm } from "./swim-choice";
import { elapsedPoolPace, planMovedOf, planPoolM, planShapeOf, poolLabel, poolToPlanFor, recentSwimsFromExport, swimFromExport, YARD_POOL_M } from "./swim-facts";
import { profileFactsOf, swimFactsBrief, swimProfileOfExport } from "./swim-profile-facts";
import { statedTexts } from "./swim-stated";
import { numbersNotGiven } from "./weekly-note";
import { carriedToThisWeek } from "./week-in-progress";
import { mergeUnavailable, MIN_SESSION_MINUTES, runDaysOf, weeklyTime } from "./week-layout";
import type { Ask } from "./week-run";
import { conversationFor, MIN_PROPOSAL_MS, REQUEST_BUDGET_MS, type NoteRequest, type NoteRequestDeps } from "./write-note-request";
import type { CoachStore } from "./coach-store";

/** What the swimming module's own preview of a setup came to: the plan it would write, or why it would not. */
export type SwimPreviewed =
  | { ok: true; preview: Parameters<typeof storedPreviewOf>[0] }
  | { ok: false; reason: "off" | "guidance" | "invalid" | "failed" };

export type SwimPlanDeps = {
  deadline?: number;
  store: CoachStore;
  /** Where the proposal is kept, written with the athlete's own client. */
  replies: ReplyStore;
  /** The athlete's own export, read with their own client. */
  readExport: NoteRequestDeps["readExport"];
  env: Record<string, string | undefined>;
  ask?: NoteRequestDeps["ask"];
  freshen?: NoteRequestDeps["freshen"];
  timezone?: string;
  scheduled?: { weekStart: string; garminEndsOn: string | null };
  /** The program week the linked layout will rewrite on acceptance. */
  rewritingWeek?: string;
  /** Asks the swimming module for its own preview of a setup: nothing is written. */
  previewSwim: (form: SwimForm) => Promise<SwimPreviewed>;
  /** Whether the swimming module can write a plan from the coach's swims at all: absent where that is not in question. When it cannot, nothing is asked of the model. */
  swimAvailable?: () => Promise<boolean>;
};

/** The proposals kept, read for the one still open for the athlete's state. */
const READ_LIMIT = 50;
/** How far back what the athlete wrote to the coach is read for their words about how they swim, and how many of their messages. */
const SAID_DAYS = 60;
const SAID_READ = 60;
/** What a swimming plan with no swimming in the season is, and a season shorter than the shortest plan. */
const MIN_PLAN_WEEKS = SWIM_WEEKS.min;
/** The least time left for the coach to write the weeks of swims, and for it to write them again when the first answer cannot be used. */
const MIN_BLOCK_MS = 40_000;
const RETRY_BLOCK_MS = 60_000;
/** Leaves the weekly layout its own budget within the 300-second scheduled route. */
const SCHEDULED_SWIM_BUDGET_MS = 110_000;
const askedBefore = (kept: readonly { ask: readonly string[] }[]): string[] => kept.filter((entry) => entry.ask.length > 0).at(-1)?.ask.slice() ?? [];
/** The athlete's active plan the new one takes the place of: one that is over, or one that is running and was written for another pool (`poolM`, with its shape and the day it started). */
type Replacing = { id: string; endedOn: string; poolM?: number; shape?: ReturnType<typeof planShapeOf>; startedOn?: string };

/**
 * Sets up a swimming plan for the athlete the store is for and keeps it for them to accept or decline, or keeps the questions it needs answered first. The coach decides what is the head coach's to decide: the days, the weeks, what the swimming is for and
 * every swim of it, which it writes once the athlete has said how they swim. The swimming module holds the swims to the athlete's strokes, equipment and pool, and previews them. Nothing is written before the athlete accepts. It is asked of the model once for the setup and
 * once for the swims, with the time the request has left, and what the calls cost is counted whatever comes of them.
 */
export async function swimPlanRequest(deps: SwimPlanDeps): Promise<NoteRequest> {
  const deadline = Math.min(deps.deadline ?? Infinity, Date.now() + (deps.scheduled ? SCHEDULED_SWIM_BUDGET_MS : REQUEST_BUDGET_MS));
  let state = await deps.store.state();
  if (!state) return { status: 404, body: { kind: "no_coach" } };
  if (!state.shared) return { status: 200, body: { kind: "stopped", reason: "not_shared" } };
  if (isExternallyProgrammed(state.intake, "swim")) return { status: 200, body: { kind: "stopped", reason: "externally_programmed" } };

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
  if (!deps.scheduled) {
    const carried = await carriedToThisWeek({ store: deps.store, state, raw: exported.payload, today, readExport: deps.readExport, ...(deps.freshen ? { freshen: deps.freshen } : {}), ...(deps.timezone ? { timezone: deps.timezone } : {}) });
    if (carried === "changed") return { status: 200, body: { kind: "failed", code: "state_changed" } };
    if (carried === "failed") return { status: 503, body: { kind: "failed", code: "not_kept" } };
    if (carried) state = carried;
  }
  if (!state.roadmap) return { status: 200, body: { kind: "stopped", reason: "no_roadmap" } };

  const head = headOf(state.roadmap.roadmap);
  const monday = mondayOfYmd(today);
  const midweekRevision = !deps.scheduled && monday < today && head.facts.start === monday
    ? swimRevisionOf(state.roadmap.roadmap, exported.payload, monday, today, state.intake) : null;
  const start = deps.scheduled?.weekStart ?? (midweekRevision ? monday : swimStartOf(today));
  const activeFrom = midweekRevision ? today : start;
  if (deps.scheduled && (start !== head.facts.start || start <= today)) return { status: 200, body: { kind: "failed", code: "state_changed" } };
  const weeks = head.skeleton.weeks.filter((week) => week.weekStart >= start);
  const maxWeeks = Math.min(SWIM_WEEKS.max, weeks.length);
  if (maxWeeks < MIN_PLAN_WEEKS) return { status: 200, body: { kind: "stopped", reason: "no_season" } };
  if (weeks.slice(0, maxWeeks).every((week) => (week.minutes.swim ?? 0) === 0 &&
    !decisionsFor(head.intents, week.weekStart).some((item) => item.modality === "swim" && item.minimum > 0))) {
    return { status: 200, body: { kind: "stopped", reason: "no_swim" } };
  }
  // Only acceptance replaces an active plan, never the comparison or preview.
  const rules = watchRulesFromIntake(state.intake);
  const planned = Array.isArray(exported.payload["swim_plans"]) ? (exported.payload["swim_plans"] as Record<string, unknown>[]) : [];
  const active = planned.find((plan) => plan["status"] === "active");
  const activeId = active && typeof active["id"] === "string" ? active["id"] : null;
  const activeEnds = active && typeof active["ends_on"] === "string" ? active["ends_on"] : null;
  const statedPool = poolToPlanFor(exported.payload, state.intake, rules);
  const activePool = active ? planPoolM(active) : null;
  const movedOf = (pool: typeof statedPool, payload: Record<string, unknown>) => (active ? planMovedOf(active, { pool: pool?.basis === "stated" ? pool.poolM : null, profile: swimProfileOfExport(payload) }) : null);
  const revision = midweekRevision ?? swimRevisionOf(state.roadmap.roadmap, exported.payload, start, today, state.intake);
  const moved = activePool !== null && (movedOf(statedPool, exported.payload) !== null || revision !== null);
  const replacing: Replacing | null = activeId && activeEnds ? (activeEnds < (deps.scheduled ? start : today) ? { id: activeId, endedOn: activeEnds } : moved ? { id: activeId, endedOn: activeEnds, poolM: activePool, shape: planShapeOf(active!), startedOn: typeof active!["started_on"] === "string" ? (active!["started_on"] as string) : today } : null) : null;
  if (active && !replacing) return { status: 200, body: { kind: "stopped", reason: "has_plan" } };
  if (midweekRevision && (!replacing || !Number.isInteger(active?.revision))) return { status: 200, body: { kind: "stopped", reason: "has_plan" } };

  const basis = basisOf(head.id, state.intake);
  let kept: Awaited<ReturnType<ReplyStore["swimProposals"]>>;
  try {
    kept = await deps.replies.swimProposals("1970-01-01T00:00:00Z", READ_LIMIT);
  } catch {
    return { status: 503, body: { kind: "failed", code: "not_read" } };
  }
  // A plan whose first day has gone cannot be written (the module takes a start of today or later) and cannot be accepted: it is decided stale, so that it does not stand for a plan that can be. So is a plan the coach did not write the swims of: the plans kept before
  // the coach wrote them were made from facts the athlete had not been asked for, and are put again as the questions and the swims.
  const unusable = (entry: (typeof kept)[number]): boolean => entry.status === "pending" && entry.plan !== null && !currentSwimDraft(entry.plan, today);
  for (const entry of kept) if (unusable(entry)) await deps.replies.decide(entry.id, "stale").catch(() => false);
  const standing = kept.filter((entry) => entry.status === "pending" && entry.basis === basis && entry.plan !== null && !unusable(entry)).at(-1);
  if (standing?.plan) {
    const available = swimAvailability(state.intake, exported.payload, today, fusedSessionsWithSources(exported.payload, rules), deps.rewritingWeek);
    if (swimTimeFits(available, standing.plan)) return { status: 200, body: { kind: "already", status: standing.status } };
    await deps.replies.decide(standing.id, "stale");
  }
  const openQuestions = kept.filter((entry) => entry.basis === basis && entry.status === "pending" && entry.plan === null);
  if (deps.scheduled && openQuestions.length && !await swimAskAnswered(deps.replies, openQuestions)) return { status: 200, body: { kind: "asked" } };
  // Where the swimming module cannot write a plan from the coach's swims, nothing is asked: it is said before the model is paid for.
  if (deps.swimAvailable && !(await deps.swimAvailable().catch(() => false))) return { status: 200, body: { kind: "stopped", reason: "not_available" } };

  let garminEndsOn = deps.scheduled?.garminEndsOn ?? null;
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
  const pool = poolToPlanFor(raw, state.intake, rules);
  if (pool === null) return { status: 200, body: { kind: "stopped", reason: "no_pool" } };
  const poolM = pool.poolM;
  const reconsider = deps.freshen ? swimRevisionOf(state.roadmap.roadmap, raw, start, today, state.intake) : revision;
  if (midweekRevision && !reconsider) return { status: 200, body: { kind: "stopped", reason: "has_plan" } };
  if (replacing?.poolM !== undefined && movedOf(pool, raw) === null && !reconsider) return { status: 200, body: { kind: "stopped", reason: "has_plan" } };
  // The swims the coach writes are in whole lengths of a pool in metres: a pool in yards is said before anything is asked.
  if (Math.abs(poolM - YARD_POOL_M) < 0.15 || poolCourseOf(poolM) === null) return { status: 200, body: { kind: "stopped", reason: "yard_pool" } };
  const remaining = () => deadline - Date.now();
  const left = remaining();
  if (left < MIN_PROPOSAL_MS) return { status: 200, body: { kind: "failed", code: "no_time" } };

  const externalRuns = isExternallyProgrammed(state.intake, "run");
  let athlete: ReturnType<typeof athleteSkeleton>;
  try {
    athlete = athleteSkeleton(raw, state.intake, { asOf: today, externalRuns });
  } catch {
    return { status: 200, body: { kind: "failed", code: "facts" } };
  }
  const sessions = fusedSessionsWithSources(raw, rules);
  const available = swimAvailability(state.intake, raw, today, sessions, deps.rewritingWeek);
  const completed = loggedSessions(completedWeek(sessions, start, today, raw).doneSoFar);
  const done = completed.filter((session) => session.modality === "swim");
  const unavailable = mergeUnavailable(head.unavailable, athlete.unavailable);
  const conversation = await conversationFor(deps.store, deps.replies, deps.timezone, { state });
  const memory = intakeToLedger(state.intake, today);
  // What they answered the coach and wrote to it lately is theirs too, and is read for the same facts as what they put in their intake. A plan being replaced was set up from what they said when it began, so it is read back to then. When it cannot be read the plan is made from the rest.
  const saidDays = Math.max(SAID_DAYS, replacing?.startedOn ? Math.ceil((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${replacing.startedOn}T00:00:00Z`)) / 86_400_000) + 1 : 0);
  const said = await deps.replies.replies(`${addDaysToYmd(today, -saidDays)}T00:00:00Z`, SAID_READ).catch(() => []);
  const texts = [...statedTexts(memory, today), ...said.map((reply) => reply.text)];
  // What they wrote after the coach first asked them, since the last plan it made, is read as the answer to it: the questions are put again when something is still missing, and what they answered stands.
  const sincePlan = kept.slice(kept.map((entry) => entry.plan !== null).lastIndexOf(true) + 1).find((entry) => entry.plan === null);
  const answers = sincePlan ? said.filter((reply) => Date.parse(reply.recordedAt) > Date.parse(sincePlan.createdAt)).map((reply) => reply.text) : [];
  const recent = recentSwimsFromExport(raw, rules);
  const progress = swimFromExport(raw, rules);
  const metresPerMinute = elapsedPoolPace(raw, rules);
  const keySessions = keySessionBrief(head);
  const priorities = withOngoingGoals(head.facts.events, state.intake, start).filter((event) => relevantFrom(event, start))
    .map((event) => isOngoingGoal(event) ? ongoingGoalBrief(event) :
      { name: event.name, date: event.date, kind: event.kind, priority: event.priority, ...eventBrief(event) });
  const fixedMinutes = commitmentsFromIntake(state.intake, { held: true });
  const toldRuns = externalRuns ? toldRunsOf(state.intake) : [];
  const skeleton = weeks.slice(0, maxWeeks).map((week) => {
    const decisions = decisionsFor(head.intents, week.weekStart);
    const phase = head.intents.find((entry) => entry.from <= week.weekStart && entry.until >= week.weekStart);
    const booked = bookedWeek(raw, week.weekStart, today, week.weekStart === deps.rewritingWeek);
    const issued = swimPlanWeek(raw, week.weekStart, today, state.intake)?.sessions;
    const commitments = decisions.filter((item) => item.modality === "swim");
    const otherDays = decisions.filter((item) => item.modality !== "swim" && item.day)
      .map(({ modality, day, metric, minimum }) => ({ modality, day, metric, minimum }));
    const paused = commitments.some((item) => item.metric === "pause");
    const keys = keySessions.get(week.weekStart);
    const target = keys?.longestSwimMetres ?? null;
    const alreadyMet = week.weekStart === start && target !== null && target > 0 && done.some((session) => (session.metres ?? 0) >= target);
    const completedMinutes = week.weekStart === start ? done.reduce((total, swim) => total + swim.minutes, 0) : 0;
    return {
      weekStart: week.weekStart, kind: week.kind, swimMinutes: Math.max(0, (week.minutes.swim ?? 0) - completedMinutes), total: week.total,
      minutes: week.minutes,
      ...(keys?.longRideMinutes !== undefined && { longestRideMinutes: keys.longRideMinutes,
        longRideBasis: keys.longRideBasis, supportingRideMinutes: Math.max(0, week.minutes.bike - keys.longRideMinutes) }),
      ...(phase && { objective: phase.objective, protectedSports: phase.protect,
        raceFocus: phaseRaceFocus(phase, state.intake, conversation?.performance) }),
      ...(decisions.length && { decisions }),
      ...(week.weekStart === start && completed.length && { completed }),
      ...(booked.length && { booked }),
      ...(issued?.length && { existingVisits: issued.map(({ date, minutes, metres }) => ({ date, minutes, metres })) }),
      ...(externalRuns && { datedRuns: toldRunsInWeek(toldRuns, week.weekStart), movedFrom: movedRunDays(toldRuns, week.weekStart) }),
      ...(available && { availableSwimMinutes: available(week.weekStart) }),
      ...(otherDays.length ? { otherDays } : {}),
      commitments, longestSwimMetres: paused || alreadyMet ? null : target,
      longestSwimBasis: paused || alreadyMet ? undefined : keys?.longestSwimBasis,
    };
  });
  const runDays = externalRuns ? runDaysOf(state.intake, athlete.runner.usualRunDays) : [];
  const runKinds = new Map(runScheduleFromIntake(state.intake).map((run) => [run.day, run.kind]));
  const runSource = runSourceFromIntake(state.intake) ?? "another coach";
  const held = runDays.map((day) => ({ day, kind: `run set by ${runSource}${runKinds.get(day) ? `: ${runKinds.get(day)}` : ""}` }));
  const profile = (raw["profile"] ?? {}) as Record<string, unknown>;
  const swimProfile = swimProfileOfExport(raw);
  const response = prescriptionResponse(athlete.progress);
  const prepared = prepareModelPayload({
    today, context: assembleCoachContext(contextInputFromExport(raw), memory), memory, limitations: athlete.avoid,
    identity: [typeof profile["display_name"] === "string" ? (profile["display_name"] as string) : ""],
    brief: swimPlanBrief({
      response,
      priorities, fixedMinutes, externalPrograms: athlete.externalPrograms,
      ...(athlete.availability.stated && { statedWeeklyMinutes: athlete.availability.weeklyMinutes }),
      today, start, maxWeeks, skeleton, recent, reconsider, poolM, unavailable, sessionLimits: athlete.sessionLimits,
      ...(externalRuns ? { held } : {}),
      program: skeleton.flatMap(({ weekStart }) => programDaysFromExport(raw, weekStart).map((program) => ({ weekStart, ...program }))),
      usualDays: usualTrainingDays(sessions, start), conversation, asked: askedBefore(kept), known: swimFactsBrief(swimProfile),
      ...(replacing?.poolM !== undefined && replacing.shape ? { replacing: { poolM: replacing.poolM, endsOn: replacing.endedOn, weekdays: replacing.shape.weekdays, sessionMinutes: replacing.shape.sessionMinutes, goal: replacing.shape.goal } } : {}),
      ...(garminEndsOn ? { garminEndsOn } : {}),

    }),
  }, { granted: true, garmin: true });

  let billed = 0;
  let answered = 0;
  const ledger = storedLedger(deps.store, (amount) => { billed += amount; });
  const billing = billingReplies(deps.replies, ledger);
  const asked = (call: Parameters<Ask>[0], timeLeft: number): Promise<CoachResult> => askUntil(deadline, deps.ask)({ ...config, timeoutMs: Math.min(APP_CALL_TIMEOUT_MS, timeLeft) }, call, { ledger });
  // What the calls cost is counted as it is billed, and not from what comes back: an answer that was paid for and then refused has a cost and no result.
  const spent = (): number => Math.max(answered, billed);
  try {
    let result: CoachResult;
    try {
      const task = reconsider ? `${SWIM_PLAN_TASK} Cover all remaining swims through ${reconsider.lastDate}. Use reconsider and its changes to resolve the dated gaps in issued workouts. Allow time for rests at recorded pace, not a faster assumed pace.` : SWIM_PLAN_TASK;
      result = await asked({ system: SWIM_PLAN_SYSTEM, task, prepared, day: today }, left);
    } catch (error) {
      await billing.keepCost(billed, "swim").catch(() => console.error("Coach cost not saved"));
      return { status: 200, body: { kind: "failed", code: error instanceof CoachProviderError ? error.code : "error" } };
    }
    answered += result.costUsd;
    const read = parseSwimReply(result.text);
    if ("errors" in read) {
      await billing.keepCost(spent(), "swim").catch(() => console.error("Coach cost not saved"));
      return { status: 200, body: { kind: "failed", code: "not_read" } };
    }
    // The plan was read before the model was asked, and the athlete may have changed it, or turned sharing off, since: what is made for a state that is not theirs now is paid for and not kept.
    const stillTheirs = async (): Promise<boolean> => {
      const now = await deps.store.state();
      return !!now && now.shared && !!now.roadmap && basisOf(headOf(now.roadmap.roadmap).id, now.intake) === basis;
    };
    const keepQuestions = async (questions: readonly string[]): Promise<NoteRequest> => {
      if (!(await stillTheirs())) {
        await billing.keepCost(spent(), "swim").catch(() => console.error("Coach cost not saved"));
        return { status: 200, body: { kind: "failed", code: "state_changed" } };
      }
      const stored = await billing.keepSwim({ basis, ask: questions, costUsd: spent() });
      return stored.already ? { status: 200, body: { kind: "already", status: stored.status } } : { status: 200, body: { kind: "asked" } };
    };
    if ("ask" in read) return await keepQuestions(read.ask);

    const bounds = { maxWeeks, poolM, sessionLimits: athlete.sessionLimits, texts, answers };
    let checked = checkSwimDraft(read.draft, bounds);
    if (!checked.ok) {
      console.error(JSON.stringify({ event: "coach_swim_refused", reasons: checked.reasons.slice(0, 8).map((reason) => reason.slice(0, 160)) }));
      await billing.keepCost(spent(), "swim").catch(() => console.error("Coach cost not saved"));
      return { status: 200, body: { kind: "refused" } };
    }
    // Only the head coach can move visits. Correct dates before asking for sets.
    const calendar = (choice: SwimChoice) => courseWeekRequests(start, choice.weeks, choice.weekdays, choice.weekdaysByWeek)
      .map((week) => week.slots.map((slot) => slot.dateISO));
    const timeConflicts = (choice: SwimChoice) => {
      const fallback = metresPerMinute ? MIN_SESSION_MINUTES : choice.sessionMinutes;
      return swimTimeConflicts(available, calendar(choice).flatMap((dates, week) => dates.map((date, i) =>
        ({ date, minutes: choice.allocationByWeek?.[week]?.visitMinutes[i] ?? fallback }))), fallback);
    };
    const conflicts = (choice: SwimChoice) => [...timeConflicts(choice), ...calendar(choice).flatMap((dates, index) => {
      const { weekStart, commitments } = skeleton[index]!;
      const logged = weekStart === start ? done : [];
      const allocation = choice.allocationByWeek?.[index];
      const visits = dates.map((date, i) => ({ date, day: DAYS[isoWeekdayYmd(date)]!, modality: "swim" as const,
        minutes: allocation?.visitMinutes[i] ?? choice.sessionMinutes }));
      const sessions = [...logged, ...visits];
      const gaps = commitments.filter((item) => ["sessions", "trainingDays", "pause"].includes(item.metric) &&
        shortfall(sessionCheck(item, weekStart, sessions, logged.length ? "mixed" : "scheduled")));
      return [
        ...dates.filter((date) => (midweekRevision && date <= today) || unavailableOn(unavailable, "swim", date)).map((date) => `Unavailable on ${date}`),
        ...visits.flatMap(({ date, day, minutes }) => {
          const limit = limitOn(athlete.sessionLimits, "swim", day, date);
          return limit !== null && minutes > limit && (allocation || !metresPerMinute) ? [`${date}: allow at most ${limit} min.`] : [];
        }),
        ...gaps.map((item) => `${weekStart}: ${item.metric} ${item.minimum}${item.day ? ` on ${item.day}` : ""}`),
      ];
    })];
    const otherWork = (choice: SwimChoice, index: number, swimming: number) => {
      const week = skeleton[index]!;
      const other = choice.allocationByWeek?.[index]?.otherSessions;
      const decisions = week.decisions ?? [];
      const excluded = discretionarySports(decisions);
      excluded.add("swim"); // Dated visits are compared separately against the remaining pool time.
      for (const item of decisions) if (item.metric === "pause") excluded.add(item.modality);
      for (const program of athlete.externalPrograms) excluded.add(program.modality);
      const sessions = [...(week.completed ?? []), ...(week.booked ?? []), ...(other ?? [])];
      const { total } = weeklyTime([...sessions, { modality: "swim", minutes: swimming }], { fixedMinutes, externalPrograms: athlete.externalPrograms });
      const excess = other && athlete.availability.stated ? Math.max(0, total - athlete.availability.weeklyMinutes) : 0;
      return { total, excess, gaps: other ? sportShortfalls(weeks[index]!, sessions, excluded) : [] };
    };
    const tradeoffs = (choice: SwimChoice) => calendar(choice).flatMap((dates, index) => {
      const week = skeleton[index]!;
      const allocation = choice.allocationByWeek?.[index];
      const swimming = allocation ? allocation.visitMinutes.reduce((sum, n) => sum + n, 0) : dates.length * choice.sessionMinutes;
      const { total, excess, gaps } = otherWork(choice, index, swimming);
      const clashes = allocation?.otherSessions?.flatMap(({ modality, day, minutes }) => {
        const date = addDaysToYmd(week.weekStart, DAYS.indexOf(day));
        const limit = limitOn(athlete.sessionLimits, modality, day, date);
        return date < today || unavailableOn(unavailable, modality, date) || (limit !== null && minutes > limit) ||
          athlete.externalPrograms.some((program) => program.modality === modality) ? [`${date}: recheck ${modality} against stated availability and ownership.`] : [];
      }) ?? [];
      for (const day of DAYS) {
        if ((allocation?.otherSessions?.filter((session) => session.day === day).length ?? 0) > MAX_PROGRAM_WORKOUTS_PER_DAY) {
          clashes.push(`${week.weekStart} ${day}: only ${MAX_PROGRAM_WORKOUTS_PER_DAY} program workouts fit.`);
        }
      }
      if (excess) clashes.push(`${week.weekStart}: the proposed mix totals ${total} min, above ${athlete.availability.weeklyMinutes} stated.`);
      const changed = (allocation || swimming > week.swimMinutes) && materialWeekGap(swimming, week.swimMinutes);
      if (allocation?.why || !(changed || gaps.length)) return clashes;
      return [...clashes, `${week.weekStart}: ${dates.length} visits take ${swimming} min vs ${week.swimMinutes} planned. ${gaps.map((gap) => gap.comparison).join("; ")} Rebalance visits or explain the trade-off in allocationByWeek.why.`];
    });
    const required = conflicts(checked.choice);
    const issues = [...required, ...tradeoffs(checked.choice)];
    const retrySetup = issues.length > 0 && remaining() >= RETRY_BLOCK_MS;
    if (retrySetup) {
      if (!(await stillTheirs())) {
        await billing.keepCost(spent(), "swim");
        return { status: 200, body: { kind: "failed", code: "state_changed" } };
      }
      try {
        const task = `${SWIM_PLAN_TASK} Keep the same block length and facts. Resolve these conflicts: ${issues.join("; ")}`;
        const revised = await asked({ system: SWIM_PLAN_SYSTEM, prepared, day: today, task: task.slice(0, MAX_TASK_CHARS) }, remaining() - MIN_BLOCK_MS);
        answered += revised.costUsd;
        const next = parseSwimReply(revised.text);
        if ("ask" in next && required.length) return await keepQuestions(next.ask);
        if ("draft" in next) {
          const { weekdays, weekdaysByWeek, sessionMinutes, allocationByWeek } = next.draft.choice;
          const revisedDays = checkSwimDraft({ ...read.draft, choice: { ...checked.choice, weekdays, weekdaysByWeek, sessionMinutes, allocationByWeek } }, bounds);
          const keepsAllocation = !checked.choice.allocationByWeek || (allocationByWeek &&
            checked.choice.allocationByWeek.every((week, index) => !week.otherSessions || allocationByWeek[index]?.otherSessions));
          if (revisedDays.ok && keepsAllocation && !conflicts(revisedDays.choice).length && (required.length || !tradeoffs(revisedDays.choice).length)) checked = revisedDays;
          else console.warn(JSON.stringify({ event: "coach_swim_setup_shortfall", valid: revisedDays.ok }));
        } else if (required.length) {
          await billing.keepCost(spent(), "swim");
          return { status: 200, body: { kind: "failed", code: "not_read" } };
        }
      } catch (error) {
        if (required.length || !(error instanceof CoachProviderError)) throw error;
        console.warn(JSON.stringify({ event: "coach_swim_balance_unreviewed" }));
      }
    }
    if (timeConflicts(checked.choice).length) {
      await billing.keepCost(spent(), "swim");
      return { status: 200, body: { kind: "refused" } };
    }
    // The swimming module needs how far they swim without stopping, their strokes, their equipment and their level, and none has a default: each they have not said is asked for, all in one go.
    // What they have kept in the application of how they swim stands for what the plan is made from, and what the coach asked before is asked only of what it does not hold.
    const complete = completeSwimFacts(withProfileFacts(checked.facts, profileFactsOf(swimProfile)));
    if ("ask" in complete) return await keepQuestions(complete.ask);
    const facts = complete.facts;
    // The module makes no pool plan from less than one length without stopping: that is said, and is not retried as a plan that could not be made.
    if (facts.comfortableMetres.value < poolM) {
      await billing.keepCost(spent(), "swim").catch(() => console.error("Coach cost not saved"));
      return { status: 200, body: { kind: "stopped", reason: "too_short" } };
    }
    // The swims the coach writes are in whole lengths of a pool in metres: a pool in yards is stopped before anything is asked (`yard_pool`, above).
    // The swims themselves: written from the facts the athlete has now said, held to them and to the pool by the swimming module's own compile, and asked once more with what was wrong when the first answer cannot be used, or when the weeks repeat.
    if (remaining() < MIN_BLOCK_MS) {
      await billing.keepCost(spent(), "swim").catch(() => console.error("Coach cost not saved"));
      return { status: 200, body: { kind: "failed", code: "no_time" } };
    }
    if (!(await stillTheirs())) {
      await billing.keepCost(spent(), "swim").catch(() => console.error("Coach cost not saved"));
      return { status: 200, body: { kind: "failed", code: "state_changed" } };
    }
    const choice = checked.choice;
    const dates = calendar(choice);
    const visitMinutes = new Map(dates.flatMap((week, w) => week.map((date, i) =>
      [date, choice.allocationByWeek?.[w]?.visitMinutes[i] ?? choice.sessionMinutes] as const)));
    const allocated = dates.map((week, index) => choice.allocationByWeek?.[index]?.visitMinutes.reduce((sum, n) => sum + n, 0)
      ?? (week.length ? skeleton[index]!.swimMinutes : 0));
    const timing = { sessionMinutes: choice.sessionMinutes, visitMinutes };
    if ((reconsider && reconsider.lastDate >= addDaysToYmd(start, choice.weeks * 7)) ||
      (midweekRevision && (!choice.weekdaysByWeek || dates[0]!.some((date) => date <= today)))) {
      await billing.keepCost(spent(), "swim");
      return { status: 200, body: { kind: "refused" } };
    }
    const lastWeeks = (progress?.weeks ?? []).slice(-2).map((week) => week.metres);
    const recentWeekMetres = lastWeeks.length > 0 && Math.max(...lastWeeks) > 0 ? Math.max(...lastWeeks) : null;
    const block = prepareModelPayload({
      today, context: assembleCoachContext(contextInputFromExport(raw), memory), memory, limitations: athlete.avoid,
      identity: [typeof profile["display_name"] === "string" ? (profile["display_name"] as string) : ""],
      brief: swimBlockBrief({
        response,
        reconsider,
        today, start, weeks: choice.weeks, ...(!choice.weekdaysByWeek ? { days: dayNamesOf(choice.weekdays) } : {}), poolM, goal: choice.goal,
        facts: { comfortableMetres: facts.comfortableMetres.value, level: facts.experience.value, strokes: facts.strokes.value, equipment: facts.equipment.value },
        season: skeleton.slice(0, choice.weeks).map(({ weekStart, kind, commitments, longestSwimMetres, longestSwimBasis, availableSwimMinutes, objective, protectedSports }, index) => ({
          weekStart, kind, swimMinutes: allocated[index]!, commitments, longestSwimMetres, longestSwimBasis, objective, protectedSports,
          ...(choice.allocationByWeek && { visitMinutes: choice.allocationByWeek[index]!.visitMinutes }),
          ...(availableSwimMinutes !== undefined && { availableSwimMinutes }),
          ...(choice.weekdaysByWeek ? { dates: dates[index] } : {}),
          aboutMetres: metresPerMinute ? Math.round((allocated[index]! * metresPerMinute) / 50) * 50 : null,
        })),
        recent, metresPerMinute,
        ...(progress ? { progress: { weeks: progress.weeks.filter((week) => week.swims > 0).slice(-8).map(({ weekStart, swims, metres, movingMinutes, pacePer100m }) => ({ weekStart, swims, metres, movingMinutes, pacePer100m })), ...(progress.pace ? { pace: progress.pace } : {}) } } : {}),
        previous: previousSwimsOf(raw), unavailable, sessionLimits: athlete.sessionLimits, conversation,
        ...(garminEndsOn ? { garminEndsOn } : {}),
      }),
    }, { granted: true, garmin: true });
    const judge = (text: string): { ok: true; checked: Extract<BlockCheck, { ok: true }> } | { ok: false; reasons: string[] } => {
      const swims = parseSwimBlock(text, block.payload.brief);
      if ("errors" in swims) return { ok: false, reasons: swims.errors };
      const checkedBlock = checkSwimBlock(swims.draft, { start, weeks: choice.weeks, weekdays: choice.weekdays, weekdaysByWeek: choice.weekdaysByWeek, ...timing,
        poolM, facts, limitations: swimLimitations(raw), sessionLimits: athlete.sessionLimits, unavailable, metresPerMinute, recentWeekMetres, longestSwimTargets: skeleton.slice(0, choice.weeks).map((week) => week.longestSwimMetres) });
      if (!checkedBlock.ok) return { ok: false, reasons: checkedBlock.reasons };
      const reasons = swimTimeConflicts(available, checkedBlock.swims.map((visit) =>
        ({ date: visit.date, minutes: visit.minutes ?? visitMinutes.get(visit.date) ?? choice.sessionMinutes })), choice.sessionMinutes);
      return reasons.length ? { ok: false, reasons } : { ok: true, checked: checkedBlock };
    };
    let swimsAnswer: CoachResult;
    try {
      swimsAnswer = await asked({ system: SWIM_BLOCK_SYSTEM, task: SWIM_BLOCK_TASK, prepared: block, day: today }, remaining());
    } catch (error) {
      await billing.keepCost(spent(), "swim").catch(() => console.error("Coach cost not saved"));
      return { status: 200, body: { kind: "failed", code: error instanceof CoachProviderError ? error.code : "error" } };
    }
    answered += swimsAnswer.costUsd;
    let judged = judge(swimsAnswer.text);
    // An answer that cannot be used, or whose weeks repeat, is asked for once more: the repeating weeks stand when the second answer is no better or cannot be had, since the athlete may have asked for them.
    type Usable = Extract<BlockCheck, { ok: true }>;
    type Visit = { date: string; minutes: number | null; metres: number };
    const checks = (swims: readonly Visit[]) => skeleton.slice(0, choice.weeks).flatMap(({ weekStart, commitments }) => {
      const pool = swims.filter((swim) => mondayOfYmd(swim.date) === weekStart);
      const logged = weekStart === start ? done : [];
      const sessions = [...logged, ...pool.map(({ date, minutes, metres }) => ({ day: DAYS[isoWeekdayYmd(date)]!, modality: "swim" as const, minutes: minutes ?? 0, metres }))];
      return commitments.map((item) => {
        const check = sessionCheck(item, weekStart, sessions, logged.length ? "mixed" : "scheduled");
        return item.metric === "minutes" && pool.some((swim) => swim.minutes === null)
          ? { ...check, status: "unknown" as const, value: null } : check;
      });
    });
    const balance = (block: Usable) => allocated.map((planned, index) => {
      const { weekStart } = skeleton[index]!;
      const visits = block.swims.filter((swim) => mondayOfYmd(swim.date) === weekStart);
      const actual = visits.reduce((sum, visit) => sum + (visit.minutes ?? visitMinutes.get(visit.date) ?? choice.sessionMinutes), 0);
      const mix = otherWork(choice, index, actual);
      const drift = materialWeekGap(actual, planned) && (!!choice.allocationByWeek || actual > planned);
      const shifted = choice.allocationByWeek ? changedVisits(visits, visitMinutes) : [];
      return { weekStart, actual, planned, mix, drift, shifted };
    });
    const gaps = (block: Usable) => [
      ...decisionGaps(checks(block.swims)),
      ...balance(block).flatMap(({ weekStart, actual, planned, mix, drift, shifted }) => [
        { key: `pool:${weekStart}`, amount: drift ? Math.abs(actual - planned) : 0 },
        { key: `excess:${weekStart}`, amount: mix.excess },
        ...shifted.map(({ date, minutes, expected }) => ({ key: `visit:${date}`, amount: Math.abs(minutes - expected) })),
      ]),
      ...(block.notes.roadmapSwimTargetShortfalls ?? []).map((gap) =>
        ({ key: gap.weekStart, amount: gap.targetMetres - gap.proposedMetres })),
      { key: "repeated", amount: Number(block.notes.repeats) },
      { key: "firstWeekRise", amount: block.notes.firstWeek?.metres ?? 0 },
    ];
    const wanted = (answer: typeof judged): string[] | null => {
      if (!answer.ok) return answer.reasons;
      const reasons = checks(answer.checked.swims).filter(shortfall).map(({ weekStart, value, decision }) =>
        `${weekStart}: ${decision.metric} ${value}, expected ${decision.minimum}.`);
      for (const { weekStart, actual, planned, mix, drift, shifted } of balance(answer.checked)) {
        if (drift || mix.excess) reasons.push(`${weekStart}: sets take about ${actual} min vs ${planned} allocated by the Head Coach.${mix.excess ? ` The full week is ${mix.excess} min over stated time.` : ""} Reconsider sets, not dates, pace or rests.`);
        for (const { date, minutes, expected } of shifted) reasons.push(`${date}: sets take about ${minutes} min vs ${expected} allocated. Keep dates and rests.`);
      }
      if (reconsider) for (const gap of answer.checked.notes.roadmapSwimTargetShortfalls ?? []) {
        reasons.push(`${gap.weekStart}: longest workout ${gap.proposedMetres} m, target ${gap.targetMetres} m.`);
      }
      if (answer.checked.notes.repeats) reasons.push(BLOCK_REPEATS_SAYS);
      return reasons.length ? reasons : null;
    };
    const again = wanted(judged);
    if (again) {
      console.error(JSON.stringify({ event: "coach_swim_refused", attempt: 1,
        reasons: judged.ok ? ["review planned swims"] : again.slice(0, 8).map((reason) => reason.slice(0, 160)) }));
      if (!retrySetup && remaining() >= RETRY_BLOCK_MS) {
        try {
          swimsAnswer = await asked({ system: SWIM_BLOCK_SYSTEM, task: swimBlockRetryTask(again), prepared: block, day: today }, remaining());
          answered += swimsAnswer.costUsd;
          const second = judge(swimsAnswer.text);
          if (!second.ok) console.error(JSON.stringify({ event: "coach_swim_refused", attempt: 2, reasons: second.reasons.slice(0, 8).map((reason) => reason.slice(0, 160)) }));
          if (!judged.ok || (second.ok && improves(gaps(judged.checked), gaps(second.checked)))) judged = second;
        } catch {
          // The first answer's outcome stands.
        }
      }
    }
    if (!judged.ok) {
      await billing.keepCost(spent(), "swim").catch(() => console.error("Coach cost not saved"));
      return { status: 200, body: { kind: "refused" } };
    }
    const written = judged.checked;

    // A retry can be better than the first draft and still be worse than
    // the booked swims. Keep those bookings unless the handoff improves.
    if (reconsider && movedOf(pool, raw) === null) {
      const changes = [reconsider, ...reconsider.changes];
      const booked = skeleton.slice(0, choice.weeks).flatMap(({ weekStart }) => {
        const week = swimPlanWeek(raw, weekStart, today, state.intake);
        return week ? [{ weekStart, sessions: week.sessions }] : [];
      });
      const handoffGaps = (swims: readonly Visit[]) => [
        ...decisionGaps(checks(swims).filter((item) => booked.some((week) => week.weekStart === item.weekStart))),
        ...changes.map(({ weekStart, targetMetres }) => {
          const longest = Math.max(0, ...(weekStart === start ? done.map((swim) => swim.metres ?? 0) : []),
            ...swims.filter((swim) => mondayOfYmd(swim.date) === weekStart).map((swim) => swim.metres));
          return { key: weekStart, amount: (targetMetres ?? 0) - longest };
        }),
        ...changes.flatMap(({ weekStart, reducedVisits }) => reducedVisits !== undefined
          ? [{ key: `visits:${weekStart}`, amount: Math.abs(swims.filter((swim) => mondayOfYmd(swim.date) === weekStart).length - reducedVisits) }] : []),
      ];
      const conflicting = new Set(changes.flatMap((change) => change.conflicts ?? []));
      const issued = booked.flatMap(({ sessions }) => sessions.filter(({ date }) => !conflicting.has(date))
        .map(({ date, minutes, metres }) => ({ date, minutes, metres: metres! })));
      // The replacement passed checkSwimBlock against days and session limits.
      // An empty week only resolves a clash when no eligible dates remain or swimming is paused.
      const noDatesLeft = (weekStart: string) => DAYS.every((_, index) => {
        const date = addDaysToYmd(weekStart, index);
        return (midweekRevision && date <= today) || unavailableOn(unavailable, "swim", date);
      });
      const resolved = changes.flatMap(({ weekStart, conflicts }) => conflicts?.length &&
        (written.swims.some((swim) => mondayOfYmd(swim.date) === weekStart) || noDatesLeft(weekStart) ||
          skeleton.find((week) => week.weekStart === weekStart)?.commitments.some((item) => item.metric === "pause"))
        ? [{ key: `availability:${weekStart}`, amount: conflicts.length }] : []);
      if (!improves([...handoffGaps(issued), ...resolved], handoffGaps(written.swims))) {
        await billing.keepCost(spent(), "swim");
        return { status: 200, body: { kind: "stopped", reason: "has_plan" } };
      }
    }

    const course = midweekRevision ? { ...written.course, calendarWeeks: true as const } : written.course;
    const form = swimFormOf(choice, facts, activeFrom, course, replacing?.id);
    if (replacing && typeof active?.revision === "number") {
      form.replacePlanRevision = String(active.revision);
      const scope = replacementScope(active.definition, raw.swim_workouts, replacing.id, activeFrom, !!midweekRevision);
      if (midweekRevision && !scope) {
        await billing.keepCost(spent(), "swim");
        return { status: 200, body: { kind: "failed", code: "state_changed" } };
      }
      if (scope) form.replaceScope = scope;
    }
    const previewed = await deps.previewSwim(form);
    if (!previewed.ok) {
      console.error(JSON.stringify({ event: "coach_swim_not_previewed", reason: previewed.reason }));
      await billing.keepCost(spent(), "swim").catch(() => console.error("Coach cost not saved"));
      if (previewed.reason === "off") return { status: 200, body: { kind: "stopped", reason: "not_available" } };
      return previewed.reason === "guidance" ? { status: 200, body: { kind: "stopped", reason: "too_short" } } : { status: 200, body: { kind: "refused" } };
    }
    const preview = storedPreviewOf(previewed.preview, new Map(written.swims.map((swim) =>
      [swim.date, swim.minutes ?? (choice.allocationByWeek ? visitMinutes.get(swim.date) ?? null : null)])), written.course);
    if (!swimTimeFits(available, { preview, sessionMinutes: choice.sessionMinutes })) {
      await billing.keepCost(spent(), "swim");
      return { status: 200, body: { kind: "refused" } };
    }
    if (!(await stillTheirs())) {
      await billing.keepCost(spent(), "swim").catch(() => console.error("Coach cost not saved"));
      return { status: 200, body: { kind: "failed", code: "state_changed" } };
    }
    // Figures in the reasons that are in neither what the coach was given nor the plan itself, for the athlete to look at.
    const given = [prepared, block].map((payload) => {
      const body = JSON.parse(withoutCoachsWords(payload.body)) as Record<string, unknown>;
      delete body["catalog"];
      return body;
    });
    const changes = balance(written).flatMap(({ actual, planned, drift, mix, shifted }, index) => {
      const week = skeleton[index]!;
      const allocation = choice.allocationByWeek?.[index];
      if (!drift && !shifted.length && !mix.excess && !mix.gaps.length && !allocation?.why && !materialWeekGap(planned, week.swimMinutes)) return [];
      const comparison = `Week of ${week.weekStart}: the swims take about ${actual} min, compared with ${week.swimMinutes} min remaining in the season plan.`;
      return [[comparison, drift && planned !== week.swimMinutes && `The weekly estimate was ${planned} min.`,
        ...shifted.map(({ date, minutes, expected }) => `${date}: about ${minutes} min instead of ${expected}.`),
        mix.excess > 0 && `With the other planned sessions, that’s about ${mix.total} min against your ${athlete.availability.weeklyMinutes} min limit.`,
        ...mix.gaps.map(({ comparison }) => `${comparison}.`), allocation?.why].filter(Boolean).join(" ")];
    });
    const unmatched = numbersNotGiven({ summary: [...written.reasons, ...(choice.allocationByWeek ?? []).map((week) => week.why ?? "")].join("\n"), questions: [], suggestion: null },
      JSON.stringify({ given, choice: { ...choice, reasons: [], allocationByWeek: choice.allocationByWeek?.map(({ visitMinutes, otherSessions }) => ({ visitMinutes, otherSessions })) }, preview }));
    const plan: StoredSwimPlan = {
      form, start: activeFrom, weekdays: choice.weekdays, sessionMinutes: choice.sessionMinutes, weeks: written.course.weeks.length, goal: choice.goal,
      ...(choice.allocationByWeek && { allocationByWeek: choice.allocationByWeek }),
      setup: setupFactsOf(facts, poolLabel, pool.basis), preview, digest: previewDigestOf(preview),
      reasons: [...written.reasons, ...changes, ...decisionWarnings(checks(written.swims).filter(shortfall))], notes: written.notes,
      ...(written.evidence ? { evidence: written.evidence } : {}),
      smaller: smallerThanRecent(preview, recent?.medianMetres ?? null), unmatched, generator: COACH_SWIM_WRITER,
      ...(replacing ? { replaces: { endedOn: replacing.endedOn, ...(replacing.poolM !== undefined ? { poolM: replacing.poolM } : {}) } } : {}),
    };
    const stored = await billing.keepSwim({ basis, plan, costUsd: spent() });
    return stored.already ? { status: 200, body: { kind: "already", status: stored.status } } : { status: 200, body: { kind: "made" } };
  } catch {
    await billing.keepCost(spent(), "swim").catch(() => console.error("Coach cost not saved"));
    return { status: 200, body: { kind: "failed", code: "error" } };
  }
}

