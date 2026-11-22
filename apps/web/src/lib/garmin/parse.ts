/**
 * Garmin response → stored rows (ADR 0090). Pure.
 *
 * A row is kept when it carries the few fields the app filters on, and the rest of what Garmin sent
 * is kept only as numbers and short upper-case status words; flags, names, notes, places, device and
 * account identifiers and tracks are never kept, whatever the response contains. Sleep is further
 * limited to the figures the coach reads, because Garmin's sleep response carries account fields.
 */

export type SummaryValue = number | string;
export interface Summary { [key: string]: SummaryValue | Summary | Summary[] }

export interface ActivityRow {
  garminActivityId: number;
  startedAt: string;
  sport: string;
  durationS: number | null;
  distanceM: number | null;
  summary: Summary;
}

export type DailyKind = "sleep" | "hrv" | "stress" | "daily";
export interface DailyEntry { day: string; values: Summary }
export interface DailyRow { day: string; summary: Summary }

export const ACTIVITY_SUMMARY_BYTES = 60_000;
export const DAILY_SUMMARY_BYTES = 15_000;
const ACTIVITY_KEYS = 160;
const DAILY_KEYS = 80;
const MAX_LAPS = 120;

const KEY = /^[A-Za-z][A-Za-z0-9_]{0,47}$/;
const STATUS_WORD = /^[A-Z][A-Z0-9_]{0,31}$/;
const WITHHELD = /(name|note|description|comment|latitude|longitude|location|owner|user|device|uuid|polyline|url|email|timezone|timestamp)/i;
/** Keys that end in an identifier suffix, such as `sportTypeId` or `parentPK`. */
const ID_SUFFIX = /(Id|ID|Pk|PK)$/;
const IDENTIFIERS = new Set(["activityId", "id"]);
/** The sleep figures kept; everything else Garmin sends in its sleep response is dropped. */
export const SLEEP_KEYS: ReadonlySet<string> = new Set([
  "sleepTimeSeconds", "deepSleepSeconds", "lightSleepSeconds", "remSleepSeconds", "awakeSleepSeconds", "napTimeSeconds",
  "awakeCount", "avgHeartRate", "restingHeartRate", "avgSleepStress", "averageSpO2Value", "lowestSpO2Value",
  "averageRespirationValue", "lowestRespirationValue", "highestRespirationValue", "breathingDisruptionSeverity",
  "sleepScoreFeedback", "sleepScoreInsight",
]);
/** The figures kept from the V2 daily summary, which Garmin is the only source of resting heart rate in. */
export const DAILY_SUMMARY_KEYS: ReadonlySet<string> = new Set([
  "heartRate_restingValue", "heartRate_minValue", "heartRate_maxValue", "respiration_avgValue",
]);
/** The extra figures kept from an activity's detail: the watch's own effort and feel ratings and a few others. */
export const DETAIL_KEYS: ReadonlySet<string> = new Set([
  "directWorkoutRpe", "directWorkoutFeel", "perceivedWorkoutEffort", "minHR", "trainingEffect", "recoveryHeartRate",
  "beginPotentialStamina", "endPotentialStamina", "minAvailableStamina",
]);
const LAP_KEYS = [
  "lapIndex", "duration", "movingDuration", "elapsedDuration", "distance", "averageSpeed", "averageHR", "maxHR", "minHR",
  "elevationGain", "elevationLoss", "averagePower", "averageRunCadence", "averageBikeCadence", "averageSwimCadence",
  "calories", "totalNumberOfStrokes", "averageSWOLF", "intensityType",
] as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const round = (value: number, places = 4) => Math.round(value * 10 ** places) / 10 ** places;
const size = (value: unknown) => JSON.stringify(value).length;

interface SummariseOptions { statusWords?: boolean; nested?: boolean; maxKeys: number; allow?: ReadonlySet<string> }

function summarise(raw: unknown, options: SummariseOptions): Summary {
  const out: Summary = {};
  if (!isRecord(raw)) return out;
  let count = 0;
  const take = (key: string, value: unknown) => {
    if (count >= options.maxKeys || !KEY.test(key) || WITHHELD.test(key) || ID_SUFFIX.test(key) || IDENTIFIERS.has(key)) return;
    if (options.allow && !options.allow.has(key)) return;
    if (typeof value === "number" && Number.isFinite(value)) out[key] = round(value);
    else if (options.statusWords && typeof value === "string" && STATUS_WORD.test(value)) out[key] = value;
    else return;
    count++;
  };
  for (const [key, value] of Object.entries(raw)) {
    if (options.nested && isRecord(value)) {
      if (WITHHELD.test(key)) continue;
      for (const [inner, innerValue] of Object.entries(value)) take(`${key}_${inner}`, innerValue);
    } else take(key, value);
  }
  return out;
}

const nonNegative = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;

function parseStart(raw: Record<string, unknown>): string | null {
  const gmt = raw.startTimeGMT;
  if (typeof gmt === "string") {
    const text = gmt.trim().replace(" ", "T");
    const parsed = Date.parse(/(Z|[+-]\d\d:?\d\d)$/.test(text) ? text : `${text}Z`);
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  }
  const begin = raw.beginTimestamp;
  if (typeof begin === "number" && Number.isFinite(begin) && begin > 0) return new Date(begin).toISOString();
  return null;
}

function parseSport(raw: Record<string, unknown>): string {
  const type = raw.activityType ?? raw.activityTypeDTO;
  const key = isRecord(type) ? type.typeKey : type;
  const clean = typeof key === "string" ? key.toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 64) : "";
  return clean || "unknown";
}

export function parseActivity(raw: unknown): ActivityRow | null {
  if (!isRecord(raw)) return null;
  const id = typeof raw.activityId === "string" && /^\d+$/.test(raw.activityId) ? Number(raw.activityId) : raw.activityId;
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0) return null;
  const startedAt = parseStart(raw);
  if (!startedAt) return null;
  const duration = nonNegative(raw.duration);
  const distance = nonNegative(raw.distance);
  const options = { maxKeys: ACTIVITY_KEYS };
  const summary = summarise(raw, options);
  for (const [key, value] of Object.entries(summarise(raw.summaryDTO, options))) {
    if (Object.keys(summary).length >= ACTIVITY_KEYS) break;
    if (!(key in summary)) summary[key] = value;
  }
  return {
    garminActivityId: id,
    startedAt,
    sport: parseSport(raw),
    durationS: duration === null ? null : Math.round(duration),
    distanceM: distance === null ? null : round(distance, 1),
    summary,
  };
}

export interface ActivityDetail { laps: Summary[]; extra: Summary }

/**
 * What an activity's detail adds to its list entry: the splits Garmin returns as `splitSummaries`
 * (or `lapDTOs`), and a short list of figures from its `summaryDTO`. Empty when Garmin sent neither.
 */
export function parseActivityDetail(raw: unknown): ActivityDetail {
  const source = isRecord(raw) ? raw.splitSummaries ?? raw.lapDTOs ?? raw.laps : raw;
  const laps: Summary[] = [];
  for (const lap of Array.isArray(source) ? source.slice(0, MAX_LAPS) : []) {
    if (!isRecord(lap)) continue;
    const picked: Summary = {};
    for (const key of LAP_KEYS) {
      const value = lap[key];
      if (typeof value === "number" && Number.isFinite(value)) picked[key] = round(value, 2);
      else if (key === "intensityType" && typeof value === "string" && STATUS_WORD.test(value)) picked[key] = value;
    }
    if (Object.keys(picked).length > 0) laps.push(picked);
  }
  const extra = isRecord(raw) ? summarise(raw.summaryDTO, { maxKeys: DETAIL_KEYS.size, allow: DETAIL_KEYS }) : {};
  return { laps, extra };
}

/** Adds the detail to a summary only while the whole stays within the table's size bound. */
export function withDetail(row: ActivityRow, detail: ActivityDetail): ActivityRow {
  const summary: Summary = { ...row.summary, ...detail.extra, ...(detail.laps.length > 0 ? { laps: detail.laps } : {}) };
  return size(summary) <= ACTIVITY_SUMMARY_BYTES ? { ...row, summary } : row;
}

function entriesOf(body: unknown): Record<string, unknown>[] {
  const list = Array.isArray(body)
    ? body
    : isRecord(body) ? Object.values(body).find((value) => Array.isArray(value) && value.some(isRecord)) : undefined;
  return Array.isArray(list) ? list.filter(isRecord) : [];
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** One value set per calendar day from a sleep, HRV or stress response; `allow` limits which fields are kept. */
export function parseDailyEntries(body: unknown, allow?: ReadonlySet<string>): DailyEntry[] {
  const options = { statusWords: true, nested: true, maxKeys: DAILY_KEYS, allow };
  const out: DailyEntry[] = [];
  for (const entry of entriesOf(body)) {
    const inner = isRecord(entry.dailySleepDTO) ? entry.dailySleepDTO : entry;
    const day = [inner.calendarDate, entry.calendarDate].find((value) => typeof value === "string" && DAY.test(value));
    if (typeof day !== "string") continue;
    const outer = Object.fromEntries(Object.entries(entry).filter(([key]) => key !== "dailySleepDTO"));
    const values = { ...summarise(outer, options), ...(inner === entry ? {} : summarise(inner, options)) };
    if (Object.keys(values).length > 0) out.push({ day, values });
  }
  return out;
}

/** Joins the per-source entries into one summary per day, leaving out a source that would overflow it. */
export function mergeDaily(parts: ReadonlyArray<{ kind: DailyKind; entries: DailyEntry[] }>): DailyRow[] {
  const days = new Map<string, Summary>();
  for (const { kind, entries } of parts) {
    for (const { day, values } of entries) {
      const next = { ...days.get(day), [kind]: values };
      if (size(next) <= DAILY_SUMMARY_BYTES) days.set(day, next);
    }
  }
  return [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, summary]) => ({ day, summary }));
}
