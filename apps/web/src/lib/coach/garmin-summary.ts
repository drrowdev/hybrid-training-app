import { addDaysToYmd, mondayOfYmd } from "../dates";
import { sessionsInCoachSummary } from "./training-summary";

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
/** An in-app session this close to a Garmin activity's start is the same session. */
export const SAME_SESSION_MINUTES = 30;
const MAX_ACTIVITIES = 50;
const MAX_LAPS = 40;

export type GarminModality = "run" | "bike" | "swim" | "row" | "strength" | "walk" | "hyrox" | "other";
const MODALITIES: readonly GarminModality[] = ["run", "bike", "swim", "row", "strength", "walk", "hyrox", "other"];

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
export type GarminHealth = { days: GarminDay[]; avg7: GarminDayAverages; avg28: GarminDayAverages };

export type GarminSummary = {
  asOf: string;
  /** Newest first, the last four weeks. */
  activities: GarminActivityView[];
  /** Watch sessions the app has no log of, by week. */
  weeks: GarminWeek[];
  /** Sleep, resting heart rate, HRV and stress; sent only with health consent. */
  health: GarminHealth | null;
};

export function garminModality(sport: string): GarminModality {
  const key = sport.toLowerCase();
  if (key.includes("hyrox")) return "hyrox";
  if (key.includes("swim")) return "swim";
  if (key.includes("run") || key.includes("trail")) return "run";
  if (key.includes("cycl") || key.includes("bik") || key.includes("ride")) return "bike";
  if (key.includes("row")) return "row";
  if (key.includes("strength") || key.includes("weight")) return "strength";
  if (key.includes("walk") || key.includes("hik")) return "walk";
  return "other";
}

const emptyMinutes = (): Record<GarminModality, number> => Object.fromEntries(MODALITIES.map((key) => [key, 0])) as Record<GarminModality, number>;

function lapsOf(summary: Row): GarminActivityView["laps"] {
  return rowsOf(summary["laps"]).slice(0, MAX_LAPS).flatMap((lap) => {
    const durationS = num(lap, "duration");
    const distanceM = num(lap, "distance");
    return durationS === null || distanceM === null ? [] : [{ durationS: Math.round(durationS), distanceM: Math.round(distanceM) }];
  });
}

function view(row: Row, inApp: boolean): GarminActivityView | null {
  const startedAt = text(row, "started_at");
  const durationS = num(row, "duration_s");
  if (!startedAt || durationS === null) return null;
  const summary = isRow(row["summary"]) ? row["summary"] : {};
  const modality = garminModality(text(row, "sport") ?? "");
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
 * {@link SAME_SESSION_MINUTES} of a session the coach summary counts are that session, so load is never
 * counted twice. Returns null when the export holds no Garmin data.
 */
export function garminSummaryFromExport(raw: Record<string, unknown>): GarminSummary | null {
  const activities = rowsOf(raw["garmin_activities"]);
  const dailyRows = rowsOf(raw["garmin_daily_health"]);
  if (activities.length === 0 && dailyRows.length === 0) return null;
  const exportedAt = typeof raw["exported_at"] === "string" ? (raw["exported_at"] as string) : null;
  if (!exportedAt) return null;
  const asOf = exportedAt.slice(0, 10);

  const starts = sessionsInCoachSummary(raw).map((session) => Date.parse(text(session, "performed_at") ?? "")).filter(Number.isFinite);
  const windowMs = SAME_SESSION_MINUTES * 60_000;
  const matched = (row: Row) => {
    const at = Date.parse(text(row, "started_at") ?? "");
    return Number.isFinite(at) && starts.some((start) => Math.abs(start - at) <= windowMs);
  };

  const from = mondayOfYmd(addDaysToYmd(asOf, -(GARMIN_SUMMARY_WEEKS - 1) * 7));
  const weeks = new Map<string, GarminWeek>();
  for (let index = 0; index < GARMIN_SUMMARY_WEEKS; index++) {
    weeks.set(addDaysToYmd(from, index * 7), { weekStart: addDaysToYmd(from, index * 7), sessions: 0, minutes: emptyMinutes() });
  }
  const recentFrom = addDaysToYmd(asOf, -ACTIVITY_DAYS);
  const recent: GarminActivityView[] = [];
  for (const row of activities) {
    const entry = view(row, matched(row));
    if (!entry || entry.date > asOf || entry.date < from) continue;
    if (!entry.inApp) {
      const week = weeks.get(mondayOfYmd(entry.date));
      if (week) { week.sessions++; week.minutes[entry.modality] += entry.minutes; }
    }
    if (entry.date > recentFrom) recent.push(entry);
  }
  recent.sort((a, b) => b.date.localeCompare(a.date)).splice(MAX_ACTIVITIES);

  const days = dailyRows.map(dayOf).filter((day): day is GarminDay => day !== null && day.date <= asOf)
    .sort((a, b) => a.date.localeCompare(b.date));
  const within = (count: number) => days.filter((day) => day.date > addDaysToYmd(asOf, -count));
  return {
    asOf,
    activities: recent,
    weeks: [...weeks.values()],
    health: days.length === 0 ? null : { days: within(HEALTH_DAYS), avg7: averages(within(7)), avg28: averages(within(28)) },
  };
}
