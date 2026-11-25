import { addDaysToYmd, mondayOfYmd } from "../dates";
import { classifyActivity, type GarminModality, SAME_SESSION_MINUTES, type WatchRule } from "./garmin-modality";
import { sessionsInCoachSummary } from "./training-summary";

type Row = Record<string, unknown>;
const rowsOf = (value: unknown): Row[] => (Array.isArray(value) ? value.filter((item): item is Row => typeof item === "object" && item !== null) : []);
const text = (row: Row, key: string) => (typeof row[key] === "string" ? (row[key] as string) : null);
const isRecord = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const num = (row: Row, key: string) => (typeof row[key] === "number" && Number.isFinite(row[key]) ? (row[key] as number) : null);

export type LoadWeek = {
  weekStart: string; sessions: number; minutes: number; byModality: Partial<Record<GarminModality, number>>;
  /** Garmin's training load for the watch activities that carry one, with the minutes of those same activities: the effort behind the minutes. */
  load: Partial<Record<GarminModality, { points: number; minutes: number }>>;
};

/**
 * One weekly training load from the app's log and the watch together. A watch activity that starts
 * within {@link SAME_SESSION_MINUTES} of an app session is that session and its timer duration counts;
 * app sessions with no watch activity count at their logged duration. `rules` say what the athlete has told us about a watch sport
 * (for example that indoor cardio is a class on Wednesday evenings). Pure, and it reads the same export the coach summary reads.
 */
export function fusedWeeklyLoad(raw: Record<string, unknown>, weeks = 12, rules?: readonly WatchRule[]): LoadWeek[] {
  const exportedAt = text(raw, "exported_at");
  if (!exportedAt) return [];
  const asOf = exportedAt.slice(0, 10);
  const from = mondayOfYmd(addDaysToYmd(asOf, -(weeks - 1) * 7));
  const table = new Map<string, LoadWeek>();
  for (let index = 0; index < weeks; index++) {
    const weekStart = addDaysToYmd(from, index * 7);
    table.set(weekStart, { weekStart, sessions: 0, minutes: 0, byModality: {}, load: {} });
  }
  const timeZone = isRecord(raw["profile"]) && typeof raw["profile"]["timezone"] === "string" ? (raw["profile"]["timezone"] as string) : "UTC";
  const add = (date: string, modality: GarminModality, minutes: number, points: number | null = null) => {
    const week = table.get(mondayOfYmd(date));
    if (!week || date > asOf || minutes <= 0) return;
    week.sessions++;
    week.minutes += minutes;
    week.byModality[modality] = (week.byModality[modality] ?? 0) + minutes;
    if (points !== null) {
      const so = week.load[modality] ?? { points: 0, minutes: 0 };
      week.load[modality] = { points: so.points + points, minutes: so.minutes + minutes };
    }
  };

  const watchStarts: number[] = [];
  for (const activity of rowsOf(raw["garmin_activities"])) {
    const startedAt = text(activity, "started_at");
    const seconds = num(activity, "duration_s");
    if (!startedAt || seconds === null) continue;
    watchStarts.push(Date.parse(startedAt));
    const summary = isRecord(activity["summary"]) ? activity["summary"] : {};
    const points = num(summary, "activityTrainingLoad");
    add(startedAt.slice(0, 10), classifyActivity(text(activity, "sport") ?? "", startedAt, rules, timeZone), seconds / 60, points !== null && points >= 0 ? points : null);
  }

  const window = SAME_SESSION_MINUTES * 60_000;
  const hasSets = new Set(rowsOf(raw["set_logs"]).map((row) => text(row, "session_id")));
  for (const session of sessionsInCoachSummary(raw)) {
    const performedAt = text(session, "performed_at");
    if (!performedAt || watchStarts.some((start) => Math.abs(start - Date.parse(performedAt)) <= window)) continue;
    add(performedAt.slice(0, 10), hasSets.has(text(session, "id")) ? "strength" : "other", num(session, "duration_min") ?? 0);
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
