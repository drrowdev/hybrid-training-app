import { describe, expect, it } from "vitest";
import { garminConfigFromEnv } from "./config";

const NOW = new Date("2026-11-21T12:00:00Z");
const USER = "11111111-2222-3333-4444-555555555555";
const base = { GARMIN_PERSONAL_API_KEY: "k", GARMIN_PERSONAL_USER_ID: USER };

describe("garminConfigFromEnv", () => {
  it("is ready with the key and the account, and counts down to an expiry date", () => {
    expect(garminConfigFromEnv(base, NOW)).toEqual({ kind: "ready", apiKey: "k", userId: USER, daysLeft: null });
    expect(garminConfigFromEnv({ ...base, GARMIN_PERSONAL_KEY_EXPIRES_ON: "2026-12-05" }, NOW)).toMatchObject({ kind: "ready", daysLeft: 14 });
    expect(garminConfigFromEnv({ ...base, GARMIN_PERSONAL_KEY_EXPIRES_ON: "2026-11-21" }, NOW)).toMatchObject({ kind: "ready", daysLeft: 0 });
  });

  it("stops calling Garmin once the key has expired", () => {
    expect(garminConfigFromEnv({ ...base, GARMIN_PERSONAL_KEY_EXPIRES_ON: "2026-11-20" }, NOW)).toEqual({ kind: "key_rejected", userId: USER });
  });

  it("reports a missing key or account, and treats an unreadable expiry date as unusable", () => {
    expect(garminConfigFromEnv({ GARMIN_PERSONAL_USER_ID: USER }, NOW)).toEqual({ kind: "key_missing", userId: USER });
    expect(garminConfigFromEnv({ GARMIN_PERSONAL_API_KEY: "k" }, NOW)).toEqual({ kind: "key_missing", userId: null });
    expect(garminConfigFromEnv({ ...base, GARMIN_PERSONAL_USER_ID: "not-a-uuid" }, NOW)).toEqual({ kind: "key_missing", userId: null });
    expect(garminConfigFromEnv({ ...base, GARMIN_PERSONAL_KEY_EXPIRES_ON: "next spring" }, NOW)).toEqual({ kind: "key_missing", userId: USER });
  });
});
