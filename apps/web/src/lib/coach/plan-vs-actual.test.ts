import { describe, expect, it } from "vitest";
import type { GarminModality } from "./garmin-modality";
import type { GarminSummary } from "./garmin-summary";
import type { CoachPlan, PlanSession } from "./plan-eval";
import { garminSummaryFromExport } from "./garmin-summary";
import { planVsActual } from "./plan-vs-actual";
import { syntheticExport } from "./synthetic-athlete";
import { trainingSummaryFromExport } from "./training-summary";
import type { TrainingSummary } from "./training-summary";

const s = (modality: PlanSession["modality"], minutes: number, intensity: PlanSession["intensity"] = "moderate"): PlanSession => ({ modality, title: `${modality} ${minutes}`, minutes, intensity });
const plan: Pick<CoachPlan, "detailedWeeks"> = {
  detailedWeeks: [{ weekStart: "2027-01-18", days: { Mon: [s("strength", 60)], Tue: [s("run", 40, "easy")], Thu: [s("hyrox", 45)], Sat: [s("run", 60, "easy")] } }],
};
const act = (date: string, modality: GarminModality, minutes: number) => ({ date, modality, minutes, km: null, paceSecPerKm: null, swimPaceSecPer100m: null, laps: [], inApp: false, heart: null });
/** Five recent days that average what the week does, as a summary built from a real export holds them. */
const recentDays = (hrv: number, rest: number, sleep: number) => ["2027-01-20", "2027-01-21", "2027-01-22", "2027-01-23", "2027-01-24"].map((date) => ({ date, sleepHours: sleep, sleepBpm: null, restingBpm: rest, hrvMs: hrv, hrvStatus: null, stress: null }));
const health = (hrv7: number, hrv28: number, rest7 = 50, rest28 = 50, sleep7 = 7.2): GarminSummary["health"] => ({
  days: recentDays(hrv7, rest7, sleep7), avg7: { sleepHours: sleep7, sleepBpm: null, restingBpm: rest7, hrvMs: hrv7, stress: null }, avg28: { sleepHours: 7, sleepBpm: null, restingBpm: rest28, hrvMs: hrv28, stress: null },
});
const garmin = (activities: GarminSummary["activities"], h: GarminSummary["health"] = health(60, 60)): GarminSummary => ({ asOf: "2027-01-24", activities, weeks: [], baselineWeeklyMinutes: null, health: h });
const rpe = (recent: number, before: number): TrainingSummary => ({
  weeks: [...[1, 2, 3, 4, 5, 6].map((n) => ({ weekStart: `2026-12-${String(n + 6).padStart(2, "0")}`, sessions: 3, minutes: {}, avgSessionRpe: before })), { weekStart: "2027-01-11", sessions: 3, minutes: {}, avgSessionRpe: recent }],
}) as unknown as TrainingSummary;
const ASOF = "2027-01-24";

describe("plan versus actual", () => {
  it("counts a session done a day early or late, lists what was missed, and names recorded work no session accounts for", () => {
    const review = planVsActual(plan, garmin([act("2027-01-18", "strength", 58), act("2027-01-20", "run", 38), act("2027-01-23", "swim", 30)]), null, ASOF);
    const week = review.weeks[0]!;
    expect(week.planned).toEqual({ sessions: 4, minutes: 205 });
    expect(week.actual.sessions).toBe(2);
    expect(week.missed.map((entry) => entry.where)).toEqual(["2027-01-18 Thu #0", "2027-01-18 Sat #0"]);
    expect(week.extra).toEqual([{ date: "2027-01-23", modality: "swim", minutes: 30 }]);
    expect(week.adherence).toBeCloseTo((58 + 38) / 205, 1);
    expect(review.flags).toContain("low_adherence");
  });

  it("does not judge a session that is still to come, or a race day", () => {
    const raced: Pick<CoachPlan, "detailedWeeks"> = { detailedWeeks: [{ weekStart: "2027-01-18", days: { ...plan.detailedWeeks[0]!.days, Sun: [{ ...s("hyrox", 90, "hard"), race: true }] } }] };
    const review = planVsActual(raced, garmin([act("2027-01-18", "strength", 60)]), null, "2027-01-20");
    expect(review.weeks[0]!.planned.sessions).toBe(2);
    expect(review.weeks[0]!.missed.map((entry) => entry.where)).toEqual(["2027-01-18 Tue #0"]);
    expect(planVsActual(raced, garmin([]), null, "2027-01-25").weeks[0]!.planned.sessions).toBe(4);
  });

  it("flags recovery slipping: HRV down 10% or more, resting heart rate up 4 or more, sleep short, sessions feeling harder", () => {
    const done = [act("2027-01-18", "strength", 60), act("2027-01-19", "run", 40), act("2027-01-21", "hyrox", 45), act("2027-01-23", "run", 60)];
    const slipping = planVsActual(plan, garmin(done, health(50, 60, 56, 50, 6)), rpe(8.5, 7), ASOF);
    expect(slipping.flags).toEqual(expect.arrayContaining(["hrv_down", "resting_hr_up", "sleep_short", "rpe_up"]));
    expect(slipping.flags).not.toContain("ahead_of_plan");
    expect(slipping.signals.hrv.changePct).toBeCloseTo(-16.7, 1);
  });

  it("says ahead of plan only when everything was done and recovery and effort are as good or better", () => {
    const done = [act("2027-01-18", "strength", 60), act("2027-01-19", "run", 40), act("2027-01-21", "hyrox", 45), act("2027-01-23", "run", 60)];
    expect(planVsActual(plan, garmin(done, health(64, 60)), rpe(6.5, 7), ASOF).flags).toEqual(["ahead_of_plan"]);
    expect(planVsActual(plan, garmin(done, health(60, 60)), rpe(7.5, 7), ASOF).flags).not.toContain("ahead_of_plan");
  });

  it("flags a week of running that rose more than 15% over the larger of the two before it, whoever programmed it", () => {
    const minutes = (run: number) => ({ run, bike: 0, swim: 0, row: 0, strength: 0, walk: 0, hyrox: 0, class: 0, other: 0 });
    const weeks = (runs: number[]) => runs.map((run, index) => ({ weekStart: ["2026-12-28", "2027-01-04", "2027-01-11"][index]!, sessions: 2, minutes: minutes(run) }));
    const withWeeks = (runs: number[]) => ({ ...garmin([]), weeks: weeks(runs) });
    const steep = planVsActual(plan, withWeeks([60, 60, 80]), null, ASOF);
    expect(steep.flags).toContain("run_ramp_high");
    expect(steep.running.lastWeekVsBeforePct).toBeCloseTo(33.3, 1);
    expect(planVsActual(plan, withWeeks([60, 60, 68]), null, ASOF).flags).not.toContain("run_ramp_high");
    expect(planVsActual(plan, withWeeks([0, 10, 25]), null, ASOF).flags).not.toContain("run_ramp_high");
  });

  it("holds back when there is no watch data to compare with", () => {
    expect(planVsActual(plan, null, null, ASOF)).toMatchObject({ weeks: [], flags: [] });
  });
});

describe("plan versus actual on the fictional athlete", () => {
  const week = (weekStart: string): CoachPlan["detailedWeeks"][number] => ({
    weekStart, days: { Mon: [s("strength", 60)], Tue: [s("swim", 40, "easy")], Wed: [s("run", 40, "hard")], Thu: [s("hyrox", 45)], Fri: [s("run", 50, "easy")], Sat: [s("swim", 40, "easy")] },
  });
  const planned = { detailedWeeks: [week("2027-01-18"), week("2027-01-25")] };
  const review = (follow: Partial<NonNullable<Parameters<typeof syntheticExport>[0]["follow"]>>) => {
    const raw = syntheticExport({ asOf: "2027-01-31", follow: { plan: planned, from: "2027-01-18", ...follow } });
    return planVsActual(planned, garminSummaryFromExport(raw), trainingSummaryFromExport(raw), "2027-01-31");
  };

  it("finds every session done and steady recovery when the plan was followed", () => {
    const result = review({ recovery: "steady", rpe: 7.5 });
    expect(result.weeks.flatMap((entry) => entry.missed)).toEqual([]);
    for (const entry of result.weeks) expect(entry.adherence).toBeGreaterThanOrEqual(0.95);
    expect(result.flags).not.toContain("hrv_down");
  });

  it("finds the sessions that were skipped, and recovery slipping", () => {
    const result = review({ performed: (where) => !where.includes("Wed") && !where.includes("Fri"), recovery: "slipping", rpe: 9 });
    expect(result.weeks.flatMap((entry) => entry.missed).map((entry) => entry.modality)).toEqual(["run", "run", "run", "run"]);
    expect(result.flags).toEqual(expect.arrayContaining(["hrv_down", "sleep_short", "low_adherence"]));
  });
});
