import { describe, expect, it } from "vitest";
import { backfillFrom, runGarminBackfill } from "./backfill";
import { GarminError, type GarminClient } from "./client";
import type { ActivityRow, DailyRow } from "./parse";

const activity = (id: number, startedAt: string) => ({
  activityId: id, startTimeGMT: startedAt.replace("T", " ").replace("Z", ""), activityType: { typeKey: "running" }, duration: 1800, distance: 5000, averageHR: 150,
});

/** One activity and one night of sleep in every window the client is asked for, dated at the window's start. */
function fakeClient(overrides: Partial<GarminClient> = {}) {
  const calls = { activities: [] as string[], sleep: [] as string[] };
  const client: GarminClient = {
    activities: async (range) => { calls.activities.push(range.startDate); return [activity(Number(range.startDate.replaceAll("-", "")), `${range.startDate}T06:30:00Z`)]; },
    activityDetail: async () => { throw new Error("a backfill does not fetch laps"); },
    sleep: async (range) => { calls.sleep.push(range.startDate); return [{ calendarDate: range.startDate, sleepTimeSeconds: 27000 }]; },
    hrv: async () => ({ hrvSummaries: [] }),
    stress: async () => [],
    daily: async () => ({ data: [] }),
    ...overrides,
  };
  return { client, calls };
}

function memoryStore() {
  const activities = new Map<number, ActivityRow>();
  const days = new Map<string, DailyRow>();
  return {
    activities, days,
    api: {
      saveActivities: async (rows: ActivityRow[]) => { for (const row of rows) activities.set(row.garminActivityId, row); },
      saveDays: async (rows: DailyRow[]) => { for (const row of rows) days.set(row.day, row); },
    },
  };
}

const RANGE = { from: "2026-01-01", to: "2026-03-31" };
const noSleep = async () => undefined;

describe("Garmin history backfill", () => {
  it("fetches every window oldest first, saves what it found and never touches the sync state", async () => {
    const store = memoryStore();
    const { client, calls } = fakeClient();
    const seen: string[] = [];
    const result = await runGarminBackfill({ client, store: store.api, ...RANGE, onWindow: (window) => seen.push(`${window.startDate}..${window.endDate}`) });
    expect(calls.activities).toEqual(["2026-01-01", "2026-01-29", "2026-02-26", "2026-03-26"]);
    expect(seen).toEqual(["2026-01-01..2026-01-28", "2026-01-29..2026-02-25", "2026-02-26..2026-03-25", "2026-03-26..2026-03-31"]);
    expect(result).toMatchObject({ status: "ok", activities: 4, healthDays: 4, windows: 4, resumeFrom: null, oldestHealthDay: "2026-01-01", skipped: [] });
    expect(result.oldestActivity).toBe("2026-01-01T06:30:00.000Z");
    expect(store.activities.size).toBe(4);
    expect(store.days.size).toBe(4);
    expect(Object.keys(store.api)).not.toContain("saveState");
  });

  it("counts and writes nothing without a store, so how far back Garmin serves can be seen first", async () => {
    const { client } = fakeClient();
    const result = await runGarminBackfill({ client, store: null, ...RANGE });
    expect(result).toMatchObject({ status: "ok", activities: 4, healthDays: 4, windows: 4 });
  });

  it("stops at a rate limit and says where to resume, with the windows before it saved whole and the one it stopped in not saved", async () => {
    const store = memoryStore();
    let asked = 0;
    const { client } = fakeClient({ sleep: async (range) => { if (++asked === 3) throw new GarminError("rate_limited", 429); return [{ calendarDate: range.startDate, sleepTimeSeconds: 27000 }]; } });
    const result = await runGarminBackfill({ client, store: store.api, ...RANGE, retries: 0 });
    expect(result).toMatchObject({ status: "rate_limited", windows: 2, resumeFrom: "2026-02-26", activities: 2 });
    expect([...store.days.keys()]).toEqual(["2026-01-01", "2026-01-29"]);
    expect(store.activities.size).toBe(2);
  });

  it("waits out a rate limit with a doubling wait, fetches the window again without counting it twice, and gives up after the retries", async () => {
    let limited = 2;
    const waits: number[] = [];
    const { client } = fakeClient({ sleep: async (range) => { if (range.startDate === "2026-01-29" && limited-- > 0) throw new GarminError("rate_limited", 429); return [{ calendarDate: range.startDate, sleepTimeSeconds: 27000 }]; } });
    const store = memoryStore();
    const result = await runGarminBackfill({ client, store: store.api, ...RANGE, backoffMs: 1000, sleep: async (ms) => { waits.push(ms); } });
    expect(result).toMatchObject({ status: "ok", windows: 4, activities: 4, healthDays: 4, resumeFrom: null });
    expect(waits).toEqual([1000, 2000]);
    expect(store.days.size).toBe(4);

    const always = fakeClient({ sleep: async () => { throw new GarminError("rate_limited", 429); } }).client;
    const gaveUp: number[] = [];
    expect(await runGarminBackfill({ client: always, store: null, ...RANGE, retries: 2, backoffMs: 10, sleep: async (ms) => { gaveUp.push(ms); } })).toMatchObject({ status: "rate_limited", windows: 0, resumeFrom: "2026-01-01" });
    expect(gaveUp).toEqual([10, 20]);
  });

  it("carries on past a part Garmin refuses and names it, and stops on a key or outage failure", async () => {
    const { client } = fakeClient({ hrv: async () => { throw new GarminError("endpoint", 403); } });
    const refused = await runGarminBackfill({ client, store: null, ...RANGE });
    expect(refused).toMatchObject({ status: "ok", windows: 4, skipped: ["hrv:403"] });
    for (const kind of ["key_rejected", "unavailable", "error"] as const) {
      const failing = fakeClient({ activities: async () => { throw new GarminError(kind); } }).client;
      expect(await runGarminBackfill({ client: failing, store: null, ...RANGE })).toMatchObject({ status: kind, windows: 0, resumeFrom: "2026-01-01" });
    }
  });

  it("pauses between windows and not after the last, and resumes from a date it was given", async () => {
    const waits: number[] = [];
    const { client, calls } = fakeClient();
    await runGarminBackfill({ client, store: null, from: "2026-02-26", to: "2026-03-31", pauseMs: 250, sleep: async (ms) => { waits.push(ms); } });
    expect(calls.activities).toEqual(["2026-02-26", "2026-03-26"]);
    expect(waits).toEqual([250, 250]);
    expect(await runGarminBackfill({ client, store: null, from: "2026-04-01", to: "2026-03-31", sleep: noSleep })).toMatchObject({ windows: 0, resumeFrom: null });
  });

  it("starts the default range three years back from now", () => {
    expect(backfillFrom(new Date("2026-11-24T08:00:00Z"))).toEqual({ from: "2023-11-25", to: "2026-11-24" });
    expect(backfillFrom(new Date("2026-11-24T08:00:00Z"), 30)).toEqual({ from: "2026-10-25", to: "2026-11-24" });
  });
});
