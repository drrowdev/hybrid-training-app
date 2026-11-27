import { describe, expect, it, vi } from "vitest";
import { GarminError, type GarminClient } from "./client";
import { syncOwnerGarmin } from "./owner-sync";
import type { GarminStore } from "./sync";

const USER = "abcdef01-2222-3333-4444-555555555555";
const NOW = new Date("2026-12-06T19:00:00Z");
const ENV = { GARMIN_PERSONAL_API_KEY: "the-key", GARMIN_PERSONAL_USER_ID: USER };

function deps(listed: unknown[] | Error = []) {
  const activities = vi.fn(async (): Promise<unknown[]> => { if (listed instanceof Error) throw listed; return listed; });
  const client = { activities, activityDetail: vi.fn(async () => ({})) } as unknown as GarminClient;
  const makeClient = vi.fn<(apiKey: string) => GarminClient>(() => client);
  const saveState = vi.fn(async () => undefined);
  const store: GarminStore = { state: async () => null, saveActivities: async () => undefined, saveState };
  return { makeClient, store, saveState, activities };
}

describe("bringing the athlete's Garmin activities up to date before the coach reads them", () => {
  it("syncs with the key for their account, and says the data is current", async () => {
    const { makeClient, store, saveState, activities } = deps();
    expect(await syncOwnerGarmin({ env: ENV, userId: USER, now: NOW, client: makeClient, store })).toEqual({ ok: true, synced: true });
    expect(makeClient).toHaveBeenCalledWith("the-key");
    expect(activities).toHaveBeenCalledTimes(1);
    expect(saveState).toHaveBeenCalledWith(expect.objectContaining({ lastStatus: "ok", lastRunAt: NOW.toISOString() }));
  });

  it("takes an id in upper case for the same athlete", async () => {
    const { makeClient, store } = deps();
    const upper = { ...ENV, GARMIN_PERSONAL_USER_ID: USER.toUpperCase() };
    expect(await syncOwnerGarmin({ env: upper, userId: USER, now: NOW, client: makeClient, store })).toEqual({ ok: true, synced: true });
    expect(await syncOwnerGarmin({ env: ENV, userId: USER.toUpperCase(), now: NOW, client: makeClient, store })).toEqual({ ok: true, synced: true });
  });

  it("has nothing to bring up to date for an athlete the key is not for, and calls nothing", async () => {
    const { makeClient, store } = deps();
    const other = "99999999-2222-3333-4444-555555555555";
    expect(await syncOwnerGarmin({ env: ENV, userId: other, now: NOW, client: makeClient, store })).toEqual({ ok: true, synced: false });
    expect(await syncOwnerGarmin({ env: {}, userId: USER, now: NOW, client: makeClient, store })).toEqual({ ok: true, synced: false });
    expect(makeClient).not.toHaveBeenCalled();
  });

  it("cannot say the data is current when their own key is missing or has lapsed, and calls nothing", async () => {
    const { makeClient, store } = deps();
    expect(await syncOwnerGarmin({ env: { GARMIN_PERSONAL_USER_ID: USER }, userId: USER, now: NOW, client: makeClient, store })).toEqual({ ok: false, code: "key_missing" });
    expect(await syncOwnerGarmin({ env: { ...ENV, GARMIN_PERSONAL_KEY_EXPIRES_ON: "2026-12-01" }, userId: USER, now: NOW, client: makeClient, store })).toEqual({ ok: false, code: "key_rejected" });
    expect(makeClient).not.toHaveBeenCalled();
  });

  it("cannot say the data is current when Garmin refuses or fails, and names why", async () => {
    for (const kind of ["rate_limited", "key_rejected", "unavailable"] as const) {
      const { makeClient, store } = deps(new GarminError(kind));
      expect(await syncOwnerGarmin({ env: ENV, userId: USER, now: NOW, client: makeClient, store })).toEqual({ ok: false, code: kind });
    }
    const broken = deps();
    broken.makeClient.mockImplementation(() => { throw new Error("no client"); });
    expect(await syncOwnerGarmin({ env: ENV, userId: USER, now: NOW, client: broken.makeClient, store: broken.store })).toEqual({ ok: false, code: "error" });
  });
});
