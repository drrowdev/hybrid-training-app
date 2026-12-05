import type { SupabaseClient } from "@supabase/supabase-js";
import { ymdInTimezone } from "../dates";
import type { GarminSyncStatus } from "../garmin/sync";

/** How the athlete's Garmin sync stands: how its last run ended, and the day the watch's activities were last stored. */
export type GarminHealth = { status: GarminSyncStatus | null; savedOn: string | null };

const STATUSES: ReadonlySet<string> = new Set<GarminSyncStatus>(["ok", "key_missing", "key_rejected", "rate_limited", "unavailable", "error"]);

const REASON: Record<Exclude<GarminSyncStatus, "ok">, string> = {
  unavailable: "Garmin couldn't be reached.",
  key_rejected: "Garmin rejected the key.",
  key_missing: "No Garmin key is set.",
  rate_limited: "Garmin is limiting requests.",
  error: "Garmin sent a reply the app couldn't read.",
};

/**
 * What the athlete is told when the last sync failed and nothing from the watch has been stored since an earlier day: that Garmin has not synced since that day, and why. A failure on the day the watch was last read is not worth
 * saying, since the next sync is made when the app is opened. Nothing when the sync is fine or has never run.
 */
export function garminNotice(health: GarminHealth, today: string, day: (ymd: string) => string): string | null {
  const { status, savedOn } = health;
  if (status === null || status === "ok") return null;
  if (savedOn !== null && savedOn >= today) return null;
  return `${savedOn ? `Garmin hasn't synced since ${day(savedOn)}.` : "Garmin hasn't synced."} ${REASON[status]}`;
}

/** How the sync stands, read with the athlete's own client. Null when there is no sync state for them or it cannot be read. */
export async function readGarminHealth(own: SupabaseClient, userId: string, timeZone: string): Promise<GarminHealth | null> {
  const [state, newest] = await Promise.all([
    own.from("garmin_sync_state").select("last_status").eq("user_id", userId).maybeSingle(),
    own.from("garmin_activities").select("fetched_at").eq("user_id", userId).order("fetched_at", { ascending: false }).limit(1),
  ]);
  if (!state.data) return null;
  const status = STATUSES.has(state.data.last_status) ? (state.data.last_status as GarminSyncStatus) : null;
  const fetchedAt = newest.data?.[0]?.fetched_at;
  let savedOn: string | null = null;
  if (typeof fetchedAt === "string") {
    try {
      savedOn = ymdInTimezone(new Date(fetchedAt), timeZone);
    } catch {
      savedOn = fetchedAt.slice(0, 10);
    }
  }
  return { status, savedOn };
}
