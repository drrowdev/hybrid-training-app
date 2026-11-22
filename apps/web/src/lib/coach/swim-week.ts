import { addDaysISO } from "@hta/domain";

export type DayLoad = "rest" | "easy" | "moderate" | "hard";
export type WeekDay = { date: string; load: DayLoad };

export type SwimPlacementWarning = "shares_day_with_moderate" | "no_rest_day_left" | "fewer_than_wanted";

// heuristic, no calibration data: prefer a day that already holds easy work, then an empty day,
// then a moderate day; never a hard day.
const PREFERENCE: Partial<Record<DayLoad, number>> = { easy: 0, rest: 1, moderate: 2 };
// heuristic, no calibration data: no swim in the final days before a race.
const RACE_BUFFER_DAYS = 3;

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/**
 * Chooses swim days for one week of an existing plan. It only proposes dates; the athlete reviews
 * them and any warning, and an override stays possible (DC-K4).
 */
export function placeSwims(input: { days: readonly WeekDay[]; wanted: number; raceDate?: string }) {
  const { days, wanted, raceDate } = input;
  const candidates = days.filter((day) =>
    PREFERENCE[day.load] !== undefined &&
    (raceDate === undefined || daysBetween(day.date, raceDate) >= RACE_BUFFER_DAYS));
  const chosen: WeekDay[] = [];
  while (chosen.length < wanted) {
    const remaining = candidates.filter((day) => !chosen.includes(day));
    if (remaining.length === 0) break;
    const gap = (day: WeekDay) =>
      chosen.length === 0 ? 0 : Math.min(...chosen.map((other) => Math.abs(daysBetween(other.date, day.date))));
    remaining.sort((a, b) =>
      PREFERENCE[a.load]! - PREFERENCE[b.load]! || gap(b) - gap(a) || a.date.localeCompare(b.date));
    chosen.push(remaining[0]!);
  }
  chosen.sort((a, b) => a.date.localeCompare(b.date));

  const warnings = new Set<SwimPlacementWarning>();
  if (chosen.length < wanted) warnings.add("fewer_than_wanted");
  if (chosen.some((day) => day.load === "moderate")) warnings.add("shares_day_with_moderate");
  const hadRest = days.some((day) => day.load === "rest");
  const restLeft = days.some((day) => day.load === "rest" && !chosen.includes(day));
  if (hadRest && !restLeft) warnings.add("no_rest_day_left");
  return { dates: chosen.map((day) => day.date), warnings: [...warnings] };
}

export function weekOf(start: string, days: number): string[] {
  return Array.from({ length: days }, (_, index) => addDaysISO(start, index));
}
