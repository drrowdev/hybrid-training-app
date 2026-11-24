import { describe, expect, it } from "vitest";
import { assembleCoachContext } from "./context";
import { contextInputFromExport } from "./export-input";
import { garminSummaryFromExport } from "./garmin-summary";
import { baselineWeekMinutes, fusedWeeklyLoad } from "./load-fusion";
import { intakeToLedger } from "./intake";
import { SYNTHETIC_WEEKLY_MINUTES, syntheticExport, syntheticIntake } from "./synthetic-athlete";
import { seedCatalog } from "./seed-catalog";
import { biometricsFromExport, trainingSummaryFromExport } from "./training-summary";

const HEALTHY = "2027-01-17";
const ILL_WEEK = "2027-01-25";
const ILL_SUNDAY = "2027-01-31";

describe("synthetic athlete", () => {
  it("is deterministic and made of nothing from a real person", () => {
    expect(syntheticExport({ asOf: HEALTHY })).toEqual(syntheticExport({ asOf: HEALTHY }));
    expect(JSON.stringify(syntheticExport({ asOf: HEALTHY }))).not.toMatch(/@|http/);
  });

  it("is a man born in 1988, 185 cm and 85 kg, with 20 years of weight lifting and CrossFit, and the coach is told so", () => {
    const raw = syntheticExport({ asOf: HEALTHY });
    expect(biometricsFromExport(raw)).toMatchObject({ bodyweightKg: 85, sex: "male", declaredExperience: "highly_advanced_10y_plus" });
    const athlete = intakeToLedger(syntheticIntake(), HEALTHY).find((entry) => entry.topic === "athlete");
    expect(athlete?.data).toEqual({ sex: "male", heightCm: 185, trainingYears: 20, trainingBackground: "weight lifting and CrossFit", age: "38 to 39" });
  });

  it("logs only movements the app's catalog has, so the coach can prescribe what the athlete has done", () => {
    const known = new Set(seedCatalog().map((movement) => movement.slug));
    const logged = new Set((syntheticExport({ asOf: HEALTHY })["set_logs"] as { movement: { slug: string } }[]).map((set) => set.movement.slug));
    expect([...logged].filter((slug) => !known.has(slug))).toEqual([]);
  });

  it("trains about the same amount every ordinary week, with a baseline the coach would read", () => {
    const raw = syntheticExport({ asOf: HEALTHY });
    const load = fusedWeeklyLoad(raw);
    const ordinary = load.filter((week) => week.weekStart !== "2026-11-30" && week.weekStart < "2027-01-11");
    expect(new Set(ordinary.map((week) => week.minutes))).toEqual(new Set([SYNTHETIC_WEEKLY_MINUTES]));
    expect(baselineWeekMinutes(load, HEALTHY)).toBeGreaterThan(250);
    expect(garminSummaryFromExport(raw)!.baselineWeeklyMinutes).toBe(baselineWeekMinutes(load, HEALTHY));
  });

  it("counts each lifting session once, from the app and the watch together", () => {
    const raw = syntheticExport({ asOf: HEALTHY });
    const week = garminSummaryFromExport(raw)!.weeks.find((entry) => entry.weekStart === "2027-01-11")!;
    expect(week.sessions).toBe(6);
    expect(week.minutes.strength).toBe(65 + 58);
    expect(trainingSummaryFromExport(raw).weeks.at(-1)!.sessions).toBe(2);
  });

  it("shows an illness week as missed training and worse recovery, then a recovering weekend", () => {
    const raw = syntheticExport({ asOf: ILL_SUNDAY, illWeek: ILL_WEEK });
    const week = fusedWeeklyLoad(raw).find((entry) => entry.weekStart === ILL_WEEK)!;
    expect(week.minutes).toBe(65 + 30);
    const health = garminSummaryFromExport(raw)!.health!;
    expect(health.days.find((day) => day.date === "2027-01-27")).toMatchObject({ restingBpm: 61, hrvMs: 49, hrvStatus: "LOW" });
    expect(health.days.find((day) => day.date === "2027-01-31")).toMatchObject({ restingBpm: 57, hrvMs: 56 });
    expect(health.avg7.restingBpm!).toBeGreaterThan(health.avg28.restingBpm!);
  });

  it("puts a personal best on the day asked for and nowhere else", () => {
    const raw = syntheticExport({ asOf: ILL_SUNDAY, illWeek: ILL_WEEK, benchPbOn: "2027-01-25" });
    const bench = trainingSummaryFromExport(raw).lifts.find((lift) => lift.movement === "bench-press-flat")!;
    expect(bench.bestSet).toEqual({ weightKg: 95, reps: 3 });
    expect(bench.trendPct!).toBeGreaterThan(0);
    const without = trainingSummaryFromExport(syntheticExport({ asOf: ILL_SUNDAY, illWeek: ILL_WEEK })).lifts.find((lift) => lift.movement === "bench-press-flat")!;
    expect(without.bestSet.weightKg).toBeLessThan(95);
  });

  it("reaches the coach as a known history with its stated limits, goal and schedule", () => {
    const raw = syntheticExport({ asOf: HEALTHY });
    const context = assembleCoachContext(contextInputFromExport(raw, { garmin: true }), intakeToLedger(syntheticIntake(), HEALTHY));
    expect(context.questions.map((question) => question.code)).toEqual([]);
    expect(context.history.status).toBe("known");
    expect(context.readiness.status).toBe("known");
  });
});
