import { MAX_CARDIO_MINUTES } from "../cardio/units";

/** What a workout the athlete tells the coach can hold, in the units the app's own logger takes. These are the logger's bounds and not coaching decisions; the card's fields and the checks in code both read them from here. */
export const LOG_WINDOW_DAYS = 14;
export const MAX_EXERCISES = 40;
export const MAX_CARDIO = 10;
export const MAX_SETS_PER_EXERCISE = 30;
export const RPE = { min: 1, max: 10 };
export const REPS = { min: 1, max: 500 };
export const KG = { min: 0, max: 1000 };
export const SECONDS = { min: 1, max: 7200 };
export const METRES = { min: 1, max: 50_000 };
export const MINUTES = { min: 1, max: MAX_CARDIO_MINUTES };
export const MIN_SESSION_MINUTES = 5;
/** The swim calendar stores elapsed estimates separately from program workouts. */
export const MAX_SWIM_MINUTES = 480;
export const sessionMax = (modality: unknown) => modality === "swim" ? MAX_SWIM_MINUTES : MINUTES.max;
export const KM = { min: 0, max: 1000 };
