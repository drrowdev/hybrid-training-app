import { addDaysToYmd, mondayOfYmd } from "../dates";
import { classifyActivity, type WatchRule } from "./garmin-modality";

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const rowsOf = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRow) : []);
const text = (row: Row, key: string) => (typeof row[key] === "string" ? (row[key] as string) : null);
const num = (row: Row, key: string) => (typeof row[key] === "number" && Number.isFinite(row[key]) ? (row[key] as number) : null);
const round = (value: number, places = 2) => Math.round(value * 10 ** places) / 10 ** places;
const median = (values: readonly number[]): number | null => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

/** How many weeks of effort are given, and how many of the latest are the recent ones. */
export const EFFORT_WEEKS = 12;
export const EFFORT_RECENT_WEEKS = 4;

/**
 * The sports whose effort the watch's own load is read for: running and cycling, as a trend within each sport. No independent validation of the load was found,
 * so it is not added across sports and not used for the rest. Strength is left out because on this athlete's record the load for a lifting session did not follow what was
 * lifted (rank correlation 0.04 with the kilos moved and 0.06 with the sets, against 0.80 with the time for a ride). Swimming is left out because swimming raised the wrist heart-rate error by 13 to 56 beats a minute against a chest strap (Sensors 2022,
 * PMID 35808223); watch heart rate on 3-minute treadmill intervals explained 22% to 79% of a chest strap's across ten watches (Sensors 2024, PMID 39066072). Those sports are read
 * in their own units: metres and pace for swimming, the sets for lifting.
 */
export const EFFORT_MODALITIES = ["run", "bike"] as const;
export type EffortModality = (typeof EFFORT_MODALITIES)[number];

/** `loadPoints` is null for a week with sessions of which none carried a load, which is a week with no figure and not a week of none; `sessionsWithLoad` says how many did. */
export type EffortWeek = { weekStart: string; sessions: number; sessionsWithLoad: number; minutes: number; loadPoints: number | null };
export type ModalityEffort = {
  modality: EffortModality;
  /** The last EFFORT_WEEKS complete weeks, oldest first, zero weeks included. */
  weeks: EffortWeek[];
  /** The middle of the watch's load for each minute of a session, over the recent weeks and over the weeks before them; null with no session that has a load. */
  loadPerMinute: { recent: number | null; earlier: number | null };
  sessionsWithLoad: number;
};

type Session = { date: string; modality: EffortModality; minutes: number; load: number | null };

/** The athlete's own calendar date of an instant, so that a session after midnight where they live is on that day and not on the day before in UTC. */
export function localDate(startedAt: string, timeZone: string): string {
  try { return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(startedAt)); } catch { return startedAt.slice(0, 10); }
}

/** The time zone the profile holds, UTC when it holds none. */
export const profileTimeZone = (raw: Record<string, unknown>): string => (isRow(raw["profile"]) && typeof raw["profile"]["timezone"] === "string" ? (raw["profile"]["timezone"] as string) : "UTC");

/** The athlete's own calendar day at the time of the export, which is the day they would call it, and not the day in UTC; null when the export holds no time. */
export function exportDay(raw: Record<string, unknown>): string | null {
  const exportedAt = text(raw, "exported_at");
  return exportedAt ? localDate(exportedAt, profileTimeZone(raw)) : null;
}

function sessions(raw: Record<string, unknown>, rules: readonly WatchRule[] | undefined, from: string, asOf: string): Session[] {
  const timeZone = profileTimeZone(raw);
  const out: Session[] = [];
  for (const row of rowsOf(raw["garmin_activities"])) {
    const startedAt = text(row, "started_at");
    const seconds = num(row, "duration_s");
    if (!startedAt || seconds === null || seconds <= 0) continue;
    const date = localDate(startedAt, timeZone);
    if (date < from || date > asOf) continue;
    const modality = classifyActivity(text(row, "sport") ?? "", startedAt, rules, timeZone, row.garmin_activity_id);
    if (!(EFFORT_MODALITIES as readonly string[]).includes(modality)) continue;
    const summary = isRow(row["summary"]) ? row["summary"] : {};
    const load = num(summary, "activityTrainingLoad");
    out.push({ date, modality: modality as EffortModality, minutes: seconds / 60, load: load !== null && load >= 0 ? load : null });
  }
  return out;
}

/**
 * How hard the weeks were by the watch, for the sports it reads sensibly: its own training load for each week and for each minute. It says what the watch recorded
 * and nothing of why. Null when the export holds no watch activity in the weeks.
 */
export function effortFromExport(raw: Record<string, unknown>, rules?: readonly WatchRule[]): ModalityEffort[] | null {
  const asOf = exportDay(raw);
  if (!asOf) return null;
  // Complete weeks only: the week in progress is not a week yet.
  const thisWeek = mondayOfYmd(asOf);
  const from = addDaysToYmd(thisWeek, -EFFORT_WEEKS * 7);
  const until = addDaysToYmd(thisWeek, -1);
  const all = sessions(raw, rules, from, until);
  if (all.length === 0) return null;
  const recentFrom = addDaysToYmd(thisWeek, -EFFORT_RECENT_WEEKS * 7);
  return EFFORT_MODALITIES.map((modality): ModalityEffort => {
    const mine = all.filter((session) => session.modality === modality);
    const weeks: EffortWeek[] = [];
    for (let index = 0; index < EFFORT_WEEKS; index++) {
      const weekStart = addDaysToYmd(from, index * 7);
      const inWeek = mine.filter((session) => mondayOfYmd(session.date) === weekStart);
      const loaded = inWeek.filter((session) => session.load !== null);
      weeks.push({ weekStart, sessions: inWeek.length, sessionsWithLoad: loaded.length, minutes: Math.round(inWeek.reduce((sum, session) => sum + session.minutes, 0)), loadPoints: inWeek.length > 0 && loaded.length === 0 ? null : Math.round(loaded.reduce((sum, session) => sum + session.load!, 0)) });
    }
    const perMinute = (list: Session[]) => { const value = median(list.filter((session) => session.load !== null && session.minutes >= 1).map((session) => session.load! / session.minutes)); return value === null ? null : round(value); };
    return {
      modality, weeks,
      loadPerMinute: { recent: perMinute(mine.filter((session) => session.date >= recentFrom)), earlier: perMinute(mine.filter((session) => session.date < recentFrom)) },
      sessionsWithLoad: mine.filter((session) => session.load !== null).length,
    };
  }).filter((entry) => entry.weeks.some((week) => week.sessions > 0));
}
