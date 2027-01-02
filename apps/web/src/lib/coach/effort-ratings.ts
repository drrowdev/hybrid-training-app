import { addDaysToYmd, mondayOfYmd } from "../dates";
import { activityIdOf, watchRpeOf } from "./effort-ask";
import { EFFORT_RECENT_WEEKS, EFFORT_WEEKS, exportDay, localDate, profileTimeZone, type EffortModality } from "./effort-facts";
import { classifyActivity, type WatchRule } from "./garmin-modality";
import { EFFORT_RATED_TOPIC } from "./observation-topics";
import type { StoredEffort } from "./reply-store";
import type { FusedSource } from "./load-fusion";

export function statedEffort(source: FusedSource, marks: readonly StoredEffort[]) {
  const date = source.day;
  const watch = watchRpeOf(source.activity?.summary);
  if (watch !== null) return { date, basis: "stated", source: "watch", rpe: watch } as const;
  const id = source.activity && activityIdOf(source.activity);
  // The newest mark of the activity stands, including one that cleared the rating.
  const tapped = id ? marks.filter((mark) => mark.activityId === id && mark.date === date && mark.modality === source.modality)
    .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))[0] : undefined;
  if (tapped && tapped.rpe !== null) return { date, basis: "stated", source: "tapped", rpe: tapped.rpe } as const;
  const value = source.session?.session_rpe;
  const rpe = typeof value === "string" && value.trim() ? Number(value) : value;
  if (typeof rpe === "number" && rpe >= 0 && rpe <= 10) return { date, basis: "stated", source: "session", rpe } as const;
}

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);

export function storedEfforts(rows: readonly unknown[]): StoredEffort[] {
  return rows.flatMap((row): StoredEffort[] => {
    if (!isRow(row) || !isRow(row["data"]) || typeof row["recorded_at"] !== "string") return [];
    const { activityId, rpe, date, modality, minutes } = row["data"];
    if (typeof activityId !== "string" || typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
    if (!(rpe === null || (typeof rpe === "number" && Number.isInteger(rpe) && rpe >= 1 && rpe <= 10)) || (modality !== "run" && modality !== "bike")) return [];
    return typeof minutes === "number" && Number.isFinite(minutes) && minutes >= 0 ? [{ activityId, rpe, date, modality, minutes, recordedAt: row["recorded_at"] }] : [];
  });
}

export function marksFromExport(raw: Row) {
  const marks = Array.isArray(raw["coach_memory"]) ? raw["coach_memory"].filter((row: unknown) =>
    isRow(row) && row["kind"] === "observation" && row["topic"] === EFFORT_RATED_TOPIC &&
    Date.parse(String(row["recorded_at"])) <= Date.parse(String(raw["exported_at"]))) : [];
  return storedEfforts(marks);
}

export function ratingsFromExport(raw: Row, rules?: readonly WatchRule[]): EffortRatings | null {
  return effortRatingsOf(raw, marksFromExport(raw), rules);
}

/**
 * Conventions with no source, said as such to the coach: how many rated sessions in each window make a comparison, and how much higher a median has to be to be called higher. Ratings are whole numbers on a scale with no
 * agreed step, so a gap under a point is not told from one rating to the next.
 */
export const EFFORT_MIN_SESSIONS = 3;
export const EFFORT_DIFFERENCE = 1;

/** A run or ride the athlete rated, and where the rating came from: their watch, or a tap in the app. */
export type RatedSession = { date: string; modality: EffortModality; minutes: number; rpe: number; source: "watch" | "tapped" };
export type RatedWindow = { sessions: number; median: number | null };
export type EffortRatings = { sessions: RatedSession[]; byModality: { modality: EffortModality; recent: RatedWindow; before: RatedWindow }[] };

/** A review signal, not a diagnosis: the mix of sessions may have changed. */
export type EffortComparison = { modality: string; recent: RatedWindow; before: RatedWindow; sources?: string[] };
export function higherReportedEffort(progress: { ratings?: EffortRatings; crossTraining?: { exposure: { effortWindows?: EffortComparison[] } } } | null | undefined, sport: string) {
  const row = progress?.crossTraining?.exposure.effortWindows?.find(({ modality }) => modality === sport)
    ?? progress?.ratings?.byModality.find(({ modality }) => modality === sport);
  if (!row || Math.min(row.before.sessions, row.recent.sessions) < EFFORT_MIN_SESSIONS ||
    row.recent.median === null || row.before.median === null || row.recent.median - row.before.median < EFFORT_DIFFERENCE) return;
  return row;
}

export const medianRating = (values: readonly number[]): number | null => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};
export const windowOf = (sessions: readonly { rpe: number }[]): RatedWindow => ({ sessions: sessions.length, median: medianRating(sessions.map((session) => session.rpe)) });

/**
 * The efforts the athlete rated for their runs and rides over the last EFFORT_WEEKS complete weeks as of the export, from both places they give one: a tap in the app (`marks`, those they put aside have none) and the rating on
 * their watch. Each activity counts once, and when it has both the watch's is the one. The latest EFFORT_RECENT_WEEKS weeks are set against the weeks before, as the efficiency trend is, within each modality. Null when no session of the weeks is rated.
 * These are the athlete's own numbers and say nothing of why: ratings are compared within a modality and never across them.
 */
export function effortRatingsOf(raw: Row, marks: readonly StoredEffort[], rules?: readonly WatchRule[]): EffortRatings | null {
  const asOf = exportDay(raw);
  if (!asOf) return null;
  const thisWeek = mondayOfYmd(asOf);
  const from = addDaysToYmd(thisWeek, -EFFORT_WEEKS * 7);
  const recentFrom = addDaysToYmd(thisWeek, -EFFORT_RECENT_WEEKS * 7);
  const until = addDaysToYmd(thisWeek, -1);
  const found = new Map<string, RatedSession>();

  // The newest rating of an activity is the one that stands, including one that cleared it.
  const seen = new Set<string>();
  for (const mark of [...marks].sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))) {
    if (seen.has(mark.activityId)) continue;
    seen.add(mark.activityId);
    if (mark.rpe === null || mark.date < from || mark.date > until) continue;
    const modality = rules?.find((rule) => rule.activityId === mark.activityId)?.otherwise ?? mark.modality;
    if (modality !== "run" && modality !== "bike") continue;
    found.set(mark.activityId, { date: mark.date, modality, minutes: Math.round(mark.minutes), rpe: mark.rpe, source: "tapped" });
  }
  const timeZone = profileTimeZone(raw);
  for (const row of Array.isArray(raw["garmin_activities"]) ? (raw["garmin_activities"] as unknown[]).filter(isRow) : []) {
    const id = activityIdOf(row);
    const startedAt = typeof row["started_at"] === "string" ? row["started_at"] : null;
    const seconds = typeof row["duration_s"] === "number" && Number.isFinite(row["duration_s"]) ? row["duration_s"] : null;
    const rpe = watchRpeOf(row["summary"]);
    if (id === null || startedAt === null || seconds === null || seconds <= 0 || rpe === null) continue;
    const date = localDate(startedAt, timeZone);
    const modality = classifyActivity(typeof row["sport"] === "string" ? row["sport"] : "", startedAt, rules, timeZone, id);
    if (date < from || date > until || (modality !== "run" && modality !== "bike")) continue;
    found.set(id, { date, modality, minutes: Math.round(seconds / 60), rpe, source: "watch" });
  }

  const sessions = [...found.entries()].sort(([aId, a], [bId, b]) => a.date.localeCompare(b.date) || aId.localeCompare(bId)).map(([, session]) => session);
  if (sessions.length === 0) return null;
  const byModality = (["run", "bike"] as const).flatMap((modality) => {
    const mine = sessions.filter((session) => session.modality === modality);
    return mine.length === 0 ? [] : [{ modality, recent: windowOf(mine.filter((session) => session.date >= recentFrom)), before: windowOf(mine.filter((session) => session.date < recentFrom)) }];
  });
  return { sessions, byModality };
}

/** What the coach is told of `effortRatings`, once, in the weekly note. */
export const EFFORT_RATINGS_PROMPT = `brief.training.weekly.effortRatings, when present, is stated by the athlete and not measured: sessions are the runs and rides they rated from 0 to 10 (rpe) in the last ${EFFORT_WEEKS} weeks, each with its date, modality, minutes and source (watch, the rating they gave on their watch, or tapped, in the app), and byModality is each modality's median rating over the latest ${EFFORT_RECENT_WEEKS} weeks (recent) against the ${EFFORT_WEEKS - EFFORT_RECENT_WEEKS} weeks before (before), with the sessions in each. Compare only within a modality, and only with at least ${EFFORT_MIN_SESSIONS} sessions in each: a recent median ${EFFORT_DIFFERENCE} or more above the earlier is higher, anything else is no difference (conventions with no source). Higher beside efficiency that is falling in the same modality is the strain to ask about: say the two figures in one clause, ask one question about what changed, never say how they are, and raise nothing in that modality. A rating with nothing to compare it to is not mentioned.`;
