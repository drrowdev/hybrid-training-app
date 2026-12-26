import { addDaysToYmd, ymdToUtc } from "../dates";
import { localDate, type EffortModality } from "./effort-facts";
import { classifyActivity, type WatchRule } from "./garmin-modality";
import { watchLinks } from "./load-fusion";

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (row: Row, key: string) => (typeof row[key] === "string" ? (row[key] as string) : null);
const num = (row: Row, key: string) => (typeof row[key] === "number" && Number.isFinite(row[key]) ? (row[key] as number) : null);

/**
 * Conventions with no source, named so that they can be changed in one place: how many days back a run or ride is asked about (the day this many days ago through today), the shortest one that is asked about, and how many are
 * asked about at once. The athlete's own rating of effort is the best-supported signal of how they respond (Saw 2016, ADR 0104); nothing says how many sessions to ask for, how short a session is not worth rating or how long a list is too long.
 */
export const EFFORT_ASK_DAYS = 7;
export const EFFORT_ASK_MIN_MINUTES = 15;
export const EFFORT_ASK_LIMIT = 3;

/** A run or ride the athlete is asked to rate: the watch's activity, the day it was on where they live, and how long it was. */
export type EffortAsk = { activityId: string; date: string; modality: EffortModality; minutes: number; startedAt: string };

/** An activity's id as text: the watch's ids are whole numbers, and a number is as good as its digits. */
export function activityIdOf(row: Row): string | null {
  const id = row["garmin_activity_id"];
  const asText = typeof id === "number" && Number.isSafeInteger(id) ? String(id) : typeof id === "string" ? id : null;
  return asText !== null && /^\d{1,20}$/.test(asText) ? asText : null;
}

/** The rating the watch holds for an activity, out of 10, or null when it holds none. The watch keeps it in tens (50 is 5 of 10); a figure that is not a whole ten from 0 to 100 is not a rating the athlete gave. */
export function watchRpeOf(summary: unknown): number | null {
  const value = isRow(summary) ? num(summary, "directWorkoutRpe") : null;
  return value !== null && Number.isInteger(value) && value >= 0 && value <= 100 && value % 10 === 0 ? value / 10 : null;
}

const rated = (session: Row): boolean => {
  const value = session["session_rpe"];
  return Number.isFinite(typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN);
};

/**
 * The runs and rides the athlete is asked to rate, newest first: watch activities of the last {@link EFFORT_ASK_DAYS} days up to `today` (the athlete's own day), that the athlete's watch rules take for a run or a ride, of at least
 * {@link EFFORT_ASK_MIN_MINUTES}, that carry no rating from the watch, that are not an app session with an effort of its own (a session the application takes for the activity, `watchLinks`), and that are not already rated or put aside
 * (`marked`). At most `limit`. Pure: `activities` are the watch's rows, `sessions`, `cardio` and `sets` the athlete's app rows that the application links to them.
 */
export function effortAsks(input: {
  activities: readonly unknown[]; sessions: readonly unknown[]; cardio: readonly unknown[]; sets: readonly unknown[]; planned?: readonly unknown[];
  marked: ReadonlySet<string>; timeZone: string; today: string; rules?: readonly WatchRule[]; limit?: number;
}): EffortAsk[] {
  const from = addDaysToYmd(input.today, -EFFORT_ASK_DAYS);
  const activities = input.activities.filter(isRow);
  const links = watchLinks({
    exported_at: ymdToUtc(addDaysToYmd(input.today, 1), input.timeZone).toISOString(), profile: { timezone: input.timeZone },
    planned_sessions: input.planned,
    sessions: input.sessions.filter(isRow), cardio_logs: input.cardio.filter(isRow), set_logs: input.sets.filter(isRow), garmin_activities: activities,
  }, input.rules);
  const out: EffortAsk[] = [];
  for (const row of activities) {
    const id = activityIdOf(row);
    const startedAt = text(row, "started_at");
    const seconds = num(row, "duration_s");
    if (id === null || startedAt === null || Number.isNaN(Date.parse(startedAt)) || seconds === null || seconds < EFFORT_ASK_MIN_MINUTES * 60) continue;
    const date = localDate(startedAt, input.timeZone);
    if (date < from || date > input.today) continue;
    const modality = classifyActivity(text(row, "sport") ?? "", startedAt, input.rules, input.timeZone, id);
    if (modality !== "run" && modality !== "bike") continue;
    if (watchRpeOf(row["summary"]) !== null || input.marked.has(id)) continue;
    const session = links.sessionOf.get(row);
    if (session && rated(session)) continue;
    out.push({ activityId: id, date, modality, minutes: Math.round(seconds / 60), startedAt });
  }
  return out.sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, input.limit ?? EFFORT_ASK_LIMIT);
}
