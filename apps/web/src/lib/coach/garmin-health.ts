import type { SupabaseClient } from "@supabase/supabase-js";
import { ymdInTimezone } from "../dates";
import type { GarminSyncStatus } from "../garmin/sync";

/** How the athlete's Garmin sync stands: how its last run ended, the day the watch's activities were last stored, and when the sync last ran (`triedAt`) and the day that falls on in their time zone (`triedOn`). */
export type GarminHealth = { status: GarminSyncStatus | null; savedOn: string | null; triedAt?: string; triedOn?: string };

/** The last time the app tried to reach Garmin, on the athlete's own day and clock (`on`, `time` as 24-hour HH:MM), and why it could not when it could not. */
export type SyncTry = { on: string; time: string; why?: string };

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
export function garminNotice(health: GarminHealth, today: string, day: (ymd: string) => string, time?: (iso: string) => string): string | null {
  const { status, savedOn, triedAt, triedOn } = health;
  if (status === null || status === "ok") return null;
  if (savedOn !== null && savedOn >= today) return null;
  const tried = triedAt && triedOn && time ? ` Last tried ${day(triedOn)}, ${time(triedAt)}:` : "";
  return `${savedOn ? `Garmin hasn't synced since ${day(savedOn)}.` : "Garmin hasn't synced."}${tried} ${REASON[status]}`;
}

/** One line for Today: when the watch last synced, or since when it has not. `warn` is for a sync that has failed. */
export type GarminLine = { text: string; tone: "ok" | "warn" };

/**
 * The line Today shows of the sync: when the last run went through (the time when it was today, else the day), or, when the last run failed and nothing from the watch has been stored since an earlier day, since when it has not synced.
 * Nothing when there is no sync state, when the last run is not known, when it went through but its time is not known, and, as in {@link garminNotice}, when it failed but the watch was already stored today.
 */
export function garminLine(health: GarminHealth | null, today: string, labels: { day: (ymd: string) => string; time?: (iso: string) => string }): GarminLine | null {
  if (!health || health.status === null) return null;
  if (health.status === "ok") {
    if (!health.triedAt || !health.triedOn) return null;
    return { text: `Garmin synced ${health.triedOn === today && labels.time ? labels.time(health.triedAt) : labels.day(health.triedOn)}`, tone: "ok" };
  }
  if (health.savedOn !== null && health.savedOn >= today) return null;
  return { text: health.savedOn ? `Garmin hasn't synced since ${labels.day(health.savedOn)}` : "Garmin hasn't synced", tone: "warn" };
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

/** The clock time of a stamp in the athlete's time zone as HH:MM, and its UTC time when the zone cannot be read. */
function timeIn(stamp: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(stamp));
  } catch {
    return new Date(stamp).toISOString().slice(11, 16);
  }
}

/** The watch's record when Garmin could not be reached: the day it ends and the try that has just failed. */
export type WatchRecord = { endsOn: string; tried?: SyncTry };

/** A try at Garmin made at `at`, on the athlete's own day and clock, and why it failed when the code of the failure says. */
export function syncTry(at: Date, code: string, timeZone: string): SyncTry {
  const why = code !== "ok" && STATUSES.has(code) ? REASON[code as Exclude<GarminSyncStatus, "ok">] : undefined;
  return { on: dayIn(at.toISOString(), timeZone), time: timeIn(at.toISOString(), timeZone), ...(why ? { why } : {}) };
}

/** How the sync stands, read with the athlete's own client. Null when there is no sync state for them or it cannot be read. */
export async function readGarminHealth(own: SupabaseClient, userId: string, timeZone: string): Promise<GarminHealth | null> {
  const [state, newest] = await Promise.all([
    own.from("garmin_sync_state").select("last_status, last_run_at").eq("user_id", userId).maybeSingle(),
    own.from("garmin_activities").select("fetched_at").eq("user_id", userId).order("fetched_at", { ascending: false }).limit(1),
  ]);
  if (!state.data) return null;
  const status = STATUSES.has(state.data.last_status) ? (state.data.last_status as GarminSyncStatus) : null;
  const fetchedAt = newest.data?.[0]?.fetched_at;
  const ranAt = state.data.last_run_at;
  const ran = typeof ranAt === "string" && !Number.isNaN(Date.parse(ranAt)) ? { triedAt: ranAt, triedOn: dayIn(ranAt, timeZone) } : {};
  return { status, savedOn: typeof fetchedAt === "string" ? dayIn(fetchedAt, timeZone) : null, ...ran };
}
