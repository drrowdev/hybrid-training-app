/**
 * Supabase-backed store for the Garmin sync (ADR 0090). Takes the service-role client: the tables
 * accept writes from no other role. Failures carry the database error code, never row content.
 */
import type { createAdmin } from "@/lib/supabase/server";
import type { ActivityRow, Summary } from "./parse";
import type { GarminState, GarminStore, GarminSyncStatus } from "./sync";

type Admin = ReturnType<typeof createAdmin>;
const CHUNK = 100;
/** The sports a workout is made for, as the sync names them. */
const STRUCTURED_SPORTS = "sport.ilike.%run%,sport.ilike.%cycl%,sport.ilike.%bik%,sport.ilike.%ride%";

function check(error: { code?: string } | null, table: string): void {
  if (error) throw new Error(`${table} write failed (${error.code ?? "unknown"})`);
}

export function garminStore(admin: Admin, userId: string): GarminStore {
  return {
    async state(): Promise<GarminState | null> {
      const { data, error } = await admin
        .from("garmin_sync_state").select("last_activity_at, last_run_at, last_status").eq("user_id", userId).maybeSingle();
      check(error, "garmin_sync_state");
      return data ? { lastActivityAt: data.last_activity_at ?? null, lastRunAt: data.last_run_at ?? null, lastStatus: (data.last_status as GarminSyncStatus | null) ?? null } : null;
    },

    async unreadWorkouts(since: string, limit: number): Promise<ActivityRow[]> {
      const { data, error } = await admin
        .from("garmin_activities")
        .select("garmin_activity_id, started_at, sport, duration_s, distance_m, summary")
        .eq("user_id", userId).gte("started_at", `${since}T00:00:00Z`).or(STRUCTURED_SPORTS).is("summary->workoutRead", null)
        .order("started_at", { ascending: false }).limit(limit);
      if (error) throw new Error(`garmin_activities read failed (${error.code ?? "unknown"})`);
      return (data ?? []).map((row) => ({
        garminActivityId: Number(row.garmin_activity_id), startedAt: new Date(row.started_at as string).toISOString(), sport: String(row.sport),
        durationS: typeof row.duration_s === "number" ? row.duration_s : null, distanceM: typeof row.distance_m === "number" ? row.distance_m : null,
        summary: (typeof row.summary === "object" && row.summary !== null ? row.summary : {}) as Summary,
      }));
    },

    async saveActivities(rows: ActivityRow[]): Promise<void> {
      for (let i = 0; i < rows.length; i += CHUNK) {
        const { error } = await admin.from("garmin_activities").upsert(
          rows.slice(i, i + CHUNK).map((row) => ({
            user_id: userId,
            garmin_activity_id: row.garminActivityId,
            started_at: row.startedAt,
            sport: row.sport,
            duration_s: row.durationS,
            distance_m: row.distanceM,
            summary: row.summary,
            fetched_at: new Date().toISOString(),
          })),
          { onConflict: "user_id,garmin_activity_id" },
        );
        check(error, "garmin_activities");
      }
    },

    async saveState(patch): Promise<void> {
      const { error } = await admin.from("garmin_sync_state").upsert(
        {
          user_id: userId,
          last_run_at: patch.lastRunAt,
          last_status: patch.lastStatus,
          ...(patch.lastActivityAt ? { last_activity_at: patch.lastActivityAt } : {}),
        },
        { onConflict: "user_id" },
      );
      check(error, "garmin_sync_state");
    },
  };
}
