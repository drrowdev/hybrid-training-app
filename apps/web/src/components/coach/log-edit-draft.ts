import { MAX_SETS_PER_EXERCISE } from "@/lib/coach/log-bounds";
import type { WorkoutEdit } from "@/lib/coach/workout-edit";
import type { EditableLog } from "./coach-view";

/**
 * What the athlete has typed on an open workout card, as the fields hold it: text, so that a figure can be half typed. A field the stored set does not have (no reps on a timed set) is null and is not shown. An exercise or a cardio entry
 * taken out stays in its place with `removed`, because the edit is sent against the stored workout by position.
 */
export type DraftSet = { reps: string | null; kg: string; seconds: string | null; metres: string | null; rpe: number | null };
export type EditDraft = {
  date: string;
  exercises: { name: string; removed: boolean; sets: DraftSet[] }[];
  cardio: { name: string; removed: boolean; minutes: string; km: string }[];
};
export type SetField = "reps" | "kg" | "seconds" | "metres";

const text = (value: number | null): string => (value === null ? "" : String(value));
const shown = (value: number | null): string | null => (value === null ? null : String(value));

export function draftOf(edit: EditableLog): EditDraft {
  return {
    date: edit.date,
    exercises: edit.exercises.map((exercise) => ({ name: exercise.name, removed: false, sets: exercise.sets.map((set): DraftSet => ({ reps: shown(set.reps), kg: text(set.kg), seconds: shown(set.seconds), metres: shown(set.metres), rpe: set.rpe })) })),
    cardio: edit.cardio.map((entry) => ({ name: entry.name, removed: false, minutes: String(entry.minutes), km: text(entry.km) })),
  };
}

const replaceAt = <T>(list: readonly T[], index: number, change: (item: T) => T): T[] => list.map((item, i) => (i === index ? change(item) : item));

export const withDate = (draft: EditDraft, date: string): EditDraft => ({ ...draft, date });

export function withSetField(draft: EditDraft, exercise: number, set: number, field: SetField, value: string): EditDraft {
  return { ...draft, exercises: replaceAt(draft.exercises, exercise, (entry) => ({ ...entry, sets: replaceAt(entry.sets, set, (one) => (one[field] === null ? one : { ...one, [field]: value })) })) };
}

/** What a set can be added to: an exercise keeps at most as many sets as a workout holds. */
export const canAddSet = (draft: EditDraft, exercise: number): boolean => (draft.exercises[exercise]?.sets.length ?? MAX_SETS_PER_EXERCISE) < MAX_SETS_PER_EXERCISE;
/** The last set of an exercise cannot be taken out; the exercise is. */
export const canRemoveSet = (draft: EditDraft, exercise: number): boolean => (draft.exercises[exercise]?.sets.length ?? 0) > 1;

/** A set like the last one, to change. */
export function withSetAdded(draft: EditDraft, exercise: number): EditDraft {
  if (!canAddSet(draft, exercise)) return draft;
  return { ...draft, exercises: replaceAt(draft.exercises, exercise, (entry) => ({ ...entry, sets: [...entry.sets, { ...entry.sets[entry.sets.length - 1]! }] })) };
}

export function withSetRemoved(draft: EditDraft, exercise: number, set: number): EditDraft {
  if (!canRemoveSet(draft, exercise)) return draft;
  return { ...draft, exercises: replaceAt(draft.exercises, exercise, (entry) => ({ ...entry, sets: entry.sets.filter((_, i) => i !== set) })) };
}

export const withExerciseRemoved = (draft: EditDraft, exercise: number): EditDraft => ({ ...draft, exercises: replaceAt(draft.exercises, exercise, (entry) => ({ ...entry, removed: true })) });
export const withCardioRemoved = (draft: EditDraft, entry: number): EditDraft => ({ ...draft, cardio: replaceAt(draft.cardio, entry, (one) => ({ ...one, removed: true })) });
export const withCardioField = (draft: EditDraft, entry: number, field: "minutes" | "km", value: string): EditDraft => ({ ...draft, cardio: replaceAt(draft.cardio, entry, (one) => ({ ...one, [field]: value })) });

/** How many exercises and cardio entries are left: a workout with none is not one to save. */
export const entriesLeft = (draft: EditDraft): number => draft.exercises.filter((entry) => !entry.removed).length + draft.cardio.filter((entry) => !entry.removed).length;

const parsed = (value: string): number | null => (value.trim() === "" || !Number.isFinite(Number(value)) ? null : Number(value));

/**
 * The edit to send: every figure as a number, a load or a distance left empty as none, and what was taken out as null. Null when a figure that is needed is empty or not a number, or when nothing is left; the fields hold the bounds,
 * and the server holds them again.
 */
export function editOf(draft: EditDraft): WorkoutEdit | null {
  if (entriesLeft(draft) === 0 || draft.date === "") return null;
  const exercises: WorkoutEdit["exercises"] = [];
  for (const exercise of draft.exercises) {
    if (exercise.removed) { exercises.push(null); continue; }
    const sets: NonNullable<WorkoutEdit["exercises"][number]> = [];
    for (const set of exercise.sets) {
      const [reps, seconds, metres] = [set.reps, set.seconds, set.metres].map((value) => (value === null ? null : parsed(value)));
      if ((set.reps !== null && reps === null) || (set.seconds !== null && seconds === null) || (set.metres !== null && metres === null)) return null;
      const kg = set.kg.trim() === "" ? null : parsed(set.kg);
      if (set.kg.trim() !== "" && kg === null) return null;
      sets.push({ reps, kg, seconds, metres, rpe: set.rpe });
    }
    exercises.push(sets);
  }
  const cardio: WorkoutEdit["cardio"] = [];
  for (const entry of draft.cardio) {
    if (entry.removed) { cardio.push(null); continue; }
    const minutes = parsed(entry.minutes);
    const km = entry.km.trim() === "" ? null : parsed(entry.km);
    if (minutes === null || (entry.km.trim() !== "" && km === null)) return null;
    cardio.push({ minutes, km });
  }
  return { date: draft.date, exercises, cardio };
}
