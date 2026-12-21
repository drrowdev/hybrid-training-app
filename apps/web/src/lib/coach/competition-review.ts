import { z } from "zod";
import { addDaysToYmd } from "../dates";
import { resultEvidence, resultsOf, type ActivityResult } from "./activity-result";
import { eventLegs, type TrainingEvent } from "./events";
import type { Figure } from "./figure";
import { stableId } from "./roadmap-candidate";
import { EVENT_SOON_DAYS } from "./week-read";

const sentence = z.string().trim().min(1).max(500);
export const raceReview = z.object({
  source: z.string(), date: z.string().date(), title: sentence,
  strength: sentence, development: sentence, next: sentence, check: sentence,
  goal: z.string().date().optional(), goalKey: z.string().optional(),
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
const goalKey = (event: TrainingEvent) => stableId([event.date, event.kind, event.name, event.target, event.distanceKm, event.goal]);

/** A late correction can still get a debrief on the next review. */
export function racesToReview(intake: Record<string, unknown>, events: readonly TrainingEvent[], from: string, today: string, previous: readonly RaceReview[] = []) {
  return resultsOf(intake).filter((result) => result.competition && result.date <= today
    && (result.date >= from || (result.reportedOn ?? result.date) >= from)
    && !previous.some((review) => review.source === sourceOf(result)))
    .map((result, i) => {
      const evidence = resultEvidence(result);
      const related = events.filter((event) => event.kind !== "general" && event.priority !== "C"
        && eventLegs(event).some((leg) => leg === result.modality));
      const next = related.find((event) => event.date > today && !event.goal) ?? related.find((event) => event.date > today);
      const ref = `race${i}`;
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
        statedTarget: related.find((event) => event.date === result.date)?.target,
        nextEvent: next && { date: next.date, key: goalKey(next), name: next.name, kind: next.kind, target: next.target, distanceKm: next.distanceKm } };
    });
}

export type RaceBrief = Omit<ReturnType<typeof racesToReview>[number], "recordingId"> & {
  recorded: { countedAs: string; minutes: number; basis: string } | null;
};
const assessment = z.object({ ref: z.string(), strength: sentence, development: sentence, next: sentence, check: sentence });
const sharedRace = z.object({ ref: z.string(), source: z.string(), title: sentence, date: z.string().date(),
  nextEvent: z.object({ date: z.string().date(), key: z.string() }).optional(), splits: z.array(z.unknown()) });

export function readRaceReviews(value: unknown, races: unknown, render: (text: string, field: string, limit?: number) => string) {
  const shared = z.array(sharedRace).safeParse(races);
  const written = z.array(assessment).safeParse(value);
  if (!shared.success || !written.success || written.data.length !== shared.data.length) return null;
  const reviews: RaceReview[] = [];
  for (const race of shared.data) {
    const item = written.data.find((entry) => entry.ref === race.ref);
    if (!item) return null;
    const observations = `${item.strength} ${item.development}`;
    const refs = Array.from(`${observations} ${item.next} ${item.check}`.matchAll(/\{\{(race\d+)(Split|Difference|Finish)\d*\}\}/g));
    if (refs.some((match) => match[1] !== race.ref) ||
      (race.splits.length && !refs.some((match) => match[2] !== "Finish" && observations.includes(match[0])))) return null;
    const field = (key: "strength" | "development" | "next" | "check") => render(item[key], `${race.ref}.${key}`, 500);
    reviews.push({ source: race.source, date: race.date, title: race.title, ...(race.nextEvent ? { goal: race.nextEvent.date, goalKey: race.nextEvent.key } : {}),
      strength: field("strength"), development: field("development"), next: field("next"), check: field("check") });
  }
  return reviews;
}

/** Advice expires with the event or its source. Never use an undone or superseded result. */
export function applicableReviews(reviews: readonly RaceReview[] | undefined, intake: Record<string, unknown>, events: readonly TrainingEvent[], today: string) {
  const sources = new Set(resultsOf(intake).filter((result) => result.competition && result.date <= today).map(sourceOf));
  return (reviews ?? []).filter((review) => sources.has(review.source) && (review.goal
    ? events.some((event) => event.date === review.goal && event.date >= today && event.priority !== "C" && goalKey(event) === review.goalKey)
    : today <= addDaysToYmd(review.date, EVENT_SOON_DAYS)));
}

/** Do not wait for a weekly note to use a newly confirmed result. */
export function racePlanning(reviews: readonly RaceReview[] | undefined, intake: Record<string, unknown>, events: readonly TrainingEvent[], today: string) {
  const current = applicableReviews(reviews, intake, events, today);
  const pending = racesToReview(intake, events, addDaysToYmd(today, -EVENT_SOON_DAYS), today, reviews);
  return [...current.map(({ date, title, goal, strength, development, next, check }) =>
    ({ date, title, goal, strength, development, next, check, basis: "prior coach assessment; verify against activity_result" })),
  ...pending.map(({ date, title, nextEvent, comparisons }) =>
    ({ date, title, nextEvent, comparisons, basis: "new reported race; assess activity_result before planning" }))];
}
export type RacePlanning = ReturnType<typeof racePlanning>;

export const RACE_TASK = 'Debrief each weekly.races result first. Return raceReviews:[{ref,strength,development,next,check}], one per race. These four short, second-person sentences appear before summary. Name the event, what held up and a specific development hypothesis. If there are splits, strength or development MUST cite a Split or Difference key for that race from weekly.figures using {{key}}. Compare like work only. State uncertainty if distances, station shares or conditions differ or are unknown. A slow station, rank or team result alone is not a weakness or a solo prediction. Compare the stated target only when known. Link next to nextEvent and its different demands; give a concrete training stimulus after recovery and a measurable check. If no comparable evidence, say what is unknown. Do not repeat the debrief in summary. Use change for any justified season adjustment, not an automatic increase.';

export const RACE_PLANNING = "Use raceReviews as hypotheses, not commands. Test against newer work and the next event's format. Translate a supported priority into a phase objective or an actual exercise, interval or sequence and explain the connection. If recovery, a limit or external programming takes precedence, preserve it and say when to revisit. Never add race splits as extra sessions.";
