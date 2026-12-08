import { describe, expect, it } from "vitest";
import type { MemoryLedger } from "./memory";
import { metresIn, saidNow, statedTexts, verifiedFacts, type SwimEquipment, type SwimExperience, type SwimStroke } from "./swim-stated";

const ledger = (...entries: { source?: "athlete" | "app" | "coach"; kind?: "statement" | "proposal"; topic?: string; data: unknown }[]): MemoryLedger =>
  entries.map((entry, index) => ({ id: `m${index}`, kind: entry.kind ?? "statement", topic: entry.topic ?? "swim", source: entry.source ?? "athlete", recordedAt: "2027-01-17", standing: true, data: entry.data }));
const TODAY = "2027-01-17";

/** What a distance says of itself, from what they wrote in an intake, a note or a message (`texts`), or from a reply written after the coach asked (`answers`): the figure kept, or undefined. */
const distance = (words: string, value: number, options: { answers?: string[]; texts?: string[]; poolM?: number | null } = {}) =>
  verifiedFacts({ comfortableMetres: { value, from: words } }, options.texts ?? [words], options.poolM === undefined ? 25 : options.poolM, options.answers ?? [])?.comfortableMetres?.value;
const equipment = (words: string, item: SwimEquipment) => verifiedFacts({ equipment: { value: [item], from: words } }, [words], 25).equipment?.value;
const stroke = (words: string, value: SwimStroke) => verifiedFacts({ strokes: { value: [value], from: words } }, [words], 25).strokes?.value;
const level = (words: string, value: SwimExperience) => verifiedFacts({ experience: { value, from: words } }, [words], 25).experience?.value;

describe("what the athlete said, whole, for a fact to be found in", () => {
  it("takes how far they swim now as how far they swim, and not what they swam, a minimum or a session: varying only the words after the distance", () => {
    for (const words of ["I can swim 800 m without stopping now.", "I swim 800 m without stopping at the moment", "I can swim 800 m without stopping, comfortably, these days"]) expect(distance(words, 800), words).toBe(800);
    for (const words of ["I could swim 800 m without stopping.", "I can swim at least 800 m without stopping now.", "I swim 800 m in a session now."]) expect(distance(words, 800), words).toBeUndefined();
  });

  it("is said of what they have or are now when the quote is in a sentence they wrote that says no wish, plan, loss or doubt: varying only the sentence", () => {
    const now = (quote: string, text: string) => saidNow(quote, [text]);
    expect(now("paddles and a pull buoy", "I have paddles and a pull buoy as well now.")).toBe(true);
    expect(now("I just bought a kickboard", "I just bought a kickboard")).toBe(true);
    for (const text of ["I'd like paddles and a pull buoy.", "I don't have paddles and a pull buoy.", "I used to have paddles and a pull buoy.", "I sold my paddles and a pull buoy.", "I might get paddles and a pull buoy."]) expect(now("paddles and a pull buoy", text), text).toBe(false);
    // A quote that is not in what they wrote, or is inside a word, is not theirs.
    expect(now("I have fins", "I have paddles.")).toBe(false);
    expect(now("fin", "I have fins.")).toBe(false);
    expect(now("I have fins", "")).toBe(false);
    // The other sentences of what they wrote say nothing of this one.
    expect(now("I have fins", "I don't have a kickboard. I have fins.")).toBe(true);
  });

  it("is every string of what the athlete themselves said about swimming, and nothing the coach or the app wrote or proposed", () => {
    const texts = statedTexts(ledger(
      { data: { continuousDistance: "at least 100 m with flip turns", notes: ["working on flip turns"] } },
      { topic: "preference", data: { text: "I can swim 400 m without stopping." } },
      { source: "coach", data: { text: "The coach thinks 600 m." } },
      { kind: "proposal", data: { text: "A proposal." } },
    ), TODAY);
    expect(texts).toEqual(["continuous distance: at least 100 m with flip turns", "working on flip turns", "I can swim 400 m without stopping."]);
  });

  it("leaves out what they said of their goals, their races, their limitations and themselves, which are not what they can swim or have: varying only the topic", () => {
    const said = "Swim 1.9 km without stopping at my half Ironman. I have fins.";
    for (const topic of ["goal", "race", "limitation", "athlete", "limitation_status", "schedule"]) expect(statedTexts(ledger({ topic, data: { text: said } }), TODAY), topic).toEqual([]);
    for (const topic of ["swim", "preference"]) expect(statedTexts(ledger({ topic, data: { text: said } }), TODAY), topic).toEqual([said]);
    const goal = statedTexts(ledger({ topic: "goal", data: { main: "Swim the 1.9 km of my half Ironman without stopping", alsoWants: ["swim 1 km non-stop by summer"] } }), TODAY);
    expect(distance("Swim the 1.9 km of my half Ironman without stopping", 1900, { texts: goal })).toBeUndefined();
    const aggravators = statedTexts(ledger({ topic: "limitation", data: { aggravators: ["kicking with fins", "paddles"] } }), TODAY);
    expect(equipment("I have fins", "fins")).toEqual(["fins"]);
    expect(verifiedFacts({ equipment: { value: ["fins"], from: "kicking with fins" } }, aggravators, 25).equipment).toBeUndefined();
  });

  it("says of a field that is named for how far they swim without stopping that its value is that, and of no other field", () => {
    const texts = statedTexts(ledger({ data: { continuousDistance: "400 m", typicalDistance: "1 to 2 km", notes: ["nonStop swims are my favourite"] } }), TODAY);
    expect(texts).toEqual(["continuous distance: 400 m", "1 to 2 km", "nonStop swims are my favourite"]);
    expect(distance("400 m", 400, { texts })).toBe(400);
    expect(distance("continuous distance: 400 m", 400, { texts })).toBe(400);
    expect(distance("1 to 2 km", 2000, { texts })).toBeUndefined();
    expect(statedTexts(ledger({ data: { nonStopDistance: "300 m" } }), TODAY)).toEqual(["non stop distance: 300 m"]);
    // Two fields for it that say different figures are neither of them theirs.
    const both = statedTexts(ledger({ data: { continuousDistance: "400 m", nonStopDistance: "300 m" } }), TODAY);
    expect(distance("400 m", 400, { texts: both })).toBeUndefined();
    expect(distance("300 m", 300, { texts: both })).toBeUndefined();
    // The athlete's own entry says it is a floor, with the unit and the limit unknown: it is not a distance.
    const floor = statedTexts(ledger({ data: { continuousDistance: "at least 100 m with flip turns, exact limit unknown" } }), TODAY);
    expect(distance("at least 100 m with flip turns", 100, { texts: floor })).toBeUndefined();
    expect(distance("100 m", 100, { texts: floor })).toBeUndefined();
  });

  it("leaves out what the athlete quoted of the coach's question, which is the coach's words and not theirs", () => {
    const texts = statedTexts(ledger({ data: { text: "No, only a kickboard.", noteId: "n1", questionId: "q0", quote: "Do you have fins?" } }), TODAY);
    expect(texts).toEqual(["No, only a kickboard.", "n1", "q0"]);
    expect(verifiedFacts({ equipment: { value: ["fins"], from: "Do you have fins?" } }, texts, 25).equipment).toBeUndefined();
  });

  it("leaves out the sentences the application wrote of what they reported, which are not their words", () => {
    const texts = statedTexts(ledger(
      { topic: "preference", data: { text: "the athlete cannot do kicking with fins; none of it is prescribed" } },
      { topic: "preference", data: { text: "the athlete can fit in 40 min for swim" } },
      { topic: "preference", data: { text: "I like fins." } },
    ), TODAY);
    expect(texts).toEqual(["I like fins."]);
  });
});

describe("the distances a quote gives", () => {
  it("reads metres, kilometres, yards and lengths of the pool, and nothing else", () => {
    expect(metresIn("at least 100 m with flip turns", 25)).toEqual([100]);
    expect(metresIn("1.5 km easy, or 400 yd, or 8 lengths", 25)).toEqual([1500, 366, 200]);
    expect(metresIn("8 lengths", null)).toEqual([]);
    expect(metresIn("about four hundred", 25)).toEqual([]);
    expect(metresIn("10 laps", 25)).toEqual([]);
  });

  it("reads a thousands comma as a thousand and a decimal comma as a decimal", () => {
    expect(metresIn("1,500 m", 25)).toEqual([1500]);
    expect(metresIn("1,5 km", 25)).toEqual([1500]);
    expect(metresIn("1,250.5 m", 25)).toEqual([1251]);
  });

  it("rounds yards and lengths up, since the module counts the whole lengths within the metres it is given", () => {
    expect(metresIn("100 yd", 22.86)).toEqual([92]);
    expect(metresIn("4 lengths", 22.86)).toEqual([92]);
    expect(metresIn("20 lengths", 22.86)).toEqual([458]);
    expect(metresIn("300 yards", 22.86)).toEqual([275]);
  });
});

describe("how far they swim without stopping, from what they said", () => {
  it("is a distance they say they swim in one go, of themselves and of swimming, in the present, and nothing else in the clause", () => {
    for (const [words, value] of [
      ["I can swim 400 m without stopping.", 400], ["I can swim 400 m without stopping at an easy pace.", 400], ["I swim 1.5 km non-stop.", 1500], ["I can comfortably swim 400 m without stopping", 400], ["I usually swim around 400 metres non-stop", 400],
      ["I can swim 8 lengths without stopping", 200], ["I'm able to swim 400 m without stopping", 400], ["I can swim 400 m without stopping, freestyle mostly", 400], ["I swim about 400 m without stopping", 400],
    ] as const) expect(distance(words, value), words).toBe(value);
    for (const word of ["without stopping", "without stops", "without a stop", "without breaks", "without a break", "without resting", "without a rest", "without rest", "without pausing", "without a pause", "non-stop", "nonstop", "non stop", "continuously", "straight", "in one go", "unbroken"]) {
      expect(distance(`I swim 200 m ${word}`, 200), word).toBe(200);
    }
  });

  it("is not a distance when what they said does not say that they swim it: another sport, no sport, no one, or the same words said as a reply and not as a statement", () => {
    for (const words of ["I can do 400 m nonstop", "400 m non stop", "400 m continuously", "400 m unbroken", "300 m straight", "I manage 200 m without a break", "about 400 m without stopping", "200 m without stops", "I do 400 m without stopping", "I run 400 m without stopping", "We can swim 400 m without stopping"]) {
      expect(distance(words, Number(/\d+/.exec(words)![0])), words).toBeUndefined();
    }
    for (const words of ["I can do 10 km without stopping", "I can do 5 km non-stop", "5 km straight", "I manage 7 km without stopping", "I can do 3 km without stopping, running"]) expect(distance(words, Number(/\d+/.exec(words)![0]) * 1000), words).toBeUndefined();
  });

  it("is not a distance they cannot swim, do not, never did, once did, want to, hope to, will, or are working towards: each is a clause that is not a statement of what they swim now", () => {
    for (const [words, value] of [
      ["I can't swim 100 m without stopping", 100], ["I cannot even swim 50 m non-stop", 50], ["I couldn\u2019t swim 100 m without stopping", 100], ["I am unable to swim 200 m without stopping", 200], ["I'm not able to swim 100 m without stopping", 100],
      ["I never swim 1 km without stopping", 1000], ["I don't swim 1 km without stopping", 1000], ["I haven't swum 1 km without stopping", 1000], ["I have never done 1 km non-stop", 1000], ["Not 1 km without stopping", 1000],
      ["I don't think I can swim 400 m without stopping", 400], ["I doubt I can swim 400 m without stopping", 400], ["I struggle to swim 100 m without stopping", 100], ["1 km without stopping is too far for me", 1000],
      ["My goal is to swim 800 m without stopping", 800], ["I want to swim 800 m without stopping", 800], ["I wanted to swim 800 m without stopping", 800], ["I hope to swim 1 km non-stop", 1000], ["I'm hoping to swim 800 m without stopping", 800],
      ["I wish I could swim 800 m without stopping", 800], ["I aim to swim 800 m without stopping", 800], ["I am aiming for 800 m without stopping", 800], ["I'm trying to swim 800 m without stopping", 800], ["My target is 800 m without stopping", 800],
      ["I'd like to swim 1 km without stopping", 1000], ["I'd like to be able to do 400 m without stopping", 400], ["I will swim 1 km without stopping", 1000], ["I should be able to swim 400 m without stopping", 400],
      ["I'm working towards 400 m without stopping", 400], ["I'm building up to 800 m non-stop", 800], ["I'm training for 800 m without stopping", 800], ["I plan to swim 800 m without stopping", 800], ["It's my dream to swim 800 m without stopping", 800],
      ["I used to swim 400 m without stopping before my injury", 400], ["Last year I swam 1 km without stopping", 1000], ["Before my injury I swam 400 m without stopping", 400], ["I once swam 400 m without stopping", 400],
      ["Can I swim 1 km without stopping?", 1000], ["Ironman 70.3 swim is 1.9 km", 1900], ["typical distance: 1 to 2 km", 2000], ["I swim 1.5 km most weekends.", 1500], ["I swim 400 m.", 400],
    ] as const) expect(distance(words, value), words).toBeUndefined();
  });

  it("is not a distance given as a total, a session's, repeats, a lower bound or in intervals: the same sentence without it is", () => {
    for (const middle of ["in total", "altogether", "in all", "per swim", "per session", "a session", "a swim", "of repeats", "of reps", "of sets", "of intervals"]) {
      const words = `I swim 400 m ${middle} without stopping.`;
      expect(distance(words, 400), words).toBeUndefined();
    }
    for (const words of ["At least 400 m without stopping", "I swim more than 400 m non-stop", "I swim no less than 400 m non-stop", "I swim upwards of 400 m without stopping", "I swim at minimum 400 m without stopping", "I do 4 x 100 m without stopping"]) expect(distance(words, 400), words).toBeUndefined();
    for (const words of ["I swim 400 m in total, without stopping.", "I swim 400 m per session, without stopping."]) expect(distance(words, 400), words).toBeUndefined();
    expect(distance("I can swim 400 m without stopping.", 400)).toBe(400);
  });

  it("is read from the clause the distance is in: another distance in the sentence does not borrow it, and does not lend it", () => {
    const words = "I swim 400 m without stopping, 1500 m with rests";
    expect(distance(words, 400)).toBe(400);
    expect(distance(words, 1500)).toBeUndefined();
    expect(distance("I swim 400 m without stopping and 1500 m with breaks", 1500)).toBeUndefined();
    expect(distance("I swim 400 m without stopping and I swim 1500 m with breaks", 400)).toBe(400);
    expect(distance("I swim 400 m without stopping and I swim 1500 m with breaks", 1500)).toBeUndefined();
    expect(distance("I run 5 km without stopping but I swim 300 m non-stop", 300)).toBe(300);
  });

  it("is the figure in their words that is kept: yards and lengths as the module will count them, and a figure close to it is theirs and a figure far from it is not", () => {
    expect(distance("I can swim 300 yards without stopping.", 274, { poolM: 22.86 })).toBe(275);
    expect(distance("I can swim 300 yards without stopping.", 275, { poolM: 22.86 })).toBe(275);
    expect(distance("I can swim 300 yards without stopping.", 300, { poolM: 22.86 })).toBeUndefined();
    expect(distance("I can swim 4 lengths without stopping.", 91, { poolM: 22.86 })).toBe(92);
    expect(distance("I can swim 400 m without stopping.", 401)).toBe(400);
    expect(distance("I can swim 400 m without stopping.", 402)).toBeUndefined();
    expect(distance("I can swim 400 m without stopping.", 500)).toBeUndefined();
    expect(distance("I can swim 1.5 km without stopping.", 1500)).toBe(1500);
    expect(distance("I can swim 8 lengths without stopping", 200, { poolM: null })).toBeUndefined();
  });

  it("is a whole number of metres from 0 to 10 km: no distance is zero, and zero is theirs to say", () => {
    expect(distance("I can swim 12 km without stopping.", 12_000)).toBeUndefined();
    expect(distance("I can swim 10 km without stopping.", 10_000)).toBe(10_000);
    expect(distance("I can swim 1 m without stopping.", 1)).toBe(1);
    expect(distance("I can swim 0 m without stopping.", 0)).toBe(0);
    expect(distance("I can swim 400 m without stopping.", 400.5)).toBeUndefined();
    expect(distance("I can swim 400 m without stopping.", -1)).toBeUndefined();
  });

  it("is a quote in their words, whole, at word edges and long enough: not their words made up, not begun or ended inside a word or a number", () => {
    const text = "I can swim 2.5 km without stopping.";
    expect(distance("5 km without stopping.", 5000, { texts: [text] })).toBeUndefined();
    expect(distance("2.5 km without stopping.", 2500, { texts: [text] })).toBe(2500);
    expect(distance("I can swim 2.5 km without stopping.", 2500, { texts: [text] })).toBe(2500);
    expect(distance("  i CAN swim 400   m without stopping. ", 400, { texts: ["I can swim 400 m without stopping."] })).toBe(400);
    expect(distance("I can swim 800 m without stopping.", 800, { texts: ["I can swim 400 m without stopping."] })).toBeUndefined();
    expect(distance("wim 400 m without stopping.", 400, { texts: ["I can swim 400 m without stopping."] })).toBeUndefined();
    expect(distance("I can swim 400 m without stopp", 400, { texts: ["I can swim 400 m without stopping."] })).toBeUndefined();
    expect(distance("5m", 5, { texts: ["I swim 5m without stopping."] })).toBeUndefined();
    expect(distance("", 400, { texts: ["I can swim 400 m without stopping."] })).toBeUndefined();
    // The same thing in their words more than once, and in the one of them that says it.
    expect(distance("400 m", 400, { texts: ["At least 400 m.", "I swim 400 m non-stop"] })).toBe(400);
  });

  it("is a distance said with each word the form holds: how they say it of themselves, approximately, and at what ease; and not with a word it does not", () => {
    for (const modal of ["can", "usually", "comfortably", "manage to", "can usually", "can comfortably"]) expect(distance(`I ${modal} swim 400 m without stopping`, 400), modal).toBe(400);
    expect(distance("I'm able to swim 400 m without stopping", 400)).toBe(400);
    expect(distance("I am able to swim 400 m without stopping", 400)).toBe(400);
    expect(distance("I do 400 m without stopping", 400)).toBeUndefined();
    expect(distance("We can swim 400 m without stopping", 400)).toBeUndefined();
    for (const approx of ["about", "around", "roughly", "approximately", "approx", "maybe", "probably", "~"]) expect(distance(`I swim ${approx} 400 m without stopping`, 400), approx).toBe(400);
    for (const ease of ["at an easy pace", "at a steady pace", "at a relaxed pace", "at a comfortable pace", "at easy pace", "comfortably", "easily"]) expect(distance(`I swim 400 m without stopping ${ease}`, 400), ease).toBe(400);
    for (const word of ["quickly", "when fresh", "on a good day", "in a race", "at a fast pace"]) expect(distance(`I swim 400 m without stopping ${word}`, 400), word).toBeUndefined();
    for (const modal of ["could", "should", "might", "would", "will", "must", "used to", "want to", "hope to", "never", "rarely", "sometimes", "almost"]) expect(distance(`I ${modal} swim 400 m without stopping`, 400), modal).toBeUndefined();
  });

  it("is a distance in a reply said with each word an answer holds: before it, after it, and not with a word that is not one of them", () => {
    const answer = (reply: string, value = 400) => distance(reply, value, { texts: [], answers: [reply] });
    for (const before of ["i think", "i guess", "probably", "maybe"]) expect(answer(`${before} 400 m`), before).toBe(400);
    for (const after of ["or so", "ish", "max", "maximum", "comfortably", "easily", "without stopping", "non-stop", "continuously", "straight", "in one go", "unbroken", "at a steady pace"]) expect(answer(`400 m ${after}`), after).toBe(400);
    for (const reply of ["400 m at most", "400 m tops", "400 m approx", "400 m for sure", "I think about 400 m or so max", "i can swim 400 m"]) {
      expect(answer(reply), reply).toBe(reply === "400 m at most" || reply === "400 m tops" || reply === "400 m for sure" || reply === "400 m approx" ? undefined : 400);
    }
  });

  it("is a distance from the intake's own field for it when its value says nothing else, and not when it is a floor", () => {
    const keyed = (value: string) => distance(value, Number(/\d+/.exec(value)![0]), { texts: statedTexts(ledger({ data: { continuousDistance: value } }), TODAY) });
    expect(keyed("400 m")).toBe(400);
    expect(keyed("about 400 m")).toBe(400);
    expect(keyed("at least 400 m")).toBeUndefined();
    expect(keyed("400 m in total")).toBeUndefined();
  });
});

describe("how far they swim without stopping, from a reply to the coach's question", () => {
  it("is the one distance in a reply written after the coach asked, said as an answer says it: bare, approximately, of themselves, at most", () => {
    for (const [reply, value] of [
      ["400 m", 400], ["400 m.", 400], ["about 400 m", 400], ["around 400 metres", 400], ["roughly 16 lengths", 400], ["~400 m", 400], ["16 lengths", 400], ["I can do 400 m", 400], ["I can swim about 400 m", 400], ["I think 400 m", 400],
      ["I guess 16 lengths", 400], ["400 m max", 400], ["400 m or so", 400], ["probably 400 m", 400], ["1,500 m", 1500], ["1.5 km", 1500], ["About 400 m without stopping, freestyle mostly.", 400], ["0 m", 0], ["0 lengths", 0], ["200 yards", 183],
    ] as const) expect(distance(reply, value, { texts: [], answers: [reply], poolM: reply.includes("yards") ? 22.86 : 25 }), reply).toBe(value);
  });

  it("is not a distance when it is not written after the coach asked, whatever it says: with no question there is no answer, and the same words elsewhere are not enough", () => {
    expect(distance("400 m", 400, { texts: ["400 m"], answers: [] })).toBeUndefined();
    expect(distance("I can do 400 m", 400, { texts: ["I can do 400 m"], answers: [] })).toBeUndefined();
    expect(distance("400 m", 400, { texts: ["400 m"], answers: ["400 m"] })).toBe(400);
  });

  it("is not a distance when the reply says more than the one: another distance, another activity, a negation, a wish, a bound or a question", () => {
    for (const reply of ["400 m (16 lengths)", "Swim\n400 m\nBike\n20 km", "400 m, and I ran 5 km", "I ran 5 km yesterday", "I can't do 400 m", "I want to do 400 m", "at least 400 m", "I'd like 400 m", "Can you do 400 m?", "400", "16 laps", "I did 400 m yesterday", "I swam 400 m last year"]) {
      expect(distance(reply, 400, { texts: [], answers: [reply] }), reply).toBeUndefined();
    }
  });

  it("is the reply's own words that are quoted, found at word edges in it", () => {
    expect(distance("400 m", 400, { texts: [], answers: ["2400 m"] })).toBeUndefined();
    expect(distance("40", 40, { texts: [], answers: ["400 m"] })).toBeUndefined();
    expect(distance("400 m", 400, { texts: [], answers: ["I ran 5 km", "400 m"] })).toBe(400);
  });
});

describe("how they swim, from a reply to the coach's questions about it", () => {
  const strokesAnswer = (reply: string, value: SwimStroke[], texts: string[] = []) => verifiedFacts({ strokes: { value, from: reply } }, texts, 25, [reply]).strokes?.value;
  const equipmentAnswer = (reply: string, value: SwimEquipment[], texts: string[] = []) => verifiedFacts({ equipment: { value, from: reply } }, texts, 25, [reply]).equipment?.value;
  const levelAnswer = (reply: string, value: SwimExperience, texts: string[] = []) => verifiedFacts({ experience: { value, from: reply } }, texts, 25, [reply]).experience?.value;

  it("is each stroke of a reply that is only the names of strokes, whatever it calls them and however it lists them: held out from the cases it was made on", () => {
    for (const [reply, value] of [
      ["Freestyle", ["freestyle"]], ["freestyle.", ["freestyle"]], ["Freestyle and breaststroke", ["freestyle", "breaststroke"]], ["freestyle, backstroke and butterfly", ["freestyle", "backstroke", "butterfly"]],
      ["Front crawl and breast stroke", ["freestyle", "breaststroke"]], ["mostly freestyle, some backstroke", ["freestyle", "backstroke"]], ["Freestyle & breaststroke", ["freestyle", "breaststroke"]], ["breaststroke, and a bit of butterfly", ["breaststroke", "butterfly"]],
    ] as const) expect(strokesAnswer(reply, [...value]), reply).toEqual([...value]);
  });

  it("is not a stroke when the reply says more than their names, asks, or is not written after the coach asked: a want, a dislike, a question, or the same words elsewhere", () => {
    for (const reply of ["I want to learn butterfly", "freestyle but not breaststroke", "Freestyle?", "no freestyle", "freestyle in the past", "I hate butterfly", "freestyle and kicking", "freestyle, 400 m"]) {
      expect(strokesAnswer(reply, ["freestyle"]), reply).toBeUndefined();
    }
    expect(verifiedFacts({ strokes: { value: ["freestyle"], from: "Freestyle" } }, ["Freestyle"], 25, []).strokes).toBeUndefined();
    // A stroke the reply does not name takes the claim with it.
    expect(strokesAnswer("Freestyle", ["freestyle", "butterfly"])).toBeUndefined();
    expect(strokesAnswer("Freestyle and butterfly", ["butterfly"])).toEqual(["butterfly"]);
  });

  it("is each item of equipment of a reply that is only the names of equipment, and no equipment of a reply that says only that: held out from the cases it was made on", () => {
    for (const [reply, value] of [
      ["Fins", ["fins"]], ["fins and a kickboard", ["fins", "kickboard"]], ["a pull buoy", ["pull_buoy"]], ["Kick board, paddles and snorkel", ["kickboard", "paddles", "snorkel"]], ["Flippers, a buoy", ["fins", "pull_buoy"]],
      ["None", []], ["none.", []], ["Nothing", []], ["No equipment", []], ["no equipment at all", []], ["No gear", []], ["I don't use any equipment", []], ["I do not have any", []],
    ] as const) expect(equipmentAnswer(reply, [...value]), reply).toEqual([...value]);
  });

  it("is not equipment when the reply says more than the names, or is no reply to the question: what they lack of it, a want, a question, or none given as something they said before", () => {
    for (const reply of ["no fins", "I want fins", "fins?", "fins, but they are banned", "none of the fins", "no kickboard, fins or pull buoy", "fins on Tuesdays"]) {
      expect(equipmentAnswer(reply, ["fins"]), reply).toBeUndefined();
    }
    for (const reply of ["no fins", "none of the above", "I don't have fins", "none, but I want fins"]) expect(equipmentAnswer(reply, []), reply).toBeUndefined();
    // None stands only in a reply written after the coach asked, and an item claimed beside none does not stand.
    expect(verifiedFacts({ equipment: { value: [], from: "None" } }, ["None"], 25, []).equipment).toBeUndefined();
    expect(equipmentAnswer("None", ["fins"])).toBeUndefined();
    expect(verifiedFacts({ equipment: { value: [], from: "I don't have fins." } }, ["I don't have fins."], 25, []).equipment).toBeUndefined();
  });

  it("is the level of a reply that is only that: the words the question offers and the others a swimmer uses, and no other", () => {
    for (const [reply, value] of [
      ["Beginner", "beginner"], ["I'm a beginner", "beginner"], ["novice", "beginner"], ["Returning", "returning"], ["Returning after a break", "returning"], ["coming back after a long break", "returning"], ["returning to swimming after the summer", "returning"],
      ["Regular", "regular"], ["regular swimmer", "regular"], ["I'm a recreational swimmer", "regular"], ["intermediate", "regular"], ["Trained", "trained"], ["competitive swimmer", "trained"], ["advanced", "trained"],
    ] as const) expect(levelAnswer(reply, value), reply).toBe(value);
    for (const [reply, value] of [
      ["Beginner?", "beginner"], ["not a beginner", "beginner"], ["beginner, I think", "beginner"], ["Beginner", "trained"], ["regular", "beginner"], ["Regular and trained", "regular"], ["elite", "trained"], ["I was trained as a kid", "trained"], ["returning from a knee injury", "returning"],
    ] as const) expect(levelAnswer(reply, value), `${reply} / ${value}`).toBeUndefined();
    expect(verifiedFacts({ experience: { value: "beginner", from: "Beginner" } }, ["Beginner"], 25, []).experience).toBeUndefined();
  });

  it("is each answer of one reply that answers all the questions: one sentence to a fact, each read apart from the others", () => {
    const reply = "Freestyle and breaststroke. Fins and a kickboard. Regular. About 800 m without stopping.";
    const facts = verifiedFacts({
      strokes: { value: ["freestyle", "breaststroke"], from: "Freestyle and breaststroke" }, equipment: { value: ["fins", "kickboard"], from: "Fins and a kickboard" },
      experience: { value: "regular", from: "Regular" }, comfortableMetres: { value: 800, from: "About 800 m without stopping" },
    }, [reply], 25, [reply]);
    expect(facts).toMatchObject({ strokes: { value: ["freestyle", "breaststroke"] }, equipment: { value: ["fins", "kickboard"] }, experience: { value: "regular" }, comfortableMetres: { value: 800 } });
  });
});

describe("what they have and swim, from what they said", () => {
  it("is each item whatever verb they say they have it with, and each stroke whatever verb they say they swim it with", () => {
    for (const [words, item] of [
      ["I have fins", "fins"], ["I own fins", "fins"], ["I use fins", "fins"], ["I bring fins", "fins"], ["I swim with fins", "fins"], ["I train with fins", "fins"], ["I can use fins", "fins"], ["I can borrow fins", "fins"],
      ["I have access to fins", "fins"], ["I have got fins", "fins"], ["I've got fins", "fins"], ["We have fins", "fins"], ["I also have fins", "fins"], ["I only have fins", "fins"], ["I do have fins", "fins"], ["My equipment is fins", "fins"],
      ["My gear includes fins", "fins"], ["My kit is fins", "fins"], ["only fins", "fins"],
    ] as const) expect(equipment(words, item), words).toEqual([item]);
    for (const words of ["I got fins", "I buy fins", "I sell fins", "I need fins", "I want fins", "I wear fins", "I lost fins"]) expect(equipment(words, "fins"), words).toBeUndefined();
    for (const [words, value] of [
      ["I swim freestyle", "freestyle"], ["I do freestyle", "freestyle"], ["I know freestyle", "freestyle"], ["I can swim freestyle", "freestyle"], ["I can do freestyle", "freestyle"], ["I practise freestyle", "freestyle"], ["I practice freestyle", "freestyle"],
      ["I train freestyle", "freestyle"], ["We swim freestyle", "freestyle"], ["I also swim freestyle", "freestyle"], ["I only swim freestyle", "freestyle"], ["I mostly swim freestyle", "freestyle"], ["I mainly swim freestyle", "freestyle"],
      ["I usually swim freestyle", "freestyle"], ["My stroke is freestyle", "freestyle"], ["My strokes are freestyle", "freestyle"], ["only freestyle", "freestyle"],
    ] as const) expect(stroke(words, value), words).toEqual([value]);
    for (const words of ["I hate freestyle", "I teach freestyle", "I watch freestyle", "I learned freestyle"]) expect(stroke(words, "freestyle"), words).toBeUndefined();
  });

  it("is each item whatever quantifier or article it is listed with: a, an, the, my, some, both, a pair of, a set of, mostly, mainly, also, a bit of, a little, occasionally, just, only", () => {
    for (const quantifier of ["a", "an", "the", "my", "some", "both", "a pair of", "a set of", "pairs of", "mostly", "mainly", "also", "a bit of", "a little", "occasionally", "just", "only"]) {
      expect(equipment(`I have ${quantifier} fins`, "fins"), quantifier).toEqual(["fins"]);
      expect(stroke(`I swim ${quantifier} butterfly`, "butterfly"), quantifier).toEqual(["butterfly"]);
    }
    expect(equipment("I have a lot of fins", "fins")).toBeUndefined();
  });

  it("is each item whatever name it goes by, whole, in the plural or the singular: and not a name of another item", () => {
    for (const [words, item] of [
      ["I have a kickboard", "kickboard"], ["I have a kick board", "kickboard"], ["I have kickboards", "kickboard"], ["I have a pull buoy", "pull_buoy"], ["I have a pull-buoy", "pull_buoy"], ["I have a pullbuoy", "pull_buoy"], ["I have a buoy", "pull_buoy"],
      ["I have pull buoys", "pull_buoy"], ["I have fins", "fins"], ["I have a fin", "fins"], ["I have flippers", "fins"], ["I have a flipper", "fins"], ["I have paddles", "paddles"], ["I have a paddle", "paddles"], ["I have a snorkel", "snorkel"], ["I have snorkels", "snorkel"],
    ] as const) expect(equipment(words, item), `${words} / ${item}`).toEqual([item]);
    expect(equipment("I have a kickboard", "fins")).toBeUndefined();
    expect(equipment("I have a pull buoy", "kickboard")).toBeUndefined();
    for (const [words, value] of [["I swim freestyle", "freestyle"], ["I swim front crawl", "freestyle"], ["I swim backstroke", "backstroke"], ["I swim back stroke", "backstroke"], ["I swim back crawl", "backstroke"], ["I swim breaststroke", "breaststroke"], ["I swim breast stroke", "breaststroke"], ["I swim butterfly", "butterfly"]] as const) {
      expect(stroke(words, value), words).toEqual([value]);
    }
    expect(stroke("I swim front crawl", "backstroke")).toBeUndefined();
  });

  it("is each item a clause of what they have lists whole, a pair or a set of it, and in the plural or the singular", () => {
    for (const [words, item] of [
      ["I have fins", "fins"], ["I have fins and paddles", "paddles"], ["I have fins and paddles", "fins"], ["I have a pull buoy and a kickboard", "pull_buoy"], ["I have a pull buoy and a kickboard", "kickboard"], ["I own a pair of fins", "fins"],
      ["I've got a snorkel", "snorkel"], ["only fins", "fins"], ["My kit is fins and paddles", "paddles"], ["I only have a pull buoy", "pull_buoy"], ["I use a kick board", "kickboard"], ["I bring my paddle and fins", "fins"], ["I have flippers", "fins"],
      ["I have fins, paddles and a kickboard", "paddles"],
    ] as const) expect(equipment(words, item), `${words} / ${item}`).toEqual([item]);
    expect(equipment("I have a kickboard", "kickboard")).toEqual(["kickboard"]);
    expect(equipment("I have kickboards", "kickboard")).toEqual(["kickboard"]);
    expect(equipment("I have fins and paddles", "fins")).toEqual(["fins"]);
  });

  it("is what they have in the clause that says it, and not what a clause beside it says they lack: varying only the negation", () => {
    const words = "I can do 300 m straight. I don't have fins, only a pull buoy and a kickboard. I swim freestyle and some breaststroke.";
    expect(equipment(words, "pull_buoy")).toEqual(["pull_buoy"]);
    expect(equipment(words, "kickboard")).toEqual(["kickboard"]);
    expect(equipment(words, "fins")).toBeUndefined();
    expect(equipment("I use paddles but not fins", "paddles")).toEqual(["paddles"]);
    expect(equipment("I use paddles but not fins", "fins")).toBeUndefined();
    expect(equipment("No snorkel. I have fins.", "fins")).toEqual(["fins"]);
    expect(equipment("No snorkel. I have fins.", "snorkel")).toBeUndefined();
    expect(equipment("I have no fins and I use paddles", "paddles")).toEqual(["paddles"]);
    expect(equipment("I haven't got fins. I do use a pull buoy", "pull_buoy")).toEqual(["pull_buoy"]);
    expect(equipment("I have fins, and a kickboard", "kickboard")).toEqual(["kickboard"]);
  });

  it("is not an item they lack, cannot use, avoid, wish for, lost, used to have, hate, are asked about, or may get: a clause that says anything but that they have it says nothing of it", () => {
    for (const [words, item] of [
      ["I can't use paddles, my shoulder", "paddles"], ["I avoid paddles because of my shoulder", "paddles"], ["I own neither fins nor paddles", "fins"], ["I own neither fins nor paddles", "paddles"], ["I have no kickboard, fins or pull buoy", "fins"],
      ["I have no kickboard, fins or pull buoy", "pull_buoy"], ["my pool doesn't allow fins", "fins"], ["fins are banned at my pool", "fins"], ["I haven\u2019t got fins", "fins"], ["Paddles aren't allowed", "paddles"], ["I cannot use fins", "fins"],
      ["I do not have fins", "fins"], ["I swim without fins", "fins"], ["I lack fins", "fins"], ["I never use fins", "fins"], ["No fins", "fins"], ["I have no fins", "fins"], ["I have a pull buoy and no fins", "fins"], ["I have a pull buoy and no fins", "pull_buoy"],
      ["I wish I had fins", "fins"], ["I'm thinking of buying fins", "fins"], ["I'd like to get paddles", "paddles"], ["I used to have fins", "fins"], ["I lost my fins", "fins"], ["my fins broke", "fins"], ["I lent my fins to a friend", "fins"],
      ["Should I buy fins?", "fins"], ["I hate fins", "fins"], ["I might get fins", "fins"], ["I like griffins", "fins"], ["I like buoyancy aids", "pull_buoy"], ["buoyancy", "pull_buoy"], ["I have fins removed", "fins"], ["I have access to the fins", "snorkel"],
      ["Fins are what I own", "fins"], ["I have a broken pair of fins", "fins"],
    ] as const) expect(equipment(words, item), `${words} / ${item}`).toBeUndefined();
  });

  it("is each stroke a clause of what they swim lists whole, and not one they cannot, hate, used to, wish to learn or do not do", () => {
    for (const [words, value] of [
      ["I swim freestyle", "freestyle"], ["I swim freestyle and some breaststroke", "breaststroke"], ["I mostly swim front crawl", "freestyle"], ["I can swim freestyle, backstroke and breaststroke", "backstroke"],
      ["only freestyle", "freestyle"], ["I do mostly freestyle", "freestyle"], ["I only do back crawl", "backstroke"], ["My strokes are freestyle and butterfly", "butterfly"],
    ] as const) expect(stroke(words, value), `${words} / ${value}`).toEqual([value]);
    for (const [words, value] of [
      ["I can't swim butterfly", "butterfly"], ["I only do back crawl", "freestyle"], ["I'd like to learn butterfly", "butterfly"], ["I hate butterfly", "butterfly"], ["I used to swim butterfly", "butterfly"],
      ["I wish I could swim butterfly", "butterfly"], ["I don't swim butterfly", "butterfly"], ["I swim freestyle but not butterfly", "butterfly"], ["Do you swim butterfly?", "butterfly"],
    ] as const) expect(stroke(words, value), `${words} / ${value}`).toBeUndefined();
    expect(stroke("I swim freestyle but not butterfly", "freestyle")).toEqual(["freestyle"]);
  });

  it("is a level a clause says and says only, in the present and of themselves", () => {
    for (const [words, value] of [
      ["I'm a beginner", "beginner"], ["I am a beginner swimmer", "beginner"], ["I'm new to swimming", "beginner"], ["I'm learning to swim", "beginner"], ["I am returning to swimming after a break", "returning"],
      ["I'm coming back to swimming", "returning"], ["I'm a regular swimmer", "regular"], ["I swim regularly", "regular"], ["I'm a recreational swimmer", "regular"], ["I'm a trained swimmer", "trained"],
      ["I'm a competitive swimmer", "trained"], ["I swim with a masters team", "trained"], ["I'm in a masters group", "trained"], ["I swim in the swim team", "trained"],
    ] as const) expect(level(words, value), `${words} / ${value}`).toBe(value);
    for (const [words, value] of [
      ["I'm not a regular swimmer", "regular"], ["I did a masters degree", "trained"], ["I am returning from a knee injury", "returning"], ["I was a competitive swimmer as a kid", "trained"], ["I want to join a masters team", "trained"],
      ["I used to be on the swim team", "trained"], ["I'm a trained swimmer in theory", "trained"], ["I'm no beginner", "beginner"], ["Am I a beginner?", "beginner"],
    ] as const) expect(level(words, value), `${words} / ${value}`).toBeUndefined();
    expect(level("I'm a trained swimmer and I swim with a masters group.", "trained")).toBe("trained");
    expect(level("I'm a beginner", "trained")).toBeUndefined();
  });

  it("is each of a list of items once, and not an empty list, an item the module does not know, or one the quote does not name", () => {
    const both = verifiedFacts({ strokes: { value: ["freestyle", "freestyle"], from: "I swim freestyle and freestyle drills" }, equipment: { value: ["paddles", "paddles"], from: "I have paddles and fins" } }, ["I swim freestyle and freestyle drills", "I have paddles and fins"], 25);
    expect(both.strokes?.value).toEqual(["freestyle"]);
    expect(both.equipment?.value).toEqual(["paddles"]);
    expect(verifiedFacts({ strokes: { value: [], from: "I swim freestyle" }, equipment: { value: [], from: "I have fins" } }, ["I swim freestyle", "I have fins"], 25)).toEqual({});
    expect(verifiedFacts({ equipment: { value: ["gloves" as never], from: "I have gloves" } }, ["I have gloves"], 25)).toEqual({});
    expect(verifiedFacts({ strokes: { value: ["sidestroke" as never], from: "I swim sidestroke" } }, ["I swim sidestroke"], 25)).toEqual({});
    expect(verifiedFacts({ experience: { value: "elite" as never, from: "I'm a beginner" } }, ["I'm a beginner"], 25)).toEqual({});
    // The sentence names fins, and the quote of it does not.
    expect(verifiedFacts({ equipment: { value: ["fins"], from: "I have paddles" } }, ["I have paddles and fins"], 25).equipment).toBeUndefined();
    expect(verifiedFacts({ equipment: { value: ["fins"], from: "I have paddles and fins" } }, ["I have paddles and fins"], 25).equipment?.value).toEqual(["fins"]);
    // A quote that ends inside a word of their sentence is not their words as quoted.
    expect(verifiedFacts({ equipment: { value: ["fins"], from: "I have fins" } }, ["I have finsy swim fins."], 25).equipment).toBeUndefined();
    expect(verifiedFacts({}, ["I have fins"], 25)).toEqual({});
  });

  it("is each clause read apart from the one beside it, however they are joined: what one says of what they lack does not reach what the other says they have", () => {
    for (const text of [
      "I don't have fins, only paddles", "I don't have fins, but I have paddles", "I don't have fins, I have paddles", "I don't have fins. Also I have paddles", "I don't have fins. Plus I have paddles", "I don't have fins. And I have paddles",
      "I don't have fins but I have paddles", "I don't have fins though I have paddles", "I don't have fins although I have paddles", "I don't have fins however I have paddles", "I don't have fins while I have paddles",
      "I don't have fins because I have paddles", "I don't have fins since I have paddles", "I don't have fins and I have paddles",
    ]) {
      expect(equipment(text, "paddles"), text).toEqual(["paddles"]);
      expect(equipment(text, "fins"), `${text} / fins`).toBeUndefined();
    }
    expect(equipment("I have no fins, I'm a beginner", "fins")).toBeUndefined();
    expect(level("I have no fins, I'm a beginner", "beginner")).toBe("beginner");
    expect(level("I have no fins and I'm a beginner", "beginner")).toBe("beginner");
    expect(level("I have no fins, i am a beginner", "beginner")).toBe("beginner");
    // No joiner: one clause, and the word of saying no is in it.
    expect(equipment("I don't have fins paddles", "paddles")).toBeUndefined();
    expect(distance("I swim 400 m without stopping, I do 200 m", 400)).toBe(400);
    expect(distance("I swim 400 m without stopping; I do 200 m", 400)).toBe(400);
    expect(distance("I swim 400 m without stopping! I do 200 m", 400)).toBe(400);
    // A question says nothing of what they swim.
    expect(distance("I swim 400 m without stopping? I do 200 m", 400)).toBeUndefined();
  });

  it("is a statement of what they have whatever opens its second clause: a word that joins it to the first is dropped, and a word that opens it is the clause's own", () => {
    for (const lead of ["but", "though", "although", "however", "while", "because", "since", "and", "also", "plus"]) {
      expect(equipment(`I have no fins. ${lead[0]!.toUpperCase()}${lead.slice(1)} only paddles`, "paddles"), lead).toEqual(["paddles"]);
    }
    expect(equipment("I have no fins. Only paddles", "paddles")).toEqual(["paddles"]);
    expect(equipment("I have no fins. Because of the pool paddles", "paddles")).toBeUndefined();
  });

  it("is a level said in each of the ways the form holds, whole, and not in a way it does not", () => {
    for (const [words, value] of [
      ["I'm a beginner at swimming", "beginner"], ["I am new to swimming", "beginner"], ["I'm returning to swimming", "returning"], ["I'm getting back into swimming", "returning"], ["I am coming back to swimming after a long break", "returning"],
      ["I'm a recreational swimmer", "regular"], ["I am a regular swimmer", "regular"], ["I'm a trained swimmer", "trained"], ["I am a competitive swimmer", "trained"],
      ["I'm in a masters team", "trained"], ["I'm on the masters squad", "trained"], ["I am in a swim club", "trained"], ["I'm in the swim group", "trained"], ["I swim with the masters club", "trained"], ["I swim in a swim squad", "trained"],
    ] as const) expect(level(words, value), `${words} / ${value}`).toBe(value);
    for (const [words, value] of [
      ["I'm a beginner who swims every day", "beginner"], ["I'm an elite swimmer", "trained"], ["I'm a masters swimmer", "trained"],
      ["I'm a regular", "regular"], ["I swim occasionally", "regular"], ["I'm in a club", "trained"],
    ] as const) expect(level(words, value), `${words} / ${value}`).toBeUndefined();
  });

  it("is each item of a claim held on its own: one that does not stand takes the whole claim with it", () => {
    const words = "I have fins and a kickboard. I don't have paddles.";
    expect(verifiedFacts({ equipment: { value: ["fins", "kickboard"], from: words } }, [words], 25).equipment?.value).toEqual(["fins", "kickboard"]);
    expect(verifiedFacts({ equipment: { value: ["fins", "paddles"], from: words } }, [words], 25).equipment).toBeUndefined();
  });

  it("is a stroke listed after how much of it they swim, with nothing else said: mostly, mainly and usually", () => {
    for (const adverb of ["mostly", "mainly", "usually", "Mostly"]) {
      expect(stroke(`${adverb} freestyle and some breaststroke`, "breaststroke"), adverb).toEqual(["breaststroke"]);
      expect(stroke(`${adverb} freestyle and some breaststroke.`, "freestyle"), adverb).toEqual(["freestyle"]);
    }
    for (const words of ["mostly not freestyle", "mostly freestyle in the past", "sometimes freestyle", "rarely freestyle", "mostly I hate freestyle"]) expect(stroke(words, "freestyle"), words).toBeUndefined();
  });

  it("is every stroke of a claim held to their words: a stroke the quote does not name takes the whole claim with it", () => {
    expect(verifiedFacts({ strokes: { value: ["freestyle", "butterfly"], from: "I swim freestyle" } }, ["I swim freestyle and butterfly"], 25).strokes).toBeUndefined();
    expect(verifiedFacts({ strokes: { value: ["freestyle", "butterfly"], from: "I swim freestyle and butterfly" } }, ["I swim freestyle and butterfly"], 25).strokes?.value).toEqual(["freestyle", "butterfly"]);
  });
});

describe("how the clauses of what they said are read", () => {
  it("says nothing of what they have in a clause that holds a word of saying no, wherever it stands in it: varying only the word", () => {
    for (const word of ["no", "not", "never", "without", "neither", "nor", "none", "except", "lack", "lacks", "avoid", "avoids", "avoiding", "banned", "unable", "cannot"]) {
      const words = `I have fins and paddles ${word} a kickboard`;
      expect(equipment(words, "fins"), words).toBeUndefined();
    }
    expect(equipment("I have fins and paddles with a kickboard", "fins")).toEqual(["fins"]);
    for (const apostrophe of ["'", "\u2019"]) expect(equipment(`I have fins and paddles that aren${apostrophe}t new`, "fins"), apostrophe).toBeUndefined();
    expect(equipment("I have fins and paddles that are new", "fins")).toEqual(["fins"]);
    // A word that holds one of them inside it is not one.
    expect(equipment("I have fins and know how to use paddles", "fins")).toEqual(["fins"]);
    expect(equipment("I have fins and a piano", "fins")).toEqual(["fins"]);
    expect(equipment("I have fins and a nose clip", "fins")).toEqual(["fins"]);
  });

  it("is cut where a sentence ends, however it ends, and where one turns on the next: what one clause says of what they lack does not reach the next", () => {
    for (const stop of [".", ";", "!", "?"]) expect(equipment(`No fins${stop} I have paddles`, "paddles"), stop).toEqual(["paddles"]);
    expect(equipment("No fins\nI have paddles", "paddles")).toEqual(["paddles"]);
    expect(equipment("No fins\r\nI have paddles", "paddles")).toEqual(["paddles"]);
    expect(equipment("I have paddles, I'm not sure about fins", "paddles")).toEqual(["paddles"]);
    expect(equipment("I have paddles and I'm not sure about fins", "paddles")).toEqual(["paddles"]);
    expect(equipment("I use paddles, but not fins", "paddles")).toEqual(["paddles"]);
    for (const word of ["though", "although", "however", "while", "because", "since"]) expect(distance(`I swim 400 m without stopping ${word} it tires me`, 400), word).toBe(400);
    expect(distance("I swim 400 m without stopping and I'm not fast", 400)).toBe(400);
    expect(distance("I swim 1.5 km without stopping", 1500)).toBe(1500);
    expect(equipment("I have fins .", "fins")).toEqual(["fins"]);
    expect(equipment("I have fins !", "fins")).toEqual(["fins"]);
  });

  it("is the clause the quote is in that is read, and no other: not one before it, not one after it, and each place the quote stands", () => {
    expect(verifiedFacts({ equipment: { value: ["paddles"], from: "buy paddles" } }, ["I have paddles. Should I buy paddles?"], 25).equipment).toBeUndefined();
    expect(verifiedFacts({ equipment: { value: ["paddles"], from: "buy paddles" } }, ["Should I buy paddles? I have paddles."], 25).equipment).toBeUndefined();
    expect(distance("400 m", 400, { texts: ["I swam 2400 m yesterday. I can swim 400 m without stopping."] })).toBe(400);
    expect(distance("without stopping", 400, { texts: ["I can swim 400 m without stopping"] })).toBeUndefined();
  });

  it("is a list of items joined by a comma, an and, an ampersand or a plus, and not by an or, which has them have one or the other", () => {
    for (const joiner of [",", " and", " &", " +", ", and"]) expect(equipment(`I have fins${joiner} paddles`, "paddles"), joiner).toEqual(["paddles"]);
    expect(equipment("I have fins or paddles", "paddles")).toBeUndefined();
    expect(equipment("I have fins or paddles", "fins")).toBeUndefined();
    expect(stroke("I swim freestyle or butterfly", "butterfly")).toBeUndefined();
  });

  it("is a name only when it stands whole in the quote: not inside a longer word", () => {
    expect(verifiedFacts({ equipment: { value: ["fins"], from: "I have griffins" } }, ["I have griffins and fins"], 25).equipment).toBeUndefined();
    expect(verifiedFacts({ equipment: { value: ["fins"], from: "I have finsy" } }, ["I have finsy and fins"], 25).equipment).toBeUndefined();
  });

  it("is a level only when its clause says that and nothing else, before it or after it", () => {
    for (const [words, value] of [["I'm a beginner", "beginner"], ["I'm returning to swimming", "returning"], ["I'm a regular swimmer", "regular"], ["I'm a trained swimmer", "trained"], ["I swim with a masters team", "trained"]] as const) {
      const said = (text: string) => verifiedFacts({ experience: { value, from: words } }, [text], 25).experience?.value;
      expect(said(words), words).toBe(value);
      expect(said(`Honestly ${words}`), `before / ${words}`).toBeUndefined();
      expect(said(`${words}, hoping to improve`), `after / ${words}`).toBeUndefined();
    }
    expect(level("I'm a beginner, mostly freestyle", "beginner")).toBeUndefined();
    for (const noun of ["team", "group", "club", "squad"]) expect(level(`I swim with a masters ${noun}`, "trained"), noun).toBe("trained");
  });

  it("is a field's name carried to what it holds, however it is named and whether it holds a list or one value", () => {
    const fields = [{ continuousDistance: ["400 m"] }, { "non-stop distance": "300 m" }, { continuousSwimDistance: "200 m" }];
    const expected = ["continuous distance: 400 m", "non-stop distance: 300 m", "continuous swim distance: 200 m"];
    fields.forEach((data, index) => {
      const texts = statedTexts(ledger({ data }), TODAY);
      expect(texts).toEqual([expected[index]]);
      const value = [400, 300, 200][index]!;
      expect(distance(`${value} m`, value, { texts }), `${value}`).toBe(value);
    });
    expect(distance("400 m", 400, { texts: ["hoping for continuous distance: 400 m"] })).toBeUndefined();
  });

  it("reads each unit by each of its names, and a unit only when it is a whole word: and rounds as the module counts", () => {
    expect(metresIn("1.5 kilometres, 1.5 kilometers, 1.5 km", 25)).toEqual([1500, 1500, 1500]);
    expect(metresIn("400 meters, 400 metres, 400m, 400 m", 25)).toEqual([400, 400, 400, 400]);
    expect(metresIn("100 yds, 100 yd, 100 yards", 22.86)).toEqual([92, 92, 92]);
    expect(metresIn("5 minutes at 4 mph", 25)).toEqual([]);
    expect(metresIn("1.001 km", 25)).toEqual([1001]);
    expect(metresIn("4.03 km", 25)).toEqual([4030]);
    expect(metresIn("400.4 m", 25)).toEqual([400]);
    expect(metresIn("400.6 m", 25)).toEqual([401]);
    expect(metresIn("4.4 lengths", 22.5)).toEqual([99]);
    expect(metresIn("0 yd", 25)).toEqual([0]);
    expect(metresIn("1 kilometre, 1 kilometer, 400 metre, 400 meter, 1 yard", 25)).toEqual([1000, 1000, 400, 400, 1]);
    expect(metresIn("400 lengths", 0)).toEqual([]);
  });
});

describe("what a sentence leaves out is not read as what they said", () => {
  it("is not the statement that follows an abbreviation's full stop: the part before it, a negation, a wish or a bound, is the sentence's own", () => {
    for (const words of ["I can't swim approx. 400 m without stopping", "I don't swim approx. 400 m without stopping", "I used to swim approx. 400 m without stopping", "My goal: swim approx. 400 m without stopping", "I swim min. 400 m without stopping"]) {
      expect(distance(words, 400), words).toBeUndefined();
    }
    expect(distance("I swim approx 400 m without stopping", 400)).toBe(400);
  });

  it("is not the statement that follows a lead-in: a condition, a place, a time or a no before it is the statement's own, varying only that the lead-in is a statement of theirs", () => {
    for (const lead of ["If I'm well rested,", "With a pull buoy,", "On a good day,", "Not any more,", "Next year,", "When the pool is quiet,", "Unless it's crowded,"]) {
      expect(distance(`${lead} I can swim 400 m without stopping`, 400), lead).toBeUndefined();
      expect(equipment(`${lead} I use fins`, "fins"), lead).toBeUndefined();
      expect(stroke(`${lead} I swim butterfly`, "butterfly"), lead).toBeUndefined();
      expect(level(`${lead} I'm a competitive swimmer`, "trained"), lead).toBeUndefined();
    }
    for (const lead of ["I'm fit,", "My shoulder is fine,", "I train a lot,"]) {
      expect(distance(`${lead} I can swim 400 m without stopping`, 400), lead).toBe(400);
      expect(equipment(`${lead} I use fins`, "fins"), lead).toEqual(["fins"]);
    }
    expect(distance("I can swim 400 m without stopping", 400)).toBe(400);
  });

  it("is not the statement that follows a connective that is not a whole statement: the part before it, as though, but, is the sentence's own", () => {
    for (const words of ["It feels as though I can swim 400 m without stopping", "I cannot but swim 400 m without stopping", "I can't help but swim 400 m without stopping"]) expect(distance(words, 400), words).toBeUndefined();
  });

  it("is not a question: what is asked is not what is said, whatever it asks", () => {
    for (const words of ["I can swim 400 m without stopping?", "400 m non-stop? I wish!", "400 m without stopping? Not a chance."]) expect(distance(words, 400), words).toBeUndefined();
    expect(equipment("I use fins?", "fins")).toBeUndefined();
    expect(equipment("only fins?", "fins")).toBeUndefined();
    expect(level("I swim regularly?", "regular")).toBeUndefined();
  });

  it("is a reply's distance only as a clause that says one go, or as a sentence that says only the distance: what the reply says after it, in the same sentence, takes it back", () => {
    const answer = (reply: string, value = 400) => distance(reply, value, { texts: [], answers: [reply] });
    for (const tail of [", with breaks", ", stopping every 100", ", then a rest", ", before my injury", ", years ago", ", but not any more", ", hopefully", "? I wish.", ", but only with a pull buoy", ", freestyle mostly"]) {
      expect(answer(`400 m${tail}`), tail).toBeUndefined();
    }
    for (const reply of ["400 m.", "400 m. Freestyle mostly.", "400 m\nFreestyle mostly", "About 400 m without stopping, freestyle mostly.", "400 m non stop, freestyle", "I think 400 m", "400 m without stopping at an easy pace, but I get tired"]) expect(answer(reply), reply).toBe(400);
    for (const words of ["400 m non stop", "400 m continuously", "400 m unbroken", "300 m straight", "I can do 400 m nonstop", "200 m without stops"]) {
      const value = Number(/\d+/.exec(words)![0]);
      expect(distance(words, value, { texts: [], answers: [words] }), words).toBe(value);
    }
  });

  it("is not a distance when something else they said gives another for it: a later figure, another field, another answer; and not when it is another sport's", () => {
    expect(distance("I can swim 400 m without stopping.", 400, { texts: ["I can swim 400 m without stopping.", "Update: after my knee surgery I can only swim 50 m without stopping."] })).toBeUndefined();
    expect(distance("I can swim 400 m without stopping.", 400, { texts: ["I can swim 400 m without stopping.", "I can swim 1.5 km non-stop on a good day."] })).toBeUndefined();
    expect(distance("I can swim 400 m without stopping.", 400, { texts: ["I can swim 400 m without stopping.", "Some days I swim 1500 m with rests."] })).toBe(400);
    expect(distance("I can swim 400 m without stopping.", 400, { texts: ["I can swim 400 m without stopping.", "I can run 5 km without stopping."] })).toBe(400);
    expect(distance("I can swim 400 m without stopping.", 400, { texts: ["I can swim 400 m without stopping.", "I swim 16 lengths without stopping."] })).toBe(400);
    expect(distance("400 m", 400, { texts: ["continuous distance: 400 m"], answers: ["400 m", "300 m"] })).toBeUndefined();
    expect(distance("300 m", 300, { texts: [], answers: ["400 m", "300 m"] })).toBeUndefined();
    expect(distance("400 m", 400, { texts: [], answers: ["400 m", "I ran 5 km"] })).toBe(400);
  });

  it("is a plain list up to the item asked after: an aside inside a list hands its item to no one, and a trailing comma and an and is no aside", () => {
    expect(equipment("I have fins and, if the pool allows, paddles", "paddles")).toBeUndefined();
    expect(equipment("I have fins and, if the pool allows, paddles", "fins")).toEqual(["fins"]);
    expect(stroke("I swim freestyle and, in my dreams, butterfly", "butterfly")).toBeUndefined();
    expect(equipment("I have fins, and a kickboard", "kickboard")).toEqual(["kickboard"]);
    expect(equipment("I have a wetsuit, fins and paddles", "paddles")).toEqual(["paddles"]);
  });

  it("is a return after a short thing, and not after a condition: the future, or what has not happened", () => {
    for (const words of ["I'm returning to swimming after I get the all clear", "I'm returning to swimming after my doctor says I can", "I'm returning to swimming after the pool reopens next month"]) expect(level(words, "returning"), words).toBeUndefined();
    for (const words of ["I'm returning to swimming after a break", "I'm returning to swimming after my knee surgery", "I'm returning to swimming after a long break"]) expect(level(words, "returning"), words).toBe("returning");
  });

  it("is a sentence that ends before a capital or an i, and not before another word: a text of lower case reads as one sentence", () => {
    expect(equipment("no fins. i have paddles", "paddles")).toEqual(["paddles"]);
    expect(equipment("No fins. only paddles", "paddles")).toBeUndefined();
  });

  it("does not read a text longer than the most that is read, and reads one under it once however often the quote is in it", () => {
    expect(equipment("I have fins", "fins")).toEqual(["fins"]);
    expect(verifiedFacts({ equipment: { value: ["fins"], from: "I have fins" } }, ["I have fins. ".repeat(2000)], 25).equipment).toBeUndefined();
    expect(verifiedFacts({ equipment: { value: ["fins"], from: "I have fins" } }, ["I have fins. ".repeat(1000)], 25).equipment?.value).toEqual(["fins"]);
    expect(metresIn(`${"1".repeat(20_000)} m`, 25).every((figure) => figure < 1e9)).toBe(true);
  });

  it("does not read a text whose lower case is longer than it is, since where its sentences end is then not where its clauses are", () => {
    const fins = (text: string) => verifiedFacts({ equipment: { value: ["fins"], from: "I have fins" } }, [text], 25).equipment?.value;
    expect(fins("I am here. I have fins")).toEqual(["fins"]);
    expect(fins("\u0130 am here. I have fins")).toBeUndefined();
  });

  it("is a full stop that ends a sentence only when a space and a capital or an i follow it", () => {
    expect(equipment("No fins.I have paddles", "paddles")).toBeUndefined();
    expect(equipment("No fins. I have paddles", "paddles")).toEqual(["paddles"]);
  });

  it("is a plain piece of two words before the item asked after, and a return after a break of three words", () => {
    expect(equipment("I have a pull buoy and fins", "fins")).toEqual(["fins"]);
    expect(level("I'm returning to swimming after a break from work", "returning")).toBe("returning");
  });

  it("is not a distance when what contradicts it is only in a reply: the athlete answered otherwise after", () => {
    expect(distance("I can swim 400 m without stopping.", 400, { texts: ["I can swim 400 m without stopping."], answers: ["I swim 50 m without stopping"] })).toBeUndefined();
    expect(distance("I can swim 400 m without stopping.", 400, { texts: ["I can swim 400 m without stopping."], answers: ["After my knee surgery I can only swim 50 m without stopping"] })).toBeUndefined();
  });

  it("is a clause that follows a statement of theirs, however it opens: I, we, my, and a lead word before it", () => {
    for (const lead of ["I'm fit,", "We train a lot,", "My shoulder is fine,"]) expect(distance(`${lead} I can swim 400 m without stopping`, 400), lead).toBe(400);
    expect(equipment("But I don't have fins, I have paddles", "paddles")).toEqual(["paddles"]);
    // The quote is in the second clause, and the first lists the same thing: only the clause the quote is in is read.
    expect(verifiedFacts({ equipment: { value: ["fins"], from: "buy fins" } }, ["I have fins and I wonder whether to buy fins"], 25).equipment).toBeUndefined();
    expect(verifiedFacts({ equipment: { value: ["fins"], from: "buy fins" } }, ["I wonder whether to buy fins and I have fins"], 25).equipment).toBeUndefined();
  });

  it("is a plain piece with a hyphen, and a return after an, the or a, and not after nothing", () => {
    expect(equipment("I have a pull-buoy and fins", "fins")).toEqual(["fins"]);
    for (const words of ["I'm returning to swimming after an injury", "I'm returning to swimming after the summer", "I'm returning to swimming after a break", "I'm returning to swimming after my surgery"]) expect(level(words, "returning"), words).toBe("returning");
    expect(level("I'm returning to swimming after a", "returning")).toBeUndefined();
  });

  it("is a reply's distance only when the reply says it as the answer: not as a wish, not with more said after it, not with another distance in it, and not with a clause of theirs that takes it back", () => {
    const answer = (reply: string, value = 400) => distance(reply, value, { texts: [], answers: [reply] });
    expect(answer("I wish I could swim 400 m without stopping")).toBeUndefined();
    expect(answer("About 400 m without stopping on a good day")).toBeUndefined();
    expect(answer("400 m. I ran 5 km yesterday")).toBeUndefined();
    for (const tail of [", I wish", ", I used to", ", I think I could once"]) expect(answer(`400 m${tail}`), tail).toBeUndefined();
    for (const tail of [", I think", " I think", ", I guess"]) expect(answer(`400 m${tail}`), tail).toBe(400);
    expect(answer("400 m,I think")).toBeUndefined();
    expect(answer("I can do 400 m without stopping, freestyle mostly")).toBe(400);
    expect(answer("about 400 m or so without stopping")).toBe(400);
  });
});
