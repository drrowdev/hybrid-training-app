import type { Day, Modality } from "./plan-eval";

/** The words the athlete's own sentences about a week are made of: days by name, kinds of training as a coach says them. */
export const DAY_NAME: Record<Day, string> = { Mon: "Monday", Tue: "Tuesday", Wed: "Wednesday", Thu: "Thursday", Fri: "Friday", Sat: "Saturday", Sun: "Sunday" };

/** A kind of training as a total: "strength", "running". */
export const KIND_WORD: Record<Modality, string> = { strength: "strength", run: "running", hyrox: "HYROX", swim: "swimming", mobility: "classes", bike: "cycling" };

/** One session of a kind: "a run", "a strength session". */
export const SESSION_WORD: Record<Modality, string> = { strength: "strength session", run: "run", hyrox: "HYROX session", swim: "swim", mobility: "class", bike: "ride" };

/** A list as it is said: "Monday", "Monday and Friday", "Monday, Wednesday and Friday". */
export function listOf(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

export const minutesText = (minutes: number): string => `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;

/** What is said of figures in a sentence of the coach's that nothing the coach was given holds. */
export const noRecordOf = (figures: readonly string[]): string => `I can't match ${listOf(figures)} to anything in your training.`;
