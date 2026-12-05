import { describe, expect, it } from "vitest";
import { swimFixture } from "@/lib/swim/__tests__/fixtures";
import type { SwimProgression, SwimProgressionFacts } from "./swim-progression";
import { swimProgressionRequest, type SwimProgressionDeps } from "./swim-progression-request";

const PLAN = "11111111-1111-4111-8111-111111111111";
const PROPOSAL = "0123456789abcdef0123456789abcdef";
const SESSION = "22222222-2222-4222-8222-222222222222";
const WORKOUT = "33333333-3333-4333-8333-333333333333";

const effort = (): SwimProgression => ({
  planRevision: 7,
  facts: { kind: "effort", planId: PLAN, week: 2, weekStart: "2026-12-07", swims: [{ date: "2026-12-07", distance: "400 m" }] },
  rows: [{ workoutId: WORKOUT, sessionId: SESSION, revision: 3, result: { ...swimFixture().history[0]!.result!, lengths: 16, timeMs: 520_000, rpe: null } }],
});
const proposal = (): SwimProgression => ({
  planRevision: 7, rows: [],
  facts: {
    kind: "proposal", planId: PLAN, proposalId: PROPOSAL, week: 2, weekStart: "2026-12-07", nextStart: "2026-12-14", decision: "progress", reasons: ["completed_as_prescribed", "effort_comfortable"],
    done: { swims: 2, planned: 2, plannedDistance: "800 m", doneDistance: "800 m" }, effort: { mean: 5, swims: 2 }, rules: { easyRpe: 6.5, highRpe: 7.5, strongCompletion: 0.95, capFraction: 0.2 }, changes: [],
  } satisfies SwimProgressionFacts,
});

function setup(over: { read?: SwimProgression | null | "throw"; decide?: { error?: string; errorCode?: string; ok?: boolean }; keep?: "fail"; env?: Record<string, string | undefined> } = {}) {
  const seen = { edits: [] as FormData[], decisions: [] as unknown[][], asked: [] as unknown[], reads: 0 };
  const deps: SwimProgressionDeps = {
    read: async () => { seen.reads++; if (over.read === "throw") throw new Error("down"); return over.read === undefined ? effort() : over.read; },
    actions: {
      edit: async (form) => { seen.edits.push(form); return { ok: true }; },
      decide: async (...args) => { seen.decisions.push(args); return over.decide ?? { ok: true }; },
    },
    replies: { keepSwimEffortAsked: async (asked) => { if (over.keep === "fail") throw new Error("down"); seen.asked.push(asked); } },
    env: over.env ?? { COACH_WRITE_WEEKS: "1" },
  };
  return { deps, seen };
}

const giving = { action: "effort", planId: PLAN, week: 2, rpe: 5 };
const deciding = { action: "apply", planId: PLAN, proposalId: PROPOSAL };

describe("giving the week's swims an effort", () => {
  it("gives the effort to the swims the record says have none, with the module's own edit, and reads what the week is again to do it", async () => {
    const { deps, seen } = setup();
    expect(await swimProgressionRequest(giving, deps)).toEqual({ status: 200, body: { kind: "effort" } });
    expect(seen.edits.map((form) => [form.get("workoutId"), form.get("sessionId"), form.get("expectedRevision"), form.get("rpe")])).toEqual([[WORKOUT, SESSION, "3", "5"]]);
  });

  it("takes of the page only which week it is and the effort: swims it names are not the swims written", async () => {
    const { deps, seen } = setup();
    await swimProgressionRequest({ ...giving, rows: [{ workoutId: "x" }], workoutId: "y", lengths: 999 }, deps);
    expect(seen.edits.map((form) => form.get("workoutId"))).toEqual([WORKOUT]);
    expect(seen.edits[0]!.get("lengths")).toBe("16");
  });

  it("is refused when it is not switched on, and nothing is read or written", async () => {
    for (const env of [{}, { COACH_WRITE_WEEKS: "0" }, { COACH_WRITE_WEEKS: "true" }]) {
      const { deps, seen } = setup({ env });
      expect(await swimProgressionRequest(giving, deps)).toEqual({ status: 503, body: { kind: "not_set_up" } });
      expect(seen.reads).toBe(0);
      expect(seen.edits).toEqual([]);
    }
  });

  it("reads the effort as a whole number from 0 to 10, and refuses what is not a week of a plan", async () => {
    for (const rpe of [11, 5.5, "5", -1, NaN, null, undefined]) expect((await swimProgressionRequest({ ...giving, rpe }, setup().deps)).status).toBe(400);
    for (const rpe of [0, 1, 10]) expect((await swimProgressionRequest({ ...giving, rpe }, setup().deps)).status).toBe(200);
    for (const bad of [null, "x", [], {}, { ...giving, action: "erase" }, { ...giving, planId: "p1" }, { ...giving, planId: `${PLAN}x` }, { ...giving, planId: `x${PLAN}` }, { ...giving, week: -1 }, { ...giving, week: 1.5 }, { ...giving, week: "2" }, { ...giving, week: undefined }]) {
      const { deps, seen } = setup();
      expect(await swimProgressionRequest(bad, deps)).toEqual({ status: 400, body: { kind: "failed" } });
      expect(seen.edits).toEqual([]);
    }
    for (const week of [-1, 1.5, "2", undefined]) {
      const { deps, seen } = setup();
      expect(await swimProgressionRequest({ action: "skip", planId: PLAN, week }, deps)).toEqual({ status: 400, body: { kind: "failed" } });
      expect(seen.asked).toEqual([]);
    }
  });

  it("is not written when the week is not the one asked about now: another week or plan, a recommendation already, or nothing", async () => {
    for (const read of [{ ...effort(), facts: { ...effort().facts, week: 3 } } as SwimProgression, { ...effort(), facts: { ...effort().facts, planId: "44444444-4444-4444-8444-444444444444" } } as SwimProgression, proposal(), null]) {
      const { deps, seen } = setup({ read });
      expect(await swimProgressionRequest(giving, deps)).toEqual({ status: 409, body: { kind: "changed" } });
      expect(seen.edits).toEqual([]);
    }
  });

  it("is failed when the record cannot be read, and nothing is written", async () => {
    const { deps, seen } = setup({ read: "throw" });
    expect(await swimProgressionRequest(giving, deps)).toEqual({ status: 500, body: { kind: "failed" } });
    expect(seen.edits).toEqual([]);
  });

  it("says what the module says when it does not take the effort", async () => {
    const refused = setup().deps;
    refused.actions.edit = async () => ({ error: "Swimming: Add a reason for the different pool.", errorCode: "validation" });
    expect(await swimProgressionRequest(giving, refused)).toEqual({ status: 422, body: { kind: "refused", message: "Add a reason for the different pool." } });
    const changed = setup().deps;
    changed.actions.edit = async () => ({ error: "This swim changed. Reload and try again.", errorCode: "validation" });
    expect(await swimProgressionRequest(giving, changed)).toEqual({ status: 409, body: { kind: "changed" } });
    const off = setup().deps;
    off.actions.edit = async () => ({ error: "Swimming is not available yet.", errorCode: "validation" });
    expect(await swimProgressionRequest(giving, off)).toEqual({ status: 503, body: { kind: "not_set_up" } });
  });
});

describe("putting the question aside", () => {
  it("keeps that the week was asked, writes no effort and no decision, and asks for the week that is asked about now", async () => {
    const { deps, seen } = setup();
    expect(await swimProgressionRequest({ action: "skip", planId: PLAN, week: 2 }, deps)).toEqual({ status: 200, body: { kind: "skipped" } });
    expect(seen.asked).toEqual([{ planId: PLAN, week: 2 }]);
    expect(seen.edits).toEqual([]);
    expect(seen.decisions).toEqual([]);
    const other = setup();
    expect(await swimProgressionRequest({ action: "skip", planId: PLAN, week: 5 }, other.deps)).toEqual({ status: 409, body: { kind: "changed" } });
    expect(other.seen.asked).toEqual([]);
  });

  it("is failed when what was asked cannot be kept", async () => {
    expect(await swimProgressionRequest({ action: "skip", planId: PLAN, week: 2 }, setup({ keep: "fail" }).deps)).toEqual({ status: 500, body: { kind: "failed" } });
  });
});

describe("deciding on the recommendation for the week ahead", () => {
  it("applies it with the module's own decision at the revision of the plan as it is read now, and keeps the week as planned by rejecting it", async () => {
    const applied = setup({ read: proposal() });
    expect(await swimProgressionRequest(deciding, applied.deps)).toEqual({ status: 200, body: { kind: "applied" } });
    expect(applied.seen.decisions).toEqual([[PLAN, 7, PROPOSAL, "accepted"]]);
    const kept = setup({ read: proposal() });
    expect(await swimProgressionRequest({ ...deciding, action: "keep" }, kept.deps)).toEqual({ status: 200, body: { kind: "kept" } });
    expect(kept.seen.decisions).toEqual([[PLAN, 7, PROPOSAL, "rejected"]]);
  });

  it("is not decided when it is not the recommendation now: another one, one of another plan, a question about effort, or nothing", async () => {
    const other = proposal();
    if (other.facts.kind === "proposal") other.facts.proposalId = "fedcba9876543210fedcba9876543210";
    const elsewhere = proposal();
    if (elsewhere.facts.kind === "proposal") elsewhere.facts.planId = "44444444-4444-4444-8444-444444444444";
    for (const read of [other, elsewhere, effort(), null]) {
      const { deps, seen } = setup({ read });
      expect(await swimProgressionRequest(deciding, deps)).toEqual({ status: 409, body: { kind: "changed" } });
      expect(seen.decisions).toEqual([]);
    }
  });

  it("refuses what is not a recommendation of a plan", async () => {
    for (const bad of [{ ...deciding, proposalId: "abc" }, { ...deciding, proposalId: PROPOSAL.toUpperCase() }, { ...deciding, proposalId: `${PROPOSAL}0` }, { ...deciding, proposalId: undefined }, { ...deciding, planId: "p" }]) {
      const { deps, seen } = setup({ read: proposal() });
      expect(await swimProgressionRequest(bad, deps)).toEqual({ status: 400, body: { kind: "failed" } });
      expect(seen.decisions).toEqual([]);
    }
  });

  it("says what the module says when it does not take the decision", async () => {
    expect(await swimProgressionRequest(deciding, setup({ read: proposal(), decide: { error: "This recommendation changed. Reload and review it again.", errorCode: "validation" } }).deps)).toEqual({ status: 409, body: { kind: "changed" } });
    expect(await swimProgressionRequest(deciding, setup({ read: proposal(), decide: { error: "boom", errorCode: "transient" } }).deps)).toEqual({ status: 500, body: { kind: "failed" } });
  });
});
