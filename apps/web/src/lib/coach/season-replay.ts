import { MODALITIES, type ModalityMinutes } from "./progression-eval";
import { resumeSkeleton, type Skeleton, type SkeletonWeek } from "./progression-skeleton";

/**
 * What one week of a season was like. `adherence` up to 1 is what the athlete was able to do, as a share of the week the plan first had
 * for it (an illness, a trip): they do the week they are given, or that much of the original if it is less. At 1 or above it is how much of the week they are given they do. `easeTo` is the share of its planned size the following week is eased to, as when the athlete says they need a lighter week.
 */
export type WeekBehaviour = { adherence: number; easeTo?: number };

export type SeasonReplay = {
  /** The week the athlete had in hand when it began: the plan as the latest review left it. */
  planned: SkeletonWeek[];
  /** What they did of it, by modality. */
  executed: ModalityMinutes[];
};

const share = (minutes: ModalityMinutes, by: number): ModalityMinutes => Object.fromEntries(MODALITIES.map((key) => [key, Math.max(0, Math.round((minutes[key] * by) / 5) * 5)])) as ModalityMinutes;

/**
 * A season lived week by week against the skeleton, as the application would: the athlete does a share of the week they have, and on the
 * Sunday that ends it the skeleton is worked out again from what they did and any easing the athlete asked for, for the weeks after it. Pure and
 * deterministic; nothing is sent anywhere. It shows what the athlete would do, and whether the weeks they are given stay sustainable
 * and bring them back to the plan after a disturbance.
 */
export function replaySeason(original: Skeleton, history: readonly Partial<ModalityMinutes>[], behaviour: (index: number, week: SkeletonWeek) => WeekBehaviour): SeasonReplay {
  const planned: SkeletonWeek[] = [];
  const executed: ModalityMinutes[] = [];
  let plan = original;
  original.weeks.forEach((_, index) => {
    const week = plan.weeks[index]!;
    const lived = behaviour(index, week);
    planned.push(week);
    const given = share(week.minutes, 1);
    const able = share(original.weeks[index]!.minutes, lived.adherence);
    executed.push(lived.adherence >= 1 ? share(given, lived.adherence) : (Object.fromEntries(MODALITIES.map((key) => [key, Math.min(given[key], able[key])])) as ModalityMinutes));
    const next = original.weeks[index + 1];
    if (next) plan = resumeSkeleton(original, { from: next.weekStart, recent: [...history, ...executed.slice(0, -1)], current: executed.at(-1)!, ...(lived.easeTo !== undefined ? { startFactor: lived.easeTo } : {}) });
  });
  return { planned, executed };
}
