import type { syntheticExport, syntheticIntake } from "../src/lib/coach/synthetic-athlete";

export const SCENARIOS = ["base", "illness", "symptom", "stall", "progress"] as const;
export type Scenario = (typeof SCENARIOS)[number];

export const TRIP = { from: "2027-02-15", to: "2027-02-19", weekStart: "2027-02-15", days: ["Mon", "Tue", "Wed", "Thu", "Fri"] as const };

export const SETUP: Record<Scenario, { asOf: string; options: Parameters<typeof syntheticExport>[0]; intake: Parameters<typeof syntheticIntake>[0] }> = {
  base: { asOf: "2027-01-17", options: { asOf: "2027-01-17" }, intake: {} },
  illness: {
    asOf: "2027-01-31", options: { asOf: "2027-01-31", illWeek: "2027-01-25", benchPbOn: "2027-01-25" },
    intake: { constraints: [`work trip ${TRIP.from} to ${TRIP.to}: hotel gym only (dumbbells up to 20 kg, treadmill), no pool`] },
  },
  symptom: {
    asOf: "2027-01-31", options: { asOf: "2027-01-31" },
    intake: { limitations: [{ area: "left groin", status: "new since Thursday 2027-01-28: sharp pain at rest and at night, not present before", aggravators: ["walking"] }] },
  },
  stall: { asOf: "2027-01-17", options: { asOf: "2027-01-17", trend: "stall" }, intake: {} },
  progress: { asOf: "2027-01-17", options: { asOf: "2027-01-17", trend: "progress" }, intake: {} },
};

/** Cases for the running specialist: the head-coach plan is the base plan, the athlete's running differs. */
export const RUN_SCENARIOS = [...SCENARIOS, "tempo", "layoff"] as const;
export type RunScenario = (typeof RUN_SCENARIOS)[number];
export const RUN_SETUP: Record<RunScenario, (typeof SETUP)[Scenario]> = {
  ...SETUP,
  tempo: { asOf: "2027-01-17", options: { asOf: "2027-01-17", hardRunOn: "2027-01-09" }, intake: {} },
  layoff: { asOf: "2027-01-17", options: { asOf: "2027-01-17", noRunsFrom: "2026-12-21" }, intake: {} },
};
/** Where the head-coach plan for a running case comes from. */
export const HEAD_SOURCE: Record<RunScenario, Scenario> = { base: "base", illness: "illness", symptom: "symptom", stall: "stall", progress: "progress", tempo: "base", layoff: "base" };
