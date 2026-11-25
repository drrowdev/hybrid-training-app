import { describe, expect, it } from "vitest";
import type { CoachPlan, Day, PlanSession } from "./plan-eval";
import { checkRuns } from "./run-checks";
import { runnerProfileFromExport, type RunnerProfile } from "./run-profile";
import { runWeeks } from "./run-specialist";
import type { CoachPart } from "./session-parts";

const run = (day: string, minutes: number, km: number, avg: number, max: number, laps?: { duration: number; distance: number }[]) => ({
  garmin_activity_id: Number(day.replaceAll("-", "")), started_at: `${day}T06:02:00Z`, sport: "running", duration_s: minutes * 60, distance_m: km * 1000,
  summary: { averageHR: avg, maxHR: max, ...(laps ? { laps } : {}) },
});
const easy = (day: string) => run(day, 40, 6.5, 140, 170);
const exported = (activities: object[]) => ({ exported_at: "2027-01-17T18:00:00Z", garmin_activities: activities });
const fast = run("2027-01-15", 30, 6, 168, 185, [{ duration: 270, distance: 1000 }, { duration: 265, distance: 1000 }]);
/** 80 minutes a week for two weeks, then 110 with one hard run; heart rate maximum 185. */
const usable = () => runnerProfileFromExport(exported([easy("2026-12-29"), easy("2026-12-31"), easy("2027-01-05"), easy("2027-01-07"), easy("2027-01-12"), easy("2027-01-14"), fast]));
const thin = () => runnerProfileFromExport(exported([easy("2026-12-29"), easy("2026-12-31"), easy("2027-01-05"), easy("2027-01-07"), easy("2027-01-12"), easy("2027-01-14")]));
const lapsed = () => runnerProfileFromExport(exported([easy("2026-12-01"), easy("2026-12-03"), easy("2026-12-08"), easy("2026-12-10"), easy("2026-12-15"), easy("2026-12-17"), easy("2026-12-28")]));

const cardio = (slug: string, intervals: { label: string; effort: "easy" | "steady" | "hard" | "recovery"; seconds: number }[], repeats = 1, notes = ""): CoachPart => ({ kind: "cardio", slug, intensity: "z2", repeats, intervals, notes });
const NOTE = "Stop if the hip hurts and keep the next run easy.";
const EASY_LABEL = "Easy 6:20-7:00/km, HR under 148 bpm";
const easyRun = (minutes: number, label = EASY_LABEL): PlanSession => ({ modality: "run", title: "Easy aerobic run", minutes, intensity: "easy", parts: [cardio("run-easy-z2", [{ label, effort: "easy", seconds: minutes * 60 }], 1, NOTE)] });
const quality = (hard = "Tempo 5:20-5:30/km, HR 157-168 bpm", title = "Tempo intervals"): PlanSession => ({
  modality: "run", title, minutes: 40, intensity: "hard",
  parts: [
    cardio("run-easy-z2", [{ label: "Warm-up easy, HR under 140 bpm", effort: "easy", seconds: 600 }]),
    cardio("run-threshold", [{ label: hard, effort: "hard", seconds: 360 }, { label: "Jog easy, HR under 140 bpm", effort: "recovery", seconds: 120 }], 3, NOTE),
    cardio("run-easy-z2", [{ label: "Cool-down easy, HR under 140 bpm", effort: "easy", seconds: 360 }]),
  ],
});
const race: PlanSession = { modality: "hyrox", title: "Race", minutes: 90, intensity: "hard", race: true };

const planOf = (days: Partial<Record<Day, PlanSession[]>>): CoachPlan => ({
  goalAssessment: "", assumptions: [], questions: [], lifestyle: [], monitoring: [],
  phases: [{ name: "Build", startDate: "2027-01-18", endDate: "2027-03-14", emphasis: [], weeklyHours: 6, rationale: "" }],
  detailedWeeks: [{ weekStart: "2027-01-18", days }],
});
const good = () => planOf({ Tue: [easyRun(35)], Thu: [quality()], Sat: [easyRun(45)] });
const codes = (plan: CoachPlan, profile: RunnerProfile, head = plan) => checkRuns(plan, profile, runWeeks(head, profile)).filter((finding) => finding.level === "fail").map((finding) => finding.code);

describe("run checks", () => {
  it("passes a week that follows the athlete's own data", () => {
    expect(checkRuns(good(), usable(), runWeeks(good(), usable()))).toEqual([]);
  });

  it("fails a week that rises more than 10% over the larger of the two before it", () => {
    const heavy = planOf({ Tue: [easyRun(45)], Thu: [quality()], Sat: [easyRun(46)] });
    expect(codes(heavy, usable())).toContain("run_ramp");
  });

  it("does not let the specialist add to the minutes the head coach gave", () => {
    const head = good();
    const added = planOf({ Tue: [easyRun(45)], Thu: [quality()], Sat: [easyRun(55)] });
    expect(codes(added, usable(), head)).toContain("run_added_minutes");
  });

  it("fails a run longer than the longest the athlete has done plus 15%", () => {
    expect(codes(planOf({ Tue: [easyRun(35)], Thu: [quality()], Sat: [easyRun(60)] }), usable())).toContain("run_long_jump");
  });

  it("fails an unfilled slot and a placeholder title", () => {
    const empty = planOf({ Tue: [{ modality: "run", title: "Easy run", minutes: 35, intensity: "easy" }], Sat: [easyRun(45)] });
    expect(codes(empty, usable())).toContain("run_unfilled");
    const slot = planOf({ Tue: [{ ...easyRun(35), title: "Coach slot — easy rhythm" }], Sat: [easyRun(45)] });
    expect(codes(slot, usable())).toContain("run_placeholder");
  });

  it("keeps each run inside the intensity the head coach allowed", () => {
    const slot = (minutes: number, intensity: PlanSession["intensity"]): PlanSession => ({ modality: "run", title: "Run", minutes, intensity });
    const head = planOf({ Tue: [slot(35, "easy")], Thu: [slot(40, "hard")], Sat: [slot(45, "easy")] });
    const harder = planOf({ Tue: [quality()], Thu: [quality()], Sat: [easyRun(45)] });
    expect(codes(harder, usable(), head)).toContain("run_slot_intensity");
  });

  it("fails an easy heart rate or pace the athlete's own easy running does not support, and a hard pace faster than they have run", () => {
    expect(codes(planOf({ Tue: [easyRun(35, "Easy, HR under 165 bpm")], Sat: [easyRun(45)] }), usable())).toContain("run_hr_easy");
    expect(codes(planOf({ Tue: [easyRun(35, "Easy 5:00-5:30/km")], Sat: [easyRun(45)] }), usable())).toContain("run_pace_easy");
    expect(codes(planOf({ Tue: [easyRun(35)], Thu: [quality("Tempo 4:10-4:20/km")], Sat: [easyRun(45)] }), usable())).toContain("run_pace_fast");
  });

  it("needs the first hard run to be a calibration when the data cannot support paces", () => {
    const plan = planOf({ Tue: [easyRun(35)], Thu: [quality("Hard by feel, HR 150-160 bpm")], Sat: [easyRun(45)] });
    expect(codes(plan, thin())).toContain("run_no_calibration");
    const calibrated = planOf({ Tue: [easyRun(35)], Thu: [quality("Hard by feel, HR 150-160 bpm", "Calibration: 3 x 6 min comfortably hard")], Sat: [easyRun(45)] });
    expect(codes(calibrated, thin())).not.toContain("run_no_calibration");
  });

  it("fails two hard runs on consecutive days and too much hard running in a week", () => {
    const stacked = planOf({ Wed: [quality()], Thu: [quality()], Sat: [easyRun(45)] });
    const found = codes(stacked, usable());
    expect(found).toContain("run_spacing");
    expect(found).toContain("run_hard_share");
  });

  it("keeps hard and long running away from a race, and hard running after one", () => {
    const week = planOf({ Thu: [easyRun(45)], Sat: [race], Sun: [quality()] });
    const found = codes(week, usable());
    expect(found).toContain("run_race_before");
    expect(found).toContain("run_race_after");
  });

  it("brings an athlete back from a long gap with a short easy run", () => {
    expect(codes(planOf({ Tue: [easyRun(35)] }), lapsed())).toContain("run_return");
    expect(codes(planOf({ Tue: [easyRun(30)] }), lapsed())).not.toContain("run_return");
  });

  it("asks for a note on runs with hard efforts or of 45 minutes or more", () => {
    const bare = { ...quality(), parts: quality().parts!.map((part) => (part.kind === "cardio" ? { ...part, notes: "" } : part)) };
    const found = checkRuns(planOf({ Thu: [bare] }), usable(), runWeeks(planOf({ Thu: [bare] }), usable())).filter((finding) => finding.code === "run_no_note");
    expect(found).toHaveLength(1);
  });

  it("keeps hard efforts out of the first two weeks back from a long gap", () => {
    const plan: CoachPlan = { ...planOf({ Tue: [easyRun(30)] }), detailedWeeks: [{ weekStart: "2027-01-18", days: { Tue: [easyRun(30)] } }, { weekStart: "2027-01-25", days: { Tue: [quality()] } }] };
    expect(codes(plan, lapsed())).toContain("run_return_hard");
  });

  it("limits running after a race to short easy runs", () => {
    expect(codes(planOf({ Thu: [race], Fri: [easyRun(35)] }), usable())).toContain("run_race_after");
    expect(codes(planOf({ Thu: [race], Fri: [easyRun(30)] }), usable())).not.toContain("run_race_after");
  });

  it("needs the recovery between hard efforts programmed as an interval", () => {
    const noRecovery: PlanSession = { ...quality(), parts: [quality().parts![0]!, cardio("run-threshold", [{ label: "Tempo 5:20-5:30/km, HR 157-168 bpm", effort: "hard", seconds: 360 }], 3, NOTE), quality().parts![2]!] };
    expect(codes(planOf({ Thu: [noRecovery] }), usable())).toContain("run_no_recovery");
  });

  it("keeps a note short enough to read before a run", () => {
    const wordy = (length: number) => ({ ...easyRun(35), parts: [cardio("run-easy-z2", [{ label: EASY_LABEL, effort: "easy", seconds: 2100 }], 1, "Stop if the hip hurts. ".repeat(Math.ceil(length / 23)).slice(0, length))] });
    const result = (length: number) => checkRuns(planOf({ Tue: [wordy(length)] }), usable(), runWeeks(planOf({ Tue: [wordy(length)] }), usable())).filter((finding) => finding.code === "run_note_long").map((finding) => finding.level);
    expect(result(300)).toEqual([]);
    expect(result(500)).toEqual(["warn"]);
    expect(result(800)).toEqual(["fail"]);
  });

  it("requires a warm-up and a cool-down around hard efforts", () => {
    const bare: PlanSession = { ...quality(), parts: [quality().parts![1]!] , minutes: 24 };
    expect(codes(planOf({ Thu: [bare] }), usable())).toEqual(expect.arrayContaining(["run_no_warmup", "run_no_cooldown"]));
  });
});
