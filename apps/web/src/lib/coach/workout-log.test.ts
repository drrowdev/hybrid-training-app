import { describe, expect, it } from "vitest";
import { lastDoneFromExport, type LastDoneMap } from "./last-done";
import { seedCatalog } from "./seed-catalog";
import {
  checkWorkoutLog, logProblems, logWarnings, parseWorkoutLog, readStoredLog, workoutLogBrief, WORKOUT_LOG_SYSTEM,
  type DraftSet, type WorkoutLog, type WorkoutLogDraft,
} from "./workout-log";
import { workoutHashOf } from "./workout-hash";

const TODAY = "2026-11-24";
const catalog = seedCatalog();
const SQUAT = "back-squat-high-bar";
const RECORD: LastDoneMap = { [SQUAT]: { on: "2026-11-20", sets: 3, reps: 5, topKg: 100, heaviestKg: 100 } };

const set = (over: Partial<DraftSet> = {}): DraftSet => ({ count: 3, reps: 5, kg: 100, seconds: null, metres: null, rpe: null, ...over });
const draft = (over: Partial<WorkoutLogDraft> = {}): WorkoutLogDraft => ({
  date: TODAY, time: null, title: "Lower body", exercises: [{ name: "squats", slug: SQUAT, sets: [set()] }], cardio: [], notes: null, ...over,
});
const check = (workout: WorkoutLogDraft, lastDone: LastDoneMap = RECORD, from = catalog) => checkWorkoutLog(workout, { today: TODAY, catalog: from, lastDone });
const reply = (workout: unknown) => `Here you go:\n${JSON.stringify(workout)}`;

describe("reading the workout the athlete told", () => {
  it("is read from the reply, with what is missing as null, and nothing is filled in", () => {
    const read = parseWorkoutLog(reply({
      date: TODAY, time: "17:30", title: "Lower body",
      exercises: [{ name: "squats", slug: SQUAT, sets: [{ count: 3, reps: 5, kg: 100 }, { count: 1, reps: 3, kg: 110, rpe: 9 }] }, { name: "plank", slug: "plank", sets: [{ count: 2, seconds: 45 }] }],
      cardio: [{ name: "easy ride", slug: "bike-outdoor-easy", minutes: 20, km: 7.4 }], notes: "Felt strong",
    }));
    expect(read).toEqual({
      draft: {
        date: TODAY, time: "17:30", title: "Lower body", notes: "Felt strong",
        exercises: [
          { name: "squats", slug: SQUAT, sets: [{ count: 3, reps: 5, kg: 100, seconds: null, metres: null, rpe: null }, { count: 1, reps: 3, kg: 110, seconds: null, metres: null, rpe: 9 }] },
          { name: "plank", slug: "plank", sets: [{ count: 2, reps: null, kg: null, seconds: 45, metres: null, rpe: null }] },
        ],
        cardio: [{ name: "easy ride", slug: "bike-outdoor-easy", modality: null, minutes: 20, km: 7.4 }],
      },
      ask: [],
    });
  });

  it("reads a swim as cardio of its own kind with no slug, and reports a modality that is not one", () => {
    const swim = { name: "swim", slug: null, modality: "swim", minutes: 32, km: 1.5 };
    expect(parseWorkoutLog(reply({ date: TODAY, title: "Swim", exercises: [], cardio: [swim] }))).toEqual({ draft: { date: TODAY, time: null, title: "Swim", notes: null, exercises: [], cardio: [swim] }, ask: [] });
    expect(parseWorkoutLog(reply({ date: TODAY, title: "Swim", exercises: [], cardio: [{ ...swim, modality: "swimming" }] }))).toEqual({ errors: ["cardio[0].modality is not \"swim\" or null"] });
  });

  it("reports what is not of the shape, and where, and repairs nothing", () => {
    expect(parseWorkoutLog("no answer")).toEqual({ errors: ["The reply holds no answer."] });
    expect(parseWorkoutLog("{ not json }")).toEqual({ errors: ["The reply is not valid JSON."] });
    const bad = parseWorkoutLog(reply({
      date: 20261124, time: "7pm", title: "", exercises: [{ name: "squats", slug: 5, sets: [{ reps: "5", kg: "100" }] }, { name: "x", sets: [] }, 3], cardio: [{ name: "ride", minutes: "20" }, "ride"], notes: 4,
    }));
    expect(bad).toEqual({ errors: expect.arrayContaining([
      "date is not text", "time is not HH:MM or null", "title is not between 1 and 80 characters", "notes is not text of at most 500 characters or null",
      "exercises[0].slug is not text or null", "exercises[0].sets[0].count is not a whole number", "exercises[0].sets[0].reps is not a whole number or null", "exercises[0].sets[0].kg is not a number or null",
      "exercises[1].sets is not a list of sets", "exercises[2] is not an object", "cardio[0].minutes is not a number or null", "cardio[1] is not an object",
    ]) });
    expect(parseWorkoutLog(reply({ date: TODAY, title: "x", exercises: "squats", cardio: [] }))).toEqual({ errors: ["exercises is not a list"] });
    expect(parseWorkoutLog(reply({ date: TODAY, title: "x", exercises: [{ name: "plank", slug: "plank", sets: [{ count: 1, metres: 12.5 }] }], cardio: [] }))).toEqual({ errors: ["exercises[0].sets[0].metres is not a whole number or null"] });
  });
});

describe("checking the workout against what a workout can be", () => {
  it("expands each group into its sets, in the order they were done, and keeps what the athlete gave", () => {
    const checked = check(draft({ exercises: [{ name: "squats", slug: SQUAT, sets: [set({ count: 2 }), set({ count: 1, reps: 3, kg: 105, rpe: 9 })] }] }));
    expect(checked).toMatchObject({ ok: true, unmatched: [] });
    if (!checked.ok) return;
    expect(checked.log.exercises).toEqual([{ slug: SQUAT, sets: [
      { reps: 5, kg: 100, seconds: null, metres: null, rpe: null }, { reps: 5, kg: 100, seconds: null, metres: null, rpe: null }, { reps: 3, kg: 105, seconds: null, metres: null, rpe: 9 },
    ] }]);
  });

  it.each<[string, WorkoutLogDraft]>([
    ["no exercise or cardio entry", draft({ exercises: [], cardio: [] })],
    ["a day after today", draft({ date: "2026-11-25" })],
    ["a day more than 14 days back", draft({ date: "2026-11-09" })],
    ["a day that is not one", draft({ date: "2026-02-30" })],
    ["a count of no sets", draft({ exercises: [{ name: "s", slug: SQUAT, sets: [set({ count: 0 })] }] })],
    ["more than 30 sets of one exercise", draft({ exercises: [{ name: "s", slug: SQUAT, sets: [set({ count: 20 }), set({ count: 11 })] }] })],
    ["more than 40 exercises", draft({ exercises: Array.from({ length: 41 }, () => ({ name: "s", slug: SQUAT, sets: [set({ count: 1 })] })) })],
    ["no reps", draft({ exercises: [{ name: "s", slug: SQUAT, sets: [set({ reps: 0 })] }] })],
    ["more than 500 reps", draft({ exercises: [{ name: "s", slug: SQUAT, sets: [set({ reps: 501 })] }] })],
    ["a load below 0 kg", draft({ exercises: [{ name: "s", slug: SQUAT, sets: [set({ kg: -1 })] }] })],
    ["a load above 1000 kg", draft({ exercises: [{ name: "s", slug: SQUAT, sets: [set({ kg: 1001 })] }] })],
    ["a time under a second", draft({ exercises: [{ name: "s", slug: "plank", sets: [set({ reps: null, kg: null, seconds: 0 })] }] })],
    ["a time over two hours", draft({ exercises: [{ name: "s", slug: "plank", sets: [set({ reps: null, kg: null, seconds: 7201 })] }] })],
    ["a distance over 50 km", draft({ exercises: [{ name: "s", slug: "sled-push-heavy", sets: [set({ reps: null, metres: 50_001 })] }] })],
    ["an effort below 1", draft({ exercises: [{ name: "s", slug: SQUAT, sets: [set({ rpe: 0 })] }] })],
    ["an effort above 10", draft({ exercises: [{ name: "s", slug: SQUAT, sets: [set({ rpe: 11 })] }] })],
    ["cardio under a minute", draft({ exercises: [], cardio: [{ name: "r", slug: "bike-outdoor-easy", minutes: 0, km: null }] })],
    ["cardio over twelve hours", draft({ exercises: [], cardio: [{ name: "r", slug: "bike-outdoor-easy", minutes: 721, km: null }] })],
    ["a negative distance", draft({ exercises: [], cardio: [{ name: "r", slug: "bike-outdoor-easy", minutes: 30, km: -1 }] })],
    ["a distance over 1000 km", draft({ exercises: [], cardio: [{ name: "r", slug: "bike-outdoor-easy", minutes: 30, km: 1001 }] })],
    ["a log too large to keep", draft({ exercises: Array.from({ length: 40 }, () => ({ name: "s", slug: SQUAT, sets: [set({ count: 30, rpe: 8.5 })] })) })],
    ["a swim of 1500 km, which is metres written as kilometres", draft({ exercises: [], cardio: [{ name: "swim", slug: null, modality: "swim", minutes: 32, km: 1500 }] })],
    ["a swim of more than twelve hours", draft({ exercises: [], cardio: [{ name: "swim", slug: null, modality: "swim", minutes: 721, km: 3 }] })],
    ["a log less than twice the size it can be kept at", draft({ exercises: Array.from({ length: 40 }, () => ({ name: "s", slug: SQUAT, sets: [set({ count: 20, rpe: 8.5 })] })) })],
    ["a count that is not a whole number", draft({ exercises: [{ name: "s", slug: SQUAT, sets: [set({ count: 1.5 })] }] })],
    ["more than 10 cardio entries", draft({ exercises: [], cardio: Array.from({ length: 11 }, () => ({ name: "r", slug: "run-easy-z2", minutes: 10, km: null })) })],
  ])("refuses %s, with the reason and none of their words", (_, workout) => {
    const checked = check(workout);
    expect(checked).toMatchObject({ ok: false, kind: "refused", reasons: [expect.any(String)] });
    if (!checked.ok) expect(JSON.stringify(checked.reasons)).not.toMatch(/squats|Lower body/);
  });

  it("takes the first and the last day of the window", () => {
    expect(check(draft({ date: "2026-11-10" })).ok).toBe(true);
    expect(check(draft({ date: "2026-11-09" })).ok).toBe(false);
    expect(check(draft({ date: TODAY })).ok).toBe(true);
  });

  it("takes a log that is at the limits and refuses one a step over them", () => {
    expect(check(draft({ exercises: Array.from({ length: 40 }, () => ({ name: "s", slug: SQUAT, sets: [set({ count: 10, rpe: 8.5 })] })) })).ok).toBe(true);
    expect(check(draft({ exercises: [], cardio: Array.from({ length: 10 }, () => ({ name: "r", slug: "run-easy-z2", minutes: 10, km: null })) })).ok).toBe(true);
  });

  it("is not a day when it is not on the calendar, though it falls inside the window", () => {
    const facts = { today: "2026-12-05", catalog, lastDone: RECORD };
    expect(checkWorkoutLog(draft({ date: "2026-11-30" }), facts).ok).toBe(true);
    expect(checkWorkoutLog(draft({ date: "2026-11-31" }), facts)).toMatchObject({ ok: false, kind: "refused" });
  });

  it("does not save what is not in the catalog or has no figures, says which, and saves the rest (DC-K4: shown, not blocked)", () => {
    const checked = check(draft({
      exercises: [
        { name: "zercher squats", slug: null, sets: [set()] }, { name: "bent squats", slug: "not-a-movement", sets: [set()] }, { name: "no reps", slug: SQUAT, sets: [set({ reps: null })] }, { name: "squats", slug: SQUAT, sets: [set()] },
      ],
      cardio: [{ name: "swim", slug: "swim-easy", minutes: 30, km: 1 }, { name: "ride", slug: "bike-outdoor-easy", minutes: null, km: 20 }, { name: "run", slug: "run-easy-z2", minutes: 30, km: 5 }, { name: "mystery", slug: null, minutes: 30, km: null }],
    }));
    expect(checked).toMatchObject({ ok: true, unmatched: ["zercher squats 3 \u00d7 5 \u00b7 100 kg", "bent squats 3 \u00d7 5 \u00b7 100 kg", "swim 30 min 1 km", "mystery 30 min"], incomplete: ["no reps", "ride 20 km"] });
    if (!checked.ok) return;
    expect(checked.log.exercises.map((entry) => entry.slug)).toEqual([SQUAT]);
    expect(checked.log.cardio).toEqual([{ slug: "run-easy-z2", modality: "run", minutes: 30, km: 5 }]);
  });

  it("writes what is not saved into the notes with its figures, ahead of what the model noted, and leaves the notes alone when all of it is saved", () => {
    const notes = (workout: WorkoutLogDraft) => { const checked = check(workout); return checked.ok ? checked.log.notes : "refused"; };
    const muscleUps = { name: "Bar muscle-ups", slug: null, sets: [set({ count: 5, reps: 3, kg: null })] };
    expect(notes(draft({ notes: "Felt strong", exercises: [muscleUps, { name: "Face pulls", slug: SQUAT, sets: [set({ reps: null })] }, ...draft().exercises] }))).toBe("Not in the movement library: Bar muscle-ups 5 \u00d7 3. No sets or minutes given: Face pulls. Felt strong");
    expect(notes(draft({ notes: "Felt strong" }))).toBe("Felt strong");
    expect(notes(draft())).toBeNull();
    expect(notes(draft({ exercises: [muscleUps, ...draft().exercises] }))).toBe("Not in the movement library: Bar muscle-ups 5 \u00d7 3.");
  });

  it("is changed by one input: the same exercise is in the notes when the library has no slug for it, and saved as sets when it has", () => {
    const named = (slug: string | null) => check(draft({ exercises: [...draft().exercises, { name: "Meadows row", slug, sets: [set({ count: 3, reps: 10, kg: 20 })] }] }));
    expect(named("meadows-row")).toMatchObject({ ok: true, unmatched: [], log: { notes: null, exercises: [{ slug: SQUAT }, { slug: "meadows-row" }] } });
    expect(named(null)).toMatchObject({ ok: true, unmatched: ["Meadows row 3 \u00d7 10 \u00b7 20 kg"], log: { notes: "Not in the movement library: Meadows row 3 \u00d7 10 \u00b7 20 kg.", exercises: [{ slug: SQUAT }] } });
  });

  it("saves the four movements the library lacked once they are in it, each with its sets", () => {
    const named = (slug: string | null) => check(draft({ exercises: [
      { name: "Bar muscle-ups", slug: slug && "bar-muscle-up", sets: [set({ count: 5, reps: 3, kg: null })] },
      { name: "LU Raises", slug: slug && "lu-raise", sets: [set({ count: 3, reps: 10, kg: 5 })] },
      { name: "GHD half-moon rotations", slug: slug && "ghd-half-moon-rotation", sets: [set({ count: 3, reps: 8, kg: null })] },
      { name: "Reverse curls", slug: slug && "reverse-curl-db", sets: [set({ count: 3, reps: 12, kg: 10 })] },
    ] }));
    expect(named(null)).toMatchObject({ ok: false, kind: "unmatched" });
    const saved = named("in-library");
    expect(saved).toMatchObject({ ok: true, unmatched: [], incomplete: [], log: { notes: null, exercises: [{ slug: "bar-muscle-up" }, { slug: "lu-raise" }, { slug: "ghd-half-moon-rotation" }, { slug: "reverse-curl-db" }] } });
  });

  it("keeps what is not saved when the notes are too long, and cuts the model's own note first", () => {
    const long = "x".repeat(480);
    const checked = check(draft({ notes: long, exercises: [{ name: "Lu raises", slug: null, sets: [set({ count: 4, reps: 8, kg: 5 })] }, ...draft().exercises] }));
    const notes = checked.ok ? checked.log.notes ?? "" : "";
    expect(notes.length).toBeLessThanOrEqual(500);
    expect(notes.startsWith("Not in the movement library: Lu raises 4 \u00d7 8 \u00b7 5 kg.")).toBe(true);
    expect(notes.endsWith("\u2026")).toBe(true);
    const many = check(draft({ exercises: [...Array.from({ length: 30 }, (_, i) => ({ name: `Unknown movement number ${i}`, slug: null, sets: [set()] })), ...draft().exercises] }));
    const manyNotes = many.ok ? many.log.notes ?? "" : "";
    expect(manyNotes.length).toBeLessThanOrEqual(500);
    expect(manyNotes).toMatch(/^Not in the movement library: Unknown movement number 0 3 \u00d7 5 \u00b7 100 kg, /);
    expect(manyNotes.endsWith(" kg\u2026")).toBe(true);
  });

  it("is cut at 501 characters and not at 500", () => {
    const lead = "Not in the movement library: Lu raises 4 \u00d7 8 \u00b7 5 kg. ";
    const told = (pad: number) => { const checked = check(draft({ notes: "x".repeat(pad), exercises: [{ name: "Lu raises", slug: null, sets: [set({ count: 4, reps: 8, kg: 5 })] }, ...draft().exercises] })); return checked.ok ? checked.log.notes ?? "" : ""; };
    expect(told(500 - lead.length)).toHaveLength(500);
    expect(told(500 - lead.length).endsWith("\u2026")).toBe(false);
    expect(told(501 - lead.length)).toHaveLength(53);
    expect(told(501 - lead.length).endsWith("kg.\u2026")).toBe(true);
    const unbroken = check(draft({ notes: "x".repeat(600) }));
    expect(unbroken.ok && unbroken.log.notes).toHaveLength(500);
  });

  it("says in which line an exercise without sets, a swim without minutes and an exercise the library lacks each go", () => {
    const bare = { name: "face pulls", slug: "face-pull", sets: [set({ reps: null, kg: null })] };
    const gap = { name: "zercher", slug: null, sets: [set({ reps: null, kg: null })] };
    const swim = { name: "swim", slug: null, modality: "swim" as const, minutes: null, km: 1.5 };
    const checked = check(draft({ exercises: [bare, gap, ...draft().exercises], cardio: [swim, { name: "ride", slug: "bike-outdoor-easy", minutes: 20, km: null }] }));
    expect(checked).toMatchObject({ ok: true, unmatched: ["zercher"], incomplete: ["face pulls", "swim 1.5 km"] });
    expect(checked.ok && checked.log.cardio).toEqual([{ slug: "bike-outdoor-easy", modality: "bike", minutes: 20, km: null }]);
    expect(check(draft({ exercises: [bare, gap] }))).toMatchObject({ ok: false, reasons: ["2 entries matched nothing in the catalog"] });
  });

  it("does not change what the workout is: the hash is the same with or without what is not saved, and the same whatever the notes", () => {
    const withGaps = check(draft({ exercises: [...draft().exercises, { name: "Lu raises", slug: null, sets: [set()] }] }));
    const without = check(draft());
    expect(withGaps.ok && without.ok).toBe(true);
    if (withGaps.ok && without.ok) expect(workoutHashOf(withGaps.log)).toBe(workoutHashOf(without.log));
  });

  it("saves a swim as cardio with no movement, with the minutes and the kilometres, and not what the model said of its slug; a swim with no minutes, or one filed as a cardio movement, is not saved", () => {
    const swim = { name: "swim", slug: null, modality: "swim" as const, minutes: 32, km: 1.5 };
    const saved = { slug: null, modality: "swim", minutes: 32, km: 1.5 };
    expect(check(draft({ exercises: [], cardio: [swim] }))).toMatchObject({ ok: true, unmatched: [], log: { cardio: [saved], exercises: [] } });
    expect(check(draft({ exercises: [], cardio: [{ ...swim, slug: "swim-easy" }] }))).toMatchObject({ ok: true, log: { cardio: [saved] } });
    expect(check(draft({ exercises: [], cardio: [{ ...swim, slug: "not-a-movement" }] }))).toMatchObject({ ok: true, log: { cardio: [saved] } });
    expect(check(draft({ exercises: [], cardio: [{ ...swim, km: null }] }))).toMatchObject({ ok: true, log: { cardio: [{ ...saved, km: null }] } });
    expect(check(draft({ exercises: [], cardio: [{ ...swim, minutes: null }] }))).toMatchObject({ ok: false, kind: "unmatched", noMinutes: true });
    expect(check(draft({ exercises: [], cardio: [{ ...swim, slug: "bike-outdoor-easy" }] }))).toMatchObject({ ok: false, kind: "unmatched" });
    expect(check(draft({ exercises: [], cardio: [{ ...swim, slug: "bike-outdoor-easy" }] }))).not.toHaveProperty("noMinutes");
    expect(check(draft({ exercises: [{ name: "zercher squats", slug: null, sets: [set()] }], cardio: [{ ...swim, minutes: null }] }))).not.toHaveProperty("noMinutes");
    expect(check(draft({ exercises: [], cardio: [{ ...swim, minutes: null }, { name: "run", slug: null, modality: null, minutes: 30, km: null }] }))).toMatchObject({ ok: false, kind: "unmatched" });
    expect(check(draft({ exercises: [], cardio: [{ ...swim, minutes: null }, { name: "run", slug: null, modality: null, minutes: 30, km: null }] }))).not.toHaveProperty("noMinutes");
    expect(check(draft({ cardio: [swim] }))).toMatchObject({ ok: true, log: { exercises: [expect.anything()], cardio: [saved] } });
  });

  it("is changed by one input: the same cardio entry is a swim without a movement, and a run with one", () => {
    const entry = { name: "easy", slug: "run-easy-z2", modality: null, minutes: 30, km: 5 };
    const run = check(draft({ exercises: [], cardio: [entry] }));
    expect(run).toMatchObject({ ok: true, log: { cardio: [{ slug: "run-easy-z2", modality: "run" }] } });
    expect(check(draft({ exercises: [], cardio: [{ ...entry, slug: null, modality: "swim" }] }))).toMatchObject({ ok: true, log: { cardio: [{ slug: null, modality: "swim" }] } });
    expect(check(draft({ exercises: [], cardio: [{ ...entry, slug: null }] }))).toMatchObject({ ok: false, kind: "unmatched" });
  });

  it("does not save a cardio movement as sets, in their words, and saves it as cardio when it is there; a strength movement under cardio is not saved either", () => {
    const checked = check(draft({ exercises: [{ name: "easy ride", slug: "bike-outdoor-easy", sets: [set({ count: 1, reps: null, kg: null, metres: 7400 })] }, { name: "row", slug: "row-erg", sets: [set({ count: 1, reps: null, kg: null, metres: 500 })] }, { name: "squats", slug: SQUAT, sets: [set()] }] }));
    expect(checked).toMatchObject({ ok: true, unmatched: ["easy ride 7.4 km", "row 500 m"] });
    expect(checked.ok && checked.log.exercises.map((entry) => entry.slug)).toEqual([SQUAT]);
    expect(check(draft({ exercises: [{ name: "easy ride", slug: "bike-outdoor-easy", sets: [set({ count: 1, reps: null, kg: null, metres: 7400 })] }] }))).toMatchObject({ ok: false, kind: "unmatched" });
    expect(check(draft({ exercises: [], cardio: [{ name: "squats", slug: SQUAT, minutes: 20, km: null }] }))).toMatchObject({ ok: false, kind: "unmatched" });
  });

  it("is nothing to save, and says so, when none of it is in the catalog", () => {
    expect(check(draft({ exercises: [{ name: "zercher squats", slug: null, sets: [set()] }] }))).toMatchObject({ ok: false, kind: "unmatched" });
  });

  it("holds a movement with no reps but a time or a distance to be a set", () => {
    const checked = check(draft({ exercises: [{ name: "plank", slug: "plank", sets: [set({ count: 2, reps: null, kg: null, seconds: 45 })] }, { name: "sled", slug: "sled-push-heavy", sets: [set({ count: 1, reps: null, metres: 20 })] }] }));
    expect(checked).toMatchObject({ ok: true, unmatched: [] });
  });
});

describe("a load the record does not back (DC-K4: a warning, never a block)", () => {
  const warnings = (kg: number, record: LastDoneMap = RECORD, slug = SQUAT) => {
    const checked = check(draft({ exercises: [{ name: "squats", slug, sets: [set({ kg })] }] }), record);
    return checked.ok ? checked.warnings : null;
  };

  it("warns of a load more than double the heaviest set logged, with both figures, and not at double or below it: a step up on a light lift is not a slip", () => {
    const [warning, ...more] = warnings(201)!;
    expect(more).toEqual([]);
    expect(warning).toContain("201 kg");
    expect(warning).toContain("100 kg");
    expect(warning).not.toContain("no source");
    expect(warnings(200)).toEqual([]);
    expect(warnings(111)).toEqual([]);
    expect(warnings(100)).toEqual([]);
    // A hammer curl of 17.5 kg against a heaviest set of 15 is a step up, and 35.5 is not one.
    const curl: LastDoneMap = { [SQUAT]: { ...RECORD[SQUAT]!, heaviestKg: 15 } };
    expect(warnings(17.5, curl)).toEqual([]);
    expect(warnings(30, curl)).toEqual([]);
    expect(warnings(30.5, curl)).toHaveLength(1);
  });

  it("warns of a load that is a slip of the keys, in a record of 100 kg, and still shows it for them to save or leave", () => {
    const checked = check(draft({ exercises: [{ name: "squats", slug: SQUAT, sets: [set({ kg: 1000 })] }] }));
    expect(checked).toMatchObject({ ok: true, warnings: [expect.stringContaining("1000 kg")] });
    expect(checked.ok && checked.log.exercises[0]!.sets[0]!.kg).toBe(1000);
  });

  it("says nothing of a load on a movement with nothing logged in the window: the load is their own word and there is nothing to set it against", () => {
    expect(warnings(100, {})).toEqual([]);
    expect(warnings(1000, {})).toEqual([]);
  });

  it("says nothing of sets with no load, and takes the heaviest of a movement once", () => {
    expect(warnings(null as unknown as number, {})).toEqual([]);
    const checked = check(draft({ exercises: [{ name: "squats", slug: SQUAT, sets: [set({ kg: 220, count: 2 }), set({ kg: 230, count: 1 })] }] }));
    expect(checked).toMatchObject({ ok: true, warnings: [expect.stringContaining("230 kg")] });
    expect(checked.ok && checked.warnings).toHaveLength(1);
  });

  it("is changed by one input: the same workout with the load changed from 100 to 1000 is warned of", () => {
    expect(warnings(100)).toEqual([]);
    expect(warnings(1000)).toHaveLength(1);
  });

  it("reads the record from the export the athlete's own sets make", () => {
    const raw = {
      exported_at: `${TODAY}T10:00:00Z`, profile: { timezone: "UTC" },
      sessions: [{ id: "s1", performed_at: "2026-11-18T10:00:00Z", completed_at: "2026-11-18T11:00:00Z", deleted_at: null }],
      set_logs: [{ session_id: "s1", movement: { slug: SQUAT }, weight_kg: 100, reps: 5, set_kind: "main", skipped: false }],
    };
    expect(logWarnings([{ slug: SQUAT, sets: [{ reps: 5, kg: 1000, seconds: null, metres: null, rpe: null }] }], lastDoneFromExport(raw, TODAY), () => "Squat")).toHaveLength(1);
  });
});

describe("a workout that is kept and read back", () => {
  const log: WorkoutLog = { date: TODAY, time: null, title: "Lower body", exercises: [{ slug: SQUAT, sets: [{ reps: 5, kg: 100, seconds: null, metres: null, rpe: 8 }] }], cardio: [{ slug: "run-easy-z2", modality: "run", minutes: 30, km: null }], notes: null };

  it("is read back as it was kept, and is left out when it is damaged", () => {
    expect(readStoredLog(JSON.parse(JSON.stringify(log)))).toEqual(log);
    const swum = { ...log, exercises: [], cardio: [{ slug: null, modality: "swim" as const, minutes: 32, km: 1.5 }] };
    expect(readStoredLog(JSON.parse(JSON.stringify(swum)))).toEqual(swum);
    for (const damaged of [null, "x", { ...log, date: "never" }, { ...log, title: "" }, { ...log, exercises: "x" }, { ...log, exercises: [{ slug: "Bad Slug", sets: [] }] }, { ...log, exercises: [{ slug: SQUAT, sets: [{ reps: "5" }] }] }, { ...log, cardio: [{ slug: null, modality: "run", minutes: 3 }] }, { ...log, cardio: [{ slug: "run-easy-z2", modality: "marathon", minutes: 3 }] }, { ...log, time: "7pm" }]) {
      expect(readStoredLog(damaged), JSON.stringify(damaged)).toBeNull();
    }
  });

  it("is the same workout whatever it is called, and another when a figure, the day or the time they gave changes", () => {
    expect(workoutHashOf({ ...log, title: "Legs", notes: "x" })).toBe(workoutHashOf(log));
    expect(workoutHashOf({ ...log, time: "18:00" })).not.toBe(workoutHashOf(log));
    expect(workoutHashOf({ ...log, time: "18:00" })).not.toBe(workoutHashOf({ ...log, time: "09:00" }));
    expect(workoutHashOf({ ...log, time: "18:00", title: "Legs" })).toBe(workoutHashOf({ ...log, time: "18:00" }));
    expect(workoutHashOf({ ...log, date: "2026-11-23" })).not.toBe(workoutHashOf(log));
    expect(workoutHashOf({ ...log, cardio: [{ ...log.cardio[0]!, minutes: 31 }] })).not.toBe(workoutHashOf(log));
    expect(workoutHashOf({ ...log, cardio: [{ ...log.cardio[0]!, km: 5 }] })).not.toBe(workoutHashOf(log));
    expect(workoutHashOf({ ...log, cardio: [{ ...log.cardio[0]!, slug: "bike-outdoor-easy", modality: "bike" }] })).not.toBe(workoutHashOf(log));
    expect(workoutHashOf({ ...log, cardio: [{ ...log.cardio[0]!, slug: "run-easy-z2-flat" }] })).not.toBe(workoutHashOf(log));
    const swim = { slug: null, modality: "swim" as const, minutes: 32, km: 1.5 };
    expect(workoutHashOf({ ...log, cardio: [swim] })).not.toBe(workoutHashOf({ ...log, cardio: [{ ...swim, modality: "run" }] }));
    expect(workoutHashOf({ ...log, cardio: [swim] })).not.toBe(workoutHashOf({ ...log, cardio: [{ ...swim, km: 1.6 }] }));
    expect(workoutHashOf({ ...log, exercises: [{ slug: SQUAT, sets: [{ ...log.exercises[0]!.sets[0]!, reps: 6 }] }] })).not.toBe(workoutHashOf(log));
  });

  it("is held to the bounds and the catalog again when it is saved, and not to the window it was told in", () => {
    expect(logProblems(log, catalog)).toEqual([]);
    expect(logProblems(log, catalog, TODAY)).toEqual([]);
    expect(logProblems({ ...log, date: "2026-10-01" }, catalog)).toEqual([]);
    expect(logProblems({ ...log, exercises: [{ slug: "gone", sets: log.exercises[0]!.sets }] }, catalog)).toEqual(["exercises[0] is not in the catalog"]);
    expect(logProblems({ ...log, exercises: [{ slug: SQUAT, sets: [{ reps: null, kg: 100, seconds: null, metres: null, rpe: null }] }] }, catalog)).toEqual(["exercises[0].sets[0] holds no reps, time or distance"]);
    expect(logProblems({ ...log, exercises: [{ slug: SQUAT, sets: [{ reps: 5, kg: 5000, seconds: null, metres: null, rpe: null }] }] }, catalog)).toEqual(["exercises[0].sets[0] is out of bounds"]);
    expect(logProblems({ ...log, cardio: [{ slug: SQUAT, modality: "run", minutes: 30, km: null }] }, catalog)).toEqual(["cardio[0] is not a swim or one of the app's cardio movements"]);
    expect(logProblems({ ...log, exercises: [], cardio: [] }, catalog)).toEqual(["no exercise or cardio entry"]);
    expect(logProblems({ ...log, exercises: [{ slug: "bike-outdoor-easy", sets: log.exercises[0]!.sets }] }, catalog)).toEqual(["exercises[0] is a cardio movement"]);
    expect(logProblems({ ...log, exercises: [{ slug: SQUAT, sets: [] }] }, catalog)).toEqual(["exercises[0] has 0 sets"]);
    const notCardio = ["cardio[0] is not a swim or one of the app's cardio movements"];
    expect(logProblems({ ...log, cardio: [{ slug: "bike-outdoor-easy", modality: "run", minutes: 30, km: null }] }, catalog)).toEqual(notCardio);
    expect(logProblems({ ...log, cardio: [{ slug: null, modality: "run", minutes: 30, km: null }] }, catalog)).toEqual(notCardio);
    expect(logProblems({ ...log, cardio: [{ slug: "bike-outdoor-easy", modality: "swim", minutes: 30, km: null }] }, catalog)).toEqual(notCardio);
    expect(logProblems({ ...log, cardio: [{ slug: null, modality: "swim", minutes: 30, km: 1.5 }] }, catalog)).toEqual([]);
    expect(logProblems({ ...log, time: "25:00" }, catalog)).toEqual(["the time is not a clock time"]);
  });

  it("is held to the window it was told in when the day is given, and to the size a log can be kept at", () => {
    expect(logProblems({ ...log, date: "2026-10-01" }, catalog, TODAY)).toEqual(["the day is outside the window"]);
    expect(logProblems({ ...log, date: "2026-11-10" }, catalog, TODAY)).toEqual([]);
    const sets = Array.from({ length: 30 }, () => ({ reps: 5, kg: 100, seconds: null, metres: null, rpe: 8.5 }));
    expect(logProblems({ ...log, exercises: Array.from({ length: 40 }, () => ({ slug: SQUAT, sets })) }, catalog)).toEqual(["the log is too large"]);
  });

  it("is changed by one input: the same workout with the exercise taken out of the catalog is not one that can be saved", () => {
    expect(logProblems(log, catalog)).toEqual([]);
    expect(logProblems(log, catalog.filter((entry) => entry.slug !== SQUAT))).toEqual(["exercises[0] is not in the catalog"]);
    const checked = check(draft(), RECORD, catalog.filter((entry) => entry.slug !== SQUAT));
    expect(checked).toMatchObject({ ok: false, kind: "unmatched" });
    expect(check(draft({ exercises: [...draft().exercises, { name: "plank", slug: "plank", sets: [set({ reps: null, kg: null, seconds: 30 })] }] }), RECORD, catalog.filter((entry) => entry.slug !== SQUAT))).toMatchObject({ ok: true, unmatched: ["squats 3 \u00d7 5 \u00b7 100 kg"] });
  });
});

describe("what the reader is given", () => {
  it("is their words, today and the slugs of what they logged lately, latest first, and no load or count; and it says never to invent a number", () => {
    const brief = workoutLogBrief("squats 3x5", TODAY, { a: { on: "2026-10-01", sets: 3, reps: 5, topKg: 80, heaviestKg: 80 }, b: { on: "2026-11-20", sets: 3, reps: 5, topKg: 100, heaviestKg: 100 }, c: { on: "2026-11-20", sets: 3, reps: 5, topKg: 50, heaviestKg: 50 } });
    expect(brief).toEqual({ kind: "workout-log", training: { said: "squats 3x5", today: TODAY, recent: ["b", "c", "a"] } });
    expect(JSON.stringify(brief)).not.toMatch(/topKg|heaviestKg|"80"|100/);
    expect(WORKOUT_LOG_SYSTEM).toMatch(/Never invent a number they did not give/);
    // A swim is written as cardio with no slug, and its metres are written as kilometres: 1500 m is 1.5.
    expect(WORKOUT_LOG_SYSTEM).toContain('modality "swim" and slug null');
    expect(WORKOUT_LOG_SYSTEM).toContain("never a catalog movement");
    expect(WORKOUT_LOG_SYSTEM).toContain("(1500 m is 1.5)");
    expect(WORKOUT_LOG_SYSTEM).not.toMatch(/sleep|HRV|heart rate|stress/i);
  });

  it("is the same brief byte for byte without earlier words, and holds them, dated and with the coach's questions, when there are some", () => {
    const plain = JSON.stringify({ kind: "workout-log", training: { said: "squats 3x5", today: TODAY, recent: [] } });
    expect(JSON.stringify(workoutLogBrief("squats 3x5", TODAY, {}))).toBe(plain);
    expect(JSON.stringify(workoutLogBrief("squats 3x5", TODAY, {}, []))).toBe(plain);
    const brief = workoutLogBrief("100, 80", TODAY, {}, [{ on: "2026-11-23", said: "squat, bench", asked: [] }, { on: "2026-11-24", said: "squat, bench again", asked: ["What weights?"] }]);
    expect(brief.training).toMatchObject({ said: "100, 80", earlier: [{ on: "2026-11-23", said: "squat, bench" }, { on: "2026-11-24", said: "squat, bench again", coachAsked: ["What weights?"] }] });
    expect((brief.training as { earlier: object[] }).earlier[0]).not.toHaveProperty("coachAsked");
  });
});

describe("workouts told in one message that were done apart", () => {
  const swim = { name: "swim", slug: null, modality: "swim", minutes: 42, km: 1.2 };
  const run = { name: "run", slug: "run-easy-z2", modality: null, minutes: 63, km: 9.37 };
  const first = { date: TODAY, title: "Swim", exercises: [], cardio: [swim] };
  const second = { date: TODAY, time: "17:00", title: "Run", exercises: [], cardio: [run], notes: "Easy." };

  it("is read as the first workout and those after it, in the order they were done, and only the first when there are none", () => {
    expect(parseWorkoutLog(reply({ ...first, also: [second] }))).toEqual({
      draft: { date: TODAY, time: null, title: "Swim", notes: null, exercises: [], cardio: [swim] }, ask: [],
      also: [{ date: TODAY, time: "17:00", title: "Run", notes: "Easy.", exercises: [], cardio: [{ ...run, modality: null }] }],
    });
    for (const none of [undefined, null, []]) expect(parseWorkoutLog(reply({ ...first, also: none })), JSON.stringify(none)).not.toHaveProperty("also");
    expect(parseWorkoutLog(reply({ ...first, also: [second], ask: ["One session or two?"] }))).toMatchObject({ ask: ["One session or two?"], also: [{ title: "Run" }] });
  });

  it("reports a fault in a workout after the first with where it is, and a list that is too long or not one, and repairs nothing", () => {
    expect(parseWorkoutLog(reply({ ...first, also: [{ ...second, time: "5pm", cardio: "run" }] }))).toEqual({ errors: ["also[0].time is not HH:MM or null", "also[0].cardio is not a list"] });
    expect(parseWorkoutLog(reply({ ...first, also: [{ ...second, date: 20261205 }] }))).toEqual({ errors: ["also[0].date is not text"] });
    expect(parseWorkoutLog(reply({ ...first, also: [second, "run"] }))).toEqual({ errors: ["also[1] is not an object"] });
    expect(parseWorkoutLog(reply({ ...first, also: [{ ...second, cardio: [{ ...run, minutes: "63" }] }] }))).toEqual({ errors: ["also[0].cardio[0].minutes is not a number or null"] });
    expect(parseWorkoutLog(reply({ ...first, also: second }))).toEqual({ errors: ["also is not a list of at most 3 workouts"] });
    expect(parseWorkoutLog(reply({ ...first, also: [second, second, second, second] }))).toEqual({ errors: ["also is not a list of at most 3 workouts"] });
    expect(parseWorkoutLog(reply({ ...first, also: [second, second, second] }))).toMatchObject({ also: [{}, {}, {}] });
  });

  it("tells the reader that a swim and a run are two sessions unless they said they did them as one, to ask when it is not clear, and to write every workout the same way", () => {
    expect(WORKOUT_LOG_SYSTEM).toContain('"also":[workout]');
    expect(WORKOUT_LOG_SYSTEM).toMatch(/A swim and a run, or any two kinds of cardio, are two sessions, and are not put in one workout because they were told in one message/);
    expect(WORKOUT_LOG_SYSTEM).toMatch(/one workout only when they said they did them together as one session/);
    expect(WORKOUT_LOG_SYSTEM).toMatch(/When they were told one after another \("then", "after", "followed by"\) and nothing says whether they were one session or two, ask one question that names them/);
    expect(WORKOUT_LOG_SYSTEM).toMatch(/Every workout, those in "also" as much as the first, is written down this way/);
    expect(WORKOUT_LOG_SYSTEM).not.toMatch(/sleep|HRV|heart rate|stress/i);
  });
});

describe("what the reader asks the athlete", () => {
  const swim = { name: "swim", slug: null, modality: "swim", minutes: 32, km: 1.5 };
  const asked = (ask: unknown) => parseWorkoutLog(reply({ date: TODAY, title: "Swim", exercises: [], cardio: [swim], ask }));

  it("is a list of at most three short questions, trimmed, and none when the reply holds no list or an empty one", () => {
    expect(asked(["  What weights?  ", "How long?"])).toMatchObject({ ask: ["What weights?", "How long?"] });
    for (const none of [undefined, null, []]) expect(asked(none), JSON.stringify(none)).toMatchObject({ ask: [] });
    expect(asked(["a", "b", "c"])).toMatchObject({ ask: ["a", "b", "c"] });
    expect(asked(["x".repeat(160)])).toMatchObject({ ask: ["x".repeat(160)] });
  });

  it.each([
    ["more than three questions", ["a", "b", "c", "d"]], ["a question that is too long", ["x".repeat(161)]], ["a question that is empty", ["a", "  "]],
    ["a question that is not text", ["a", 5]], ["a list that is not one", "What weights?"], ["an object", { question: "What weights?" }],
  ])("is not read with %s, and nothing is repaired", (_what, ask) => {
    expect(asked(ask)).toEqual({ errors: [expect.stringMatching(/^ask is not a list of at most 3 questions of 1 to 160 characters/)] });
  });

  it("tells the reader to ask what a log of this workout lacks, once, and never to fill in a number", () => {
    expect(WORKOUT_LOG_SYSTEM).toContain('"ask":[string]');
    expect(WORKOUT_LOG_SYSTEM).toMatch(/Ask at most once about a workout: when brief\.training\.earlier shows the coach already asked/);
    expect(WORKOUT_LOG_SYSTEM).toMatch(/Never fill in a number they did not give/);
  });
});

describe("a workout of exercises with no sets, reps, time or distance", () => {
  const bare = (slug: string | null, name = "squats") => ({ name, slug, sets: [set({ reps: null, kg: null })] });

  it("is said to lack the reps when that is all that keeps every exercise from being saved, and not otherwise", () => {
    expect(check(draft({ exercises: [bare(SQUAT), bare("bench-press-flat", "bench")] }))).toMatchObject({ ok: false, kind: "unmatched", noReps: true });
    expect(check(draft({ exercises: [bare(SQUAT), bare(null, "zercher")] }))).not.toHaveProperty("noReps");
    expect(check(draft({ exercises: [bare(SQUAT)], cardio: [{ name: "run", slug: null, modality: null, minutes: null, km: null }] }))).not.toHaveProperty("noReps");
  });

  it("is saved for the exercises that have reps, and the others are said to have none", () => {
    expect(check(draft({ exercises: [bare(SQUAT), { name: "bench", slug: "bench-press-flat", sets: [set()] }] }))).toMatchObject({ ok: true, unmatched: [], incomplete: ["squats"], log: { exercises: [{ slug: "bench-press-flat" }] } });
  });
});
