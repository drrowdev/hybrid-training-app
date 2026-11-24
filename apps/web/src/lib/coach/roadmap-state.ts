import { diffPlans, unchangedShare, type PlanDiff } from "./plan-diff";
import type { CoachPlan } from "./plan-eval";
import type { Skeleton } from "./progression-skeleton";

/** One thing a review changed, in the coach's own words. */
export type ReviewChange = { where: string; what: string; why: string };

export type Decision = {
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
/** `skeleton` is the volume the plan was written inside, as the latest review left it, so the next review resumes from it. */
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
export function recordReview(roadmap: Roadmap, next: CoachPlan, review: { at: string; evidence: string[]; changes: ReviewChange[]; skeleton?: Skeleton }): { roadmap: Roadmap; diff: PlanDiff } {
  const diff = diffPlans(roadmap.plan, next);
  const decision: Decision = { at: review.at, kind: "review", summary: summarise(next.goalAssessment), evidence: review.evidence, changes: review.changes, diff: countDiff(diff) };
  const skeleton = review.skeleton ?? roadmap.skeleton;
  return { roadmap: { version: roadmap.version + 1, plan: next, decisions: [...roadmap.decisions, decision], ...(skeleton ? { skeleton } : {}) }, diff };
}

/** The latest decisions, newest last, for the coach to read before it reviews. */
export function recentDecisions(roadmap: Roadmap, count = 6): Decision[] {
  return roadmap.decisions.slice(-count);
}
