/**
 * Brings the athlete's Garmin activities up to date before the coach reads them (ADR 0096). The daily sync runs in the morning, so a week's last day, or anything since, is not in the store when a note
 * is written in the evening, and a coach that plans from a week with its last day missing starts the next one too low. A note is written only from a sync that has just run. The same is done when the athlete opens the app, so that
 * what the watch recorded since the morning's sync is there to be matched and recorded.
 */
import type { GarminClient } from "./client";
import { garminConfigFromEnv } from "./config";
import { runGarminSync, type GarminStore } from "./sync";

/** Named defaults for a sync made because the athlete opened the app: it leaves a sync that ran within this long alone, and gives up on one that takes longer than the budget so that what the app does next is not held. */
export const OPEN_SYNC_GAP_MS = 5 * 60 * 1000;
export const OPEN_SYNC_BUDGET_MS = 25_000;
/** How long a sync that failed is left alone by one made because the app was opened: Garmin limits a key that keeps failing to get a token (a forum report is 20 hours after five), and a request every few minutes while it is down is the way to be limited. */
export const OPEN_SYNC_FAILED_GAP_MS = 30 * 60 * 1000;

/** `synced` is false when the athlete has no Garmin to bring up to date. A failure is named by the sync's own status code. `ran` is set when Garmin was asked in this call: not when the key is not the athlete's, not when it was not usable, and not when a run within the gap was taken as current. */
export type Freshened = { ok: true; synced: boolean; ran?: true } | { ok: false; code: string; ran?: true };

function within<T>(ms: number, run: Promise<T>): Promise<T | "late"> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"late">((resolve) => { timer = setTimeout(() => resolve("late"), ms); });
  return Promise.race([run, late]).finally(() => clearTimeout(timer));
}

export async function syncOwnerGarmin(input: {
  env: Record<string, string | undefined>;
  userId: string;
  now?: Date;
  client: (apiKey: string) => GarminClient;
  store: GarminStore;
  /** When set, a run that ended within this long is taken as current, or as failed if it failed, and Garmin is not asked again. */
  minGapMs?: number;
  /** When set, a run that failed is left alone this long, in place of `minGapMs`, which is for one that did not. */
  failedGapMs?: number;
  /** When set, a sync that is not done in this long is given up on and reported as unavailable. */
  budgetMs?: number;
}): Promise<Freshened> {
  const now = input.now ?? new Date();
  const config = garminConfigFromEnv(input.env, now);
  // The key belongs to one account: for anyone else there is nothing of Garmin's to bring up to date. An id is the same id in upper or lower case.
  if (config.userId?.toLowerCase() !== input.userId.toLowerCase()) return { ok: true, synced: false };
  if (config.kind !== "ready") return { ok: false, code: config.kind };
  let ran = false;
  try {
    if (input.minGapMs !== undefined) {
      const last = await input.store.state();
      const ranAt = Date.parse(last?.lastRunAt ?? "");
      const gap = last?.lastStatus === "ok" ? input.minGapMs : (input.failedGapMs ?? input.minGapMs);
      if (now.getTime() - ranAt < gap) return last?.lastStatus === "ok" ? { ok: true, synced: true } : { ok: false, code: last?.lastStatus ?? "error" };
    }
    const client = input.client(config.apiKey);
    ran = true;
    const run = runGarminSync({ client, store: input.store, now });
    const result = input.budgetMs === undefined ? await run : await within(input.budgetMs, run);
    if (result === "late") {
      console.warn(JSON.stringify({ event: "garmin_sync_failed", status: "unavailable", failure: { network: "over_budget" } }));
      return { ok: false, code: "unavailable", ran: true };
    }
    if (result.status !== "ok") console.warn(JSON.stringify({ event: "garmin_sync_failed", status: result.status, ...(result.failure ? { failure: result.failure } : {}) }));
    return result.status === "ok" ? { ok: true, synced: true, ran: true } : { ok: false, code: result.status, ran: true };
  } catch {
    return { ok: false, code: "error", ...(ran ? { ran: true as const } : {}) };
  }
}
