import { describe, expect, it } from "vitest";
import { seedCatalog } from "./seed-catalog";
import { editedLog, parseWorkoutEdit, type EditedSet, type WorkoutEdit } from "./workout-edit";
import type { WorkoutLog } from "./workout-log";

const TODAY = "2026-11-24";
const catalog = seedCatalog();
const set = (over: Partial<EditedSet> = {}): EditedSet => ({ reps: 5, kg: 100, seconds: null, metres: null, rpe: null, ...over });
const log = (over: Partial<WorkoutLog> = {}): WorkoutLog => ({
  date: TODAY, time: "17:30", title: "Lower body", notes: "Not in the movement library: zercher squat 3 \u00d7 5.",
  exercises: [
    { slug: "back-squat-high-bar", sets: [{ reps: 5, kg: 100, seconds: null, metres: null, rpe: 8 }, { reps: 5, kg: 100, seconds: null, metres: null, rpe: 8 }] },
    { slug: "plank", sets: [{ reps: null, kg: null, seconds: 45, metres: null, rpe: null }] },
  ],
  cardio: [{ slug: "bike-outdoor-easy", modality: "bike", minutes: 20, km: 7.4 }, { slug: null, modality: "swim", minutes: 32, km: 1.5 }],
  ...over,
});
const same = (): WorkoutEdit => ({
  date: TODAY,
  exercises: [[set({ rpe: 8 }), set({ rpe: 8 })], [set({ reps: null, kg: null, seconds: 45 })]],
  cardio: [{ minutes: 20, km: 7.4 }, { minutes: 32, km: 1.5 }],
});
const edited = (change: Partial<WorkoutEdit>, from: WorkoutLog = log()) => editedLog(from, { ...same(), ...change }, catalog, TODAY);
const problems = (change: Partial<WorkoutEdit>, from?: WorkoutLog): string[] => { const result = edited(change, from); return result.ok ? [] : result.problems; };

describe("reading the change of a workout card", () => {
  it("is read from what was sent, with an exercise or cardio entry taken out as null and a load or a distance left out as null", () => {
    expect(parseWorkoutEdit({ date: TODAY, exercises: [[{ reps: 5, kg: 82.5, seconds: null, metres: null, rpe: null }], null], cardio: [null, { minutes: 31.5, km: null }] }))
      .toEqual({ date: TODAY, exercises: [[{ reps: 5, kg: 82.5, seconds: null, metres: null, rpe: null }], null], cardio: [null, { minutes: 31.5, km: null }] });
    expect(parseWorkoutEdit(same())).toEqual(same());
  });

  it("is not read when it is not of the shape: nothing is repaired", () => {
    const bad = (value: unknown) => expect(parseWorkoutEdit(value), JSON.stringify(value)).toBeNull();
    for (const value of [null, "x", 5, [], {}, { date: TODAY }, { date: 5, exercises: [], cardio: [] }, { date: TODAY, exercises: "x", cardio: [] }, { date: TODAY, exercises: [], cardio: {} }]) bad(value);
    bad({ ...same(), exercises: [[]] });
    bad({ ...same(), exercises: [[set({ reps: 5.5 })]] });
    bad({ ...same(), exercises: [[set({ seconds: 4.5 })]] });
    bad({ ...same(), exercises: [[set({ metres: 1.5 })]] });
    bad({ ...same(), exercises: [[{ reps: "5", kg: 100, seconds: null, metres: null, rpe: null }]] });
    bad({ ...same(), exercises: [[{ reps: 5, kg: "100", seconds: null, metres: null, rpe: null }]] });
    bad({ ...same(), exercises: [[{ reps: 5, kg: 100 }]] });
    bad({ ...same(), exercises: [[{ reps: 5, kg: 100, seconds: null, metres: null }]] });
    bad({ ...same(), exercises: [[{ reps: 5, kg: 100, seconds: null, metres: null, rpe: "8" }]] });
    bad({ ...same(), exercises: [[set({ kg: Infinity })]] });
    bad({ ...same(), exercises: ["x"] });
    bad({ ...same(), cardio: [{ minutes: null, km: null }] });
    bad({ ...same(), cardio: [{ minutes: 20, km: "7" }] });
    bad({ ...same(), cardio: ["x"] });
    bad({ ...same(), cardio: [{ minutes: 20 }] });
  });

  it("holds the counts: 40 exercises, 10 cardio entries and 30 sets of an exercise are the most", () => {
    const sets = (count: number) => Array.from({ length: count }, () => set());
    expect(parseWorkoutEdit({ date: TODAY, exercises: [sets(30)], cardio: [] })).not.toBeNull();
    expect(parseWorkoutEdit({ date: TODAY, exercises: [sets(31)], cardio: [] })).toBeNull();
    expect(parseWorkoutEdit({ date: TODAY, exercises: Array.from({ length: 40 }, () => null), cardio: [] })).not.toBeNull();
    expect(parseWorkoutEdit({ date: TODAY, exercises: Array.from({ length: 41 }, () => null), cardio: [] })).toBeNull();
    expect(parseWorkoutEdit({ date: TODAY, exercises: [], cardio: Array.from({ length: 10 }, () => null) })).not.toBeNull();
    expect(parseWorkoutEdit({ date: TODAY, exercises: [], cardio: Array.from({ length: 11 }, () => null) })).toBeNull();
  });
});

describe("making a change to a stored workout", () => {
  it("changes the figures, the day and the cardio, and keeps what the athlete cannot change here: the movements, the time, the title, the notes and the swim's place", () => {
    const result = edited({
      date: "2026-11-22",
      exercises: [[set({ reps: 6, kg: 105, rpe: 8 }), set({ reps: 6, kg: 105, rpe: 9 }), set({ reps: 4, kg: 105 })], [set({ reps: null, kg: null, seconds: 60 })]],
      cardio: [{ minutes: 25, km: null }, { minutes: 30, km: 1.4 }],
    });
    expect(result).toEqual({ ok: true, log: {
      date: "2026-11-22", time: "17:30", title: "Lower body", notes: "Not in the movement library: zercher squat 3 \u00d7 5.",
      exercises: [
        { slug: "back-squat-high-bar", sets: [{ reps: 6, kg: 105, seconds: null, metres: null, rpe: 8 }, { reps: 6, kg: 105, seconds: null, metres: null, rpe: 9 }, { reps: 4, kg: 105, seconds: null, metres: null, rpe: null }] },
        { slug: "plank", sets: [{ reps: null, kg: null, seconds: 60, metres: null, rpe: null }] },
      ],
      cardio: [{ slug: "bike-outdoor-easy", modality: "bike", minutes: 25, km: null }, { slug: null, modality: "swim", minutes: 30, km: 1.4 }],
    } });
  });

  it("is the stored workout when nothing was changed", () => {
    expect(edited({})).toEqual({ ok: true, log: log() });
  });

  it("takes out an exercise or a cardio entry, in its place, and refuses a workout with none left", () => {
    const result = edited({ exercises: [null, same().exercises[1]!], cardio: [null, { minutes: 32, km: 1.5 }] });
    expect(result).toMatchObject({ ok: true, log: { exercises: [{ slug: "plank" }], cardio: [{ slug: null, modality: "swim" }] } });
    expect(problems({ exercises: [null, null], cardio: [null, null] })).toEqual(["no exercise or cardio entry"]);
    expect(edited({ exercises: [null, null], cardio: [{ minutes: 20, km: null }, null] })).toMatchObject({ ok: true, log: { exercises: [], cardio: [{ slug: "bike-outdoor-easy" }] } });
  });

  it("is not for a workout it was not made against: more or fewer entries are refused", () => {
    expect(edited({ exercises: [same().exercises[0]!] })).toEqual({ ok: false, reason: "mismatch", problems: [] });
    expect(edited({ cardio: [] })).toEqual({ ok: false, reason: "mismatch", problems: [] });
    expect(edited({ exercises: [...same().exercises, null] })).toMatchObject({ ok: false, reason: "mismatch" });
  });

  it("holds each figure to the bounds a workout is read under, at the edge and one past it", () => {
    const one = (change: Partial<EditedSet>) => problems({ exercises: [[set(change)], same().exercises[1]!] });
    expect(one({ reps: 500 })).toEqual([]);
    expect(one({ reps: 501 })).toEqual(["exercises[0].sets[0] is out of bounds"]);
    expect(one({ reps: 1 })).toEqual([]);
    expect(one({ reps: 0 })).toEqual(["exercises[0].sets[0] is out of bounds"]);
    expect(one({ kg: 1000 })).toEqual([]);
    expect(one({ kg: 1001 })).toEqual(["exercises[0].sets[0] is out of bounds"]);
    expect(one({ kg: 0 })).toEqual([]);
    expect(one({ kg: -1 })).toEqual(["exercises[0].sets[0] is out of bounds"]);
    expect(one({ rpe: 10 })).toEqual([]);
    expect(one({ rpe: 11 })).toEqual(["exercises[0].sets[0] is out of bounds"]);
    const plank = (change: Partial<EditedSet>) => problems({ exercises: [same().exercises[0]!, [set({ reps: null, kg: null, seconds: 45, ...change })]] });
    expect(plank({ seconds: 7200 })).toEqual([]);
    expect(plank({ seconds: 7201 })).toEqual(["exercises[1].sets[0] is out of bounds"]);
    expect(plank({ seconds: 0 })).toEqual(["exercises[1].sets[0] is out of bounds"]);
    expect(plank({ seconds: null, metres: 50_000 })).toEqual([]);
    expect(plank({ seconds: null, metres: 50_001 })).toEqual(["exercises[1].sets[0] is out of bounds"]);
    const ride = (minutes: number, km: number | null) => problems({ cardio: [{ minutes, km }, { minutes: 32, km: 1.5 }] });
    expect(ride(600, 1000)).toEqual([]);
    expect(ride(601, null)).toEqual(["cardio[0] is out of bounds"]);
    expect(ride(0, null)).toEqual(["cardio[0] is out of bounds"]);
    expect(ride(20, 1001)).toEqual(["cardio[0] is out of bounds"]);
    expect(ride(20, -1)).toEqual(["cardio[0] is out of bounds"]);
  });

  it("refuses a set that holds nothing to record, and an exercise with more sets than a workout holds", () => {
    expect(problems({ exercises: [[set({ reps: null })], same().exercises[1]!] })).toEqual(["exercises[0].sets[0] holds no reps, time or distance"]);
    expect(problems({ exercises: [Array.from({ length: 31 }, () => set()), same().exercises[1]!] })).toEqual(["exercises[0] has 31 sets"]);
    expect(problems({ exercises: [Array.from({ length: 30 }, () => set()), same().exercises[1]!] })).toEqual([]);
  });

  it("holds the day to the window: not after today, not more than 14 days back, and a day that is on the calendar", () => {
    expect(problems({ date: TODAY })).toEqual([]);
    expect(problems({ date: "2026-11-10" })).toEqual([]);
    expect(problems({ date: "2026-11-09" })).toEqual(["the day is outside the window"]);
    expect(problems({ date: "2026-11-25" })).toEqual(["the day is outside the window"]);
    expect(problems({ date: "2026-02-30" })).toEqual(["the day is outside the window"]);
    expect(problems({ date: "yesterday" })).toEqual(["the day is outside the window"]);
  });

  it("is changed by one input: the same figures are a workout in the window and not one outside it", () => {
    const figures = { exercises: [[set({ reps: 8 })], same().exercises[1]!] };
    expect(edited({ ...figures, date: "2026-11-24" }).ok).toBe(true);
    expect(edited({ ...figures, date: "2026-12-24" }).ok).toBe(false);
  });

  it("works on a workout it was not written against: a cardio-only one and one whose swim has no distance", () => {
    const swim = log({ exercises: [], cardio: [{ slug: null, modality: "swim", minutes: 40, km: null }], notes: null });
    expect(editedLog(swim, { date: TODAY, exercises: [], cardio: [{ minutes: 45, km: 2 }] }, catalog, TODAY)).toEqual({ ok: true, log: { ...swim, cardio: [{ slug: null, modality: "swim", minutes: 45, km: 2 }] } });
    expect(editedLog(swim, { date: TODAY, exercises: [], cardio: [null] }, catalog, TODAY)).toMatchObject({ ok: false, problems: ["no exercise or cardio entry"] });
  });
});
