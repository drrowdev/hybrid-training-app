import { describe, expect, it } from "vitest";
import { parseTells, REPLY_MAX_CHARS, sayingOf, tellBrief, TELL_SYSTEM } from "./tell-interpret";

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

describe("what the coach answers when it is asked something, as the interpreter reads it", () => {
  it("is the words of the reply, kept as they are when they fit and cut at the last whole sentence when they do not, and none when there are none", () => {
    expect(parseTells(reply({ reply: "  Twelve weeks.  " }))).toEqual({ tells: [], unclear: [], did: false, says: "Twelve weeks." });
    for (const none of [undefined, "", "   ", 7, null, ["x"]]) expect(parseTells(reply({ reply: none })), JSON.stringify(none)).not.toHaveProperty("says");
    const long = "A sentence of a fair length. ".repeat(40).trim();
    const cut = sayingOf(long)!;
    expect(cut.length).toBeLessThanOrEqual(REPLY_MAX_CHARS);
    expect(cut.endsWith("length.")).toBe(true);
    expect(sayingOf("x".repeat(REPLY_MAX_CHARS + 50))!.length).toBe(REPLY_MAX_CHARS);
  });

  it("is asked for only when they asked something or left a choice, answered from what the interpreter is given and with the basis of every number, and never says they can or cannot do an event", () => {
    expect(TELL_SYSTEM).toMatch(/"reply" is for when they asked you something, asked what you recommend, or left a choice to you/);
    expect(TELL_SYSTEM).toMatch(/Every number in it says where it comes from .* and what it depends on/);
    expect(TELL_SYSTEM).toMatch(/Never say they can or cannot do an event/);
    expect(TELL_SYSTEM).toMatch(/When they asked nothing and left no choice, leave "reply" out/);
  });

  it("holds what the coach answered beside the earlier words, and a brief that is the same without it", () => {
    const state = { events: [], sessionLimits: [], avoid: [] };
    const brief = tellBrief("yes", "2026-12-01", state, undefined, [{ on: "2026-12-01", said: "what do you recommend?", asked: [], answered: "Sixteen weeks, from your record." }, { on: "2026-12-01", said: "thanks", asked: [] }]);
    expect((brief.training as { earlier: unknown }).earlier).toEqual([{ on: "2026-12-01", said: "what do you recommend?", coachAnswered: "Sixteen weeks, from your record." }, { on: "2026-12-01", said: "thanks" }]);
  });
});

describe("what the interpreter asks the athlete", () => {
  it("is told to ask only what it cannot read their words without, and never about health or injuries unless their words name one, nor the questions the context holds", () => {
    expect(TELL_SYSTEM).toMatch(/Under unclear put only what you cannot read their words without/);
    expect(TELL_SYSTEM).toMatch(/never ask them about their health, injuries or limitations unless their words name one/);
    expect(TELL_SYSTEM).toMatch(/the questions in the context are not yours to ask/);
  });

  it("is told to preserve the goal start and existing calendar unless the athlete requested a change", () => {
    expect(TELL_SYSTEM).toMatch(/A goal is trained for from this week, unless they said it starts after something/);
    expect(TELL_SYSTEM).toMatch(/give after \(YYYY-MM-DD\), the last day before it starts/);
    expect(TELL_SYSTEM).toMatch(/A goal that starts later is a goal with after, never a note/);
    expect(TELL_SYSTEM).toMatch(/Keep existing events and priorities unless the athlete asked to change them, and plan alongside them/);
    expect(TELL_SYSTEM).toMatch(/Their presence alone does not require a question/);
    expect(TELL_SYSTEM).toMatch(/never a length chosen to put it after an event they did not say it follows/);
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

  it("tells the interpreter to resolve the original request without repeating unrelated changes", () => {
    expect(TELL_SYSTEM).toMatch(/Give the change that needed the answer once its details are clear/);
    expect(TELL_SYSTEM).toMatch(/Do not repeat notes already saved or other changes already proposed/);
    expect(TELL_SYSTEM).toMatch(/Do not revive resolved requests or use earlier words for unrelated messages/);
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

describe("a change to an event they have, as the interpreter reads it", () => {
  const read = (change: Record<string, unknown>) => parseTells(reply({ changes: [change] }));

  it("is one change with the day the event is on and only what they changed, its day, its name or its priority", () => {
    expect(read({ kind: "change-event", date: "2027-04-16", to: " 2027-04-23 " })).toEqual({ tells: [{ kind: "change-event", date: "2027-04-16", to: "2027-04-23" }], unclear: [], did: false });
    expect(read({ kind: "change-event", date: "2027-04-16", name: " Alpine 300 " })).toMatchObject({ tells: [{ kind: "change-event", date: "2027-04-16", name: "Alpine 300" }] });
    expect(read({ kind: "change-event", date: "2027-04-16", priority: "B" })).toMatchObject({ tells: [{ kind: "change-event", date: "2027-04-16", priority: "B" }] });
    expect(read({ kind: "change-event", date: "2027-04-16", name: "Singles", to: "2027-04-23", priority: "A" })).toMatchObject({ tells: [{ name: "Singles", to: "2027-04-23", priority: "A" }] });
    // A field that is empty or null is not a change of it.
    expect(read({ kind: "change-event", date: "2027-04-16", name: "", to: null, priority: "  " })).toEqual({ tells: [{ kind: "change-event", date: "2027-04-16" }], unclear: [], did: false });
  });

  it("is not read without the day the event is on", () => {
    expect(read({ kind: "change-event", name: "Singles" })).toMatchObject({ tells: [], unclear: [expect.stringMatching(/^Could not take a change/)] });
  });

  it("is told to the interpreter as the way to move, rename or change the priority of an event they have, never a removal followed by an addition, in words that name no sport or event", () => {
    const line = TELL_SYSTEM.split("\n").find((entry) => entry.startsWith("- change-event:"))!;
    expect(line).toMatch(/date \(YYYY-MM-DD\) of an event in brief\.training\.state\.events, and only what they changed: name, to \(YYYY-MM-DD, its new day\), priority/);
    expect(line).toMatch(/Moving, renaming or changing the priority of an event they have is change-event, never remove-event followed by add-event/);
    expect(line).not.toMatch(/hyrox|ride|run|swim|triathlon|marathon|70\.3|ironman/i);
    expect(TELL_SYSTEM.indexOf("- change-event:")).toBeGreaterThan(TELL_SYSTEM.indexOf("- remove-event:"));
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

describe("a class the athlete leaves out of their plan, as the interpreter reads it", () => {
  const slot = { name: "gymnastics", weekday: "Wed" as const, from: "17:00", to: "23:00" };
  const state = { events: [], sessionLimits: [], avoid: [] };

  it("is the class as it was given, left out only when the reply says it is true", () => {
    expect(parseTells(reply({ changes: [{ kind: "class", ...slot, ignored: true }] }))).toEqual({ tells: [{ kind: "class", ...slot, ignored: true }], unclear: [], did: false });
    for (const ignored of [false, "true", 1, null, undefined]) expect(parseTells(reply({ changes: [{ kind: "class", ...slot, ignored }] })), String(ignored)).toEqual({ tells: [{ kind: "class", ...slot }], unclear: [], did: false });
    expect(parseTells(reply({ changes: [{ kind: "class", name: "gymnastics", ignored: true }] }))).toMatchObject({ tells: [], unclear: [expect.stringMatching(/^Could not take a change/)] });
  });

  it("is given the interpreter with the classes they told, each as it is held, and is told of in one line that names no class", () => {
    const classes = [slot, { name: "yoga", weekday: "Mon" as const, from: "18:00", to: "19:00", ignored: true as const }];
    expect((tellBrief("x", "2026-12-01", { ...state, classes }).training as { state: Record<string, unknown> }).state["classes"]).toEqual(classes);
    expect(tellBrief("x", "2026-12-01", state).training as object).not.toHaveProperty("state.classes");
    const line = TELL_SYSTEM.split("\n").find((entry) => entry.startsWith("- class:"))!;
    expect(line).toContain("ignored true");
    expect(line).toContain("brief.training.state.classes");
    expect(line).not.toMatch(/gymnastics|yoga|hyrox/i);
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

describe("modalities the athlete assigns elsewhere, as the interpreter reads them", () => {
  it.each(["strength", "run", "hyrox", "swim", "mobility", "bike"])("reads %s ownership without requiring a named provider or schedule", (modality) => {
    expect(parseTells(reply({ changes: [{ kind: "external-program", modality }] }))).toEqual({
      tells: [{ kind: "external-program", modality }],
      unclear: [],
      did: false,
    });

    describe("a total distance goal for the longest complete swim workout", () => {
      const read = (change: Record<string, unknown>) => parseTells(reply({ changes: [change] }));

      it("reads a whole-workout target, and a request to clear it", () => {
        expect(read({ kind: "swim-session-goal", metres: 2000, from: "the longest workout total" })).toEqual({
          tells: [{ kind: "swim-session-goal", metres: 2000, from: "the longest workout total" }], unclear: [], did: false,
        });
        expect(read({ kind: "clear-swim-session-goal" })).toEqual({ tells: [{ kind: "clear-swim-session-goal" }], unclear: [], did: false });
        for (const metres of [24, 50_001, 2000.5, "2000"]) expect(read({ kind: "swim-session-goal", metres })).toMatchObject({ tells: [], unclear: [expect.stringMatching(/^Could not take a change/)] });
      });

      it("gives the interpreter the saved goal and distinguishes total workout distance from continuous distance", () => {
        const brief = tellBrief("Make the longest swim 2,000 m", "2026-12-01", { events: [], sessionLimits: [], avoid: [], swimSessionGoalMetres: 2000 });
        expect(brief.training).toMatchObject({ state: { longestSwimSessionMetres: 2000 } });
        expect(TELL_SYSTEM).toContain("distance across the whole workout, not how far they swim without stopping");
        expect(TELL_SYSTEM).toContain("a target to reach, not a maximum; later workouts may go farther");
      });
    });
    expect(TELL_SYSTEM).toContain("a modality the athlete says is programmed elsewhere");
    expect(TELL_SYSTEM).toContain("No provider or schedule details are required");
  });

  it("reads only valid ownership details and a request to return one modality to the Coach", () => {
    expect(parseTells(reply({ changes: [{ kind: "external-program", modality: "bike", source: "Another planner", days: ["Tue", "Sat"], minutesPerWeek: 180 }] }))).toEqual({
      tells: [{ kind: "external-program", modality: "bike", source: "Another planner", days: ["Tue", "Sat"], minutesPerWeek: 180 }],
      unclear: [],
      did: false,
    });
    expect(parseTells(reply({ changes: [{ kind: "clear-external-program", modality: "bike" }] }))).toEqual({
      tells: [{ kind: "clear-external-program", modality: "bike" }],
      unclear: [],
      did: false,
    });
    for (const change of [
      { kind: "external-program", modality: "rowing" },
      { kind: "external-program", modality: "swim", days: ["Funday"] },
      { kind: "external-program", modality: "bike", minutesPerWeek: 0 },
      { kind: "clear-external-program", modality: "rowing" },
    ]) expect(parseTells(reply({ changes: [change] }))).toMatchObject({ tells: [], unclear: [expect.stringMatching(/^Could not take a change/)] });
  });
});