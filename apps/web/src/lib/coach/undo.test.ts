import { describe, expect, it } from "vitest";
import { headOf, type AcceptedRoadmap, type Revision } from "./accepted-roadmap";
import type { RoadmapState } from "./coach-state";
import { roadmap } from "./reply-fixtures";
import { changesState, heldKey, MAX_UNDO_CHARS, readUndoPlan, undoneState, undoPlanOf, type Held } from "./undo";

const next = (state: RoadmapState, id: string, over: Partial<Revision> = {}): RoadmapState => {
  const head = headOf(state.roadmap);
  const revisions: AcceptedRoadmap["revisions"] = [...state.roadmap.revisions, { ...head, id, parent: head.id, cause: { kind: "facts", ref: `ref-${id}` }, ...over }];
  return { ...state, roadmap: { revisions } };
};

const before: Held = { intake: { goals: { main: "keep fit" }, limits: { maxWeeklyMinutes: 300 } }, roadmap };

describe("putting back a change the athlete applied", () => {
  it("has nothing to put back when nothing moved", () => {
    expect(undoPlanOf(before, { intake: { ...before.intake }, roadmap })).toBeNull();
    expect(undoPlanOf({ intake: { limits: { a: 1, b: [1, { c: 2, d: 3 }] } }, roadmap }, { intake: { limits: { b: [1, { d: 3, c: 2 }], a: 1 } }, roadmap })).toBeNull();
  });

  it("is kept for what a change did to the injuries list even when nothing it told the coach moved, and is read back as it was kept; a damaged one is not read", () => {
    const limitations = { created: [{ id: "a", sig: "s" }], severity: [{ id: "b", was: "moderate", now: "mild" }], resolved: ["c"] };
    const plan = undoPlanOf(before, { intake: { ...before.intake }, roadmap }, limitations)!;
    expect(plan).toMatchObject({ set: {}, remove: [], season: null, limitations });
    expect(readUndoPlan(JSON.parse(JSON.stringify(plan)))).toEqual(plan);
    expect(undoPlanOf(before, { intake: { ...before.intake }, roadmap }, { created: [], severity: [], resolved: [] })).toBeNull();
    expect(changesState(plan)).toBe(false);
    expect(changesState(undoPlanOf(before, { intake: { goals: before.intake["goals"] }, roadmap }, limitations)!)).toBe(true);
    for (const damaged of [{ created: "a", severity: [], resolved: [] }, { created: ["a"], severity: [], resolved: [] }, { created: [{ id: "a" }], severity: [], resolved: [] }, { created: [], severity: [{ id: "b" }], resolved: [] }, { created: [], severity: {}, resolved: [] }, "none"]) {
      expect(readUndoPlan({ ...JSON.parse(JSON.stringify(plan)), limitations: damaged })).toBeNull();
    }
  });

  it("is a change when a list is in another order, and when a fact was taken away", () => {
    expect(undoPlanOf({ intake: { days: [1, 2] }, roadmap }, { intake: { days: [2, 1] }, roadmap })).toMatchObject({ set: { days: [1, 2] } });
    const after: Held = { intake: { goals: before.intake["goals"] }, roadmap };
    const plan = undoPlanOf(before, after)!;
    expect(plan).toMatchObject({ set: { limits: { maxWeeklyMinutes: 300 } }, remove: [] });
    expect(undoneState(after, plan)).toEqual(before);
  });

  it("puts back the facts a change set as they were, and takes off the ones it added", () => {
    const after: Held = { intake: { goals: { main: "keep fit" }, limits: { maxWeeklyMinutes: 240 }, toldRuns: [{ date: "2027-01-20" }] }, roadmap };
    const plan = undoPlanOf(before, after)!;
    expect(plan).toMatchObject({ set: { limits: { maxWeeklyMinutes: 300 } }, remove: ["toldRuns"], season: null });
    expect(undoneState(after, plan)).toEqual(before);
  });

  it("puts the season back to the revision it was at, with what was said of it, by taking the new revisions off", () => {
    const moved = { ...next(roadmap, "r90"), assumptions: ["changed"], tradeoffs: ["changed too"] };
    const after: Held = { intake: { ...before.intake, goals: { main: "race" } }, roadmap: moved };
    const plan = undoPlanOf(before, after)!;
    expect(plan.season).toEqual({ head: headOf(roadmap.roadmap).id, assumptions: roadmap.assumptions, tradeoffs: roadmap.tradeoffs });
    const back = undoneState(after, plan)!;
    expect(back.intake).toEqual(before.intake);
    expect(back.roadmap).toEqual(roadmap);
  });

  it("puts back only the season when only the season moved", () => {
    const after: Held = { intake: before.intake, roadmap: next(roadmap, "r90") };
    const plan = undoPlanOf(before, after)!;
    expect(plan).toMatchObject({ set: {}, remove: [] });
    expect(undoneState(after, plan)).toEqual(before);
  });

  it("is not put back once anything told or decided since has changed the state, whichever of the two it changed", () => {
    const after: Held = { intake: { ...before.intake, limits: { maxWeeklyMinutes: 240 } }, roadmap: next(roadmap, "r90") };
    const plan = undoPlanOf(before, after)!;
    expect(undoneState(after, plan)).not.toBeNull();
    expect(undoneState({ ...after, intake: { ...after.intake, toldRuns: [] } }, plan)).toBeNull();
    expect(undoneState({ ...after, roadmap: next(after.roadmap!, "r91") }, plan)).toBeNull();
  });

  it("holds a state to what it was whatever order the database gives its keys", () => {
    const after: Held = { intake: { limits: { maxWeeklyMinutes: 240, level: 2 }, goals: { main: "keep fit" } }, roadmap };
    const plan = undoPlanOf(before, after)!;
    const reread: Held = { intake: { goals: { main: "keep fit" }, limits: { level: 2, maxWeeklyMinutes: 240 } }, roadmap };
    expect(heldKey(reread)).toBe(heldKey(after));
    expect(undoneState(reread, plan)).not.toBeNull();
  });

  it("is not offered for a season that was not carried on from the revisions it had, for one whose words moved without a revision, or for one that appeared", () => {
    const rewritten = next(roadmap, "r90");
    rewritten.roadmap.revisions[0] = { ...rewritten.roadmap.revisions[0]!, id: "other" };
    expect(undoPlanOf(before, { intake: before.intake, roadmap: rewritten })).toBeNull();
    expect(undoPlanOf({ intake: before.intake, roadmap: null }, { intake: { ...before.intake, toldRuns: [] }, roadmap })).toBeNull();
    expect(undoPlanOf(before, { intake: { ...before.intake, toldRuns: [] }, roadmap: { ...roadmap, assumptions: ["changed"] } })).toBeNull();
    expect(undoPlanOf(before, { intake: { ...before.intake, toldRuns: [] }, roadmap: { ...roadmap, tradeoffs: ["changed"] } })).toBeNull();
  });

  it("is not put back when the revision it would go back to is the one the season is at, or is no longer there", () => {
    const after: Held = { intake: before.intake, roadmap: next(roadmap, "r90") };
    const plan = undoPlanOf(before, after)!;
    expect(undoneState({ ...after, roadmap: roadmap }, { ...plan, after: heldKey({ ...after, roadmap }) })).toBeNull();
    expect(undoneState(after, { ...plan, season: { ...plan.season!, head: "gone" } })).toBeNull();
  });

  it("is not kept when what it would hold is larger than the ledger takes, and is kept at exactly the most", () => {
    // The ledger takes an entry of 16 KB (migration 0171), and the entry holds the plan and two ids.
    expect(MAX_UNDO_CHARS + 2 * 36 + 100).toBeLessThan(16_384);
    const planFor = (n: number) => undoPlanOf({ intake: { big: "x".repeat(n) }, roadmap }, { intake: { big: "y" }, roadmap });
    const bare = JSON.stringify(planFor(0)).length;
    expect(JSON.stringify(planFor(MAX_UNDO_CHARS - bare)).length).toBe(MAX_UNDO_CHARS);
    expect(planFor(MAX_UNDO_CHARS - bare)).not.toBeNull();
    expect(planFor(MAX_UNDO_CHARS - bare + 1)).toBeNull();
    expect(planFor(MAX_UNDO_CHARS)).toBeNull();
  });

  it("is read back as it was kept, and a damaged one is not read", () => {
    const after: Held = { intake: { ...before.intake, toldRuns: [] }, roadmap: next(roadmap, "r90") };
    const plan = undoPlanOf(before, after)!;
    expect(readUndoPlan(JSON.parse(JSON.stringify(plan)))).toEqual(plan);
    for (const damaged of [null, "x", [], { ...plan, set: null }, { ...plan, set: [] }, { ...plan, remove: [1] }, { ...plan, after: 3 }, { ...plan, season: { head: 1, assumptions: [], tradeoffs: [] } }, { ...plan, season: { head: "r1", assumptions: "x", tradeoffs: [] } }, { ...plan, season: "r1" }]) {
      expect(readUndoPlan(damaged), JSON.stringify(damaged)).toBeNull();
    }
  });
});
