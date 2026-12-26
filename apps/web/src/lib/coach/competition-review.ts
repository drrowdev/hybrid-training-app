import { z } from "zod";
import { addDaysToYmd } from "../dates";
import { resultEvidence, resultsOf, type ActivityResult } from "./activity-result";
import { eventBrief, eventLegs, isOngoingGoal, relevantFrom, type TrainingEvent } from "./events";
import type { Figure } from "./figure";
import type { PhaseIntent } from "./roadmap-candidate";
import { stableId } from "./roadmap-candidate";
import { EVENT_SOON_DAYS } from "./week-read";
import { performanceDecision, RACE_FORMAT, type PerformanceContext } from "./performance";

const sentence = z.string().trim().min(1).max(500);
export const raceReview = z.object({
  source: z.string(), date: z.string().date(), title: sentence,
  strength: sentence, development: sentence, decision: performanceDecision.optional(),
  next: sentence.optional(), check: sentence.optional(), question: sentence.optional(),
  goal: z.string().date().optional(), goalKey: z.string().optional(),
  lesson: sentence.optional(),
});
export type RaceReview = z.infer<typeof raceReview>;

/** Keep the original review for history, but never carry superseded advice into another decision. */
export function reviewedWithAnswers(reviews: readonly RaceReview[] = [], performance: readonly PerformanceContext[] = []) {
  return reviews.map((review) => {
    const answer = performance.find((entry) => entry.ref === review.source)?.answer;
    if (!answer) return review;
    return { ...review, decision: answer.decision, development: answer.quote, next: undefined, check: undefined,
      lesson: undefined, question: undefined };
  });
}

// Compare elapsed times only. A repeated label does not establish equal
// distances, terrain, station workloads or responsibility in a team event.
function splitComparisons(splits: ReturnType<typeof resultEvidence>["splits"]) {
  const groups = new Map<string, { label: string; seconds: number; after?: string }[]>();
  splits.forEach(({ label, seconds }, index) => {
    const key = label.replace(/\s+#?\d+$/, "").trim().toLowerCase();
    if (!key) return;
    const group = groups.get(key) ?? [];
    group.push({ label, seconds, after: splits[index - 1]?.label });
    groups.set(key, group);
  });
  return [...groups.values()].flatMap((group) => {
    if (group.length < 2) return [];
    const last = group.at(-1)!;
    const earlier = group.slice(0, -1).map((entry) => entry.seconds);
    const mean = earlier.reduce((sum, seconds) => sum + seconds, 0) / earlier.length;
    return [{ first: group[0]!.label, through: group.at(-2)!.label, earlierMeanSeconds: Math.round(mean),
      earlierRangeSeconds: [Math.min(...earlier), Math.max(...earlier)], last,
      differenceSeconds: Math.round(last.seconds - mean), basis: "derived from reported split times, not pace" }];
  });
}

export const sourceOf = (result: ActivityResult) => stableId([result.startedAt, resultEvidence(result)]);
const goalKey = (event: TrainingEvent) => stableId([isOngoingGoal(event) ? "ongoing" : event.date, event.kind, event.name, event.target, event.distanceKm, event.goal,
  ...(event.triathlon ? [event.triathlon.swimM, event.triathlon.bikeKm, event.triathlon.runKm] : [])]);

const strategy = z.object({ expectation: sentence, premise: sentence, pacing: sentence, nutrition: sentence, taper: sentence });
export const racePlan = strategy.extend({ event: z.string().date(), key: z.string(), writtenOn: z.string().date(), stage: z.enum(["prepare", "race week"]) });
export type RacePlan = z.infer<typeof racePlan>;

/** The pre-start advice is frozen with its event, not reconstructed from the result. */
export function currentRacePlans(plans: readonly RacePlan[] | undefined, events: readonly TrainingEvent[], today: string) {
  return (plans ?? []).filter((plan) => plan.writtenOn <= today && plan.writtenOn < plan.event &&
    plan.event >= addDaysToYmd(today, -EVENT_SOON_DAYS) &&
    events.some((event) => !event.goal && event.priority !== "C" && goalKey(event) === plan.key));
}

export function racePreparation(events: readonly TrainingEvent[], plans: readonly RacePlan[], today: string, intake: Record<string, unknown> = {}, reviews: readonly RaceReview[] = []) {
  const results = resultsOf(intake).filter((result) => result.competition && result.date <= today);
  return events.flatMap((event) => {
    if (event.goal || event.priority === "C" || event.date <= today || event.date > addDaysToYmd(today, EVENT_SOON_DAYS)) return [];
    const key = goalKey(event);
    const previous = plans.find((plan) => plan.key === key);
    const stage = event.date <= addDaysToYmd(today, 7) ? "race week" as const : "prepare" as const;
    if (stage === previous?.stage) return [];
    const learning = results.filter((result) => event.kind !== "general" && eventLegs(event).some((leg) => leg === result.modality))
      .sort((a, b) => b.date.localeCompare(a.date)).slice(0, 2).map((result) => {
        const review = reviews.find((entry) => entry.source === sourceOf(result));
        return { date: result.date, title: result.title, reportedFinish: result.finish, decision: review?.decision,
          priorHypothesis: review?.decision === "dismiss" ? undefined : review?.development, lesson: review?.lesson };
      });
    return [{ key, stage, event: event.date, name: event.name, kind: event.kind, ...eventBrief(event), previous,
      ...(learning.length ? { learning } : {}) }];
  }).map((entry, i) => ({ ...entry, ref: `start${i}` }));
}

const planRequest = racePlan.pick({ key: true, event: true, stage: true }).extend({ ref: z.string() });
export function readRacePlans(value: unknown, requests: unknown, today: unknown, render: (text: string, field: string, limit?: number) => string) {
  const shared = planRequest.array().safeParse(requests);
  const written = strategy.extend({ ref: z.string() }).array().safeParse(value);
  if (!shared.success || !written.success || written.data.length !== shared.data.length || typeof today !== "string") return null;
  const plans: RacePlan[] = [];
  for (const { ref, key, event, stage } of shared.data) {
    const entry = written.data.find((item) => item.ref === ref);
    if (!entry || today >= event) return null;
    const field = (name: keyof z.infer<typeof strategy>) => render(entry[name], `${ref}.${name}`, 500);
    plans.push({ key, event, stage, writtenOn: today, expectation: field("expectation"), premise: field("premise"),
      pacing: field("pacing"), nutrition: field("nutrition"), taper: field("taper") });
  }
  return plans;
}

export const PRE_RACE_TASK = "For each weekly.racePreparation entry return racePlans:[{ref,expectation,premise,pacing,nutrition,taper}]. Write short second-person sentences for the athlete; they appear before summary. Name the event. Assess preparation and the remaining opportunity against specific logged work and event demands. State a testable expectation and its dated premise or what is unknown. Never invent a finish time, treat a goal as a prediction or infer readiness from minutes. Specify execution and pacing, only practised fuelling and hydration (if unknown, identify what to confirm, no new race-day experiments), and taper priorities respecting fixed sessions. In race week refine previous advice using newer evidence. No catch-up; use change for proposed plan edits. Do not repeat these sentences in summary.";

/** A late correction can still get a debrief on the next review. */
export function racesToReview(intake: Record<string, unknown>, events: readonly TrainingEvent[], from: string, today: string, previous: readonly RaceReview[] = [], plans: readonly RacePlan[] = []) {
  return resultsOf(intake).filter((result) => result.competition && result.date <= today
    && (result.date >= from || (result.reportedOn ?? result.date) >= from)
    && !previous.some((review) => review.source === sourceOf(result)))
    .map((result, i) => {
      const evidence = resultEvidence(result);
      const related = events.filter((event) => event.kind !== "general" && event.priority !== "C"
        && eventLegs(event).some((leg) => leg === result.modality));
      const next = related.find((event) => event.date > today && !event.goal)
        ?? related.find((event) => !isOngoingGoal(event) && event.date > today)
        ?? related.find((event) => isOngoingGoal(event) && (!event.from || event.from <= today));
      const ref = `race${i}`;
      const sameDay = related.filter((event) => !isOngoingGoal(event) && event.date === result.date);
      const prior = sameDay.length === 1 ? plans.find((plan) => plan.key === goalKey(sameDay[0]!)) : undefined;
      const figures: Figure[] = evidence.splits.map((split, n) => ({
        metric: `${ref}Split${n}`, value: split.seconds, unit: "seconds", period: result.date, basis: "stated",
        premise: `${result.title}: ${split.label}`, phrase: `${split.label} (${split.time})`,
      }));
      if (evidence.finishSeconds !== undefined) figures.push({ metric: `${ref}Finish`, value: evidence.finishSeconds, unit: "seconds",
        period: result.date, basis: "stated", premise: `${result.title}: reported finish`, phrase: `your reported finish of ${result.finish}` });
      const comparisons = splitComparisons(evidence.splits);
      for (const [n, entry] of comparisons.entries()) {
        figures.push({ metric: `${ref}Difference${n}`, value: entry.differenceSeconds, unit: "seconds", period: result.date,
          basis: "derived", premise: `${result.title}: ${entry.last.label} vs ${entry.first} through ${entry.through}`,
          phrase: `${entry.last.label} was ${entry.differenceSeconds === 0 ? "level with" : `${Math.abs(entry.differenceSeconds)} seconds ${entry.differenceSeconds > 0 ? "longer" : "shorter"} than`} the average of ${entry.first} through ${entry.through}` });
      }
      return { ref, recordingId: result.activityId, source: sourceOf(result), ...evidence, comparisons, figures,
        statedTarget: sameDay.length === 1 ? sameDay[0]!.target : undefined, prior,
        nextEvent: next && { ...(isOngoingGoal(next) ? { blockThrough: next.date } : { date: next.date }),
          key: goalKey(next), name: next.name, kind: next.kind, target: next.target, distanceKm: next.distanceKm } };
    });
}

export type RaceBrief = Omit<ReturnType<typeof racesToReview>[number], "recordingId"> & {
  disposition?: RaceReview["decision"];
  recorded: { countedAs: string; minutes: number; basis: string } | null;
  statedEffort?: { rpe: number; source: "watch" | "tapped" };
};
const assessment = raceReview.pick({ strength: true, development: true, next: true, check: true, question: true, lesson: true })
  .extend({ ref: z.string(), decision: performanceDecision });
const sharedRace = z.object({ ref: z.string(), source: z.string(), title: sentence, date: z.string().date(),
  disposition: performanceDecision.optional(),
  nextEvent: z.union([z.object({ date: z.string().date(), key: z.string() }),
    z.object({ blockThrough: z.string().date(), key: z.string() }).transform(({ blockThrough, key }) => ({ date: blockThrough, key }))]).optional(),
  splits: z.array(z.unknown()), prior: racePlan.optional() });

export function readRaceReviews(value: unknown, races: unknown, render: (text: string, field: string, limit?: number) => string) {
  const shared = z.array(sharedRace).safeParse(races);
  const written = z.array(assessment).safeParse(value);
  if (!shared.success || !written.success || written.data.length !== shared.data.length) return null;
  const reviews: RaceReview[] = [];
  for (const race of shared.data) {
    const item = written.data.find((entry) => entry.ref === race.ref);
    if (!item || (race.prior && !item.lesson)) return null;
    if (race.disposition && item.decision !== race.disposition) return null;
    if ((item.decision === "ask") !== !!item.question ||
      (item.decision === "act" ? !item.next || !item.check : item.next || item.check)) return null;
    const observations = `${item.strength} ${item.development}`;
    const refs = Array.from([observations, item.next, item.check, item.question, item.lesson].join(" ").matchAll(/\{\{(race\d+)(Split|Difference|Finish)\d*\}\}/g));
    if (refs.some((match) => match[1] !== race.ref) ||
      (race.splits.length && !refs.some((match) => match[2] !== "Finish" && observations.includes(match[0])))) return null;
    const field = (key: keyof typeof item, text: string) => render(text, `${race.ref}.${key}`, 500);
    reviews.push({ source: race.source, date: race.date, title: race.title, ...(race.nextEvent ? { goal: race.nextEvent.date, goalKey: race.nextEvent.key } : {}),
      decision: item.decision, strength: field("strength", item.strength), development: field("development", item.development),
      ...(item.question ? { question: field("question", item.question) } : {}),
      ...(item.next && item.check ? { next: field("next", item.next), check: field("check", item.check) } : {}),
      ...(race.prior && item.lesson ? { lesson: render(item.lesson, `${race.ref}.lesson`, 500) } : {}) });
  }
  return reviews;
}

/** Never use an undone or superseded result. */
export function sourcedReviews(reviews: readonly RaceReview[] | undefined, intake: Record<string, unknown>, today: string) {
  const sources = new Set(resultsOf(intake).filter((result) => result.competition && result.date <= today).map(sourceOf));
  return (reviews ?? []).filter((review) => sources.has(review.source));
}

export function applicableReviews(reviews: readonly RaceReview[] | undefined, intake: Record<string, unknown>, events: readonly TrainingEvent[], today: string) {
  // An ongoing goal has no expiry of its own. Bound its advice by the usual
  // review window, not by a movable block date. Older keys included that date.
  return sourcedReviews(reviews, intake, today).filter((review) => review.goal
    ? events.some((event) => {
      if (!relevantFrom(event, today) || event.priority === "C") return false;
      if (!isOngoingGoal(event)) return event.date === review.goal && goalKey(event) === review.goalKey;
      if ((event.from && event.from > today) || today > addDaysToYmd(review.date, EVENT_SOON_DAYS)) return false;
      return goalKey(event) === review.goalKey || (event.date === review.goal && goalKey({ ...event, horizon: undefined }) === review.goalKey);
    })
    : today <= addDaysToYmd(review.date, EVENT_SOON_DAYS));
}

/** Do not wait for a weekly note to use a newly confirmed result. */
export function racePlanning(reviews: readonly RaceReview[] | undefined, intake: Record<string, unknown>, events: readonly TrainingEvent[], today: string, plans?: readonly RacePlan[], performance?: readonly PerformanceContext[]) {
  const current = reviewedWithAnswers(applicableReviews(reviews, intake, events, today), performance);
  const valid = currentRacePlans(plans, events, today);
  const pending = racesToReview(intake, events, addDaysToYmd(today, -EVENT_SOON_DAYS), today, reviews, valid);
  const sources = new Map(resultsOf(intake).map((result) => [sourceOf(result), result]));
  return [...current.map(({ source, date, title, goal, strength, development, next, check, lesson, decision }) => {
    const context = performance?.find((entry) => entry.ref === source);
    const result = sources.get(source);
    return { date, title, goal, strength, decision, answer: context?.answer, source,
      ...(result ? { comparisons: splitComparisons(resultEvidence(result).splits) } : {}),
      ...(!context?.answer && decision !== "dismiss" ? { development, lesson, ...(decision === "act" ? { next, check } : {}) } : {}),
      basis: "prior coach assessment; verify against activity_result" };
  }),
  ...pending.map(({ source, date, title, nextEvent, comparisons, prior }) => {
    const context = performance?.find((entry) => entry.ref === source);
    return { source, date, title, nextEvent, comparisons, prior, answer: context?.answer,
      decision: context?.answer?.decision ?? (context?.question ? "ask" : undefined), basis: "new reported race; assess activity_result before planning" };
  }),
  ...valid.filter((plan) => plan.event > today).map(({ event, writtenOn, pacing, nutrition, taper }) =>
    ({ date: event, writtenOn, pacing, nutrition, taper, basis: "pre-race advice; not a completed workout" }))];
}
export type RacePlanning = ReturnType<typeof racePlanning>;

/** A later answer or corrected recording supersedes a previously accepted focus. */
export function phaseRaceFocus(phase: PhaseIntent | undefined, intake: Record<string, unknown>, performance?: readonly PerformanceContext[]) {
  const focus = phase?.raceFocus;
  if (!focus || !resultsOf(intake).some((result) => result.competition && sourceOf(result) === focus.source)) return undefined;
  const answer = performance?.find((entry) => entry.ref === focus.source)?.answer;
  return answer?.decision !== "dismiss" && answer?.quote === focus.quote ? focus : undefined;
}

export function bindRaceFocus(phases: PhaseIntent[], reviews: RacePlanning): boolean {
  for (const phase of phases) {
    const focus = phase.raceFocus;
    if (focus === undefined) continue;
    if (!focus || typeof focus.why !== "string" || !focus.why.trim() || focus.why.length > 300) return false;
    const race = reviews.find((entry) => "source" in entry && entry.source === focus.source);
    if (!race || !("decision" in race) || (race.decision !== "act" && !(race.decision === "monitor" && race.answer))) return false;
    phase.raceFocus = { source: focus.source, why: focus.why, ...(race.answer ? { quote: race.answer.quote } : {}) };
  }
  return true;
}

export const RACE_PHASE = "Use raceFocus:{source,why} only for raceReviews with decision act, or monitor with an explicit answer on that review. A separate training report can justify changing a workout, not attributing it to an unanswered race finding. Otherwise omit raceFocus. Explain why in everyday language. Do not imply a change unless the phase includes it. Never show internal decision names to the athlete.";

export const RACE_TASK = `${RACE_FORMAT} Debrief each weekly.races result first. Return raceReviews:[{ref,strength,development,decision}], one per race. Name the event, what held up and what the evidence does or does not explain for nextEvent. If splits exist, cite a Split or Difference key using {{key}} in strength or development. A team result or rank alone is not an individual weakness. Compare only known targets. Follow disposition when supplied. Choose ask (add question, not in questions, only if not asked before), monitor (observe ordinary sessions), dismiss (no intervention), or act (only then add next and check: supported training and a measurable outcome). No workout, suggestion or change for an unresolved finding. Keep within the weekly question limit, prioritising health. Do not repeat the debrief in summary.`;

export const RACE_PLANNING = `${RACE_FORMAT} Use raceReviews as hypotheses. Athlete answers supersede earlier interpretations. Do not prescribe tests for unresolved findings. Respect recovery and external programming. Never add race splits as extra sessions.`;
