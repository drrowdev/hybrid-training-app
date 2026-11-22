import { describe, expect, it } from "vitest";
import { GarminError, type GarminClient, type GarminErrorKind } from "./client";
import type { ActivityRow, DailyRow } from "./parse";
import { dateWindows, LAPS_PER_RUN, runGarminSync, type GarminState, type GarminStore, type GarminSyncStatus } from "./sync";

const NOW = new Date("2026-11-21T06:00:00Z");

function memoryStore(initial: GarminState | null = null) {
  const store = {
    state: initial,
    activities: new Map<number, ActivityRow>(),
    days: new Map<string, DailyRow>(),
    runs: [] as Array<{ lastRunAt: string; lastStatus: GarminSyncStatus }>,
  };
  const api: GarminStore = {
    state: async () => store.state,
    saveActivities: async (rows) => { for (const row of rows) store.activities.set(row.garminActivityId, row); },
    saveDays: async (rows) => { for (const row of rows) store.days.set(row.day, row); },
    saveState: async (patch) => {
      store.runs.push({ lastRunAt: patch.lastRunAt, lastStatus: patch.lastStatus });
      store.state = { lastActivityAt: patch.lastActivityAt ?? store.state?.lastActivityAt ?? null, lastHealthDay: patch.lastHealthDay ?? store.state?.lastHealthDay ?? null };
    },
  };
  return { ...store, api, get state() { return store.state; } } as typeof store & { api: GarminStore };
}

const activity = (id: number, startedAt: string) => ({
  activityId: id, startTimeGMT: startedAt.replace("T", " ").replace("Z", ""), activityType: { typeKey: "running" }, duration: 1800, distance: 5000, averageHR: 150,
});

function fakeClient(overrides: Partial<GarminClient> = {}) {
  const calls = { activities: [] as Array<{ startDate: string; endDate: string }>, laps: [] as number[], sleep: [] as Array<{ startDate: string; endDate: string }> };
  const client: GarminClient = {
    activities: async (range) => { calls.activities.push(range); return [activity(1, "2026-11-20T06:30:00Z"), activity(2, "2026-11-19T06:30:00Z")]; },
    activityDetail: async (id) => { calls.laps.push(id); return { splitSummaries: [{ lapIndex: 1, duration: 600 }], summaryDTO: { directWorkoutRpe: 70 } }; },
    sleep: async (range) => { calls.sleep.push(range); return [{ calendarDate: "2026-11-20", sleepTimeSeconds: 27000 }]; },
    hrv: async () => ({ hrvSummaries: [{ calendarDate: "2026-11-20", lastNightAvg: 58 }] }),
    stress: async () => [{ calendarDate: "2026-11-19", values: { overallStressLevel: 30 } }],
    daily: async () => ({ data: [{ calendarDate: "2026-11-20", heartRate: { restingValue: 47 } }] }),
    ...overrides,
  };
  return { client, calls };
}

describe("dateWindows", () => {
  it("covers the range in back-to-back windows no longer than the limit", () => {
    expect(dateWindows("2026-11-01", "2026-11-10", 28)).toEqual([{ startDate: "2026-11-01", endDate: "2026-11-10" }]);
    expect(dateWindows("2026-10-01", "2026-11-21", 28)).toEqual([
      { startDate: "2026-10-01", endDate: "2026-10-28" },
      { startDate: "2026-10-29", endDate: "2026-11-21" },
    ]);
    expect(dateWindows("2026-11-21", "2026-11-21", 28)).toEqual([{ startDate: "2026-11-21", endDate: "2026-11-21" }]);
    expect(dateWindows("2026-11-22", "2026-11-21", 28)).toEqual([]);
  });
});

describe("Garmin sync run", () => {
  it("backfills on the first run, stores activities with laps and joined daily health, and records where it stopped", async () => {
    const store = memoryStore();
    const { client, calls } = fakeClient();
    const result = await runGarminSync({ client, store: store.api, now: NOW });

    expect(result).toEqual({ status: "ok", activities: 2, healthDays: 2, lapsFetched: 2, skipped: [] });
    expect(calls.activities).toEqual([{ startDate: "2026-08-23", endDate: "2026-11-21" }]);
    expect(calls.sleep).toEqual([{ startDate: "2026-10-25", endDate: "2026-11-21" }]);
    expect(store.activities.get(1)!.summary.laps).toEqual([{ lapIndex: 1, duration: 600 }]);
    expect(store.activities.get(1)!.summary.directWorkoutRpe).toBe(70);
    expect([...store.days.values()]).toEqual([
      { day: "2026-11-19", summary: { stress: { values_overallStressLevel: 30 } } },
      { day: "2026-11-20", summary: { sleep: { sleepTimeSeconds: 27000 }, hrv: { lastNightAvg: 58 }, daily: { heartRate_restingValue: 47 } } },
    ]);
    expect(store.state).toEqual({ lastActivityAt: "2026-11-20T06:30:00.000Z", lastHealthDay: "2026-11-20" });
    expect(store.runs).toEqual([{ lastRunAt: NOW.toISOString(), lastStatus: "ok" }]);
  });

  it("resumes with an overlap, and a repeat run changes nothing", async () => {
    const store = memoryStore({ lastActivityAt: "2026-11-20T06:30:00.000Z", lastHealthDay: "2026-11-20" });
    const { client, calls } = fakeClient();
    await runGarminSync({ client, store: store.api, now: NOW });
    const first = JSON.stringify([...store.activities.entries(), ...store.days.entries()]);
    await runGarminSync({ client, store: store.api, now: NOW });

    expect(calls.activities[0]).toEqual({ startDate: "2026-11-17", endDate: "2026-11-21" });
    expect(calls.sleep[0]).toEqual({ startDate: "2026-11-07", endDate: "2026-11-21" });
    expect(JSON.stringify([...store.activities.entries(), ...store.days.entries()])).toBe(first);
    expect(store.activities.size).toBe(2);
    expect(store.state!.lastActivityAt).toBe("2026-11-20T06:30:00.000Z");
  });

  it("reaches back past 14 days after a long gap, within a ceiling", async () => {
    const { client, calls } = fakeClient();
    await runGarminSync({ client, store: memoryStore({ lastActivityAt: null, lastHealthDay: "2026-11-01" }).api, now: NOW });
    expect(calls.sleep[0]!.startDate).toBe("2026-10-29");
    const gap = fakeClient();
    await runGarminSync({ client: gap.client, store: memoryStore({ lastActivityAt: null, lastHealthDay: "2025-01-01" }).api, now: NOW });
    expect(gap.calls.sleep[0]!.startDate).toBe("2026-08-23");
  });

  it("fetches laps for the newest activities only, and keeps the rest without them", async () => {
    const many = Array.from({ length: LAPS_PER_RUN + 5 }, (_, i) => activity(100 + i, new Date(Date.parse("2026-11-20T06:00:00Z") - i * 3_600_000).toISOString()));
    const { client, calls } = fakeClient({ activities: async () => many });
    const store = memoryStore();
    const result = await runGarminSync({ client, store: store.api, now: NOW });
    expect(result.activities).toBe(LAPS_PER_RUN + 5);
    expect(calls.laps).toHaveLength(LAPS_PER_RUN);
    expect(calls.laps[0]).toBe(100);
    expect(store.activities.get(100 + LAPS_PER_RUN + 2)!.summary).not.toHaveProperty("laps");
  });

  it("carries on when Garmin refuses laps or one health source, and says so with the status it sent", async () => {
    const refuse = (status?: number) => () => { throw new GarminError("endpoint", status); };
    const { client } = fakeClient({ activityDetail: async () => refuse(404)(), hrv: async () => refuse()() });
    const store = memoryStore();
    const result = await runGarminSync({ client, store: store.api, now: NOW });
    expect(result).toMatchObject({ status: "ok", activities: 2, lapsFetched: 0, skipped: ["laps:404", "hrv"] });
    expect(store.activities.get(1)!.summary).not.toHaveProperty("laps");
    expect(store.days.get("2026-11-20")!.summary).toEqual({ sleep: { sleepTimeSeconds: 27000 }, daily: { heartRate_restingValue: 47 } });
  });

  it("names laps Garmin answered without any, instead of counting them as fetched", async () => {
    const { client } = fakeClient({ activityDetail: async () => ({ splitSummaries: [] }) });
    const result = await runGarminSync({ client, store: memoryStore().api, now: NOW });
    expect(result).toMatchObject({ lapsFetched: 0, skipped: ["laps:empty"] });
  });

  it.each<[GarminErrorKind, GarminSyncStatus]>([
    ["key_rejected", "key_rejected"], ["rate_limited", "rate_limited"], ["unavailable", "unavailable"], ["error", "error"], ["endpoint", "error"],
  ])("stops on a %s from the activity list and records %s without moving the checkpoint", async (kind, status) => {
    const store = memoryStore({ lastActivityAt: "2026-11-20T06:30:00.000Z", lastHealthDay: "2026-11-20" });
    const { client } = fakeClient({ activities: async () => { throw new GarminError(kind); } });
    const result = await runGarminSync({ client, store: store.api, now: NOW });
    expect(result).toMatchObject({ status, activities: 0, healthDays: 0 });
    expect(store.runs).toEqual([{ lastRunAt: NOW.toISOString(), lastStatus: status }]);
    expect(store.state).toEqual({ lastActivityAt: "2026-11-20T06:30:00.000Z", lastHealthDay: "2026-11-20" });
    expect(store.activities.size).toBe(0);
  });

  it("stops on a key rejected mid-run without discarding the activities already stored", async () => {
    const store = memoryStore();
    const { client } = fakeClient({ sleep: async () => { throw new GarminError("key_rejected"); } });
    const result = await runGarminSync({ client, store: store.api, now: NOW });
    expect(result.status).toBe("key_rejected");
    expect(store.activities.size).toBe(2);
    expect(store.days.size).toBe(0);
    expect(store.runs.at(-1)!.lastStatus).toBe("key_rejected");
  });

  it("reports a store failure as an error without leaking its message", async () => {
    const store = memoryStore();
    store.api.saveActivities = async () => { throw new Error("secret row content"); };
    const result = await runGarminSync({ client: fakeClient().client, store: store.api, now: NOW });
    expect(result.status).toBe("error");
    expect(JSON.stringify(result)).not.toContain("secret");
  });
});
