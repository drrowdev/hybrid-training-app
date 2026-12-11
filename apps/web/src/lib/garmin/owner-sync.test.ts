import { describe, expect, it, vi } from "vitest";
import { GarminError, type GarminClient } from "./client";
import { OPEN_SYNC_BUDGET_MS, OPEN_SYNC_FAILED_GAP_MS, OPEN_SYNC_GAP_MS, syncOwnerGarmin } from "./owner-sync";
import type { GarminState, GarminStore } from "./sync";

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
  it("syncs with the key for their account, says the data is current, and says Garmin was asked", async () => {
    const { makeClient, store, saveState, activities } = deps();
    expect(await syncOwnerGarmin({ env: ENV, userId: USER, now: NOW, client: makeClient, store })).toEqual({ ok: true, synced: true, ran: true });
    expect(makeClient).toHaveBeenCalledWith("the-key");
    expect(activities).toHaveBeenCalledTimes(1);
    expect(saveState).toHaveBeenCalledWith(expect.objectContaining({ lastStatus: "ok", lastRunAt: NOW.toISOString() }));
  });

  it("takes an id in upper case for the same athlete", async () => {
    const { makeClient, store } = deps();
    const upper = { ...ENV, GARMIN_PERSONAL_USER_ID: USER.toUpperCase() };
    expect(await syncOwnerGarmin({ env: upper, userId: USER, now: NOW, client: makeClient, store })).toEqual({ ok: true, synced: true, ran: true });
    expect(await syncOwnerGarmin({ env: ENV, userId: USER.toUpperCase(), now: NOW, client: makeClient, store })).toEqual({ ok: true, synced: true, ran: true });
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

  it("cannot say the data is current when Garmin refuses or fails, names why, and says Garmin was asked", async () => {
    for (const kind of ["rate_limited", "key_rejected", "unavailable"] as const) {
      const { makeClient, store } = deps(new GarminError(kind));
      expect(await syncOwnerGarmin({ env: ENV, userId: USER, now: NOW, client: makeClient, store })).toEqual({ ok: false, code: kind, ran: true });
    }
    // A client that cannot be made is not a try at Garmin.
    const broken = deps();
    broken.makeClient.mockImplementation(() => { throw new Error("no client"); });
    expect(await syncOwnerGarmin({ env: ENV, userId: USER, now: NOW, client: broken.makeClient, store: broken.store })).toEqual({ ok: false, code: "error" });
  });
  it("logs where a failed sync failed, once and without content, and logs nothing when it worked: the athlete is told only that Garmin is down", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const detail = { stage: "token" as const, ray: "a64b2c931f4556f1-DUB" };
    const { makeClient, store } = deps(new GarminError("unavailable", 500, detail));
    expect(await syncOwnerGarmin({ env: ENV, userId: USER, now: NOW, client: makeClient, store })).toEqual({ ok: false, code: "unavailable", ran: true });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(warn.mock.calls[0]![0]))).toEqual({ event: "garmin_sync_failed", status: "unavailable", failure: { stage: "token", status: 500, ray: "a64b2c931f4556f1-DUB" } });
    expect(String(warn.mock.calls[0]![0])).not.toContain("the-key");
    warn.mockClear();
    const ok = deps();
    expect(await syncOwnerGarmin({ env: ENV, userId: USER, now: NOW, client: ok.makeClient, store: ok.store })).toEqual({ ok: true, synced: true, ran: true });
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe("bringing the athlete's Garmin activities up to date when they open the app", () => {
  const MIN = 60_000;
  const ranAgo = (ms: number, lastStatus: GarminState["lastStatus"] = "ok") => ({ lastActivityAt: null, lastRunAt: new Date(NOW.getTime() - ms).toISOString(), lastStatus });
  const withState = (state: GarminState | null) => {
    const made = deps();
    made.store.state = async () => state;
    return made;
  };
  const open = (made: ReturnType<typeof deps>) => syncOwnerGarmin({ env: ENV, userId: USER, now: NOW, client: made.makeClient, store: made.store, minGapMs: OPEN_SYNC_GAP_MS });

  it("leaves a sync that ran within the gap alone, calls Garmin not at all, and says the data is current without saying Garmin was asked", async () => {
    const made = withState(ranAgo(OPEN_SYNC_GAP_MS - 1));
    const result = await open(made);
    expect(result).toEqual({ ok: true, synced: true });
    expect(result).not.toHaveProperty("ran");
    expect(made.makeClient).not.toHaveBeenCalled();
    expect(made.saveState).not.toHaveBeenCalled();
  });

  it("syncs when the last run was the gap ago or longer, and when there is no run to go by, and says Garmin was asked", async () => {
    for (const state of [ranAgo(OPEN_SYNC_GAP_MS), ranAgo(5 * 60 * MIN), { lastActivityAt: null }, { lastActivityAt: null, lastRunAt: null, lastStatus: null }, null]) {
      const made = withState(state);
      expect(await open(made), JSON.stringify(state)).toEqual({ ok: true, synced: true, ran: true });
      expect(made.activities).toHaveBeenCalledTimes(1);
    }
  });

  it("names the failure, and does not ask Garmin again, when the run within the gap failed, and does not say Garmin was asked", async () => {
    for (const status of ["rate_limited", "key_rejected", "unavailable", "error"] as const) {
      const made = withState(ranAgo(MIN, status));
      const result = await open(made);
      expect(result, status).toEqual({ ok: false, code: status });
      expect(result).not.toHaveProperty("ran");
      expect(made.makeClient).not.toHaveBeenCalled();
    }
    expect(await open(withState(ranAgo(MIN, null)))).toEqual({ ok: false, code: "error" });
  });

  it("leaves a sync that failed alone for longer than one that worked, so that a Garmin that is down is not asked every few minutes, and asks again once that has passed", async () => {
    const openAfterFailure = (made: ReturnType<typeof deps>) => syncOwnerGarmin({ env: ENV, userId: USER, now: NOW, client: made.makeClient, store: made.store, minGapMs: OPEN_SYNC_GAP_MS, failedGapMs: OPEN_SYNC_FAILED_GAP_MS });
    const within = withState(ranAgo(OPEN_SYNC_FAILED_GAP_MS - 1, "unavailable"));
    expect(await openAfterFailure(within)).toEqual({ ok: false, code: "unavailable" });
    expect(within.makeClient).not.toHaveBeenCalled();
    const after = withState(ranAgo(OPEN_SYNC_FAILED_GAP_MS, "unavailable"));
    expect(await openAfterFailure(after)).toEqual({ ok: true, synced: true, ran: true });
    expect(after.activities).toHaveBeenCalledTimes(1);
    // The longer wait is for a failure: a sync that worked is still left alone for the shorter one, and asked for again after it.
    const worked = withState(ranAgo(OPEN_SYNC_GAP_MS, "ok"));
    expect(await openAfterFailure(worked)).toEqual({ ok: true, synced: true, ran: true });
    expect(worked.activities).toHaveBeenCalledTimes(1);
  });

  it("asks Garmin again when it is not told to leave a recent run alone, as the note and the week do, and reads the last run only once, for the sync itself", async () => {
    const made = withState(ranAgo(MIN));
    const state = vi.spyOn(made.store, "state");
    expect(await syncOwnerGarmin({ env: ENV, userId: USER, now: NOW, client: made.makeClient, store: made.store })).toEqual({ ok: true, synced: true, ran: true });
    expect(made.activities).toHaveBeenCalledTimes(1);
    expect(state).toHaveBeenCalledTimes(1);
  });

  it("looks at no run for an athlete the key is not for, and calls nothing", async () => {
    const made = withState(ranAgo(MIN));
    const state = vi.spyOn(made.store, "state");
    expect(await syncOwnerGarmin({ env: ENV, userId: "99999999-2222-3333-4444-555555555555", now: NOW, client: made.makeClient, store: made.store, minGapMs: OPEN_SYNC_GAP_MS })).toEqual({ ok: true, synced: false });
    expect(state).not.toHaveBeenCalled();
  });

  it("says the sync could not be made when the last run cannot be read, and that Garmin was not asked", async () => {
    const made = deps();
    made.store.state = async () => { throw new Error("down"); };
    expect(await open(made)).toEqual({ ok: false, code: "error" });
  });

  it("says Garmin was asked when the sync fails after it was", async () => {
    const made = deps();
    made.store.saveState = async () => { throw new Error("down"); };
    expect(await open(made)).toEqual({ ok: false, code: "error", ran: true });
  });

  describe("the time it is given", () => {
    const hung = () => {
      const made = deps();
      made.activities.mockImplementation(() => new Promise<unknown[]>(() => undefined));
      return made;
    };

    it("gives up on a sync that is not done within the budget and says Garmin is unavailable, logging that it ran out of time", async () => {
      vi.useFakeTimers();
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      try {
        const made = hung();
        const result = syncOwnerGarmin({ env: ENV, userId: USER, now: NOW, client: made.makeClient, store: made.store, budgetMs: OPEN_SYNC_BUDGET_MS });
        await vi.advanceTimersByTimeAsync(OPEN_SYNC_BUDGET_MS - 1);
        let settled = false;
        void result.then(() => { settled = true; });
        await vi.advanceTimersByTimeAsync(0);
        expect(settled).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(await result).toEqual({ ok: false, code: "unavailable", ran: true });
        expect(JSON.parse(String(warn.mock.calls[0]![0]))).toEqual({ event: "garmin_sync_failed", status: "unavailable", failure: { network: "over_budget" } });
      } finally {
        warn.mockRestore();
        vi.useRealTimers();
      }
    });

    it("keeps no timer once the sync is done in time, and gives its result", async () => {
      vi.useFakeTimers();
      try {
        const made = deps();
        expect(await syncOwnerGarmin({ env: ENV, userId: USER, now: NOW, client: made.makeClient, store: made.store, budgetMs: OPEN_SYNC_BUDGET_MS })).toEqual({ ok: true, synced: true, ran: true });
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    });

    it("waits as long as the sync takes when it is given no budget", async () => {
      vi.useFakeTimers();
      try {
        const made = deps();
        let release: (rows: unknown[]) => void = () => undefined;
        made.activities.mockImplementation(() => new Promise<unknown[]>((resolve) => { release = resolve; }));
        const result = syncOwnerGarmin({ env: ENV, userId: USER, now: NOW, client: made.makeClient, store: made.store });
        await vi.advanceTimersByTimeAsync(10 * OPEN_SYNC_BUDGET_MS);
        release([]);
        expect(await result).toEqual({ ok: true, synced: true, ran: true });
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
