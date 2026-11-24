import { addDaysISO } from "@hta/domain";
import type { LoadWeek } from "./load-fusion";
import type { PlanVsActual } from "./plan-vs-actual";
import type { ModalityMinutes } from "./progression-eval";
import { resumeSkeleton, type Skeleton } from "./progression-skeleton";
import type { Readiness } from "./readiness";
import type { SpecialistBrief } from "./outbound";
import { recentWeeksByModality, withSkeleton } from "./skeleton-plan";
import { reviewLoadFactor } from "./weekly-review";

/** The week under way as it is going to be: what was planned, less the sessions already missed. */
function projectedWeek(planned: ModalityMinutes, missed: PlanVsActual["weeks"][number]["missed"]): ModalityMinutes {
  const out = { ...planned };
  for (const entry of missed) out[entry.modality] = Math.max(0, out[entry.modality] - entry.minutes);
  return out;
}

/**
 * The skeleton a review works inside: the one the plan was written in, worked out again from what the athlete did since and how they
 * are recovering. `from` is the first week the review may change. The week before it is the one under way, or the last complete one,
 * and is taken as it was (from the watch) or as it is going to be (planned, less the sessions already missed).
 */
export function reviewSkeleton(original: Skeleton, input: { review: PlanVsActual; load: readonly LoadWeek[]; today: string; from: string }): Skeleton {
  const { review, load, today, from } = input;
  const underway = addDaysISO(from, -7);
  const recent = recentWeeksByModality(load.filter((week) => week.weekStart < underway), today);
  const planned = original.weeks.find((week) => week.weekStart === underway);
  const loaded = load.find((week) => week.weekStart === underway);
  const finished = addDaysISO(underway, 6) <= today;
  const current = finished && loaded ? recentWeeksByModality([loaded], today)[0] : planned ? projectedWeek(planned.minutes, review.weeks.find((week) => week.weekStart === underway)?.missed ?? []) : undefined;
  return resumeSkeleton(original, { from, recent, ...(current ? { current } : {}), startFactor: reviewLoadFactor(review) });
}

/** The weeks from `from` on, which is all a review reads of the skeleton. */
export function skeletonAhead(skeleton: Skeleton, from: string): Skeleton {
  return { ...skeleton, weeks: skeleton.weeks.filter((week) => week.weekStart >= from), phases: skeleton.phases.filter((phase) => phase.endDate >= from) };
}

/** What a review is shown: the review brief with the skeleton for the weeks it may change. */
export function withReviewSkeleton(brief: SpecialistBrief, skeleton: Skeleton, from: string, readiness: Pick<Readiness, "state" | "loadFactor" | "reasons">): SpecialistBrief {
  return withSkeleton(brief, skeletonAhead(skeleton, from), readiness);
}
