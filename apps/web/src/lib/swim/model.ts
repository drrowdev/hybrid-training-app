import type { SwimActualResult, SwimPlanDefinition, SwimWorkoutDefinition } from "@hta/db";
import { swimWeeksFromWeekdays, type SwimDose, type SwimPlan, type SwimProposal, type SwimSlotIntent, type SwimWeekRequest } from "@hta/engine";
import { SWIM_COURSE_VERSION, weekdayOfISO, type SwimObservation, type SwimSettledResult, type SwimSetup } from "@hta/domain";
import type { SwimPlanRow, SwimWorkoutRow } from "./storage";
import { SwimInputError } from "./input-error";
import { z } from "zod";
import { addDaysToYmd, mondayOfYmd } from "@/lib/dates";

export const SWIM_SCHEDULE_VERSION = "swim-standalone-schedule-1";

export type StandalonePlanDefinition = SwimPlanDefinition & {
  schedule: { startDate: string; weeks: number; weekdays: number[]; weekdaysByWeek?: readonly (readonly number[])[]; activeWeeks?: number; courseHash?: string; calendarWeeks?: true };
} & (
  | { privateCourse?: never; initialDose: SwimDose }
  | { privateCourse: NonNullable<SwimPlanDefinition["privateCourse"]>; initialDose?: never }
);
export type StandaloneWorkoutDefinition = SwimWorkoutDefinition & {
  weekIndex: number; slotId: string; intent: SwimSlotIntent["intent"]; provisional: boolean;
  skip?: { reason: string | null; recordedAt: string };
};
export type SwimHistoryRow = {
  workout: SwimWorkoutRow;
  result: SwimActualResult | null;
  notes: string | null;
  performedAt: string | null;
  completedAt: string | null;
  deleted: boolean;
  sourceGone: boolean;
};
export type SwimWeekCandidate = {
  id: string; proposal: SwimProposal; sourceWeek: number; targetWeek: number;
  targetWorkoutIds: string[];
  input: { setup: StandalonePlanDefinition["setup"]; dose: SwimDose; history: SwimSettledResult[]; asOfISO: string };
  exactInputs: Record<string, unknown>;
  generated: SwimPlan;
};
export type SwimBenchmarkPreview = {
  id: string; observation: SwimObservation; planRevision: number;
  changes: { title: string; before: string; after: string }[];
};

export function swimPlanDefinition(plan: SwimPlanRow): StandalonePlanDefinition {
  const definition = plan.definition as StandalonePlanDefinition;
  if (!definition.schedule || (!definition.initialDose && !isPrivateSwimPlan(plan))) throw new Error("This swim plan has an unsupported schedule.");
  return definition;
}

export function isPrivateSwimPlan(plan: Pick<SwimPlanRow, "definition">): boolean {
  return plan.definition.generatorVersion === SWIM_COURSE_VERSION &&
    plan.definition.privateCourse?.version === SWIM_COURSE_VERSION;
}

export function requireGeneratedSwimPlan(plan: SwimPlanRow): StandalonePlanDefinition & { initialDose: SwimDose; setup: SwimSetup } {
  const definition = swimPlanDefinition(plan);
  if (isPrivateSwimPlan(plan) || definition.privateCourse || !definition.initialDose) {
    throw new SwimInputError("Edit the imported workout instead of generating a new week.");
  }
  if (definition.setup.sessionBudgetMinutes === null) throw new SwimInputError("Generated swim plans require a time budget.");
  return { ...definition, setup: { ...definition.setup, sessionBudgetMinutes: definition.setup.sessionBudgetMinutes } };
}

export function swimWorkoutDefinition(workout: SwimWorkoutRow): StandaloneWorkoutDefinition {
  const definition = workout.definition as StandaloneWorkoutDefinition;
  if (!Number.isInteger(definition.weekIndex) || !definition.slotId) throw new Error("This swim workout has an unsupported schedule.");
  return definition;
}

export function standaloneWeekRequests(startDate: string, weeks: number, weekdays: readonly number[]): SwimWeekRequest[] {
  const result = swimWeeksFromWeekdays({
    startDateISO: startDate, weeks, weekdays, defaultIntent: "moderate", source: "swim_date",
  });
  if (!result.ok) throw new SwimInputError(result.error.message);
  return [...result.value];
}

export function swimScheduleWeeks(schedule: StandalonePlanDefinition["schedule"]): number {
  return schedule.activeWeeks ?? schedule.weeks;
}

/** Keep each source week's own days across a pause, even when the resumed window starts midweek. */
export function courseWeekRequests(startDate: string, weeks: number, weekdays: readonly number[], weekdaysByWeek?: readonly (readonly number[])[]) {
  const requested = standaloneWeekRequests(startDate, weeks, weekdays);
  if (!weekdaysByWeek) return requested;
  return requested.map((week, index) => ({
    ...week, slots: week.slots.filter((slot) => weekdaysByWeek[index]?.includes(weekdayOfISO(slot.dateISO))),
  }));
}

export function swimWorkoutWeekRange(plan: SwimPlanRow, workouts: SwimWorkoutRow[], workout: SwimWorkoutRow) {
  const weekIndex = swimWorkoutDefinition(workout).weekIndex;
  const schedule = swimPlanDefinition(plan).schedule;
  let startDate = schedule.calendarWeeks ? mondayOfYmd(schedule.startDate) : schedule.startDate;
  let firstWeek = 0;
  const resume = [...plan.state.decisions].reverse().find((entry) => entry.kind === "schedule" && entry.decision === "accepted");
  if (resume) {
    const preview = z.object({
      startDate: z.string(), dates: z.array(z.object({ id: z.string().uuid() })).min(1),
    }).parse(resume.inputSnapshot.preview);
    const ids = new Set(preview.dates.map((entry) => entry.id));
    if (ids.has(workout.id)) {
      startDate = preview.startDate;
      firstWeek = Math.min(...workouts.filter((row) => ids.has(row.id)).map((row) => swimWorkoutDefinition(row).weekIndex));
    }
  }
  const week = standaloneWeekRequests(startDate, weekIndex - firstWeek + 1, [0, 1, 2, 3, 4, 5, 6]).at(-1)!;
  const endDate = addDaysToYmd(week.startDateISO, 6);
  return {
    min: week.startDateISO > plan.started_on ? week.startDateISO : plan.started_on,
    max: endDate < plan.ends_on ? endDate : plan.ends_on,
  };
}

export function swimWorkoutDateRange(plan: SwimPlanRow, workouts: SwimWorkoutRow[], workout: SwimWorkoutRow, today: string) {
  const range = swimWorkoutWeekRange(plan, workouts, workout);
  const tomorrow = addDaysToYmd(today, 1);
  return { ...range, min: range.min > tomorrow ? range.min : tomorrow };
}
