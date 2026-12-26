import { addDaysISO } from "@hta/domain";
import { absentWeek, unavailableOn, type Unavailable } from "./limits";
import { MODALITIES, type ModalityMinutes } from "./progression-eval";
import { phasesOf, type Skeleton, type SkeletonWeek } from "./progression-skeleton";

const total = (minutes: ModalityMinutes) => MODALITIES.reduce((sum, key) => sum + minutes[key], 0);

export function fullyUnavailable(unavailable: readonly Unavailable[], key: keyof ModalityMinutes, weekStart: string, end?: string) {
  if (!unavailable.length) return false;
  for (let i = 0; i < 7; i++) {
    const day = addDaysISO(weekStart, i);
    if (end && day > end) break;
    if (!unavailableOn(unavailable, key, day)) return false;
  }
  return true;
}

/** Only a complete closure determines the volume. The layout decides what fits on the remaining dates. */
function reduced(week: SkeletonWeek, unavailable: readonly Unavailable[], end: string): SkeletonWeek {
  const minutes = { ...week.minutes };
  for (const key of MODALITIES) {
    if (fullyUnavailable(unavailable, key, week.weekStart, end)) minutes[key] = 0;
  }
  const weekTotal = total(minutes);
  const out: SkeletonWeek = { ...week, minutes, total: weekTotal, effort: week.total > 0 ? Math.round((week.effort * weekTotal) / week.total) : weekTotal };
  if (!minutes.bike) delete out.longRide;
  return out;
}

/** Remove only what falls on unavailable dates. A different return is a proposal, not a side effect of a stop. */
export function withAbsences(skeleton: Skeleton, unavailable: readonly Unavailable[]): Skeleton {
  if (unavailable.length === 0) return skeleton;
  const end = skeleton.phases.at(-1)!.endDate;
  const weeks = skeleton.weeks.map((week) => absentWeek(unavailable, week.weekStart) ? reduced(week, unavailable, end) : { ...week });
  const reducedWeeks = new Set(weeks.filter((week, i) => week.total !== skeleton.weeks[i]!.total));
  if (!reducedWeeks.size) return { ...skeleton, weeks };
  const phases = phasesOf(weeks, end);
  for (const phase of phases) {
    const trained = weeks.filter((week) => week.phase === phase.index && !reducedWeeks.has(week));
    if (trained.length > 0) phase.weeklyHours = Math.round((trained.reduce((sum, week) => sum + week.total, 0) / trained.length / 60) * 20) / 20;
  }
  return { ...skeleton, weeks, phases };
}
