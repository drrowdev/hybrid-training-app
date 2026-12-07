import { describe, expect, it } from "vitest";
import { parseSetupForm } from "@/lib/swim/forms";
import { offlinePreview } from "./swim-offline";
import {
  checkSwimDraft, COMFORTABLE_QUESTION, completeSwimFacts, EQUIPMENT_QUESTION, formDataOf, LEVEL_QUESTION, metresOfTotal, parseSwimReply, previewDigestOf, previewLinesOf, SWIM_PLAN_SYSTEM, setupFactsOf, smallerThanRecent, STROKES_QUESTION, storedPreviewOf, swimFactsOf, swimFormOf, swimPlanBrief, swimStartOf,
  type CompleteSwimFacts, type SwimChoice, type SwimCheckInput, type SwimDraft,
} from "./swim-choice";

const choice = (over: Partial<SwimChoice> = {}): SwimChoice => ({ weekdays: [2, 5], sessionMinutes: 45, weeks: 6, goal: "technique", reasons: ["Why."], ...over });
const draft = (over: Partial<SwimChoice> = {}, claimed: SwimDraft["claimed"] = {}): SwimDraft => ({ choice: choice(over), claimed });
const skeleton = (minutes: number[]) => minutes.map((swimMinutes, index) => ({ weekStart: new Date(Date.UTC(2027, 0, 18 + index * 7)).toISOString().slice(0, 10), swimMinutes }));
const input = (over: Partial<SwimCheckInput> = {}): SwimCheckInput => ({
  start: "2027-01-18", maxWeeks: 8, poolM: 25, sessionLimits: [], unavailable: [], skeleton: skeleton([90, 90, 90, 90, 90, 90, 90, 90]), texts: ["I can swim 400 m without stopping."], ...over,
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
    for (const text of ["no plan here", "{not json}", "[1]", JSON.stringify({ ...plan, weekdays: "Tue" }), JSON.stringify({ ...plan, sessionMinutes: "45" }), JSON.stringify({ ...plan, weeks: null }), JSON.stringify({ ...plan, goal: "speed" }), JSON.stringify({ ...plan, reasons: [1] }), JSON.stringify({ ...plan, facts: { comfortableMetres: 400 } }), JSON.stringify({ ...plan, facts: { equipment: { value: "fins", from: "x" } } })]) {
      expect(parseSwimReply(text), text).toHaveProperty("errors");
    }
  });
});

describe("what the plan is held to", () => {
  const checked = (over: Partial<SwimChoice> = {}, claimed: SwimDraft["claimed"] = FOUR_HUNDRED, on: Partial<SwimCheckInput> = {}) => checkSwimDraft(draft(over, claimed), input(on));
  const refusedWith = (over: Partial<SwimChoice>, on: Partial<SwimCheckInput> = {}): string[] => { const result = checked(over, FOUR_HUNDRED, on); if (result.ok) throw new Error("accepted"); return result.reasons; };

  it("refuses what the swimming module cannot write: days that are not weekdays, repeated or none; a swim outside 10 to 240 minutes; a plan outside 2 to the season's weeks", () => {
    expect(checked().ok).toBe(true);
    for (const weekdays of [[], [7], [-1], [2, 2], [1.5], [0, 1, 2, 3, 4, 5, 6, 0]]) expect(refusedWith({ weekdays }), JSON.stringify(weekdays)).toEqual(["The swim days are each a weekday once, from 0 (Sunday) to 6."]);
    for (const sessionMinutes of [9, 241, 45.5]) expect(refusedWith({ sessionMinutes })).toEqual(["A swim is a whole number of minutes from 10 to 240."]);
    expect(refusedWith({ weeks: 1 })).toEqual(["A plan runs from 2 to 8 weeks."]);
    expect(refusedWith({ weeks: 9 })).toEqual(["A plan runs from 2 to 8 weeks."]);
    // Never more than 16, whatever the season holds.
    expect(refusedWith({ weeks: 17 }, { maxWeeks: 30 })).toEqual(["A plan runs from 2 to 16 weeks."]);
    expect(checked({ weeks: 16 }, FOUR_HUNDRED, { maxWeeks: 30, skeleton: skeleton(new Array(30).fill(90)) }).ok).toBe(true);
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

  it("says, and does not refuse for, the swims on days they said they cannot train, with their dates", () => {
    const result = checked({ weeks: 4 }, FOUR_HUNDRED, { unavailable: [{ from: "2027-01-26", until: "2027-01-31" }, { modality: "run", from: "2027-02-02", until: "2027-02-02" }] });
    expect(result).toMatchObject({ ok: true, notes: { absentDates: ["2027-01-26", "2027-01-29"] } });
    expect(checked({ weeks: 4 }).ok && (checked({ weeks: 4 }) as { notes: { absentDates: string[] } }).notes.absentDates).toEqual([]);
  });

  it("holds a swim to the limit the athlete gave only on the days it holds on, by the day's name", () => {
    expect(refusedWith({}, { sessionLimits: [{ modality: "swim", maxMinutes: 30, days: ["Tue"] }] })).toEqual(["A swim of 45 min on Tue, and the athlete can fit in 30."]);
    expect(refusedWith({}, { sessionLimits: [{ modality: "swim", maxMinutes: 30, days: ["Fri"] }] })).toEqual(["A swim of 45 min on Fri, and the athlete can fit in 30."]);
    expect(checked({ weekdays: [0] }, FOUR_HUNDRED, { sessionLimits: [{ modality: "swim", maxMinutes: 30, days: ["Sun"] }] }).ok).toBe(false);
    expect(checked({ weekdays: [0] }, FOUR_HUNDRED, { sessionLimits: [{ modality: "swim", maxMinutes: 30, days: ["Mon"] }] }).ok).toBe(true);
  });

  it("holds a plan to the module's bounds at the bounds themselves: 10 and 240 minutes, 2 weeks and the season's weeks are held, and one outside them is not", () => {
    for (const sessionMinutes of [10, 240]) expect(checked({ sessionMinutes }).ok, String(sessionMinutes)).toBe(true);
    for (const weeks of [2, 8]) expect(checked({ weeks }).ok, String(weeks)).toBe(true);
    expect(checked({ weekdays: [0, 1, 2, 3, 4, 5, 6] }).ok).toBe(true);
    expect(checked({ weekdays: [0, 6] }).ok).toBe(true);
  });

  it("compares only the weeks the plan runs: the season's later weeks are not the plan's", () => {
    const result = checkSwimDraft(draft({ weeks: 2 }, FOUR_HUNDRED), input({ skeleton: skeleton([200, 200, 200, 200, 200, 200, 200, 200]) }));
    expect(result).toMatchObject({ ok: true, notes: { weeksOff: [{ plan: 90, season: 200 }, { plan: 90, season: 200 }] } });
    expect((result as { notes: { weeksOff: unknown[] } }).notes.weeksOff).toHaveLength(2);
  });

  it("says the swims on days they cannot train for swimming only: an absence for another kind of training is not one", () => {
    const run = checked({ weeks: 4 }, FOUR_HUNDRED, { unavailable: [{ modality: "run", from: "2027-02-02", until: "2027-02-02" }] });
    expect(run).toMatchObject({ ok: true, notes: { absentDates: [] } });
    const swim = checked({ weeks: 4 }, FOUR_HUNDRED, { unavailable: [{ modality: "swim", from: "2027-02-02", until: "2027-02-02" }] });
    expect(swim).toMatchObject({ ok: true, notes: { absentDates: ["2027-02-02"] } });
  });

  it("says the weeks whose swimming differs from the season's by more than 15% or 15 minutes, with both figures, and not those that are close", () => {
    // 2 swims of 45 is 90 min a week: 90 is close to 90 and 100 (within 15 min), and far from 40 and 150.
    const result = checkSwimDraft(draft({ weeks: 4 }, FOUR_HUNDRED), input({ skeleton: skeleton([90, 100, 40, 150]) }));
    expect(result).toMatchObject({ ok: true, notes: { weeksOff: [{ weekStart: "2027-02-01", plan: 90, season: 40 }, { weekStart: "2027-02-08", plan: 90, season: 150 }] } });
    // 15% of a big week is more than 15 minutes: 300 is within 45 of 340.
    expect(checkSwimDraft(draft({ weeks: 2, sessionMinutes: 150, weekdays: [1, 3] }, FOUR_HUNDRED), input({ skeleton: skeleton([340, 340]) }))).toMatchObject({ ok: true, notes: { weeksOff: [] } });
  });
});

describe("what the swimming module is asked", () => {
  const facts = (poolM: number): CompleteSwimFacts => ({
    poolM, comfortableMetres: { value: 400, from: "x" }, strokes: { value: ["freestyle"], basis: "stated" }, equipment: { value: [], basis: "stated" }, experience: { value: "regular", basis: "stated" },
  });

  it("is the module's own setup form, and the module's own parser reads it: the pools it names, a 25-yard pool and any other length", () => {
    for (const [poolM, expected] of [[25, { numerator: 25, unit: "m" }], [50, { numerator: 50, unit: "m" }], [22.9, { unit: "yd" }], [33.3, { numerator: 333, denominator: 10, unit: "m" }]] as const) {
      const parsed = parseSetupForm(formDataOf(swimFormOf(choice(), facts(poolM), "2027-01-18")));
      expect(parsed.setup.course, String(poolM)).toMatchObject(expected);
      expect(parsed).toMatchObject({ startDate: "2027-01-18", weeks: 6, weekdays: [2, 5], setup: { sessionBudgetMinutes: 45, goal: "technique_base", experience: "recreational", knownStrokes: ["freestyle"], equipment: [] } });
    }
  });

  it("names the pool as the module's form does, and the level as the module's levels do", () => {
    const formOf = (poolM: number, experience: "beginner" | "returning" | "regular" | "trained" = "regular") => swimFormOf(choice(), { ...facts(poolM), experience: { value: experience, basis: "stated" } }, "2027-01-18");
    expect(formOf(25)).toMatchObject({ pool: "25m" });
    expect(formOf(50)).toMatchObject({ pool: "50m" });
    for (const poolM of [22.9, 23, 22.8]) expect(formOf(poolM), String(poolM)).toMatchObject({ pool: "25yd" });
    for (const poolM of [22.6, 23.1, 33.3]) expect(formOf(poolM), String(poolM)).toMatchObject({ pool: "custom", poolLength: String(poolM), poolUnit: "m" });
    for (const level of ["beginner", "returning", "regular", "trained"] as const) expect(formOf(25, level)).toMatchObject({ experience: level });
  });

  it("carries the goal, the level, the strokes and the equipment the facts hold, and how far they swim without stopping in whole lengths", () => {
    const full: CompleteSwimFacts = { ...facts(25), strokes: { value: ["freestyle", "backstroke"], basis: "stated" }, equipment: { value: ["pull_buoy", "fins"], basis: "stated" }, experience: { value: "trained", basis: "stated" } };
    const parsed = parseSetupForm(formDataOf(swimFormOf(choice({ goal: "endurance" }), full, "2027-01-18")));
    expect(parsed.setup).toMatchObject({ goal: "endurance", experience: "trained", knownStrokes: ["freestyle", "backstroke"], equipment: ["pull_buoy", "fins"], recentComfortableLengths: 16 });
  });

  it("is refused by the module's own parser when it is outside what the module holds, and the form cannot be made to say otherwise", () => {
    expect(() => parseSetupForm(formDataOf(swimFormOf(choice({ weeks: 40 }), facts(25), "2027-01-18")))).toThrow();
    expect(() => parseSetupForm(formDataOf(swimFormOf(choice({ sessionMinutes: 5 }), facts(25), "2027-01-18")))).toThrow();
  });

  it("is previewed by the module: the weeks of swims as it would write them, kept as one line to a section, with the same digest for the same plan and another for a changed one", async () => {
    const previewed = await offlinePreview([{ date: "2027-01-19", title: "Strength" }])(swimFormOf(choice({ weeks: 3 }), facts(25), "2027-01-18"));
    if (!previewed.ok) throw new Error("not previewed");
    const stored = storedPreviewOf(previewed.preview);
    expect(stored.weeks).toHaveLength(3);
    expect(stored.sameDay).toEqual([{ date: "2027-01-19", title: "Strength" }]);
    expect(stored.weeks[0]!.swims.map((swim) => swim.date)).toEqual(["2027-01-19", "2027-01-22"]);
    const [first] = stored.weeks[0]!.swims;
    expect(first!.lines.some((line) => /^Main set: \d+ × \d+ m freestyle, steady, rest \d+ sec$/.test(line))).toBe(true);
    expect(first!.lines.every((line) => line.length <= 100)).toBe(true);
    expect(previewDigestOf(stored)).toBe(previewDigestOf(storedPreviewOf(previewed.preview)));
    const changed = await offlinePreview()(swimFormOf(choice({ weeks: 3, sessionMinutes: 60 }), facts(25), "2027-01-18"));
    expect(changed.ok && previewDigestOf(storedPreviewOf(changed.preview))).not.toBe(previewDigestOf(stored));
  });

  it("is refused as a form the module cannot write a plan for, which is not a plan: no comfortable distance is guidance and not a workout", async () => {
    const none = await offlinePreview()({ ...swimFormOf(choice(), facts(25), "2027-01-18"), comfortableDistance: "0" });
    expect(none).toEqual({ ok: false, reason: "guidance" });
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
    const [line] = previewLinesOf([{ section: "Warm-up", title: "100 m", detail: `Freestyle ${"easy ".repeat(40)}`, effort: "Easy", rest: "No rest" }]);
    expect(line!.length).toBeLessThanOrEqual(100);
    expect(line!.length).toBeGreaterThan(90);
    expect(line!.endsWith("…")).toBe(true);
    expect(metresOfTotal("1,325 m")).toBe(1325);
  });

  it("is a section of a swim in the module's words and distances, one line to a section, with the effort and rest of the main set only", () => {
    expect(previewLinesOf([
      { section: "Warm-up", title: "100 m", detail: "Freestyle · Build into it.", effort: "Easy", rest: "No rest" },
      { section: "Main set · Round 1/2", title: "4 × 50 m", detail: "Freestyle", effort: "Steady", rest: "Rest 25 sec" },
      { section: "Main set · Round 2/2", title: "4 × 50 m", detail: "Freestyle", effort: "Steady", rest: "Rest 25 sec" },
    ])).toEqual(["Warm-up: 100 m freestyle", "Main set: 4 × 50 m freestyle, 4 × 50 m freestyle, steady, rest 25 sec"]);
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
    expect(SWIM_PLAN_SYSTEM).toMatch(/brief\.garmin\.endsOn, when present, is the day their watch's record ends, because Garmin could not be reached: what they swam after it is not known, and recent stops there\. Say so in reasons\./);
  });

  it("tells the coach to ask when it cannot choose, never to guess what they can swim, and to quote what they told it", () => {
    expect(SWIM_PLAN_SYSTEM).toMatch(/you never write a swim/);
    expect(SWIM_PLAN_SYSTEM).toMatch(/Do not ask for the facts above \(how far they can swim without stopping, strokes, equipment, level\): the application asks for each of them that is not in what they told you/);
    expect(SWIM_PLAN_SYSTEM).toMatch(/reply \{"ask"/);
    expect(SWIM_PLAN_SYSTEM).toMatch(/with from a quote copied exactly/);
    expect(SWIM_PLAN_SYSTEM).toMatch(/Nothing about sleep, heart rate variability, resting heart rate or stress is in what you were given/);
  });
});
