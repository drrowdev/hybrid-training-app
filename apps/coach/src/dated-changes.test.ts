import { describe, expect, it } from "vitest";
import { changedSessions, datedChanges } from "./PlanReview";
import type { Session } from "./training";

const run: Session = { day: "Thu", sport: "run", title: "Easy run", minutes: 30, purpose: "Easy.", steps: ["30 min easy"] };

describe("dated change lines", () => {
  it("names both dates of a moved workout", () => {
    const lines = datedChanges(changedSessions([run], [{ ...run, day: "Fri", minutes: 20 }]), "2027-02-08");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^Easy run · Thu 11 Feb\w* → Fri 12 Feb/);
  });

  it("does not pair a removed workout with an added one of another sport", () => {
    const lines = datedChanges(changedSessions([run], [{ ...run, sport: "bike", title: "Easy ride" }]), "2027-02-08");
    expect(lines).toEqual([
      expect.stringMatching(/^Add Easy ride · Thu 11 Feb/),
      expect.stringMatching(/^Remove Easy run · Thu 11 Feb/),
    ]);
  });
});
