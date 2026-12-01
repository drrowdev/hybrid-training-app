import { describe, expect, it } from "vitest";
import { parseTells, TELL_SYSTEM } from "./tell-interpret";

const reply = (over: Record<string, unknown> = {}) => JSON.stringify({ changes: [], unclear: [], ...over });

describe("a workout the athlete says they did, as the interpreter reads it", () => {
  it("is read as one only when the reply says so, and is not one when the reply says nothing of it or says anything else", () => {
    expect(parseTells(reply({ did: true }))).toEqual({ tells: [], unclear: [], did: true });
    expect(parseTells(reply())).toEqual({ tells: [], unclear: [], did: false });
    for (const did of [false, "true", 1, null, "yes"]) expect(parseTells(reply({ did })), String(did)).toMatchObject({ did: false });
  });

  it("is kept beside the changes the same words hold", () => {
    expect(parseTells(reply({ did: true, changes: [{ kind: "clear-weekly-hours" }] }))).toEqual({ tells: [{ kind: "clear-weekly-hours" }], unclear: [], did: true });
  });

  it("tells the interpreter what a workout they did is and what it is not", () => {
    expect(TELL_SYSTEM).toContain('"did": true');
    expect(TELL_SYSTEM).toMatch(/specific workout or activity they did, today or in the last 14 days/);
    expect(TELL_SYSTEM).toMatch(/Never set it for how they feel, a plan, a question, or an answer about why something happened/);
  });
});

describe("the runs someone else sets for the athlete, as the interpreter reads them", () => {
  const runs = [{ date: "2026-12-02", text: "2 km conversational, 6 \u00d7 400 m repeats, 2 km conversational" }, { date: "2026-12-05", text: "9 km conversational" }];

  it("is one change with each day and what the run is, in their words", () => {
    expect(parseTells(reply({ changes: [{ kind: "runs", runs }] }))).toEqual({ tells: [{ kind: "runs", runs }], unclear: [], did: false });
    // Only what the change holds is kept of it, and the words are trimmed.
    expect(parseTells(reply({ changes: [{ kind: "runs", runs: [{ date: " 2026-12-02 ", text: " easy ", pace: 5 }], extra: 1 }] }))).toMatchObject({ tells: [{ kind: "runs", runs: [{ date: "2026-12-02", text: "easy" }] }] });
  });

  it.each([
    ["no list", { kind: "runs" }], ["an empty list", { kind: "runs", runs: [] }], ["a run that is not an object", { kind: "runs", runs: ["Wednesday"] }], ["a run with no day", { kind: "runs", runs: [{ text: "easy" }] }],
    ["a run with no words", { kind: "runs", runs: [{ date: "2026-12-02" }] }], ["a run with empty words", { kind: "runs", runs: [{ date: "2026-12-02", text: "  " }] }],
  ])("reports %s and takes no change", (what, change) => {
    const read = parseTells(reply({ changes: [change, { kind: "clear-weekly-hours" }] }));
    expect(read, what).toMatchObject({ tells: [{ kind: "clear-weekly-hours" }], unclear: [expect.stringMatching(/^Could not take a change/)] });
  });

  it("is a kind the interpreter is told of, apart from a workout they did and from a note", () => {
    expect(TELL_SYSTEM).toMatch(/^- runs: runs, a list of/m);
    expect(TELL_SYSTEM.indexOf("- runs:")).toBeLessThan(TELL_SYSTEM.indexOf("- note:"));
    expect(TELL_SYSTEM).toMatch(/A run they already did is did and not runs/);
    expect(TELL_SYSTEM).toContain("ONE runs change for the whole list");
    expect(TELL_SYSTEM).toContain("whose date you cannot work out and say so under unclear");
    expect(TELL_SYSTEM).toContain("said nothing of the run beyond that there is one");
    expect(TELL_SYSTEM).toContain("with no figure in it that they did not give");
  });
});