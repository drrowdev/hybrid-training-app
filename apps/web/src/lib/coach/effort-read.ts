import type { SupabaseClient } from "@supabase/supabase-js";
import { addDaysToYmd } from "../dates";
import { EFFORT_ASK_DAYS, effortAsks, type EffortAsk } from "./effort-ask";
import type { WatchRule } from "./garmin-modality";
import type { ReplyStore } from "./reply-store";

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);

/** At most this many rows of a kind are read of the days in question. */
const READ_LIMIT = 200;

/**
 * Reads, with the athlete's own client, the runs and rides they are asked to rate now, newest first, at most `limit`. Null when any of it cannot be read, so that nothing is asked on a part of it. The app's sessions of the same days are
 * read with the cardio and sets they hold, since whether an activity is already a session of the athlete's, with an effort of its own, is the application's own rule for it (`watchLinks`).
 */
export async function askedEfforts(
  own: SupabaseClient, userId: string, today: string, timeZone: string, rules: readonly WatchRule[] | undefined, replies: Pick<ReplyStore, "effortMarks">, limit?: number,
): Promise<EffortAsk[] | null> {
  // A day more on the early side, for the day an activity is on where the athlete lives against where it was recorded. A mark is made after the activity, so none that matters is older.
  const since = `${addDaysToYmd(today, -(EFFORT_ASK_DAYS + 1))}T00:00:00Z`;
  const [activities, sessions, marks] = await Promise.all([
    own.from("garmin_activities").select("garmin_activity_id, started_at, sport, duration_s, summary").eq("user_id", userId).gte("started_at", since).order("started_at", { ascending: false }).limit(READ_LIMIT),
    own.from("sessions").select("id, performed_at, completed_at, deleted_at, duration_min, strava_activity_id, session_rpe").eq("user_id", userId).is("deleted_at", null).not("completed_at", "is", null).gte("performed_at", since).limit(READ_LIMIT),
    replies.effortMarks(since, READ_LIMIT).catch(() => null),
  ]);
  if (activities.error || sessions.error || marks === null) return null;
  const ids = (sessions.data ?? []).flatMap((row) => (isRow(row) && typeof row["id"] === "string" ? [row["id"]] : []));
  const none = { data: [] as unknown[], error: null };
  const [cardio, sets, planned] = ids.length === 0 ? [none, none, none] : await Promise.all([
    own.from("cardio_logs").select("session_id, modality, duration_sec, strava_activity_id, external_source").in("session_id", ids),
    own.from("set_logs").select("session_id").in("session_id", ids),
    own.from("planned_sessions").select("completed_session_id, prescription").eq("user_id", userId).gte("created_at", since)
      .is("skipped_at", null).not("prescription->meta->coachSession->>matchAfter", "is", null).limit(READ_LIMIT),
  ]);
  if (cardio.error || sets.error || planned.error) return null;
  return effortAsks({
    activities: activities.data ?? [], sessions: sessions.data ?? [], cardio: cardio.data ?? [], sets: sets.data ?? [], planned: planned.data ?? [],
    marked: new Set(marks.map((mark) => mark.activityId)), timeZone, today, ...(rules ? { rules } : {}), ...(limit !== undefined ? { limit } : {}),
  });
}
