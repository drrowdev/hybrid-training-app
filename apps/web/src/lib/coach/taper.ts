import { addDaysISO } from "@hta/domain";
import { racedEvents, type TrainingEvent } from "./events";
import type { Skeleton } from "./progression-skeleton";

/**
 * What the evidence supports for the training before an event the athlete peaks for: a taper of about two weeks, training volume cut by 41 to 60%
 * across them against the weeks before, intensity and frequency kept. Bosquet et al. 2007, Medicine & Science in Sports & Exercise, a meta-analysis of
 * tapering studies, most of them in swimming, running and cycling. It says nothing about an event of lower priority, and it is endurance evidence:
 * for HYROX it is an assumption.
 */
export const TAPER_EVIDENCE = { weeks: 2, minCut: 0.41, maxCut: 0.6, source: "Bosquet et al. 2007, a meta-analysis of tapering studies, mostly endurance sport" } as const;

export type TaperDepth = { weekStart: string; cut: number; meanMinutes: number; referenceMinutes: number };

/**
 * How much the last TAPER_EVIDENCE.weeks weeks up to and including the event's week are cut against the larger of the two weeks before them, in training
 * minutes. Undefined when the plan has no weeks before them to read it against.
 */
export function taperDepth(skeleton: Skeleton, event: Pick<TrainingEvent, "date">): TaperDepth | undefined {
  const at = skeleton.weeks.findIndex((week) => week.weekStart <= event.date && event.date <= addDaysISO(week.weekStart, 6));
  const first = at - (TAPER_EVIDENCE.weeks - 1);
  if (at < 0 || first < 1) return undefined;
  const window = skeleton.weeks.slice(first, at + 1);
  const reference = Math.max(...skeleton.weeks.slice(Math.max(0, first - 2), first).map((week) => week.total));
  if (!(reference > 0)) return undefined;
  const mean = window.reduce((sum, week) => sum + week.total, 0) / window.length;
  return { weekStart: window[0]!.weekStart, cut: 1 - mean / reference, meanMinutes: Math.round(mean), referenceMinutes: reference };
}

/** A warning for each event of priority A whose taper is cut by less than the evidence supports. */
export function taperFindings(skeleton: Skeleton, events: readonly TrainingEvent[]): { code: string; detail: string }[] {
  return racedEvents(events).filter((event) => event.priority === "A").flatMap((event) => {
    const depth = taperDepth(skeleton, event);
    if (!depth || depth.cut >= TAPER_EVIDENCE.minCut) return [];
    return [{
      code: "shallow_taper",
      detail: `The ${TAPER_EVIDENCE.weeks} weeks up to ${event.name ?? "the event"} on ${event.date} are cut by ${Math.round(depth.cut * 100)}% against the weeks before them (${depth.meanMinutes} min a week against ${depth.referenceMinutes}); the evidence supports ${Math.round(TAPER_EVIDENCE.minCut * 100)} to ${Math.round(TAPER_EVIDENCE.maxCut * 100)}% (${TAPER_EVIDENCE.source}).`,
    }];
  });
}
