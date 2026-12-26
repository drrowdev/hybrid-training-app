import { addDaysToYmd } from "../dates";
import { headOf, patchRoadmap } from "./accepted-roadmap";
import { blockRecord } from "./block-review";
import { withoutCoachsWords, type Conversation } from "./conversation";
import { athleteSkeleton, roadmapChangeOf } from "./athlete-skeleton";
import { assembleCoachContext } from "./context";
import { type CoachState, type NoteWeek, type RoadmapState, type StoredNote } from "./coach-state";
import { exportDay } from "./effort-facts";
import { longHistory } from "./history-brief";
import { effortRatingsOf, marksFromExport } from "./effort-ratings";
import { watchRpeOf } from "./effort-ask";
import type { StoredEffort } from "./reply-store";
import { contextInputFromExport } from "./export-input";
import { roadmapForNote, weekAheadStart } from "./note-start";
import { intakeToLedger, isExternallyProgrammed, runScheduleFromIntake, runSourceFromIntake, watchRulesFromIntake } from "./intake";
import { acceptedVsLived, earlierPractice } from "./layout-lived";
import { aheadOfPlan, completeWeeks, describeLived, livedAgainstRoadmap, observedTraining, reviewExclusion, type LivedAccount } from "./lived-vs-roadmap";
import { fusedSessionsWithSources } from "./load-fusion";
import { prepareModelPayload } from "./outbound";
import { MODALITIES } from "./progression-eval";
import { CoachProviderError, type CoachCall, type CoachResult } from "./provider";
import { fallingModalities } from "./modality-progress";
import { numbersNotGiven, parseWeeklyNote, weeklyNoteBrief, weeklyNotePrompt, type AnsweredChange } from "./weekly-note";
import { acceptedLayoutOf, runDaysOf, type KeptLayout } from "./week-layout";
import { decisionHistory, planningChecks } from "./planning-checks";
import { postRaceContext } from "./post-race";
import { completedWork } from "./strength-work";
import type { WatchRecord } from "./garmin-health";
import { unseenWeekLine } from "./note-record";
import { toldRunsOf } from "./told-runs";
import { EVENT_SOON_DAYS, weekRead } from "./week-read";
import { applicableReviews, currentRacePlans, racePreparation, racesToReview, reviewedWithAnswers, sourcedReviews, type RaceBrief } from "./competition-review";
import { decisionChecks } from "./athlete-profile";
import { eventWorkToReview, practiceOf } from "./practice";
import { decisionsFor, discretionarySports } from "./coach-decisions";
import { rebuildReview } from "./rebuild-review";
import { riseWarnings } from "./season-state";
import { DETAIL_WEEKS } from "./planning-horizon";

/** How many of the weeks ahead the note shows. */
export const NOTE_WEEKS = DETAIL_WEEKS;

/** The model call, with its configuration and its spend limit already applied. */
export type Ask = (call: Pick<CoachCall, "system" | "task" | "prepared" | "day" | "image" | "stage" | "correction" | "format">) => Promise<CoachResult>;

export type WeekNoteResult =
  /** The week was carried forward and the coach wrote its note: both are to be kept together. */
  | { status: "done"; note: StoredNote; roadmap: RoadmapState; costUsd: number }
  /** There is no week gone by that the roadmap has not already been carried forward for, and no complete week of the plan yet to write of. */
  | { status: "nothing_new" }
  /** Nothing was asked of the model: the athlete has not chosen to share, there is no roadmap, or this week cannot be carried forward as it stands. */
  | { status: "stopped"; reason: "not_shared" | "no_roadmap" | "no_date" | "season_over" | "carry_forward"; detail: string[] }
  /** The model was asked and no note came of it; nothing is kept, so that the same week is carried forward again by the next try. */
  | { status: "failed"; reason: "model" | "not_read"; code: string; costUsd: number };

const minutesOf = (minutes: Record<string, number>): Record<string, number> => Object.fromEntries(MODALITIES.filter((key) => minutes[key] > 0).map((key) => [key, minutes[key]!]));

/** The account without the weeks that end after `through`: what the record does not cover to the last day of a week is not what they did in it. */
function withoutWeeksAfter(account: LivedAccount, through: string): LivedAccount {
  const weeks = account.weeks.filter((week) => addDaysToYmd(week.weekStart, 6) <= through);
  return { asOf: account.asOf, weeks, plannedTotal: weeks.reduce((sum, week) => sum + week.plannedTotal, 0), livedTotal: weeks.reduce((sum, week) => sum + week.livedTotal, 0) };
}

/**
 * Carries the roadmap forward by the weeks that have gone by, from what the athlete did, and has the coach write them a note on it. The carry-forward is worked out by the application and
 * the coach never changes the plan itself: it says what happened, what it would like to know and, when one is worth making, a change it proposes. The roadmap is returned and not kept, so that it is kept only together with its note.
 * Pure but for the model call, which is `ask`. The training data goes to the model only when the athlete has chosen to share it, which is one choice for the lot.
 *
 * `record` is given when the watch's record could not be brought up to date, and says the day it ends. A week the watch's record does not cover to its last day is not a week the athlete did, only one the record does not show:
 * it is left out of what they did, the coach gives no verdict on it and says where the record ends, and the weeks ahead are carried forward from the last week the record does cover, with the week after it left out of what they start from.
 */
export async function writeWeekNote(input: { raw: Record<string, unknown>; state: CoachState; ask: Ask; answered?: readonly AnsweredChange[]; conversation?: Conversation | null; layouts?: readonly KeptLayout[]; record?: WatchRecord; /** The runs and rides the athlete rated or put aside in the app: those put aside have no rating. The ratings on their watch are read from `raw`. */ efforts?: readonly StoredEffort[] }): Promise<WeekNoteResult> {
  const { raw, state, ask } = input;
  if (!state.shared) return { status: "stopped", reason: "not_shared", detail: [] };
  if (!state.roadmap) return { status: "stopped", reason: "no_roadmap", detail: [] };
  const today = exportDay(raw);
  if (!today) return { status: "stopped", reason: "no_date", detail: [] };

  // Runs the athlete says someone else sets are held, not planned.
  const externalRuns = isExternallyProgrammed(state.intake, "run");
  const start = weekAheadStart(today);
  const athlete = athleteSkeleton(raw, state.intake, { asOf: today, start, externalRuns });
  const roadmap = roadmapForNote(state.roadmap.roadmap, today);
  const head = headOf(roadmap);
  const closing = athlete.ended;
  if (closing && roadmap.reviewedFinalHead === head.id) return { status: "nothing_new" };
  const whole = livedAgainstRoadmap(head, athlete.history, today);
  // No complete week of the plan has gone by: carrying the roadmap forward now would only drop the week the plan holds for them to start with, and there is nothing to say of it.
  const elapsed = completeWeeks(head, today);
  if (elapsed.length === 0) return { status: "nothing_new" };
  // The record is whole up to the day before the day its last sync stored, which may have been part-way through that day; a week is shown only if the record covers all of it.
  const covered = input.record ? addDaysToYmd(input.record.endsOn, -1) : null;
  const account = covered === null ? whole : withoutWeeksAfter(whole, covered);
  // What the weeks ahead start from: the weeks the record covers. The week after the last of them, which it does not, is not read as a week in which they trained little.
  const basis = covered === null || closing ? athlete : athleteSkeleton(raw, state.intake, { asOf: covered, start, externalRuns });
  const patched = closing
    ? { committed: true as const, roadmap: { ...roadmap, reviewedFinalHead: head.id } }
    : patchRoadmap(roadmap, roadmapChangeOf(basis, head.id, today, { externalRuns }));
  if (!patched.committed) {
    return patched.reason === "unchanged" ? { status: "nothing_new" } : { status: "stopped", reason: "carry_forward", detail: [patched.reason, ...patched.detail] };
  }
  // The closing note reads the final weeks as history, never as a fresh prescription.
  const now = closing ? { ...head, intents: [], skeleton: { ...head.skeleton, weeks: [] } } : headOf(patched.roadmap);
  const warnings = closing ? [] : riseWarnings(now, { until: addDaysToYmd(start, NOTE_WEEKS * 7) });

  const memory = intakeToLedger(state.intake, today);
  const profile = (raw["profile"] ?? {}) as Record<string, unknown>;
  // The layout the athlete accepted for the week gone by is the coach's own record of it, set against what they did; a week with none accepted adds nothing.
  const reviewed = account.weeks.at(-1);
  const sessions = fusedSessionsWithSources(raw, watchRulesFromIntake(state.intake));
  const layout = reviewed ? acceptedVsLived(input.layouts ?? [], reviewed.weekStart, sessions, today, raw) : null;
  // How their runs are set, when someone else sets them, and what they told of the runs of the next two weeks: what the coach needs to ask for a run it would plan a brick around.
  const stated = runScheduleFromIntake(state.intake);
  // The efforts the athlete rated, from their taps and their watch, as the coach reads them.
  const efforts = input.efforts?.length ? effortRatingsOf(raw, input.efforts, watchRulesFromIntake(state.intake)) : athlete.progress?.ratings;
  const block = blockRecord({ layouts: input.layouts ?? [], season: head.skeleton.weeks, elapsed, history: athlete.history, sessions, raw, covered: covered ?? today, efforts });
  const runs = externalRuns
    ? {
      ...(runSourceFromIntake(state.intake) ? { source: runSourceFromIntake(state.intake)! } : {}),
      days: runDaysOf(state.intake, athlete.runner.usualRunDays).map((day) => ({ day, kind: stated.find((run) => run.day === day)?.kind ?? null })),
      told: toldRunsOf(state.intake).filter((run) => run.date >= athlete.start && run.date <= addDaysToYmd(athlete.start, 13)),
    }
    : null;
  const informed = reviewedWithAnswers(state.roadmap.raceReviews, input.conversation?.performance);
  const raceReviews = applicableReviews(informed, state.intake, athlete.events, today);
  const plans = currentRacePlans(state.roadmap.racePlans, athlete.events, today);
  const upcoming = closing ? [] : racePreparation(athlete.events, plans, today, state.intake, informed);
  const observed = covered || closing ? [] : observedTraining(roadmap, athlete.history, today, start, (date) => {
    const accepted = date === reviewed?.weekStart ? layout : acceptedVsLived(input.layouts ?? [], date, sessions, today);
    return accepted ? Object.fromEntries(Object.entries(accepted.week).map(([sport, row]) => [sport, row.layout])) : undefined;
  });
  const except = new Set<typeof MODALITIES[number]>(fallingModalities(athlete.progress));
  for (const sport of MODALITIES) if (reviewExclusion(now, start, sport)) except.add(sport);
  const aboveThePlan = aheadOfPlan(roadmap, athlete.history, today, except, observed);
  const decisions = decisionChecks(roadmap, now, athlete.history, today, athlete.progress, observed);
  const from = [elapsed[0]!.weekStart, addDaysToYmd(today, -EVENT_SOON_DAYS)].sort()[0]!;
  const marks = input.efforts?.length ? input.efforts : marksFromExport(raw);
  const priorWork = decisionHistory(roadmap, start, covered ?? today, input.layouts ?? [], sessions, raw, marks);
  const next = now.skeleton.weeks[0];
  const due = decisionsFor(now.intents, start);
  const excluded = discretionarySports(due);
  for (const item of due) if (item.metric === "pause") excluded.add(item.modality);
  const eventWork = !covered && next?.kind === "build" && !next.race
    ? eventWorkToReview(practiceOf(now.facts.events, start, next.kind, {
      externalRuns, external: athlete.externalPrograms.map((p) => p.modality), discretionary: excluded, planned: next.minutes,
    }), priorWork, acceptedLayoutOf(input.layouts ?? [], addDaysToYmd(start, -7))?.layout,
    acceptedLayoutOf(input.layouts ?? [], addDaysToYmd(start, -14))?.layout) : [];
  const races = racesToReview(state.intake, athlete.events, from, today, state.roadmap.raceReviews, plans).map((race): RaceBrief => {
    const { recordingId, ...review } = race;
    const context = input.conversation?.performance?.find((entry) => entry.ref === race.source);
    const recording = sessions.find((session) => session.day === race.date && String(session.activity?.garmin_activity_id) === recordingId);
    const watch = watchRpeOf(recording?.activity?.summary);
    const tapped = marks.filter((mark) => mark.activityId === recordingId && mark.date === race.date).sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))[0]?.rpe;
    const rpe = watch ?? tapped;
    return { ...review, disposition: context?.answer?.decision ?? (context?.question ? "monitor" : undefined),
      ...(rpe != null ? { statedEffort: { rpe, source: watch !== null ? "watch" : "tapped" } } : {}),
      recorded: recording && account.weeks.some((week) => week.weekStart <= race.date && addDaysToYmd(week.weekStart, 6) >= race.date)
      ? { countedAs: recording.modality, minutes: Math.round(recording.minutes), basis: "matched watch activity" } : null };
  });
  const prepared = prepareModelPayload({
    today, context: assembleCoachContext(contextInputFromExport(raw), memory), memory, limitations: athlete.avoid,
    identity: [typeof profile["display_name"] === "string" ? (profile["display_name"] as string) : ""],
    brief: weeklyNoteBrief({ before: head, head: now, lived: account, block, races, raceReviews, upcoming, decisions, observed, sessionLimits: athlete.sessionLimits,
      rebuildReview: covered || closing ? undefined : rebuildReview(patched.roadmap, athlete.history, today, input.conversation, observed),
      postRace: closing ? undefined : postRaceContext(state.intake, athlete.history, roadmap, today, start, raw),
      completedWork: completedWork(raw, sessions, account.weeks.map(({ weekStart }) => weekStart)),
      decisionHistory: priorWork, eventWork,
      earlierPractice: reviewed && earlierPractice(input.layouts ?? [], reviewed.weekStart, sessions, raw, covered ?? today, marks),
      ...(!closing && !covered ? { planningChecks: planningChecks(now, raw, today, watchRulesFromIntake(state.intake), (date) =>
        Object.values(acceptedLayoutOf(input.layouts ?? [], date)?.layout.days ?? {}).flat()) } : {}),
      history: longHistory(athlete.history, covered ?? today), ...(aboveThePlan ? { ahead: aboveThePlan } : {}), ...(efforts ? { efforts } : {}),
      progress: athlete.progress, program: athlete.program, ...(runs ? { runs } : { coachRunning: basis.coachRunning }),
      ...(input.record ? { recordEnds: input.record.endsOn, ...(input.record.tried ? { lastTried: input.record.tried } : {}) } : {}),
      ...(input.answered ? { answered: input.answered } : {}), ...(input.conversation ? { conversation: input.conversation } : {}), ...(layout ? { layout } : {}),
      read: weekRead({ lived: account, history: athlete.history, events: athlete.events, before: head, head: now, asOf: today }) }),
  }, { granted: true, garmin: true });

  let result: CoachResult;
  try {
    const prompt = weeklyNotePrompt(prepared.payload.brief);
    const task = closing ? `${prompt.task} This is the final review. Summarize what they did against the season that ended. There are no weeks ahead. Do not propose a successor or a change; return change and suggestion as null.` : prompt.task;
    result = await ask({ system: prompt.system, task, prepared, day: today });
  } catch (error) {
    return { status: "failed", reason: "model", code: error instanceof CoachProviderError ? error.code : "error", costUsd: 0 };
  }
  const read = parseWeeklyNote(result.text, prepared.payload.brief);
  if (!("note" in read)) return { status: "failed", reason: "not_read", code: "not_read", costUsd: result.costUsd };

  const ahead: NoteWeek[] = Array.from({ length: NOTE_WEEKS }, (_, index) => addDaysToYmd(athlete.start, index * 7)).flatMap((weekStart) => {
    const is = now.skeleton.weeks.find((week) => week.weekStart === weekStart);
    if (!is) return [];
    const was = head.skeleton.weeks.find((week) => week.weekStart === weekStart);
    return [{ weekStart, kind: is.kind, total: is.total, was: was ? was.total : null, minutes: minutesOf(is.minutes) }];
  });
  const lastWeek = account.weeks.at(-1);
  // A week the record does not cover is said so, in place of what they did in it.
  const unseen = elapsed.filter((week) => !account.weeks.some((seen) => seen.weekStart === week.weekStart)).map((week) =>
    input.record && addDaysToYmd(week.weekStart, 6) >= input.record.endsOn
      ? unseenWeekLine(week.weekStart, input.record.endsOn)
      : `Week of ${week.weekStart}: training history unavailable.`);
  const note: StoredNote = {
    asOf: today, roadmap: { from: head.id, to: now.id }, lived: [...(account.weeks.length > 0 ? describeLived(account) : []), ...unseen],
    ...(input.record ? { recordEnds: input.record.endsOn } : {}),
    ...(lastWeek ? { last: { weekStart: lastWeek.weekStart, rows: MODALITIES.map((modality) => ({ modality, did: lastWeek.lived[modality], planned: lastWeek.planned[modality] })) } } : {}),
    ahead, ...(warnings.length ? { warnings } : {}),
    ...(read.note.evidence ? { evidence: read.note.evidence } : {}),
    ...(read.note.blockReview ? { blockReview: read.note.blockReview } : {}),
    ...(read.note.decisionReviews ? { decisionReviews: read.note.decisionReviews } : {}),
    ...(!closing && read.note.adjustment ? { adjustment: read.note.adjustment } : {}),
    ...(!closing && read.note.adjustmentFailed ? { adjustmentFailed: true } : {}),
    summary: read.note.summary, questions: read.note.questions, suggestion: closing ? null : read.note.suggestion, ...(!closing && read.note.change ? { change: read.note.change } : {}),
    numbersNotGiven: numbersNotGiven(read.note, withoutCoachsWords(prepared.body)),
  };
  const reviews = [...sourcedReviews(state.roadmap.raceReviews, state.intake, today), ...(read.note.raceReviews ?? [])];
  const updated = new Map(plans.map((plan) => [plan.key, plan]));
  for (const plan of read.note.racePlans ?? []) updated.set(plan.key, plan);
  return { status: "done", note, roadmap: { ...state.roadmap, roadmap: patched.roadmap,
    ...(updated.size || state.roadmap.racePlans ? { racePlans: [...updated.values()] } : {}),
    ...(reviews.length || state.roadmap.raceReviews ? { raceReviews: reviews } : {}) }, costUsd: result.costUsd };
}
