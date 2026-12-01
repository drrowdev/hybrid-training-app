import { createHash } from "node:crypto";
import type { WorkoutLog } from "./workout-log";

/** What a workout is, apart from what it is called and when it was told: the same workout told twice has the same hash. The time of day is part of it when the athlete gave one, so that the same session at two times of one day is two workouts. Kept apart from `workout-log.ts`, which the page's own files import and which must not reach a Node module. */
export const workoutHashOf = (log: WorkoutLog): string => createHash("sha256").update(JSON.stringify({ date: log.date, time: log.time, exercises: log.exercises, cardio: log.cardio.map((entry) => ({ slug: entry.slug, modality: entry.modality, minutes: entry.minutes, km: entry.km })) })).digest("hex");
