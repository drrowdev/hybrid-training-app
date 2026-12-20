import type { LoadWeek } from "./load-fusion";
import { daysBetweenYmd } from "../dates";
import { OFF_MIN_WEEKS } from "./interruption";
import { MODALITIES, type ModalityMinutes } from "./progression-eval";
import { datedWeeksByModality, SUSTAINED_WINDOW_WEEKS } from "./skeleton-plan";

/** How many of the athlete's last complete weeks are given week by week. */
export const HISTORY_WEEKS = 52;

export type ModalityHistory = {
  /** Minutes in each of the last HISTORY_WEEKS complete weeks, oldest first. */
  weeklyMinutes: number[];
  /** The busiest week in the whole record, not only the weeks given. */
  bestWeek: { minutes: number; weekStart: string } | null;
  /** The most they averaged over SUSTAINED_WINDOW_WEEKS weeks in a row in the whole record. */
  bestFourWeeksInARowMinutes: number | null;
  /** Weeks of those given in which they did any. */
  weeksWithAny: number;
  loggedReturns?: ReturnType<typeof loggedReturns>;
};
export type LongHistory = { basis: "measured"; weeks: number; from: string; to: string; recordFrom: string; modalities: Record<keyof ModalityMinutes, ModalityHistory> };

/** Compare volume, not fitness. Keep unfinished returns rather than selecting only successes. */
function loggedReturns(weeks: ReturnType<typeof datedWeeksByModality>, key: keyof ModalityMinutes) {
  const observations = [];
  let last = -1;
  for (const [index, week] of weeks.entries()) {
    if (index && daysBetweenYmd(weeks[index - 1]!.weekStart, week.weekStart) !== 7) last = -1;
    if (!week.minutes[key]) continue;
    const prior = weeks[last];
    const gap = index - last - 1;
    last = index;
    if (!prior || gap < OFF_MIN_WEEKS) continue;
    const after = weeks.slice(index, index + SUSTAINED_WINDOW_WEEKS);
    const observed: number[] = [];
    for (const entry of after) {
      if (daysBetweenYmd(week.weekStart, entry.weekStart) !== observed.length * 7 || !entry.minutes[key]) break;
      observed.push(entry.minutes[key]);
    }
    observations.push({ before: prior.weekStart, beforeMinutes: prior.minutes[key], weeksWithoutSportLogged: gap,
      resumed: week.weekStart, followingMinutesIncludingReturn: observed });
  }
  return observations.slice(-3);
}

/**
 * What the athlete has done by modality over the last year, week by week, and at their best in the whole record. The recent weeks the planner is
 * held to say where they are now; this says what they have done before and let go, so that a gap in the recent weeks is not read as never having done it.
 * Counted from their record, so every figure is measured. Null when there is no complete week.
 */
export function longHistory(load: readonly LoadWeek[], asOf: string): LongHistory | null {
  const all = datedWeeksByModality(load, asOf);
  if (all.length === 0) return null;
  const given = all.slice(-HISTORY_WEEKS);
  const modalities = Object.fromEntries(MODALITIES.map((key) => {
    const best = all.reduce<{ minutes: number; weekStart: string } | null>((top, week) => (week.minutes[key] > (top?.minutes ?? 0) ? { minutes: week.minutes[key], weekStart: week.weekStart } : top), null);
    let bestRun: number | null = null;
    for (let at = 0; at + SUSTAINED_WINDOW_WEEKS <= all.length; at++) {
      if (daysBetweenYmd(all[at]!.weekStart, all[at + SUSTAINED_WINDOW_WEEKS - 1]!.weekStart) !== (SUSTAINED_WINDOW_WEEKS - 1) * 7) continue;
      const mean = all.slice(at, at + SUSTAINED_WINDOW_WEEKS).reduce((sum, week) => sum + week.minutes[key], 0) / SUSTAINED_WINDOW_WEEKS;
      if (bestRun === null || mean > bestRun) bestRun = mean;
    }
    const returns = loggedReturns(all, key);
    return [key, { weeklyMinutes: given.map((week) => week.minutes[key]), bestWeek: best, bestFourWeeksInARowMinutes: bestRun === null || bestRun <= 0 ? null : Math.round(bestRun), weeksWithAny: given.filter((week) => week.minutes[key] > 0).length,
      ...(returns.length ? { loggedReturns: returns } : {}) }];
  })) as Record<keyof ModalityMinutes, ModalityHistory>;
  return { basis: "measured", weeks: given.length, from: given[0]!.weekStart, to: given.at(-1)!.weekStart, recordFrom: all[0]!.weekStart, modalities };
}
