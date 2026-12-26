import type { SupabaseClient } from "@supabase/supabase-js";
import { recomputeActualSessionLoad } from "../engine/recompute-actual-session-load";
import { reconcileCompletedProgram } from "../platform/completion";
import { cardioInference } from "../sessions/link-core";
import { COACH_PROGRAM_ID } from "./coach-program";
import { fromStrava } from "./training-summary";
import { plannedCardioOf, type PlannedCardio, type PlannedRow } from "./watch-match";
import { watchSessionIdOf, type MatchFacts, type MatchWriter } from "./watch-match-run";
import type { WorkoutWriter } from "./workout-save";

type Row = Record<string, unknown>;

/** Postgres's code for a unique index refusing a second row. */
const UNIQUE_VIOLATION = "23505";

/** At most this many rows of a kind are read of the days in question: a limit on what one pass reads, and no limit on what an athlete may have. The newest planned sessions are the ones read. */
const READ_LIMIT = 400;

/**
 * Writes what matching decides with the athlete's own client, so that row-level security scopes every write: the session a watch activity makes (the free session the logger makes, through `logger`), its cardio log,
 * and the link to the planned session. What a finished session is worth to the plan is the engine's own recompute of it (`recomputeActualSessionLoad`), which reads the heart rate through the cardio log's `inferred_kind`,
 * so that it is worked out one way whoever links the session. A planned session is read only when it is the coach's, is not done or skipped, and is one cardio part.
 */
export function matchWriter(own: SupabaseClient, userId: string, logger: Pick<WorkoutWriter, "startSession" | "complete" | "setDuration">): MatchWriter {
  let zone: string | null = null;
  const zoneOf = async (): Promise<string | null> => {
    if (zone !== null) return zone;
    const { data, error } = await own.from("profiles").select("timezone").eq("id", userId).maybeSingle();
    if (error) return null;
    zone = typeof data?.timezone === "string" && data.timezone.length > 0 ? data.timezone : "UTC";
    return zone;
  };

  return {
    startSession: logger.startSession,
    complete: logger.complete,
    setDuration: logger.setDuration,

    async planned(from, to) {
      const timeZone = await zoneOf();
      if (timeZone === null) return null;
      const blocks = await own.from("training_blocks").select("id, started_on").eq("user_id", userId).eq("program_id", COACH_PROGRAM_ID).eq("status", "active").is("deleted_at", null);
      if (blocks.error) return null;
      const out: PlannedCardio[] = [];
      for (const block of blocks.data ?? []) {
        const rows = await own.from("planned_sessions").select("id, title, week_index, day_index, planned_at, prescription")
          .eq("user_id", userId).eq("block_id", block.id).is("completed_session_id", null).is("skipped_at", null).order("week_index", { ascending: false }).limit(READ_LIMIT);
        if (rows.error) return null;
        for (const row of (rows.data ?? []) as PlannedRow[]) {
          const planned = plannedCardioOf(row, { startedOn: String(block.started_on) }, timeZone);
          if (planned && planned.date >= from && planned.date <= to) out.push(planned);
        }
      }
      return out;
    },

    async facts(from, now) {
      const timeZone = await zoneOf();
      if (timeZone === null) return null;
      const since = `${from}T00:00:00Z`;
      const [activities, sessions] = await Promise.all([
        own.from("garmin_activities").select("garmin_activity_id, started_at, sport, duration_s, distance_m, summary").eq("user_id", userId).gte("started_at", since).order("started_at", { ascending: true }).limit(READ_LIMIT),
        own.from("sessions").select("id, performed_at, completed_at, deleted_at, duration_min, strava_activity_id").eq("user_id", userId).is("deleted_at", null).not("completed_at", "is", null).gte("performed_at", since).limit(READ_LIMIT),
      ]);
      if (activities.error || sessions.error) return null;
      const sessionIds = (sessions.data ?? []).map((row) => String(row.id));
      const activityIds = (activities.data ?? []).map((row) => Number(row.garmin_activity_id));

      const [cardio, sets, linked, trashed] = await Promise.all([
        sessionIds.length > 0 ? own.from("cardio_logs").select("session_id, modality, duration_sec, strava_activity_id, external_source").in("session_id", sessionIds) : Promise.resolve({ data: [] as Row[], error: null }),
        sessionIds.length > 0 ? own.from("set_logs").select("session_id").in("session_id", sessionIds).limit(READ_LIMIT * 10) : Promise.resolve({ data: [] as Row[], error: null }),
        sessionIds.length > 0 ? own.from("planned_sessions").select("completed_session_id, prescription").eq("user_id", userId).in("completed_session_id", sessionIds) : Promise.resolve({ data: [] as Row[], error: null }),
        // A session made from an activity that the athlete has since put in Trash is the athlete taking the activity out of their plan.
        activityIds.length > 0 ? own.from("sessions").select("id").eq("user_id", userId).not("deleted_at", "is", null).in("id", activityIds.map(watchSessionIdOf)) : Promise.resolve({ data: [] as Row[], error: null }),
      ]);
      if (cardio.error || sets.error || linked.error || trashed.error) return null;

      // What came from Strava is not used to operate the coach: a session of it is left out by the coach's own reading of sessions (which is why its column is read), and a session with a cardio log from it is left out here.
      const stravaLogged = new Set((cardio.data ?? []).filter(fromStrava).map((row) => String(row.session_id)));
      const trashedIds = new Set((trashed.data ?? []).map((row) => String(row.id)));
      const facts: MatchFacts = {
        raw: {
          exported_at: now.toISOString(), profile: { timezone: timeZone },
          planned_sessions: linked.data ?? [],
          sessions: (sessions.data ?? []).filter((row) => !stravaLogged.has(String(row.id))), cardio_logs: cardio.data ?? [], set_logs: sets.data ?? [],
          // The numbers Garmin's ids are, whatever the transport made of them.
          garmin_activities: (activities.data ?? []).map((row) => ({ ...row, garmin_activity_id: Number(row.garmin_activity_id) })),
        },
        rejected: new Set(activityIds.filter((id) => trashedIds.has(watchSessionIdOf(id)))),
        linked: new Set((linked.data ?? []).map((row) => String(row.completed_session_id))),
      };
      return facts;
    },

    async addCardio(block) {
      const inferred = await cardioInference(own, userId, { avgHrBpm: block.avgHrBpm, maxHrBpm: block.maxHrBpm, durationSec: block.durationSec });
      const { error } = await own.from("cardio_logs").insert({
        session_id: block.sessionId, movement_id: block.movementId, block_index: block.blockIndex, modality: block.modality, duration_sec: block.durationSec,
        distance_km: block.distanceKm, avg_hr_bpm: block.avgHrBpm, max_hr_bpm: block.maxHrBpm, client_log_id: block.clientLogId, ...inferred,
      });
      if (!error) return true;
      if (error.code !== UNIQUE_VIOLATION) return false;
      // A first attempt wrote it.
      const found = await own.from("cardio_logs").select("id").eq("session_id", block.sessionId).eq("client_log_id", block.clientLogId).maybeSingle();
      return !found.error && found.data !== null;
    },

    async link(plannedId, sessionId) {
      return linkPlanned(own, userId, plannedId, sessionId);
    },
  };
}

/**
 * Marks a planned session done by a session of the athlete's own, with what the session is worth to the plan. The minutes come before the link: a session left without them by a pass that failed part of the way is not linked, and
 * the next pass tries again. `taken` when the planned session was done, skipped or removed since, or the session is already held by another.
 */
export async function linkPlanned(own: SupabaseClient, userId: string, plannedId: string, sessionId: string): Promise<"linked" | "taken" | "failed"> {
  if (!(await fillMinutes(own, userId, sessionId))) return "failed";
  // A session that another planned session already holds is not held by this one as well: two passes that paired it differently would otherwise both link it.
  const holder = await own.from("planned_sessions").select("id").eq("user_id", userId).eq("completed_session_id", sessionId).limit(1);
  if (holder.error) return "failed";
  if ((holder.data ?? []).length > 0) return "taken";
  const updated = await own.from("planned_sessions").update({ completed_session_id: sessionId })
    .eq("id", plannedId).eq("user_id", userId).is("completed_session_id", null).is("skipped_at", null).select("id");
  if (updated.error) return "failed";
  if (!updated.data || updated.data.length === 0) return "taken";
  // What the session is worth to the plan, and what the program makes of it, are the engine's own work for a finished session that is linked, and are done now and not left to the work that runs after the response:
  // a failure is logged and not undone, as the logger treats it.
  await recomputeActualSessionLoad({ supabase: own, sessionId, requireCompleted: false }).catch(logged("coach_watch_match_load"));
  await reconcileCompletedProgram(own, userId, sessionId).catch(logged("coach_watch_match_program"));
  return "linked";
}

const logged = (event: string) => (error: unknown): void => {
  console.error(JSON.stringify({ event, detail: error instanceof Error ? error.message.slice(0, 200) : null }));
};

/** A finished session that holds no minutes of its own, such as one that a pass that failed part of the way left, has the minutes of its cardio. False when that could not be done. */
async function fillMinutes(own: SupabaseClient, userId: string, sessionId: string): Promise<boolean> {
  const session = await own.from("sessions").select("duration_min").eq("id", sessionId).eq("user_id", userId).maybeSingle();
  if (session.error) return false;
  if (!session.data || session.data.duration_min !== null) return true;
  const cardio = await own.from("cardio_logs").select("duration_sec").eq("session_id", sessionId);
  if (cardio.error) return false;
  const seconds = (cardio.data ?? []).reduce((sum, row) => sum + Number(row.duration_sec ?? 0), 0);
  if (seconds <= 0) return true;
  const { error } = await own.from("sessions").update({ duration_min: Math.max(1, Math.round(seconds / 60)) }).eq("id", sessionId).eq("user_id", userId).is("duration_min", null);
  return !error;
}
