import { describe, expect, it } from "vitest";
import { importAction, readImport } from "./coach-import";
import type { CoachState } from "./coach-state";

const revision = (id: string) => ({ id, cause: { kind: "baseline", ref: "x" }, facts: { start: "2027-01-18" } });
const roadmapText = (revisions: unknown[] = [revision("r1"), revision("r2")]) => JSON.stringify({ roadmap: { revisions }, assumptions: ["a"], tradeoffs: [] });
const intakeText = JSON.stringify({ athlete: { sex: "male" }, goals: { main: "keep fit" } });

describe("reading what is moved into the application", () => {
  it("keeps both files as they are and says what they hold", () => {
    const read = readImport(intakeText, roadmapText());
    if (!read.ok) throw new Error(read.errors.join(" "));
    expect(read.intake).toEqual({ athlete: { sex: "male" }, goals: { main: "keep fit" } });
    expect(read.roadmap.assumptions).toEqual(["a"]);
    expect(read.summary).toBe("roadmap r2 (baseline), 2 revisions, from 2027-01-18; intake with 2 sections");
  });

  it("refuses an intake that is not an object, and one larger than the coach keeps", () => {
    for (const bad of ["not json", "[]", "null", "3", JSON.stringify({ text: "x".repeat(262_144) })]) {
      const read = readImport(bad, roadmapText());
      expect(read.ok).toBe(false);
      if (!read.ok) expect(read.errors.join(" ")).toMatch(/intake file/);
    }
  });

  it("refuses a roadmap with no revision, one that is not an object, and a file that is not JSON", () => {
    for (const bad of [roadmapText([]), JSON.stringify({ revisions: [revision("r1")] }), "not json", "[]"]) {
      const read = readImport(intakeText, bad);
      expect(read.ok).toBe(false);
      if (!read.ok) expect(read.errors.join(" ")).toMatch(/roadmap file/);
    }
  });

  it("names both files when neither is right", () => {
    const read = readImport("x", "y");
    expect(read).toEqual({ ok: false, errors: [expect.stringMatching(/intake/), expect.stringMatching(/roadmap/)] });
  });
});

describe("whether a coach is changed by an import", () => {
  const state = (over: Partial<CoachState> = {}): CoachState => ({ intake: {}, roadmap: null, shared: false, ...over });
  const kept = { roadmap: { revisions: [] }, assumptions: [], tradeoffs: [] } as unknown as CoachState["roadmap"];

  it("creates a coach where there is none, and fills one that holds nothing", () => {
    expect(importAction(null, false)).toBe("create");
    expect(importAction(state(), false)).toBe("create");
  });

  it("leaves a coach that holds a roadmap or something the athlete told it unless asked to replace it", () => {
    expect(importAction(state({ roadmap: kept }), false)).toBe("refuse");
    expect(importAction(state({ intake: { goals: {} } }), false)).toBe("refuse");
    expect(importAction(state({ roadmap: kept }), true)).toBe("replace");
    expect(importAction(state({ intake: { goals: {} }, shared: true }), true)).toBe("replace");
  });
});
