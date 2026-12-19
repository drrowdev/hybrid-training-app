import { DAYS, type Day } from "./plan-eval";
import { addDaysToYmd } from "../dates";

/**
 * The runs the athlete told the coach that someone else, or an app, sets for them, each on a day, in their words. The coach shows them on the run of that day in the week's layout and plans the week around them, and never writes or changes one: what a held run
 * is stays with whoever sets it. They are kept in the intake as `toldRuns` and checked when they are told (`applyTell`); this is the one place that reads them back.
 */
export type ToldRun = { date: string; text: string; movedFrom?: string };

/** Most runs one telling holds. */
export const TOLD_RUNS_MAX = 14;
/** The days before today, and after it, that a run can be told for. */
export const TOLD_RUN_DAYS_BACK = 7;
export const TOLD_RUN_DAYS_AHEAD = 21;
/** A run told for a day more than this many days before today is dropped when runs are told again. */
export const TOLD_RUN_KEEP_DAYS = 21;
export const TOLD_RUN_TEXT_MAX = 160;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The runs an intake holds, oldest day first. An entry that is not a day with a text is left out. */
export function toldRunsOf(intake: Record<string, unknown>): ToldRun[] {
  const held = Array.isArray(intake["toldRuns"]) ? intake["toldRuns"] : [];
  const runs = held.flatMap((entry): ToldRun[] => {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return [];
    const { date, text, movedFrom } = entry as Record<string, unknown>;
    return typeof date === "string" && DAY.test(date) && typeof text === "string" && text.trim() !== ""
      ? [{ date, text: text.trim(), ...(typeof movedFrom === "string" && DAY.test(movedFrom) ? { movedFrom } : {}) }] : [];
  });
  return runs.sort((a, b) => a.date.localeCompare(b.date));
}

/** What the athlete told of the run on a day, or none. */
export const toldRunOn = (runs: readonly ToldRun[], date: string): string | null => runs.find((run) => run.date === date)?.text ?? null;

export function movedRunDays(runs: readonly ToldRun[], weekStart: string): Day[] {
  return DAYS.filter((_, index) => {
    const date = addDaysToYmd(weekStart, index);
    return runs.some((run) => run.movedFrom === date) && !runs.some((run) => run.date === date);
  });
}

/** The runs told for the days of a week that starts on a Monday, each with its day of the week. */
export function toldRunsInWeek(runs: readonly ToldRun[], weekStart: string): { day: Day; text: string }[] {
  return DAYS.flatMap((day, index) => {
    const text = toldRunOn(runs, addDaysToYmd(weekStart, index));
    return text === null ? [] : [{ day, text }];
  });
}
