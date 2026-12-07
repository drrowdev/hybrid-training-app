/**
 * One Garmin sync run (ADR 0090): pull activities since the last run into the store, idempotently,
 * and report counts and a status code. Daily health (sleep, HRV, resting heart rate, stress) is not
 * pulled or kept. The client and the store are injected so
 * the run is testable without Garmin or a database.
 */
import { GarminError, type GarminClient, type GarminFailureDetail } from "./client";
import { parseActivity, parseActivityDetail, withDetail, type ActivityRow } from "./parse";

export type GarminSyncStatus = "ok" | "key_missing" | "key_rejected" | "rate_limited" | "unavailable" | "error";

export interface GarminState {
  lastActivityAt: string | null;
  /** When the last run ended and how, so that a caller can leave a sync that has just run alone. Absent from a store that does not keep them. */
  lastRunAt?: string | null;
  lastStatus?: GarminSyncStatus | null;
}

export interface GarminStore {
  state(): Promise<GarminState | null>;
  saveActivities(rows: ActivityRow[]): Promise<void>;
  saveState(patch: Partial<GarminState> & { lastRunAt: string; lastStatus: GarminSyncStatus }): Promise<void>;
}

export interface GarminSyncResult {
  status: GarminSyncStatus;
  activities: number;
  lapsFetched: number;
  /** Parts Garmin refused or returned empty, named with its HTTP status: `laps:404`, `laps:empty`. */
  skipped: string[];
  /** Where the run failed, when it did and it is known: the request, Garmin's HTTP status, its ray id and the code of a network error. No content. */
  failure?: GarminFailureDetail;
}

export const ACTIVITY_OVERLAP_DAYS = 3;
export const FIRST_ACTIVITY_DAYS = 90;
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
  const result: GarminSyncResult = { status: "ok", activities: 0, lapsFetched: 0, skipped: [] };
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

    const newest = rows.reduce<string | null>((max, row) => (max === null || row.startedAt > max ? row.startedAt : max), null);
    await store.saveState({
      lastRunAt: now.toISOString(),
      lastStatus: "ok",
      ...(newest && (!state?.lastActivityAt || newest > state.lastActivityAt) ? { lastActivityAt: newest } : {}),
    });
    return result;
  } catch (error) {
    result.status = error instanceof GarminError && error.kind !== "endpoint" ? error.kind : "error";
    if (error instanceof GarminError && Object.keys(error.detail).length > 0) result.failure = error.detail;
    await store.saveState({ lastRunAt: now.toISOString(), lastStatus: result.status }).catch(() => undefined);
    return result;
  }
}
