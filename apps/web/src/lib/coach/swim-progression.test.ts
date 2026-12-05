import { describe, expect, it } from "vitest";
import { swimFixture } from "@/lib/swim/__tests__/fixtures";
import type { SwimHistoryRow } from "@/lib/swim/model";
import { swimWeekKey } from "./reply-store";
import { swimProgressionOf } from "./swim-progression";

const TODAY = "2026-09-12";
const NOT_ASKED: ReadonlySet<string> = new Set();

/** The module's fixture with the week just ended swum at the effort given (null: none), as it would be recorded from the watch. */
function week(rpe: number | null, over: (row: SwimHistoryRow, index: number) => Partial<SwimHistoryRow> = () => ({})) {
  const { plan, history } = swimFixture();
  const rated = history.map((row, index) => ({ ...row, ...(row.result ? { result: { ...row.result, rpe } } : {}), ...over(row, index) }));
  return { plan, history: rated };
}

describe("the week of swims just ended, from the swimming module's own derivation", () => {
  it("is the module's recommendation for the week ahead when the week was swum with an effort: what it rests on, and what changes", () => {
    const { plan, history } = week(5);
    const progression = swimProgressionOf({ plan, history, today: TODAY, asked: NOT_ASKED })!;
    expect(progression.planRevision).toBe(plan.revision);
    expect(progression.rows).toEqual([]);
    const facts = progression.facts;
    if (facts.kind !== "proposal") throw new Error("expected a recommendation");
    expect(facts).toMatchObject({ planId: plan.id, week: 0, weekStart: "2026-09-07", nextStart: "2026-09-14", decision: "progress", effort: { mean: 5, swims: 2 }, done: { swims: 2, planned: 2 } });
    expect(facts.proposalId).toMatch(/^[0-9a-f]{32}$/);
    expect(facts.reasons).toEqual(expect.arrayContaining(["completed_as_prescribed", "effort_comfortable"]));
    expect(facts.rules).toEqual({ easyRpe: 6.5, highRpe: 7.5, strongCompletion: 0.95, capFraction: 0.2 });
    expect(facts.changes.length).toBeGreaterThan(0);
    for (const change of facts.changes) expect(change.before).not.toBe(change.after);
    expect(facts.changes.map((change) => change.date)).toEqual(expect.arrayContaining(["2026-09-14"]));
    expect(facts.changes.every((change) => change.date >= "2026-09-14" && change.date < "2026-09-21")).toBe(true);
    expect(facts.changes.map((change) => change.date)).toEqual(["2026-09-14", "2026-09-17"]);
  });

  it("lists what changes by day, whatever order the swims were read in", () => {
    const { plan, history } = week(5);
    const facts = swimProgressionOf({ plan, history: [...history].reverse(), today: TODAY, asked: NOT_ASKED })!.facts;
    expect(facts.kind === "proposal" && facts.changes.map((change) => change.date)).toEqual(["2026-09-14", "2026-09-17"]);
  });

  it("is the effort asked for when the module holds the plan because none was given: the swims of the week that have none, and nothing to apply yet", () => {
    const { plan, history } = week(null, (row) => ({ workout: { ...row.workout, revision: 3 } }));
    const progression = swimProgressionOf({ plan, history, today: TODAY, asked: NOT_ASKED })!;
    expect(progression.facts).toMatchObject({ kind: "effort", planId: plan.id, week: 0, weekStart: "2026-09-07" });
    if (progression.facts.kind !== "effort") throw new Error("expected the question");
    expect(progression.facts.swims.map((swim) => swim.date)).toEqual(["2026-09-07", "2026-09-10"]);
    expect(progression.rows.map((row) => [row.workoutId, row.revision, row.sessionId])).toEqual(history.slice(0, 2).map((row) => [row.workout.id, row.workout.revision, row.workout.session_id]));
    expect(progression.rows.every((row) => row.result.rpe === null)).toBe(true);
  });

  it("asks for the swims that have no effort and not the ones that do", () => {
    const { plan, history } = week(null, (row, index) => (index === 0 && row.result ? { result: { ...row.result, rpe: 4 } } : {}));
    const progression = swimProgressionOf({ plan, history, today: TODAY, asked: NOT_ASKED })!;
    expect(progression.facts.kind).toBe("effort");
    expect(progression.rows.map((row) => row.workoutId)).toEqual([history[1]!.workout.id]);
  });

  it("asks once for a week: a week asked about is not asked about again, and that week is the one of that plan", () => {
    const { plan, history } = week(null);
    expect(swimProgressionOf({ plan, history, today: TODAY, asked: new Set([swimWeekKey(plan.id, 0)]) })).toBeNull();
    expect(swimProgressionOf({ plan, history, today: TODAY, asked: new Set([swimWeekKey(plan.id, 1)]) })?.facts.kind).toBe("effort");
    expect(swimProgressionOf({ plan, history, today: TODAY, asked: new Set([swimWeekKey("00000000-0000-4000-8000-0000000000ff", 0)]) })?.facts.kind).toBe("effort");
  });

  it("does not hold the recommendation back for a week that was asked about once an effort is given", () => {
    const { plan, history } = week(6);
    expect(swimProgressionOf({ plan, history, today: TODAY, asked: new Set([swimWeekKey(plan.id, 0)]) })?.facts.kind).toBe("proposal");
  });

  it("does not ask for a swim that is in the Trash or whose source is gone", () => {
    for (const gone of [{ deleted: true }, { sourceGone: true }]) {
      const { plan, history } = week(null, (_row, index) => (index === 0 ? gone : {}));
      const progression = swimProgressionOf({ plan, history, today: TODAY, asked: NOT_ASKED });
      expect(progression?.rows.map((row) => row.workoutId) ?? []).not.toContain(history[0]!.workout.id);
    }
  });

  it("keeps the plan as it is for a week swum at a higher effort, with no change to the swims, and eases it for a hard one", () => {
    const held = swimProgressionOf({ plan: week(7).plan, history: week(7).history, today: TODAY, asked: NOT_ASKED })!.facts;
    expect(held).toMatchObject({ kind: "proposal", decision: "hold", changes: [] });
    const hard = swimProgressionOf({ plan: week(9).plan, history: week(9).history, today: TODAY, asked: NOT_ASKED })!.facts;
    expect(hard).toMatchObject({ kind: "proposal", decision: "reduce" });
    if (hard.kind === "proposal") expect(hard.changes.length).toBeGreaterThan(0);
  });

  it("counts the swims of the week that were done against those planned, and the swims that were given an effort apart from them", () => {
    const skipped = week(5, (row, index) => (index === 0 ? { workout: { ...row.workout, session_id: null, status: "skipped" as const }, result: null, completedAt: null, performedAt: null } : {}));
    const missed = swimProgressionOf({ plan: skipped.plan, history: skipped.history, today: TODAY, asked: NOT_ASKED })!.facts;
    expect(missed).toMatchObject({ kind: "proposal", done: { swims: 1, planned: 2 }, effort: { mean: 5, swims: 1 } });
    const half = week(null, (row, index) => (index === 0 && row.result ? { result: { ...row.result, rpe: 9 } } : {}));
    const rated = swimProgressionOf({ plan: half.plan, history: half.history, today: TODAY, asked: NOT_ASKED })!.facts;
    expect(rated).toMatchObject({ kind: "proposal", decision: "reduce", done: { swims: 2, planned: 2 }, effort: { mean: 9, swims: 1 } });
  });

  it("is nothing when the module has nothing to recommend: the week is not over, or the week was recommended on already", () => {
    const { plan, history } = swimFixture();
    const unswum = history.map((row) => ({ ...row, workout: { ...row.workout, status: "scheduled" as const, session_id: null }, result: null, completedAt: null, performedAt: null }));
    expect(swimProgressionOf({ plan, history: unswum, today: "2026-09-08", asked: NOT_ASKED })).toBeNull();
    const rated = week(5);
    const first = swimProgressionOf({ plan: rated.plan, history: rated.history, today: TODAY, asked: NOT_ASKED })!;
    if (first.facts.kind !== "proposal") throw new Error("expected a recommendation");
    const decided = { ...rated.plan, state: { ...rated.plan.state, decisions: [{ id: first.facts.proposalId, kind: "progression" as const, decision: "accepted" as const, recordedAt: "2026-09-12T12:00:00Z", ruleVersion: "t", generatorVersion: "t", inputSnapshot: {} }] } };
    expect(swimProgressionOf({ plan: decided, history: rated.history, today: TODAY, asked: NOT_ASKED })).toBeNull();
  });

  it("is nothing for a plan that is not active", () => {
    const { plan, history } = week(5);
    expect(swimProgressionOf({ plan: { ...plan, status: "paused" }, history, today: TODAY, asked: NOT_ASKED })).toBeNull();
  });
});
