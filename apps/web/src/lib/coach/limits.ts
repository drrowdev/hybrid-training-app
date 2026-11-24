import { addDaysISO } from "@hta/domain";
import type { Day, Modality } from "./plan-eval";
import { DAYS } from "./plan-eval";
import type { Trigger } from "./triggers";

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const reported = (entry: Row) => entry["provenance"] === "reported";
const live = (entry: Row, today: string) => entry["until"] === undefined || (typeof entry["until"] === "string" && entry["until"] >= today);

const MODALITY_NAMES: readonly string[] = ["strength", "run", "hyrox", "swim", "mobility", "bike"];

/** The longest a session of a kind may be, on the days it applies to (every day when none are named): what the athlete has told the coach they can spend. */
export type SessionLimit = { modality: Modality; maxMinutes: number; days?: Day[] };

/** The session limits the athlete has told the coach that are still in force, from `sessionLimits`. */
export function sessionLimitsFromIntake(intake: Row, today: string): SessionLimit[] {
  const out: SessionLimit[] = [];
  for (const entry of Array.isArray(intake["sessionLimits"]) ? intake["sessionLimits"] : []) {
    if (!isRow(entry) || !reported(entry) || !live(entry, today)) continue;
    const minutes = entry["maxMinutes"];
    if (!MODALITY_NAMES.includes(entry["modality"] as string) || typeof minutes !== "number" || !(minutes > 0)) continue;
    const days = Array.isArray(entry["days"]) ? DAYS.filter((day) => (entry["days"] as unknown[]).includes(day)) : [];
    out.push({ modality: entry["modality"] as Modality, maxMinutes: minutes, ...(days.length > 0 && days.length < 7 ? { days } : {}) });
  }
  return out;
}

/** The limit on a session of a kind on a day: the tightest of those that apply, or null when none does. */
export function limitOn(limits: readonly SessionLimit[], modality: Modality, day: Day): number | null {
  const applying = limits.filter((limit) => limit.modality === modality && (limit.days === undefined || limit.days.includes(day))).map((limit) => limit.maxMinutes);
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

/** The dates an avoided movement holds between, in words, for the plain record the coach reads. */
export function describeWindow(entry: { from?: unknown; until?: unknown }): string {
  return `${typeof entry.from === "string" ? ` from ${entry.from}` : ""}${typeof entry.until === "string" ? ` until ${entry.until}` : ""}`;
}

/** What an athlete's statements of this kind are, in words, for the plain record the coach reads. */
export function describeLimit(limit: SessionLimit): string {
  const days = limit.days ? ` on ${limit.days.join(", ")}` : "";
  return `a ${limit.modality} session of at most ${limit.maxMinutes} minutes${days}`;
}
