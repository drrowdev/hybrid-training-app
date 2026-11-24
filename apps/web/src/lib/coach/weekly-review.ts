import { addDaysToYmd } from "../dates";
import { DAYS, parsePlan, type Day, type PlanPhase, type PlanWeek } from "./plan-eval";
import type { SpecialistBrief } from "./outbound";
import { diffPlans, unchangedShare } from "./plan-diff";
import type { CoachPlan, PlanSession } from "./plan-eval";
import type { PlanVsActual } from "./plan-vs-actual";
import type { Decision, ReviewChange } from "./roadmap-state";

/** What the head coach is told when it reviews a plan it wrote earlier. A review answers with changes, never with the whole plan. */
export const REVIEW_RULES = [
  "When you review, brief.training.weeks says what the athlete did against each planned week (done, missed, replaced) and brief.health how recovery moved against their own baseline. brief.training.decisions are what you decided before and why: stay consistent with them or say why you depart from them.",
  "Change only what the data argues for. When the plan is being followed and recovery is steady, change nothing: an empty sessions list is a good answer. Never add work to make up for sessions that were missed. When sessions were missed and recovery is steady, take the plan up where it was: the next week as planned, at most 15% lighter when more than half of last week was missed, and ask why in questions; do not rebuild from a lower dose than the athlete's fitness needs. When two or more of HRV down, resting heart rate up, short sleep and sessions feeling harder show together, or brief.health.readiness.state is recover, make the next week at least 10% lighter, aiming for readiness.loadFactor of what was planned, and put no hard session in it. When the athlete did everything and recovery is as good or better, progress by one small step, at most 10% more minutes in a week. Weeks that have already started are not touched.",
  'Reply with one JSON object only, no prose around it: {"goalAssessment": string, "assumptions": string[], "questions": string[], "lifestyle": string[], "monitoring": string[], "sessions": [{"weekStart": "YYYY-MM-DD", "day": "Mon", "index": 0, "action": "replace" or "add" or "remove", "session": {"modality": "strength|run|hyrox|swim|mobility", "title": string, "minutes": integer, "intensity": "easy|moderate|hard", "parts": [...]}}], "newWeeks": [{"weekStart": "YYYY-MM-DD", "days": {"Mon": [session], ...}}], "phases": [the whole list, only when you change a phase], "changes": [{"where": "YYYY-MM-DD Day" or "week of YYYY-MM-DD", "what": string, "why": string}]}.',
  `index is the session's place among that day's sessions in currentPlan, counting from 0. A session in "sessions" is the whole session as it should now be; leave out "session" for remove. Give each change one entry in "changes", tied to something in the data. Leave out "phases" when no phase changes, and "newWeeks" when there is none to write.`,
];

export type ReviewPatch = { weekStart: string; day: Day; index: number; action: "replace" | "add" | "remove"; session?: PlanSession };
export type ReviewReply = {
  goalAssessment: string; assumptions: string[]; questions: string[]; lifestyle: string[]; monitoring: string[];
  sessions: ReviewPatch[]; newWeeks: PlanWeek[]; phases?: PlanPhase[]; changes: ReviewChange[];
  /** Weeks that differ from the skeleton, each with the reason; only with a skeleton. */
  adjustments?: { weekStart: string; why: string }[];
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every((entry) => typeof entry === "string");

/** Reads a review's reply; anything that does not fit is reported, never repaired. */
export function parseReviewReply(text: string): { reply: ReviewReply } | { errors: string[] } {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return { errors: ["review:no_json"] };
  let raw: unknown;
  try { raw = JSON.parse(text.slice(start, end + 1)); } catch { return { errors: ["review:invalid_json"] }; }
  if (!isRecord(raw)) return { errors: ["review:not_object"] };
  const errors: string[] = [];
  if (typeof raw["goalAssessment"] !== "string" || raw["goalAssessment"].trim() === "") errors.push("review:goalAssessment");
  for (const key of ["assumptions", "questions", "lifestyle", "monitoring"] as const) if (!isStrings(raw[key])) errors.push(`review:${key}`);
  const sessions = raw["sessions"] ?? [];
  if (!Array.isArray(sessions) || !sessions.every((entry) => isRecord(entry) && typeof entry["weekStart"] === "string" && (DAYS as readonly string[]).includes(entry["day"] as string)
    && Number.isInteger(entry["index"]) && ["replace", "add", "remove"].includes(entry["action"] as string) && (entry["action"] === "remove" || isRecord(entry["session"])))) errors.push("review:sessions");
  const newWeeks = raw["newWeeks"] ?? [];
  if (!Array.isArray(newWeeks) || !newWeeks.every((week) => isRecord(week) && typeof week["weekStart"] === "string" && isRecord(week["days"]))) errors.push("review:newWeeks");
  if (raw["phases"] !== undefined && !Array.isArray(raw["phases"])) errors.push("review:phases");
  const adjustments = raw["adjustments"];
  if (adjustments !== undefined && !(Array.isArray(adjustments) && adjustments.every((entry) => isRecord(entry) && typeof entry["weekStart"] === "string" && typeof entry["why"] === "string"))) errors.push("review:adjustments");
  if (errors.length > 0) return { errors };
  return {
    reply: {
      goalAssessment: raw["goalAssessment"] as string, assumptions: raw["assumptions"] as string[], questions: raw["questions"] as string[],
      lifestyle: raw["lifestyle"] as string[], monitoring: raw["monitoring"] as string[], sessions: sessions as ReviewPatch[], newWeeks: newWeeks as PlanWeek[],
      ...(raw["phases"] !== undefined ? { phases: raw["phases"] as PlanPhase[] } : {}), changes: readChanges(raw),
      ...(adjustments !== undefined ? { adjustments: adjustments as { weekStart: string; why: string }[] } : {}),
    },
  };
}

/**
 * Applies a review's changes to the plan it reviewed. Everything the review does not name stays exactly as it was,
 * so a review cannot churn a plan; a change to a week that has started, or to a session that is not there, is an error.
 */
export function applyReviewReply(before: CoachPlan, reply: ReviewReply, firstWeek: string): { plan: CoachPlan } | { errors: string[] } {
  const errors: string[] = [];
  const weeks = new Map<string, PlanWeek>(before.detailedWeeks.map((week) => [week.weekStart, { weekStart: week.weekStart, days: Object.fromEntries(Object.entries(week.days).map(([day, sessions]) => [day, [...(sessions ?? [])]])) }]));
  const removals: ReviewPatch[] = [];
  for (const patch of reply.sessions) {
    const where = `${patch.weekStart} ${patch.day} #${patch.index}`;
    const week = weeks.get(patch.weekStart);
    if (!week) { errors.push(`review:unknown_week ${where}`); continue; }
    if (patch.weekStart < firstWeek) { errors.push(`review:past_week ${where}`); continue; }
    const list = (week.days[patch.day] ??= []);
    if (patch.action === "add") list.push(patch.session!);
    else if (!list[patch.index]) errors.push(`review:no_session ${where}`);
    else if (patch.action === "replace") list[patch.index] = patch.session!;
    else removals.push(patch);
  }
  for (const patch of [...removals].sort((a, b) => b.index - a.index)) weeks.get(patch.weekStart)!.days[patch.day]!.splice(patch.index, 1);
  for (const week of reply.newWeeks) {
    if (weeks.has(week.weekStart)) errors.push(`review:week_exists ${week.weekStart}`);
    else weeks.set(week.weekStart, week);
  }
  const detailedWeeks = [...weeks.values()].sort((a, b) => a.weekStart.localeCompare(b.weekStart)).map((week) => ({
    ...week, days: Object.fromEntries(Object.entries(week.days).filter(([, sessions]) => (sessions ?? []).length > 0)),
  }));
  // The weeks that have started keep the adjustments they had; the weeks reviewed have the ones the review lists.
  const adjustments = [...(before.adjustments ?? []).filter((entry) => entry.weekStart < firstWeek), ...(reply.adjustments ?? []).filter((entry) => entry.weekStart >= firstWeek)];
  const { adjustments: _earlier, ...rest } = before;
  const plan: CoachPlan = {
    ...rest, goalAssessment: reply.goalAssessment, assumptions: reply.assumptions, questions: reply.questions, lifestyle: reply.lifestyle, monitoring: reply.monitoring,
    phases: reply.phases ?? before.phases, detailedWeeks, ...(adjustments.length > 0 ? { adjustments } : {}),
  };
  const shape = parsePlan(JSON.stringify(plan));
  if ("errors" in shape) errors.push(...shape.errors);
  return errors.length > 0 ? { errors } : { plan };
}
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
      running: review.running, runRampHigh: review.flags.includes("run_ramp_high"),
      decisions: decisions.map((decision) => ({ at: decision.at, kind: decision.kind, summary: decision.summary, evidence: decision.evidence, changes: decision.changes })),
    },
    health: { signals: review.signals, flags: review.flags.filter((flag) => flag !== "low_adherence" && flag !== "run_ramp_high"), readiness: review.readiness },
  };
}

export type ReviewFinding = { level: "fail" | "warn"; code: string; where: string; detail: string };

const RECOVERY_FLAGS = ["hrv_down", "resting_hr_up", "sleep_short", "rpe_up"] as const;
const EASE_SHARE = 0.9;

/** Recovery is slipping: two or more of the recovery signals together, or readiness says recover. */
export function isSlipping(review: PlanVsActual): boolean {
  return RECOVERY_FLAGS.filter((flag) => review.flags.includes(flag)).length >= 2 || review.readiness.state === "recover";
}

/** How much of what was planned the next week is: readiness's own factor, and at least a tenth lighter while recovery is slipping. */
export function reviewLoadFactor(review: PlanVsActual): number {
  return isSlipping(review) ? Math.min(review.readiness.loadFactor, EASE_SHARE) : review.readiness.loadFactor;
}
const MAKE_UP_ALLOWANCE = 1.05;
const STEP_UP_ALLOWANCE = 1.1;
const CHURN_FAIL_BELOW = 0.7;
const CHURN_WARN_BELOW = 0.85;
const OVERCUT_BELOW = 0.8;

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
  const slipping = isSlipping(review);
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
    if (!slipping && recovery.length === 0 && now < was * OVERCUT_BELOW) add("fail", "review_overcut", next, `${now} min against ${was} planned with recovery steady: more than 20% lighter.`);
    if (review.flags.includes("ahead_of_plan") && now > was * STEP_UP_ALLOWANCE) add("fail", "review_step_too_big", next, `${now} min against ${was} planned: more than one small step.`);
  }
  return findings;
}
