/**
 * A one-off history backfill for the Garmin sync (ADR 0090, ADR 0095): pull older activities and daily health into
 * the store in back-to-back windows, oldest first. The routine sync only reaches 90 days of activities and 27 days of
 * health on its first run, so the coach's baselines and recovery thresholds rest on weeks, not years.
 *
 * It writes with the same idempotent upserts as the sync and never touches the sync state, so the routine sync is
 * unaffected and a rerun repeats nothing that matters. Each window is fetched whole before it is saved, so a stop
 * leaves no half window. A rate limit is waited out and the window fetched again, with the wait doubling each time; any
 * other stop (key, outage), or a rate limit that outlasts the retries, reports where to resume. Without a store it only
 * counts, which shows how far back Garmin serves without writing anything.
 */
import { GarminError, type GarminClient } from "./client";
import {
  DAILY_SUMMARY_KEYS, mergeDaily, parseActivity, parseDailyEntries, SLEEP_KEYS,
  type ActivityRow, type DailyEntry, type DailyKind, type DailyRow,
} from "./parse";
import { dateWindows, HEALTH_WINDOW_DAYS, type GarminStore, type GarminSyncStatus } from "./sync";

export const DEFAULT_BACKFILL_DAYS = 3 * 365;
const DAY_MS = 86_400_000;
const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const refused = (part: string, error: GarminError) => (error.status === undefined ? part : `${part}:${error.status}`);

export type BackfillWindow = { startDate: string; endDate: string; activities: number; healthDays: number };

export type BackfillResult = {
  status: GarminSyncStatus;
  activities: number;
  healthDays: number;
  /** Windows fetched in full. */
  windows: number;
  /** Parts Garmin refused, named with its HTTP status. */
  skipped: string[];
  /** The start of the first window not done, to resume from; null when every window was. */
  resumeFrom: string | null;
  oldestActivity: string | null;
  oldestHealthDay: string | null;
};

export type BackfillInput = {
  client: GarminClient;
  /** Null counts and writes nothing. */
  store: Pick<GarminStore, "saveActivities" | "saveDays"> | null;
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
  const result: BackfillResult = { status: "ok", activities: 0, healthDays: 0, windows: 0, skipped: [], resumeFrom: null, oldestActivity: null, oldestHealthDay: null };
  const skip = (name: string) => { if (!result.skipped.includes(name)) result.skipped.push(name); };
  const allowed: Partial<Record<DailyKind, ReadonlySet<string>>> = { sleep: SLEEP_KEYS, daily: DAILY_SUMMARY_KEYS };

  /** One window fetched whole; nothing is saved from it until every part has been read. */
  async function fetchWindow(window: { startDate: string; endDate: string }): Promise<{ rows: ActivityRow[]; days: DailyRow[] }> {
    const rows = (await client.activities(window)).map(parseActivity).filter((row): row is ActivityRow => row !== null);
    const entries: Record<DailyKind, DailyEntry[]> = { sleep: [], hrv: [], stress: [], daily: [] };
    for (const kind of ["sleep", "hrv", "stress", "daily"] as const) {
      try {
        entries[kind].push(...parseDailyEntries(await client[kind](window), allowed[kind]));
      } catch (error) {
        if (!(error instanceof GarminError) || error.kind !== "endpoint") throw error;
        skip(refused(kind, error));
      }
    }
    return { rows, days: mergeDaily((Object.keys(entries) as DailyKind[]).map((kind) => ({ kind, entries: entries[kind] }))) };
  }

  for (const window of dateWindows(from, to, HEALTH_WINDOW_DAYS)) {
    let fetched: { rows: ActivityRow[]; days: DailyRow[] } | null = null;
    for (let attempt = 0; fetched === null; attempt++) {
      try {
        fetched = await fetchWindow(window);
        if (store) {
          if (fetched.rows.length > 0) await store.saveActivities(fetched.rows);
          if (fetched.days.length > 0) await store.saveDays(fetched.days);
        }
      } catch (error) {
        fetched = null;
        if (error instanceof GarminError && error.kind === "rate_limited" && attempt < retries) {
          await sleep(backoff * 2 ** attempt);
          continue;
        }
        result.status = error instanceof GarminError && error.kind !== "endpoint" ? error.kind : "error";
        result.resumeFrom = window.startDate;
        return result;
      }
    }
    const { rows, days } = fetched;
    result.windows++;
    result.activities += rows.length;
    result.healthDays += days.length;
    for (const row of rows) if (result.oldestActivity === null || row.startedAt < result.oldestActivity) result.oldestActivity = row.startedAt;
    for (const day of days) if (result.oldestHealthDay === null || day.day < result.oldestHealthDay) result.oldestHealthDay = day.day;
    onWindow?.({ startDate: window.startDate, endDate: window.endDate, activities: rows.length, healthDays: days.length });
    if (pause > 0) await sleep(pause);
  }
  return result;
}
