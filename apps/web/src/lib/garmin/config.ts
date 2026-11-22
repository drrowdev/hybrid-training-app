/**
 * Server configuration for the Garmin sync (ADR 0090). The Personal API key belongs to one account,
 * named by `GARMIN_PERSONAL_USER_ID`; `GARMIN_PERSONAL_KEY_EXPIRES_ON` (YYYY-MM-DD) lets the sync
 * report a key that is about to lapse and stop calling Garmin once it has.
 */
const DAY_MS = 86_400_000;
export const EXPIRY_WARNING_DAYS = 14;

export type GarminConfig =
  | { kind: "ready"; apiKey: string; userId: string; daysLeft: number | null }
  | { kind: "key_missing"; userId: string | null }
  | { kind: "key_rejected"; userId: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function garminConfigFromEnv(env: Record<string, string | undefined>, now: Date): GarminConfig {
  const userId = env.GARMIN_PERSONAL_USER_ID?.trim() ?? "";
  const apiKey = env.GARMIN_PERSONAL_API_KEY?.trim() ?? "";
  if (!UUID.test(userId)) return { kind: "key_missing", userId: null };
  if (!apiKey) return { kind: "key_missing", userId };

  const expiresOn = env.GARMIN_PERSONAL_KEY_EXPIRES_ON?.trim();
  if (!expiresOn) return { kind: "ready", apiKey, userId, daysLeft: null };
  if (!DAY.test(expiresOn) || !Number.isFinite(Date.parse(`${expiresOn}T00:00:00Z`))) return { kind: "key_missing", userId };
  const daysLeft = Math.floor((Date.parse(`${expiresOn}T23:59:59Z`) - now.getTime()) / DAY_MS);
  return daysLeft < 0 ? { kind: "key_rejected", userId } : { kind: "ready", apiKey, userId, daysLeft };
}
