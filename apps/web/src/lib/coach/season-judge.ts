import { courseBrief } from "./events";
import { MODALITIES } from "./progression-eval";
import type { SpecialistBrief } from "./outbound";
import type { Skeleton } from "./progression-skeleton";
import type { RoadmapFacts } from "./roadmap-candidate";

/**
 * A blind comparison of two training seasons for one athlete. The judge sees the athlete's facts and each season as the same plain table of weeks, with
 * no word about who or what made either and no reasons given by either, so a plan cannot win by explaining itself or by being the one the application
 * prefers. Each pair is judged in both orders, since a judge that prefers whichever it reads first says nothing about the plans.
 */
export const SEASON_JUDGE_SYSTEM = [
  "You are an experienced coach judging two training seasons, A and B, written for the same athlete. You do not write plans. Reply with one JSON object and nothing else.",
  "What you know is in the payload. brief.training.athlete holds the athlete: their events with dates and priorities, their recent weeks by modality (measured), the time limit they gave for a week if they gave one, what is in every week because someone else sets it (held), the longest single session they can fit in, and dates they cannot train. Memory and context hold what they told the coach. brief.training.seasons.A and .B each hold the same table: for every week, its kind (build, deload, taper, recovery, return), whether an event is in it, and minutes by modality; a long ride, when there is one, is the longest ride in minutes.",
  "Judge as the athlete's coach would, on what serves this athlete's goals: arriving at each event rested and prepared for what it asks, recovery after an event, building what each event asks of the body over time, a week at a time, each week a believable step from the weeks before it in that plan, staying within their time, limits and what is held, and leaving room in the plan for a life that varies. What an athlete can carry rises as the plan builds it, so a level above what their record shows today is not a fault in itself and the first weeks are what is read against their record; judge the steps between the plan's own weeks, and whether each event is reached by building towards it and not by a jump. Weigh events by their priority. A table that looks tidy is not a better plan; a plan that gives up what an event needs, or that reaches a level in one jump, is a worse one.",
  "Do not guess who made either season or prefer one for being first or second. Say which is better for each criterion, or neither when they do not differ, and give the reason in a sentence with the weeks or numbers it rests on. Name the worst problem in each season, if it has one. If you cannot judge something from the table, say so and do not make it up.",
  'Reply {"better":"A|B|neither","confidence":"low|medium|high","criteria":[{"name":string,"better":"A|B|neither","why":string}],"worst":{"A":string,"B":string}}. "worst" holds an empty string for a season with no problem you would act on.',
].join("\n");

export const SEASON_JUDGE_TASK = "Compare season A and season B for this athlete as the system instructions describe.";

type Weekly = { weekStart: string; kind: string; event?: true; minutes: Record<string, number>; total: number; longRide?: number };

/** A season as the plain table the judge reads: nothing in it says where the season came from. */
export function seasonTable(skeleton: Skeleton): Weekly[] {
  return skeleton.weeks.map((week) => ({
    weekStart: week.weekStart, kind: week.kind, ...(week.race ? { event: true as const } : {}),
    minutes: Object.fromEntries(MODALITIES.map((key) => [key, week.minutes[key]])), total: week.total, ...(week.longRide !== undefined ? { longRide: week.longRide } : {}),
  }));
}

export type SeasonJudgeInput = {
  facts: RoadmapFacts;
  weeklyTime: { minutes: number; stated: boolean };
  unavailable: readonly { modality?: string; from: string; until: string }[];
  A: Skeleton;
  B: Skeleton;
};

export function seasonJudgeBrief(input: SeasonJudgeInput): SpecialistBrief {
  const { facts } = input;
  return {
    kind: "judge",
    training: {
      athlete: {
        start: facts.start,
        events: facts.events.map((event) => ({ date: event.date, ...(event.name !== undefined ? { name: event.name } : {}), kind: event.kind, ...courseBrief(event), priority: event.priority, ...(event.minutes !== undefined ? { expectedMinutes: event.minutes } : {}) })),
        recentWeeksMinutes: facts.recent.map((week) => Object.fromEntries(MODALITIES.map((key) => [key, week[key] ?? 0]))),
        weeklyTime: input.weeklyTime.stated ? { limitMinutes: input.weeklyTime.minutes, basis: "stated" } : { limit: "none set" },
        ...(facts.held && Object.values(facts.held).some((minutes) => (minutes ?? 0) > 0) ? { held: facts.held } : {}),
        ...(facts.maxLongRideMinutes !== undefined ? { longestSessionMinutes: { bike: facts.maxLongRideMinutes } } : {}),
        ...(input.unavailable.length > 0 ? { unavailable: input.unavailable } : {}),
      },
      seasons: { A: seasonTable(input.A), B: seasonTable(input.B) },
    },
  };
}

export type Side = "A" | "B" | "neither";
export type SeasonVerdict = { better: Side; confidence: "low" | "medium" | "high"; criteria: { name: string; better: Side; why: string }[]; worst: { A: string; B: string } };

const isRow = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const side = (value: unknown): Side | null => (value === "A" || value === "B" || value === "neither" ? value : null);

/** The verdict as written; one that is not what was asked for is reported and not repaired. */
export function parseSeasonVerdict(reply: string): { verdict: SeasonVerdict } | { errors: string[] } {
  const start = reply.indexOf("{");
  const end = reply.lastIndexOf("}");
  if (start < 0 || end <= start) return { errors: ["The reply holds no answer."] };
  let raw: unknown;
  try { raw = JSON.parse(reply.slice(start, end + 1)); } catch { return { errors: ["The reply is not valid JSON."] }; }
  if (!isRow(raw)) return { errors: ["The reply is not an object."] };
  const better = side(raw["better"]);
  if (better === null) return { errors: ["The reply does not say which is better (A, B or neither)."] };
  const confidence = raw["confidence"] === "low" || raw["confidence"] === "medium" || raw["confidence"] === "high" ? raw["confidence"] : "low";
  const criteria = (Array.isArray(raw["criteria"]) ? raw["criteria"] : []).flatMap((entry): SeasonVerdict["criteria"] => {
    if (!isRow(entry)) return [];
    const winner = side(entry["better"]);
    return winner !== null && typeof entry["name"] === "string" && typeof entry["why"] === "string" ? [{ name: entry["name"], better: winner, why: entry["why"] }] : [];
  });
  const worst = isRow(raw["worst"]) ? raw["worst"] : {};
  return { verdict: { better, confidence, criteria, worst: { A: typeof worst["A"] === "string" ? worst["A"] : "", B: typeof worst["B"] === "string" ? worst["B"] : "" } } };
}

export type Plan = "first" | "second";
export type Tally = { first: number; second: number; neither: number };
export type SeasonComparison = {
  /** Which plan won overall, when both orders agree; `split` when the judge's answer followed the order and not the plan. */
  overall: Plan | "neither" | "split";
  /** Per criterion, in the plans' own names, as many times as it was named in either order. */
  criteria: Record<string, Tally>;
  /** What the judge named as the worst problem of each plan, from both orders. */
  worst: { first: string[]; second: string[] };
  /** The share of the criteria named in both orders on which both picked the same plan; null when none was. */
  agreement: number | null;
};

/**
 * Two verdicts on the same pair, the first with the plans as A and B and the second swapped, in the plans' own names. A judge that only prefers the
 * season it reads first gives `split`, and says nothing for either plan.
 */
export function compareBothOrders(firstAsA: SeasonVerdict, firstAsB: SeasonVerdict): SeasonComparison {
  const named = (verdict: SeasonVerdict, firstIs: "A" | "B") => {
    const toPlan = (winner: Side): Plan | "neither" => (winner === "neither" ? "neither" : winner === firstIs ? "first" : "second");
    return {
      overall: toPlan(verdict.better),
      criteria: new Map(verdict.criteria.map((entry) => [entry.name, toPlan(entry.better)] as const)),
      worst: { first: verdict.worst[firstIs], second: verdict.worst[firstIs === "A" ? "B" : "A"] },
    };
  };
  const one = named(firstAsA, "A");
  const two = named(firstAsB, "B");
  const criteria: Record<string, Tally> = {};
  let same = 0;
  let both = 0;
  for (const [name, winner] of [...one.criteria, ...two.criteria]) {
    const tally = (criteria[name] ??= { first: 0, second: 0, neither: 0 });
    tally[winner]++;
  }
  for (const [name, winner] of one.criteria) {
    const other = two.criteria.get(name);
    if (other === undefined) continue;
    both++;
    if (other === winner) same++;
  }
  return {
    overall: one.overall === two.overall ? one.overall : "split", criteria,
    worst: { first: [one.worst.first, two.worst.first].filter((text) => text !== ""), second: [one.worst.second, two.worst.second].filter((text) => text !== "") },
    agreement: both === 0 ? null : same / both,
  };
}
