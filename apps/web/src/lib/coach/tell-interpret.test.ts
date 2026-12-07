import { describe, expect, it } from "vitest";
import { parseTells, tellBrief, TELL_SYSTEM } from "./tell-interpret";

const reply = (over: Record<string, unknown> = {}) => JSON.stringify({ changes: [], unclear: [], ...over });

describe("exercises the athlete names with no sets, reps or loads, as the interpreter reads them", () => {
  it("is a workout they did when the reply says so, and a question for them when the reply is unsure which it is", () => {
    expect(parseTells(reply({ did: true }))).toEqual({ tells: [], unclear: [], did: true });
    const question = "Did you do these or are you planning them, and what sets, reps and weights?";
    expect(parseTells(reply({ unclear: [question] }))).toEqual({ tells: [], unclear: [question], did: false });
  });

  it("is told to the interpreter as a workout they did, and as one question when they only name exercises and nothing says whether they did them", () => {
    expect(TELL_SYSTEM).toMatch(/exercises they say they did, with or without sets, reps or loads/);
    expect(TELL_SYSTEM).toMatch(/nothing that says whether they did them or want to do them, leave "did" out and put ONE short question under "unclear"/);
  });
});

describe("what the interpreter is given of what was said before", () => {
  const state = { events: [], sessionLimits: [], avoid: [] };

  it("is the same brief byte for byte without earlier words", () => {
    const plain = tellBrief("Thanks", "2026-12-01", state, "Why?");
    expect(JSON.stringify(tellBrief("Thanks", "2026-12-01", state, "Why?", []))).toBe(JSON.stringify(plain));
    expect(JSON.stringify(tellBrief("Thanks", "2026-12-01", state, "Why?", undefined))).toBe(JSON.stringify(plain));
    expect(plain.training).not.toHaveProperty("earlier");
  });

  it("holds the earlier words with their day and the coach's questions, oldest first, and no question where there was none", () => {
    const brief = tellBrief("100, 80", "2026-12-01", state, undefined, [{ on: "2026-11-30", said: "squat, bench", asked: ["Did you do these?", "What weights?"] }, { on: "2026-12-01", said: "my knee hurts", asked: [] }]);
    expect((brief.training as { earlier: unknown }).earlier).toEqual([{ on: "2026-11-30", said: "squat, bench", coachAsked: ["Did you do these?", "What weights?"] }, { on: "2026-12-01", said: "my knee hurts" }]);
  });

  it("tells the interpreter to read an answer with the words it answers, to take changes from the new words only, and to ignore earlier words otherwise", () => {
    expect(TELL_SYSTEM).toMatch(/read it together with the earlier words it answers, and a change is only what the words they say now hold/);
    expect(TELL_SYSTEM).toMatch(/When what they say now is about something else, ignore earlier/);
  });

  it("holds a question the coach has open apart from the one an answer answers, and is the same brief without it", () => {
    const plain = tellBrief("800m", "2026-12-01", state);
    expect(plain.training).not.toHaveProperty("open");
    expect(JSON.stringify(tellBrief("800m", "2026-12-01", state, undefined, undefined, undefined))).toBe(JSON.stringify(plain));
    const brief = tellBrief("800m", "2026-12-01", state, undefined, undefined, "How far can you swim without stopping?");
    expect(brief.training).toMatchObject({ open: "How far can you swim without stopping?" });
    expect(brief.training).not.toHaveProperty("answering");
    expect(TELL_SYSTEM).toMatch(/brief\.training\.open is present it is a question the coach put to them that they have not answered yet/);
  });
});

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