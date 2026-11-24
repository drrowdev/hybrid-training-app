import type { EventKind, EventPriority } from "./events";
import { MODALITIES } from "./progression-eval";
import type { Skeleton } from "./progression-skeleton";

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);

/** Something the athlete tells the coach that changes what it plans for. */
export type Tell =
  | { kind: "add-event"; name: string; date: string; eventKind?: EventKind; priority?: EventPriority; distanceKm?: number; expectedHours?: number; target?: string }
  | { kind: "remove-event"; date: string }
  | { kind: "weekly-hours"; hours: number }
  | { kind: "note"; text: string };

/** A tell the coach cannot take, with what to say to the athlete. */
export class TellError extends Error {}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const WEEKLY_HOURS_RANGE = { min: 3, max: 40 } as const;
const EVENT_KINDS: readonly EventKind[] = ["general", "hyrox", "ride"];
const PRIORITIES: readonly EventPriority[] = ["A", "B", "C"];

const positive = (value: number | undefined, what: string): number | undefined => {
  if (value === undefined) return undefined;
  if (!Number.isFinite(value) || value <= 0) throw new TellError(`${what} must be more than zero.`);
  return value;
};

/**
 * What the athlete's record says once they have told the coach this. A new thing is reported, dated, and replaces what it contradicts: an event
 * on the same date, the hours a week. Pure: the intake given is not changed.
 */
export function applyTell(intake: Row, tell: Tell, today: string): Row {
  const next = structuredClone(intake) as Row;
  const goals: Row = isRow(next["goals"]) ? next["goals"] : {};
  next["goals"] = goals;
  const events: Row[] = (Array.isArray(goals["events"]) ? goals["events"] : []).filter(isRow);
  const stamp = { provenance: "reported", reportedOn: today };

  if (tell.kind === "add-event") {
    const name = tell.name.trim();
    if (name === "") throw new TellError("The event needs a name.");
    if (!DATE.test(tell.date)) throw new TellError("The event needs a date, as YYYY-MM-DD.");
    if (tell.date < today) throw new TellError(`${tell.date} has passed.`);
    if (tell.eventKind !== undefined && !EVENT_KINDS.includes(tell.eventKind)) throw new TellError(`An event is one of ${EVENT_KINDS.join(", ")}.`);
    if (tell.priority !== undefined && !PRIORITIES.includes(tell.priority)) throw new TellError(`A priority is one of ${PRIORITIES.join(", ")}.`);
    const distanceKm = positive(tell.distanceKm, "The distance");
    const expectedHours = positive(tell.expectedHours, "The time");
    const entry: Row = {
      name, date: tell.date,
      ...(tell.eventKind ? { kind: tell.eventKind } : {}), ...(tell.priority ? { priority: tell.priority } : {}),
      ...(distanceKm ? { distanceKm } : {}), ...(expectedHours ? { expectedHours } : {}), ...(tell.target?.trim() ? { target: tell.target.trim() } : {}),
      ...stamp,
    };
    goals["events"] = [...events.filter((event) => event["date"] !== tell.date), entry].sort((a, b) => String(a["date"]).localeCompare(String(b["date"])));
  } else if (tell.kind === "remove-event") {
    if (!events.some((event) => event["date"] === tell.date)) throw new TellError(`There is no event on ${tell.date}.`);
    goals["events"] = events.filter((event) => event["date"] !== tell.date);
  } else if (tell.kind === "weekly-hours") {
    if (!Number.isFinite(tell.hours) || tell.hours < WEEKLY_HOURS_RANGE.min || tell.hours > WEEKLY_HOURS_RANGE.max) throw new TellError(`Hours a week are between ${WEEKLY_HOURS_RANGE.min} and ${WEEKLY_HOURS_RANGE.max}.`);
    next["availability"] = { ...(isRow(next["availability"]) ? next["availability"] : {}), maxWeeklyMinutes: Math.round(tell.hours * 60), ...stamp };
  } else {
    const text = tell.text.trim();
    if (text === "") throw new TellError("The note is empty.");
    goals["constraints"] = [...(Array.isArray(goals["constraints"]) ? goals["constraints"] : []), { text, ...stamp }];
  }
  return next;
}

export type WeekShift = { weekStart: string; before: number; after: number };
export type WeekTotal = { weekStart: string; total: number };
export type SkeletonChange = {
  lastDay: { before: string; after: string };
  peak: { before: WeekTotal; after: WeekTotal };
  /** The weeks that start a plan again from here, as they are now and as they would be. */
  firstWeeks: WeekShift[];
  /** The share the first week changes by, rounded to a whole percent: how much of what the athlete is about to do is different. */
  firstWeekShare: number;
  modalityPeaks: Record<string, { before: number; after: number }>;
  longestLongRide: { before: number; after: number };
  /** Weeks that exist in both and differ by at least this many minutes. */
  changedWeeks: number;
};

/** Weeks of a total at least this different are changed. */
export const CHANGED_WEEK_MINUTES = 15;
const FIRST_WEEKS = 4;

const peakOf = (skeleton: Skeleton): WeekTotal => {
  const week = skeleton.weeks.reduce((best, entry) => (entry.total > best.total ? entry : best), skeleton.weeks[0]!);
  return { weekStart: week.weekStart, total: week.total };
};

/** What changes in a skeleton when the athlete tells the coach something: the numbers, not the story. */
export function compareSkeletons(before: Skeleton, after: Skeleton): SkeletonChange {
  const prior = new Map(before.weeks.map((week) => [week.weekStart, week]));
  const firstWeeks = after.weeks.slice(0, FIRST_WEEKS).map((week) => ({ weekStart: week.weekStart, before: prior.get(week.weekStart)?.total ?? 0, after: week.total }));
  const first = firstWeeks[0];
  return {
    lastDay: { before: before.phases.at(-1)?.endDate ?? "", after: after.phases.at(-1)?.endDate ?? "" },
    peak: { before: peakOf(before), after: peakOf(after) },
    firstWeeks,
    firstWeekShare: first && first.before > 0 ? Math.round(((first.after - first.before) / first.before) * 100) : 0,
    modalityPeaks: Object.fromEntries(MODALITIES.map((key) => [key, { before: Math.max(0, ...before.weeks.map((week) => week.minutes[key])), after: Math.max(0, ...after.weeks.map((week) => week.minutes[key])) }])),
    longestLongRide: { before: Math.max(0, ...before.weeks.map((week) => week.longRide ?? 0)), after: Math.max(0, ...after.weeks.map((week) => week.longRide ?? 0)) },
    changedWeeks: after.weeks.filter((week) => { const was = prior.get(week.weekStart); return was !== undefined && (Math.abs(was.total - week.total) >= CHANGED_WEEK_MINUTES || was.kind !== week.kind); }).length,
  };
}

/** The first week shifting by more than this share is said aloud before a change of plan is accepted. */
export const FIRST_WEEK_WARN_SHARE = 10;

/** What the athlete should be told before accepting a change: the part of it that reaches the week they are in. */
export function warningsOf(change: SkeletonChange): string[] {
  const warnings: string[] = [];
  if (Math.abs(change.firstWeekShare) > FIRST_WEEK_WARN_SHARE) warnings.push(`The first week changes by ${change.firstWeekShare > 0 ? "+" : ""}${change.firstWeekShare}%.`);
  return warnings;
}
