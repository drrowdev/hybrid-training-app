import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fakeClient } from "./fake-client";
import { courseMetres, plannedSwimsOf, poolMetresOf, settledSwims, swimResultFacts, watchSwimsOf } from "./swim-result-read";

const USER = "user-a";
const TODAY = "2026-12-10";
const course = { numerator: 25, denominator: 1, unit: "m" };
const activity = (over: Record<string, unknown> = {}) => ({
  user_id: USER, garmin_activity_id: 20_111_222_333, started_at: "2026-12-08T07:00:00Z", sport: "lap_swimming", duration_s: 3000, distance_m: 400,
  summary: { poolLength: 2500, movingDuration: 1800 }, ...over,
});
const workout = (over: Record<string, unknown> = {}) => ({
  id: "w1", user_id: USER, plan_id: "p1", scheduled_date: "2026-12-08", revision: 3, status: "scheduled", definition: { issued: { totalLengths: 16, snapshot: { course } } }, ...over,
});

describe("the pool length the watch recorded", () => {
  it("is metres from centimetres, kept as it was recorded, and none when it is no pool's", () => {
    expect(poolMetresOf({ poolLength: 2500 })).toBe(25);
    expect(poolMetresOf({ poolLength: 2286 })).toBe(22.86);
    expect(poolMetresOf({ poolLength: 25 })).toBe(25);
    expect(poolMetresOf({ poolLength: 100 })).toBeNull();
    expect(poolMetresOf({ poolLength: 1000 })).toBe(10);
    expect(poolMetresOf({ poolLength: 10_000 })).toBe(100);
    expect(poolMetresOf({ poolLength: 5000 })).toBe(50);
    expect(poolMetresOf({ poolLength: 900 })).toBeNull();
    expect(poolMetresOf({ poolLength: 10_100 })).toBeNull();
    expect(poolMetresOf({ poolLength: 0 })).toBeNull();
    expect(poolMetresOf({ poolLength: "2500" })).toBeNull();
    expect(poolMetresOf({})).toBeNull();
  });
});

describe("the pool swims of the watch", () => {
  it("is each one's id, start, distance, time spent swimming, pool, and the day it was on where the athlete lives", () => {
    expect(watchSwimsOf([activity()], "UTC")).toEqual([{ activityId: "20111222333", startedAt: "2026-12-08T07:00:00Z", swumOn: "2026-12-08", metres: 400, movingSeconds: 1800, poolM: 25 }]);
    expect(watchSwimsOf([activity({ started_at: "2026-12-08T22:30:00Z" })], "Europe/Helsinki")[0]!.swumOn).toBe("2026-12-09");
    expect(watchSwimsOf([activity({ started_at: "2026-12-08T22:30:00Z" })], "UTC")[0]!.swumOn).toBe("2026-12-08");
  });

  it("leaves out open water, other sports, and a swim with no distance, no start or no id: varying only that", () => {
    expect(watchSwimsOf([activity({ sport: "open_water_swimming" })], "UTC")).toEqual([]);
    expect(watchSwimsOf([activity({ sport: "running" })], "UTC")).toEqual([]);
    expect(watchSwimsOf([activity({ sport: "swimming" })], "UTC")).toHaveLength(1);
    expect(watchSwimsOf([activity({ distance_m: null })], "UTC")).toEqual([]);
    expect(watchSwimsOf([activity({ distance_m: 0 })], "UTC")).toEqual([]);
    expect(watchSwimsOf([activity({ started_at: "not a date" })], "UTC")).toEqual([]);
    expect(watchSwimsOf([activity({ started_at: null })], "UTC")).toEqual([]);
    expect(watchSwimsOf([activity({ garmin_activity_id: null })], "UTC")).toEqual([]);
    expect(watchSwimsOf([activity({ garmin_activity_id: "x1" })], "UTC")).toEqual([]);
    expect(watchSwimsOf([activity({ garmin_activity_id: "20111222333" })], "UTC")).toHaveLength(1);
    expect(watchSwimsOf(["nothing", null, 4], "UTC")).toEqual([]);
  });

  it("has the time spent swimming only when the watch recorded it and it is no more than the time recorded", () => {
    expect(watchSwimsOf([activity({ summary: { poolLength: 2500 } })], "UTC")[0]!.movingSeconds).toBeNull();
    expect(watchSwimsOf([activity({ summary: { poolLength: 2500, movingDuration: 0 } })], "UTC")[0]!.movingSeconds).toBeNull();
    expect(watchSwimsOf([activity({ summary: { poolLength: 2500, movingDuration: 3060 } })], "UTC")[0]!.movingSeconds).toBe(3060);
    expect(watchSwimsOf([activity({ summary: { poolLength: 2500, movingDuration: 3100 } })], "UTC")[0]!.movingSeconds).toBeNull();
    expect(watchSwimsOf([activity({ duration_s: null })], "UTC")[0]!.movingSeconds).toBe(1800);
    expect(watchSwimsOf([activity({ summary: null })], "UTC")[0]).toMatchObject({ movingSeconds: null, poolM: null });
  });
});

describe("the pool a swim of the plan is in", () => {
  it("is the length of its course in metres, a yard being 0.9144 m, and none for a course that is no pool's", () => {
    expect(courseMetres(course)).toBe(25);
    expect(courseMetres({ numerator: 50, denominator: 1, unit: "m" })).toBe(50);
    expect(courseMetres({ numerator: 25, denominator: 1, unit: "yd" })).toBeCloseTo(22.86, 6);
    expect(courseMetres({ numerator: 25, denominator: 2, unit: "m" })).toBe(12.5);
    expect(courseMetres({ numerator: 5, denominator: 1, unit: "m" })).toBeNull();
    expect(courseMetres({ numerator: 200, denominator: 1, unit: "m" })).toBeNull();
    expect(courseMetres({ numerator: 25, denominator: 1, unit: "ft" })).toBeNull();
    expect(courseMetres({ numerator: 0, denominator: 1, unit: "m" })).toBeNull();
    expect(courseMetres({ numerator: 25, denominator: 0, unit: "m" })).toBeNull();
    expect(courseMetres("25m")).toBeNull();
    expect(courseMetres(null)).toBeNull();
  });
});

describe("the swims of the plan still to be done", () => {
  const plans = new Set(["p1"]);
  it("is the scheduled and the started swims of the plans given, with their day, revision, lengths and pool", () => {
    expect(plannedSwimsOf([workout(), workout({ id: "w2", status: "started", revision: 4 })], plans)).toEqual([
      { id: "w1", planId: "p1", revision: 3, plannedOn: "2026-12-08", plannedLengths: 16, poolM: 25 },
      { id: "w2", planId: "p1", revision: 4, plannedOn: "2026-12-08", plannedLengths: 16, poolM: 25 },
    ]);
  });

  it("leaves out a swim done or skipped, of another plan, or damaged: varying only that", () => {
    expect(plannedSwimsOf([workout({ status: "completed" })], plans)).toEqual([]);
    expect(plannedSwimsOf([workout({ status: "skipped" })], plans)).toEqual([]);
    expect(plannedSwimsOf([workout({ plan_id: "p2" })], plans)).toEqual([]);
    expect(plannedSwimsOf([workout({ scheduled_date: "8 Dec" })], plans)).toEqual([]);
    expect(plannedSwimsOf([workout({ revision: "3" })], plans)).toEqual([]);
    expect(plannedSwimsOf([workout({ definition: null })], plans)).toEqual([]);
    expect(plannedSwimsOf([workout({ definition: { issued: { totalLengths: 0, snapshot: { course } } } })], plans)).toEqual([]);
    expect(plannedSwimsOf([workout({ definition: { issued: { totalLengths: 16, snapshot: { course: null } } } })], plans)).toEqual([]);
    expect(plannedSwimsOf([workout({ id: 7 })], plans)).toEqual([]);
    expect(plannedSwimsOf([workout()], plans)).toHaveLength(1);
  });
});

describe("the swims already settled", () => {
  it("are read from the days a swim is offered for and more besides, newest first, as many as the read holds", async () => {
    const asked: { since: string; limit: number }[] = [];
    const read = settledSwims({ swimMarks: async (since, limit) => { asked.push({ since, limit }); return []; } }, new Date("2026-12-10T12:00:00Z"));
    expect(await read()).toEqual([]);
    expect(asked).toEqual([{ since: "2026-10-26T12:00:00.000Z", limit: 200 }]);
  });
});

describe("what offering a watch swim depends on", () => {
  const setup = (tables: Record<string, Record<string, unknown>[]> = {}) => {
    const fake = fakeClient({ garmin_activities: [activity()], swim_plans: [{ id: "p1", user_id: USER, status: "active" }], swim_workouts: [workout()], sessions: [], cardio_logs: [], ...tables });
    return { ...fake, own: fake.client as SupabaseClient };
  };
  const none = async () => [];

  it("is the swims of the watch, the swims of the plan still to be done, and the watch swims already settled", async () => {
    const { own } = setup();
    const facts = await swimResultFacts(own, USER, TODAY, "UTC", async () => [{ activityId: "9", outcome: "declined", workoutId: null, sessionId: null, recordedAt: "2026-12-09T00:00:00Z" }]);
    expect(facts).toEqual({
      swims: [expect.objectContaining({ activityId: "20111222333", poolM: 25 })],
      planned: [{ id: "w1", planId: "p1", revision: 3, plannedOn: "2026-12-08", plannedLengths: 16, poolM: 25 }],
      used: new Set(["9"]),
    });
  });

  it("is only the athlete's own, and only of an active plan and the days a swim can be taken for", async () => {
    const { own } = setup({
      garmin_activities: [activity(), activity({ user_id: "user-b", garmin_activity_id: 5 }), activity({ garmin_activity_id: 6, started_at: "2026-11-01T07:00:00Z" })],
      swim_plans: [{ id: "p1", user_id: USER, status: "active" }, { id: "p2", user_id: USER, status: "paused" }, { id: "p3", user_id: "user-b", status: "active" }],
      swim_workouts: [workout(), workout({ id: "w2", plan_id: "p2" }), workout({ id: "w3", plan_id: "p3", user_id: "user-b" }), workout({ id: "w4", scheduled_date: "2026-12-20" }), workout({ id: "w5", scheduled_date: "2026-11-01" }), workout({ id: "w6", scheduled_date: "2026-12-13" })],
    });
    const facts = await swimResultFacts(own, USER, TODAY, "UTC", none);
    expect(facts!.swims.map((swim) => swim.activityId)).toEqual(["20111222333"]);
    expect(facts!.planned.map((swim) => swim.id)).toEqual(["w1", "w6"]);
  });

  it("has no swims of the plan when the athlete has no active plan", async () => {
    const { own } = setup({ swim_plans: [{ id: "p1", user_id: USER, status: "completed" }] });
    expect((await swimResultFacts(own, USER, TODAY, "UTC", none))!.planned).toEqual([]);
  });

  it("is the swims of the last days a swim is offered for, and the swims of the plan within reach of them: each at its own edge", async () => {
    const edge = (id: number, startedAt: string) => activity({ garmin_activity_id: id, started_at: startedAt });
    const { own } = setup({
      garmin_activities: [edge(1, "2026-11-25T01:00:00Z"), edge(2, "2026-11-24T23:00:00Z")],
      swim_workouts: [workout({ id: "in-early", scheduled_date: "2026-11-23" }), workout({ id: "out-early", scheduled_date: "2026-11-22" }), workout({ id: "in-late", scheduled_date: "2026-12-13" }), workout({ id: "out-late", scheduled_date: "2026-12-14" })],
    });
    const facts = await swimResultFacts(own, USER, TODAY, "UTC", none);
    expect(facts!.swims.map((swim) => swim.activityId)).toEqual(["1"]);
    expect(facts!.planned.map((swim) => swim.id).sort()).toEqual(["in-early", "in-late"]);
  });

  it("has the swims of the plan that are started with a session still to finish, and not those that are done or whose session is gone", async () => {
    const { own } = setup({
      swim_workouts: [
        workout({ id: "w1" }), workout({ id: "w2", status: "started", session_id: "s2" }), workout({ id: "w3", status: "completed", session_id: "s3" }), workout({ id: "w4", status: "skipped" }),
        workout({ id: "w5", status: "started", session_id: "s5" }), workout({ id: "w6", status: "started", session_id: null }), workout({ id: "w7", status: "started", session_id: "s7" }),
      ],
      sessions: [
        { id: "s2", user_id: USER, performed_at: "2026-12-08T07:00:00Z", completed_at: null, deleted_at: null },
        { id: "s5", user_id: USER, performed_at: "2026-12-08T07:00:00Z", completed_at: null, deleted_at: "2026-12-09T07:00:00Z" },
        { id: "s7", user_id: "user-b", performed_at: "2026-12-08T07:00:00Z", completed_at: null, deleted_at: null },
      ],
    });
    expect((await swimResultFacts(own, USER, TODAY, "UTC", none))!.planned.map((swim) => swim.id).sort()).toEqual(["w1", "w2"]);
  });

  it("does not offer a watch swim that is a swim of the athlete's already, whether or not the coach kept that it was recorded: one dated as the watch swim was, and one logged by hand on the day; varying only that", async () => {
    const own = (sessions: Record<string, unknown>[], cardio: Record<string, unknown>[]) => setup({ sessions, cardio_logs: cardio }).own;
    const session = (over: Record<string, unknown> = {}) => ({ id: "s1", user_id: USER, performed_at: "2026-12-08T07:00:00Z", completed_at: "2026-12-09T09:00:00Z", deleted_at: null, duration_min: 45, ...over });
    const log = (over: Record<string, unknown> = {}) => ({ session_id: "s1", modality: "swimming", duration_sec: 2700, ...over });
    const used = async (client: SupabaseClient) => [...(await swimResultFacts(client, USER, TODAY, "UTC", none))!.used];
    expect(await used(own([session()], [log()]))).toEqual(["20111222333"]);
    expect(await used(own([session()], [log({ modality: "swim" })]))).toEqual(["20111222333"]);
    expect(await used(own([session({ performed_at: "2026-12-08T19:00:00Z" })], [log({ duration_sec: 2400 })]))).toEqual(["20111222333"]);
    expect(await used(own([session({ performed_at: "2026-12-08T19:00:00Z" })], [log({ duration_sec: 600 })]))).toEqual([]);
    expect(await used(own([session()], [log({ modality: "strength" })]))).toEqual([]);
    expect(await used(own([session()], []))).toEqual([]);
    expect(await used(own([session({ user_id: "user-b" })], [log()]))).toEqual([]);
    expect(await used(own([session({ deleted_at: "2026-12-09T10:00:00Z" })], [log()]))).toEqual([]);
    expect(await used(own([session({ completed_at: null })], [log()]))).toEqual([]);
  });

  it("takes the day a swim is on where the athlete lives, for a swim logged by hand on the day of the watch's", async () => {
    const { own } = setup({
      sessions: [{ id: "s1", user_id: USER, performed_at: "2026-12-08T22:30:00Z", completed_at: "2026-12-08T23:30:00Z", deleted_at: null }],
      cardio_logs: [{ session_id: "s1", modality: "swimming", duration_sec: 2400 }],
    });
    expect([...(await swimResultFacts(own, USER, TODAY, "UTC", none))!.used]).toEqual(["20111222333"]);
    expect([...(await swimResultFacts(own, USER, TODAY, "Europe/Helsinki", none))!.used]).toEqual([]);
  });

  it("is nothing when any of it cannot be read, and not a part of it", async () => {
    const reads = { sessions: [{ id: "s1", user_id: USER, performed_at: "2026-12-08T07:00:00Z", completed_at: "2026-12-09T09:00:00Z", deleted_at: null }], cardio_logs: [{ session_id: "s1", modality: "swimming", duration_sec: 2700 }] };
    for (const table of ["garmin_activities", "swim_plans", "swim_workouts", "sessions", "cardio_logs"]) {
      const { own, failing } = setup(reads);
      failing.add(table);
      expect(await swimResultFacts(own, USER, TODAY, "UTC", none), table).toBeNull();
    }
    const { own } = setup();
    expect(await swimResultFacts(own, USER, TODAY, "UTC", async () => { throw new Error("down"); })).toBeNull();
  });
});
