import { z } from "zod";
import { addDaysToYmd } from "../dates";
import { resultEvidence, resultsOf, type ActivityResult } from "./activity-result";
import { eventBrief, eventLegs, type TrainingEvent } from "./events";
import type { Figure } from "./figure";
import { stableId } from "./roadmap-candidate";
import { EVENT_SOON_DAYS } from "./week-read";

const sentence = z.string().trim().min(1).max(500);
export const raceReview = z.object({
  source: z.string(), date: z.string().date(), title: sentence,
  strength: sentence, development: sentence, next: sentence, check: sentence,
  goal: z.string().date().optional(), goalKey: z.string().optional(),
  lesson: sentence.optional(),
});
export type RaceReview = z.infer<typeof raceReview>;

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

const sourceOf = (result: ActivityResult) => stableId([result.startedAt, resultEvidence(result)]);
const goalKey = (event: TrainingEvent) => stableId([event.date, event.kind, event.name, event.target, event.distanceKm, event.goal,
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
        return { date: result.date, title: result.title, reportedFinish: result.finish, priorHypothesis: review?.development, lesson: review?.lesson };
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
      const next = related.find((event) => event.date > today && !event.goal) ?? related.find((event) => event.date > today);
      const ref = `race${i}`;
      const sameDay = related.filter((event) => event.date === result.date);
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
        nextEvent: next && { date: next.date, key: goalKey(next), name: next.name, kind: next.kind, target: next.target, distanceKm: next.distanceKm } };
    });
}

export type RaceBrief = Omit<ReturnType<typeof racesToReview>[number], "recordingId"> & {
  recorded: { countedAs: string; minutes: number; basis: string } | null;
  statedEffort?: { rpe: number; source: "watch" | "tapped" };
};
const assessment = z.object({ ref: z.string(), strength: sentence, development: sentence, next: sentence, check: sentence, lesson: sentence.optional() });
const sharedRace = z.object({ ref: z.string(), source: z.string(), title: sentence, date: z.string().date(),
  nextEvent: z.object({ date: z.string().date(), key: z.string() }).optional(), splits: z.array(z.unknown()), prior: racePlan.optional() });

export function readRaceReviews(value: unknown, races: unknown, render: (text: string, field: string, limit?: number) => string) {
  const shared = z.array(sharedRace).safeParse(races);
  const written = z.array(assessment).safeParse(value);
  if (!shared.success || !written.success || written.data.length !== shared.data.length) return null;
  const reviews: RaceReview[] = [];
  for (const race of shared.data) {
    const item = written.data.find((entry) => entry.ref === race.ref);
    if (!item || (race.prior && !item.lesson)) return null;
    const observations = `${item.strength} ${item.development}`;
    const refs = Array.from(`${observations} ${item.next} ${item.check}`.matchAll(/\{\{(race\d+)(Split|Difference|Finish)\d*\}\}/g));
    if (refs.some((match) => match[1] !== race.ref) ||
      (race.splits.length && !refs.some((match) => match[2] !== "Finish" && observations.includes(match[0])))) return null;
    const field = (key: "strength" | "development" | "next" | "check") => render(item[key], `${race.ref}.${key}`, 500);
    reviews.push({ source: race.source, date: race.date, title: race.title, ...(race.nextEvent ? { goal: race.nextEvent.date, goalKey: race.nextEvent.key } : {}),
      strength: field("strength"), development: field("development"), next: field("next"), check: field("check"),
      ...(race.prior && item.lesson ? { lesson: render(item.lesson, `${race.ref}.lesson`, 500) } : {}) });
  }
  return reviews;
}

/** Advice expires with the event or its source. Never use an undone or superseded result. */
export function sourcedReviews(reviews: readonly RaceReview[] | undefined, intake: Record<string, unknown>, today: string) {
  const sources = new Set(resultsOf(intake).filter((result) => result.competition && result.date <= today).map(sourceOf));
  return (reviews ?? []).filter((review) => sources.has(review.source));
}

export function applicableReviews(reviews: readonly RaceReview[] | undefined, intake: Record<string, unknown>, events: readonly TrainingEvent[], today: string) {
  return sourcedReviews(reviews, intake, today).filter((review) => review.goal
    ? events.some((event) => event.date === review.goal && event.date >= today && event.priority !== "C" && goalKey(event) === review.goalKey)
    : today <= addDaysToYmd(review.date, EVENT_SOON_DAYS));
}

/** Do not wait for a weekly note to use a newly confirmed result. */
export function racePlanning(reviews: readonly RaceReview[] | undefined, intake: Record<string, unknown>, events: readonly TrainingEvent[], today: string, plans?: readonly RacePlan[]) {
  const current = applicableReviews(reviews, intake, events, today);
  const valid = currentRacePlans(plans, events, today);
  const pending = racesToReview(intake, events, addDaysToYmd(today, -EVENT_SOON_DAYS), today, reviews, valid);
  return [...current.map(({ date, title, goal, strength, development, next, check, lesson }) =>
    ({ date, title, goal, strength, development, next, check, lesson, basis: "prior coach assessment; verify against activity_result" })),
  ...pending.map(({ date, title, nextEvent, comparisons, prior }) =>
    ({ date, title, nextEvent, comparisons, prior, basis: "new reported race; assess activity_result before planning" })),
  ...valid.filter((plan) => plan.event > today).map(({ event, writtenOn, pacing, nutrition, taper }) =>
    ({ date: event, writtenOn, pacing, nutrition, taper, basis: "pre-race advice; not a completed workout" }))];
}
export type RacePlanning = ReturnType<typeof racePlanning>;

export const RACE_TASK = 'Debrief each weekly.races result first. Return raceReviews:[{ref,strength,development,next,check}], one per race. These four short, second-person sentences appear before summary. Name the event, what held up and a specific development hypothesis. If there are splits, strength or development MUST cite a Split or Difference key for that race from weekly.figures using {{key}}. Compare like work only. State uncertainty if distances, station shares or conditions differ or are unknown. A slow station, rank or team result alone is not a weakness or a solo prediction. Compare the stated target only when known. Link next to nextEvent and its different demands; give a concrete training stimulus after recovery and a measurable check. If no comparable evidence, say what is unknown. Do not repeat the debrief in summary. Use change for any justified season adjustment, not an automatic increase.';

export const RACE_PLANNING = "Use raceReviews as hypotheses, not commands. Test against newer work and the next event's format. Translate a supported priority into a phase objective or an actual exercise, interval or sequence and explain the connection. If recovery, a limit or external programming takes precedence, preserve it and say when to revisit. Never add race splits as extra sessions.";
