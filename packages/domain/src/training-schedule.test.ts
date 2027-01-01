import { describe, expect, it } from "vitest";
import { hasRemainingProgramWorkouts, isPlannedRest, keySessionLosses, nextProgramCommitment, progressionMargin, sessionLimitOn, trainingWorkoutDates, type TrainingCommitment } from "./training-schedule";

it("DC-K4: count partial increases and reserve easier weeks without assuming more than could have elapsed", () => {
  const terms = { maxStepMinutes: 8, easierWeeks: 2 };
  const open = (weeks: number) => Array.from({ length: weeks }, () => null);
  expect(progressionMargin(terms, 40, 57, open(5))).toMatchObject({ increases: 3, spareWeeks: 0, spareIfOneLost: -1 });
  expect(progressionMargin(terms, 40, 57, open(4), 1)).toMatchObject({ minimumEasierWeeksLeft: 1, spareWeeks: 0 });
  expect(progressionMargin(terms, 40, 57, open(2), 4)).toMatchObject({ minimumEasierWeeksLeft: 0, spareWeeks: -1 });
  expect(progressionMargin({ ...terms, maxStepMinutes: 9 }, 40, 57, open(4))).toMatchObject({ increases: 2, spareWeeks: 0 });
});

it("DC-K4: a short window can cover an easier week but cannot supply a longer outing", () => {
  const margin = (caps: (number | null)[]) =>
    progressionMargin({ maxStepMinutes: 8, easierWeeks: 1 }, 24, 45, caps);
  expect(margin([25, 26, null, null])).toMatchObject({ limitedToMinutes: 42 });
  expect(margin([29, 18, null, null])).not.toHaveProperty("limitedToMinutes");
  expect(margin([null, null, null, 18])).not.toHaveProperty("limitedToMinutes");
});

it("DC-K4: the reachable length is the exact best over which weeks are held as easier", () => {
  const terms = { maxStepMinutes: 15, easierWeeks: 1 };
  expect(progressionMargin(terms, 60, 105, [61, null, null])).toMatchObject({ reachableMinutes: 90 });
  expect(progressionMargin(terms, 60, 91, [61, null, null])).toMatchObject({ reachableMinutes: 90 });
  expect(progressionMargin(terms, 60, 90, [61, null, null])).not.toHaveProperty("reachableMinutes");
  // Enough weeks by count, but the dated limits hold the length back.
  expect(progressionMargin(terms, 60, 90, [61, 61, 61, null])).toMatchObject({ spareWeeks: 1, limitedToMinutes: 76 });
  // A blocked week is shown as an assumption, never credited.
  expect(progressionMargin(terms, 60, 90, [null, null], 0, 1))
    .toMatchObject({ spareWeeks: -1, reachableMinutes: 75, spareWeeksIfBlockedWeeksWereEasier: 0 });
});

it("DC-K4: the tightest matching session limit applies through both date boundaries", () => {
  const limits = [
    { modality: "run", maxMinutes: 60 },
    { modality: "run", days: ["Tue"], maxMinutes: 45, from: "2027-02-09", until: "2027-02-16" },
    { modality: "run", days: ["Thu"], maxMinutes: 30 },
  ];
  expect(sessionLimitOn(limits, "run", "Tue")).toBe(60);
  expect(sessionLimitOn(limits, "run", "Tue", "2027-02-09")).toBe(45);
  expect(sessionLimitOn(limits, "run", "Tue", "2027-02-16")).toBe(45);
  expect(sessionLimitOn(limits, "run", "Tue", "2027-02-23")).toBe(60);
  expect(sessionLimitOn(limits, "bike", "Tue", "2027-02-09")).toBeNull();
});

it("DC-K4: losing a key session spans a planned pause but never assumes an unknown week was empty", () => {
  const loss = (value: number | null) => keySessionLosses([
    { week: "2027-03-01", value: 40 }, { week: "2027-03-08", value },
    { week: "2027-03-15", value: 50 }, { week: "2027-03-22", value: 55 },
  ])[2];
  expect(loss(0)).toMatchObject({ rise: 15, weeksApart: 3, laterKeySessions: 1 });
  expect(loss(null)).not.toHaveProperty("rise");
  expect(loss(45)).toMatchObject({ rise: 10, weeksApart: 2 });
});

describe("DC-K4: resuming retained program workouts", () => {
  const workout = { date: "2026-09-28", role: "strength", skipped: false, completed: false };
  it("includes unfinished work today or later without extending the program", () => {
    expect(hasRemainingProgramWorkouts([workout], "2026-09-28")).toBe(true);
    expect(hasRemainingProgramWorkouts([{ ...workout, date: "2026-10-04" }], "2026-09-28")).toBe(true);
    expect(hasRemainingProgramWorkouts([workout], "2026-09-29")).toBe(false);
  });
  it("excludes skipped, completed and both representations of rest", () => {
    for (const row of [{ ...workout, skipped: true }, { ...workout, completed: true },
      { ...workout, role: "rest" }, { ...workout, prescription: { kind: "rest" } }]) {
      expect(hasRemainingProgramWorkouts([row], "2026-09-28")).toBe(false);
    }
    expect(hasRemainingProgramWorkouts([], "2026-09-28")).toBe(false);
  });
});

describe("DC-K4 / DC-E3: actual workout dates preserve the planned-day history", () => {
  it("keeps completed work on its actual day with a non-work trace on the scheduled day", () => {
    expect(trainingWorkoutDates("2026-09-25", "2026-09-26", true))
      .toEqual({ date: "2026-09-26", traceDate: "2026-09-25" });
  });
  it("never infers completion or catches up an unlinked planned workout", () => {
    expect(trainingWorkoutDates("2026-09-25", null, false))
      .toEqual({ date: "2026-09-25", traceDate: null });
    expect(trainingWorkoutDates("2026-09-25", "2026-09-26", false))
      .toEqual({ date: "2026-09-26", traceDate: null });
    expect(trainingWorkoutDates("2026-09-25", "2026-09-25", true))
      .toEqual({ date: "2026-09-25", traceDate: null });
  });
});

describe("DC-K3: planned rest identity", () => {
  it("recognizes both stored rest representations without inferring from names", () => {
    expect(isPlannedRest({ role: "rest" })).toBe(true);
    expect(isPlannedRest({ prescription: { kind: "rest" } })).toBe(true);
    expect(isPlannedRest({ role: "primary", prescription: { kind: "strength", title: "Rest day lifting" } })).toBe(false);
    expect(isPlannedRest({ role: null, prescription: null })).toBe(false);
    expect(isPlannedRest({})).toBe(false);
  });

  describe("nextProgramCommitment", () => {
    it("selects the next scheduled date for only the requested program without mutating inputs", () => {
      const row: TrainingCommitment = { id: "next", source: "primary", programId: "p", date: "2026-09-25", title: "Workout", state: "scheduled" };
      const rows: TrainingCommitment[] = [
        { ...row, id: "later", date: "2026-09-26" }, row,
        { ...row, id: "past", date: "2026-09-23" },
        { ...row, id: "other", programId: "q", date: "2026-09-24" },
        { ...row, id: "swim", source: "swim", date: "2026-09-24" },
        ...(["started", "completed", "paused", "rest"] as const).map((state) => ({ ...row, id: state, state, date: "2026-09-24" })),
      ];
      const before = structuredClone(rows);
      expect(nextProgramCommitment(rows, "p", "2026-09-24")).toEqual(row);
      expect(rows).toEqual(before);
      expect(nextProgramCommitment(rows, "p", "2026-09-24", "swim")?.id).toBe("swim");
      expect(nextProgramCommitment(rows, "missing", "2026-09-24")).toBeUndefined();
      expect(nextProgramCommitment(rows, "p", "2026-09-27")).toBeUndefined();
      expect(nextProgramCommitment([{ ...row, date: "2026-09-24" }], "p", "2026-09-24")?.id).toBe("next");
    });
  });
});
