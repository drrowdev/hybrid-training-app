import { addDaysISO } from "@hta/domain";
import { describe, expect, it } from "vitest";
import type { LoadWeek } from "./load-fusion";
import type { PlanVsActual } from "./plan-vs-actual";
import { MODALITIES, type ModalityMinutes } from "./progression-eval";
import { buildSkeleton } from "./progression-skeleton";
import { reviewSkeleton, skeletonAhead, withReviewSkeleton } from "./skeleton-review";
import { applyReviewReply, parseReviewReply } from "./weekly-review";
import { recordReview, startRoadmap } from "./roadmap-state";
import type { CoachPlan } from "./plan-eval";
import { coachSystemPrompt, REVIEW_SKELETON_RULES, SKELETON_RULES } from "./coach-prompts";

const recent = Array.from({ length: 8 }, () => ({ strength: 120, run: 60, swim: 60, hyrox: 30, mobility: 30 }));
const START = "2027-01-18";
const original = buildSkeleton({ start: START, races: ["2027-05-08"], recent });

const loadWeek = (weekStart: string, minutes: ModalityMinutes): LoadWeek => ({
  weekStart, sessions: 5, minutes: MODALITIES.reduce((sum, key) => sum + minutes[key], 0),
  byModality: { strength: minutes.strength, run: minutes.run, swim: minutes.swim, hyrox: minutes.hyrox, class: minutes.mobility }, load: {},
});
const review = (overrides: Partial<PlanVsActual> = {}): PlanVsActual => ({
  asOf: "2027-02-14", flags: [], running: { weeklyMinutes: [], lastWeekVsBeforePct: null }, weeks: [],
  signals: { sessionRpe: { recent: 7, before: 7, change: 0 } },
  ...overrides,
});
/** The athlete's weeks as the skeleton planned them, up to the week before `from`, then a review on the Sunday that ends the week before it. */
const followed = (upTo: number, scale = 1) => original.weeks.slice(0, upTo).map((week) => loadWeek(week.weekStart, Object.fromEntries(MODALITIES.map((key) => [key, Math.round((week.minutes[key] * scale) / 5) * 5])) as ModalityMinutes));
const FROM = original.weeks[4]!.weekStart;
const SUNDAY = addDaysISO(FROM, -1);

describe("a review inside the skeleton", () => {
  it("leaves the weeks as they were for an athlete who followed the plan, on the Sunday that ends the last week or in the middle of it", () => {
    const load = followed(4);
    expect(reviewSkeleton(original, { review: review(), load, today: SUNDAY, from: FROM })).toEqual(original);
    const midweek = followed(3);
    expect(reviewSkeleton(original, { review: review(), load: midweek, today: addDaysISO(original.weeks[3]!.weekStart, 3), from: FROM })).toEqual(original);
  });

  it("does not ease the next week because sessions felt harder, and takes the sessions missed in the week under way off it", () => {
    const harder = review({ flags: ["rpe_up", "low_adherence"], signals: { sessionRpe: { recent: 9, before: 7, change: 2 } } });
    expect(reviewSkeleton(original, { review: harder, load: followed(4), today: SUNDAY, from: FROM })).toEqual(original);
    const missed = review({ weeks: [{ weekStart: original.weeks[3]!.weekStart, planned: { sessions: 5, minutes: 200 }, actual: { sessions: 1, minutes: 60 }, missed: [{ where: "x", title: "x", modality: "strength", minutes: 120 }, { where: "y", title: "y", modality: "swim", minutes: 60 }], extra: [], adherence: 0.3 }] });
    const resumed = reviewSkeleton(original, { review: missed, load: followed(3), today: addDaysISO(original.weeks[3]!.weekStart, 4), from: FROM });
    expect(resumed.weeks.every((week, index) => week.total <= original.weeks[index]!.total)).toBe(true);
  });

  it("shows a review the weeks it may change, and nothing before", () => {
    const ahead = skeletonAhead(original, FROM);
    expect(ahead.weeks[0]!.weekStart).toBe(FROM);
    expect(ahead.phases.every((phase) => phase.endDate >= FROM)).toBe(true);
    const brief = withReviewSkeleton({ kind: "review", training: { asOf: SUNDAY } }, original, FROM) as { training: { asOf: string; skeleton: { weeks: { weekStart: string }[] } }; health?: unknown };
    expect(brief.training.asOf).toBe(SUNDAY);
    expect(brief.training.skeleton.weeks[0]!.weekStart).toBe(FROM);
    expect(brief.health).toBeUndefined();
  });

  it("tells the review the skeleton governs, in place of the plan's own, and reads and applies the weeks a review adjusts", () => {
    expect(coachSystemPrompt(false, ["review format"], false, true)).toContain(REVIEW_SKELETON_RULES[0]);
    expect(coachSystemPrompt(false, ["review format"], false, true)).not.toContain(SKELETON_RULES[1]);
    expect(coachSystemPrompt(false, ["review format"], false, false)).not.toContain(REVIEW_SKELETON_RULES[0]);
    const week = (weekStart: string): CoachPlan["detailedWeeks"][number] => ({ weekStart, days: { Mon: [{ modality: "strength", title: "Lift", minutes: 60, intensity: "moderate" }] } });
    const before: CoachPlan = { goalAssessment: "x", assumptions: [], questions: [], lifestyle: [], monitoring: [], phases: [{ name: "Base", startDate: START, endDate: "2027-05-08", emphasis: [], weeklyHours: 5, rationale: "" }], detailedWeeks: [week("2027-02-08"), week("2027-02-15")], adjustments: [{ weekStart: "2027-02-08", why: "travel" }] };
    const parsed = parseReviewReply(JSON.stringify({ goalAssessment: "Held.", assumptions: [], questions: [], lifestyle: [], monitoring: [], sessions: [], newWeeks: [], changes: [], adjustments: [{ weekStart: "2027-02-15", why: "ill on Tuesday" }, { weekStart: "2027-02-01", why: "past" }] }));
    if (!("reply" in parsed)) throw new Error(parsed.errors.join());
    const applied = applyReviewReply(before, parsed.reply, "2027-02-15");
    if (!("plan" in applied)) throw new Error(applied.errors.join());
    expect(applied.plan.adjustments).toEqual([{ weekStart: "2027-02-08", why: "travel" }, { weekStart: "2027-02-15", why: "ill on Tuesday" }]);
    expect(parseReviewReply(JSON.stringify({ goalAssessment: "x", assumptions: [], questions: [], lifestyle: [], monitoring: [], sessions: [], newWeeks: [], changes: [], adjustments: [{ weekStart: 5 }] }))).toEqual({ errors: ["review:adjustments"] });
  });

  it("keeps the skeleton the plan was written in with the roadmap, and a review never replaces it", () => {
    const plan: CoachPlan = { goalAssessment: "x", assumptions: [], questions: [], lifestyle: [], monitoring: [], phases: [], detailedWeeks: [] };
    const started = startRoadmap(plan, START, original);
    expect(started.skeleton).toBe(original);
    expect(recordReview(started, plan, { at: SUNDAY, evidence: [], changes: [] }).roadmap.skeleton).toBe(original);
    expect(startRoadmap(plan, START).skeleton).toBeUndefined();
    expect(recordReview(startRoadmap(plan, START), plan, { at: SUNDAY, evidence: [], changes: [] }).roadmap.skeleton).toBeUndefined();
  });
});