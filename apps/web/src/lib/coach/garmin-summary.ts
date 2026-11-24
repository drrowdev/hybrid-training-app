import { addDaysToYmd, mondayOfYmd } from "../dates";
import { classifyActivity, GARMIN_MODALITIES, garminModality, SAME_SESSION_MINUTES, type GarminModality, type WatchRule } from "./garmin-modality";
import { baselineWeekMinutes, fusedWeeklyLoad } from "./load-fusion";
import { sessionsInCoachSummary } from "./training-summary";

export { garminModality, SAME_SESSION_MINUTES, type GarminModality };

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const rowsOf = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRow) : []);
const text = (row: Row, key: string) => (typeof row[key] === "string" ? (row[key] as string) : null);
const num = (row: Row | undefined, key: string) => (row && typeof row[key] === "number" && Number.isFinite(row[key]) ? (row[key] as number) : null);
const first = (...values: (number | null)[]) => values.find((value) => value !== null) ?? null;
const round = (value: number, places = 1) => Math.round(value * 10 ** places) / 10 ** places;

export const GARMIN_SUMMARY_WEEKS = 12;
export const ACTIVITY_DAYS = 28;
export const HEALTH_DAYS = 14;
const MAX_ACTIVITIES = 50;
const MAX_LAPS = 40;

/** Numbers about what the watch recorded. No names, places or tracks ever enter it. */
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
};
export type GarminWeek = { weekStart: string; sessions: number; minutes: Record<GarminModality, number> };
export type GarminDay = {
  date: string; sleepHours: number | null; sleepBpm: number | null; restingBpm: number | null;
  hrvMs: number | null; hrvStatus: string | null; stress: number | null;
};
export type GarminDayAverages = { sleepHours: number | null; sleepBpm: number | null; restingBpm: number | null; hrvMs: number | null; stress: number | null };
/**
 * How far the mean of a measure over a window of days moves from one such window to the next in the athlete's own record, taken over the weeks
 * before the days it is judged on: what is usual for them, and so how far from it is more than their ordinary variation.
 */
export type OwnSpread = { mean: number; sd: number; windows: number };
export type OwnVariation = Partial<Record<"hrvMs" | "restingBpm" | "sleepHours", { w3: OwnSpread | null; w7: OwnSpread | null }>>;
export type GarminHealth = { days: GarminDay[]; avg7: GarminDayAverages; avg28: GarminDayAverages; /** From the athlete's own record; absent when it is too short to say. */ own?: OwnVariation };

/** How far back the athlete's own variation is taken from, and how many windows and days in a window it takes to say anything about it. */
export const OWN_VARIATION_DAYS = 90;
export const OWN_MIN_WINDOWS = 20;
const OWN_MIN_SHARE_OF_WINDOW = 0.6;

/** The spread of window means of `pick` over the windows of `size` days that end before the last `size` days up to `asOf`. Null when the record is too thin. */
export function ownSpread(days: readonly GarminDay[], pick: (day: GarminDay) => number | null, size: number, asOf: string): OwnSpread | null {
  const byDate = new Map(days.map((day) => [day.date, pick(day)]));
  const means: number[] = [];
  for (let back = size; back <= OWN_VARIATION_DAYS - size; back++) {
    const values: number[] = [];
    for (let offset = 0; offset < size; offset++) {
      const value = byDate.get(addDaysToYmd(asOf, -(back + offset)));
      if (value !== undefined && value !== null) values.push(value);
    }
    if (values.length >= Math.ceil(size * OWN_MIN_SHARE_OF_WINDOW)) means.push(values.reduce((sum, value) => sum + value, 0) / values.length);
  }
  if (means.length < OWN_MIN_WINDOWS) return null;
  const mean = means.reduce((sum, value) => sum + value, 0) / means.length;
  const sd = Math.sqrt(means.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (means.length - 1));
  return { mean: round(mean, 2), sd: round(sd, 2), windows: means.length };
}

function ownVariation(days: readonly GarminDay[], asOf: string): OwnVariation | undefined {
  const out: OwnVariation = {};
  const picks = { hrvMs: (day: GarminDay) => day.hrvMs, restingBpm: (day: GarminDay) => day.restingBpm, sleepHours: (day: GarminDay) => day.sleepHours } as const;
  for (const key of Object.keys(picks) as (keyof typeof picks)[]) {
    const w3 = ownSpread(days, picks[key], 3, asOf);
    const w7 = ownSpread(days, picks[key], 7, asOf);
    if (w3 || w7) out[key] = { w3, w7 };
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export type GarminSummary = {
  asOf: string;
  /** Newest first, the last four weeks. */
  activities: GarminActivityView[];
  /** Total training by week, the app and the watch together, a session in both counted once. Use it for load. */
  weeks: GarminWeek[];
  /** Mean minutes a week over the last three complete weeks of `weeks`; null without that much history. */
  baselineWeeklyMinutes: number | null;
  /** Sleep, resting heart rate, HRV and stress; sent only with health consent. */
  health: GarminHealth | null;
};

const emptyMinutes = (): Record<GarminModality, number> => Object.fromEntries(GARMIN_MODALITIES.map((key) => [key, 0])) as Record<GarminModality, number>;

function lapsOf(summary: Row): GarminActivityView["laps"] {
  return rowsOf(summary["laps"]).slice(0, MAX_LAPS).flatMap((lap) => {
    const durationS = num(lap, "duration");
    const distanceM = num(lap, "distance");
    return durationS === null || distanceM === null ? [] : [{ durationS: Math.round(durationS), distanceM: Math.round(distanceM) }];
  });
}

function view(row: Row, inApp: boolean, rules: readonly WatchRule[] | undefined, timeZone: string): GarminActivityView | null {
  const startedAt = text(row, "started_at");
  const durationS = num(row, "duration_s");
  if (!startedAt || durationS === null) return null;
  const summary = isRow(row["summary"]) ? row["summary"] : {};
  const modality = classifyActivity(text(row, "sport") ?? "", startedAt, rules, timeZone);
  const meters = num(row, "distance_m");
  const hasDistance = meters !== null && meters > 0;
  const heart = {
    avgBpm: num(summary, "averageHR"), maxBpm: num(summary, "maxHR"),
    aerobicEffect: num(summary, "aerobicTrainingEffect"), anaerobicEffect: num(summary, "anaerobicTrainingEffect"),
  };
  return {
    date: startedAt.slice(0, 10), modality, minutes: Math.round(durationS / 60),
    km: hasDistance ? round(meters / 1000, 2) : null,
    paceSecPerKm: hasDistance && durationS > 0 && (modality === "run" || modality === "walk") ? Math.round(durationS / (meters / 1000)) : null,
    swimPaceSecPer100m: hasDistance && durationS > 0 && modality === "swim" ? Math.round(durationS / (meters / 100)) : null,
    laps: lapsOf(summary), inApp,
    heart: Object.values(heart).some((value) => value !== null) ? heart : null,
  };
}

function averages(days: GarminDay[]): GarminDayAverages {
  const mean = (pick: (day: GarminDay) => number | null) => {
    const values = days.map(pick).filter((value): value is number => value !== null);
    return values.length === 0 ? null : round(values.reduce((sum, value) => sum + value, 0) / values.length);
  };
  return { sleepHours: mean((day) => day.sleepHours), sleepBpm: mean((day) => day.sleepBpm), restingBpm: mean((day) => day.restingBpm), hrvMs: mean((day) => day.hrvMs), stress: mean((day) => day.stress) };
}

function dayOf(row: Row): GarminDay | null {
  const date = text(row, "day");
  if (!date) return null;
  const summary = isRow(row["summary"]) ? row["summary"] : {};
  const sleep = isRow(summary["sleep"]) ? summary["sleep"] : undefined;
  const hrv = isRow(summary["hrv"]) ? summary["hrv"] : undefined;
  const stress = isRow(summary["stress"]) ? summary["stress"] : undefined;
  const daily = isRow(summary["daily"]) ? summary["daily"] : undefined;
  const seconds = num(sleep, "sleepTimeSeconds");
  const status = hrv && typeof hrv["status"] === "string" ? (hrv["status"] as string) : null;
  return {
    date,
    sleepHours: seconds === null ? null : round(seconds / 3600),
    sleepBpm: num(sleep, "avgHeartRate"),
    restingBpm: first(num(daily, "heartRate_restingValue"), num(sleep, "restingHeartRate"), num(hrv, "restingHeartRate")),
    hrvMs: first(num(hrv, "lastNightAvg"), num(sleep, "avgOvernightHrv")),
    hrvStatus: status,
    stress: first(num(stress, "values_overallStressLevel"), num(stress, "overallStressLevel"), num(stress, "avgStressLevel")),
  };
}

/**
 * Pure: reads the Garmin sections of a personal export. Watch activities that start within
 * {@link SAME_SESSION_MINUTES} of a session the coach summary counts are that session. The weekly load
 * is the app and the watch together, so nothing is counted twice and the coach has one series to read.
 * Returns null when the export holds no Garmin data.
 */
export function garminSummaryFromExport(raw: Record<string, unknown>, rules?: readonly WatchRule[]): GarminSummary | null {
  const activities = rowsOf(raw["garmin_activities"]);
  const dailyRows = rowsOf(raw["garmin_daily_health"]);
  if (activities.length === 0 && dailyRows.length === 0) return null;
  const exportedAt = typeof raw["exported_at"] === "string" ? (raw["exported_at"] as string) : null;
  if (!exportedAt) return null;
  const asOf = exportedAt.slice(0, 10);
  const timeZone = isRow(raw["profile"]) && typeof raw["profile"]["timezone"] === "string" ? (raw["profile"]["timezone"] as string) : "UTC";

  const starts = sessionsInCoachSummary(raw).map((session) => Date.parse(text(session, "performed_at") ?? "")).filter(Number.isFinite);
  const windowMs = SAME_SESSION_MINUTES * 60_000;
  const matched = (row: Row) => {
    const at = Date.parse(text(row, "started_at") ?? "");
    return Number.isFinite(at) && starts.some((start) => Math.abs(start - at) <= windowMs);
  };

  const from = mondayOfYmd(addDaysToYmd(asOf, -(GARMIN_SUMMARY_WEEKS - 1) * 7));
  const recentFrom = addDaysToYmd(asOf, -ACTIVITY_DAYS);
  const recent: GarminActivityView[] = [];
  for (const row of activities) {
    const entry = view(row, matched(row), rules, timeZone);
    if (!entry || entry.date > asOf || entry.date < from) continue;
    if (entry.date > recentFrom) recent.push(entry);
  }
  recent.sort((a, b) => b.date.localeCompare(a.date)).splice(MAX_ACTIVITIES);

  const load = fusedWeeklyLoad(raw, GARMIN_SUMMARY_WEEKS, rules);
  const days = dailyRows.map(dayOf).filter((day): day is GarminDay => day !== null && day.date <= asOf)
    .sort((a, b) => a.date.localeCompare(b.date));
  const within = (count: number) => days.filter((day) => day.date > addDaysToYmd(asOf, -count));
  return {
    asOf,
    activities: recent,
    weeks: load.map((week) => ({ weekStart: week.weekStart, sessions: week.sessions, minutes: { ...emptyMinutes(), ...Object.fromEntries(Object.entries(week.byModality).map(([key, value]) => [key, Math.round(value as number)])) } })),
    baselineWeeklyMinutes: baselineWeekMinutes(load, asOf),
    health: days.length === 0 ? null : { days: within(HEALTH_DAYS), avg7: averages(within(7)), avg28: averages(within(28)), ...(() => { const own = ownVariation(days, asOf); return own ? { own } : {}; })() },
  };
}
