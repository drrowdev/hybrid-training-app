/**
 * Supabase-backed store for the Garmin sync (ADR 0090). Takes the service-role client: the tables
 * accept writes from no other role. Failures carry the database error code, never row content.
 */
import type { createAdmin } from "@/lib/supabase/server";
import type { ActivityRow, DailyRow } from "./parse";
import type { GarminState, GarminStore } from "./sync";

type Admin = ReturnType<typeof createAdmin>;
const CHUNK = 100;

function check(error: { code?: string } | null, table: string): void {
  if (error) throw new Error(`${table} write failed (${error.code ?? "unknown"})`);
}

export function garminStore(admin: Admin, userId: string): GarminStore {
  return {
    async state(): Promise<GarminState | null> {
      const { data, error } = await admin
        .from("garmin_sync_state").select("last_activity_at, last_health_day").eq("user_id", userId).maybeSingle();
      check(error, "garmin_sync_state");
      return data ? { lastActivityAt: data.last_activity_at ?? null, lastHealthDay: data.last_health_day ?? null } : null;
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

    async saveDays(rows: DailyRow[]): Promise<void> {
      for (let i = 0; i < rows.length; i += CHUNK) {
        const { error } = await admin.from("garmin_daily_health").upsert(
          rows.slice(i, i + CHUNK).map((row) => ({
            user_id: userId, day: row.day, summary: row.summary, fetched_at: new Date().toISOString(),
          })),
          { onConflict: "user_id,day" },
        );
        check(error, "garmin_daily_health");
      }
    },

    async saveState(patch): Promise<void> {
      const { error } = await admin.from("garmin_sync_state").upsert(
        {
          user_id: userId,
          last_run_at: patch.lastRunAt,
          last_status: patch.lastStatus,
          ...(patch.lastActivityAt ? { last_activity_at: patch.lastActivityAt } : {}),
          ...(patch.lastHealthDay ? { last_health_day: patch.lastHealthDay } : {}),
        },
        { onConflict: "user_id" },
      );
      check(error, "garmin_sync_state");
    },
  };
}
