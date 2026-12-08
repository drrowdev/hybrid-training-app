import { generateSwimPlan, SWIM_GENERATOR_VERSION } from "@hta/engine";
import type { SwimSetup } from "@hta/domain";
import { standaloneWeekRequests } from "@/lib/swim/model";

export const SWIM_PLAN_ID = "00000000-0000-4000-8000-0000000000a1";

/**
 * The rows of an athlete's swimming plan as their export holds them: the plan and its workouts, as the swimming module's own generator wrote them. `weekdays` are the days the module swims on, 0 for Sunday to 6 for Saturday.
 */
export function swimPlanRows(options: { start: string; weeks?: number; weekdays?: number[]; status?: string; budget?: number; unit?: "m" | "yd"; endsOn?: string; planId?: string; poolM?: number }) {
  const weeks = options.weeks ?? 2;
  const weekdays = options.weekdays ?? [2, 5];
  const planId = options.planId ?? SWIM_PLAN_ID;
  const setup: SwimSetup = {
    goal: "technique_base", experience: "recreational", course: { numerator: options.poolM ?? 25, denominator: 1, unit: options.unit ?? "m" },
    knownStrokes: ["freestyle", "backstroke"], equipment: ["kickboard", "pull_buoy"], recentComfortableLengths: 24, sessionBudgetMinutes: options.budget ?? 45,
  };
  const generated = generateSwimPlan({ setup, calibration: null, weeks: standaloneWeekRequests(options.start, weeks, weekdays) });
  if (!generated.ok) throw new Error(generated.error.message);
  const endsOn = options.endsOn ?? new Date(Date.parse(`${options.start}T00:00:00Z`) + (weeks * 7 - 1) * 86_400_000).toISOString().slice(0, 10);
  const plan = {
    id: planId, user_id: "user-a", status: options.status ?? "active", started_on: options.start, ends_on: endsOn, revision: 1,
    definition: { version: 1, setup, generatorVersion: SWIM_GENERATOR_VERSION, schedule: { startDate: options.start, weeks, weekdays }, initialDose: generated.value.dose },
    state: { version: 1, observations: [], acceptedCalibration: null, decisions: [] },
  };
  let index = 0;
  const workouts = generated.value.weeks.flatMap((week) => week.slots.map((slot) => {
    if (slot.kind !== "workout") throw new Error("Expected a workout");
    return {
      id: `00000000-0000-4000-8000-${String(100 + index++).padStart(12, "0")}`, user_id: "user-a", plan_id: planId, scheduled_date: slot.dateISO, slot: "single", revision: 1, status: "scheduled", session_id: null,
      definition: { version: 1, original: slot.original, issued: slot.issued, modifications: [], weekIndex: week.weekIndex, slotId: slot.slotId, intent: slot.intent, provisional: week.provisional },
    };
  }));
  return { swim_plans: [plan], swim_workouts: workouts };
}
