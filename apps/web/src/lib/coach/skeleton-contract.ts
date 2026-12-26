import { addDaysISO } from "@hta/domain";
import { EVENT_MODALITY, plannedEvents, racedEvents } from "./events";
import type { TrainingEvent } from "./events";
import type { Unavailable } from "./limits";
import { auditPlan } from "./plan-audit";
import type { CoachPlan, Day, PlanSession } from "./plan-eval";
import { evaluateProgression, MODALITIES, type ModalityMinutes } from "./progression-eval";
import { longRideRoom, RIDE_LONG_OF_WEEK, type Skeleton } from "./progression-skeleton";
import { auditPeakAllowance } from "./skeleton-plan";

const DAY: Record<keyof ModalityMinutes, Day> = { strength: "Mon", run: "Tue", hyrox: "Wed", swim: "Thu", mobility: "Fri", bike: "Sat" };
const totalOf = (week: Partial<ModalityMinutes>) => MODALITIES.reduce((sum, key) => sum + (week[key] ?? 0), 0);

/** The skeleton as a plan, one session per modality a week and each event's race day in the modality of its kind, so the evaluator and the audit can judge its shape. */
export function planFromSkeleton(skeleton: Skeleton, events: readonly TrainingEvent[], lived: readonly Partial<ModalityMinutes>[] = skeleton.weeks.map((week) => week.minutes)): CoachPlan {
  return {
    goalAssessment: "", assumptions: [], questions: [], lifestyle: [], monitoring: [],
    phases: skeleton.phases.map((phase) => ({ name: phase.kind === "build" ? "Build" : phase.kind, startDate: phase.startDate, endDate: phase.endDate, emphasis: [], weeklyHours: phase.weeklyHours, rationale: "" })),
    detailedWeeks: skeleton.weeks.map((week, index) => {
      const minutes = lived[index] ?? {};
      const event = racedEvents(events).find((entry) => entry.date >= week.weekStart && entry.date <= addDaysISO(week.weekStart, 6));
      return {
        weekStart: week.weekStart,
        days: {
          ...Object.fromEntries(MODALITIES.filter((key) => (minutes[key] ?? 0) > 0).map((key) => [DAY[key], [{ modality: key, title: key, minutes: minutes[key]!, intensity: "moderate" } as PlanSession]])),
          ...(event ? { Sun: [{ modality: EVENT_MODALITY[event.kind], title: "Event", minutes: event.minutes ?? 100, intensity: "hard", race: true } as PlanSession] } : {}),
        },
      };
    }),
  };
}

export type ContractFinding = { level: "fail" | "warn"; source: "progression" | "audit" | "taper"; code: string; detail: string };

/** The audit's week-level checks that are about the shape of the plan and not the sessions in it, which a skeleton does not have. */
const SHAPE_CHECKS: readonly string[] = ["race_week_not_reduced"];

/**
 * Every finding of the evaluator and of the audit's macro and meso checks on a skeleton, and of a race week that is not lighter than the week before it, other than information: what a skeleton has to hold to be
 * a plan the coach could be asked to write sessions for. Empty when it holds together. `history` is the athlete's recent weeks, oldest first.
 */
export function skeletonFindings(
  skeleton: Skeleton, events: readonly TrainingEvent[], history: readonly Partial<ModalityMinutes>[], start: string,
  options: { lived?: readonly Partial<ModalityMinutes>[]; unavailable?: readonly Unavailable[]; statedWeeklyMinutes?: number; startFromMinutes?: number; riseFail?: number; held?: Partial<ModalityMinutes> } = {},
): ContractFinding[] {
  const unavailable = options.unavailable ?? [];
  const planned = plannedEvents(events).map((event) => event.date).sort().at(-1);
  const raced = racedEvents(events).map((event) => event.date).sort().at(-1);
  // The plan ends on a goal's day when that is after the last race.
  const planEnd = planned !== undefined && planned !== raced ? planned : undefined;
  const plan = planFromSkeleton(skeleton, events, options.lived);
  const evaluated = evaluateProgression(plan, { priorWeeklyMinutes: history.map(totalOf), priorByModality: history, races: racedEvents(events).map(({ date }) => ({ date })), unavailable, ...(options.riseFail !== undefined ? { riseFail: options.riseFail } : {}), ...(options.held ? { held: options.held } : {}) })
    .flatMap((finding): ContractFinding[] => (finding.level === "info" ? [] : [{ level: finding.level, source: "progression", code: finding.code, detail: finding.detail }]));
  const audited = auditPlan(plan, {
    planStart: start, races: racedEvents(events).map((event) => ({ date: event.date, name: event.name ?? "event", modality: EVENT_MODALITY[event.kind] })), ...(planEnd !== undefined ? { planEnd } : {}),
    baselineWeekMinutes: skeleton.baseline.total, peakAllowance: auditPeakAllowance(skeleton),
    maxTrainingDays: 7, maxSessionsPerDay: 2, minRunsPerWeek: 0, minSwimsPerWeek: 0, restricted: [], held: [], mustKeep: null, evidence: [], unavailable,
    ...(options.statedWeeklyMinutes !== undefined ? { statedWeeklyMinutes: options.statedWeeklyMinutes } : {}),
    ...(options.startFromMinutes !== undefined ? { startFromMinutes: options.startFromMinutes } : {}),
    ...(options.riseFail !== undefined ? { riseFail: options.riseFail } : {}),
  }).flatMap((finding): ContractFinding[] => (finding.level === "info" || (finding.scope !== "macro" && finding.scope !== "meso" && !SHAPE_CHECKS.includes(finding.code)) ? [] : [{ level: finding.level, source: "audit", code: finding.code, detail: finding.detail }]));
  const first = skeleton.weeks.find((week) => (week.longRide ?? 0) > longRideRoom(week.minutes.bike, skeleton.longRideShare));
  if (first) {
    const share = Math.round((skeleton.longRideShare ?? RIDE_LONG_OF_WEEK) * 100);
    const basis = skeleton.longRideShare === undefined ? "default guideline" : "share from your recent riding";
    audited.push({ level: "warn", source: "progression", code: "riding_share",
      detail: `${first.weekStart}: the long ride takes ${first.longRide} of ${first.minutes.bike} cycling minutes, above the ${share}% ${basis}. That leaves less time for other rides.` });
  }
  return [...evaluated, ...audited];
}
