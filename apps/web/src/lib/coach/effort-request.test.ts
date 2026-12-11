import { describe, expect, it, vi } from "vitest";
import type { EffortAsk } from "./effort-ask";
import { effortRequest, type EffortDeps } from "./effort-request";

const ask = (id: string, over: Partial<EffortAsk> = {}): EffortAsk => ({ activityId: id, date: "2026-12-09", modality: "run", minutes: 48, startedAt: "2026-12-09T07:00:00Z", ...over });
const ASKED = [ask("111"), ask("222", { date: "2026-12-07", modality: "bike", minutes: 95 }), ask("333", { date: "2026-12-05", minutes: 31 })];

function setup(over: Partial<EffortDeps> = {}) {
  const keepEffort = vi.fn<EffortDeps["replies"]["keepEffort"]>(async () => undefined);
  const asked = vi.fn(async (): Promise<EffortAsk[] | null> => ASKED);
  const deps: EffortDeps = { shared: true, asked, replies: { keepEffort }, ...over };
  return { keepEffort, asked, deps };
}

describe("the athlete rating a run or ride", () => {
  it("keeps the effort for a run or ride that can be rated now, as the record says it was, and nothing the page sent but which one and the effort", async () => {
    const { deps, keepEffort } = setup();
    expect(await effortRequest({ action: "rate", activityId: "222", rpe: 7, date: "1999-01-01", modality: "run", minutes: 1, rpeNull: true }, deps)).toEqual({ status: 200, body: { kind: "rated" } });
    expect(keepEffort).toHaveBeenCalledOnce();
    expect(keepEffort).toHaveBeenCalledWith({ activityId: "222", rpe: 7, date: "2026-12-07", modality: "bike", minutes: 95 });
  });

  it("takes an effort from 1 to 10 and no other: varying only that", async () => {
    for (const rpe of [1, 5, 10]) expect((await effortRequest({ action: "rate", activityId: "111", rpe }, setup().deps)).status, String(rpe)).toBe(200);
    for (const rpe of [0, 11, -1, 7.5, "7", true, null, undefined, Number.NaN]) {
      const { deps, keepEffort, asked } = setup();
      expect(await effortRequest({ action: "rate", activityId: "111", rpe }, deps), String(rpe)).toEqual({ status: 400, body: { kind: "failed" } });
      expect(keepEffort).not.toHaveBeenCalled();
      expect(asked).not.toHaveBeenCalled();
    }
  });

  it("refuses what is not a request for a run or ride, and reads and writes nothing for it", async () => {
    const bad: unknown[] = [
      null, "rate", [], {}, { action: "record", activityId: "111", rpe: 5 }, { action: "rate", rpe: 5 }, { action: "rate", activityId: 111, rpe: 5 }, { action: "rate", activityId: "11a", rpe: 5 },
      { action: "rate", activityId: "", rpe: 5 }, { action: "rate", activityId: "1".repeat(21), rpe: 5 },
      { action: "skip" }, { action: "skip", activityIds: [] }, { action: "skip", activityIds: "111" }, { action: "skip", activityIds: [111] }, { action: "skip", activityIds: ["111", "x"] },
      { action: "skip", activityIds: ["1", "2", "3", "4"] },
    ];
    for (const body of bad) {
      const { deps, keepEffort, asked } = setup();
      expect(await effortRequest(body, deps), JSON.stringify(body)).toEqual({ status: 400, body: { kind: "failed" } });
      expect(keepEffort).not.toHaveBeenCalled();
      expect(asked).not.toHaveBeenCalled();
    }
  });

  it("says it changed, and keeps nothing, when the run or ride is not one that can be rated now", async () => {
    const { deps, keepEffort } = setup();
    expect(await effortRequest({ action: "rate", activityId: "999", rpe: 5 }, deps)).toEqual({ status: 409, body: { kind: "changed" } });
    expect(keepEffort).not.toHaveBeenCalled();
    // One that was rated meanwhile is no longer asked about.
    const rated = setup({ asked: async () => ASKED.filter((entry) => entry.activityId !== "111") });
    expect((await effortRequest({ action: "rate", activityId: "111", rpe: 5 }, rated.deps)).status).toBe(409);
    expect(rated.keepEffort).not.toHaveBeenCalled();
  });

  it("can rate any run or ride that can be rated now, not only the few the page showed", async () => {
    const many = Array.from({ length: 6 }, (_, index) => ask(String(100 + index)));
    const { deps, keepEffort } = setup({ asked: async () => many });
    expect((await effortRequest({ action: "rate", activityId: "105", rpe: 4 }, deps)).status).toBe(200);
    expect(keepEffort).toHaveBeenCalledOnce();
  });

  it("puts the ones shown aside, each once, with no effort", async () => {
    const { deps, keepEffort } = setup();
    expect(await effortRequest({ action: "skip", activityIds: ["111", "333", "111"] }, deps)).toEqual({ status: 200, body: { kind: "skipped" } });
    expect(keepEffort.mock.calls.map(([kept]) => kept)).toEqual([
      { activityId: "111", rpe: null, date: "2026-12-09", modality: "run", minutes: 48 },
      { activityId: "333", rpe: null, date: "2026-12-05", modality: "run", minutes: 31 },
    ]);
  });

  it("puts nothing aside when any of them is not one that can be rated now", async () => {
    const { deps, keepEffort } = setup();
    expect(await effortRequest({ action: "skip", activityIds: ["111", "999"] }, deps)).toEqual({ status: 409, body: { kind: "changed" } });
    expect(keepEffort).not.toHaveBeenCalled();
  });

  it("is off, and reads and writes nothing, while the coach is not on", async () => {
    const { deps, keepEffort, asked } = setup({ shared: false });
    expect(await effortRequest({ action: "rate", activityId: "111", rpe: 5 }, deps)).toEqual({ status: 503, body: { kind: "not_set_up" } });
    expect(await effortRequest({ action: "skip", activityIds: ["111"] }, deps)).toEqual({ status: 503, body: { kind: "not_set_up" } });
    expect(keepEffort).not.toHaveBeenCalled();
    expect(asked).not.toHaveBeenCalled();
  });

  it("fails, and keeps nothing it cannot be sure of, when what can be rated cannot be read or the write fails", async () => {
    const body = { action: "rate", activityId: "111", rpe: 5 };
    expect(await effortRequest(body, setup({ asked: async () => null }).deps)).toEqual({ status: 500, body: { kind: "failed" } });
    expect(await effortRequest(body, setup({ asked: async () => { throw new Error("down"); } }).deps)).toEqual({ status: 500, body: { kind: "failed" } });
    const { deps } = setup({ replies: { keepEffort: async () => { throw new Error("down"); } } });
    expect(await effortRequest(body, deps)).toEqual({ status: 500, body: { kind: "failed" } });
    expect(await effortRequest({ action: "skip", activityIds: ["111"] }, deps)).toEqual({ status: 500, body: { kind: "failed" } });
  });
});
