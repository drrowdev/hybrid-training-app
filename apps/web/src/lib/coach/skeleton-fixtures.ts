import type { TrainingEvent } from "./events";
import type { Unavailable } from "./limits";
import type { ModalityMinutes } from "./progression-eval";
import type { Skeleton } from "./progression-skeleton";
import { skeletonFindings } from "./skeleton-contract";

/** What the acceptance tests share to judge a skeleton the way a plan is judged. Tests only; nothing in the app imports it. */
export { planFromSkeleton } from "./skeleton-contract";

/** The codes of every finding on a skeleton other than information. Empty when the plan holds together. */
export function contractFindings(skeleton: Skeleton, events: readonly TrainingEvent[], history: readonly Partial<ModalityMinutes>[], start: string, lived?: readonly Partial<ModalityMinutes>[], unavailable: readonly Unavailable[] = [], statedWeeklyMinutes?: number): string[] {
  return skeletonFindings(skeleton, events, history, start, { ...(lived ? { lived } : {}), unavailable, ...(statedWeeklyMinutes !== undefined ? { statedWeeklyMinutes } : {}) }).map((finding) => `${finding.source}/${finding.code}`);
}
