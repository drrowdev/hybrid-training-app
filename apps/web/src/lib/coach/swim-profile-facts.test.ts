import { describe, expect, it } from "vitest";
import type { SwimProfile } from "../settings/swim-profile";
import { planMovedOf, poolToPlanFor, statedPoolOf } from "./swim-facts";
import { COMFORTABLE_QUESTION, EQUIPMENT_QUESTION, LEVEL_QUESTION, STROKES_QUESTION } from "./swim-questions";
import { effectivePool, profileFactsOf, statedPoolFromProfile, swimFactsBrief, swimProfileOfExport } from "./swim-profile-facts";
import { swimFactsOfPlan, swimFactsWritesOf, verifySwimFacts } from "./swim-facts-tell";
import { swimFactsChangeOfTell, type SwimFactsTell, type Tell } from "./tell";
import { withProfileFacts, type SwimFacts } from "./swim-choice";

const ON = "2027-01-05";
const KEPT: SwimProfile = {
  version: 1, pool: { numerator: 25, denominator: 1, unit: "m", on: ON }, strokes: { value: ["freestyle"], on: ON }, equipment: { value: ["fins"], on: ON },
  experience: { value: "regular", on: ON }, comfortableMetres: { value: 400, on: ON },
};
const exportOf = (swim: unknown) => ({ exported_at: "2027-01-17T10:00:00Z", profile: { timezone: "UTC", swim_profile: swim } });

describe("what the coach reads of how they swim from their profile", () => {
  it("is what the profile row holds, and nothing where it holds none or the database has no column for it", () => {
    expect(swimProfileOfExport(exportOf(KEPT))).toEqual(KEPT);
    expect(swimProfileOfExport(exportOf(null))).toBeNull();
    expect(swimProfileOfExport({ profile: { timezone: "UTC" } })).toBeNull();
    expect(swimProfileOfExport({})).toBeNull();
    // A fact that cannot be read is unknown, and the rest stand.
    expect(swimProfileOfExport(exportOf({ ...KEPT, equipment: { value: ["jetpack"], on: ON } }))).toEqual({ ...KEPT, equipment: undefined });
  });

  it("gives the pool the later of what they gave the profile and what they told the coach, the profile when it is the same day, and the earlier one when the later one has not come", () => {
    const intake = (lengthM: number, reportedOn: string, from?: string) => ({ swimming: { pool: { value: `${lengthM} m`, lengthM, provenance: "reported", reportedOn, ...(from ? { from } : {}) } } });
    const raw = exportOf(KEPT);
    expect(statedPoolOf(raw, intake(50, "2027-01-10"))).toMatchObject({ poolM: 50, from: "2027-01-10" });
    expect(statedPoolOf(raw, intake(50, "2027-01-02"))).toMatchObject({ poolM: 25, from: ON });
    expect(statedPoolOf(raw, intake(50, ON))).toMatchObject({ poolM: 25 });
    expect(statedPoolOf(exportOf(null), intake(50, "2027-01-02"))).toMatchObject({ poolM: 50 });
    expect(statedPoolOf(exportOf(null), {})).toBeNull();
    // A pool given for a day to come is not the pool they swim in until then.
    const later = [statedPoolFromProfile(KEPT), statedPoolOf(exportOf(null), intake(50, "2027-01-10", "2027-02-01"))];
    expect(effectivePool(later, "2027-01-17")).toMatchObject({ poolM: 25 });
    expect(effectivePool(later, "2027-02-01")).toMatchObject({ poolM: 50 });
    expect(poolToPlanFor(exportOf(KEPT), intake(50, "2027-01-10", "2027-02-01"))).toEqual({ poolM: 25, basis: "stated" });
    expect(poolToPlanFor(exportOf(null), intake(50, "2027-01-10", "2027-02-01"))).toBeNull();
  });

  it("says what it holds to the interpreter by name with the day it was given, and nothing for a fact never given", () => {
    expect(swimFactsBrief(KEPT)).toEqual({ strokes: { value: ["freestyle"], on: ON }, equipment: { value: ["fins"], on: ON }, experience: { value: "regular", on: ON }, comfortableMetres: { value: 400, on: ON } });
    expect(swimFactsBrief({ version: 1, pool: KEPT.pool! })).toBeNull();
    expect(swimFactsBrief(null)).toBeNull();
  });

  it("stands for a fact the plan is made from over their words, and leaves the words where the profile holds none", () => {
    const said: SwimFacts = {
      poolM: 25, strokes: { value: ["freestyle", "breaststroke"], basis: "stated", from: "x" }, equipment: { value: ["paddles"], basis: "stated", from: "x" }, experience: null, comfortableMetres: { value: 200, from: "x" },
    };
    expect(withProfileFacts(said, profileFactsOf(KEPT))).toEqual({
      poolM: 25, strokes: { value: ["freestyle"], basis: "profile" }, equipment: { value: ["fins"], basis: "profile" }, experience: { value: "regular", basis: "profile" }, comfortableMetres: { value: 400, basis: "profile" },
    });
    expect(withProfileFacts(said, profileFactsOf(null))).toEqual(said);
  });
});

describe("what they say of how they swim stands only where their words say it", () => {
  const tell = (over: Partial<SwimFactsTell>): SwimFactsTell => ({ kind: "swim-facts", ...over });
  const verify = (tells: Tell[], texts: string[], held: SwimProfile | null = null) => verifySwimFacts(tells, { texts, poolM: 25, held });

  it("keeps each detail their words say, adds the strokes and equipment they name to what is held, and sets the level and the distance as they said them", () => {
    const said = ["I swim freestyle and butterfly.", "I have paddles.", "I'm a trained swimmer.", "I can swim 800 m without stopping."];
    const read = tell({
      strokes: ["freestyle", "butterfly"], equipment: ["paddles"], experience: "trained", comfortableMetres: 800,
      from: { strokes: said[0]!, equipment: said[1]!, experience: said[2]!, comfortableMetres: said[3]! },
    });
    const { tells, unclear } = verify([read], said, KEPT);
    expect(unclear).toEqual([]);
    expect(tells).toEqual([{ kind: "swim-facts", strokes: ["freestyle", "butterfly"], equipment: ["fins", "paddles"], experience: "trained", comfortableMetres: 800, from: read.from }]);
    // Held out of the kit above: nothing is held, so only what they named is kept.
    expect(verify([read], said).tells[0]).toMatchObject({ equipment: ["paddles"], strokes: ["freestyle", "butterfly"] });
  });

  it("asks again for a detail the words do not say and keeps none of it: a quote that is not theirs, one that says what they wished or no quote at all", () => {
    const cases: [Partial<SwimFactsTell>, string[], string][] = [
      [{ equipment: ["fins"], from: { equipment: "I have fins." } }, ["I swim every week."], EQUIPMENT_QUESTION],
      [{ equipment: ["fins"], from: { equipment: "I would like fins." } }, ["I would like fins."], EQUIPMENT_QUESTION],
      [{ equipment: ["fins"] }, ["I have fins."], EQUIPMENT_QUESTION],
      [{ comfortableMetres: 1000, from: { comfortableMetres: "at least 1000 m" } }, ["at least 1000 m"], COMFORTABLE_QUESTION],
      [{ comfortableMetres: 1000, from: { comfortableMetres: "I swim 1000 m in sessions." } }, ["I swim 1000 m in sessions."], COMFORTABLE_QUESTION],
      [{ strokes: ["butterfly"], from: { strokes: "I used to swim butterfly." } }, ["I used to swim butterfly."], STROKES_QUESTION],
      [{ experience: "trained", from: { experience: "I'm not a trained swimmer." } }, ["I'm not a trained swimmer."], LEVEL_QUESTION],
    ];
    for (const [fact, texts, question] of cases) {
      const { tells, unclear } = verify([tell(fact)], texts);
      expect(tells, texts.join(" ")).toEqual([]);
      expect(unclear, texts.join(" ")).toEqual([question]);
    }
  });

  it("keeps what is said and asks for what is not, and leaves every other change as it was", () => {
    const note: Tell = { kind: "note", text: "x" };
    const read = tell({ strokes: ["freestyle"], equipment: ["fins"], from: { strokes: "I swim freestyle.", equipment: "I have fins and paddles." } });
    const { tells, unclear } = verify([note, read], ["I swim freestyle."]);
    expect(tells).toEqual([note, { kind: "swim-facts", strokes: ["freestyle"], from: { strokes: "I swim freestyle." } }]);
    expect(unclear).toEqual([EQUIPMENT_QUESTION]);
  });
});

describe("what a tell writes to the profile", () => {
  const TODAY = "2027-01-17";
  it("is the pool from the day they gave when it has come, the pool a day to come is held back, and how they swim is today's", () => {
    expect(swimFactsWritesOf([{ kind: "pool", lengthM: 25 }], TODAY)).toEqual([{ change: { pool: { numerator: 25, denominator: 1, unit: "m" } }, on: TODAY }]);
    expect(swimFactsWritesOf([{ kind: "pool", lengthM: 33.3, from: "2027-01-12" }], TODAY)).toEqual([{ change: { pool: { numerator: 333, denominator: 10, unit: "m" } }, on: "2027-01-12" }]);
    expect(swimFactsWritesOf([{ kind: "pool", lengthM: 50, from: "2027-02-01" }], TODAY)).toEqual([]);
    expect(swimFactsWritesOf([{ kind: "swim-facts", equipment: [], experience: "regular" }, { kind: "note", text: "x" }], TODAY)).toEqual([{ change: { equipment: [], experience: "regular" }, on: TODAY }]);
  });

  it("is held to what the profile takes, in words they can read", () => {
    expect(swimFactsChangeOfTell({ kind: "swim-facts", strokes: ["freestyle"], equipment: [], experience: "regular", comfortableMetres: 800 })).toEqual({ strokes: ["freestyle"], equipment: [], experience: "regular", comfortableMetres: 800 });
    for (const bad of [{}, { strokes: [] }, { strokes: ["crawl"] }, { equipment: ["jetpack"] }, { experience: "pro" }, { comfortableMetres: 0 }, { comfortableMetres: 1.5 }, { comfortableMetres: 2_000_000 }]) {
      expect(() => swimFactsChangeOfTell({ kind: "swim-facts", ...bad } as SwimFactsTell), JSON.stringify(bad)).toThrow();
    }
  });

  it("is what a swimming plan was written from that rests on their words, and not what came from the profile, the watch or the pool", () => {
    const form = { strokes: ["freestyle", "backstroke"], equipment: [] as string[], experience: "returning", comfortableDistance: "300", pool: "25m" };
    const setup = (bases: Record<string, string>) => ["Pool", "Without stopping", "Strokes", "Equipment", "Level"].map((label) => ({ label, basis: bases[label] ?? "profile" }));
    expect(swimFactsOfPlan({ form, setup: setup({ Pool: "stated", "Without stopping": "stated", Strokes: "stated", Equipment: "stated", Level: "stated" }) })).toEqual({ strokes: ["freestyle", "backstroke"], equipment: [], experience: "returning", comfortableMetres: 300 });
    expect(swimFactsOfPlan({ form, setup: setup({ Equipment: "stated" }) })).toEqual({ equipment: [] });
    expect(swimFactsOfPlan({ form, setup: setup({}) })).toEqual({});
  });
});

describe("how a running swimming plan differs from what they hold true now", () => {
  const plan = (setup: Record<string, unknown>) => ({ definition: { setup } });
  const written = plan({ course: { numerator: 50, denominator: 1, unit: "m" }, knownStrokes: ["freestyle", "backstroke"], equipment: ["kickboard", "pull_buoy"] });
  it("is each of the pool, the strokes and the equipment that differ, and none that is the same in another order, or that they have not given", () => {
    expect(planMovedOf(written, { pool: 25, profile: { version: 1, strokes: { value: ["freestyle"], on: ON }, equipment: { value: ["fins"], on: ON } } })).toEqual({
      pool: { was: 50, now: 25 }, strokes: { was: ["freestyle", "backstroke"], now: ["freestyle"] }, equipment: { was: ["kickboard", "pull_buoy"], now: ["fins"] },
    });
    expect(planMovedOf(written, { pool: 50, profile: { version: 1, strokes: { value: ["backstroke", "freestyle"], on: ON }, equipment: { value: ["pull_buoy", "kickboard"], on: ON } } })).toBeNull();
    expect(planMovedOf(written, { pool: null, profile: null })).toBeNull();
    expect(planMovedOf(written, { pool: 50.1, profile: { version: 1, pool: KEPT.pool! } })).toBeNull();
    // Equipment they have none of is a fact too, and differs from a plan written with some.
    expect(planMovedOf(written, { pool: null, profile: { version: 1, equipment: { value: [], on: ON } } })).toEqual({ equipment: { was: ["kickboard", "pull_buoy"], now: [] } });
    // A plan that holds no list of either cannot be said to differ in it.
    expect(planMovedOf(plan({ course: { numerator: 50, denominator: 1, unit: "m" } }), { pool: null, profile: KEPT })).toBeNull();
  });
});
