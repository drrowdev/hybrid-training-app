import { addDaysToYmd, mondayOfYmd } from "../dates";
import { localDate, profileTimeZone } from "./effort-facts";
import { classifyActivity, type GarminModality, SAME_SESSION_MINUTES, type WatchRule } from "./garmin-modality";
import { sessionsInCoachSummary } from "./training-summary";

type Row = Record<string, unknown>;
const rowsOf = (value: unknown): Row[] => (Array.isArray(value) ? value.filter((item): item is Row => typeof item === "object" && item !== null) : []);
const text = (row: Row, key: string) => (typeof row[key] === "string" ? (row[key] as string) : null);
const num = (row: Row, key: string) => (typeof row[key] === "number" && Number.isFinite(row[key]) ? (row[key] as number) : null);

export type LoadWeek = {
  weekStart: string; sessions: number; minutes: number; byModality: Partial<Record<GarminModality, number>>;
};

/**
 * One session of the athlete's record: a watch activity, or an app session the watch did not record. `date` is the day it started in UTC, which is how the weekly load counts it; `day` is the day it was
 * on where the athlete lives, which is the day they would call it and is what a session is placed on in a week.
 */
export type FusedSession = { date: string; day: string; modality: GarminModality; minutes: number };

/**
 * The athlete's sessions from the app's log and the watch together, one each. A watch activity that starts
 * within {@link SAME_SESSION_MINUTES} of an app session is that session and its timer duration counts;
 * app sessions with no watch activity count at their logged duration. `rules` say what the athlete has told us about a watch sport
 * (for example that indoor cardio is a class on Wednesday evenings). Pure, and it reads the same export the coach summary reads.
 */
export function fusedSessions(raw: Record<string, unknown>, rules?: readonly WatchRule[]): FusedSession[] {
  const timeZone = profileTimeZone(raw);
  const out: FusedSession[] = [];
  const watchStarts: number[] = [];
  for (const activity of rowsOf(raw["garmin_activities"])) {
    const startedAt = text(activity, "started_at");
    const seconds = num(activity, "duration_s");
    if (!startedAt || seconds === null) continue;
    watchStarts.push(Date.parse(startedAt));
    out.push({ date: startedAt.slice(0, 10), day: localDate(startedAt, timeZone), modality: classifyActivity(text(activity, "sport") ?? "", startedAt, rules, timeZone), minutes: seconds / 60 });
  }

  const window = SAME_SESSION_MINUTES * 60_000;
  const hasSets = new Set(rowsOf(raw["set_logs"]).map((row) => text(row, "session_id")));
  for (const session of sessionsInCoachSummary(raw)) {
    const performedAt = text(session, "performed_at");
    if (!performedAt || watchStarts.some((start) => Math.abs(start - Date.parse(performedAt)) <= window)) continue;
    out.push({ date: performedAt.slice(0, 10), day: localDate(performedAt, timeZone), modality: hasSets.has(text(session, "id")) ? "strength" : "other", minutes: num(session, "duration_min") ?? 0 });
  }
  return out;
}

/** One weekly training load from the sessions of {@link fusedSessions}, for the last `weeks` weeks to the day the export was made. */
export function fusedWeeklyLoad(raw: Record<string, unknown>, weeks = 12, rules?: readonly WatchRule[]): LoadWeek[] {
  const exportedAt = text(raw, "exported_at");
  if (!exportedAt) return [];
  const asOf = exportedAt.slice(0, 10);
  const from = mondayOfYmd(addDaysToYmd(asOf, -(weeks - 1) * 7));
  const table = new Map<string, LoadWeek>();
  for (let index = 0; index < weeks; index++) {
    const weekStart = addDaysToYmd(from, index * 7);
    table.set(weekStart, { weekStart, sessions: 0, minutes: 0, byModality: {} });
  }
  for (const { date, modality, minutes } of fusedSessions(raw, rules)) {
    const week = table.get(mondayOfYmd(date));
    if (!week || date > asOf || minutes <= 0) continue;
    week.sessions++;
    week.minutes += minutes;
    week.byModality[modality] = (week.byModality[modality] ?? 0) + minutes;
  }
  return [...table.values()].map((week) => ({ ...week, minutes: Math.round(week.minutes) }));
}

/** The mean of the last `count` complete weeks, or null without that many weeks of history. */
export function baselineWeekMinutes(load: readonly LoadWeek[], asOf: string, count = 3): number | null {
  const complete = load.filter((week) => addDaysToYmd(week.weekStart, 6) <= asOf);
  const recent = complete.slice(-count);
  if (recent.length < count || recent.every((week) => week.sessions === 0)) return null;
  return Math.round(recent.reduce((sum, week) => sum + week.minutes, 0) / count);
}
