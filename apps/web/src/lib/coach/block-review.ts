import { z } from "zod";
import { isISODate } from "@hta/domain";
import { addDaysToYmd, mondayOfYmd } from "../dates";
import { activeBlock, blockHolds, blockIntent, type BlockWeek } from "./block";
import { coachSessionOf } from "./done-detail";
import type { EffortRatings } from "./effort-ratings";
import { livedSoFar } from "./layout-lived";
import type { FusedSource, LoadWeek } from "./load-fusion";
import { datedWeeksByModality } from "./skeleton-plan";
import { acceptedLayoutOf, type KeptLayout } from "./week-layout";

const day = z.string().refine(isISODate);
const observation = z.object({
  date: day, modality: z.string(), basis: z.enum(["measured", "stated"]), minutes: z.number(),
  lift: z.string().optional(), kg: z.number().optional(), reps: z.number().optional(), seconds: z.number().optional(), n: z.number().optional(),
  distanceM: z.number().optional(), timeBasis: z.enum(["moving", "recorded"]).optional(),
  paceSecPerKm: z.number().optional(), secPer100m: z.number().optional(), rpe: z.number().min(0).max(10).optional(),
  source: z.enum(["watch", "tapped"]).optional(),
});
type Observation = z.infer<typeof observation>;
const advice = z.object({
  assessment: z.string().trim().min(1).max(800),
  action: z.enum(["continue", "extend", "shorten", "replace", "unknown"]),
  next: z.string().trim().min(1).max(300),
});
const storedBlockReview = advice.extend({
  from: day, through: day, complete: z.boolean(), intent: blockIntent, evidence: z.array(observation).max(8),
});
export type BlockReview = z.infer<typeof storedBlockReview>;

export function reviewForWeek(value: unknown, weekStart: string) {
  const review = storedBlockReview.safeParse(value);
  if (!review.success) return null;
  const { from, through, action, evidence } = review.data;
  if (through !== addDaysToYmd(weekStart, -1) || from > through || (action !== "unknown" && !evidence.length)) return null;
  return evidence.every(({ date }) => date >= from && date <= through) ? review.data : null;
}

/** Stay below the outbound item limit and keep both ends of long blocks.
 * Sample across dates rather than silently losing all the latest sessions. */
const MAX_OBSERVATIONS = 96;

/** Re-read the whole accepted block, including weeks that carry-forward has dropped. */
export function blockRecord(input: {
  layouts: readonly KeptLayout[]; season: readonly BlockWeek[]; elapsed: readonly BlockWeek[];
  history: readonly LoadWeek[]; sessions: readonly FusedSource[]; raw: Record<string, unknown>;
  covered: string; efforts: EffortRatings | null | undefined;
}) {
  const { layouts, season, elapsed, history, sessions, raw, covered, efforts } = input;
  const current = elapsed.at(-1);
  if (!current || !season.length) return null;
  const accepted = acceptedLayoutOf(layouts, current.weekStart);
  const block = accepted ? accepted.block : activeBlock(layouts, current.weekStart, season);
  if (!block?.intent || !block.weeks.some((week) => week.weekStart === current.weekStart)) return null;
  const remaining = block.weeks.filter((week) => week.weekStart >= season[0]!.weekStart);
  if (!blockHolds({ ...block, weeks: remaining }, season)) return null;
  const from = block.weeks[0]!.weekStart;
  const through = addDaysToYmd(current.weekStart, 6);
  const complete = current.weekStart === block.weeks.at(-1)!.weekStart;
  const actual = datedWeeksByModality(history, covered);
  const weeks = block.weeks.filter((week) => week.weekStart <= current.weekStart).map(({ weekStart, kind }) => ({
    weekStart, kind, did: actual.find((row) => row.weekStart === weekStart)?.minutes ?? null,
  }));
  const observedWeeks = new Set(weeks.filter((week) => week.did !== null).map((week) => week.weekStart));
  const observed = (date: string) => observedWeeks.has(mondayOfYmd(date));
  const observations: Observation[] = [];
  for (const { date, sessions: done } of livedSoFar(sessions, from, addDaysToYmd(through, 1), raw)) {
    if (!observed(date)) continue;
    for (const { minutes, modality, exercises, cardio } of done.map(coachSessionOf)) {
      const base = { date, modality, minutes, basis: "measured" as const };
      for (const exercise of exercises ?? []) {
        if (block.lifts.length && modality === "strength" && !block.lifts.includes(exercise.slug)) continue;
        for (const set of exercise.sets) observations.push({ ...base, lift: exercise.slug, ...set });
      }
      if (cardio?.distanceM && cardio.seconds) {
        const { distanceM, seconds, timeBasis, paceSecPerKm, secPer100m } = cardio;
        observations.push({ ...base, distanceM, seconds, timeBasis, paceSecPerKm, secPer100m });
      }
    }
  }
  for (const { date, modality, minutes, rpe, source } of efforts?.sessions ?? []) {
    if (observed(date)) observations.push({ date, modality, minutes, rpe, source, basis: "stated" });
  }
  observations.sort((a, b) => a.date.localeCompare(b.date));
  const sample = observations.length > MAX_OBSERVATIONS
    ? Array.from({ length: MAX_OBSERVATIONS }, (_, i) => observations[Math.round(i * (observations.length - 1) / (MAX_OBSERVATIONS - 1))]!)
    : observations;
  return { from, through, complete, intent: block.intent, levers: block.levers, weeks,
    ...(sample !== observations && { observationsSampled: true }),
    observations: Object.fromEntries(sample.map((row, i) => [`b${i + 1}`, row])) };
}

export type BlockRecord = NonNullable<ReturnType<typeof blockRecord>>;

/** Resolve only references actually shared. Bad optional advice never invalidates a note. */
export function readBlockReview(raw: unknown, shared: unknown): BlockReview | undefined {
  const reply = advice.extend({ refs: z.array(z.string()).max(8) }).safeParse(raw);
  const record = z.object({
    from: day, through: day, complete: z.boolean(), intent: blockIntent,
    weeks: z.array(z.object({ did: z.record(z.string(), z.number()).nullable() })),
    observations: z.record(z.string(), observation),
  }).safeParse(shared);
  if (!reply.success || !record.success) return;
  const { refs, ...decision } = reply.data;
  const { from, through, complete, intent, weeks, observations } = record.data;
  const evidence: Observation[] = [];
  for (const ref of new Set(refs)) {
    if (!Object.hasOwn(observations, ref)) return;
    evidence.push(observations[ref]!);
  }
  if (decision.action !== "unknown" && (!evidence.length || weeks.some((week) => week.did === null))) return;
  return { ...decision, from, through, complete, intent, evidence };
}
