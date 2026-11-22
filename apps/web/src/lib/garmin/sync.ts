/**
 * One Garmin sync run (ADR 0090): pull activities and daily health since the last run into the
 * store, idempotently, and report counts and a status code. The client and the store are injected so
 * the run is testable without Garmin or a database.
 */
import { GarminError, type GarminClient } from "./client";
import {
  DAILY_SUMMARY_KEYS, mergeDaily, parseActivity, parseActivityDetail, parseDailyEntries, SLEEP_KEYS, withDetail,
  type ActivityRow, type DailyKind, type DailyRow, type DailyEntry,
} from "./parse";

export type GarminSyncStatus = "ok" | "key_missing" | "key_rejected" | "rate_limited" | "unavailable" | "error";

export interface GarminState {
  lastActivityAt: string | null;
  lastHealthDay: string | null;
}

export interface GarminStore {
  state(): Promise<GarminState | null>;
  saveActivities(rows: ActivityRow[]): Promise<void>;
  saveDays(rows: DailyRow[]): Promise<void>;
  saveState(patch: Partial<GarminState> & { lastRunAt: string; lastStatus: GarminSyncStatus }): Promise<void>;
}

export interface GarminSyncResult {
  status: GarminSyncStatus;
  activities: number;
  healthDays: number;
  lapsFetched: number;
  /** Parts Garmin refused or returned empty, named with its HTTP status: `laps:404`, `hrv:403`, `laps:empty`. */
  skipped: string[];
}

export const ACTIVITY_OVERLAP_DAYS = 3;
export const FIRST_ACTIVITY_DAYS = 90;
export const HEALTH_DAYS = 14;
export const FIRST_HEALTH_DAYS = 27;
export const MAX_HEALTH_DAYS = 90;
export const HEALTH_WINDOW_DAYS = 28;
export const LAPS_PER_RUN = 40;

const DAY_MS = 86_400_000;
const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const dayMs = (day: string) => Date.parse(`${day}T00:00:00Z`);
/** Names a refused part with Garmin's HTTP status, for example `laps:404`. */
const refused = (part: string, error: GarminError) => (error.status === undefined ? part : `${part}:${error.status}`);

/** Back-to-back windows of at most `windowDays` days covering `from` to `to`, both inclusive. */
export function dateWindows(from: string, to: string, windowDays: number): Array<{ startDate: string; endDate: string }> {
  const out: Array<{ startDate: string; endDate: string }> = [];
  const end = dayMs(to);
  for (let start = dayMs(from); start <= end; start += windowDays * DAY_MS) {
    out.push({ startDate: ymd(start), endDate: ymd(Math.min(end, start + (windowDays - 1) * DAY_MS)) });
  }
  return out;
}

export async function runGarminSync(input: { client: GarminClient; store: GarminStore; now: Date }): Promise<GarminSyncResult> {
  const { client, store, now } = input;
  const result: GarminSyncResult = { status: "ok", activities: 0, healthDays: 0, lapsFetched: 0, skipped: [] };
  const skip = (name: string) => { if (!result.skipped.includes(name)) result.skipped.push(name); };
  const today = ymd(now.getTime());

  try {
    const state = await store.state();

    const activityFrom = state?.lastActivityAt
      ? ymd(Date.parse(state.lastActivityAt) - ACTIVITY_OVERLAP_DAYS * DAY_MS)
      : ymd(now.getTime() - FIRST_ACTIVITY_DAYS * DAY_MS);
    const listed = (await client.activities({ startDate: activityFrom, endDate: today }))
      .map(parseActivity)
      .filter((row): row is ActivityRow => row !== null)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));

    const rows: ActivityRow[] = [];
    for (const [index, row] of listed.entries()) {
      if (index >= LAPS_PER_RUN) { rows.push(row); continue; }
      try {
        const detail = parseActivityDetail(await client.activityDetail(row.garminActivityId));
        if (detail.laps.length === 0) skip("laps:empty");
        else result.lapsFetched++;
        rows.push(withDetail(row, detail));
      } catch (error) {
        if (!(error instanceof GarminError) || error.kind !== "endpoint") throw error;
        skip(refused("laps", error));
        rows.push(row);
      }
    }
    if (rows.length > 0) await store.saveActivities(rows);
    result.activities = rows.length;

    const healthFrom = state?.lastHealthDay
      ? ymd(Math.max(
        now.getTime() - MAX_HEALTH_DAYS * DAY_MS,
        Math.min(dayMs(state.lastHealthDay) - ACTIVITY_OVERLAP_DAYS * DAY_MS, now.getTime() - HEALTH_DAYS * DAY_MS),
      ))
      : ymd(now.getTime() - FIRST_HEALTH_DAYS * DAY_MS);
    const entries: Record<DailyKind, DailyEntry[]> = { sleep: [], hrv: [], stress: [], daily: [] };
    const allowed: Partial<Record<DailyKind, ReadonlySet<string>>> = { sleep: SLEEP_KEYS, daily: DAILY_SUMMARY_KEYS };
    for (const window of dateWindows(healthFrom, today, HEALTH_WINDOW_DAYS)) {
      for (const kind of ["sleep", "hrv", "stress", "daily"] as const) {
        try {
          entries[kind].push(...parseDailyEntries(await client[kind](window), allowed[kind]));
        } catch (error) {
          if (!(error instanceof GarminError) || error.kind !== "endpoint") throw error;
          skip(refused(kind, error));
        }
      }
    }
    const days = mergeDaily((Object.keys(entries) as DailyKind[]).map((kind) => ({ kind, entries: entries[kind] })));
    if (days.length > 0) await store.saveDays(days);
    result.healthDays = days.length;

    const newest = rows.reduce<string | null>((max, row) => (max === null || row.startedAt > max ? row.startedAt : max), null);
    await store.saveState({
      lastRunAt: now.toISOString(),
      lastStatus: "ok",
      ...(newest && (!state?.lastActivityAt || newest > state.lastActivityAt) ? { lastActivityAt: newest } : {}),
      ...(days.length > 0 && (!state?.lastHealthDay || days[days.length - 1]!.day > state.lastHealthDay)
        ? { lastHealthDay: days[days.length - 1]!.day } : {}),
    });
    return result;
  } catch (error) {
    result.status = error instanceof GarminError && error.kind !== "endpoint" ? error.kind : "error";
    await store.saveState({ lastRunAt: now.toISOString(), lastStatus: result.status }).catch(() => undefined);
    return result;
  }
}
