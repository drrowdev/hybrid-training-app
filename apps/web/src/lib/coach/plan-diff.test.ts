import { describe, expect, it } from "vitest";
import { diffPlans, unchangedShare } from "./plan-diff";
import type { CoachPlan, PlanSession } from "./plan-eval";

const session = (title: string, minutes: number, intensity: PlanSession["intensity"] = "easy", modality: PlanSession["modality"] = "run"): PlanSession => ({ modality, title, minutes, intensity });
const phase = (name: string, hours: number) => ({ name, startDate: "2027-01-18", endDate: "2027-02-14", emphasis: ["base"], weeklyHours: hours, rationale: "Build." });
const plan = (days: CoachPlan["detailedWeeks"][number]["days"], hours = 6, weekStart = "2027-01-18"): CoachPlan => ({
  goalAssessment: "", assumptions: [], questions: [], lifestyle: [], monitoring: [], phases: [phase("Base", hours)], detailedWeeks: [{ weekStart, days }],
});

describe("plan diff", () => {
  it("is empty and fully unchanged for the same plan", () => {
    const a = plan({ Tue: [session("Easy", 40)], Thu: [session("Lift", 60, "hard", "strength")] });
    const diff = diffPlans(a, JSON.parse(JSON.stringify(a)));
    expect(diff.sessions).toEqual([]);
    expect(diff.phases).toEqual([]);
    expect(unchangedShare(diff)).toBe(1);
  });

  it("names each change by week, day and position, with the fields that differ", () => {
    const before = plan({ Tue: [session("Easy", 40)], Thu: [session("Lift", 60, "hard", "strength")], Sat: [session("Long", 60)] });
    const after = plan({ Tue: [session("Easy", 30)], Thu: [session("Lift", 60, "hard", "strength")], Sun: [session("Swim", 30, "easy", "swim")] });
    const diff = diffPlans(before, after);
    expect(diff.sessions).toEqual([
      expect.objectContaining({ kind: "changed", where: "2027-01-18 Tue #0", fields: ["minutes"] }),
      expect.objectContaining({ kind: "removed", where: "2027-01-18 Sat #0" }),
      expect.objectContaining({ kind: "added", where: "2027-01-18 Sun #0" }),
    ]);
    expect(diff.unchangedSessions).toBe(1);
    expect(unchangedShare(diff)).toBeCloseTo(1 / 4);
  });

  it("reports phases changed, and weeks that only one plan holds", () => {
    const before = plan({ Tue: [session("Easy", 40)] }, 6);
    const after = { ...plan({ Tue: [session("Easy", 40)] }, 5), detailedWeeks: [...plan({ Tue: [session("Easy", 40)] }).detailedWeeks, ...plan({ Tue: [session("Easy", 40)] }, 6, "2027-01-25").detailedWeeks] };
    const diff = diffPlans(before, after);
    expect(diff.phases).toEqual([{ kind: "changed", name: "Base", fields: ["weeklyHours"] }]);
    expect(diff.weeksAdded).toEqual(["2027-01-25"]);
    expect(diff.weeksRemoved).toEqual([]);
  });
});
