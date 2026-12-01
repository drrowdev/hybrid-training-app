import { describe, expect, it } from "vitest";
import type { EditableLog } from "./coach-view";
import {
  canAddSet, canRemoveSet, draftOf, editOf, entriesLeft, withCardioField, withCardioRemoved, withDate, withExerciseRemoved, withSetAdded, withSetField, withSetRemoved,
} from "./log-edit-draft";

const editable = (): EditableLog => ({
  date: "2026-11-30", earliest: "2026-11-16", latest: "2026-11-30",
  exercises: [
    { name: "Bar Muscle-Up", sets: [0, 1, 2, 3, 4].map(() => ({ reps: 3, kg: null, seconds: null, metres: null, rpe: null })) },
    { name: "Plank", sets: [{ reps: null, kg: null, seconds: 45, metres: null, rpe: 8 }] },
    { name: "Farmer carry", sets: [{ reps: null, kg: 24, seconds: null, metres: 20, rpe: null }] },
  ],
  cardio: [{ name: "Swim", minutes: 32, km: 1.5 }, { name: "Run easy z2", minutes: 30, km: null }],
});

describe("the fields of an open workout card", () => {
  it("start as the stored figures as text, with a field only for what the stored set has, and an empty load as empty", () => {
    const draft = draftOf(editable());
    expect(draft.date).toBe("2026-11-30");
    expect(draft.exercises[0]!.sets[0]).toEqual({ reps: "3", kg: "", seconds: null, metres: null, rpe: null });
    expect(draft.exercises[1]!.sets[0]).toEqual({ reps: null, kg: "", seconds: "45", metres: null, rpe: 8 });
    expect(draft.exercises[2]!.sets[0]).toEqual({ reps: null, kg: "24", seconds: null, metres: "20", rpe: null });
    expect(draft.cardio).toEqual([{ name: "Swim", removed: false, minutes: "32", km: "1.5" }, { name: "Run easy z2", removed: false, minutes: "30", km: "" }]);
  });

  it("is sent as the stored workout when nothing was changed, so that the server finds nothing changed", () => {
    expect(editOf(draftOf(editable()))).toEqual({
      date: "2026-11-30",
      exercises: [
        [0, 1, 2, 3, 4].map(() => ({ reps: 3, kg: null, seconds: null, metres: null, rpe: null })),
        [{ reps: null, kg: null, seconds: 45, metres: null, rpe: 8 }],
        [{ reps: null, kg: 24, seconds: null, metres: 20, rpe: null }],
      ],
      cardio: [{ minutes: 32, km: 1.5 }, { minutes: 30, km: null }],
    });
  });

  it("changes one field of one set and nothing else, and does not make a field a set does not have", () => {
    const draft = withSetField(draftOf(editable()), 0, 2, "reps", "8");
    expect(draft.exercises[0]!.sets.map((set) => set.reps)).toEqual(["3", "3", "8", "3", "3"]);
    expect(withSetField(draft, 0, 2, "kg", "10").exercises[0]!.sets.map((set) => set.kg)).toEqual(["", "", "10", "", ""]);
    const timed = withSetField(draftOf(editable()), 1, 0, "reps", "9");
    expect(timed.exercises[1]!.sets[0]).toEqual({ reps: null, kg: "", seconds: "45", metres: null, rpe: 8 });
    expect(withSetField(draftOf(editable()), 1, 0, "seconds", "60").exercises[1]!.sets[0]!.seconds).toBe("60");
    expect(withSetField(draftOf(editable()), 2, 0, "metres", "30").exercises[2]!.sets[0]!.metres).toBe("30");
    expect(withDate(draftOf(editable()), "2026-11-28").date).toBe("2026-11-28");
  });

  it("adds a set like the last one and takes a set out, but never the last set of an exercise or more than a workout holds", () => {
    const draft = withSetField(draftOf(editable()), 0, 4, "kg", "5");
    const added = withSetAdded(draft, 0);
    expect(added.exercises[0]!.sets).toHaveLength(6);
    expect(added.exercises[0]!.sets[5]).toEqual(added.exercises[0]!.sets[4]);
    expect(added.exercises[0]!.sets[5]!.kg).toBe("5");
    expect(withSetField(added, 0, 5, "kg", "7").exercises[0]!.sets[4]!.kg).toBe("5");
    expect(withSetRemoved(added, 0, 1).exercises[0]!.sets).toHaveLength(5);
    expect(withSetRemoved(draft, 0, 0).exercises[0]!.sets.map((set) => set.kg)).toEqual(["", "", "", "5"]);
    expect(canRemoveSet(draft, 1)).toBe(false);
    expect(withSetRemoved(draft, 1, 0)).toBe(draft);
    expect(canRemoveSet(draft, 0)).toBe(true);
    let full = draft;
    for (let i = 0; i < 25; i++) full = withSetAdded(full, 0);
    expect(full.exercises[0]!.sets).toHaveLength(30);
    expect(canAddSet(full, 0)).toBe(false);
    expect(withSetAdded(full, 0)).toBe(full);
    expect(canAddSet(draft, 0)).toBe(true);
  });

  it("takes an exercise or a cardio entry out in its place, so that the edit is still by position", () => {
    const draft = withCardioRemoved(withExerciseRemoved(draftOf(editable()), 1), 0);
    expect(entriesLeft(draft)).toBe(3);
    expect(editOf(draft)).toMatchObject({ exercises: [expect.any(Array), null, expect.any(Array)], cardio: [null, { minutes: 30, km: null }] });
    expect(entriesLeft(draftOf(editable()))).toBe(5);
  });

  it("is no edit when nothing is left to save, and when a figure that is needed is empty or not a number", () => {
    let none = draftOf(editable());
    for (const i of [0, 1, 2]) none = withExerciseRemoved(none, i);
    for (const i of [0, 1]) none = withCardioRemoved(none, i);
    expect(entriesLeft(none)).toBe(0);
    expect(editOf(none)).toBeNull();
    expect(editOf(withSetField(draftOf(editable()), 0, 0, "reps", ""))).toBeNull();
    expect(editOf(withSetField(draftOf(editable()), 0, 0, "reps", "x"))).toBeNull();
    expect(editOf(withSetField(draftOf(editable()), 1, 0, "seconds", ""))).toBeNull();
    expect(editOf(withSetField(draftOf(editable()), 2, 0, "metres", " "))).toBeNull();
    expect(editOf(withSetField(draftOf(editable()), 0, 0, "kg", "heavy"))).toBeNull();
    expect(editOf(withCardioField(draftOf(editable()), 0, "minutes", ""))).toBeNull();
    expect(editOf(withCardioField(draftOf(editable()), 0, "km", "far"))).toBeNull();
    expect(editOf(withDate(draftOf(editable()), ""))).toBeNull();
  });

  it("reads a load or a distance that is left empty as none, and a typed one as a number", () => {
    const draft = withCardioField(withSetField(withSetField(draftOf(editable()), 0, 0, "kg", "12.5"), 2, 0, "kg", ""), 0, "km", "");
    const edit = editOf(draft)!;
    expect(edit.exercises[0]![0]).toMatchObject({ reps: 3, kg: 12.5 });
    expect(edit.exercises[2]![0]).toMatchObject({ kg: null, metres: 20 });
    expect(edit.cardio[0]).toEqual({ minutes: 32, km: null });
    expect(editOf(withCardioField(draftOf(editable()), 1, "km", "5.5"))!.cardio[1]).toEqual({ minutes: 30, km: 5.5 });
  });

  it("does not change the draft it was given", () => {
    const draft = draftOf(editable());
    const before = JSON.stringify(draft);
    withSetField(draft, 0, 0, "reps", "9");
    withSetAdded(draft, 0);
    withSetRemoved(draft, 0, 0);
    withExerciseRemoved(draft, 0);
    withCardioRemoved(draft, 0);
    withCardioField(draft, 0, "minutes", "1");
    withDate(draft, "2026-11-20");
    expect(JSON.stringify(draft)).toBe(before);
  });
});
