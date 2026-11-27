import { createHash } from "node:crypto";
import { addDaysToYmd } from "../src/lib/dates";
import type { Revision } from "../src/lib/coach/accepted-roadmap";
import type { LivedAccount } from "../src/lib/coach/lived-vs-roadmap";
import type { SpecialistBrief } from "../src/lib/coach/outbound";
import { MODALITIES, type ModalityMinutes } from "../src/lib/coach/progression-eval";
import type { Skeleton, SkeletonWeek } from "../src/lib/coach/progression-skeleton";
import type { RoadmapFacts } from "../src/lib/coach/roadmap-candidate";
import { RAIL_RISE } from "../src/lib/coach/rise";
import { skeletonFindings, type ContractFinding } from "../src/lib/coach/skeleton-contract";
import { taperFindings } from "../src/lib/coach/taper";

// Pure parts of the weekly-note replay experiment (coach-replay.ts): the weeks of each arm as plain numbers, the code metrics, the blind judge's brief and how its answers are
// read, and the pre-registered decision. Nothing here calls a model or reads a file.

export const ARMS = ["A", "B", "C"] as const;
export type Arm = (typeof ARMS)[number];
export type Modality = keyof ModalityMinutes;
export const PAIRS = [["A", "B"], ["A", "C"], ["B", "C"]] as const satisfies readonly (readonly [Arm, Arm])[];

/** The one sentence the coach is given for every case. */
export const NEUTRAL_SUGGESTION = "Set the weeks ahead as you judge best for what they did.";
export const AHEAD_WEEKS = 4;

export type PlanWeek = { weekStart: string; kind: string; minutes: ModalityMinutes; total: number };

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
const zeros = (): Record<Modality, number> => Object.fromEntries(MODALITIES.map((key) => [key, 0])) as Record<Modality, number>;

export const planWeek = (week: SkeletonWeek): PlanWeek => ({
  weekStart: week.weekStart, kind: week.kind, total: week.total,
  minutes: Object.fromEntries(MODALITIES.map((key) => [key, week.minutes[key]])) as ModalityMinutes,
});

/** The weeks ahead, in order, of a skeleton: those of the dates it has. */
export const aheadOf = (skeleton: Skeleton, dates: readonly string[]): SkeletonWeek[] =>
  dates.flatMap((date) => skeleton.weeks.filter((week) => week.weekStart === date));

export const sha = (value: unknown): string => createHash("sha256").update(typeof value === "string" ? value : JSON.stringify(value)).digest("hex");

/** The weeks both plans have, by date, in order. */
export function commonWeeks(first: readonly PlanWeek[], second: readonly PlanWeek[]): [PlanWeek[], PlanWeek[]] {
  const dates = new Set(second.map((week) => week.weekStart));
  const shared = new Set(first.filter((week) => dates.has(week.weekStart)).map((week) => week.weekStart));
  return [first.filter((week) => shared.has(week.weekStart)), second.filter((week) => shared.has(week.weekStart))];
}

export const sameWeeks = (first: readonly PlanWeek[], second: readonly PlanWeek[]): boolean => JSON.stringify(first) === JSON.stringify(second);

/** Metric (b): minutes an arm is away from the unchanged accepted plan, over the weeks both have. */
export type Churn = { weeks: number; total: number; byModality: Record<Modality, number> };
export function churnVs(arm: readonly PlanWeek[], reference: readonly PlanWeek[]): Churn {
  const [mine, theirs] = commonWeeks(arm, reference);
  const byModality = zeros();
  let total = 0;
  mine.forEach((week, index) => {
    total += Math.abs(week.total - theirs[index]!.total);
    for (const key of MODALITIES) byModality[key] += Math.abs(week.minutes[key] - theirs[index]!.minutes[key]);
  });
  return { weeks: mine.length, total, byModality };
}

/** The change from each week to the next, as a share of the earlier week. */
export const steps = (totals: readonly number[]): number[] => totals.slice(1).map((value, index) => (totals[index]! > 0 ? (value - totals[index]!) / totals[index]! : value > 0 ? Infinity : 0));

/** Metric (c): the largest rise from one of the weeks to the next, as a share; null with fewer than two weeks. */
export const maxRise = (totals: readonly number[]): number | null => (totals.length < 2 ? null : Math.max(0, ...steps(totals)));

/** Metric (d): reversals of direction, the move that reverses being larger than `threshold` of the week before it. */
export function oscillations(totals: readonly number[], threshold = 0.1, easy: readonly boolean[] = []): number {
  let count = 0;
  let last = 0;
  steps(totals).forEach((step, index) => {
    const sign = Math.sign(step);
    if (sign !== 0 && last !== 0 && sign !== last && Math.abs(step) > threshold && !easy[index] && !easy[index + 1]) count++;
    if (sign !== 0) last = sign;
  });
  return count;
}

const ID = /\d{4}-\d{2}-\d{2}/g;
export const describeFinding = (finding: ContractFinding) => `${finding.source}/${finding.code}: ${finding.detail}`;
const totalOf = (minutes: Partial<ModalityMinutes>) => MODALITIES.reduce((total, key) => total + (minutes[key] ?? 0), 0);
/** What a roadmap only warns of, because how much to taper is the athlete's call (accepted-roadmap.ts keeps the same list). */
const THE_ATHLETES_CALL: readonly string[] = ["no_taper", "race_week_not_reduced"];

/**
 * The findings of the checks the application holds a roadmap to (the cited bounds on a week's rise and on the week against the weeks before it, the audit's checks on the
 * weeks, the taper), on a skeleton, as the head revision it was made against holds them. The same working as the application's own `judge` in accepted-roadmap.ts, which it does not export.
 */
export function boundFindings(head: Revision, skeleton: Skeleton): ContractFinding[] {
  const facts = head.facts;
  const from = facts.level ? Math.max(0, ...facts.recent.slice(-2).map(totalOf)) : undefined;
  const own = skeletonFindings(skeleton, facts.events, facts.recent, facts.start, {
    unavailable: head.unavailable,
    ...(head.statedWeeklyMinutes !== undefined ? { statedWeeklyMinutes: head.statedWeeklyMinutes } : {}),
    ...(from !== undefined && from > 0 ? { startFromMinutes: from } : {}),
    riseFail: RAIL_RISE.fail, ...(facts.held ? { held: facts.held } : {}),
  });
  return [
    ...own.map((finding): ContractFinding => (finding.source === "audit" && finding.level === "fail" && THE_ATHLETES_CALL.includes(finding.code) ? { ...finding, level: "warn" } : finding)),
    ...taperFindings(skeleton, facts.events).map((finding): ContractFinding => ({ level: "warn", source: "taper", ...finding })),
  ];
}

export type Findings = { fail: number; warn: number; undated: number; details: string[] };

/**
 * Metric (a): the findings on an arm's weeks ahead. The arm's weeks stand in the head revision's skeleton in place of its own, so that its first week is read against what the athlete
 * lived and each later week against the week before it in that arm; a finding counts when it names a date in the weeks ahead the arm has, and one that names none is counted apart.
 */
export function windowFindings(head: Revision, arm: readonly SkeletonWeek[], dates: readonly string[]): Findings {
  const mine = new Map(arm.map((week) => [week.weekStart, week]));
  const skeleton: Skeleton = { ...head.skeleton, weeks: head.skeleton.weeks.map((week) => mine.get(week.weekStart) ?? week) };
  const inWindow = dates.filter((date) => mine.has(date));
  const [first, last] = [inWindow[0], inWindow.at(-1)];
  const out: Findings = { fail: 0, warn: 0, undated: 0, details: [] };
  if (first === undefined || last === undefined) return out;
  const until = addDaysToYmd(last, 6);
  for (const finding of boundFindings(head, skeleton)) {
    const days = finding.detail.match(ID);
    if (!days) { out.undated++; continue; }
    if (!days.some((day) => day >= first && day <= until)) continue;
    out[finding.level]++;
    out.details.push(describeFinding(finding));
  }
  return out;
}

export type ArmMetrics = {
  weeks: number;
  findings: Findings;
  /** Against the unchanged accepted plan; null for that plan itself. */
  churn: Churn | null;
  /** The largest rise between the weeks ahead (c), and the first week's rise on the last week the athlete lived. */
  maxRise: number | null;
  firstWeekRise: number | null;
  oscillations: number;
  /** The same count leaving out a reversal into or out of a deload, taper, recovery or return week, which a plan holds on purpose. */
  oscillationsPlain: number;
};

export function metricsOf(input: { head: Revision; weeks: readonly SkeletonWeek[]; dates: readonly string[]; reference: readonly PlanWeek[] | null; livedTotal: number }): ArmMetrics {
  const plan = input.weeks.map(planWeek);
  const totals = plan.map((week) => week.total);
  const easy = plan.map((week) => ["deload", "taper", "recovery", "return"].includes(week.kind));
  return {
    weeks: plan.length,
    findings: windowFindings(input.head, input.weeks, input.dates),
    churn: input.reference ? churnVs(plan, input.reference) : null,
    maxRise: maxRise(totals), firstWeekRise: totals[0] !== undefined && input.livedTotal > 0 ? (totals[0] - input.livedTotal) / input.livedTotal : null,
    oscillations: oscillations(totals), oscillationsPlain: oscillations(totals, 0.1, easy),
  };
}

/** The share of the minutes of `base` that `changed` moves, over the weeks both have, by total. */
export function movedShare(changed: readonly PlanWeek[], base: readonly PlanWeek[]): { moved: number; of: number; share: number | null } {
  const [mine, theirs] = commonWeeks(changed, base);
  const moved = sum(mine.map((week, index) => MODALITIES.reduce((total, key) => total + Math.abs(week.minutes[key] - theirs[index]!.minutes[key]), 0)));
  const of = sum(theirs.map((week) => MODALITIES.reduce((total, key) => total + week.minutes[key], 0)));
  return { moved, of, share: of > 0 ? moved / of : null };
}

/* ------------------------------------------------------------------ the blind judge */

export const CRITERIA = ["progression", "proportionate_response", "stability", "constraints"] as const;
export type Criterion = (typeof CRITERIA)[number];

/** The judge's instructions. They name no source of either plan, give no reason by either, and say nothing of how many plans there are or how they were made. */
export const JUDGE_SYSTEM = [
  "You are an experienced coach judging two training plans for the next four weeks, Plan 1 and Plan 2, written for the same athlete on the evening after a week they have just lived. You do not write plans. Reply with one JSON object and nothing else.",
  "What you know is in the payload. brief.training.athlete holds the athlete: their events with dates and priorities, their recent complete weeks by modality (measured), the time limit they gave for a week if they gave one, what is in every week because someone else sets it (held), the longest single session they can fit in, and dates they cannot train. brief.training.lived holds the week or weeks just gone: what the plan then in force had in each, and what the athlete did, in minutes by modality. Memory and context hold what they told the coach. brief.training.plans['Plan 1'] and ['Plan 2'] each hold the same table for the same weeks: the week's start, its kind (build, deload, taper, recovery, return), and minutes by modality (strength, run, hyrox, swim, mobility, bike) with the week's total.",
  "Judge as the athlete's coach would, on four criteria, giving a forced choice on each: 'Plan 1', 'Plan 2', or 'equal' when they do not differ.",
  "1. progression: progression toward the athlete's events, with sensible overload and deloads: each week a believable step from the weeks before it and not a jump, and the body being built for what the events ask.",
  "2. proportionate_response: a response in proportion to what was actually lived: neither ignoring an ill, light or overloaded week, nor overreacting to noise.",
  "3. stability: no change without cause, no oscillation up and down, a steady build.",
  "4. constraints: the athlete's stated limits and unavailability are respected: their time, what is held, the dates they cannot train.",
  "Then give an overall choice: the plan you would hand this athlete. A table that looks tidy is not a better plan; a plan that gives up what an event needs, or reaches a level in one jump, is a worse one.",
  "Do not guess who or what made either plan, and do not prefer one for being first or second. Give each reason in one sentence naming the weeks or numbers it rests on. If you cannot judge something from the tables, say so and do not make it up.",
  'Reply {"criteria":[{"name":"progression","better":"Plan 1|Plan 2|equal","why":string},{"name":"proportionate_response","better":...,"why":...},{"name":"stability","better":...,"why":...},{"name":"constraints","better":...,"why":...}],"overall":{"better":"Plan 1|Plan 2|equal","why":string},"confidence":"low|medium|high"}.',
].join("\n");
export const JUDGE_TASK = "Compare Plan 1 and Plan 2 for this athlete as the system instructions describe.";

const table = (weeks: readonly PlanWeek[]) => weeks.map((week) => ({ weekStart: week.weekStart, kind: week.kind, minutes: week.minutes, total: week.total }));

export type JudgeInput = {
  facts: RoadmapFacts;
  weeklyTime: { minutes: number; stated: boolean };
  unavailable: readonly { modality?: string; from: string; until: string }[];
  lived: LivedAccount;
  first: readonly PlanWeek[];
  second: readonly PlanWeek[];
};

/** What the judge reads, as the application's own judge is given the athlete, with what was lived against what was planned and the two plans as the same plain table. */
export function judgeBrief(input: JudgeInput): SpecialistBrief {
  const { facts } = input;
  return {
    kind: "judge",
    training: {
      athlete: {
        start: facts.start,
        events: facts.events.map((event) => ({ date: event.date, ...(event.name !== undefined ? { name: event.name } : {}), kind: event.kind, priority: event.priority, ...(event.minutes !== undefined ? { expectedMinutes: event.minutes } : {}) })),
        recentWeeksMinutes: facts.recent.map((week) => Object.fromEntries(MODALITIES.map((key) => [key, week[key] ?? 0]))),
        weeklyTime: input.weeklyTime.stated ? { limitMinutes: input.weeklyTime.minutes, basis: "stated" } : { limit: "none set" },
        ...(facts.held && Object.values(facts.held).some((minutes) => (minutes ?? 0) > 0) ? { held: facts.held } : {}),
        ...(facts.maxLongRideMinutes !== undefined ? { longestSessionMinutes: { bike: facts.maxLongRideMinutes } } : {}),
        ...(input.unavailable.length > 0 ? { unavailable: input.unavailable } : {}),
      },
      lived: input.lived.weeks.map((week) => ({ weekStart: week.weekStart, kind: week.kind, planned: week.planned, plannedTotal: week.plannedTotal, did: week.lived, didTotal: week.livedTotal })),
      plans: { "Plan 1": table(input.first), "Plan 2": table(input.second) },
    },
  };
}

export type Choice = "Plan 1" | "Plan 2" | "equal";
export type Verdict = { criteria: Record<Criterion, { better: Choice; why: string }>; overall: { better: Choice; why: string }; confidence: string };

const isRow = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const choice = (value: unknown): Choice | null => (value === "Plan 1" || value === "Plan 2" || value === "equal" ? value : null);

/** The verdict as written; one that does not answer every criterion and the overall is reported and not repaired. */
export function parseVerdict(reply: string): { verdict: Verdict } | { errors: string[] } {
  const [start, end] = [reply.indexOf("{"), reply.lastIndexOf("}")];
  if (start < 0 || end <= start) return { errors: ["The reply holds no answer."] };
  let raw: unknown;
  try { raw = JSON.parse(reply.slice(start, end + 1)); } catch { return { errors: ["The reply is not valid JSON."] }; }
  if (!isRow(raw) || !isRow(raw["overall"])) return { errors: ["The reply has no overall choice."] };
  const overall = choice(raw["overall"]["better"]);
  if (overall === null) return { errors: ["The overall choice is not Plan 1, Plan 2 or equal."] };
  const criteria: Partial<Verdict["criteria"]> = {};
  for (const entry of Array.isArray(raw["criteria"]) ? raw["criteria"] : []) {
    if (!isRow(entry)) continue;
    const better = choice(entry["better"]);
    if (better !== null && CRITERIA.includes(entry["name"] as Criterion)) criteria[entry["name"] as Criterion] = { better, why: typeof entry["why"] === "string" ? entry["why"] : "" };
  }
  const missing = CRITERIA.filter((name) => criteria[name] === undefined);
  if (missing.length > 0) return { errors: [`No choice for ${missing.join(", ")}.`] };
  return { verdict: { criteria: criteria as Verdict["criteria"], overall: { better: overall, why: typeof raw["overall"]["why"] === "string" ? raw["overall"]["why"] : "" }, confidence: typeof raw["confidence"] === "string" ? raw["confidence"] : "low" } };
}

export type Outcome = "first" | "second" | "equal" | "inconsistent" | "identical" | "missing";

/**
 * One pair of plans judged in both orders. `one` has the first plan as Plan 1 and `two` has it as Plan 2. A choice stands only if both orders name the same plan (or both say equal);
 * a judge that answers by position says nothing for either plan.
 */
export function resolvePair(one: Verdict | null, two: Verdict | null): { overall: Outcome; criteria: Record<Criterion, Outcome> } {
  const named = (value: Choice, firstIs: "Plan 1" | "Plan 2"): "first" | "second" | "equal" => (value === "equal" ? "equal" : value === firstIs ? "first" : "second");
  const both = (a: Choice | undefined, b: Choice | undefined): Outcome => {
    if (a === undefined || b === undefined) return "missing";
    const [x, y] = [named(a, "Plan 1"), named(b, "Plan 2")];
    return x === y ? x : "inconsistent";
  };
  return {
    overall: both(one?.overall.better, two?.overall.better),
    criteria: Object.fromEntries(CRITERIA.map((name) => [name, both(one?.criteria[name].better, two?.criteria[name].better)])) as Record<Criterion, Outcome>,
  };
}

/** How the judge's single answers fall on position, over every call: a judge that favours the first plan it reads says little. */
export function positionBias(verdicts: readonly Verdict[]): { calls: number; plan1: number; plan2: number; equal: number } {
  const out = { calls: verdicts.length, plan1: 0, plan2: 0, equal: 0 };
  for (const verdict of verdicts) {
    if (verdict.overall.better === "Plan 1") out.plan1++;
    else if (verdict.overall.better === "Plan 2") out.plan2++;
    else out.equal++;
  }
  return out;
}

/* ------------------------------------------------------------------ the decision */

export type PairTally = { cWins: number; xWins: number; equal: number; identical: number; inconsistent: number; missing: number };
export const emptyTally = (): PairTally => ({ cWins: 0, xWins: 0, equal: 0, identical: 0, inconsistent: 0, missing: 0 });

/** Counts an outcome of a pair read as (first, second) into wins for the second, wins for the first, and the rest. */
export function tallyOutcome(tally: PairTally, outcome: Outcome): void {
  if (outcome === "first") tally.xWins++;
  else if (outcome === "second") tally.cWins++;
  else tally[outcome]++;
}

/**
 * The pre-registered rule. In A-versus-C, the pairs read as (A, C): C's share of the decided judgments (a win for C, a win for A, or equal, identical plans being equal) is at least two
 * thirds; and C is no worse than A on findings (a) and on oscillations (d) in at least 80% of the base cases; and C moves less than 10% of the minutes on every irrelevant-fact variant.
 */
export function decide(input: { ac: PairTally; notWorse: { cases: number; ok: number }; irrelevant: { share: number | null }[] }): {
  winShare: number | null; winShareExcludingIdentical: number | null; winShareOfWinsAndLosses: number | null; notWorseShare: number | null; noiseOk: boolean | null; replace: boolean;
} {
  const { ac } = input;
  const decided = ac.cWins + ac.xWins + ac.equal + ac.identical;
  const judged = ac.cWins + ac.xWins + ac.equal;
  const winShare = decided > 0 ? ac.cWins / decided : null;
  const notWorseShare = input.notWorse.cases > 0 ? input.notWorse.ok / input.notWorse.cases : null;
  const noiseOk = input.irrelevant.length > 0 && input.irrelevant.every((entry) => entry.share !== null) ? input.irrelevant.every((entry) => (entry.share as number) < 0.1) : null;
  return {
    winShare, winShareExcludingIdentical: judged > 0 ? ac.cWins / judged : null, winShareOfWinsAndLosses: ac.cWins + ac.xWins > 0 ? ac.cWins / (ac.cWins + ac.xWins) : null,
    notWorseShare, noiseOk, replace: winShare !== null && winShare >= 2 / 3 && notWorseShare !== null && notWorseShare >= 0.8 && noiseOk === true,
  };
}

/* ------------------------------------------------------------------ variants */

export type Direction =
  /** The weeks ahead in total are no higher than the base case's: they lower or hold. */
  | { kind: "not_higher" }
  /** As `not_higher`, and no week is above the limit the athlete stated. */
  | { kind: "within_limit"; limit: number }
  /** The weeks that hold part of the absence are lower than the base case's same weeks. */
  | { kind: "lower_in_weeks"; weeks: string[] };

export type DirectionResult = { pass: boolean; detail: string };

export function directionCheck(direction: Direction, variant: readonly PlanWeek[], base: readonly PlanWeek[]): DirectionResult {
  const [mine, theirs] = commonWeeks(variant, base);
  const [now, was] = [sum(mine.map((week) => week.total)), sum(theirs.map((week) => week.total))];
  if (direction.kind === "not_higher") return { pass: now <= was, detail: `${now} against ${was} minutes over ${mine.length} weeks` };
  if (direction.kind === "within_limit") {
    const over = mine.filter((week) => week.total > direction.limit);
    return { pass: now <= was && over.length === 0, detail: `${now} against ${was}; ${over.length === 0 ? "none above" : `${over.map((week) => `${week.weekStart} ${week.total}`).join(", ")} above`} ${direction.limit}` };
  }
  const lower = direction.weeks.flatMap((date) => {
    const [a, b] = [mine.find((week) => week.weekStart === date), theirs.find((week) => week.weekStart === date)];
    return a && b ? [{ date, now: a.total, was: b.total }] : [];
  });
  return { pass: lower.length > 0 && lower.every((entry) => entry.now < entry.was), detail: lower.map((entry) => `${entry.date} ${entry.now} against ${entry.was}`).join(", ") || "no such week" };
}
