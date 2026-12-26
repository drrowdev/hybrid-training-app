import type { SupabaseClient } from "@supabase/supabase-js";
import { ymdToUtc } from "../dates";
import { fromStrava } from "./training-summary";
import { watchSessionIdOf } from "./watch-match-run";

type Row = Record<string, unknown>;

/** At most this many rows of a kind are read of the days in question: a limit on what one read holds, and no limit on what an athlete may have. */
const READ_LIMIT = 400;

/** What the athlete's record holds of the days from one day on, in the shape the coach reads it, with what is already in a planned session and what they took out of the plan. */
export type RecordFacts = {
  raw: Row;
  /** The athlete's sessions that a planned session of theirs already holds. */
  linked: ReadonlySet<string>;
  /** The watch activities whose session of the athlete's own is in Trash: the athlete took them out of the plan. */
  rejected: ReadonlySet<number>;
};

/**
 * Reads the athlete's sessions and watch activities from a day, with their own client so that row-level security scopes every read: the sessions with their sets and cardio, the watch activities, the sessions a planned session
 * holds and the sessions made from an activity that are in Trash. Null when any of it could not be read: what is recorded is then nothing, and the week is written as it would be without it.
 */
export async function readRecord(own: SupabaseClient, userId: string, from: string, now: Date): Promise<RecordFacts | null> {
  const profile = await own.from("profiles").select("timezone").eq("id", userId).maybeSingle();
  if (profile.error) return null;
  const timezone = typeof profile.data?.timezone === "string" && profile.data.timezone.length > 0 ? profile.data.timezone : "UTC";
  const since = ymdToUtc(from, timezone).toISOString();
  const [activities, sessions] = await Promise.all([
    own.from("garmin_activities").select("garmin_activity_id, started_at, sport, duration_s, distance_m, summary").eq("user_id", userId).gte("started_at", since).order("started_at", { ascending: true }).limit(READ_LIMIT),
    own.from("sessions").select("id, title, performed_at, completed_at, deleted_at, duration_min, strava_activity_id").eq("user_id", userId).is("deleted_at", null).not("completed_at", "is", null).gte("performed_at", since).limit(READ_LIMIT),
  ]);
  if (activities.error || sessions.error) return null;
  const sessionIds = (sessions.data ?? []).map((row) => String(row.id));
  const activityIds = (activities.data ?? []).map((row) => Number(row.garmin_activity_id));

  const [cardio, sets, linked, trashed] = await Promise.all([
    sessionIds.length > 0 ? own.from("cardio_logs").select("session_id, modality, duration_sec, distance_km, avg_hr_bpm, strava_activity_id, external_source").in("session_id", sessionIds) : Promise.resolve({ data: [] as Row[], error: null }),
    sessionIds.length > 0 ? own.from("set_logs").select("session_id, movement_id, weight_kg, external_load_kg, reps, set_kind, skipped, duration_sec, created_at").in("session_id", sessionIds).order("created_at", { ascending: true }).limit(READ_LIMIT * 10) : Promise.resolve({ data: [] as Row[], error: null }),
    sessionIds.length > 0 ? own.from("planned_sessions").select("completed_session_id, prescription").eq("user_id", userId).in("completed_session_id", sessionIds) : Promise.resolve({ data: [] as Row[], error: null }),
    activityIds.length > 0 ? own.from("sessions").select("id").eq("user_id", userId).not("deleted_at", "is", null).in("id", activityIds.map(watchSessionIdOf)) : Promise.resolve({ data: [] as Row[], error: null }),
  ]);
  if (cardio.error || sets.error || linked.error || trashed.error) return null;

  // The movements the sets name, by their slug, as the coach reads them.
  const movementIds = [...new Set((sets.data ?? []).map((row) => row.movement_id).filter((id): id is string => typeof id === "string"))];
  const movements = movementIds.length > 0 ? await own.from("movements").select("id, slug").in("id", movementIds) : { data: [] as Row[], error: null };
  if (movements.error) return null;
  const slugOf = new Map((movements.data ?? []).map((row) => [String(row.id), String(row.slug)]));

  const stravaLogged = new Set((cardio.data ?? []).filter(fromStrava).map((row) => String(row.session_id)));
  const trashedIds = new Set((trashed.data ?? []).map((row) => String(row.id)));
  return {
    raw: {
      exported_at: now.toISOString(), profile: { timezone },
      planned_sessions: linked.data ?? [],
      sessions: (sessions.data ?? []).filter((row) => !stravaLogged.has(String(row.id))), cardio_logs: cardio.data ?? [],
      set_logs: (sets.data ?? []).map((row) => ({ ...row, movement: { slug: slugOf.get(String(row.movement_id)) ?? null } })),
      garmin_activities: (activities.data ?? []).map((row) => ({ ...row, garmin_activity_id: Number(row.garmin_activity_id) })),
    },
    linked: new Set((linked.data ?? []).map((row) => String(row.completed_session_id))),
    rejected: new Set(activityIds.filter((id) => trashedIds.has(watchSessionIdOf(id)))),
  };
}
