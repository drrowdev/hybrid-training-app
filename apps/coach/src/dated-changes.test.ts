import { describe, expect, it } from "vitest";
import { changedSessions, datedChanges } from "./PlanReview";
import { changeableWorkout, start, type Journal, type Plan, type Session } from "./training";

const run: Session = { day: "Thu", sport: "run", title: "Easy run", minutes: 30, purpose: "Easy.", steps: ["30 min easy"] };

describe("offering a workout change", () => {
  const id = "00000000-0000-4000-8000-000000000002";
  const state = (): Journal => ({
    ...start({ asOf: "2027-02-08" }), week: "2027-02-08",
    accepted: { sessions: [{ ...run, id }] } as Plan,
  });

  it("offers it only for an upcoming workout the journal can still edit", () => {
    expect(changeableWorkout(state(), id, "2027-02-11")).toBe(true);
    expect(changeableWorkout(state(), id, "2027-02-12")).toBe(false);
    expect(changeableWorkout({ ...state(), skips: [{ sessionId: id, reason: "Ill" }] }, id, "2027-02-08")).toBe(false);
    // Next week is already the editable one, or the draft no longer holds this workout.
    expect(changeableWorkout({ ...state(), week: "2027-02-15" }, "00000000-0000-4000-8000-000000000003", "2027-02-08")).toBe(false);
    expect(changeableWorkout({ ...state(), pending: { sessions: [] as Session[] } as Plan }, id, "2027-02-08")).toBe(false);
  });
});

describe("dated change lines", () => {
  it("names both dates of a moved workout", () => {
    const lines = datedChanges(changedSessions([run], [{ ...run, day: "Fri", minutes: 20 }]), "2027-02-08");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^Easy run · Thu 11 Feb\w* → Fri 12 Feb/);
  });

  it("names the new order of workouts that stay on their day", () => {
    const ride: Session = { ...run, sport: "bike", title: "Easy ride" };
    const changes = changedSessions([run, ride], [ride, run]);
    expect(datedChanges(changes, "2027-02-08")).toEqual([expect.stringMatching(/^Thu 11 Feb\w* · Easy ride, then Easy run$/)]);
    expect(datedChanges(changedSessions([run, ride], [run, ride]), "2027-02-08")).toEqual([]);
  });

  it("does not pair a removed workout with an added one of another sport", () => {
    const lines = datedChanges(changedSessions([run], [{ ...run, sport: "bike", title: "Easy ride" }]), "2027-02-08");
    expect(lines).toEqual([
      expect.stringMatching(/^Add Easy ride · Thu 11 Feb/),
      expect.stringMatching(/^Remove Easy run · Thu 11 Feb/),
    ]);
  });
});
