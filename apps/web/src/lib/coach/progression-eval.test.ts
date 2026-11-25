import { describe, expect, it } from "vitest";
import type { CoachPlan, Day, PlanPhase, PlanSession } from "./plan-eval";
import { comparePlans, evaluateProgression, weekProfiles, type ProgressionContext } from "./progression-eval";

const s = (modality: PlanSession["modality"], minutes: number, intensity: PlanSession["intensity"] = "moderate", race = false): PlanSession => ({ modality, title: `${modality} ${minutes}`, minutes, intensity, ...(race ? { race } : {}) });
const week = (weekStart: string, days: Partial<Record<Day, PlanSession[]>>) => ({ weekStart, days });
const phase = (name: string, startDate: string, endDate: string, weeklyHours: number): PlanPhase => ({ name, startDate, endDate, weeklyHours, emphasis: ["base"], rationale: "" });
const plan = (detailedWeeks: CoachPlan["detailedWeeks"], phases: PlanPhase[] = []): CoachPlan => ({ goalAssessment: "", assumptions: [], questions: [], lifestyle: [], monitoring: [], phases, detailedWeeks });
const context: ProgressionContext = { priorWeeklyMinutes: [300, 300, 300, 300], priorByModality: Array.from({ length: 4 }, () => ({ run: 90, strength: 120, swim: 60, hyrox: 30 })), races: [] };
const codes = (p: CoachPlan, c = context) => evaluateProgression(p, c).filter((finding) => finding.level !== "info").map((finding) => finding.code);

describe("progression", () => {
  it("adds up minutes by modality, leaves a race day out and counts hard minutes", () => {
    const [first] = weekProfiles(plan([week("2027-01-18", { Mon: [s("strength", 60, "hard")], Wed: [s("run", 40)], Sat: [s("hyrox", 90, "hard", true)] })]));
    expect(first).toMatchObject({ total: 100, hardMinutes: 60, hardSessions: 1, race: true, minutes: { strength: 60, run: 40, hyrox: 0 } });
  });

  it("flags a modality that rises faster than the athlete's own recent weeks allow, running first", () => {
    const steady = week("2027-01-18", { Mon: [s("strength", 120)], Tue: [s("run", 90)], Thu: [s("swim", 60)], Sat: [s("hyrox", 30)] });
    expect(codes(plan([steady]))).toEqual([]);
    const jump = week("2027-01-18", { Mon: [s("strength", 120)], Tue: [s("run", 108)], Thu: [s("swim", 60)], Sat: [s("hyrox", 30)] });
    expect(codes(plan([jump]))).toContain("run_ramp");
    const swim = week("2027-01-18", { Mon: [s("strength", 120)], Tue: [s("run", 90)], Thu: [s("swim", 75)], Sat: [s("hyrox", 30)] });
    expect(codes(plan([swim]))).not.toContain("swim_ramp");
    expect(codes(plan([week("2027-01-18", { Mon: [s("strength", 120)], Tue: [s("run", 90)], Thu: [s("swim", 90)], Sat: [s("hyrox", 30)] })]))).toContain("swim_ramp");
  });

  it("reads a rise from what is held when the athlete did less the week before: the runs another coach sets are in the week whatever they ran last week", () => {
    const skipped = { ...context, priorWeeklyMinutes: [300, 300, 300, 300], priorByModality: Array.from({ length: 4 }, () => ({ run: 25, strength: 120, swim: 60, hyrox: 30 })) };
    const week45 = plan([week("2027-01-18", { Mon: [s("strength", 120)], Tue: [s("run", 45)], Thu: [s("swim", 60)], Sat: [s("hyrox", 30)] })]);
    expect(codes(week45, skipped)).toContain("run_ramp");
    expect(codes(week45, { ...skipped, held: { run: 45 } })).not.toContain("run_ramp");
    // Only what is held: a week that rises beyond it is the plan's own rise and is read from the held level.
    const week60 = plan([week("2027-01-18", { Mon: [s("strength", 120)], Tue: [s("run", 60)], Thu: [s("swim", 60)], Sat: [s("hyrox", 30)] })]);
    expect(codes(week60, { ...skipped, held: { run: 45 } })).toContain("run_ramp");
    // A modality that is not held is read as before, whatever else is.
    const swim = plan([week("2027-01-18", { Mon: [s("strength", 120)], Tue: [s("run", 25)], Thu: [s("swim", 90)], Sat: [s("hyrox", 30)] })]);
    expect(codes(swim, { ...skipped, held: { run: 45 } })).toContain("swim_ramp");
  });

  it("measures a week against the four before it, the athlete's own history first, and wants an easier week within four", () => {
    expect(codes(plan([week("2027-01-18", { Mon: [s("strength", 410)] })]))).toEqual(expect.arrayContaining(["total_ramp", "acute_chronic"]));
    const rising = ["2027-01-18", "2027-01-25", "2027-02-01", "2027-02-08", "2027-02-15"].map((start, index) => week(start, { Mon: [s("strength", 300 + index * 12)] }));
    expect(codes(plan(rising))).toContain("no_easier_week");
    rising[2] = week("2027-02-01", { Mon: [s("strength", 250)] });
    expect(codes(plan(rising))).not.toContain("no_easier_week");
  });

  it("wants a build across the phases that is real: not flat, not a deload that is barely lighter, not months with no easier phase", () => {
    const flat = plan([], [phase("Base", "2027-01-18", "2027-02-07", 5), phase("Build", "2027-02-08", "2027-02-28", 5.1), phase("Build 2", "2027-03-01", "2027-03-21", 5.1), phase("Build 3", "2027-03-22", "2027-04-11", 5.1)]);
    expect(codes(flat)).toEqual(expect.arrayContaining(["flat_volume", "weak_build", "no_lighter_phase"]));
    const shallow = plan([], [phase("Base", "2027-01-18", "2027-02-07", 5.5), phase("Deload", "2027-02-08", "2027-02-14", 5.2), phase("Build", "2027-02-15", "2027-03-07", 6.5), phase("Peak", "2027-03-08", "2027-03-28", 7)]);
    expect(codes(shallow)).toContain("shallow_deload");
    expect(codes(shallow)).not.toContain("weak_build");
    const good = plan([], [phase("Base", "2027-01-18", "2027-02-07", 5.5), phase("Deload", "2027-02-08", "2027-02-14", 4.2), phase("Build", "2027-02-15", "2027-03-07", 6.5), phase("Peak", "2027-03-08", "2027-03-28", 7)]);
    expect(codes(good)).toEqual([]);
  });
});

describe("agreement between plans", () => {
  const phases = [phase("Base", "2027-01-18", "2027-02-07", 5), phase("Build", "2027-02-08", "2027-02-28", 5.5)];
  const a = plan([week("2027-01-18", { Mon: [s("strength", 60)], Wed: [s("run", 40, "hard")], Sat: [s("run", 50, "easy")] })], phases);

  it("is complete for the same plan and shows where two plans differ", () => {
    expect(comparePlans(a, JSON.parse(JSON.stringify(a)))).toMatchObject({ phases: { boundaryOverlap: 1, hoursMeanAbsDiff: 0 }, weeks: { totalMeanAbsPct: 0 }, slotOverlap: 1, sameTitleShare: 1 });
    const b = plan([week("2027-01-18", { Tue: [s("strength", 60)], Thu: [s("run", 40, "hard")], Sat: [s("run", 60, "easy")] })], [phase("Base", "2027-01-18", "2027-02-14", 4.5), phase("Build", "2027-02-15", "2027-02-28", 5.5)]);
    const result = comparePlans(a, b);
    expect(result.phases.boundaryOverlap).toBeLessThan(1);
    expect(result.slotOverlap).toBeLessThan(0.5);
    expect(result.weeks.byModalityMeanAbsPct["run"]).toBeCloseTo(0.1, 5);
    expect(result.weeks.byModalityMeanAbsPct["strength"]).toBe(0);
  });
});
