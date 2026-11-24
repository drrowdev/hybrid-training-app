import { diffPlans, unchangedShare, type PlanDiff } from "./plan-diff";
import type { CoachPlan } from "./plan-eval";
import type { Skeleton } from "./progression-skeleton";

/** One thing a review changed, in the coach's own words. */
export type ReviewChange = { where: string; what: string; why: string };

export type Decision = {
  /** Names the review this was made by, so that the same review sent again is recognised and commits once. */
  id?: string;
  /** The day the decision was made. */
  at: string;
  kind: "plan" | "review";
  /** What the coach said it was doing, in a sentence or two. */
  summary: string;
  /** What the decision rested on: the review's flags, missed sessions, signals. */
  evidence: string[];
  changes: ReviewChange[];
  /** What changed in the plan, counted by code rather than reported by the coach. */
  diff: { sessionsChanged: number; sessionsAdded: number; sessionsRemoved: number; phasesChanged: number; unchangedShare: number } | null;
};

/** What the coach has committed to and why. The current plan is the latest version; the decisions are append-only. */
/** `skeleton` is the volume the plan was written inside. Reviews work it out again from what the athlete did but never replace it: it is what the athlete is brought back to. */
export type Roadmap = { version: number; plan: CoachPlan; decisions: Decision[]; skeleton?: Skeleton };

const SUMMARY_CHARS = 400;
const summarise = (text: string) => (text.length > SUMMARY_CHARS ? `${text.slice(0, SUMMARY_CHARS - 1)}…` : text);

export function startRoadmap(plan: CoachPlan, at: string, skeleton?: Skeleton): Roadmap {
  return { version: 1, plan, decisions: [{ at, kind: "plan", summary: summarise(plan.goalAssessment), evidence: [], changes: [], diff: null }], ...(skeleton ? { skeleton } : {}) };
}

export function countDiff(diff: PlanDiff): NonNullable<Decision["diff"]> {
  return {
    sessionsChanged: diff.sessions.filter((entry) => entry.kind === "changed").length,
    sessionsAdded: diff.sessions.filter((entry) => entry.kind === "added").length,
    sessionsRemoved: diff.sessions.filter((entry) => entry.kind === "removed").length,
    phasesChanged: diff.phases.length,
    unchangedShare: Math.round(unchangedShare(diff) * 100) / 100,
  };
}

/** Commits a reviewed plan as the next version and records why, with the change counted from the two plans. */
export function recordReview(roadmap: Roadmap, next: CoachPlan, review: { id?: string; at: string; evidence: string[]; changes: ReviewChange[] }): { roadmap: Roadmap; diff: PlanDiff } {
  const diff = diffPlans(roadmap.plan, next);
  const decision: Decision = { ...(review.id !== undefined ? { id: review.id } : {}), at: review.at, kind: "review", summary: summarise(next.goalAssessment), evidence: review.evidence, changes: review.changes, diff: countDiff(diff) };
  return { roadmap: { version: roadmap.version + 1, plan: next, decisions: [...roadmap.decisions, decision], ...(roadmap.skeleton ? { skeleton: roadmap.skeleton } : {}) }, diff };
}

/** Whether a review is already in the roadmap, which is asked before it is read and applied again: its weeks are in the plan already. */
export function hasReview(roadmap: Roadmap, id: string): boolean {
  return roadmap.decisions.some((decision) => decision.id === id);
}

/** Why a review was not committed: it was made against a roadmap that has since moved on, or something it did fails a check. */
export type CommitResult =
  | { committed: true; duplicate: boolean; roadmap: Roadmap; diff: PlanDiff }
  | { committed: false; reason: "stale" | "failed"; roadmap: Roadmap; detail: string[] };

/**
 * The gate a reviewed plan passes to become the roadmap. The same review sent again (its id is already in the decisions) commits once and leaves
 * the roadmap as it is; a review made against an older version is stale and changes nothing; and a review with any failing check is refused whole,
 * so the roadmap is only ever a plan that passed every check it was given. An explanation in the reply does not turn a failure into a pass.
 */
export function commitReview(roadmap: Roadmap, next: CoachPlan, review: { id: string; baseVersion: number; at: string; evidence: string[]; changes: ReviewChange[]; failures: readonly string[] }): CommitResult {
  if (hasReview(roadmap, review.id)) return { committed: true, duplicate: true, roadmap, diff: diffPlans(roadmap.plan, roadmap.plan) };
  if (review.baseVersion !== roadmap.version) return { committed: false, reason: "stale", roadmap, detail: [`made against version ${review.baseVersion}, the roadmap is at ${roadmap.version}`] };
  if (review.failures.length > 0) return { committed: false, reason: "failed", roadmap, detail: [...review.failures] };
  const recorded = recordReview(roadmap, next, review);
  return { committed: true, duplicate: false, roadmap: recorded.roadmap, diff: recorded.diff };
}

/** The latest decisions, newest last, for the coach to read before it reviews. */
export function recentDecisions(roadmap: Roadmap, count = 6): Decision[] {
  return roadmap.decisions.slice(-count);
}
