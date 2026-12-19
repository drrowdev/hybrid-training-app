import { ymdInTimezone } from "../dates";
import { coachConfigForApp } from "./app-config";
import { storedLedger, type CoachStore } from "./coach-store";
import { CoachConfigError } from "./config";
import { MAX_IMAGE_BYTES, readImage, sniffImage } from "./image-read";
import { askUntil, type AzureConfig, type ProviderDeps } from "./provider";
import type { ReplyStore } from "./reply-store";
import type { Ask } from "./week-run";

export type ImageRequest = { status: number; body: { kind: string; [key: string]: unknown } };

export type ImageDeps = {
  deadline?: number;
  /** The coach's state and spend for the athlete the request is for. Nothing else of theirs is read. */
  store: Pick<CoachStore, "state" | "spentInMonth">;
  replies: Pick<ReplyStore, "keepCost">;
  env: Record<string, string | undefined>;
  ask?: (config: AzureConfig, call: Parameters<Ask>[0], deps: ProviderDeps) => ReturnType<Ask>;
  now?: Date;
  /** The athlete's timezone, for the day the spend is counted on. */
  timezone?: string;
};

/**
 * What the model is given of an image: a short reading at the lighter setting of the routine tier. A request is allowed two minutes in all, so one retry at most, and each try is shorter than half of it.
 */
const IMAGE_CALL_TIMEOUT_MS = 50_000;
export const imageConfig = (env: ImageDeps["env"]): AzureConfig => ({ ...coachConfigForApp(env), maxOutputTokens: 2500, reasoningEffort: "low", timeoutMs: IMAGE_CALL_TIMEOUT_MS, maxRetries: 1 });

const reply = (status: number, kind: string, more: Record<string, unknown> = {}): ImageRequest => ({ status, body: { kind, ...more } });

/** One line for why an image was not taken or gave no text: its kind and its size, and nothing of what it held. */
export function logImageRefused(kind: string, bytes: number): void {
  console.error(JSON.stringify({ event: "coach_image_refused", kind, bytes }));
}

function dayOf(deps: ImageDeps): string {
  const now = deps.now ?? new Date();
  try {
    return deps.timezone ? ymdInTimezone(now, deps.timezone) : now.toISOString().slice(0, 10);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

/**
 * Reads the training in an image the athlete attached into plain text, for them to check and send as they would anything they tell the coach. Nothing is changed in their plan and nothing of the image or the text is kept: the
 * only thing kept is what the model cost, and the browser is told what was read. The image is held to the types and the size the app takes before anything else, and the model is asked only for an athlete who has chosen to share.
 */
export async function imageRequest(deps: ImageDeps, upload: { bytes: Uint8Array } | null): Promise<ImageRequest> {
  const deadline = deps.deadline ?? Date.now() + 110_000;
  const bytes = upload?.bytes ?? new Uint8Array();
  if (bytes.length > MAX_IMAGE_BYTES) {
    logImageRefused("too_large", bytes.length);
    return reply(413, "too_large");
  }
  if (!sniffImage(bytes)) {
    logImageRefused("invalid", bytes.length);
    return reply(400, "invalid");
  }

  const state = await deps.store.state();
  if (!state) return reply(404, "no_coach");
  if (!state.shared) return reply(200, "stopped", { reason: "not_shared" });
  let config: AzureConfig;
  try {
    config = imageConfig(deps.env);
  } catch (error) {
    if (error instanceof CoachConfigError) return reply(503, "not_set_up");
    throw error;
  }

  // What the model costs is counted as it is billed, and not from what comes back: a reading that was paid for and then refused has a cost and no result.
  let billed = 0;
  const ledger = storedLedger(deps.store, (amount) => { billed += amount; });
  const ask: Ask = (call) => askUntil(deadline, deps.ask)(config, call, { ledger });
  const read = await readImage({ bytes, today: dayOf(deps), ask });
  const spent = Math.max(read.costUsd, billed);
  if (spent > 0) await deps.replies.keepCost(spent).then(() => ledger.persisted(spent), () => console.error("Coach image cost not saved"));

  switch (read.status) {
    case "read": return reply(200, "read", { text: read.text });
    case "nothing": logImageRefused("nothing", bytes.length); return reply(200, "nothing");
    case "too_long": logImageRefused("too_long", bytes.length); return reply(200, "too_long");
    case "failed": return reply(200, "failed", { code: read.code });
  }
}
