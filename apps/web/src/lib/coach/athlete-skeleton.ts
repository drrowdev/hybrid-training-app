import { addDaysToYmd, mondayOfYmd } from "../dates";
import { eventsFromIntake, maxWeeklyMinutesFromIntake, type TrainingEvent } from "./events";
import { externalRunMinutes, withStatedRunDays } from "./external-runs";
import { garminSummaryFromExport } from "./garmin-summary";
import { commitmentsFromIntake, runDaysFromIntake, watchRulesFromIntake } from "./intake";
import { fusedWeeklyLoad, type LoadWeek } from "./load-fusion";
import type { ModalityMinutes } from "./progression-eval";
import { avoidFromIntake, longRideCap, sessionLimitsFromIntake, type SessionLimit } from "./limits";
import { buildSkeleton, weeklyCap, type Skeleton } from "./progression-skeleton";
import type { Trigger } from "./triggers";
import { readinessFromGarmin, type Readiness } from "./readiness";
import { runnerProfileFromExport, type RunnerProfile } from "./run-profile";
import { demonstratedPeaks, effortWeights, recentWeeksByModality } from "./skeleton-plan";

type Row = Record<string, unknown>;

export type AthleteSkeleton = {
  skeleton: Skeleton;
  events: TrainingEvent[];
  start: string;
  recent: ModalityMinutes[];
  history: LoadWeek[];
  readiness: Readiness;
  garminSummary: ReturnType<typeof garminSummaryFromExport>;
  runner: RunnerProfile;
  commitments: Partial<ModalityMinutes>;
  held: Partial<ModalityMinutes>;
  /** What the athlete has told the coach they cannot do or fit in, still in force. */
  sessionLimits: SessionLimit[];
  avoid: Trigger[];
  /** The minutes a week the plan was built to, and whether the athlete said so or it is an assumption. */
  availability: { weeklyMinutes: number; stated: boolean };
};

/**
 * The volume skeleton for an athlete from their export and what they have told the coach: their recent weeks and watch load, the events they train
 * for, the classes and runs that are fixed in their week, how ready they are and the hours they have. Plans, checks and changes of plan all start
 * from here, so that a number is worked out in one place.
 */
export function athleteSkeleton(raw: Row, intake: Row, options: { asOf: string; start?: string; externalRuns?: boolean }): AthleteSkeleton {
  const events = eventsFromIntake(intake);
  if (events.length === 0) throw new Error("The athlete has no reported event to plan towards.");
  const rules = watchRulesFromIntake(intake);
  const start = options.start ?? addDaysToYmd(mondayOfYmd(options.asOf), 7);
  const history = fusedWeeklyLoad(raw, 110, rules);
  const recent = recentWeeksByModality(history.slice(-12), options.asOf);
  const garminSummary = garminSummaryFromExport(raw, rules);
  const readiness = readinessFromGarmin(garminSummary, options.asOf);
  const runner = withStatedRunDays(runnerProfileFromExport(raw, options.asOf), runDaysFromIntake(intake));
  // The runs another coach sets are part of the athlete's typical week and ease with it; a booked class stays as it is.
  const commitments = { ...commitmentsFromIntake(intake), ...(options.externalRuns ? { run: externalRunMinutes(runner) } : {}) };
  const held = commitmentsFromIntake(intake, { held: true });
  const maxWeeklyMinutes = maxWeeklyMinutesFromIntake(intake);
  const sessionLimits = sessionLimitsFromIntake(intake, options.asOf);
  const maxLongRideMinutes = longRideCap(sessionLimits);
  const skeleton = buildSkeleton({
    start, events, recent, weights: effortWeights(history), demonstrated: demonstratedPeaks(history, options.asOf), commitments, held,
    startFactor: readiness.loadFactor, ...(maxWeeklyMinutes ? { maxWeeklyMinutes } : {}), ...(maxLongRideMinutes !== null ? { maxLongRideMinutes } : {}),
  });
  return {
    skeleton, events, start, recent, history, readiness, garminSummary, runner, commitments, held, sessionLimits, avoid: avoidFromIntake(intake, options.asOf),
    availability: { weeklyMinutes: weeklyCap(events, maxWeeklyMinutes), stated: maxWeeklyMinutes !== undefined },
  };
}
