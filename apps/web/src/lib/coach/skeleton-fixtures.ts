import { addDaysISO } from "@hta/domain";
import type { TrainingEvent } from "./events";
import { EVENT_MODALITY } from "./events";
import type { Unavailable } from "./limits";
import { auditPlan } from "./plan-audit";
import type { CoachPlan, Day, PlanSession } from "./plan-eval";
import { evaluateProgression, MODALITIES, type ModalityMinutes } from "./progression-eval";
import type { Skeleton } from "./progression-skeleton";
import { auditPeakAllowance } from "./skeleton-plan";

/** What the acceptance tests share to judge a skeleton the way a plan is judged. Tests only; nothing in the app imports it. */

const DAY: Record<keyof ModalityMinutes, Day> = { strength: "Mon", run: "Tue", hyrox: "Wed", swim: "Thu", mobility: "Fri", bike: "Sat" };
const totalOf = (week: Partial<ModalityMinutes>) => MODALITIES.reduce((sum, key) => sum + (week[key] ?? 0), 0);

/** The skeleton as a plan, one session per modality a week and each event's race day in the modality of its kind, so the evaluator and the audit can judge its shape. */
export function planFromSkeleton(skeleton: Skeleton, events: readonly TrainingEvent[], lived: readonly Partial<ModalityMinutes>[] = skeleton.weeks.map((week) => week.minutes)): CoachPlan {
  return {
    goalAssessment: "", assumptions: [], questions: [], lifestyle: [], monitoring: [],
    phases: skeleton.phases.map((phase) => ({ name: phase.kind === "build" ? "Build" : phase.kind, startDate: phase.startDate, endDate: phase.endDate, emphasis: [], weeklyHours: phase.weeklyHours, rationale: "" })),
    detailedWeeks: skeleton.weeks.map((week, index) => {
      const minutes = lived[index] ?? {};
      const event = events.find((entry) => entry.date >= week.weekStart && entry.date <= addDaysISO(week.weekStart, 6));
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

/** Every finding of the evaluator and of the audit's macro and meso checks on a skeleton, other than information. Empty when the plan holds together. */
export function contractFindings(skeleton: Skeleton, events: readonly TrainingEvent[], history: readonly Partial<ModalityMinutes>[], start: string, lived?: readonly Partial<ModalityMinutes>[], unavailable: readonly Unavailable[] = [], statedWeeklyMinutes?: number): string[] {
  const plan = planFromSkeleton(skeleton, events, lived);
  const evaluated = evaluateProgression(plan, { priorWeeklyMinutes: history.map(totalOf), priorByModality: history, races: events.filter((event) => event.priority !== "C").map(({ date }) => ({ date })), unavailable })
    .filter((finding) => finding.level !== "info").map((finding) => `progression/${finding.code}`);
  const audited = auditPlan(plan, {
    planStart: start, races: events.filter((event) => event.priority !== "C").map((event) => ({ date: event.date, name: event.name ?? "event", modality: EVENT_MODALITY[event.kind] })),
    baselineWeekMinutes: skeleton.baseline.total, peakAllowance: auditPeakAllowance(skeleton),
    maxTrainingDays: 7, maxSessionsPerDay: 2, minRunsPerWeek: 0, minSwimsPerWeek: 0, restricted: [], held: [], mustKeep: null, evidence: [], unavailable, ...(statedWeeklyMinutes !== undefined ? { statedWeeklyMinutes } : {}),
  }).filter((finding) => finding.level !== "info" && (finding.scope === "macro" || finding.scope === "meso")).map((finding) => `audit/${finding.code}`);
  return [...evaluated, ...audited];
}
