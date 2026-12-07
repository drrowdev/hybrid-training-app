import { describe, expect, it } from "vitest";
import type { AcceptedRoadmap, Revision } from "./accepted-roadmap";
import { roadmapForNote } from "./note-start";

const revision = (id: string, kind: Revision["cause"]["kind"], start: string): Revision => ({ id, parent: null, at: start, cause: { kind, ref: id }, facts: { start } }) as unknown as Revision;

describe("the roadmap a note is carried forward from", () => {
  const first = revision("r1", "candidate", "2027-01-18");

  it("is taken back to the revision before a carry-forward that starts after the week in progress", () => {
    const moved: AcceptedRoadmap = { revisions: [first, revision("r2", "rebase", "2027-02-01")] };
    expect(roadmapForNote(moved, "2027-01-25").revisions.map((entry) => entry.id)).toEqual(["r1"]);
  });

  it("is kept when the last revision is not a carry-forward, or starts no later than a note written that day would start it", () => {
    const changed: AcceptedRoadmap = { revisions: [first, revision("r2", "rebase", "2027-02-01"), revision("r3", "facts", "2027-02-01")] };
    expect(roadmapForNote(changed, "2027-01-25")).toBe(changed);
    const moved: AcceptedRoadmap = { revisions: [first, revision("r2", "rebase", "2027-02-01")] };
    expect(roadmapForNote(moved, "2027-01-31")).toBe(moved);
    expect(roadmapForNote({ revisions: [first] }, "2027-01-25").revisions).toHaveLength(1);
  });
});
