import { describe, expect, it } from "vitest";
import { parseStoredNote } from "./coach-state";

const stored = (over: Record<string, unknown> = {}) => ({
  asOf: "2027-01-26", roadmap: { from: "r1", to: "r2" }, lived: [], summary: "Summary.", suggestion: null, numbersNotGiven: [],
  questions: ["Why?"], ahead: [{ weekStart: "2027-02-01", kind: "build", total: 300, was: 250, minutes: { run: 100 } }],
  last: { weekStart: "2027-01-18", rows: [{ modality: "run", did: 90, planned: 100 }] }, ...over,
});

describe("a stored note read back", () => {
  it("is the note as it was kept", () => {
    expect(parseStoredNote(stored())).toEqual(stored());
  });

  it("is not a note unless it has what every note has", () => {
    for (const missing of ["summary", "asOf", "questions", "ahead", "lived"]) expect(parseStoredNote(stored({ [missing]: undefined }))).toBeNull();
    for (const bad of [null, "text", 3, [], { summary: "x" }]) expect(parseStoredNote(bad)).toBeNull();
  });

  it("is a note without the last week when it was kept before the last week was, or the last week is damaged", () => {
    expect(parseStoredNote(stored({ last: undefined }))).not.toHaveProperty("last");
    for (const last of ["x", { weekStart: "2027-01-18" }, { rows: [{ modality: "run", did: 1, planned: 1 }] }, { weekStart: "2027-01-18", rows: [] }]) {
      expect(parseStoredNote(stored({ last }))).not.toHaveProperty("last");
    }
  });

  it("drops the rows and weeks that are damaged and keeps the rest", () => {
    const note = parseStoredNote(stored({
      last: { weekStart: "2027-01-18", rows: [{ modality: "run", did: 90, planned: 100 }, { modality: "swim", did: "x", planned: 1 }, { did: 1, planned: 1 }, null, { modality: "bike", did: Infinity, planned: 1 }] },
      ahead: [
        { weekStart: "2027-02-01", kind: "build", total: 300, was: null, minutes: {} },
        { weekStart: "2027-02-08", kind: "build", total: "300", minutes: {} },
        { kind: "build", total: 1, minutes: {} },
        { weekStart: "2027-02-15", kind: "build", total: 1, minutes: null },
        "x",
      ],
    }))!;
    expect(note.last?.rows).toEqual([{ modality: "run", did: 90, planned: 100 }]);
    expect(note.ahead.map((week) => week.weekStart)).toEqual(["2027-02-01"]);
  });

  it("drops questions that are not text or are empty", () => {
    expect(parseStoredNote(stored({ questions: ["Why?", "", "   ", 4, null, "Really?"] }))!.questions).toEqual(["Why?", "Really?"]);
  });
});
