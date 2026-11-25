/**
 * A one-off history backfill for the Garmin sync (ADR 0090, ADR 0095): pull older activities into the store in
 * back-to-back windows, oldest first. The routine sync only reaches 90 days of activities on its first run, so the
 * coach's baselines rest on weeks, not years. Daily health is not pulled.
 *
 * It writes with the same idempotent upserts as the sync and never touches the sync state, so the routine sync is
 * unaffected and a rerun repeats nothing that matters. Each window is fetched whole before it is saved, so a stop
 * leaves no half window. A rate limit is waited out and the window fetched again, with the wait doubling each time; any
 * other stop (key, outage), or a rate limit that outlasts the retries, reports where to resume. Without a store it only
 * counts, which shows how far back Garmin serves without writing anything.
 */
import { GarminError, type GarminClient } from "./client";
import { parseActivity, type ActivityRow } from "./parse";
import { dateWindows, type GarminStore, type GarminSyncStatus } from "./sync";

export const DEFAULT_BACKFILL_DAYS = 3 * 365;
/** Days in one window of the backfill. */
export const BACKFILL_WINDOW_DAYS = 28;
const DAY_MS = 86_400_000;
const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export type BackfillWindow = { startDate: string; endDate: string; activities: number };

export type BackfillResult = {
  status: GarminSyncStatus;
  activities: number;
  /** Windows fetched in full. */
  windows: number;
  /** The start of the first window not done, to resume from; null when every window was. */
  resumeFrom: string | null;
  oldestActivity: string | null;
};

export type BackfillInput = {
  client: GarminClient;
  /** Null counts and writes nothing. */
  store: Pick<GarminStore, "saveActivities"> | null;
  /** The first day to fetch, a calendar day. */
  from: string;
  /** The last day to fetch, a calendar day. */
  to: string;
  /** Wait between windows, so a long run does not hit Garmin's limits. */
  pauseMs?: number;
  /** How many times a rate-limited window is fetched again, and the first wait before that, which doubles each time. */
  retries?: number;
  backoffMs?: number;
  sleep?: (ms: number) => Promise<void>;
  onWindow?: (window: BackfillWindow) => void;
};

export function backfillFrom(now: Date, days = DEFAULT_BACKFILL_DAYS): { from: string; to: string } {
  return { from: ymd(now.getTime() - days * DAY_MS), to: ymd(now.getTime()) };
}

export async function runGarminBackfill(input: BackfillInput): Promise<BackfillResult> {
  const { client, store, from, to, onWindow } = input;
  const pause = input.pauseMs ?? 0;
  const retries = input.retries ?? 3;
  const backoff = input.backoffMs ?? 30_000;
  const sleep = input.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const result: BackfillResult = { status: "ok", activities: 0, windows: 0, resumeFrom: null, oldestActivity: null };

  /** One window fetched whole; nothing is saved from it until it has been read. */
  async function fetchWindow(window: { startDate: string; endDate: string }): Promise<ActivityRow[]> {
    return (await client.activities(window)).map(parseActivity).filter((row): row is ActivityRow => row !== null);
  }

  for (const window of dateWindows(from, to, BACKFILL_WINDOW_DAYS)) {
    let rows: ActivityRow[] | null = null;
    for (let attempt = 0; rows === null; attempt++) {
      try {
        rows = await fetchWindow(window);
        if (store && rows.length > 0) await store.saveActivities(rows);
      } catch (error) {
        rows = null;
        if (error instanceof GarminError && error.kind === "rate_limited" && attempt < retries) {
          await sleep(backoff * 2 ** attempt);
          continue;
        }
        result.status = error instanceof GarminError && error.kind !== "endpoint" ? error.kind : "error";
        result.resumeFrom = window.startDate;
        return result;
      }
    }
    result.windows++;
    result.activities += rows.length;
    for (const row of rows) if (result.oldestActivity === null || row.startedAt < result.oldestActivity) result.oldestActivity = row.startedAt;
    onWindow?.({ startDate: window.startDate, endDate: window.endDate, activities: rows.length });
    if (pause > 0) await sleep(pause);
  }
  return result;
}
