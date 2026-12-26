import { addDaysToYmd, mondayOfYmd } from "../dates";
import { eventsFromIntake, maxWeeklyMinutesFromIntake, plannedEvents, type TrainingEvent } from "./events";
import { externalRunMinutes, withStatedRunDays } from "./external-runs";
import { garminSummaryFromExport } from "./garmin-summary";
import { coachRunChoice, commitmentsFromIntake, externalProgramsFromIntake, runDaysFromIntake, swimSessionGoalFromIntake, watchRulesFromIntake } from "./intake";
import { recentCardioForReply } from "./recent-cardio";
import { fusedSessionsWithSources, fusedWeeklyLoad, type LoadWeek } from "./load-fusion";
import { resultsOf } from "./activity-result";
import type { Day } from "./plan-eval";
import { MODALITIES, type ModalityMinutes } from "./progression-eval";
import { withAbsences } from "./absences";
import type { RoadmapChange } from "./accepted-roadmap";
import { stableId, type RoadmapFacts } from "./roadmap-candidate";
import { avoidFromIntake, longRideCap, sessionLimitsFromIntake, unavailableFromIntake, type SessionLimit, type Unavailable } from "./limits";
import { activeInjuriesOf, avoidFromInjuries } from "./injuries";
import { focusFactsOf, focusUntilOf, type FocusFacts, type FocusUntil } from "./focus";
import { withFocus } from "./focus-skeleton";
import { baselineFrom, buildSkeleton, PEAK_TOTAL, weeklyCap, type Skeleton } from "./progression-skeleton";
import { longRideShareFromExport, ridingFromExport, type LongRideShare } from "./riding";
import type { Trigger } from "./triggers";
import { runnerProfileFromExport, type RunnerProfile } from "./run-profile";
import { modalityProgressFromExport, type ModalityProgress } from "./modality-progress";
import { programFactsFromExport, type ProgramFacts } from "./program-facts";
import { poolToPlanFor, recentSwimsFromExport } from "./swim-facts";
import { datedWeeksByModality, demonstratedPeaks, recentWeeksByModality, sustainedWeeklyMinutes } from "./skeleton-plan";
import { recentAsRead, withInterruptions, type Interruption } from "./interruption";

type Row = Record<string, unknown>;

/** Re-read only corrected sport splits, never replace the accepted history with a later rolling window. */
export function correctedPlanningFacts(facts: RoadmapFacts, raw: Row, intake: Row): RoadmapFacts {
  const from = addDaysToYmd(facts.start, -7 * facts.recent.length);
  const corrections = resultsOf(intake).filter((entry) => entry.date >= from && entry.date < facts.start);
  if (!corrections.length) return facts;
  const rules = watchRulesFromIntake(intake);
  const sessions = fusedSessionsWithSources(raw, rules);
  const weeks = datedWeeksByModality(fusedWeeklyLoad(raw, 110, rules, sessions), addDaysToYmd(facts.start, -1));
  const total = (minutes: Partial<ModalityMinutes>) => MODALITIES.reduce((sum, key) => sum + (minutes[key] ?? 0), 0);
  const recent = facts.recent.map((before, index) => {
    const start = addDaysToYmd(from, 7 * index);
    const changes = corrections.filter((entry) => mondayOfYmd(entry.date) === start);
    if (!changes.length || !changes.every((entry) => sessions.some((session) => session.day === entry.date &&
      String(session.activity?.garmin_activity_id) === entry.activityId && session.modality === entry.modality))) return before;
    const after = weeks.find((week) => week.weekStart === start)?.minutes;
    return after && total(before) === total(after) && MODALITIES.some((key) => (before[key] ?? 0) !== after[key]) ? after : before;
  });
  if (recent.every((week, i) => week === facts.recent[i])) return facts;
  const level = facts.level && recent.at(-1) !== facts.recent.at(-1) ? recentAsRead(recent, facts.returning).at(-1) : facts.level;
  return { ...facts, recent, ...(level ? { level } : {}) };
}

export type AthleteSkeleton = {
  skeleton: Skeleton;
  events: TrainingEvent[];
  start: string;
  /** No event they plan for is on or after `start`: there are no weeks ahead to plan, and `skeleton` is the week of the last one. */
  ended: boolean;
  recent: ModalityMinutes[];
  /** The stretch of weeks they did not train that ends `recent`, when there is one. */
  returning: Interruption | null;
  history: LoadWeek[];
  garminSummary: ReturnType<typeof garminSummaryFromExport>;
  /** How each main lift is moving and how hard the watch found the running and riding weeks: what the record shows beyond minutes. */
  progress: ModalityProgress | null;
  /** The programs he is running in the app: the week the date falls in, what each week prescribes, how much was logged against it, and the Test week against what his sets show. */
  program: ProgramFacts[];
  runner: RunnerProfile;
  coachRunning?: CoachRunning;
  commitments: Partial<ModalityMinutes>;
  held: Partial<ModalityMinutes>;
  /** Modalities the athlete has assigned elsewhere, with only stated or measured weekly volume. */
  externalPrograms: { modality: keyof ModalityMinutes; days?: readonly Day[]; minutesPerWeek?: number; basis: "stated" | "measured" | "unknown" }[];
  /** What the athlete has told the coach they cannot do or fit in, still in force. */
  sessionLimits: SessionLimit[];
  avoid: Trigger[];
  unavailable: Unavailable[];
  /** The minutes a week the plan was built to, and whether the athlete said so or it is an assumption. */
  availability: { weeklyMinutes: number; stated: boolean; sustainedMinutes?: number };
  /** The longest ride they have recorded in the last year, in minutes. */
  longestRideMinutes: number | null;
  rideHistory: Pick<ReturnType<typeof ridingFromExport>, "longestOnRecord" | "longest" | "asOf">;
  /** What the athlete said they want of each sport across the season, and the last day of a stance they gave one for. */
  focus: FocusFacts;
  focusUntil: FocusUntil;
  /** The most of a week's riding a long ride may be for this athlete, from their own long-ride weeks, or the default. */
  longRideShare: LongRideShare;
  /** Total distance of the recent longest complete pool workout, a stated workout-total goal, and the pool length when known. */
  swimming: NonNullable<RoadmapFacts["swimming"]>;
};

export type CoachRunning = ReturnType<typeof coachRunningOf>;

// Keep the athlete's preferences and app logs apart from watch evidence.
// A fastest lap or a watch-derived heart-rate band is not a training target.
function coachRunningOf(raw: Row, choice: NonNullable<ReturnType<typeof coachRunChoice>>, runner: RunnerProfile, rules: ReturnType<typeof watchRulesFromIntake>) {
  const recent = recentCardioForReply(raw, runner.asOf, rules);
  const through = recent.garmin?.recordEndsOn ?? runner.recentRuns[0]?.date;
  return {
    training: {
      ...choice,
      appRunsFrom: recent.training.from,
      appRuns: recent.training.sessions.filter((session) => session.modality === "run"),
    },
    garmin: runner.recentRuns.length && through ? {
      asOf: runner.asOf, recordEndsOn: recent.garmin?.recordEndsOn, timeBasis: "recorded" as const,
      weeks: runner.weeks.filter((week) => week.weekStart <= through && week.runs > 0)
        .map(({ weekStart, runs, minutes }) => ({ weekStart, runs, minutes, ...(addDaysToYmd(weekStart, 6) >= through && { partial: true }) })),
      longestRun: runner.longestRun, typicalPaceSecPerKm: runner.typicalPaceSecPerKm,
      recentRuns: runner.recentRuns.map(({ date, km, minutes, paceSecPerKm }) => ({ date, km, minutes, paceSecPerKm })),
    } : undefined,
  };
}

/**
 * The volume skeleton for an athlete from their export and what they have told the coach: their recent weeks and watch load, the events they train
 * for, the classes and runs that are fixed in their week, how ready they are and the hours they have. Plans, checks and changes of plan all start
 * from here, so that a number is worked out in one place.
 */
export function athleteSkeleton(raw: Row, intake: Row, options: { asOf: string; start?: string; externalRuns?: boolean }): AthleteSkeleton {
  // What a ride takes is judged at the pace of the athlete's own long rides when they have them.
  const rules = watchRulesFromIntake(intake);
  const riding = ridingFromExport(raw, options.asOf, rules);
  const longRideShare = longRideShareFromExport(raw, options.asOf, rules);
  const events = eventsFromIntake(intake, riding.longRidePaceKmh !== null ? { rideKmh: riding.longRidePaceKmh } : {});
  if (events.length === 0) throw new Error("The athlete has no reported event to plan towards.");
  const start = options.start ?? addDaysToYmd(mondayOfYmd(options.asOf), 7);
  const history = fusedWeeklyLoad(raw, 110, rules);
  const complete = history.filter((week) => addDaysToYmd(week.weekStart, 6) <= options.asOf);
  const recent = recentWeeksByModality(history.slice(-12), options.asOf);
  // Don't join separate gaps across a missing sync or call a stale record a current break.
  const covered = complete.slice(complete.findLastIndex((week) => week.unavailable) + 1);
  const { trailing: returning } = withInterruptions(recentWeeksByModality(covered, options.asOf));
  const readable = recentAsRead(recent, returning ?? undefined);
  const garminSummary = garminSummaryFromExport(raw, rules);
  const runner = withStatedRunDays(runnerProfileFromExport(raw, options.asOf, rules), runDaysFromIntake(intake));
  const runChoice = coachRunChoice(intake, options.asOf);
  const baseline = baselineFrom(readable);
  const externalPrograms = externalProgramsFromIntake(intake).map((program) => {
    const measured = program.modality === "run" && options.externalRuns ? externalRunMinutes(runner) : baseline[program.modality];
    const minutesPerWeek = program.minutesPerWeek ?? (measured > 0 ? measured : undefined);
    return {
      modality: program.modality,
      ...(program.days ? { days: program.days } : {}),
      ...(minutesPerWeek !== undefined ? { minutesPerWeek } : {}),
      basis: program.minutesPerWeek !== undefined ? "stated" as const : minutesPerWeek !== undefined ? "measured" as const : "unknown" as const,
    };
  });
  const recentSwims = recentSwimsFromExport(raw, rules);
  const swimGoal = swimSessionGoalFromIntake(intake);
  const pool = poolToPlanFor(raw, intake, rules);
  const swimming = {
    ...(recentSwims?.longestMetres !== null && recentSwims?.longestMetres !== undefined ? { recentLongestSessionMetres: recentSwims.longestMetres } : {}),
    ...(swimGoal ? { goalLongestSessionMetres: swimGoal.metres } : {}),
    ...(pool ? { poolMetres: pool.poolM } : {}),
  };
  // Outside-programmed work stays at the stated volume or measured baseline; the Coach adds no sessions for those modalities.
  const commitments = { ...commitmentsFromIntake(intake) };
  for (const program of externalPrograms) if (program.minutesPerWeek !== undefined) commitments[program.modality] = Math.max(commitments[program.modality] ?? 0, program.minutesPerWeek);
  // A booked class and any known outside-programmed volume stay in every week.
  const held = { ...commitmentsFromIntake(intake, { held: true }) };
  for (const program of externalPrograms) if (program.minutesPerWeek !== undefined) held[program.modality] = Math.max(held[program.modality] ?? 0, program.minutesPerWeek);
  // The time a week is what the athlete said; failing that, what their own best stretch shows they sustain, with the growth a plan may add to a usual week.
  const sustained = sustainedWeeklyMinutes(recentWeeksByModality(history, options.asOf));
  const stated = maxWeeklyMinutesFromIntake(intake);
  const maxWeeklyMinutes = stated ?? (sustained !== null ? Math.round((sustained * PEAK_TOTAL) / 5) * 5 : undefined);
  // An absence is read from where the season starts when that has already begun: one that ended since is still in the weeks it fell in, as the season holds it.
  const sessionLimits = sessionLimitsFromIntake(intake, options.asOf);
  const maxLongRideMinutes = longRideCap(sessionLimits);
  const unavailable = unavailableFromIntake(intake, options.start !== undefined && options.start < options.asOf ? options.start : options.asOf);
  // Once the last event they plan for is over there are no weeks ahead to plan: the skeleton is then that event's own week, and `ended` says it is not a plan for the weeks after.
  const last = plannedEvents(events).at(-1);
  const ended = last !== undefined && last.date < start;
  const planned = buildSkeleton({
    start: ended ? mondayOfYmd(last.date) : start, events, recent: readable, demonstrated: demonstratedPeaks(history, options.asOf), commitments, held,
    ...(maxWeeklyMinutes ? { maxWeeklyMinutes } : {}), ...(maxLongRideMinutes !== null ? { maxLongRideMinutes } : {}), ...(longRideShare.basis === "measured" ? { longRideShare: longRideShare.share } : {}),
  });
  // What they cannot do on some dates is out of the weeks it falls in, and the weeks after climb back from where they were. What they said they want of a sport then holds the weeks it covers.
  const focus = focusFactsOf(intake);
  const focusUntil = focusUntilOf(intake);
  const skeleton = withFocus(withAbsences(planned, unavailable), { focus, focusUntil }, held);
  return {
    skeleton, events, start, ended, recent, returning, history, garminSummary, progress: modalityProgressFromExport(raw, rules, { history, asOf: options.asOf }), program: programFactsFromExport(raw), runner, commitments, held, externalPrograms, sessionLimits, avoid: [...avoidFromIntake(intake, options.asOf), ...avoidFromInjuries(activeInjuriesOf(raw))], unavailable,
    ...(runChoice && { coachRunning: coachRunningOf(raw, runChoice, runner, rules) }),
    availability: { weeklyMinutes: weeklyCap(events, maxWeeklyMinutes), stated: stated !== undefined, ...(sustained !== null ? { sustainedMinutes: sustained } : {}) },
    longestRideMinutes: riding.longest[0]?.minutes ?? null, longRideShare, focus, focusUntil, swimming,
    rideHistory: { asOf: riding.asOf, longest: riding.longest, longestOnRecord: riding.longestOnRecord },
  };
}

/**
 * What a roadmap is written from and held to for this athlete: where they start, what they train for, their recent weeks, what is in every week
 * because someone else sets it, the time they have and the longest ride they can fit in. One place, so that asking for a roadmap and accepting
 * one use the same facts.
 */
export function roadmapFactsOf(built: AthleteSkeleton, options: { externalRuns?: boolean } = {}): RoadmapFacts {
  const limit = longRideCap(built.sessionLimits);
  // A regular running preference is not a booking. The external program's
  // own volume is already included in held, independently of that preference.
  const run = options.externalRuns ? built.externalPrograms.find((program) => program.modality === "run")?.minutesPerWeek : undefined;
  const classes = Math.max(built.held.mobility ?? 0, ...built.recent.slice(-4).map((week) => week.mobility ?? 0));
  return {
    start: built.start, events: built.events, recent: built.recent, ...(built.returning ? { returning: built.returning } : {}), held: { ...built.held, ...(run ? { run: Math.max(run, built.held.run ?? 0) } : {}) }, classes,
    ...(built.externalPrograms.length > 0 ? { externalPrograms: built.externalPrograms } : {}),
    // Only a time the athlete gave is a limit. What their own best weeks show is for the coach to read, not a ceiling for the plan.
    ...(built.availability.stated ? { maxWeeklyMinutes: built.availability.weeklyMinutes } : {}), ...(limit !== null ? { maxLongRideMinutes: limit } : {}),
    ...(built.longRideShare.basis === "measured" ? { longRideShare: built.longRideShare.share } : {}),
    ...(built.externalPrograms.some((program) => program.modality === "swim") ? {} : Object.keys(built.swimming).length > 0 ? { swimming: built.swimming } : {}),
    ...(Object.keys(built.focus).length > 0 ? { focus: built.focus } : {}),
    ...(Object.keys(built.focusUntil).length > 0 ? { focusUntil: built.focusUntil } : {}),
  };
}

/**
 * What the athlete's facts are now, as a change to the roadmap's head: named by the head and the facts, so that the same facts sent again to the same
 * head are the same change. `facts` may set which facts the change holds, for a change that takes only some of what the record shows now.
 */
export function roadmapChangeOf(built: AthleteSkeleton, base: string, at: string, options: { externalRuns?: boolean; facts?: (facts: RoadmapFacts) => RoadmapFacts } = {}): RoadmapChange {
  const facts = options.facts ? options.facts(roadmapFactsOf(built, options)) : roadmapFactsOf(built, options);
  const stated = built.availability.stated ? built.availability.weeklyMinutes : undefined;
  const id = `told-${stableId([base, facts.start, facts.events.filter((event) => event.priority !== "C").map((event) => [event.date, event.kind, event.priority, event.buildTo ?? null, ...(event.triathlon ? [event.triathlon] : []), ...(event.goal ? [event.horizon ? "horizon" : "goal"] : []), ...(event.from ? [`from ${event.from}`] : [])]), facts.held, facts.externalPrograms ?? [], facts.maxWeeklyMinutes, facts.maxLongRideMinutes ?? null, facts.longRideShare ?? null, facts.swimming ?? null, stated ?? null, built.unavailable, ...(facts.focus ? [facts.focus] : []), ...(facts.focusUntil ? [facts.focusUntil] : []), ...(facts.returning ? [facts.returning] : [])])}`;
  return { id, base, at, facts, unavailable: built.unavailable, ...(stated !== undefined ? { statedWeeklyMinutes: stated } : {}), baseline: built.skeleton };
}