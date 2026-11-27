/**
 * Brings the athlete's Garmin activities up to date before the coach reads them (ADR 0096). The daily sync runs in the morning, so a week's last day, or anything since, is not in the store when a note
 * is written in the evening, and a coach that plans from a week with its last day missing starts the next one too low. A note is written only from a sync that has just run.
 */
import type { GarminClient } from "./client";
import { garminConfigFromEnv } from "./config";
import { runGarminSync, type GarminStore } from "./sync";

/** `synced` is false when the athlete has no Garmin to bring up to date. A failure is named by the sync's own status code. */
export type Freshened = { ok: true; synced: boolean } | { ok: false; code: string };

export async function syncOwnerGarmin(input: {
  env: Record<string, string | undefined>;
  userId: string;
  now?: Date;
  client: (apiKey: string) => GarminClient;
  store: GarminStore;
}): Promise<Freshened> {
  const now = input.now ?? new Date();
  const config = garminConfigFromEnv(input.env, now);
  // The key belongs to one account: for anyone else there is nothing of Garmin's to bring up to date. An id is the same id in upper or lower case.
  if (config.userId?.toLowerCase() !== input.userId.toLowerCase()) return { ok: true, synced: false };
  if (config.kind !== "ready") return { ok: false, code: config.kind };
  try {
    const result = await runGarminSync({ client: input.client(config.apiKey), store: input.store, now });
    return result.status === "ok" ? { ok: true, synced: true } : { ok: false, code: result.status };
  } catch {
    return { ok: false, code: "error" };
  }
}
