import { describe, expect, it } from "vitest";
import type { SwimResultFacts } from "./swim-result-read";
import { MAX_AUTO_SWIMS, recordClearSwims } from "./swim-result-auto";
import type { SwimResultDeps } from "./swim-result-request";
import type { SwimRecorded } from "./swim-result-writer";

const WORKOUT = (n: number): string => `22222222-2222-4222-8222-22222222222${n}`;
const swim = (id: string, day: string, over: Record<string, unknown> = {}) => ({ activityId: id, startedAt: `${day}T07:00:00Z`, swumOn: day, metres: 400, movingSeconds: 520, poolM: 25, ...over });
const plan = (n: number, day: string) => ({ id: WORKOUT(n), planId: "p1", revision: 3, plannedOn: day, plannedLengths: 16, poolM: 25 });

type Setup = { facts?: SwimResultFacts | null; written?: (workoutId: string) => SwimRecorded; env?: Record<string, string | undefined>; recordedBefore?: Set<string> };

function setup(over: Setup = {}) {
  const seen = { written: [] as { workoutId: string; activityId: string; rpe: number | null }[], marks: [] as unknown[], factsRead: 0 };
  const facts: SwimResultFacts = over.facts === undefined || over.facts === null
    ? { swims: [swim("1001", "2026-12-08")], planned: [plan(1, "2026-12-08")], used: new Set() }
    : over.facts;
  const deps: SwimResultDeps = {
    facts: async () => { seen.factsRead++; return over.facts === null ? null : facts; },
    today: "2026-12-10",
    writer: {
      recorded: async (workoutId) => (over.recordedBefore?.has(workoutId) ? "33333333-3333-4333-8333-333333333333" : null),
      record: async ({ candidate, rpe }) => {
        seen.written.push({ workoutId: candidate.workoutId, activityId: candidate.activityId, rpe });
        return over.written ? over.written(candidate.workoutId) : { status: "recorded", sessionId: "11111111-1111-4111-8111-111111111111" };
      },
    },
    replies: { keepSwimRecorded: async (mark) => { seen.marks.push(mark); }, keepSwimDeclined: async () => undefined },
    env: over.env ?? { COACH_WRITE_WEEKS: "1" },
  };
  return { deps, seen };
}

describe("recording the watch swims that can only be one swim of the plan", () => {
  it("records a clear swim with no effort, through the same request as the athlete's own tap, and keeps that it is settled", async () => {
    const { deps, seen } = setup();
    expect(await recordClearSwims(deps)).toEqual({ recorded: 1 });
    expect(seen.written).toEqual([{ workoutId: WORKOUT(1), activityId: "1001", rpe: null }]);
    expect(seen.marks).toEqual([{ activityId: "1001", workoutId: WORKOUT(1), sessionId: "11111111-1111-4111-8111-111111111111" }]);
  });

  it("leaves a swim that could be taken for another to the athlete: nothing is written, and varying only that makes it clear", async () => {
    const ambiguous = setup({ facts: { swims: [swim("1001", "2026-12-09")], planned: [plan(1, "2026-12-08"), plan(2, "2026-12-11")], used: new Set() } });
    expect(await recordClearSwims(ambiguous.deps)).toEqual({ recorded: 0 });
    expect(ambiguous.seen.written).toEqual([]);
    const unambiguous = setup({ facts: { swims: [swim("1001", "2026-12-09")], planned: [plan(1, "2026-12-08")], used: new Set() } });
    expect(await recordClearSwims(unambiguous.deps)).toEqual({ recorded: 1 });
  });

  it("records each of several clear swims, and only the clear ones", async () => {
    const { deps, seen } = setup({
      facts: { swims: [swim("1001", "2026-12-07"), swim("1002", "2026-12-10"), swim("1003", "2026-12-10", { startedAt: "2026-12-10T17:00:00Z" })], planned: [plan(1, "2026-12-07"), plan(2, "2026-12-10")], used: new Set() },
    });
    // The two swims of the 10th are the athlete's to place; the swim of the 7th is the only one of its day.
    expect(await recordClearSwims(deps)).toEqual({ recorded: 1 });
    expect(seen.written.map((w) => w.activityId)).toEqual(["1001"]);
  });

  it("records at most three in a pass, and the rest on the next", async () => {
    const days = ["2026-11-30", "2026-12-02", "2026-12-04", "2026-12-06", "2026-12-08"];
    const { deps, seen } = setup({ facts: { swims: days.map((day, index) => swim(`${2000 + index}`, day)), planned: days.map((day, index) => plan(index + 1, day)), used: new Set() } });
    expect(MAX_AUTO_SWIMS).toBe(3);
    expect(await recordClearSwims(deps)).toEqual({ recorded: 3 });
    expect(seen.written).toHaveLength(3);
  });

  it("does not record a swim already settled, which is what makes a pass made twice record it once", async () => {
    const settled = setup({ facts: { swims: [swim("1001", "2026-12-08")], planned: [plan(1, "2026-12-08")], used: new Set(["1001"]) } });
    expect(await recordClearSwims(settled.deps)).toEqual({ recorded: 0 });
    expect(settled.seen.written).toEqual([]);
  });

  it("counts only what was recorded: a swim the module refuses or that changed is left as it is, and does not stop the others", async () => {
    const facts: SwimResultFacts = { swims: [swim("1001", "2026-12-07"), swim("1002", "2026-12-10")], planned: [plan(1, "2026-12-07"), plan(2, "2026-12-10")], used: new Set() };
    const refused = setup({ facts, written: (workoutId) => (workoutId === WORKOUT(1) ? { status: "refused", message: "Review your active limitations before starting this swim." } : { status: "recorded", sessionId: "11111111-1111-4111-8111-111111111111" }) });
    expect(await recordClearSwims(refused.deps)).toEqual({ recorded: 1 });
    expect(refused.seen.written.map((w) => w.activityId)).toEqual(["1001", "1002"]);
    for (const status of ["changed", "failed", "off"] as const) {
      const other = setup({ written: () => ({ status }) as SwimRecorded });
      expect(await recordClearSwims(other.deps), status).toEqual({ recorded: 0 });
    }
  });

  it("goes on after a swim that throws", async () => {
    const facts: SwimResultFacts = { swims: [swim("1001", "2026-12-07"), swim("1002", "2026-12-10")], planned: [plan(1, "2026-12-07"), plan(2, "2026-12-10")], used: new Set() };
    const { deps } = setup({ facts });
    let calls = 0;
    const throwing: SwimResultDeps = { ...deps, writer: { ...deps.writer, record: async (input) => { if (++calls === 1) throw new Error("down"); return deps.writer.record(input); } } };
    expect(await recordClearSwims(throwing)).toEqual({ recorded: 1 });
    expect(calls).toBe(2);
  });

  it("reads and writes nothing where recording is not switched on, and nothing when the record cannot be read", async () => {
    for (const env of [{}, { COACH_WRITE_WEEKS: "0" }, { COACH_WRITE_WEEKS: "true" }]) {
      const { deps, seen } = setup({ env });
      expect(await recordClearSwims(deps)).toEqual({ recorded: 0 });
      expect(seen.factsRead).toBe(0);
      expect(seen.written).toEqual([]);
    }
    const unread = setup({ facts: null });
    expect(await recordClearSwims(unread.deps)).toEqual({ recorded: 0 });
    expect(unread.seen.written).toEqual([]);
    const throws: SwimResultDeps = { ...setup().deps, facts: async () => { throw new Error("down"); } };
    expect(await recordClearSwims(throws)).toEqual({ recorded: 0 });
  });

  it("does not record again a swim that is recorded already and whose settled mark was lost: it is kept as settled and not written", async () => {
    const { deps, seen } = setup({ recordedBefore: new Set([WORKOUT(1)]) });
    expect(await recordClearSwims(deps)).toEqual({ recorded: 1 });
    expect(seen.written).toEqual([]);
    expect(seen.marks).toEqual([{ activityId: "1001", workoutId: WORKOUT(1), sessionId: "33333333-3333-4333-8333-333333333333" }]);
  });
});
