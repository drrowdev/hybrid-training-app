import { describe, expect, it, vi } from "vitest";
import { parseSwimAnswer, swimAnswerRequest } from "./swim-answer";
import { SWIM_DISTANCE_UNITS, SWIM_EQUIPMENT_OPTIONS, SWIM_LEVEL_OPTIONS, SWIM_STROKE_OPTIONS, swimAnswerText, type SwimAnswer } from "./swim-questions";
import { verifiedFacts, type SwimEquipment, type SwimExperience, type SwimStroke } from "./swim-stated";

const subsets = <T,>(items: readonly T[]): T[][] => items.reduce<T[][]>((all, item) => [...all, ...all.map((each) => [...each, item])], [[]]);

describe("what the form says for what the athlete chose", () => {
  it("is one sentence to an answer, in the words the plan reads", () => {
    expect(swimAnswerText({ distance: { amount: 800, unit: "m" }, strokes: ["freestyle", "breaststroke"], equipment: ["fins", "kickboard"], level: "regular" })).toBe("800 m. Freestyle and breaststroke. Fins and kickboard. Regular.");
    expect(swimAnswerText({ distance: { amount: 16, unit: "lengths" }, strokes: ["freestyle", "backstroke", "butterfly"], equipment: [], level: "returning" })).toBe("16 lengths. Freestyle, backstroke and butterfly. None. Returning after a break.");
    expect(swimAnswerText({ distance: { amount: 1, unit: "lengths" } })).toBe("1 length.");
    expect(swimAnswerText({ distance: { amount: 300, unit: "yd" }, equipment: ["pull_buoy"] })).toBe("300 yards. Pull buoy.");
    expect(swimAnswerText({ level: "trained" })).toBe("Trained.");
  });

  it("is read by the plan as each fact the athlete chose, for every choice the form offers: strokes, equipment and level apart, and as one reply", () => {
    const strokes = subsets(SWIM_STROKE_OPTIONS.map((option) => option.value as SwimStroke)).filter((chosen) => chosen.length > 0);
    const equipment = subsets(SWIM_EQUIPMENT_OPTIONS.map((option) => option.value as SwimEquipment));
    const levels = SWIM_LEVEL_OPTIONS.map((option) => option.value as SwimExperience);
    for (const stroke of strokes) {
      for (const items of equipment) {
        for (const level of levels) {
          const text = swimAnswerText({ distance: { amount: 400, unit: "m" }, strokes: stroke, equipment: items, level });
          const [distance, said, kit, named] = text.split(/(?<=\.) /).map((sentence) => sentence.replace(/\.$/, ""));
          const facts = verifiedFacts({
            comfortableMetres: { value: 400, from: distance! }, strokes: { value: stroke, from: said! }, equipment: { value: items, from: kit! }, experience: { value: level, from: named! },
          }, [], 25, [text]);
          expect(facts, text).toMatchObject({ comfortableMetres: { value: 400 }, strokes: { value: stroke }, equipment: { value: items }, experience: { value: level } });
        }
      }
    }
  });

  it("is read by the plan as how far they swim in each unit the form offers: metres, yards and lengths of the pool", () => {
    for (const [unit, amount, poolM, metres] of [["m", 800, 25, 800], ["yd", 300, 22.86, 275], ["lengths", 16, 25, 400], ["lengths", 1, 25, 25], ["m", 1.5, 25, 2]] as const) {
      expect(SWIM_DISTANCE_UNITS.map((entry) => entry.value)).toContain(unit);
      const text = swimAnswerText({ distance: { amount, unit } });
      const facts = verifiedFacts({ comfortableMetres: { value: metres, from: text.replace(/\.$/, "") } }, [], poolM, [text]);
      expect(facts.comfortableMetres?.value, text).toBe(metres);
    }
  });
});

describe("what the form sent, held to what the form offers", () => {
  const good = { distance: { amount: 800, unit: "m" }, strokes: ["breaststroke", "freestyle"], equipment: ["fins"], level: "regular" };

  it("is each answer in the order the form lists its choices, and only what was sent", () => {
    expect(parseSwimAnswer(good)).toEqual({ distance: { amount: 800, unit: "m" }, strokes: ["freestyle", "breaststroke"], equipment: ["fins"], level: "regular" });
    expect(parseSwimAnswer({ level: "beginner" })).toEqual({ level: "beginner" });
    expect(parseSwimAnswer({ equipment: [] })).toEqual({ equipment: [] });
    expect(parseSwimAnswer({ equipment: ["snorkel", "kickboard"] })).toEqual({ equipment: ["kickboard", "snorkel"] });
  });

  it("is nothing when it holds nothing, or anything the form does not offer: varying one thing at a time", () => {
    for (const body of [null, "x", [], {}, { extra: 1 }]) expect(parseSwimAnswer(body), JSON.stringify(body)).toBeNull();
    const bad: Record<string, unknown>[] = [
      { distance: { amount: 0, unit: "m" } }, { distance: { amount: -1, unit: "m" } }, { distance: { amount: 10_000, unit: "m" } }, { distance: { amount: 1.234, unit: "m" } }, { distance: { amount: "800", unit: "m" } },
      { distance: { amount: 800, unit: "km" } }, { distance: { amount: 800 } }, { distance: { amount: Number.NaN, unit: "m" } }, { distance: 800 },
      { strokes: [] }, { strokes: ["sidestroke"] }, { strokes: ["freestyle", "freestyle"] }, { strokes: "freestyle" }, { strokes: [1] },
      { equipment: ["gloves"] }, { equipment: ["fins", "fins"] }, { equipment: "none" },
      { level: "elite" }, { level: 3 },
    ];
    for (const over of bad) expect(parseSwimAnswer({ ...good, ...over }), JSON.stringify(over)).toBeNull();
    // The same answer without the bad field is fine, so it is that field that is refused.
    expect(parseSwimAnswer({ strokes: ["freestyle"] })).not.toBeNull();
    expect(parseSwimAnswer({ distance: { amount: 9_999, unit: "lengths" } })).not.toBeNull();
    expect(parseSwimAnswer({ distance: { amount: 0.25, unit: "m" } })).not.toBeNull();
  });
});

describe("keeping the athlete's answers", () => {
  const body = { distance: { amount: 800, unit: "m" }, strokes: ["freestyle"], equipment: [], level: "regular" };
  const deps = (over: { state?: unknown; keep?: () => Promise<unknown> } = {}) => {
    const keep = vi.fn(over.keep ?? (async () => ({ statementId: "s1", proposalId: null })));
    return { keep, deps: { store: { state: async () => (over.state === undefined ? { intake: {}, roadmap: null, shared: true } : over.state) } as never, replies: { keep } as never } };
  };

  it("keeps them once as the athlete's words, with no reading and nothing paid, so that no model reads them", async () => {
    const { keep, deps: given } = deps();
    expect(await swimAnswerRequest(body, given)).toEqual({ status: 200, body: { kind: "kept" } });
    expect(keep).toHaveBeenCalledTimes(1);
    expect(keep).toHaveBeenCalledWith({ text: "800 m. Freestyle. None. Regular.", noteId: null, questionId: null, quote: null, costUsd: 0, reading: "words" });
  });

  it("keeps nothing for an answer that is not one, for an athlete with no coach, or who has not chosen to share", async () => {
    const invalid = deps();
    expect(await swimAnswerRequest({ strokes: [] }, invalid.deps)).toEqual({ status: 400, body: { kind: "invalid" } });
    const none = deps({ state: null });
    expect(await swimAnswerRequest(body, none.deps)).toEqual({ status: 404, body: { kind: "no_coach" } });
    const off = deps({ state: { intake: {}, roadmap: null, shared: false } });
    expect(await swimAnswerRequest(body, off.deps)).toEqual({ status: 200, body: { kind: "stopped" } });
    for (const context of [invalid, none, off]) expect(context.keep).not.toHaveBeenCalled();
  });

  it("says so when they could not be kept", async () => {
    const broken = deps({ keep: async () => { throw new Error("down"); } });
    expect(await swimAnswerRequest(body, broken.deps)).toEqual({ status: 200, body: { kind: "failed" } });
  });
});

export type { SwimAnswer };
