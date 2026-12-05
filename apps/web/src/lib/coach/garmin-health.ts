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

/** The day a stamp falls on in the athlete's time zone, and its UTC day when the zone cannot be read. */
function dayIn(stamp: string, timeZone: string): string {
  try {
    return ymdInTimezone(new Date(stamp), timeZone);
  } catch {
    return stamp.slice(0, 10);
  }
}

/** The day the watch's record in an export ends: the day its activities were last stored, in the athlete's time zone. Null when none was stored, which is not an end but the lack of a record. */
export function watchRecordEnds(raw: Record<string, unknown>, timeZone: string): string | null {
  const rows = Array.isArray(raw["garmin_activities"]) ? (raw["garmin_activities"] as unknown[]) : [];
  let newest: string | null = null;
  for (const row of rows) {
    const stamp = typeof row === "object" && row !== null ? (row as Record<string, unknown>)["fetched_at"] : undefined;
    if (typeof stamp === "string" && !Number.isNaN(Date.parse(stamp)) && (newest === null || Date.parse(stamp) > Date.parse(newest))) newest = stamp;
  }
  return newest === null ? null : dayIn(newest, timeZone);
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
  return { status, savedOn: typeof fetchedAt === "string" ? dayIn(fetchedAt, timeZone) : null };
}
