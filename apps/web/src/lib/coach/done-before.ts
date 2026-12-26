import type { Modality } from "./plan-eval";
import { MODALITIES } from "./progression-eval";
import { isLoadedStationSlug } from "../cardio/loaded-station";

/** Consecutive sets of a movement that were the same, `n` of them: the reps, the load in kilograms and the seconds each had, when it had them. */
export type DoneSet = { reps?: number; kg?: number; seconds?: number; n?: number; rpe?: number; metres?: number };
export type DoneExercise = { slug: string; sets: DoneSet[] };
/** The clock used for a pace can differ from the timer used for weekly load. Older records don't say which. */
export type DoneCardio = { distanceM?: number; seconds?: number; timeBasis?: "moving" | "recorded"; avgHr?: number };
/** What the athlete's record holds of a session they did: the exercises with their sets, or the figures of a cardio session. */
export type DoneDetail = { exercises?: DoneExercise[]; cardio?: DoneCardio; unverifiedStations?: string[] };

/** One session of the athlete's record, by the plan's own kinds of training: its kind, its minutes and, when the record holds it, what was done in it. */
export type DoneSession = { modality: Modality; minutes: number; detail?: DoneDetail };

/**
 * What the athlete had done on the days of a week that were already gone when its layout was made, each session on its own. A layout made from the middle of a week has nothing on those days, and
 * this is kept with it so that the card draws them as what happened: `from` is the first day the layout covers.
 */
export type DoneBefore = { from: string; days: { date: string; sessions: DoneSession[] }[] };

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const SLUG = /^[a-z0-9][a-z0-9_-]{0,79}$/i;
const MAX_SESSIONS_A_DAY = 8;
const MAX_EXERCISES = 14;
const MAX_SET_GROUPS = 12;
/** What the row of a layout can spare for what was done: with more than this the minutes are kept and what was done in each session is not. */
export const MAX_DONE_BYTES = 9_000;

/** What was done before the layout began, for a layout made after the week began; nothing for one made before it. */
export function doneBeforeOf(soFar: readonly { date: string; sessions: readonly DoneSession[] }[], weekStart: string, today: string): DoneBefore | undefined {
  if (!(today > weekStart)) return undefined;
  const days = (detailed: boolean) => soFar.map(({ date, sessions }) => ({ date, sessions: sessions.map(({ modality, minutes, detail }) => ({ modality, minutes, ...(detailed && detail ? { detail } : {}) })) }));
  const whole: DoneBefore = { from: today, days: days(true) };
  return JSON.stringify(whole).length <= MAX_DONE_BYTES ? whole : { from: today, days: days(false) };
}

const whole = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.round(value) : null);
const positive = (value: unknown, max: number): number | null => (typeof value === "number" && Number.isFinite(value) && value > 0 && value <= max ? Math.round(value * 100) / 100 : null);
const count = (value: unknown, max: number): number | null => (typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= max ? value : null);
const isRow = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function readSet(value: unknown, slug: string): DoneSet | null {
  if (!isRow(value)) return null;
  const reps = count(value["reps"], 999);
  const kg = positive(value["kg"], 1000);
  const seconds = positive(value["seconds"], 36_000);
  const metres = positive(value["metres"], 100_000);
  const n = count(value["n"], 99);
  if (reps === null && seconds === null && metres === null && !(kg !== null && isLoadedStationSlug(slug))) return null;
  return { ...(reps !== null ? { reps } : {}), ...(kg !== null ? { kg } : {}), ...(seconds !== null ? { seconds } : {}),
    ...(metres !== null ? { metres } : {}), ...(n !== null && n > 1 ? { n } : {}) };
}

function readDetail(value: unknown): DoneDetail | undefined {
  if (!isRow(value)) return undefined;
  const exercises = Array.isArray(value["exercises"]) ? value["exercises"].flatMap((entry): DoneExercise[] => {
    if (!isRow(entry) || typeof entry["slug"] !== "string" || !SLUG.test(entry["slug"]) || !Array.isArray(entry["sets"])) return [];
    const slug = entry.slug;
    const sets = entry["sets"].flatMap((set): DoneSet[] => { const read = readSet(set, slug); return read ? [read] : []; }).slice(0, MAX_SET_GROUPS);
    return sets.length > 0 ? [{ slug: entry["slug"], sets }] : [];
  }).slice(0, MAX_EXERCISES) : [];
  const cardio = isRow(value["cardio"]) ? value["cardio"] : null;
  const distanceM = cardio ? positive(cardio["distanceM"], 1_000_000) : null;
  const seconds = cardio ? positive(cardio["seconds"], 86_400) : null;
  const avgHr = cardio ? count(typeof cardio["avgHr"] === "number" ? Math.round(cardio["avgHr"]) : null, 250) : null;
  const read: DoneCardio = { ...(distanceM !== null ? { distanceM } : {}), ...(seconds !== null ? { seconds } : {}), ...(avgHr !== null && avgHr >= 30 ? { avgHr } : {}) };
  if (seconds !== null && (cardio?.timeBasis === "moving" || cardio?.timeBasis === "recorded")) read.timeBasis = cardio.timeBasis;
  const unverifiedStations = Array.isArray(value.unverifiedStations) ? value.unverifiedStations.filter((slug): slug is string =>
    typeof slug === "string" && SLUG.test(slug)).slice(0, MAX_EXERCISES) : [];
  const out: DoneDetail = { ...(exercises.length > 0 ? { exercises } : {}), ...(Object.keys(read).length > 0 ? { cardio: read } : {}),
    ...(unverifiedStations.length && { unverifiedStations }) };
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * What was kept read back: the days and sessions that are well formed, and nothing when it is not what was kept. A layout kept when the day was one figure for each kind (`did`) reads as one session of each kind.
 */
export function readDoneBefore(value: unknown): DoneBefore | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const { from, days } = value as Record<string, unknown>;
  if (typeof from !== "string" || !YMD.test(from) || !Array.isArray(days)) return undefined;
  const read = days.flatMap((entry): DoneBefore["days"] => {
    if (typeof entry !== "object" || entry === null) return [];
    const { date, sessions, did } = entry as Record<string, unknown>;
    if (typeof date !== "string" || !YMD.test(date) || date >= from) return [];
    let kept: DoneSession[];
    if (Array.isArray(sessions)) {
      kept = sessions.flatMap((session): DoneSession[] => {
        if (typeof session !== "object" || session === null) return [];
        const { modality, minutes, detail } = session as Record<string, unknown>;
        const read = whole(minutes);
        if (!MODALITIES.includes(modality as Modality) || read === null) return [];
        const detailed = readDetail(detail);
        return [{ modality: modality as Modality, minutes: read, ...(detailed ? { detail: detailed } : {}) }];
      });
    } else if (typeof did === "object" && did !== null) {
      kept = MODALITIES.flatMap((modality) => {
        const read = whole((did as Record<string, unknown>)[modality]);
        return read !== null ? [{ modality, minutes: read }] : [];
      });
    } else return [];
    return kept.length > 0 ? [{ date, sessions: kept.slice(0, MAX_SESSIONS_A_DAY) }] : [];
  });
  return { from, days: read.slice(0, 7) };
}
