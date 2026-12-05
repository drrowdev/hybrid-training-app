import { describe, expect, it } from "vitest";
import { lengthsOf, swimResultCandidates, SWIM_MATCH_DAYS, SWIM_RECORD_DAYS, type PlannedSwim, type WatchSwim } from "./swim-result-match";

const TODAY = "2026-12-10";
const swim = (over: Partial<WatchSwim> = {}): WatchSwim => ({ activityId: "a1", startedAt: "2026-12-08T07:00:00Z", swumOn: "2026-12-08", metres: 400, movingSeconds: 520, poolM: 25, ...over });
const planned = (over: Partial<PlannedSwim> = {}): PlannedSwim => ({ id: "w1", planId: "p1", revision: 3, plannedOn: "2026-12-08", plannedLengths: 16, poolM: 25, ...over });
const offered = (swims: WatchSwim[], plans: PlannedSwim[], used: string[] = []) => swimResultCandidates({ swims, planned: plans, used: new Set(used), today: TODAY });

describe("how many lengths a watch swim is", () => {
  it("is the whole lengths its distance comes to, with a metre of slack, and none when it is not whole lengths of its pool or the watch did not record the pool", () => {
    expect(lengthsOf({ metres: 400, poolM: 25 })).toBe(16);
    expect(lengthsOf({ metres: 401, poolM: 25 })).toBe(16);
    expect(lengthsOf({ metres: 399, poolM: 25 })).toBe(16);
    expect(lengthsOf({ metres: 402, poolM: 25 })).toBeNull();
    expect(lengthsOf({ metres: 410, poolM: 25 })).toBeNull();
    expect(lengthsOf({ metres: 400, poolM: 50 })).toBe(8);
    expect(lengthsOf({ metres: 22.9, poolM: 22.86 })).toBe(1);
    expect(lengthsOf({ metres: 400, poolM: null })).toBeNull();
    expect(lengthsOf({ metres: 400, poolM: 0 })).toBeNull();
    expect(lengthsOf({ metres: 0, poolM: 25 })).toBeNull();
    expect(lengthsOf({ metres: 10, poolM: 25 })).toBeNull();
    expect(lengthsOf({ metres: 0.6, poolM: 25 })).toBeNull();
  });
});

describe("the watch swims to offer to be recorded as swims of the plan", () => {
  it("is a pool swim of the planned day in the planned pool: the lengths it was, the time spent swimming and not the time recorded, and the planned swim it is taken for", () => {
    expect(offered([swim()], [planned()])).toEqual([{
      activityId: "a1", workoutId: "w1", workoutRevision: 3, startedAt: "2026-12-08T07:00:00Z", swumOn: "2026-12-08", plannedOn: "2026-12-08", lengths: 16, metres: 400, plannedLengths: 16, timeMs: 520_000, clear: true,
    }]);
  });

  it("is not offered when it was recorded or put aside, is older than the days it is offered for, is after today, or has no time spent swimming: varying only that", () => {
    expect(offered([swim()], [planned()], ["a1"])).toEqual([]);
    expect(offered([swim()], [planned()], ["other"])).toHaveLength(1);
    const oldest = "2026-11-26";
    expect(SWIM_RECORD_DAYS).toBe(14);
    expect(offered([swim({ swumOn: oldest })], [planned({ plannedOn: oldest })])).toHaveLength(1);
    expect(offered([swim({ swumOn: "2026-11-25" })], [planned({ plannedOn: "2026-11-25" })])).toEqual([]);
    expect(offered([swim({ swumOn: "2026-12-10" })], [planned({ plannedOn: "2026-12-10" })])).toHaveLength(1);
    expect(offered([swim({ swumOn: "2026-12-11" })], [planned({ plannedOn: "2026-12-11" })])).toEqual([]);
    expect(offered([swim({ movingSeconds: null })], [planned()])).toEqual([]);
    expect(offered([swim({ movingSeconds: 0 })], [planned()])).toEqual([]);
    expect(offered([swim({ movingSeconds: 1 })], [planned()])).toHaveLength(1);
  });

  it("is not offered when the watch did not record the pool, the distance is not whole lengths of it, or it is not the pool the swim is planned for: varying only that", () => {
    expect(offered([swim({ poolM: null })], [planned()])).toEqual([]);
    expect(offered([swim({ metres: 410 })], [planned()])).toEqual([]);
    expect(offered([swim({ metres: 401 })], [planned()])).toHaveLength(1);
    expect(offered([swim({ poolM: 50, metres: 400 })], [planned()])).toEqual([]);
    expect(offered([swim({ poolM: 22.86, metres: 400.5 })], [planned({ poolM: 22.86 })])).toEqual([]);
    expect(offered([swim({ poolM: 25.04, metres: 401 })], [planned()])).toHaveLength(1);
    expect(offered([swim({ poolM: 25.1, metres: 402 })], [planned()])).toEqual([]);
  });

  it("is taken for the planned swim of its own day, and for the nearest one within the days it may be apart when its day has none: not for one further off", () => {
    const thursday = planned({ id: "thu", plannedOn: "2026-12-10" });
    const tuesday = planned({ id: "tue", plannedOn: "2026-12-08" });
    expect(offered([swim({ swumOn: "2026-12-09", startedAt: "2026-12-09T07:00:00Z" })], [tuesday, thursday]).map((c) => c.workoutId)).toEqual(["tue"]);
    expect(SWIM_MATCH_DAYS).toBe(3);
    expect(offered([swim({ swumOn: "2026-12-08" })], [planned({ plannedOn: "2026-12-05" })])).toHaveLength(1);
    expect(offered([swim({ swumOn: "2026-12-08" })], [planned({ plannedOn: "2026-12-04" })])).toEqual([]);
    expect(offered([swim({ swumOn: "2026-12-08" })], [planned({ plannedOn: "2026-12-11" })])).toHaveLength(1);
    expect(offered([swim({ swumOn: "2026-12-08" })], [planned({ plannedOn: "2026-12-12" })])).toEqual([]);
    expect(offered([swim({ swumOn: "2026-12-08" })], [tuesday, thursday]).map((c) => c.workoutId)).toEqual(["tue"]);
  });

  it("is one swim to one planned swim: a second swim of the day is not taken for the same planned swim, and a swim is not taken for two", () => {
    const first = swim({ activityId: "a1", startedAt: "2026-12-08T07:00:00Z", metres: 400 });
    const second = swim({ activityId: "a2", startedAt: "2026-12-08T17:00:00Z", metres: 200 });
    expect(offered([first, second], [planned()]).map((c) => c.activityId)).toEqual(["a1"]);
    expect(offered([first, second], [planned(), planned({ id: "w2", plannedOn: "2026-12-09", plannedLengths: 8 })]).map((c) => [c.activityId, c.workoutId])).toEqual([["a1", "w1"], ["a2", "w2"]]);
    expect(offered([first], [planned(), planned({ id: "w2" })]).map((c) => c.workoutId)).toEqual(["w1"]);
  });

  it("is taken for the planned swim of its own day before one that is nearer in length on another day, and of swims as near the one whose length is closest to the planned length goes first, then the earlier", () => {
    const own = planned({ id: "own", plannedOn: "2026-12-08", plannedLengths: 8 });
    const other = planned({ id: "other", plannedOn: "2026-12-09", plannedLengths: 16 });
    expect(offered([swim()], [own, other])[0]!.workoutId).toBe("own");
    const near = swim({ activityId: "near", metres: 375, startedAt: "2026-12-08T18:00:00Z" });
    const far = swim({ activityId: "far", metres: 200, startedAt: "2026-12-08T07:00:00Z" });
    expect(offered([far, near], [planned()]).map((c) => c.activityId)).toEqual(["near"]);
    const early = swim({ activityId: "early", startedAt: "2026-12-08T07:00:00Z" });
    const late = swim({ activityId: "late", startedAt: "2026-12-08T18:00:00Z" });
    expect(offered([late, early], [planned()]).map((c) => c.activityId)).toEqual(["early"]);
  });

  it("is offered oldest first, and with nothing planned or nothing swum it is nothing", () => {
    const a = swim({ activityId: "a", startedAt: "2026-12-08T07:00:00Z" });
    const b = swim({ activityId: "b", startedAt: "2026-12-09T07:00:00Z", swumOn: "2026-12-09" });
    expect(offered([b, a], [planned({ id: "x", plannedOn: "2026-12-09" }), planned({ id: "y", plannedOn: "2026-12-08" })]).map((c) => c.activityId)).toEqual(["a", "b"]);
    // The earlier swim is taken for a planned swim two days off, and the later for the one of its own day.
    expect(offered([a, b], [planned({ id: "own", plannedOn: "2026-12-09" }), planned({ id: "far", plannedOn: "2026-12-06" })]).map((c) => [c.activityId, c.workoutId])).toEqual([["a", "far"], ["b", "own"]]);
    expect(offered([], [planned()])).toEqual([]);
    expect(offered([swim()], [])).toEqual([]);
  });

  it("is taken for the earlier of two planned swims as near as each other, and for the one that sorts first of two on the same day: whichever order they are given in", () => {
    const before = planned({ id: "before", plannedOn: "2026-12-07" });
    const after = planned({ id: "after", plannedOn: "2026-12-09" });
    expect(offered([swim()], [after, before]).map((c) => c.workoutId)).toEqual(["before"]);
    expect(offered([swim()], [before, after]).map((c) => c.workoutId)).toEqual(["before"]);
    expect(offered([swim()], [planned({ id: "w2" }), planned({ id: "w1" })]).map((c) => c.workoutId)).toEqual(["w1"]);
  });

  it("keeps the time spent swimming to the millisecond it was", () => {
    expect(offered([swim({ movingSeconds: 520.6 })], [planned()])[0]!.timeMs).toBe(520_600);
    expect(offered([swim({ movingSeconds: 1800 })], [planned()])[0]!.timeMs).toBe(1_800_000);
  });
});

describe("which watch swims are clear: they could be taken for no other swim of the plan, and are recorded without asking", () => {
  const clear = (swims: WatchSwim[], plans: PlannedSwim[]) => offered(swims, plans).map((c) => [c.activityId, c.workoutId, c.clear]);

  it("is a swim of the planned day when nothing else is of that day, whatever else is planned or swum in the days around it", () => {
    expect(clear([swim()], [planned()])).toEqual([["a1", "w1", true]]);
    // A swim planned three days later is not of its day: the swim is the one of its own.
    expect(clear([swim()], [planned(), planned({ id: "w2", plannedOn: "2026-12-11" })])).toEqual([["a1", "w1", true]]);
    // A swim of another day that no plan of that day could take, and so is not recorded at all.
    expect(clear([swim(), swim({ activityId: "a2", startedAt: "2026-12-09T07:00:00Z", swumOn: "2026-12-09" })], [planned()])).toEqual([["a1", "w1", true]]);
  });

  it("is the only pair there is, even a day or two from the planned day", () => {
    expect(clear([swim({ swumOn: "2026-12-09", startedAt: "2026-12-09T07:00:00Z" })], [planned()])).toEqual([["a1", "w1", true]]);
    expect(clear([swim({ swumOn: "2026-12-10", startedAt: "2026-12-10T07:00:00Z" })], [planned()])).toEqual([["a1", "w1", true]]);
  });

  it("is not clear when the swim could be taken for two swims of the plan, though one is nearer: the athlete says which", () => {
    const tuesday = planned({ id: "tue", plannedOn: "2026-12-08" });
    const friday = planned({ id: "fri", plannedOn: "2026-12-11" });
    const wednesday = swim({ swumOn: "2026-12-09", startedAt: "2026-12-09T07:00:00Z" });
    expect(clear([wednesday], [tuesday, friday])).toEqual([["a1", "tue", false]]);
    // Varying only the second planned swim: out of reach of the swim, it takes nothing from it.
    expect(clear([wednesday], [tuesday, planned({ id: "fri", plannedOn: "2026-12-13" })])).toEqual([["a1", "tue", true]]);
  });

  it("is not clear when the planned swim could be taken for two swims of the watch: two swims of a day, or two swims as near", () => {
    const two = [swim(), swim({ activityId: "a2", startedAt: "2026-12-08T17:00:00Z", metres: 500 })];
    expect(clear(two, [planned()]).map(([, , isClear]) => isClear)).toEqual([false]);
    const apart = [swim({ swumOn: "2026-12-07", startedAt: "2026-12-07T07:00:00Z" }), swim({ activityId: "a2", swumOn: "2026-12-09", startedAt: "2026-12-09T07:00:00Z" })];
    expect(clear(apart, [planned()]).map(([, , isClear]) => isClear)).toEqual([false]);
  });

  it("is not clear when two swims of the plan are of the swim's day, and is when the plan's other swim is of another day", () => {
    expect(clear([swim()], [planned(), planned({ id: "w2" })]).map(([, , isClear]) => isClear)).toEqual([false]);
    expect(clear([swim()], [planned(), planned({ id: "w2", plannedOn: "2026-12-09" })])).toEqual([["a1", "w1", true]]);
  });

  it("is each of two swims when each is of the day its own swim of the plan is planned for", () => {
    const week = [swim({ activityId: "mon", swumOn: "2026-12-07", startedAt: "2026-12-07T07:00:00Z" }), swim({ activityId: "thu", swumOn: "2026-12-10", startedAt: "2026-12-10T07:00:00Z" })];
    const plans = [planned({ id: "pm", plannedOn: "2026-12-07" }), planned({ id: "pt", plannedOn: "2026-12-10" })];
    expect(clear(week, plans)).toEqual([["mon", "pm", true], ["thu", "pt", true]]);
    // Each a day off its own swim of the plan, and the other swim of the plan within reach of it: nothing is clear.
    const late = [planned({ id: "pt", plannedOn: "2026-12-08" }), planned({ id: "pf", plannedOn: "2026-12-11" })];
    expect(clear(week, late).map(([, , isClear]) => isClear)).toEqual([false, false]);
  });

  it("is not clear for a swim that the watch swim was already settled for: a settled swim takes no part", () => {
    const week = [swim(), swim({ activityId: "a2", startedAt: "2026-12-08T17:00:00Z" })];
    expect(offered(week, [planned()], ["a2"]).map((c) => [c.activityId, c.clear])).toEqual([["a1", true]]);
  });
});
