import { describe, expect, it } from "vitest";
import { DEFAULT_POLICY } from "./authority";
import {
  activePolicy, activePoolBlackout, approveFixtureMove, grantSwimMoves, newCoachFixture, previewFixtureMove,
  recordPoolClosure, revokeGrants,
} from "./prototype";

describe("offline coach prototype", () => {
  function fixture() {
    const state = newCoachFixture();
    recordPoolClosure(state, { weekday: 2, from: "2026-11-23", through: "2026-12-06" });
    return state;
  }

  it("approves only the reviewed date, and returns the same receipt on retry", () => {
    const state = fixture();
    const before = structuredClone(state.swims);
    const review = previewFixtureMove(state)!;
    expect(state.swims).toEqual(before);
    expect(() => approveFixtureMove(state, "unreviewed")).toThrow();
    expect(approveFixtureMove(state, review.id)).toEqual({ receipt: review, replayed: false });
    expect(state.swims.map((swim) => swim.date)).toEqual([
      "2026-11-26", ...before.slice(1).map((swim) => swim.date),
    ]);
    expect(approveFixtureMove(state, review.id)).toEqual({ receipt: review, replayed: true });
    expect(state.approved).toEqual([review]);
  });

  it("does not apply a review after a preference correction", () => {
    const state = fixture();
    const review = previewFixtureMove(state)!;
    recordPoolClosure(state, { weekday: 0, from: "2026-11-23", through: "2026-12-06" });
    expect(() => approveFixtureMove(state, review.id)).toThrow();
    expect(previewFixtureMove(state)).toBeNull();
    expect(state.swims[0]!.date).toBe("2026-11-25");
    expect(state.approved).toHaveLength(0);
  });

  it("remembers the closure, the proposal, the decision and the action, and drops the closure when it ends", () => {
    const state = fixture();
    const review = previewFixtureMove(state)!;
    approveFixtureMove(state, review.id);
    expect(state.memory.map((entry) => entry.kind)).toEqual(["statement", "proposal", "decision", "action"]);
    expect(activePoolBlackout(state)).toMatchObject({ weekday: 2 });
    expect(activePoolBlackout({ ...state, today: "2026-12-07" })).toBeNull();
  });

  it.each(["started", "completed"] as const)("does not move a %s swim", (status) => {
    const state = fixture();
    const review = previewFixtureMove(state)!;
    state.swims[0]!.status = status;
    expect(() => approveFixtureMove(state, review.id)).toThrow();
    expect(previewFixtureMove(state)?.move.workoutId).toBe(state.swims[2]!.id);
  });

  it("does not carry the blackout into a later swim week", () => {
    const state = fixture();
    state.today = "2026-12-07";
    state.swims[0]!.date = "2026-12-09";
    state.swims[0]!.range = { min: "2026-12-07", max: "2026-12-13" };
    expect(previewFixtureMove(state)).toBeNull();
  });

  describe("delegation", () => {
    it("DC-K4 asks about everything until the athlete grants it, and a grant applies the move at once", () => {
      const state = fixture();
      expect(activePolicy(state)).toEqual(DEFAULT_POLICY);
      expect(previewFixtureMove(state)).toMatchObject({ verdict: "ask", applied: false });
      grantSwimMoves(state, 1, 2);
      const review = previewFixtureMove(state)!;
      expect(review).toMatchObject({ verdict: "auto", applied: true });
      expect(state.swims[0]!.date).toBe("2026-11-26");
      expect(state.review).toBeNull();
      const kinds = state.memory.map((entry) => entry.kind);
      expect(kinds).toEqual(["statement", "proposal", "statement", "proposal", "action"]);
      expect(state.memory.at(-1)!.data).toMatchObject({ auto: true, from: "2026-11-25", to: "2026-11-26" });
    });

    it("falls back to asking when the move is longer than the grant allows", () => {
      const state = fixture();
      grantSwimMoves(state, 0, 2);
      expect(previewFixtureMove(state)).toMatchObject({ verdict: "ask", applied: false });
      expect(state.swims[0]!.date).toBe("2026-11-25");
    });

    it("counts automatic changes across the week, so the next one needs approval only once the cap is reached", () => {
      for (const [cap, second] of [[1, "ask"], [2, "auto"]] as const) {
        const state = fixture();
        grantSwimMoves(state, 6, cap);
        expect(previewFixtureMove(state)).toMatchObject({ verdict: "auto", applied: true });
        recordPoolClosure(state, { weekday: 5, from: "2026-11-23", through: "2026-12-06" });
        expect(previewFixtureMove(state)).toMatchObject({ verdict: second });
      }
    });

    it("makes a pending approval stale when permissions change, and returns to asking when revoked", () => {
      const state = fixture();
      const review = previewFixtureMove(state)!;
      grantSwimMoves(state, 1, 2);
      expect(() => approveFixtureMove(state, review.id)).toThrow(/changed/);
      revokeGrants(state);
      expect(activePolicy(state)).toEqual(DEFAULT_POLICY);
      expect(previewFixtureMove(state)).toMatchObject({ verdict: "ask", applied: false });
    });

    it("records the grant as something the athlete said, which a later grant supersedes", () => {
      const state = fixture();
      grantSwimMoves(state, 1, 2);
      grantSwimMoves(state, 2, 3);
      const grants = state.memory.filter((entry) => entry.topic === "authority");
      expect(grants.map((entry) => [entry.kind, entry.source, entry.standing])).toEqual([
        ["statement", "athlete", true], ["statement", "athlete", true],
      ]);
      expect(activePolicy(state).maxAutoChangesPerWeek).toBe(3);
    });
  });
});
