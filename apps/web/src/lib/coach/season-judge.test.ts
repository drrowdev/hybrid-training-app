import { describe, expect, it } from "vitest";
import type { TrainingEvent } from "./events";
import { buildSkeleton } from "./progression-skeleton";
import { compareBothOrders, parseSeasonVerdict, SEASON_JUDGE_SYSTEM, seasonJudgeBrief, seasonTable, type SeasonVerdict } from "./season-judge";

const EVENTS: TrainingEvent[] = [{ date: "2027-04-16", kind: "hyrox", priority: "A", name: "race" }];
const RECENT = Array.from({ length: 12 }, () => ({ strength: 85, run: 45, hyrox: 35, swim: 55, mobility: 75, bike: 20 }));
const season = (maxWeeklyMinutes: number) => buildSkeleton({ start: "2027-01-18", events: EVENTS, recent: RECENT, held: { mobility: 75 }, maxWeeklyMinutes });

const verdict = (better: SeasonVerdict["better"], criteria: [string, SeasonVerdict["better"]][] = [], worst: Partial<SeasonVerdict["worst"]> = {}): SeasonVerdict => ({
  better, confidence: "medium", criteria: criteria.map(([name, winner]) => ({ name, better: winner, why: "because" })), worst: { A: "", B: "", ...worst },
});

describe("judging two seasons without knowing whose they are", () => {
  it("gives the judge the same plain table for each season and the athlete's facts, and nothing that says where either came from", () => {
    const brief = seasonJudgeBrief({
      facts: { start: "2027-01-18", events: EVENTS, recent: RECENT, held: { mobility: 75 } }, weeklyTime: { minutes: 480, stated: false }, unavailable: [], A: season(480), B: season(360),
    });
    const training = brief.training as { athlete: Record<string, unknown>; seasons: { A: Record<string, unknown>[]; B: Record<string, unknown>[] } };
    expect(Object.keys(training.seasons)).toEqual(["A", "B"]);
    expect(Object.keys(training.seasons.A[0]!).sort()).toEqual(Object.keys(training.seasons.B[0]!).sort());
    // A time nobody gave is not a limit the judge is told to hold a season to.
    expect(training.athlete).toMatchObject({ weeklyTime: { limit: "none set" }, held: { mobility: 75 } });
    expect((training.athlete as { weeklyTime: object }).weeklyTime).not.toHaveProperty("limitMinutes");
    expect(Object.keys(training.athlete)).not.toContain("unavailable");
    const text = JSON.stringify(brief) + SEASON_JUDGE_SYSTEM;
    expect(text).not.toMatch(/roadmap|skeleton|candidate|revision|baseline|objective|rationale/i);
    expect(seasonTable(season(480)).at(-1)).toMatchObject({ event: true });
  });

  it("reads a verdict as written and reports one that is not what was asked, repairing nothing", () => {
    const reply = JSON.stringify({ better: "B", confidence: "high", criteria: [{ name: "recovery", better: "A", why: "week 12" }, { name: "bad", better: "C", why: "x" }, "no"], worst: { A: "week 3", B: "" } });
    expect(parseSeasonVerdict(`Here:\n${reply}`)).toEqual({ verdict: { better: "B", confidence: "high", criteria: [{ name: "recovery", better: "A", why: "week 12" }], worst: { A: "week 3", B: "" } } });
    expect(parseSeasonVerdict("nothing")).toEqual({ errors: ["The reply holds no answer."] });
    expect(parseSeasonVerdict("{ nope }")).toEqual({ errors: ["The reply is not valid JSON."] });
    expect(parseSeasonVerdict('{"better":"both"}')).toEqual({ errors: ["The reply does not say which is better (A, B or neither)."] });
    expect(parseSeasonVerdict('{"better":"A","confidence":"sure"}')).toMatchObject({ verdict: { confidence: "low", criteria: [] } });
  });

  it("names the winner only when it is the same plan in both orders, and calls a judge that follows the order split", () => {
    const first = (better: "first" | "second" | "neither") => compareBothOrders(verdict(better === "first" ? "A" : better === "second" ? "B" : "neither"), verdict(better === "first" ? "B" : better === "second" ? "A" : "neither"));
    expect(first("first").overall).toBe("first");
    expect(first("second").overall).toBe("second");
    expect(first("neither").overall).toBe("neither");
    // The first season read wins both times: the answer followed the order.
    expect(compareBothOrders(verdict("A"), verdict("A")).overall).toBe("split");
    expect(compareBothOrders(verdict("B"), verdict("B")).overall).toBe("split");
  });

  it("puts each criterion and each worst problem under the plan it is about, whatever order it was read in, and says how often the two orders agreed", () => {
    const one = verdict("A", [["recovery", "A"], ["event preparation", "B"], ["time", "neither"]], { A: "too light in March", B: "no taper" });
    const two = verdict("B", [["recovery", "B"], ["event preparation", "B"], ["time", "neither"]], { A: "no taper", B: "too light in March" });
    const result = compareBothOrders(one, two);
    expect(result.overall).toBe("first");
    expect(result.criteria["recovery"]).toEqual({ first: 2, second: 0, neither: 0 });
    // The two orders disagree about this one: it followed the order and not the plan.
    expect(result.criteria["event preparation"]).toEqual({ first: 1, second: 1, neither: 0 });
    expect(result.criteria["time"]).toEqual({ first: 0, second: 0, neither: 2 });
    expect(result.worst).toEqual({ first: ["too light in March", "too light in March"], second: ["no taper", "no taper"] });
    expect(result.agreement).toBeCloseTo(2 / 3);
    expect(compareBothOrders(verdict("A"), verdict("B")).agreement).toBeNull();
  });
});
