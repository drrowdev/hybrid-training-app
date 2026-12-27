import type { Modality } from "./plan-eval";
import { MODALITIES, type ModalityMinutes } from "./progression-eval";
import { sportLabel } from "./focus";
import { materialWeekGap } from "./week-read";

export function changedVisits(visits: readonly { date: string; minutes: number | null }[], allocated: ReadonlyMap<string, number>) {
  return visits.flatMap(({ date, minutes }) => {
    const expected = allocated.get(date);
    return expected !== undefined && minutes !== null && materialWeekGap(minutes, expected)
      ? [{ date, minutes, expected }] : [];
  });
}

/** Compare estimates, not completion or feasibility. A long ride can hide the loss of all the other cycling. */
export function sportShortfalls(
  week: { minutes: ModalityMinutes; longRide?: number },
  sessions: readonly { modality: Modality; minutes: number }[],
  excluded: ReadonlySet<Modality>,
) {
  const gaps: { key: string; amount: number; comparison: string }[] = [];
  const compare = (key: string, name: string, value: number, target: number) => {
    if (value >= target || !materialWeekGap(value, target)) return;
    gaps.push({ key: `balance:${key}`, amount: target - value, comparison: `${name}: ${value} of ${target} min` });
  };
  for (const sport of MODALITIES) {
    if (sport === "swim" || excluded.has(sport)) continue;
    const durations = sessions.filter(({ modality }) => modality === sport).map(({ minutes }) => minutes);
    const total = durations.reduce((sum, minutes) => sum + minutes, 0);
    compare(sport, sportLabel(sport), total, week.minutes[sport]);
    if (sport === "bike" && week.longRide) {
      const longest = Math.max(0, ...durations);
      compare("longRide", "Longest ride", longest, week.longRide);
      compare("support", "Other rides", total - longest, week.minutes.bike - week.longRide);
    }
  }
  return gaps;
}
