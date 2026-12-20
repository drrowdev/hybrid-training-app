import { addDaysToYmd, mondayOfYmd } from "../dates";
import { exportDay, localDate, profileTimeZone } from "./effort-facts";
import { classifyActivity, GARMIN_MODALITIES, garminModality, isLeftOut, SAME_SESSION_MINUTES, type GarminModality, type WatchRule } from "./garmin-modality";
import { baselineWeekMinutes, fusedWeeklyLoad, watchLinks } from "./load-fusion";
import { kindOfSession, usualMinutes, workoutNameOf, type KindSource, type SessionKind } from "./run-kind";

export { garminModality, SAME_SESSION_MINUTES, type GarminModality };

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const rowsOf = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRow) : []);
const text = (row: Row, key: string) => (typeof row[key] === "string" ? (row[key] as string) : null);
const num = (row: Row | undefined, key: string) => (row && typeof row[key] === "number" && Number.isFinite(row[key]) ? (row[key] as number) : null);
const round = (value: number, places = 1) => Math.round(value * 10 ** places) / 10 ** places;

export const GARMIN_SUMMARY_WEEKS = 12;
export const ACTIVITY_DAYS = 28;
const MAX_ACTIVITIES = 50;
const MAX_LAPS = 40;

/** Numbers about what the watch recorded, and the name of the workout a run or a ride was made from. No places or tracks ever enter it. */
export type GarminActivityView = {
  date: string;
  modality: GarminModality;
  minutes: number;
  km: number | null;
  paceSecPerKm: number | null;
  swimPaceSecPer100m: number | null;
  laps: { durationS: number; distanceM: number }[];
  /** Also logged in the app; the app's log holds its sets. */
  inApp: boolean;
  /** Heart-rate figures; sent only with health consent. */
  heart: { avgBpm: number | null; maxBpm: number | null; aerobicEffect: number | null; anaerobicEffect: number | null } | null;
  /** What a run or a ride was, derived from its workout, its splits or its heart rate (`run-kind.ts`); absent when nothing could be read. The heart is in it, so it goes with the heart figures. */
  kind?: { kind: SessionKind; hard: boolean | null; source: KindSource | null };
  /** The name of the workout it was made from, when it was made from one. */
  workout?: string;
};
export type GarminWeek = { weekStart: string; unavailable?: true; sessions: number; minutes: Record<GarminModality, number> };
export type GarminSummary = {
  asOf: string;
  /** Newest first, the last four weeks. */
  activities: GarminActivityView[];
  /** Total training by week, the app and the watch together, a session in both counted once. Use it for load. */
  weeks: GarminWeek[];
  /** Mean minutes a week over the last three complete weeks of `weeks`; null without that much history. */
  baselineWeeklyMinutes: number | null;
};

const emptyMinutes = (): Record<GarminModality, number> => Object.fromEntries(GARMIN_MODALITIES.map((key) => [key, 0])) as Record<GarminModality, number>;

function lapsOf(summary: Row): GarminActivityView["laps"] {
  return rowsOf(summary["laps"]).slice(0, MAX_LAPS).flatMap((lap) => {
    const durationS = num(lap, "duration");
    const distanceM = num(lap, "distance");
    return durationS === null || distanceM === null ? [] : [{ durationS: Math.round(durationS), distanceM: Math.round(distanceM) }];
  });
}

function view(row: Row, inApp: boolean, rules: readonly WatchRule[] | undefined, timeZone: string, usual: Partial<Record<GarminModality, number | null>> = {}): GarminActivityView | null {
  const startedAt = text(row, "started_at");
  const durationS = num(row, "duration_s");
  if (!startedAt || durationS === null) return null;
  if (isLeftOut(text(row, "sport") ?? "", startedAt, rules, timeZone)) return null;
  const summary = isRow(row["summary"]) ? row["summary"] : {};
  const modality = classifyActivity(text(row, "sport") ?? "", startedAt, rules, timeZone, row.garmin_activity_id);
  const meters = num(row, "distance_m");
  const hasDistance = meters !== null && meters > 0;
  const heart = {
    avgBpm: num(summary, "averageHR"), maxBpm: num(summary, "maxHR"),
    aerobicEffect: num(summary, "aerobicTrainingEffect"), anaerobicEffect: num(summary, "anaerobicTrainingEffect"),
  };
  const read = modality === "run" || modality === "bike" ? kindOfSession({ minutes: durationS / 60, summary, usualMinutes: usual[modality] ?? null }) : null;
  const workout = modality === "run" || modality === "bike" ? workoutNameOf(summary) : null;
  return {
    date: localDate(startedAt, timeZone), modality, minutes: Math.round(durationS / 60),
    km: hasDistance ? round(meters / 1000, 2) : null,
    paceSecPerKm: hasDistance && durationS > 0 && (modality === "run" || modality === "walk") ? Math.round(durationS / (meters / 1000)) : null,
    swimPaceSecPer100m: hasDistance && durationS > 0 && modality === "swim" ? Math.round(durationS / (meters / 100)) : null,
    laps: lapsOf(summary), inApp,
    heart: Object.values(heart).some((value) => value !== null) ? heart : null,
    ...(read && read.kind !== "unknown" ? { kind: { kind: read.kind, hard: read.hard, source: read.source } } : {}),
    ...(workout ? { workout } : {}),
  };
}

/** How long the athlete's runs and rides usually are over the weeks the summary reads, for what is a long one. */
function usualLengths(activities: readonly Row[], rules: readonly WatchRule[] | undefined, timeZone: string, from: string, asOf: string): Partial<Record<GarminModality, number | null>> {
  const lengths: Partial<Record<GarminModality, number[]>> = {};
  for (const row of activities) {
    const startedAt = text(row, "started_at");
    const durationS = num(row, "duration_s");
    if (!startedAt || durationS === null || durationS <= 0) continue;
    const day = localDate(startedAt, timeZone);
    if (day < from || day > asOf) continue;
    const sport = text(row, "sport") ?? "";
    if (isLeftOut(sport, startedAt, rules, timeZone)) continue;
    const modality = classifyActivity(sport, startedAt, rules, timeZone, row.garmin_activity_id);
    if (modality === "run" || modality === "bike") (lengths[modality] ??= []).push(durationS / 60);
  }
  return { run: usualMinutes(lengths.run ?? []), bike: usualMinutes(lengths.bike ?? []) };
}

/**
 * Pure: reads the Garmin sections of a personal export. A watch activity that is a session the coach summary counts ({@link watchLinks}) is that session. The weekly load
 * is the app and the watch together, so nothing is counted twice and the coach has one series to read.
 * Returns null when the export holds no Garmin data.
 */
export function garminSummaryFromExport(raw: Record<string, unknown>, rules?: readonly WatchRule[]): GarminSummary | null {
  const activities = rowsOf(raw["garmin_activities"]);
  if (activities.length === 0) return null;
  const asOf = exportDay(raw);
  if (!asOf) return null;
  const timeZone = profileTimeZone(raw);

  const linked = watchLinks(raw, rules).activities;

  const from = mondayOfYmd(addDaysToYmd(asOf, -(GARMIN_SUMMARY_WEEKS - 1) * 7));
  const recentFrom = addDaysToYmd(asOf, -ACTIVITY_DAYS);
  const usual = usualLengths(activities, rules, timeZone, from, asOf);
  const recent: GarminActivityView[] = [];
  for (const row of activities) {
    const entry = view(row, linked.has(row), rules, timeZone, usual);
    if (!entry || entry.date > asOf || entry.date < from) continue;
    if (entry.date > recentFrom) recent.push(entry);
  }
  recent.sort((a, b) => b.date.localeCompare(a.date)).splice(MAX_ACTIVITIES);

  const load = fusedWeeklyLoad(raw, GARMIN_SUMMARY_WEEKS, rules);
  return {
    asOf,
    activities: recent,
    weeks: load.map((week) => ({ weekStart: week.weekStart, ...(week.unavailable ? { unavailable: true as const } : {}), sessions: week.sessions, minutes: { ...emptyMinutes(), ...Object.fromEntries(Object.entries(week.byModality).map(([key, value]) => [key, Math.round(value as number)])) } })),
    baselineWeeklyMinutes: baselineWeekMinutes(load, asOf),
  };
}
