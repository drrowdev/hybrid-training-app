import type { SupabaseClient } from "@supabase/supabase-js";
import { addDaysToYmd } from "../dates";
import { localDate } from "./effort-facts";
import { garminModality } from "./garmin-modality";
import { watchLinks } from "./load-fusion";
import { SWIM_MARK_DAYS, type ReplyStore, type StoredSwimMark } from "./reply-store";
import { SWIM_MATCH_DAYS, SWIM_RECORD_DAYS, type PlannedSwim, type WatchSwim } from "./swim-result-match";

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const num = (row: Row, key: string) => (typeof row[key] === "number" && Number.isFinite(row[key]) ? (row[key] as number) : null);
const text = (row: Row, key: string) => (typeof row[key] === "string" ? (row[key] as string) : null);

/** At most this many rows of a kind are read of the days in question. */
const READ_LIMIT = 200;
/** A yard is exactly this many metres. */
const YARD_M = 0.9144;
/** A pool length the watch records is no shorter or longer than any pool. */
const MIN_POOL_M = 10;
const MAX_POOL_M = 100;

/** Garmin gives the pool length in centimetres; a figure under 100 is already metres. Not rounded: a distance is checked against whole lengths of it, and a rounded length would drift from the watch's over a long swim. */
export function poolMetresOf(summary: Row): number | null {
  const value = num(summary, "poolLength");
  if (value === null || value <= 0) return null;
  const metres = value >= 100 ? value / 100 : value;
  return metres >= MIN_POOL_M && metres <= MAX_POOL_M ? metres : null;
}

/** The pool swims among watch activities, as the coach reads them: open water has no walls and no lengths, and a swim that did not record a distance or when it started is left out. */
export function watchSwimsOf(rows: readonly unknown[], timeZone: string): WatchSwim[] {
  const out: WatchSwim[] = [];
  for (const row of rows) {
    if (!isRow(row)) continue;
    const sport = text(row, "sport") ?? "";
    const startedAt = text(row, "started_at");
    const id = typeof row["garmin_activity_id"] === "number" || typeof row["garmin_activity_id"] === "string" ? String(row["garmin_activity_id"]) : null;
    const metres = num(row, "distance_m");
    if (garminModality(sport) !== "swim" || /open/i.test(sport) || !startedAt || Number.isNaN(Date.parse(startedAt)) || id === null || !/^\d{1,20}$/.test(id) || metres === null || metres <= 0) continue;
    const summary = isRow(row["summary"]) ? row["summary"] : {};
    const seconds = num(row, "duration_s");
    const moving = num(summary, "movingDuration");
    out.push({
      activityId: id, startedAt, swumOn: localDate(startedAt, timeZone), metres,
      // The time spent swimming can be no more than the time recorded: a figure above it is not one to record.
      movingSeconds: moving !== null && moving > 0 && (seconds === null || moving <= seconds * 1.02) ? moving : null,
      poolM: poolMetresOf(summary),
    });
  }
  return out;
}

/** The pool length a swim of the plan is in, in metres: a course is `numerator / denominator` of its unit. */
export function courseMetres(course: unknown): number | null {
  if (!isRow(course)) return null;
  const numerator = num(course, "numerator");
  const denominator = num(course, "denominator");
  const unit = course["unit"];
  if (numerator === null || denominator === null || numerator <= 0 || denominator <= 0 || (unit !== "m" && unit !== "yd")) return null;
  const metres = (numerator / denominator) * (unit === "yd" ? YARD_M : 1);
  return metres >= MIN_POOL_M && metres <= MAX_POOL_M ? metres : null;
}

/** The swims of the active plan that have no result, as the planned swims a watch swim may be recorded as: scheduled, or started and not finished. A row that is damaged is left out, and so is a started swim whose session is not there to finish, when `alive` says which sessions are. */
export function plannedSwimsOf(rows: readonly unknown[], planIds: ReadonlySet<string>, alive?: ReadonlySet<string>): PlannedSwim[] {
  const out: PlannedSwim[] = [];
  for (const row of rows) {
    if (!isRow(row) || typeof row["id"] !== "string" || typeof row["plan_id"] !== "string" || !planIds.has(row["plan_id"])) continue;
    if (row["status"] !== "scheduled" && row["status"] !== "started") continue;
    if (alive && row["status"] === "started" && !(typeof row["session_id"] === "string" && alive.has(row["session_id"]))) continue;
    const date = row["scheduled_date"];
    const revision = num(row, "revision");
    const issued = isRow(row["definition"]) && isRow(row["definition"]["issued"]) ? row["definition"]["issued"] : null;
    const lengths = issued ? num(issued, "totalLengths") : null;
    const poolM = issued && isRow(issued["snapshot"]) ? courseMetres(issued["snapshot"]["course"]) : null;
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || revision === null || lengths === null || lengths < 1 || poolM === null) continue;
    out.push({ id: row["id"], planId: row["plan_id"], revision, plannedOn: date, plannedLengths: lengths, poolM });
  }
  return out;
}

/**
 * The watch swims that already are a swim of the athlete's in the application: a completed session of theirs that holds a swim and nothing else, which the application takes for the watch's swim by its own rule for it
 * (`watchLinks`: it starts within half an hour of the watch's, or is of the same day and about the same length). A swim recorded as a swim of the plan is one, since it is dated as the watch swim was; so is one logged by hand in the
 * swimming module. Only sessions that hold a swim are looked at: another session that starts at the same time is not the swim.
 */
export function coveredSwims(input: { sessions: readonly unknown[]; cardio: readonly unknown[]; activities: readonly unknown[]; timeZone: string; today: string }): Set<string> {
  const cardio = input.cardio.filter(isRow).filter((row) => row["modality"] === "swim" || row["modality"] === "swimming");
  const swimming = new Set(cardio.flatMap((row) => (typeof row["session_id"] === "string" ? [row["session_id"]] : [])));
  const raw = {
    exported_at: `${addDaysToYmd(input.today, 1)}T00:00:00Z`, profile: { timezone: input.timeZone },
    sessions: input.sessions.filter(isRow).filter((row) => typeof row["id"] === "string" && swimming.has(row["id"])),
    cardio_logs: cardio, set_logs: [], garmin_activities: input.activities.filter(isRow),
  };
  return new Set([...watchLinks(raw).activities].flatMap((row) => (typeof row["garmin_activity_id"] === "number" || typeof row["garmin_activity_id"] === "string" ? [String(row["garmin_activity_id"])] : [])));
}

/** What offering a watch swim as a swim of the plan depends on: the watch's pool swims, the swims of the plan still to be done, and the watch swims already settled: recorded, put aside, or a swim of the athlete's already. */
export type SwimResultFacts = { swims: WatchSwim[]; planned: PlannedSwim[]; used: Set<string> };

/** The watch swims already recorded or put aside, read as far back as one is offered and more besides. */
export const settledSwims = (replies: Pick<ReplyStore, "swimMarks">, now: Date): (() => Promise<StoredSwimMark[]>) =>
  () => replies.swimMarks(new Date(now.getTime() - SWIM_MARK_DAYS * 86_400_000).toISOString(), READ_LIMIT);

/**
 * Reads, with the athlete's own client, what offering a watch swim as a swim of the plan depends on. Null when any of it cannot be read, so that nothing is offered on a part of it. Only the one active plan's swims within reach of a swim
 * of the last {@link SWIM_RECORD_DAYS} days are read. A watch swim already recorded or put aside is not offered again, and nor is one that is already a swim of the athlete's in the application, whether or not the coach kept that it was
 * recorded: what the swimming module holds is what decides it.
 */
export async function swimResultFacts(own: SupabaseClient, userId: string, today: string, timeZone: string, marks: () => Promise<StoredSwimMark[]>): Promise<SwimResultFacts | null> {
  // A day more on each side of the days offered, for the day a swim is on where the athlete lives against where it was recorded.
  const since = `${addDaysToYmd(today, -(SWIM_RECORD_DAYS + 1))}T00:00:00Z`;
  const earliest = addDaysToYmd(today, -(SWIM_RECORD_DAYS + SWIM_MATCH_DAYS));
  const latest = addDaysToYmd(today, SWIM_MATCH_DAYS);
  const [activities, plans, sessions, settled] = await Promise.all([
    own.from("garmin_activities").select("garmin_activity_id, started_at, sport, duration_s, distance_m, summary").eq("user_id", userId).gte("started_at", since).order("started_at", { ascending: true }).limit(READ_LIMIT),
    own.from("swim_plans").select("id").eq("user_id", userId).eq("status", "active"),
    own.from("sessions").select("id, performed_at, completed_at, deleted_at, duration_min, strava_activity_id").eq("user_id", userId).is("deleted_at", null).not("completed_at", "is", null).gte("performed_at", since).limit(READ_LIMIT),
    marks().catch(() => null),
  ]);
  if (activities.error || plans.error || sessions.error || settled === null) return null;
  const sessionIds = (sessions.data ?? []).flatMap((row) => (isRow(row) && typeof row["id"] === "string" ? [row["id"]] : []));
  const cardio = sessionIds.length > 0 ? await own.from("cardio_logs").select("session_id, modality, duration_sec, strava_activity_id, external_source").in("session_id", sessionIds) : { data: [] as unknown[], error: null };
  if (cardio.error) return null;
  const planIds = new Set((plans.data ?? []).flatMap((row) => (isRow(row) && typeof row["id"] === "string" ? [row["id"]] : [])));
  let planned: PlannedSwim[] = [];
  if (planIds.size > 0) {
    const workouts = await own.from("swim_workouts").select("id, plan_id, scheduled_date, revision, status, session_id, definition").eq("user_id", userId).in("plan_id", [...planIds]).in("status", ["scheduled", "started"]).limit(READ_LIMIT);
    if (workouts.error) return null;
    // A swim that was started and whose session has since gone to the Trash cannot be finished.
    const startedIds = (workouts.data ?? []).flatMap((row) => (isRow(row) && row["status"] === "started" && typeof row["session_id"] === "string" ? [row["session_id"]] : []));
    const alive = startedIds.length > 0 ? await own.from("sessions").select("id").eq("user_id", userId).is("deleted_at", null).in("id", startedIds) : { data: [] as unknown[], error: null };
    if (alive.error) return null;
    planned = plannedSwimsOf(workouts.data ?? [], planIds, new Set((alive.data ?? []).flatMap((row) => (isRow(row) && typeof row["id"] === "string" ? [row["id"]] : [])))).filter((swim) => swim.plannedOn >= earliest && swim.plannedOn <= latest);
  }
  const covered = coveredSwims({ sessions: sessions.data ?? [], cardio: cardio.data ?? [], activities: activities.data ?? [], timeZone, today });
  return { swims: watchSwimsOf(activities.data ?? [], timeZone), planned, used: new Set([...settled.map((mark) => mark.activityId), ...covered]) };
}
