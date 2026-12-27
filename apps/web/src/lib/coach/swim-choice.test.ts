import { describe, expect, it } from "vitest";
import { parseSetupForm } from "@/lib/swim/forms";
import { offlinePreview } from "./swim-offline";
import { fixtureCourse } from "./swim-proposal-fixtures";
import {
  checkSwimDraft, COMFORTABLE_QUESTION, completeSwimFacts, EQUIPMENT_QUESTION, formDataOf, LEVEL_QUESTION, metresOfTotal, parseSwimReply, previewDigestOf, previewLinesOf, SWIM_PLAN_SYSTEM, setupFactsOf, smallerThanRecent, STROKES_QUESTION, storedPreviewOf, swimFactsOf, swimFormOf, swimPlanBrief, swimStartOf,
  type CompleteSwimFacts, type SwimChoice, type SwimCheckInput, type SwimDraft,
} from "./swim-choice";

const choice = (over: Partial<SwimChoice> = {}): SwimChoice => ({ weekdays: [2, 5], sessionMinutes: 45, weeks: 4, goal: "technique", reasons: ["Why."], ...over });
const draft = (over: Partial<SwimChoice> = {}, claimed: SwimDraft["claimed"] = {}): SwimDraft => ({ choice: choice(over), claimed });
const skeleton = (minutes: number[]) => minutes.map((swimMinutes, index) => ({ weekStart: new Date(Date.UTC(2027, 0, 18 + index * 7)).toISOString().slice(0, 10), swimMinutes }));
const input = (over: Partial<SwimCheckInput> = {}): SwimCheckInput => ({
  maxWeeks: 8, poolM: 25, sessionLimits: [], texts: ["I can swim 400 m without stopping."], ...over,
});
const FOUR_HUNDRED = { comfortableMetres: { value: 400, from: "I can swim 400 m without stopping." } };

describe("when a swimming plan starts", () => {
  it("is today when it is a Monday, else the next Monday, so that the plan's weeks are the coach's", () => {
    expect(swimStartOf("2027-01-18")).toBe("2027-01-18");
    expect(swimStartOf("2027-01-17")).toBe("2027-01-18");
    expect(swimStartOf("2027-01-21")).toBe("2027-01-25");
    expect(swimStartOf("2027-01-24")).toBe("2027-01-25");
  });
});

describe("reading the coach's answer as a plan or as questions", () => {
  const plan = { weekdays: [2, 5], sessionMinutes: 45, weeks: 6, goal: "technique", facts: { comfortableMetres: { value: 400, from: "I can swim 400 m without stopping." } }, reasons: ["One.", "Two.", "Three.", "Four."] };

  it("reads the days, the length, the weeks, the goal, the facts with their words and at most three reasons", () => {
    const read = parseSwimReply(`Here: ${JSON.stringify(plan)}`);
    expect(read).toMatchObject({ draft: { choice: { weekdays: [2, 5], sessionMinutes: 45, weeks: 6, goal: "technique", reasons: ["One.", "Two.", "Three."] }, claimed: FOUR_HUNDRED } });
  });

  it("keeps a reason to 500 characters and drops an empty one", () => {
    const read = parseSwimReply(JSON.stringify({ ...plan, reasons: ["x".repeat(600), "   ", "Short."] }));
    expect(read).toMatchObject({ draft: { choice: { reasons: ["x".repeat(500), "Short."] } } });
  });

  it("reads one or two short questions asked in place of a plan, and nothing else of the reply", () => {
    expect(parseSwimReply(JSON.stringify({ ask: ["How far can you swim without stopping?"], ...plan }))).toEqual({ ask: ["How far can you swim without stopping?"] });
    for (const ask of [[], ["a", "b", "c"], [""], ["x".repeat(161)], "how far", [1]]) expect(parseSwimReply(JSON.stringify({ ask })), JSON.stringify(ask)).toHaveProperty("errors");
  });

  it("reports an answer that is not a plan, and repairs nothing", () => {
    expect(parseSwimReply(JSON.stringify({ ...plan, reasons: [1, "Keep the shorter visit."] }))).toMatchObject({ draft: { choice: { reasons: ["Keep the shorter visit."] } } });
    for (const text of ["no plan here", "{not json}", "[1]", JSON.stringify({ ...plan, weekdays: "Tue" }), JSON.stringify({ ...plan, sessionMinutes: "45" }), JSON.stringify({ ...plan, weeks: null }), JSON.stringify({ ...plan, goal: "speed" }), JSON.stringify({ ...plan, facts: { comfortableMetres: 400 } }), JSON.stringify({ ...plan, facts: { equipment: { value: "fins", from: "x" } } })]) {
      expect(parseSwimReply(text), text).toHaveProperty("errors");
    }
  });
});

describe("what the plan is held to", () => {
  const checked = (over: Partial<SwimChoice> = {}, claimed: SwimDraft["claimed"] = FOUR_HUNDRED, on: Partial<SwimCheckInput> = {}) => checkSwimDraft(draft(over, claimed), input(on));
  const refusedWith = (over: Partial<SwimChoice>, on: Partial<SwimCheckInput> = {}): string[] => { const result = checked(over, FOUR_HUNDRED, on); if (result.ok) throw new Error("accepted"); return result.reasons; };

  it("DC-SW3: binds each visit duration to its date without sorting it onto another weekday", () => {
    const read = (weekdaysByWeek: number[][], visitMinutes: number[]) => {
      const reply = parseSwimReply(JSON.stringify({ weeks: 2, weekdaysByWeek, sessionMinutes: 45, goal: "technique",
        allocationByWeek: [{ visitMinutes, otherSessions: [{ day: "Fri", modality: "bike", minutes: 80 }] }, { visitMinutes: [] }] }));
      return "draft" in reply && checkSwimDraft(reply.draft, input()).ok;
    };
    expect(read([[1, 0], []], [25, 35])).toBe(true);
    expect(read([[0, 1], []], [25, 35])).toBe(false);
    expect(read([[1, 0], []], [40])).toBe(false);
    expect(read([[1, 0], []], [25, 241])).toBe(false);
  });

  it("refuses invalid days, repeated or missing days, invalid durations and weeks outside the season", () => {
    expect(checked().ok).toBe(true);
    for (const weekdays of [[], [7], [-1], [2, 2], [1.5], [0, 1, 2, 3, 4, 5, 6, 0]]) expect(refusedWith({ weekdays }), JSON.stringify(weekdays)).toEqual(["The swim days are each a weekday once, from 0 (Sunday) to 6."]);
    for (const sessionMinutes of [9, 241, 45.5]) expect(refusedWith({ sessionMinutes })).toEqual(["A swim is a whole number of minutes from 10 to 240."]);
    expect(refusedWith({ weeks: 0 })).toEqual(["The weeks are from 1 to 6."]);
    expect(refusedWith({ weeks: 7 })).toEqual(["The weeks are from 1 to 6."]);
    // Never more than the coach writes at a time, whatever the season holds, and never more than the season has.
    expect(refusedWith({ weeks: 5 }, { maxWeeks: 3 })).toEqual(["The weeks are from 1 to 3."]);
    expect(checked({ weeks: 6 }, FOUR_HUNDRED, { maxWeeks: 30 }).ok).toBe(true);
  });

  it("DC-SW3: counts actual visits, including a week off and changing days, not the union times weeks", () => {
    const schedule = [[0, 1], [], [3], [2, 4], [5], [6]];
    expect(checked({ weeks: 6, weekdaysByWeek: schedule })).toMatchObject({
      ok: true, choice: { weekdays: [0, 1, 2, 3, 4, 5, 6], weekdaysByWeek: [[1, 0], ...schedule.slice(1)] },
    });
    for (const weekdaysByWeek of [[[0], [1, 1]], [[7], [3]], [[], []], [[3]], [[1], [2], [3]]]) {
      expect(checked({ weeks: 2, weekdaysByWeek }).ok).toBe(false);
    }
    expect(checked({ weeks: 5, weekdaysByWeek: Array(5).fill([1, 2, 3, 4, 5]) }).ok).toBe(false);
    expect(parseSwimReply(JSON.stringify({ ...draft().choice, weekdaysByWeek: [[1], null] }))).toHaveProperty("errors");
  });

  it("refuses a block of more swims than a proposal can hold, varying only the days: weeks times days is at most 24", () => {
    expect(refusedWith({ weeks: 6, weekdays: [0, 1, 2, 3, 4] }, { maxWeeks: 6 })).toEqual(["A block is at most 24 swims: 6 weeks of 5 days is more."]);
    expect(checked({ weeks: 6, weekdays: [1, 2, 3, 4] }, FOUR_HUNDRED, { maxWeeks: 6 }).ok).toBe(true);
  });

  it("refuses a swim over the limit the athlete gave for swimming on a day it holds, varying only the days the limit holds on (DC-K4)", () => {
    expect(refusedWith({}, { sessionLimits: [{ modality: "swim", maxMinutes: 30 }] })).toEqual(["A swim of 45 min on Tue, and the athlete can fit in 30.", "A swim of 45 min on Fri, and the athlete can fit in 30."]);
    // A limit on days the plan does not swim on, and a limit for another kind, hold nothing against it.
    expect(checked({}, FOUR_HUNDRED, { sessionLimits: [{ modality: "swim", maxMinutes: 30, days: ["Mon"] }] }).ok).toBe(true);
    expect(checked({}, FOUR_HUNDRED, { sessionLimits: [{ modality: "strength", maxMinutes: 30 }] }).ok).toBe(true);
    expect(checked({ sessionMinutes: 30 }, FOUR_HUNDRED, { sessionLimits: [{ modality: "swim", maxMinutes: 30 }] }).ok).toBe(true);
  });

  it("takes the facts the athlete's own words say and nothing for the rest: none of them has a default, and each that is not said is asked for", () => {
    const stated = checkSwimDraft(draft({}, { ...FOUR_HUNDRED, strokes: { value: ["freestyle", "breaststroke"], from: "I swim freestyle and breaststroke." }, equipment: { value: ["fins"], from: "I don't have fins." } }), input({ texts: ["I can swim 400 m without stopping.", "I swim freestyle and breaststroke.", "I don't have fins."] }));
    expect(stated).toMatchObject({ ok: true, facts: { comfortableMetres: { value: 400 }, strokes: { value: ["freestyle", "breaststroke"], basis: "stated" }, equipment: null, experience: null } });
    const unknown = checkSwimDraft(draft(), input());
    expect(unknown).toMatchObject({ ok: true, facts: { comfortableMetres: null, strokes: null, equipment: null, experience: null } });
    // Words that are not theirs are not a fact of theirs.
    expect(checkSwimDraft(draft({}, { comfortableMetres: { value: 800, from: "I can swim 800 m without stopping." } }), input())).toMatchObject({ ok: true, facts: { comfortableMetres: null } });
  });

  it("asks for each of the four facts the athlete has not said, in one go and in this order, and goes on once they are all said", () => {
    const said = { comfortableMetres: { value: 400, from: "x" }, strokes: { value: ["freestyle" as const], from: "x" }, equipment: { value: [], from: "x" }, experience: { value: "regular" as const, from: "x" } };
    expect(completeSwimFacts(swimFactsOf({}, 25))).toEqual({ ask: [COMFORTABLE_QUESTION, STROKES_QUESTION, EQUIPMENT_QUESTION, LEVEL_QUESTION] });
    for (const [left, question] of [["comfortableMetres", COMFORTABLE_QUESTION], ["strokes", STROKES_QUESTION], ["equipment", EQUIPMENT_QUESTION], ["experience", LEVEL_QUESTION]] as const) {
      const without = Object.fromEntries(Object.entries(said).filter(([key]) => key !== left));
      expect(completeSwimFacts(swimFactsOf(without, 25)), left).toEqual({ ask: [question] });
    }
    expect(completeSwimFacts(swimFactsOf(said, 25))).toMatchObject({ facts: { poolM: 25, comfortableMetres: { value: 400 }, strokes: { value: ["freestyle"] }, equipment: { value: [] }, experience: { value: "regular" } } });
  });

  it("holds a swim to the limit the athlete gave only on the days it holds on, by the day's name", () => {
    expect(refusedWith({}, { sessionLimits: [{ modality: "swim", maxMinutes: 30, days: ["Tue"] }] })).toEqual(["A swim of 45 min on Tue, and the athlete can fit in 30."]);
    expect(refusedWith({}, { sessionLimits: [{ modality: "swim", maxMinutes: 30, days: ["Fri"] }] })).toEqual(["A swim of 45 min on Fri, and the athlete can fit in 30."]);
    expect(checked({ weekdays: [0] }, FOUR_HUNDRED, { sessionLimits: [{ modality: "swim", maxMinutes: 30, days: ["Sun"] }] }).ok).toBe(false);
    expect(checked({ weekdays: [0] }, FOUR_HUNDRED, { sessionLimits: [{ modality: "swim", maxMinutes: 30, days: ["Mon"] }] }).ok).toBe(true);
  });

  it("accepts the shortest and longest supported plans and durations", () => {
    for (const sessionMinutes of [10, 240]) expect(checked({ sessionMinutes }).ok, String(sessionMinutes)).toBe(true);
    for (const weeks of [1, 6]) expect(checked({ weeks }).ok, String(weeks)).toBe(true);
    expect(checked({ weekdays: [0, 1, 2, 3, 4, 5, 6], weeks: 3 }).ok).toBe(true);
    expect(checked({ weekdays: [0, 6] }).ok).toBe(true);
  });
});

describe("what the swimming module is asked", () => {
  const facts = (poolM: number): CompleteSwimFacts => ({
    poolM, comfortableMetres: { value: 400, from: "x" }, strokes: { value: ["freestyle"], basis: "stated" }, equipment: { value: [], basis: "stated" }, experience: { value: "regular", basis: "stated" },
  });
  /** The strokes and equipment the fixture's swims are written with. */
  const stocked: CompleteSwimFacts = { ...facts(25), strokes: { value: ["freestyle", "backstroke"], basis: "stated" }, equipment: { value: ["pull_buoy", "fins"], basis: "stated" } };

  it("is the module's own setup form, and the module's own parser reads it: the pools it names and any other length in metres", () => {
    for (const [poolM, expected] of [[25, { numerator: 25, unit: "m" }], [50, { numerator: 50, unit: "m" }], [33.3, { numerator: 333, denominator: 10, unit: "m" }]] as const) {
      const parsed = parseSetupForm(formDataOf(swimFormOf(choice(), facts(poolM), "2027-01-18", fixtureCourse(3))), "course");
      expect(parsed.setup.course, String(poolM)).toMatchObject(expected);
      expect(parsed).toMatchObject({ startDate: "2027-01-18", weeks: 3, weekdays: [2, 5], setup: { sessionBudgetMinutes: null, goal: "technique_base", experience: "recreational", knownStrokes: ["freestyle"], equipment: [] } });
    }
  });

  it("names the pool as the module's form does, and the level as the module's levels do", () => {
    const formOf = (poolM: number, experience: "beginner" | "returning" | "regular" | "trained" = "regular") => swimFormOf(choice(), { ...facts(poolM), experience: { value: experience, basis: "stated" } }, "2027-01-18", fixtureCourse(3));
    expect(formOf(25)).toMatchObject({ pool: "25m" });
    expect(formOf(50)).toMatchObject({ pool: "50m" });
    for (const poolM of [22.6, 23.1, 33.3]) expect(formOf(poolM), String(poolM)).toMatchObject({ pool: "custom", poolLength: String(poolM), poolUnit: "m" });
    for (const level of ["beginner", "returning", "regular", "trained"] as const) expect(formOf(25, level)).toMatchObject({ experience: level });
  });

  it("carries the goal, the level, the strokes and the equipment the facts hold, how far they swim without stopping in whole lengths, and the swims the coach wrote as the module reads them", () => {
    const full: CompleteSwimFacts = { ...facts(25), strokes: { value: ["freestyle", "backstroke"], basis: "stated" }, equipment: { value: ["pull_buoy", "fins"], basis: "stated" }, experience: { value: "trained", basis: "stated" } };
    const course = fixtureCourse(3);
    const form = swimFormOf(choice({ goal: "endurance" }), full, "2027-01-18", course);
    expect(parseSetupForm(formDataOf(form), "course").setup).toMatchObject({ goal: "endurance", experience: "trained", knownStrokes: ["freestyle", "backstroke"], equipment: ["pull_buoy", "fins"], recentComfortableLengths: 16 });
    expect(JSON.parse(String(form["courseFile"]))).toEqual(course);
    expect(form["weeks"]).toBe("3");
    expect(form).not.toHaveProperty("timeBudgetMinutes");
  });

  it("is refused by the module's own parser when it is outside what the module holds, and the form cannot be made to say otherwise", () => {
    expect(() => parseSetupForm(formDataOf({ ...swimFormOf(choice(), facts(25), "2027-01-18", fixtureCourse(3)), weekdays: ["9"] }), "course")).toThrow();
    expect(() => parseSetupForm(formDataOf({ ...swimFormOf(choice(), facts(25), "2027-01-18", fixtureCourse(3)), startDate: "soon" }), "course")).toThrow();
  });

  it("is previewed by the module: the weeks of swims as it would write them, kept as one line to a section, with the same digest for the same plan and another for a changed one", async () => {
    const previewed = await offlinePreview([{ date: "2027-01-19", title: "Strength" }])(swimFormOf(choice(), stocked, "2027-01-18", fixtureCourse(3)));
    if (!previewed.ok) throw new Error("not previewed");
    const stored = storedPreviewOf(previewed.preview);
    expect(stored.weeks).toHaveLength(3);
    expect(stored.sameDay).toEqual([{ date: "2027-01-19", title: "Strength" }]);
    expect(stored.weeks[0]!.swims.map((swim) => swim.date)).toEqual(["2027-01-19", "2027-01-22"]);
    const [first] = stored.weeks[0]!.swims;
    // The module names a swim of a course by its week and place; the card has the week's own heading, and the swim is its title.
    expect(first!.title).toBe("Easy technique with drills");
    expect(previewed.preview.weeks[0]!.workouts[0]!.title).toMatch(/^Week 1 A · /);
    expect(first!.lines).toContain("Main set: 6 × 100 m freestyle, steady, rest 20 sec");
    expect(first!.lines).toContain("Drills: 4 × 50 m freestyle, catch-up");
    expect(first!.lines.every((line) => line.length <= 100)).toBe(true);
    expect(previewDigestOf(stored)).toBe(previewDigestOf(storedPreviewOf(previewed.preview)));
    // The minutes the coach put to a swim are not what the module previews: they are not in the digest.
    expect(previewDigestOf(storedPreviewOf(previewed.preview, new Map([["2027-01-19", 40]])))).toBe(previewDigestOf(stored));
    expect(previewDigestOf({ ...stored, weeks: [...stored.weeks].reverse() })).not.toBe(previewDigestOf(stored));
    expect(previewDigestOf({ ...stored, weeks: stored.weeks.map((week, index) => index === 0 ? { ...week, swims: [...week.swims].reverse() } : week) })).not.toBe(previewDigestOf(stored));
    const changed = await offlinePreview()(swimFormOf(choice(), stocked, "2027-01-18", fixtureCourse(2)));
    expect(changed.ok && previewDigestOf(storedPreviewOf(changed.preview))).not.toBe(previewDigestOf(stored));
  });

  it("is refused by the module when a swim uses a stroke or equipment the setup does not have, or there is no course at all", async () => {
    expect(await offlinePreview()(swimFormOf(choice(), facts(25), "2027-01-18", fixtureCourse(3)))).toEqual({ ok: false, reason: "invalid" });
    expect(await offlinePreview()(swimFormOf(choice(), stocked, "2027-01-18", fixtureCourse(3)))).toMatchObject({ ok: true });
    expect(await offlinePreview()({})).toEqual({ ok: false, reason: "invalid" });
  });
});

describe("what the card says", () => {
  const completed = (stated: Parameters<typeof swimFactsOf>[0]): CompleteSwimFacts => {
    const complete = completeSwimFacts(swimFactsOf(stated, 25));
    if (!("facts" in complete)) throw new Error("not complete");
    return complete.facts;
  };

  it("is one line to a fact with what it rests on, and a distance without stopping that is theirs in their words", () => {
    const stocked = completed({ comfortableMetres: { value: 400, from: "I can swim 400 m without stopping." }, strokes: { value: ["freestyle"], from: "I swim freestyle." }, experience: { value: "regular", from: "I'm a regular swimmer." }, equipment: { value: ["pull_buoy", "fins", "kickboard"], from: "I have a pull buoy, fins and a kickboard." } });
    expect(setupFactsOf(stocked, (metres) => `${metres} m`)[3]).toEqual({ label: "Equipment", value: "Pull buoy, Fins, Kickboard", basis: "stated", from: "I have a pull buoy, fins and a kickboard." });
    const facts = completed({ comfortableMetres: { value: 100, from: "at least 100 m with flip turns" }, strokes: { value: ["freestyle", "breaststroke"], from: "I swim freestyle and breaststroke." }, equipment: { value: [], from: "None" }, experience: { value: "beginner", from: "Beginner" } });
    const lines = setupFactsOf(facts, (metres) => `${metres} m`);
    expect(lines).toEqual([
      { label: "Pool", value: "25 m", basis: "record" },
      { label: "Without stopping", value: "100 m", basis: "stated", from: "at least 100 m with flip turns" },
      { label: "Strokes", value: "Freestyle, Breaststroke", basis: "stated", from: "I swim freestyle and breaststroke." },
      { label: "Equipment", value: "None", basis: "stated", from: "None" },
      { label: "Level", value: "Beginner", basis: "stated", from: "Beginner" },
    ]);
  });

  it("says a swim well under the athlete's own, with both figures, and not one near it or when they have no record", () => {
    const preview = (total: string) => ({ course: "25 m", weeks: [{ startDate: "2027-01-18", swims: [{ date: "2027-01-19", title: "t", total, lines: [] }] }], sameDay: [] });
    expect(smallerThanRecent(preview("650 m"), 1250)).toEqual({ plannedMetres: 650, recentMetres: 1250 });
    expect(smallerThanRecent(preview("900 m"), 1250)).toBeNull();
    expect(smallerThanRecent(preview("1325 m"), 1250)).toBeNull();
    expect(smallerThanRecent(preview("650 m"), null)).toBeNull();
    expect(smallerThanRecent(preview("650 m"), 0)).toBeNull();
    // The swim in the middle of the plan is the one set against theirs, and not the shortest or the longest.
    const spread = { course: "25 m", weeks: [{ startDate: "2027-01-18", swims: ["500 m", "1000 m", "1500 m"].map((total, index) => ({ date: `2027-01-${19 + index}`, title: "t", total, lines: [] })) }], sameDay: [] };
    expect(smallerThanRecent(spread, 1250)).toBeNull();
    expect(smallerThanRecent(spread, 2000)).toEqual({ plannedMetres: 1000, recentMetres: 2000 });
    expect(smallerThanRecent(preview("long"), 1250)).toBeNull();
    expect(metresOfTotal("1325 m")).toBe(1325);
    expect(metresOfTotal("1000 yd")).toBe(914);
    expect(metresOfTotal("long")).toBeNull();
  });

  it("cuts a line of a swim to 100 characters, and reads a total with a thousands comma", () => {
    const [line] = previewLinesOf([{ section: "Warm-up", title: "100 m", detail: `Freestyle · ${"Fins · ".repeat(30)}`, effort: "Easy", rest: "No rest" }]);
    expect(line!.length).toBeLessThanOrEqual(100);
    expect(line!.endsWith("…") || line!.length < 100).toBe(true);
    expect(metresOfTotal("1,325 m")).toBe(1325);
  });

  it("is a section of a swim in the module's words and distances, one line to a section: each step with its stroke, its equipment and the drill the coach named, and in the main set its effort and rest", () => {
    expect(previewLinesOf([
      { section: "Warm-up", title: "100 m", detail: "Freestyle · Note for the swimmer.", effort: "Easy", rest: "No rest", guidance: "" },
      { section: "Kick", title: "4 × 25 m", detail: "Kick · Kickboard", effort: "Easy", rest: "Rest 15 sec", guidance: "Streamline kick" },
      { section: "Main set · Round 1/2", title: "4 × 50 m", detail: "Freestyle · Fins · Hold the line.", effort: "Steady", rest: "Rest 25 sec", guidance: "" },
      { section: "Main set · Round 2/2", title: "1 m", detail: "Freestyle", effort: "Brisk", rest: "Rest not specified", guidance: "" },
    ])).toEqual(["Warm-up: 100 m freestyle", "Kick: 4 × 25 m kick, kickboard, streamline kick", "Main set: 4 × 50 m freestyle, fins, steady, rest 25 sec; 1 m freestyle, brisk"]);
  });

  it("leaves out the rest of a step that is swum once, whatever the module says of it", () => {
    expect(previewLinesOf([
      { section: "Main set", title: "300 m", detail: "Freestyle", effort: "Steady", rest: "No rest" },
      { section: "Main set", title: "2 × 150 m", detail: "Freestyle", effort: "Steady", rest: "No rest" },
    ])).toEqual(["Main set: 300 m freestyle, steady; 2 × 150 m freestyle, steady, no rest"]);
  });

  it("leaves a long instruction out of a line, which is in the swim itself, and a note for the swimmer", () => {
    const [line] = previewLinesOf([{ section: "Drills", title: "4 × 25 m", detail: "Freestyle · Look down and let the buoy support your hips.", effort: "Easy", rest: "Rest 15 sec", guidance: "Look down and let the buoy support your hips while you kick." }]);
    expect(line).toBe("Drills: 4 × 25 m freestyle");
  });

  it("keeps how hard a swim is from the efforts of its main set, and from no other section, and moderate when it has no main set", () => {
    const step = (section: string, effort: string) => ({ section, title: "4 × 50 m", detail: "Freestyle", effort, rest: "Rest 20 sec" });
    const hardness = (steps: ReturnType<typeof step>[]) => storedPreviewOf({ course: "c", weeks: [{ startDate: "2027-01-18", workouts: [{ date: "2027-01-19", title: "t", total: "400 m", steps }] }], overlaps: [] }).weeks[0]!.swims[0]!.intensity;
    expect(hardness([step("Warm-up", "Sprint"), step("Main set", "Easy")])).toBe("easy");
    expect(hardness([step("Warm-up", "Easy"), step("Main set · Round 1/2", "Steady"), step("Main set · Round 2/2", "Sprint")])).toBe("hard");
    expect(hardness([step("Main set", "Brisk")])).toBe("moderate");
    expect(hardness([step("Warm-up", "Sprint")])).toBe("moderate");
  });
});

describe("what the coach is given of the swimming plan", () => {
  const base = { today: "2027-01-17", start: "2027-01-18", maxWeeks: 8, skeleton: skeleton([90, 90]).map((week) => ({ ...week, kind: "build", total: 300 })), recent: null, poolM: 25, unavailable: [], sessionLimits: [] };
  const swimOf = (brief: ReturnType<typeof swimPlanBrief>) => (brief.training as { swim: Record<string, unknown> }).swim;

  it("is the season's swimming by week, the pool, and only what there is to say of what they cannot do, their limits for swimming and what was asked", () => {
    const plain = swimOf(swimPlanBrief(base));
    expect(plain).toMatchObject({ start: "2027-01-18", maxWeeks: 8, poolM: 25, skeleton: [{ swimMinutes: 90 }, { swimMinutes: 90 }] });
    for (const key of ["cannot", "sessionLimits", "recent", "asked", "conversation"]) expect(plain, key).not.toHaveProperty(key);
    const said = swimOf(swimPlanBrief({
      ...base, unavailable: [{ from: "2027-01-20", until: "2027-01-21" }, { from: "2026-12-01", until: "2026-12-02" }, { from: "2027-06-01", until: "2027-06-02" }],
      sessionLimits: [{ modality: "swim", maxMinutes: 40, days: ["Tue"] }, { modality: "strength", maxMinutes: 60 }], asked: ["How far can you swim without stopping?"],
    }));
    expect(said["cannot"]).toEqual([{ from: "2027-01-20", until: "2027-01-21" }]);
    expect(said["sessionLimits"]).toEqual([{ maxMinutes: 40, days: ["Tue"] }]);
    expect(said["asked"]).toEqual(["How far can you swim without stopping?"]);
  });

  it("gives the coach the days that others hold and the athlete's usual days, and an empty day list says nothing", () => {
    const held = [{ day: "Wed" as const, kind: "run set by the club" }];
    const full = swimPlanBrief({ ...base, held, program: [{ day: "Mon" }], usualDays: { days: {} } as never });
    expect(swimOf(full)["other"]).toEqual({ held, program: [{ day: "Mon" }] });
    expect(full.garmin).toEqual({ usualDays: { days: {} } });
    const empty = swimPlanBrief({ ...base, held: [], program: [] });
    expect(swimOf(empty)["other"]).toEqual({});
    expect(empty).not.toHaveProperty("garmin");
  });

  it("tells the coach the day the watch's record ends when Garmin could not be reached, with the athlete's usual days or alone, and nothing otherwise", () => {
    expect(swimPlanBrief({ ...base, garminEndsOn: "2027-01-13" }).garmin).toEqual({ endsOn: "2027-01-13" });
    expect(swimPlanBrief({ ...base, usualDays: { days: {} } as never, garminEndsOn: "2027-01-13" }).garmin).toEqual({ usualDays: { days: {} }, endsOn: "2027-01-13" });
    expect(swimPlanBrief(base)).not.toHaveProperty("garmin");
    expect(SWIM_PLAN_SYSTEM).toMatch(/brief\.garmin\.endsOn, when present, is the day their watch's record ends, because Garmin could not be reached: what they swam after it is not known, and recent stops there\./);
  });

  it("tells the coach to ask when it cannot choose, never to guess what they can swim, and to quote what they told it", () => {
    expect(SWIM_PLAN_SYSTEM).toMatch(/you write none here/);
    expect(SWIM_PLAN_SYSTEM).toMatch(/Do not ask for the facts above \(how far they can swim without stopping, strokes, equipment, level\): the application asks for each of them that is not in what they told you/);
    expect(SWIM_PLAN_SYSTEM).toMatch(/reply \{"ask"/);
    expect(SWIM_PLAN_SYSTEM).toMatch(/with from a quote copied exactly/);
  });
});
