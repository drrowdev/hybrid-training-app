import { describe, expect, it } from "vitest";
import { GarminError, type GarminClient, type GarminErrorKind } from "./client";
import type { ActivityRow } from "./parse";
import { CATCH_UP_DAYS, CATCH_UP_PER_RUN, dateWindows, LAPS_PER_RUN, runGarminSync, type GarminState, type GarminStore, type GarminSyncStatus } from "./sync";

const NOW = new Date("2026-11-21T06:00:00Z");

function memoryStore(initial: GarminState | null = null, unread: ActivityRow[] = []) {
  const store = {
    state: initial,
    activities: new Map<number, ActivityRow>(),
    runs: [] as Array<{ lastRunAt: string; lastStatus: GarminSyncStatus }>,
    unreadAsked: [] as Array<{ since: string; limit: number }>,
  };
  const api: GarminStore = {
    state: async () => store.state,
    saveActivities: async (rows) => { for (const row of rows) store.activities.set(row.garminActivityId, row); },
    saveState: async (patch) => {
      store.runs.push({ lastRunAt: patch.lastRunAt, lastStatus: patch.lastStatus });
      store.state = { lastActivityAt: patch.lastActivityAt ?? store.state?.lastActivityAt ?? null };
    },
    unreadWorkouts: async (since, limit) => { store.unreadAsked.push({ since, limit }); return unread.slice(0, limit); },
  };
  return { ...store, api, get state() { return store.state; } } as typeof store & { api: GarminStore };
}

const activity = (id: number, startedAt: string, sport = "running") => ({
  activityId: id, startTimeGMT: startedAt.replace("T", " ").replace("Z", ""), activityType: { typeKey: sport }, duration: 1800, distance: 5000, averageHR: 150, activityName: `Activity ${id}`,
});
const WORKOUT = [{ workoutName: "Tempo 5 km", sport: "RUNNING", steps: [{ stepIndex: 0, intensity: "WARMUP", durationType: "TIME", durationValue: 600 }, { stepIndex: 1, intensity: "ACTIVE", durationType: "TIME", durationValue: 1200, targetType: "SPEED" }] }];

/** A client that answers for activities and refuses, loudly, to be asked for anything else: the sync asks Garmin for nothing about the athlete's health. */
function fakeClient(overrides: Partial<GarminClient> = {}) {
  const calls = { activities: [] as Array<{ startDate: string; endDate: string }>, laps: [] as number[], workouts: [] as number[], asked: [] as string[] };
  const known: GarminClient = {
    activities: async (range) => { calls.activities.push(range); return [activity(1, "2026-11-20T06:30:00Z"), activity(2, "2026-11-19T06:30:00Z")]; },
    activityDetail: async (id) => { calls.laps.push(id); return { splitSummaries: [{ lapIndex: 1, duration: 600 }], summaryDTO: { directWorkoutRpe: 70 } }; },
    activityWorkouts: async (id) => { calls.workouts.push(id); return WORKOUT; },
    ...overrides,
  };
  const client = new Proxy(known, {
    get(target, property) {
      calls.asked.push(String(property));
      if (!(property in target)) throw new Error(`the sync asked Garmin for ${String(property)}`);
      return target[property as keyof GarminClient];
    },
  });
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
  it("backfills on the first run, stores activities with laps, and records where it stopped", async () => {
    const store = memoryStore();
    const { client, calls } = fakeClient();
    const result = await runGarminSync({ client, store: store.api, now: NOW });

    expect(result).toEqual({ status: "ok", activities: 2, lapsFetched: 2, workoutsFetched: 2, skipped: [] });
    expect(calls.activities).toEqual([{ startDate: "2026-08-23", endDate: "2026-11-21" }]);
    expect(store.activities.get(1)!.summary.laps).toEqual([{ lapIndex: 1, duration: 600 }]);
    expect(store.activities.get(1)!.summary.directWorkoutRpe).toBe(70);
    expect(store.state).toEqual({ lastActivityAt: "2026-11-20T06:30:00.000Z" });
    expect(store.runs).toEqual([{ lastRunAt: NOW.toISOString(), lastStatus: "ok" }]);
  });

  it("asks Garmin for activities, their laps and their workouts and for nothing about the athlete's health, however the run goes", async () => {
    const { client, calls } = fakeClient();
    await runGarminSync({ client, store: memoryStore().api, now: NOW });
    expect([...new Set(calls.asked)].sort()).toEqual(["activities", "activityDetail", "activityWorkouts"]);
    expect(Object.keys(fakeClient().client).sort()).toEqual(["activities", "activityDetail", "activityWorkouts"]);
    const stopped = fakeClient({ activities: async () => { throw new GarminError("rate_limited"); } });
    await runGarminSync({ client: stopped.client, store: memoryStore().api, now: NOW });
    expect([...new Set(stopped.calls.asked)]).toEqual(["activities"]);
  });

  it("resumes with an overlap, and a repeat run changes nothing", async () => {
    const store = memoryStore({ lastActivityAt: "2026-11-20T06:30:00.000Z" });
    const { client, calls } = fakeClient();
    await runGarminSync({ client, store: store.api, now: NOW });
    const first = JSON.stringify([...store.activities.entries()]);
    await runGarminSync({ client, store: store.api, now: NOW });

    expect(calls.activities[0]).toEqual({ startDate: "2026-11-17", endDate: "2026-11-21" });
    expect(JSON.stringify([...store.activities.entries()])).toBe(first);
    expect(store.activities.size).toBe(2);
    expect(store.state!.lastActivityAt).toBe("2026-11-20T06:30:00.000Z");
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

  it("carries on when Garmin refuses laps, and says so with the status it sent", async () => {
    const { client } = fakeClient({ activityDetail: async () => { throw new GarminError("endpoint", 404); } });
    const store = memoryStore();
    const result = await runGarminSync({ client, store: store.api, now: NOW });
    expect(result).toMatchObject({ status: "ok", activities: 2, lapsFetched: 0, skipped: ["laps:404"] });
    expect(store.activities.get(1)!.summary).not.toHaveProperty("laps");
  });

  it("names laps Garmin answered without any, instead of counting them as fetched", async () => {
    const { client } = fakeClient({ activityDetail: async () => ({ splitSummaries: [] }) });
    const result = await runGarminSync({ client, store: memoryStore().api, now: NOW });
    expect(result).toMatchObject({ lapsFetched: 0, skipped: ["laps:empty"] });
  });

  describe("the workout an activity was made from", () => {
    it("is kept with its name and steps, and the activity is marked as asked whether or not it had one", async () => {
      const { client } = fakeClient({ activityWorkouts: async (id) => (id === 1 ? WORKOUT : []) });
      const store = memoryStore();
      const result = await runGarminSync({ client, store: store.api, now: NOW });
      expect(result).toMatchObject({ status: "ok", workoutsFetched: 1, skipped: [] });
      expect(store.activities.get(1)!.summary).toMatchObject({ activityName: "Activity 1", workoutRead: 1, workout: { name: "Tempo 5 km", sport: "RUNNING", steps: [{ stepIndex: 0, intensity: "WARMUP" }, { stepIndex: 1, intensity: "ACTIVE" }] } });
      expect(store.activities.get(2)!.summary).toMatchObject({ workoutRead: 1 });
      expect(store.activities.get(2)!.summary).not.toHaveProperty("workout");
    });

    it("is asked for runs and rides, and not for swims, strength or anything else", async () => {
      const sports = ["running", "trail_running", "cycling", "indoor_cycling", "lap_swimming", "strength_training", "yoga", "hyrox"];
      const { client, calls } = fakeClient({ activities: async () => sports.map((sport, i) => activity(10 + i, `2026-11-20T0${i}:00:00Z`, sport)) });
      await runGarminSync({ client, store: memoryStore().api, now: NOW });
      expect(calls.workouts.sort()).toEqual([10, 11, 12, 13]);
      expect(calls.laps).toHaveLength(sports.length);
    });

    it("is left alone for the rest of the run when Garmin refuses it or limits the requests, and the activities are still kept and the run is still ok", async () => {
      for (const [error, name] of [[new GarminError("endpoint", 404), "workouts:404"], [new GarminError("rate_limited", 429), "workouts:429"]] as const) {
        const { client, calls } = fakeClient({ activityWorkouts: async (id) => { calls.workouts.push(id); throw error; } });
        const store = memoryStore();
        const result = await runGarminSync({ client, store: store.api, now: NOW });
        expect(result, name).toMatchObject({ status: "ok", activities: 2, workoutsFetched: 0, skipped: [name] });
        expect(calls.workouts, name).toHaveLength(1);
        expect(store.activities.get(1)!.summary, name).not.toHaveProperty("workoutRead");
        expect(store.activities.get(1)!.summary, name).toMatchObject({ laps: [{ lapIndex: 1, duration: 600 }] });
      }
    });

    it("stops the run on a key Garmin rejects or on Garmin being down, as the laps do", async () => {
      for (const kind of ["key_rejected", "unavailable"] as const) {
        const { client } = fakeClient({ activityWorkouts: async () => { throw new GarminError(kind); } });
        expect((await runGarminSync({ client, store: memoryStore().api, now: NOW })).status).toBe(kind);
      }
    });

    it("is read for activities from before it was kept, a few each scheduled run, newest first, and never twice in a run", async () => {
      const older = (id: number, day: string): ActivityRow => ({ garminActivityId: id, startedAt: `${day}T06:00:00.000Z`, sport: "running", durationS: 1800, distanceM: 5000, summary: { averageHR: 148, laps: [{ duration: 1800 }] } });
      const unread = [older(1, "2026-11-20"), older(7, "2026-11-10"), older(8, "2026-11-09")];
      const store = memoryStore(null, unread);
      const { client, calls } = fakeClient();
      const result = await runGarminSync({ client, store: store.api, now: NOW, catchUp: true });
      expect(store.unreadAsked).toEqual([{ since: "2026-09-22", limit: CATCH_UP_PER_RUN }]);
      expect(CATCH_UP_DAYS).toBe(60);
      expect(calls.workouts.sort((a, b) => a - b)).toEqual([1, 2, 7, 8]);
      expect(result).toMatchObject({ activities: 4, workoutsFetched: 4 });
      expect(store.activities.get(7)!.summary).toMatchObject({ averageHR: 148, workoutRead: 1, workout: { name: "Tempo 5 km" }, laps: [{ lapIndex: 1, duration: 600 }] });
    });

    it("is not read for earlier activities by a sync made because the app was opened, or once Garmin has refused it", async () => {
      const older: ActivityRow = { garminActivityId: 7, startedAt: "2026-11-10T06:00:00.000Z", sport: "running", durationS: 1800, distanceM: null, summary: {} };
      const quick = memoryStore(null, [older]);
      await runGarminSync({ client: fakeClient().client, store: quick.api, now: NOW });
      expect(quick.unreadAsked).toEqual([]);
      expect(quick.activities.has(7)).toBe(false);
      const refused = memoryStore(null, [older]);
      const { client, calls } = fakeClient({ activityWorkouts: async (id) => { calls.workouts.push(id); throw new GarminError("endpoint", 404); } });
      await runGarminSync({ client, store: refused.api, now: NOW, catchUp: true });
      expect(refused.unreadAsked).toEqual([]);
      expect(calls.workouts).toHaveLength(1);
    });
  });

  it.each<[GarminErrorKind, GarminSyncStatus]>([
    ["key_rejected", "key_rejected"], ["rate_limited", "rate_limited"], ["unavailable", "unavailable"], ["error", "error"], ["endpoint", "error"],
  ])("stops on a %s from the activity list and records %s without moving the checkpoint", async (kind, status) => {
    const store = memoryStore({ lastActivityAt: "2026-11-20T06:30:00.000Z" });
    const { client } = fakeClient({ activities: async () => { throw new GarminError(kind); } });
    const result = await runGarminSync({ client, store: store.api, now: NOW });
    expect(result).toMatchObject({ status, activities: 0 });
    expect(store.runs).toEqual([{ lastRunAt: NOW.toISOString(), lastStatus: status }]);
    expect(store.state).toEqual({ lastActivityAt: "2026-11-20T06:30:00.000Z" });
    expect(store.activities.size).toBe(0);
  });

  it("stops on a key rejected while fetching laps without discarding what was stored before", async () => {
    const store = memoryStore();
    const { client } = fakeClient({ activityDetail: async () => { throw new GarminError("key_rejected"); } });
    const result = await runGarminSync({ client, store: store.api, now: NOW });
    expect(result.status).toBe("key_rejected");
    expect(store.runs.at(-1)!.lastStatus).toBe("key_rejected");
  });

  it("reports a store failure as an error without leaking its message", async () => {
    const store = memoryStore();
    store.api.saveActivities = async () => { throw new Error("secret row content"); };
    const result = await runGarminSync({ client: fakeClient().client, store: store.api, now: NOW });
    expect(result.status).toBe("error");
    expect(JSON.stringify(result)).not.toContain("secret");
    expect(result).not.toHaveProperty("failure");
  });

  it("says where a run failed when Garmin's refusal is known, and not otherwise: a token endpoint that answers 500 is told from a list that does", async () => {
    const detail = { stage: "token" as const, ray: "a64b2c931f4556f1-DUB" };
    const asked = async (error: GarminError) => runGarminSync({ client: fakeClient({ activities: async () => { throw error; } }).client, store: memoryStore().api, now: NOW });
    expect(await asked(new GarminError("unavailable", 500, detail))).toMatchObject({ status: "unavailable", failure: { stage: "token", status: 500, ray: "a64b2c931f4556f1-DUB" } });
    expect(await asked(new GarminError("unavailable", undefined, { stage: "activities", network: "ETIMEDOUT" }))).toMatchObject({ failure: { stage: "activities", network: "ETIMEDOUT" } });
    expect(await asked(new GarminError("unavailable"))).not.toHaveProperty("failure");
    expect(await runGarminSync({ client: fakeClient().client, store: memoryStore().api, now: NOW })).not.toHaveProperty("failure");
  });
});
