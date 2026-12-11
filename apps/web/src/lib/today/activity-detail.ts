import { formatSecPerKmToPace, formatDistance } from "@/lib/cardio/units";
import { watchRpeOf } from "@/lib/coach/effort-ask";
import { garminModality, type GarminModality, type WatchRule } from "@/lib/coach/garmin-modality";
import { formatDate, formatTime } from "@/lib/format/datetime";
import { watchLabel } from "./week-watch";

/** What the athlete's profile says of how a time, a day and a distance are shown. */
export type DetailProfile = { timezone: string; time_format?: string | null; date_format?: string | null; units?: string | null };

export type DetailFigure = { label: string; value: string };
export type DetailZone = { zone: number; label: string; minutes: string; seconds: number; share: number };
export type DetailLaps = { heads: string[]; rows: string[][] };

/** A watch workout as the details page shows it: only what the app stores of it, already worded. */
export type ActivityDetailView = {
  id: string;
  title: string;
  /** When it started, for the machine-readable time. */
  startedAt: string;
  /** The day and the start time, in the athlete's zone and format. */
  when: string;
  figures: DetailFigure[];
  /** Time in each heart-rate zone, all five, with each zone's share of the time spent in zones. Null when none is stored. */
  zones: { total: number; items: DetailZone[] } | null;
  bests: DetailFigure[];
  /** Null when the watch holds fewer than two laps. */
  laps: DetailLaps | null;
};

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const num = (row: Row, key: string): number | null => {
  const value = row[key];
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return null;
};
const positive = (value: number | null): number | null => (value !== null && value > 0 ? value : null);
/** The first of these figures the watch holds that is above zero. */
const first = (row: Row, ...keys: string[]): number | null => {
  for (const key of keys) {
    const value = positive(num(row, key));
    if (value !== null) return value;
  }
  return null;
};

const METRES_PER_FOOT = 0.3048;
const MPH_PER_MS = 2.236936;
const ZONES = [1, 2, 3, 4, 5] as const;
/** The longest pace shown: slower than this is a stop, not a pace. */
const MAX_PACE_S_PER_KM = 3600;

const some = (value: number | null, write: (value: number) => string | null): string | null => (value === null ? null : write(value));

/** Seconds as a clock: `42:10`, or `1:23:45` from an hour. */
export function clock(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** Whole minutes of time in a zone: a part of a minute is "<1 min" and none is "0 min". */
const zoneMinutes = (seconds: number): string => (seconds <= 0 ? "0 min" : seconds < 30 ? "<1 min" : `${Math.round(seconds / 60)} min`);

const fastestLabel = (metres: number): string => {
  if (metres === 1609) return "Fastest 1 mile";
  return metres >= 1000 ? `Fastest ${Number((metres / 1000).toFixed(1))} km` : `Fastest ${metres} m`;
};

/** How a distance, a pace and a speed are written for the athlete's units and the sport. */
function unitsOf(imperial: boolean, modality: GarminModality) {
  const swim = modality === "swim";
  return {
    distance: (metres: number) => (swim ? `${Math.round(metres)} m` : formatDistance(metres / 1000, imperial ? "imperial" : "metric")),
    pace: (speed: number): string | null => {
      if (swim) return speed > 0 ? `${clock(100 / speed)} /100 m` : null;
      const perKm = speed > 0 ? 1000 / speed : null;
      if (perKm === null || perKm > MAX_PACE_S_PER_KM) return null;
      return `${formatSecPerKmToPace(perKm, imperial ? "imperial" : "metric")} /${imperial ? "mi" : "km"}`;
    },
    speed: (speed: number) => (imperial ? `${(speed * MPH_PER_MS).toFixed(1)} mph` : `${(speed * 3.6).toFixed(1)} km/h`),
    elevation: (metres: number) => (imperial ? `${Math.round(metres / METRES_PER_FOOT)} ft` : `${Math.round(metres)} m`),
    stride: (centimetres: number) => (imperial ? `${(centimetres / 30.48).toFixed(1)} ft` : `${(centimetres / 100).toFixed(2)} m`),
  };
}

/**
 * A stored watch activity as the details page shows it. Only what the app holds is worded, and a figure the watch did not record, or recorded as nothing, is left out. Pure.
 * `row` is a `garmin_activities` row; null when it is not one, which has no page.
 */
export function activityDetailOf(row: unknown, profile: DetailProfile, rules?: readonly WatchRule[]): ActivityDetailView | null {
  if (!isRow(row)) return null;
  const idValue = row["garmin_activity_id"];
  const id = typeof idValue === "number" && Number.isSafeInteger(idValue) ? String(idValue) : typeof idValue === "string" && /^\d{1,20}$/.test(idValue) ? idValue : null;
  const startedAt = typeof row["started_at"] === "string" ? row["started_at"] : null;
  if (id === null || startedAt === null || Number.isNaN(Date.parse(startedAt))) return null;
  const sport = typeof row["sport"] === "string" ? row["sport"] : "";
  const summary: Row = isRow(row["summary"]) ? row["summary"] : {};
  const modality = garminModality(sport);
  const units = unitsOf(profile.units === "imperial", modality);

  const duration = positive(num(row, "duration_s")) ?? first(summary, "duration", "elapsedDuration");
  const moving = first(summary, "movingDuration");
  const distance = positive(num(row, "distance_m")) ?? first(summary, "distance");
  const speed = first(summary, "averageSpeed") ?? (distance !== null && (moving ?? duration) !== null ? distance / (moving ?? duration ?? 1) : null);

  const figures: DetailFigure[] = [];
  const add = (label: string, value: string | null) => { if (value !== null) figures.push({ label, value }); };

  add("Duration", some(duration, clock));
  if (duration !== null && moving !== null && duration - moving >= Math.max(60, duration * 0.05)) add("Moving time", clock(moving));
  add("Distance", some(distance, units.distance));
  if (modality === "run" || modality === "walk" || modality === "swim") add("Pace", some(speed, units.pace));
  else if (modality === "bike") add("Speed", some(speed, units.speed));
  add("Avg heart rate", some(first(summary, "averageHR"), (value) => `${Math.round(value)} bpm`));
  add("Max heart rate", some(first(summary, "maxHR"), (value) => `${Math.round(value)} bpm`));
  add("Elevation gain", some(first(summary, "elevationGain"), units.elevation));
  add("Calories", some(first(summary, "calories"), (value) => `${Math.round(value)} kcal`));
  add("Training load", some(first(summary, "activityTrainingLoad"), (value) => String(Math.round(value))));
  add("Aerobic effect", some(first(summary, "aerobicTrainingEffect", "trainingEffect"), (value) => value.toFixed(1)));
  add("Anaerobic effect", some(first(summary, "anaerobicTrainingEffect"), (value) => value.toFixed(1)));
  const watts = (value: number) => `${Math.round(value)} W`;
  add("Avg power", some(first(summary, "avgPower", "averagePower"), watts));
  add("Normalised power", some(first(summary, "normPower", "normalizedPower"), watts));
  add("Max power", some(first(summary, "maxPower"), watts));
  add("Best 20 min power", some(first(summary, "max20MinPower", "maxAvgPower_1200"), watts));
  add("Cadence", some(first(summary, "averageRunningCadenceInStepsPerMinute"), (value) => `${Math.round(value)} spm`)
    ?? some(first(summary, "averageBikingCadenceInRevPerMinute"), (value) => `${Math.round(value)} rpm`)
    ?? some(first(summary, "averageSwimCadenceInStrokesPerMinute"), (value) => `${Math.round(value)} strokes/min`));
  add("Stride length", some(first(summary, "avgStrideLength"), units.stride));
  add("Pool length", some(first(summary, "poolLength"), (centimetres) => `${Number((centimetres / 100).toFixed(1))} m`));
  add("Lengths", some(first(summary, "activeLengths"), (value) => String(Math.round(value))));
  add("SWOLF", some(first(summary, "averageSwolf"), (value) => String(Math.round(value))));
  add("Strokes", some(first(summary, "strokes"), (value) => String(Math.round(value))));
  add("Strokes per length", some(first(summary, "avgStrokes"), (value) => value.toFixed(1)));
  add("Stroke distance", some(first(summary, "avgStrokeDistance"), (value) => `${value.toFixed(2)} m`));
  add("Sets", some(first(summary, "activeSets", "totalSets"), (value) => String(Math.round(value))));
  add("Reps", some(first(summary, "totalReps"), (value) => String(Math.round(value))));
  const effort = watchRpeOf(summary);
  if (effort !== null && effort > 0) add("Effort", String(effort));

  const seconds = ZONES.map((zone) => Math.max(0, num(summary, `hrTimeInZone_${zone}`) ?? 0));
  const total = seconds.reduce((sum, value) => sum + value, 0);
  const zones = total > 0 ? { total, items: ZONES.map((zone, index): DetailZone => ({
    zone, label: `Zone ${zone}`, minutes: zoneMinutes(seconds[index]!), seconds: seconds[index]!, share: Math.round((seconds[index]! / total) * 1000) / 10,
  })) } : null;

  const bests = Object.keys(summary).flatMap((key) => {
    const metres = /^fastestSplit_(\d+)$/.exec(key)?.[1];
    const time = metres ? positive(num(summary, key)) : null;
    return metres && time !== null ? [{ metres: Number(metres), label: fastestLabel(Number(metres)), value: clock(time) }] : [];
  }).sort((a, b) => a.metres - b.metres).map(({ label, value }) => ({ label, value }));

  const startedDate = new Date(startedAt);
  const format = { timezone: profile.timezone, time_format: profile.time_format ?? null, date_format: profile.date_format ?? null };
  return {
    id, title: watchLabel(sport, startedAt, rules, profile.timezone), startedAt,
    when: `${formatDate(startedDate, format, "weekday_short")} · ${formatTime(startedDate, format)}`,
    figures, zones, bests, laps: lapsOf(summary["laps"], modality, units),
  };
}

/** The laps the watch kept, as a table with the columns that at least one lap has a figure for. Null for fewer than two laps, which say no more than the figures above them. */
function lapsOf(raw: unknown, modality: GarminModality, units: ReturnType<typeof unitsOf>): DetailLaps | null {
  const laps = Array.isArray(raw) ? raw.filter(isRow) : [];
  if (laps.length < 2) return null;
  const columns: { head: string; of: (lap: Row, index: number) => string | null }[] = [
    { head: "Lap", of: (lap, index) => String(Math.round(positive(num(lap, "lapIndex")) ?? index + 1)) },
    { head: "Time", of: (lap) => some(first(lap, "duration", "movingDuration", "elapsedDuration"), clock) },
    { head: "Distance", of: (lap) => some(first(lap, "distance"), units.distance) },
    ...(modality === "run" || modality === "walk" || modality === "swim" ? [{ head: "Pace", of: (lap: Row) => some(first(lap, "averageSpeed"), units.pace) }]
      : modality === "bike" ? [{ head: "Speed", of: (lap: Row) => some(first(lap, "averageSpeed"), units.speed) }] : []),
    { head: "Heart rate", of: (lap) => some(first(lap, "averageHR"), (value) => String(Math.round(value))) },
    { head: "Power", of: (lap) => some(first(lap, "averagePower"), (value) => String(Math.round(value))) },
  ];
  const cells = laps.map((lap, index) => columns.map((column) => column.of(lap, index)));
  const kept = columns.map((column, index) => column.head === "Lap" || cells.some((row) => row[index] !== null));
  return {
    heads: columns.filter((_, index) => kept[index]).map((column) => column.head),
    rows: cells.map((row) => row.filter((_, index) => kept[index]).map((cell) => cell ?? "")),
  };
}
