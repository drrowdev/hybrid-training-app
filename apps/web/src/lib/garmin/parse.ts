/**
 * Garmin response → stored rows (ADR 0090). Pure.
 *
 * A row is kept when it carries the few fields the app filters on, and the rest of what Garmin sent
 * is kept only as numbers and short upper-case status words. The title of an activity and the name of the workout it was made from are kept as short plain text (the owner's decision of 2026-12-16);
 * notes, places, device and account identifiers and tracks are never kept, whatever the response contains. Daily health (sleep, HRV,
 * resting heart rate, stress) is not stored: the sync does not ask Garmin for it.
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

export const ACTIVITY_SUMMARY_BYTES = 60_000;
const ACTIVITY_KEYS = 160;
export const MAX_LAPS = 120;

const KEY = /^[A-Za-z][A-Za-z0-9_]{0,47}$/;
const STATUS_WORD = /^[A-Z][A-Z0-9_]{0,31}$/;
const WITHHELD = /(name|note|description|comment|latitude|longitude|location|owner|user|device|uuid|polyline|url|email|timezone|timestamp)/i;
/** Keys that end in an identifier suffix, such as `sportTypeId` or `parentPK`. */
const ID_SUFFIX = /(Id|ID|Pk|PK)$/;
const IDENTIFIERS = new Set(["activityId", "id"]);
/** The extra figures kept from an activity's detail: the athlete's own effort and feel ratings of the session and the lowest heart rate in it. */
export const DETAIL_KEYS: ReadonlySet<string> = new Set(["directWorkoutRpe", "directWorkoutFeel", "perceivedWorkoutEffort", "minHR", "trainingEffect"]);

/**
 * What is kept of an activity, by name: how long, how far, how hard the work was and the sets lifted. A list of what is allowed, not of what is not, so that a figure Garmin adds
 * later is not kept until someone has decided it is effort. The athlete's recovery is not an input to the plan, so body battery, stamina, respiration, resting and recovery heart rate,
 * hydration and metabolic estimates are not kept, and a vendor's verdict on training status or readiness is not asked for.
 */
export const ACTIVITY_FIELDS: ReadonlySet<string> = new Set([
  "duration", "movingDuration", "elapsedDuration", "distance", "calories", "lapCount", "steps", "averageSpeed", "maxSpeed", "avgGradeAdjustedSpeed",
  "elevationGain", "elevationLoss",
  "averageHR", "maxHR", "minHR", "moderateIntensityMinutes", "vigorousIntensityMinutes",
  "activityTrainingLoad", "aerobicTrainingEffect", "anaerobicTrainingEffect", "trainingEffect", "trainingStressScore", "intensityFactor",
  "avgPower", "averagePower", "maxPower", "normPower", "normalizedPower", "max20MinPower",
  "averageRunningCadenceInStepsPerMinute", "maxRunningCadenceInStepsPerMinute", "avgStrideLength", "averageBikingCadenceInRevPerMinute", "maxBikingCadenceInRevPerMinute",
  "strokes", "avgStrokes", "averageSwolf", "avgStrokeDistance", "averageSwimCadenceInStrokesPerMinute", "maxSwimCadenceInStrokesPerMinute", "activeLengths", "poolLength",
  "totalSets", "activeSets", "totalReps",
  "directWorkoutRpe", "directWorkoutFeel", "perceivedWorkoutEffort",
]);
const ACTIVITY_FIELD_PATTERN = /^(hrTimeInZone|powerTimeInZone)_\d$|^maxAvgPower_\d+$|^fastestSplit_\d+$/;
const kept = (key: string) => ACTIVITY_FIELDS.has(key) || ACTIVITY_FIELD_PATTERN.test(key);
const LAP_KEYS = [
  "lapIndex", "duration", "movingDuration", "elapsedDuration", "distance", "averageSpeed", "averageHR", "maxHR", "minHR",
  "elevationGain", "elevationLoss", "averagePower", "averageRunCadence", "averageBikeCadence", "averageSwimCadence",
  "calories", "totalNumberOfStrokes", "averageSWOLF", "noOfSplits",
] as const;
/** What names a split: the kind of work it summarises (`INTERVAL_ACTIVE`, `INTERVAL_WARMUP`, `RWD_RUN`), which Garmin gives one summary of for all its splits of that kind. */
const LAP_WORDS = ["intensityType", "splitType"] as const;
/** The longest title kept: a label for the activity and not a note on it. */
const NAME_CHARS = 80;
const WORKOUT_STEPS = 60;
const STEP_NUMBERS = ["stepIndex", "durationValue", "targetValue", "targetValueLow", "targetValueHigh"] as const;
const STEP_WORDS = ["intensity", "durationType", "targetType"] as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const round = (value: number, places = 4) => Math.round(value * 10 ** places) / 10 ** places;
const size = (value: unknown) => JSON.stringify(value).length;

interface SummariseOptions { statusWords?: boolean; nested?: boolean; maxKeys: number; allow?: ReadonlySet<string> | ((key: string) => boolean) }

function summarise(raw: unknown, options: SummariseOptions): Summary {
  const out: Summary = {};
  if (!isRecord(raw)) return out;
  let count = 0;
  const take = (key: string, value: unknown) => {
    if (count >= options.maxKeys || !KEY.test(key) || WITHHELD.test(key) || ID_SUFFIX.test(key) || IDENTIFIERS.has(key)) return;
    if (options.allow && !(typeof options.allow === "function" ? options.allow(key) : options.allow.has(key))) return;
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

/** A title as plain text: control characters and line breaks become spaces, runs of space one, cut at `NAME_CHARS` letters; null when nothing is left. */
function plainName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").replace(/\s+/g, " ").trim();
  const cut = [...text].slice(0, NAME_CHARS).join("").trim();
  return cut === "" ? null : cut;
}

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
  const options = { maxKeys: ACTIVITY_KEYS - 1, allow: kept };
  const summary = summarise(raw, options);
  for (const [key, value] of Object.entries(summarise(raw.summaryDTO, options))) {
    if (Object.keys(summary).length >= ACTIVITY_KEYS - 1) break;
    if (!(key in summary)) summary[key] = value;
  }
  // The title has the one key the others leave.
  const name = plainName(raw.activityName);
  if (name) summary["activityName"] = name;
  return {
    garminActivityId: id,
    startedAt,
    sport: parseSport(raw),
    durationS: duration === null ? null : Math.round(duration),
    distanceM: distance === null ? null : round(distance, 1),
    summary,
  };
}

export interface ActivityDetail { laps: Summary[]; extra: Summary; name?: string }

/**
 * What an activity's detail adds to its list entry: the split summaries Garmin returns as `splitSummaries`
 * (or `lapDTOs`), one for each kind of split with the number of splits it covers and not one for each lap, a short list of figures from its `summaryDTO`, and its title. Empty when Garmin sent none.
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
    }
    for (const key of LAP_WORDS) {
      const value = lap[key];
      if (typeof value === "string" && STATUS_WORD.test(value)) picked[key] = value;
    }
    if (Object.keys(picked).length > 0) laps.push(picked);
  }
  const extra = isRecord(raw) ? summarise(raw.summaryDTO, { maxKeys: DETAIL_KEYS.size, allow: DETAIL_KEYS }) : {};
  const name = isRecord(raw) ? plainName(raw.activityName) : null;
  return { laps, extra, ...(name ? { name } : {}) };
}

/**
 * The workout an activity was made from, when it was started from one (what Runna sends to Garmin Connect for a run): its name, its sport and its steps, each step with the role Garmin gives it
 * (`WARMUP`, `ACTIVE`, `RECOVERY`, `COOLDOWN`), what ends it, and what it aims at. A repeat is a step with `REPEAT_UNTIL_STEPS_CMPLT`: its `durationValue` is the step it goes back to and its `targetValue` the number of repeats.
 * The names and notes of the steps are not kept. Null when Garmin returns no workout; the first when it returns several.
 */
export function parseActivityWorkouts(raw: unknown): Summary | null {
  const list = Array.isArray(raw) ? raw : isRecord(raw) && Array.isArray(raw.workouts) ? raw.workouts : [];
  for (const item of list) {
    if (!isRecord(item)) continue;
    const name = plainName(item.workoutName);
    const steps: Summary[] = [];
    for (const step of Array.isArray(item.steps) ? item.steps.slice(0, WORKOUT_STEPS) : []) {
      if (!isRecord(step)) continue;
      const picked: Summary = {};
      for (const key of STEP_NUMBERS) {
        const value = step[key];
        if (typeof value === "number" && Number.isFinite(value)) picked[key] = round(value, 2);
      }
      for (const key of STEP_WORDS) {
        const value = step[key];
        if (typeof value === "string" && STATUS_WORD.test(value)) picked[key] = value;
      }
      if (Object.keys(picked).length > 0) steps.push(picked);
    }
    if (name === null && steps.length === 0) continue;
    const sport = typeof item.sport === "string" && STATUS_WORD.test(item.sport) ? item.sport : null;
    return { ...(name ? { name } : {}), ...(sport ? { sport } : {}), ...(steps.length > 0 ? { steps } : {}) };
  }
  return null;
}

/** Adds the detail to a summary only while the whole stays within the table's size bound. The title the list gave stands; the detail's is used for a row that has none. */
export function withDetail(row: ActivityRow, detail: ActivityDetail): ActivityRow {
  const summary: Summary = {
    ...row.summary, ...detail.extra, ...(detail.laps.length > 0 ? { laps: detail.laps } : {}),
    ...(row.summary["activityName"] === undefined && detail.name ? { activityName: detail.name } : {}),
  };
  return size(summary) <= ACTIVITY_SUMMARY_BYTES ? { ...row, summary } : row;
}

/**
 * Marks that the activity's workout was asked for, so that it is not asked for again, and adds the workout when Garmin gave one. The mark is kept whether or not there was a workout: most activities were not made from one.
 */
export function withWorkout(row: ActivityRow, workout: Summary | null): ActivityRow {
  const summary: Summary = { ...row.summary, workoutRead: 1, ...(workout ? { workout } : {}) };
  if (size(summary) <= ACTIVITY_SUMMARY_BYTES) return { ...row, summary };
  const marked: Summary = { ...row.summary, workoutRead: 1 };
  return size(marked) <= ACTIVITY_SUMMARY_BYTES ? { ...row, summary: marked } : row;
}
