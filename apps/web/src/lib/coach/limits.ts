import { addDaysISO, isISODate } from "@hta/domain";
import type { Day, Modality } from "./plan-eval";
import { DAYS } from "./plan-eval";
import type { Trigger } from "./triggers";

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const reported = (entry: Row) => entry["provenance"] === "reported";
const live = (entry: Row, today: string) => entry["until"] === undefined || (typeof entry["until"] === "string" && entry["until"] >= today);

const MODALITY_NAMES: readonly string[] = ["strength", "run", "hyrox", "swim", "mobility", "bike"];

/** The longest a session of a kind may be, on the days it applies to (every day when none are named): what the athlete has told the coach they can spend. */
export type SessionLimit = { modality: Modality; maxMinutes: number; days?: Day[]; from?: string; until?: string };

/** The session limits the athlete has told the coach that are still in force, from `sessionLimits`. */
export function sessionLimitsFromIntake(intake: Row, today: string): SessionLimit[] {
  const out: SessionLimit[] = [];
  for (const entry of Array.isArray(intake["sessionLimits"]) ? intake["sessionLimits"] : []) {
    if (!isRow(entry) || !reported(entry) || !live(entry, today)) continue;
    const minutes = entry["maxMinutes"];
    if (!MODALITY_NAMES.includes(entry["modality"] as string) || typeof minutes !== "number" || !(minutes > 0)) continue;
    const { from, until } = entry;
    if ((from !== undefined && (typeof from !== "string" || !isISODate(from))) ||
      (until !== undefined && (typeof until !== "string" || !isISODate(until))) || (from && until && from > until)) continue;
    const days = Array.isArray(entry["days"]) ? DAYS.filter((day) => (entry["days"] as unknown[]).includes(day)) : [];
    out.push({ modality: entry["modality"] as Modality, maxMinutes: minutes, ...(days.length > 0 && days.length < 7 ? { days } : {}),
      ...(from && { from }), ...(until && { until }) });
  }
  return out;
}

/** Without a calendar date (e.g. the season-wide ride cap), only permanent limits apply. */
export function limitOn(limits: readonly SessionLimit[], modality: Modality, day: Day, date?: string): number | null {
  const applying = limits.filter((limit) => limit.modality === modality && (limit.days === undefined || limit.days.includes(day))
    && (!limit.from || (date !== undefined && date >= limit.from))
    && (!limit.until || (date !== undefined && date <= limit.until))).map((limit) => limit.maxMinutes);
  return applying.length > 0 ? Math.min(...applying) : null;
}

/**
 * The longest a single ride can be: the most any day allows, or null when some day has no limit, since the long ride then goes on that day.
 */
export function longRideCap(limits: readonly SessionLimit[]): number | null {
  const per = DAYS.map((day) => limitOn(limits, "bike", day));
  return per.every((value): value is number => value !== null) ? Math.max(...per) : null;
}

/**
 * Movements and kinds of work the athlete has said they cannot do or will not do, from `avoid`, as limitations the coach and the checks already
 * respect: a movement it must not prescribe, whatever the reason, until the date they gave if any.
 */
/** How far ahead of today a limitation that has not started yet is already respected: the weeks a plan writes in detail. */
export const AVOID_HORIZON_DAYS = 28;

export function avoidFromIntake(intake: Row, today: string): (Trigger & { from?: string; until?: string })[] {
  const out: (Trigger & { from?: string; until?: string })[] = [];
  const horizon = addDaysISO(today, AVOID_HORIZON_DAYS);
  for (const entry of Array.isArray(intake["avoid"]) ? intake["avoid"] : []) {
    if (!isRow(entry) || !reported(entry) || !live(entry, today) || typeof entry["label"] !== "string") continue;
    if (typeof entry["from"] === "string" && entry["from"] > horizon) continue;
    const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);
    const slugs = strings(entry["slugs"]);
    const patterns = strings(entry["patterns"]);
    if (slugs.length + patterns.length === 0) continue;
    out.push({ label: entry["label"], ...(slugs.length > 0 ? { slugs } : {}), ...(patterns.length > 0 ? { patterns } : {}), ...(typeof entry["from"] === "string" ? { from: entry["from"] } : {}), ...(typeof entry["until"] === "string" ? { until: entry["until"] } : {}) });
  }
  return out;
}

/** Whether the athlete has said, after `day`, that they cannot do something, and it still holds. */
export function avoidedAfter(intake: Row, today: string, day: string): boolean {
  return (Array.isArray(intake["avoid"]) ? intake["avoid"] : []).some((entry) =>
    isRow(entry) && reported(entry) && live(entry, today) && typeof entry["reportedOn"] === "string" && entry["reportedOn"] > day);
}

/** The dates an avoided movement holds between, in words, for the plain record the coach reads. */
export function describeAbsence(entry: Unavailable): string {
  return `${entry.modality ?? "any training"} from ${entry.from} until ${entry.until}`;
}

export function describeWindow(entry: { from?: unknown; until?: unknown }, day = (date: string) => date): string {
  return `${typeof entry.from === "string" ? ` from ${day(entry.from)}` : ""}${typeof entry.until === "string" ? ` until ${day(entry.until)}` : ""}`;
}

/**
 * Dates on which the athlete cannot do a kind of training, or any: a class that is cancelled, a pool that is closed, a trip. What falls in them is not
 * moved to another day or another kind of training.
 */
export type Unavailable = { modality?: Modality; from: string; until: string };

/** The absences the athlete has told the coach of that have not ended, from `unavailable`. */
export function unavailableFromIntake(intake: Row, today: string): Unavailable[] {
  const out: Unavailable[] = [];
  for (const entry of Array.isArray(intake["unavailable"]) ? intake["unavailable"] : []) {
    if (!isRow(entry) || !reported(entry) || typeof entry["from"] !== "string" || typeof entry["until"] !== "string" || entry["until"] < today || entry["from"] > entry["until"]) continue;
    const modality = entry["modality"];
    if (modality !== undefined && !MODALITY_NAMES.includes(modality as string)) continue;
    out.push({ ...(modality !== undefined ? { modality: modality as Modality } : {}), from: entry["from"], until: entry["until"] });
  }
  return out;
}

/** Whether the athlete cannot do a kind of training on a date. */
export function unavailableOn(unavailable: readonly Unavailable[], modality: Modality, date: string): boolean {
  return unavailable.some((entry) => (entry.modality === undefined || entry.modality === modality) && entry.from <= date && date <= entry.until);
}

/** Whether the athlete cannot do some kind of training on at least one day of the week starting here. */
export const absentWeek = (unavailable: readonly Unavailable[], weekStart: string): boolean =>
  unavailable.some((entry) => entry.from <= addDaysISO(weekStart, 6) && weekStart <= entry.until);

/** The share of a week's seven days on which the athlete cannot do a kind of training. */
export function unavailableShare(unavailable: readonly Unavailable[], modality: Modality, weekStart: string): number {
  let days = 0;
  for (let index = 0; index < 7; index++) if (unavailableOn(unavailable, modality, addDaysISO(weekStart, index))) days++;
  return days / 7;
}

/** What an athlete's statements of this kind are, in words, for the plain record the coach reads. */
export function describeLimit(limit: SessionLimit): string {
  const days = limit.days ? ` on ${limit.days.join(", ")}` : "";
  return `a ${limit.modality} session of at most ${limit.maxMinutes} minutes${days}${describeWindow(limit)}`;
}
