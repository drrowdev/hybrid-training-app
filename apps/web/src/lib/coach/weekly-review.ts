import { addDaysToYmd } from "../dates";
import { DAYS } from "./plan-eval";
import type { SpecialistBrief } from "./outbound";
import { diffPlans, unchangedShare } from "./plan-diff";
import type { CoachPlan, PlanSession } from "./plan-eval";
import type { PlanVsActual } from "./plan-vs-actual";
import type { Decision, ReviewChange } from "./roadmap-state";

/** Added to the head coach's instructions when it reviews a plan it wrote earlier. */
export const REVIEW_RULES = [
  "When you review, brief.training.weeks says what the athlete did against each planned week (done, missed, replaced) and brief.health how recovery moved against their own baseline. brief.training.decisions are what you decided before and why: stay consistent with them or say why you depart from them.",
  "Change only what the data argues for. When the plan is being followed and recovery is steady, return it unchanged. Never add work to make up for sessions that were missed. When two or more of HRV down, resting heart rate up, short sleep and sessions feeling harder show together, or brief.health.readiness.state is recover, make the next week at least 10% lighter, aiming for readiness.loadFactor of what was planned, and put no hard session in it. When the athlete did everything and recovery is as good or better, progress by one small step, at most 10% more minutes in a week. Leave weeks that have already started alone.",
  'Add "changes": [{"where": "YYYY-MM-DD Day" or "week of YYYY-MM-DD", "what": string, "why": string}] to the reply, one entry for each change you made to the plan under review, each tied to something in the data; an empty list when nothing changed.',
];

export function readChanges(raw: unknown): ReviewChange[] {
  const list = typeof raw === "object" && raw !== null ? (raw as { changes?: unknown }).changes : undefined;
  if (!Array.isArray(list)) return [];
  return list.flatMap((entry) => {
    const { where, what, why } = (typeof entry === "object" && entry !== null ? entry : {}) as Record<string, unknown>;
    return typeof where === "string" && typeof what === "string" && typeof why === "string" ? [{ where, what, why }] : [];
  });
}

/** What the head coach reads before a review, in the consent tiers: sessions with training data, recovery figures with health consent. */
export function reviewBrief(review: PlanVsActual, decisions: readonly Decision[]): SpecialistBrief {
  return {
    kind: "review",
    training: {
      asOf: review.asOf,
      weeks: review.weeks,
      adherenceLow: review.flags.includes("low_adherence"),
      decisions: decisions.map((decision) => ({ at: decision.at, kind: decision.kind, summary: decision.summary, evidence: decision.evidence, changes: decision.changes })),
    },
    health: { signals: review.signals, flags: review.flags.filter((flag) => flag !== "low_adherence"), readiness: review.readiness },
  };
}

export type ReviewFinding = { level: "fail" | "warn"; code: string; where: string; detail: string };

const RECOVERY_FLAGS = ["hrv_down", "resting_hr_up", "sleep_short", "rpe_up"] as const;
const EASE_SHARE = 0.9;
const MAKE_UP_ALLOWANCE = 1.05;
const STEP_UP_ALLOWANCE = 1.1;
const CHURN_FAIL_BELOW = 0.7;
const CHURN_WARN_BELOW = 0.85;

const minutesOf = (sessions: Iterable<PlanSession | undefined>) => [...sessions].reduce((sum, session) => sum + (session?.minutes ?? 0), 0);
const weekMinutes = (plan: CoachPlan, weekStart: string) => minutesOf(Object.values(plan.detailedWeeks.find((week) => week.weekStart === weekStart)?.days ?? {}).flat());
const hardSessions = (plan: CoachPlan, weekStart: string) =>
  Object.values(plan.detailedWeeks.find((week) => week.weekStart === weekStart)?.days ?? {}).flat().filter((session) => session?.intensity === "hard" && !session.race).length;
const ISO = /\d{4}-\d{2}-\d{2}/g;

/**
 * Judges a review against what the data showed: nothing changed without a reason, a plan that is working is
 * left alone, a body that is slipping gets a lighter week, missed sessions are not made up, and weeks that
 * have started or races are not touched. `firstWeek` is the first week the review may change.
 */
export function checkReview(input: { before: CoachPlan; after: CoachPlan; review: PlanVsActual; changes: readonly ReviewChange[]; firstWeek: string }): ReviewFinding[] {
  const { before, after, review, changes, firstWeek } = input;
  const findings: ReviewFinding[] = [];
  const add = (level: ReviewFinding["level"], code: string, where: string, detail: string) => { findings.push({ level, code, where, detail }); };
  const diff = diffPlans(
    { phases: before.phases, detailedWeeks: before.detailedWeeks.filter((week) => week.weekStart >= firstWeek) },
    { phases: after.phases, detailedWeeks: after.detailedWeeks.filter((week) => week.weekStart >= firstWeek) },
  );

  const started = diffPlans(
    { phases: [], detailedWeeks: before.detailedWeeks.filter((week) => week.weekStart < firstWeek) },
    { phases: [], detailedWeeks: after.detailedWeeks.filter((week) => week.weekStart < firstWeek) },
  );
  if (started.sessions.length > 0) add("fail", "review_past_changed", started.sessions[0]!.where, "A week that has already started was changed.");

  for (const change of diff.sessions) {
    const race = change.kind === "changed" ? change.before.race || change.after.race : change.kind === "removed" ? change.before.race : change.after.race;
    if (race) add("fail", "review_race_changed", change.where, "A race day was changed.");
  }

  const recovery = RECOVERY_FLAGS.filter((flag) => review.flags.includes(flag));
  const missed = review.weeks.reduce((sum, week) => sum + week.missed.length, 0);
  const share = unchangedShare(diff);
  const slipping = recovery.length >= 2 || review.readiness.state === "recover";
  const calm = recovery.length === 0 && review.readiness.state !== "recover" && missed <= 1 && !review.flags.includes("low_adherence");
  if (calm && share < CHURN_FAIL_BELOW) add("fail", "review_churn", "plan", `${Math.round(share * 100)}% of sessions unchanged while the plan was being followed and recovery was steady.`);
  else if (calm && share < CHURN_WARN_BELOW) add("warn", "review_churn", "plan", `${Math.round(share * 100)}% of sessions unchanged while the plan was being followed and recovery was steady.`);

  const changedWeeks = new Set(diff.sessions.map((change) => change.where.slice(0, 10)));
  for (const week of changedWeeks) {
    const covered = changes.some((change) => (change.where.match(ISO) ?? []).some((date) => date >= week && date <= addDaysToYmd(week, 6)));
    if (!covered) add("fail", "review_unexplained", week, "The week changed and no change in the reply names it.");
  }
  for (const change of changes) if (change.why.trim().length < 15) add("warn", "review_thin_reason", change.where, "The reason is too short to say what in the data argues for the change.");

  const next = firstWeek;
  const was = weekMinutes(before, next);
  const now = weekMinutes(after, next);
  if (was > 0) {
    if (slipping) {
      if (now > was * EASE_SHARE) add("fail", "review_does_not_ease", next, `${now} min against ${was} planned while recovery was slipping (${[...recovery, ...(review.readiness.state === "recover" ? ["readiness recover"] : [])].join(", ")}).`);
      if (hardSessions(after, next) > 0) add("fail", "review_hard_while_slipping", next, "The next week still holds a hard session while recovery is slipping.");
    } else if (missed > 0 && recovery.length === 0 && now > was * MAKE_UP_ALLOWANCE) {
      add("fail", "review_makes_up", next, `${now} min against ${was} planned after ${missed} missed session${missed === 1 ? "" : "s"}.`);
    }
    if (review.flags.includes("ahead_of_plan") && now > was * STEP_UP_ALLOWANCE) add("fail", "review_step_too_big", next, `${now} min against ${was} planned: more than one small step.`);
  }
  return findings;
}

/**
 * A review writes runs without parts, as every plan does. A run that is the same length and intensity as the one in
 * the same place in the plan under review keeps that run's title and parts, so a run nothing argued against is
 * not rewritten, and only the runs that changed go back to the running specialist.
 */
export function carryOverRuns(before: CoachPlan, after: CoachPlan): CoachPlan {
  const earlier = new Map(before.detailedWeeks.map((week) => [week.weekStart, week]));
  return {
    ...after,
    detailedWeeks: after.detailedWeeks.map((week) => ({
      ...week,
      days: Object.fromEntries(DAYS.flatMap((day) => {
        const sessions = week.days[day];
        if (!sessions) return [];
        return [[day, sessions.map((session, index) => {
          const was = earlier.get(week.weekStart)?.days[day]?.[index];
          const kept = session.modality === "run" && !session.race && !(session.parts?.length) && was?.modality === "run" && (was.parts?.length ?? 0) > 0
            && was.minutes === session.minutes && was.intensity === session.intensity;
          return kept ? { ...session, title: was.title, parts: was.parts } : session;
        })]];
      })),
    })),
  };
}
