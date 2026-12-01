import { MAX_CARDIO, MAX_EXERCISES, MAX_SETS_PER_EXERCISE } from "./log-bounds";
import type { CatalogMovement } from "./session-parts";
import { logProblems, type LoggedCardio, type LoggedExercise, type LoggedSet, type WorkoutLog } from "./workout-log";

/**
 * What the athlete changes on a workout card before saving it: the day, the figures of each set, a set added or taken out, an exercise or a cardio entry taken out. It is sent against the stored log by position, so
 * what an exercise is, and what the coach's reading noted of the workout, cannot be changed from here: a movement is the one the card shows or none.
 */
export type EditedSet = { reps: number | null; kg: number | null; seconds: number | null; metres: number | null; rpe: number | null };
export type EditedCardio = { minutes: number; km: number | null };
/** One entry for each exercise and each cardio entry of the stored log, in its order; null is one taken out. */
export type WorkoutEdit = { date: string; exercises: (EditedSet[] | null)[]; cardio: (EditedCardio | null)[] };

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
/** A figure that may be left out: null, or a number (whole, when it counts something). */
const figure = (value: unknown, whole: boolean): number | null | undefined => (value === null ? null : finite(value) && (!whole || Number.isInteger(value)) ? value : undefined);

function readSet(value: unknown): EditedSet | null {
  if (!isObject(value)) return null;
  const [reps, kg, seconds, metres, rpe] = [figure(value["reps"], true), figure(value["kg"], false), figure(value["seconds"], true), figure(value["metres"], true), figure(value["rpe"], false)];
  return [reps, kg, seconds, metres, rpe].includes(undefined) ? null : { reps: reps as number | null, kg: kg as number | null, seconds: seconds as number | null, metres: metres as number | null, rpe: rpe as number | null };
}

/** The edit as it was sent, or null when it is not of the shape: structure and whole numbers only, the bounds are held when it is applied. */
export function parseWorkoutEdit(value: unknown): WorkoutEdit | null {
  if (!isObject(value) || typeof value["date"] !== "string" || !Array.isArray(value["exercises"]) || !Array.isArray(value["cardio"])) return null;
  if (value["exercises"].length > MAX_EXERCISES || value["cardio"].length > MAX_CARDIO) return null;
  const exercises: (EditedSet[] | null)[] = [];
  for (const entry of value["exercises"]) {
    if (entry === null) { exercises.push(null); continue; }
    if (!Array.isArray(entry) || entry.length < 1 || entry.length > MAX_SETS_PER_EXERCISE) return null;
    const sets = entry.map(readSet);
    if (sets.some((set) => set === null)) return null;
    exercises.push(sets as EditedSet[]);
  }
  const cardio: (EditedCardio | null)[] = [];
  for (const entry of value["cardio"]) {
    if (entry === null) { cardio.push(null); continue; }
    const km = isObject(entry) ? figure(entry["km"], false) : undefined;
    if (!isObject(entry) || !finite(entry["minutes"]) || km === undefined) return null;
    cardio.push({ minutes: entry["minutes"], km });
  }
  return { date: value["date"], exercises, cardio };
}

export type EditedLog = { ok: true; log: WorkoutLog } | { ok: false; reason: "mismatch" | "problems"; problems: string[] };

/**
 * The stored workout with the athlete's changes made, held to what a workout can be again: the same bounds, catalog and window as a workout is read under, the day included. The notes the coach's reading left are kept as they were.
 * An edit that is for another workout (more or fewer entries than it has) is not applied. Pure.
 */
export function editedLog(log: WorkoutLog, edit: WorkoutEdit, catalog: readonly CatalogMovement[], today: string): EditedLog {
  if (edit.exercises.length !== log.exercises.length || edit.cardio.length !== log.cardio.length) return { ok: false, reason: "mismatch", problems: [] };
  const exercises = log.exercises.flatMap((exercise, i): LoggedExercise[] => {
    const sets = edit.exercises[i];
    return sets ? [{ slug: exercise.slug, sets: sets.map((set): LoggedSet => ({ reps: set.reps, kg: set.kg, seconds: set.seconds, metres: set.metres, rpe: set.rpe })) }] : [];
  });
  const cardio = log.cardio.flatMap((entry, i): LoggedCardio[] => {
    const kept = edit.cardio[i];
    return kept ? [{ slug: entry.slug, modality: entry.modality, minutes: kept.minutes, km: kept.km }] : [];
  });
  const made: WorkoutLog = { ...log, date: edit.date, exercises, cardio };
  const problems = logProblems(made, catalog, today);
  return problems.length > 0 ? { ok: false, reason: "problems", problems } : { ok: true, log: made };
}
