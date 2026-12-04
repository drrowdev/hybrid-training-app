import { describe, expect, it } from "vitest";
import type { SwimResultFacts } from "./swim-result-read";
import { swimResultRequest, type SwimResultDeps } from "./swim-result-request";
import type { SwimRecorded } from "./swim-result-writer";
import { swimResultRequestOf } from "@/components/coach/coach-view";

const WORKOUT = "22222222-2222-4222-8222-222222222222";
const SESSION = "11111111-1111-4111-8111-111111111111";
const facts = (): SwimResultFacts => ({
  swims: [{ activityId: "20111222333", startedAt: "2026-12-08T07:00:00Z", swumOn: "2026-12-08", metres: 400, movingSeconds: 520, poolM: 25 }],
  planned: [{ id: WORKOUT, planId: "p1", revision: 3, plannedOn: "2026-12-08", plannedLengths: 16, poolM: 25 }],
  used: new Set(),
});
const asking = { action: "record", workoutId: WORKOUT, activityId: "20111222333" };

function setup(over: { facts?: SwimResultFacts | null; recorded?: string | null; written?: SwimRecorded; keep?: "fail"; env?: Record<string, string | undefined> } = {}) {
  const seen = { recorded: [] as unknown[], declined: [] as unknown[], written: [] as unknown[], factsRead: 0 };
  const deps: SwimResultDeps = {
    facts: async () => { seen.factsRead++; return over.facts === undefined ? facts() : over.facts; },
    today: "2026-12-10",
    writer: {
      recorded: async () => over.recorded ?? null,
      record: async (input) => { seen.written.push(input); return over.written ?? { status: "recorded", sessionId: SESSION }; },
    },
    replies: {
      keepSwimRecorded: async (mark) => { if (over.keep === "fail") throw new Error("down"); seen.recorded.push(mark); },
      keepSwimDeclined: async (mark) => { if (over.keep === "fail") throw new Error("down"); seen.declined.push(mark); },
    },
    env: over.env ?? { COACH_WRITE_WEEKS: "1" },
  };
  return { deps, seen };
}

describe("recording a watch swim as a swim of the plan", () => {
  it("records the swim the record has now, with the effort they gave it, and keeps that the watch swim is settled", async () => {
    const { deps, seen } = setup();
    expect(await swimResultRequest({ ...asking, rpe: 6 }, deps)).toEqual({ status: 200, body: { kind: "recorded" } });
    expect(seen.written).toEqual([{ candidate: expect.objectContaining({ activityId: "20111222333", workoutId: WORKOUT, lengths: 16, timeMs: 520_000, workoutRevision: 3 }), rpe: 6 }]);
    expect(seen.recorded).toEqual([{ activityId: "20111222333", workoutId: WORKOUT, sessionId: SESSION }]);
  });

  it("takes nothing of the swim from what the page sent but which swim it is and the effort", async () => {
    const { deps, seen } = setup();
    await swimResultRequest({ ...asking, lengths: 999, timeMs: 1, metres: 99_999, startedAt: "2020-01-01T00:00:00Z", workoutRevision: 9 }, deps);
    expect(seen.written[0]).toMatchObject({ candidate: { lengths: 16, timeMs: 520_000, startedAt: "2026-12-08T07:00:00Z", workoutRevision: 3, metres: 400 }, rpe: null });
  });

  it("is refused when it is not switched on, and nothing is read or written", async () => {
    for (const env of [{}, { COACH_WRITE_WEEKS: "0" }, { COACH_WRITE_WEEKS: "true" }]) {
      const { deps, seen } = setup({ env });
      expect(await swimResultRequest(asking, deps)).toEqual({ status: 503, body: { kind: "not_set_up" } });
      expect(seen.factsRead).toBe(0);
      expect(seen.written).toEqual([]);
    }
  });

  it("reads the effort as a whole number from 0 to 10 or none, and refuses what is not a swim to record", async () => {
    for (const rpe of [11, 5.5, "5", -1, NaN, {}]) expect((await swimResultRequest({ ...asking, rpe }, setup().deps)).status).toBe(400);
    for (const rpe of [0, 1, 10, null, undefined]) expect((await swimResultRequest({ ...asking, rpe }, setup().deps)).status).toBe(200);
    for (const bad of [null, "x", [], {}, { ...asking, action: "erase" }, { ...asking, activityId: "abc" }, { ...asking, activityId: "1a" }, { ...asking, activityId: "a1" }, { ...asking, activityId: 12 }, { ...asking, activityId: "" }, { ...asking, workoutId: "w1" }, { ...asking, workoutId: `${WORKOUT}x` }, { ...asking, workoutId: `x${WORKOUT}` }, { ...asking, workoutId: undefined }, { action: "record" }]) {
      const { deps, seen } = setup();
      expect(await swimResultRequest(bad, deps)).toEqual({ status: 400, body: { kind: "failed" } });
      expect(seen.written).toEqual([]);
    }
  });

  it("is not recorded when the record does not take the watch swim for that swim of the plan: another swim of the plan, a swim already settled, or one out of reach", async () => {
    for (const changed of [
      { ...asking, workoutId: "33333333-3333-4333-8333-333333333333" },
      { ...asking, activityId: "5" },
    ]) {
      const { deps, seen } = setup();
      expect(await swimResultRequest(changed, deps)).toEqual({ status: 409, body: { kind: "changed" } });
      expect(seen.written).toEqual([]);
    }
    const settled = setup({ facts: { ...facts(), used: new Set(["20111222333"]) } });
    expect(await swimResultRequest(asking, settled.deps)).toEqual({ status: 409, body: { kind: "changed" } });
    const far = setup({ facts: { ...facts(), planned: [{ ...facts().planned[0]!, plannedOn: "2026-12-03" }] } });
    expect(await swimResultRequest(asking, far.deps)).toEqual({ status: 409, body: { kind: "changed" } });
    expect((await swimResultRequest(asking, setup().deps)).status).toBe(200);
  });

  it("answers what the writer says: refused with the module's own words, changed, off, or failed", async () => {
    const answer = async (written: SwimRecorded) => swimResultRequest(asking, setup({ written }).deps);
    expect(await answer({ status: "refused", message: "Clear your limitation first." })).toEqual({ status: 422, body: { kind: "refused", message: "Clear your limitation first." } });
    expect(await answer({ status: "changed" })).toEqual({ status: 409, body: { kind: "changed" } });
    expect(await answer({ status: "off" })).toEqual({ status: 503, body: { kind: "not_set_up" } });
    expect(await answer({ status: "failed" })).toEqual({ status: 500, body: { kind: "failed" } });
    const { deps, seen } = setup({ written: { status: "failed" } });
    await swimResultRequest(asking, deps);
    expect(seen.recorded).toEqual([]);
  });

  it("is failed when the record cannot be read, and nothing is written", async () => {
    const { deps, seen } = setup({ facts: null });
    expect(await swimResultRequest(asking, deps)).toEqual({ status: 500, body: { kind: "failed" } });
    expect(seen.written).toEqual([]);
    const throwing = setup();
    throwing.deps.facts = async () => { throw new Error("down"); };
    expect(await swimResultRequest(asking, throwing.deps)).toEqual({ status: 500, body: { kind: "failed" } });
  });

  it("is recorded all the same when the coach could not keep that the swim is settled", async () => {
    const { deps } = setup({ keep: "fail" });
    expect(await swimResultRequest(asking, deps)).toEqual({ status: 200, body: { kind: "recorded" } });
  });

  it("is not recorded twice: a swim already recorded from this watch swim is kept as settled and not written again, even when the record no longer offers it", async () => {
    const { deps, seen } = setup({ recorded: SESSION, facts: { ...facts(), planned: [] } });
    expect(await swimResultRequest(asking, deps)).toEqual({ status: 200, body: { kind: "recorded" } });
    expect(seen.written).toEqual([]);
    expect(seen.recorded).toEqual([{ activityId: "20111222333", workoutId: WORKOUT, sessionId: SESSION }]);
  });
});

describe("putting a watch swim aside", () => {
  it("is asked for the way the page asks for it, whatever it sends with it, and the same for a swim to record with or without an effort", async () => {
    const record = swimResultRequestOf({ action: "record", activityId: "20111222333", workoutId: WORKOUT, rpe: 7 });
    expect(record).toEqual({ action: "record", activityId: "20111222333", workoutId: WORKOUT, rpe: 7 });
    expect(swimResultRequestOf({ action: "record", activityId: "20111222333", workoutId: WORKOUT, rpe: null })).toEqual({ action: "record", activityId: "20111222333", workoutId: WORKOUT });
    expect(swimResultRequestOf({ action: "decline", activityId: "20111222333" })).toEqual({ action: "decline", activityId: "20111222333" });
    for (const body of [record, swimResultRequestOf({ action: "record", activityId: "20111222333", workoutId: WORKOUT, rpe: null }), swimResultRequestOf({ action: "decline", activityId: "20111222333" })]) {
      expect((await swimResultRequest(body, setup().deps)).status).toBe(200);
    }
  });

  it("keeps it as settled, whether or not the record offers it now, and reads nothing", async () => {
    const { deps, seen } = setup();
    expect(await swimResultRequest({ action: "decline", activityId: "20111222333" }, deps)).toEqual({ status: 200, body: { kind: "declined" } });
    expect(seen.declined).toEqual([{ activityId: "20111222333" }]);
    expect(seen.factsRead).toBe(0);
    expect(seen.written).toEqual([]);
  });

  it("is refused when it is not switched on, is not a swim of the watch, or could not be kept", async () => {
    expect(await swimResultRequest({ action: "decline", activityId: "1" }, setup({ env: {} }).deps)).toEqual({ status: 503, body: { kind: "not_set_up" } });
    expect((await swimResultRequest({ action: "decline", activityId: "x" }, setup().deps)).status).toBe(400);
    expect((await swimResultRequest({ action: "decline" }, setup().deps)).status).toBe(400);
    expect(await swimResultRequest({ action: "decline", activityId: "1" }, setup({ keep: "fail" }).deps)).toEqual({ status: 500, body: { kind: "failed" } });
  });
});
