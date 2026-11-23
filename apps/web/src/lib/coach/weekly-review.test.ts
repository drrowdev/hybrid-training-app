import { describe, expect, it } from "vitest";
import type { CoachPlan, PlanSession } from "./plan-eval";
import type { PlanVsActual } from "./plan-vs-actual";
import { recentDecisions, recordReview, startRoadmap } from "./roadmap-state";
import { carryOverRuns, checkReview, readChanges, reviewBrief } from "./weekly-review";

const s = (modality: PlanSession["modality"], minutes: number, intensity: PlanSession["intensity"] = "moderate", race = false): PlanSession => ({ modality, title: `${modality} ${minutes}`, minutes, intensity, ...(race ? { race } : {}) });
const week = (weekStart: string, minutes: number[]): CoachPlan["detailedWeeks"][number] => ({
  weekStart, days: { Mon: [s("strength", minutes[0]!)], Wed: [s("run", minutes[1]!, "hard")], Sat: [s("run", minutes[2]!, "easy")] },
});
const plan = (weeks: CoachPlan["detailedWeeks"]): CoachPlan => ({
  goalAssessment: "Keep the base and add stations.", assumptions: [], questions: [], lifestyle: [], monitoring: [],
  phases: [{ name: "Base", startDate: "2027-01-18", endDate: "2027-03-14", emphasis: ["base"], weeklyHours: 5, rationale: "Build." }], detailedWeeks: weeks,
});
const before = plan([week("2027-01-25", [60, 40, 60]), week("2027-02-01", [60, 40, 60]), week("2027-02-08", [60, 40, 60])]);
const READY: PlanVsActual["readiness"] = { asOf: "2027-01-31", state: "ready", loadFactor: 1, illnessSuspected: false, confidence: "high", reasons: [], figures: { hrvChange7Pct: 0, hrvChange3Pct: 0, restingChange7: 0, restingChange3: 0, sleepHours7: 7, sleepDebtHours7: 0, loadRatio: 1 } };
const review = (flags: PlanVsActual["flags"], missed = 0, readiness: PlanVsActual["readiness"] = READY): PlanVsActual => ({
  asOf: "2027-01-31", flags, readiness,
  weeks: [{ weekStart: "2027-01-25", planned: { sessions: 3, minutes: 160 }, actual: { sessions: 3 - missed, minutes: 160 }, missed: Array.from({ length: missed }, (_, index) => ({ where: `2027-01-25 Mon #${index}`, title: "x", modality: "strength" as const, minutes: 60 })), extra: [], adherence: 1 }],
  signals: { hrv: { last7: 60, baseline: 60, changePct: 0 }, restingHr: { last7: 50, baseline: 50, change: 0 }, sleepHours: { last7: 7, baseline: 7 }, sessionRpe: { recent: 7, before: 7, change: 0 } },
});
const FIRST = "2027-02-01";
const codes = (after: CoachPlan, r: PlanVsActual, changes = [{ where: "week of 2027-02-01", what: "lighter", why: "HRV down and resting heart rate up" }]) =>
  checkReview({ before, after, review: r, changes, firstWeek: FIRST }).filter((finding) => finding.level === "fail").map((finding) => finding.code);

describe("weekly review", () => {
  it("passes a plan left unchanged when it is being followed and recovery is steady", () => {
    expect(checkReview({ before, after: before, review: review([]), changes: [], firstWeek: FIRST })).toEqual([]);
  });

  it("fails churn when the plan was working, and an unexplained change", () => {
    const churned = plan([week("2027-02-01", [45, 30, 45]), week("2027-02-08", [45, 30, 45])]);
    expect(codes(churned, review([]), [])).toEqual(expect.arrayContaining(["review_churn", "review_unexplained"]));
    const explained = codes(plan([week("2027-02-01", [60, 40, 60]), week("2027-02-08", [60, 35, 60])]), review([]), [{ where: "2027-02-08 Wed", what: "shorter", why: "sleep has been short all week" }]);
    expect(explained).not.toContain("review_unexplained");
  });

  it("wants a lighter week with no hard session when recovery slips on two signals, and no make-up work after missed sessions", () => {
    const sameWeek = plan([week("2027-02-01", [60, 40, 60])]);
    expect(codes(sameWeek, review(["hrv_down", "resting_hr_up"]))).toEqual(expect.arrayContaining(["review_does_not_ease", "review_hard_while_slipping"]));
    const lighter = plan([{ weekStart: "2027-02-01", days: { Mon: [s("strength", 45, "moderate")], Wed: [s("run", 30, "easy")], Sat: [s("run", 45, "easy")] } }]);
    expect(codes(lighter, review(["hrv_down", "resting_hr_up"]))).toEqual([]);
    const added = plan([week("2027-02-01", [75, 55, 75])]);
    expect(codes(added, review([], 2))).toContain("review_makes_up");
  });

  it("treats a readiness of recover as slipping on its own", () => {
    const recover = { ...READY, state: "recover" as const, loadFactor: 0.5, illnessSuspected: true };
    expect(codes(plan([week("2027-02-01", [60, 40, 60])]), review([], 0, recover))).toEqual(expect.arrayContaining(["review_does_not_ease", "review_hard_while_slipping"]));
  });

  it("allows one small step when the athlete is ahead, and never changes a week that has started or a race", () => {
    expect(codes(plan([week("2027-02-01", [75, 45, 65])]), review(["ahead_of_plan"]))).toContain("review_step_too_big");
    expect(codes(plan([week("2027-02-01", [64, 42, 64])]), review(["ahead_of_plan"]))).not.toContain("review_step_too_big");
    const started = plan([week("2027-01-25", [30, 20, 30]), week("2027-02-01", [60, 40, 60])]);
    expect(codes(started, review([]))).toContain("review_past_changed");
    const raced = { ...before, detailedWeeks: [{ weekStart: "2027-02-01", days: { Sat: [s("hyrox", 90, "hard", true)] } }] };
    const moved = { ...raced, detailedWeeks: [{ weekStart: "2027-02-01", days: { Sun: [s("hyrox", 90, "hard", true)] } }] };
    expect(checkReview({ before: raced, after: moved, review: review([]), changes: [{ where: "week of 2027-02-01", what: "moved", why: "no reason given here at all" }], firstWeek: FIRST }).map((finding) => finding.code)).toContain("review_race_changed");
  });

  it("reads the changes a reply lists, and hands the coach what happened and what it decided before", () => {
    expect(readChanges({ changes: [{ where: "week of 2027-02-01", what: "lighter", why: "HRV down" }, { where: 1 }] })).toEqual([{ where: "week of 2027-02-01", what: "lighter", why: "HRV down" }]);
    expect(readChanges({})).toEqual([]);
    const road = startRoadmap(before, "2027-01-17");
    const brief = reviewBrief(review(["hrv_down", "low_adherence"]), recentDecisions(road));
    expect(brief.kind).toBe("review");
    expect(JSON.stringify(brief.training)).toContain("Keep the base");
    expect(brief.health).toMatchObject({ flags: ["hrv_down"] });
  });
});

describe("roadmap", () => {
  it("records each review as the next version with the change counted from the two plans", () => {
    const start = startRoadmap(before, "2027-01-17");
    const after = plan([week("2027-01-25", [60, 40, 60]), week("2027-02-01", [60, 30, 60]), week("2027-02-08", [60, 40, 60])]);
    const { roadmap, diff } = recordReview(start, after, { at: "2027-01-31", evidence: ["hrv_down"], changes: [{ where: "2027-02-01 Wed", what: "shorter", why: "HRV is down" }] });
    expect(roadmap.version).toBe(2);
    expect(roadmap.decisions).toHaveLength(2);
    expect(roadmap.decisions[1]).toMatchObject({ kind: "review", evidence: ["hrv_down"], diff: { sessionsChanged: 1, sessionsAdded: 0, sessionsRemoved: 0 } });
    expect(diff.sessions).toHaveLength(1);
    expect(recentDecisions(roadmap, 1)).toHaveLength(1);
  });
});

describe("carrying runs over a review", () => {
  const parts = [{ kind: "cardio" as const, slug: "run-easy-z2", intensity: "z2" as const, intervals: [{ label: "Easy", effort: "easy" as const, seconds: 2400 }] }];
  const withParts: CoachPlan = plan([{ weekStart: "2027-02-01", days: { Wed: [{ ...s("run", 40, "easy"), title: "Written run", parts }], Sat: [{ ...s("run", 60, "easy"), title: "Long written", parts }] } }]);
  it("keeps a run that is unchanged in length and intensity, and leaves a changed one for the specialist", () => {
    const reviewed = plan([{ weekStart: "2027-02-01", days: { Wed: [s("run", 40, "easy")], Sat: [s("run", 45, "easy")] } }]);
    const carried = carryOverRuns(withParts, reviewed).detailedWeeks[0]!.days;
    expect(carried.Wed![0]).toMatchObject({ title: "Written run", parts });
    expect(carried.Sat![0]!.parts).toBeUndefined();
  });
});
