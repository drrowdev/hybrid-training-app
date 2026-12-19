import { absentWeek, unavailableShare, type Unavailable } from "./limits";
import { MODALITIES, type ModalityMinutes } from "./progression-eval";
import { longRideRoom, phasesOf, type Skeleton, type SkeletonWeek } from "./progression-skeleton";

const round5 = (value: number) => Math.round(value / 5) * 5;
const total = (minutes: ModalityMinutes) => MODALITIES.reduce((sum, key) => sum + minutes[key], 0);

/** A week with what the athlete cannot do on some of its days taken out of it. Nothing is moved to other days or other kinds of training. */
function reduced(week: SkeletonWeek, unavailable: readonly Unavailable[], longRideShare: number | undefined): SkeletonWeek {
  const minutes = { ...week.minutes };
  for (const key of MODALITIES) {
    const share = unavailableShare(unavailable, key, week.weekStart);
    if (share > 0) minutes[key] = round5(minutes[key] * (1 - share));
  }
  const weekTotal = total(minutes);
  const bike = unavailableShare(unavailable, "bike", week.weekStart);
  const out: SkeletonWeek = { ...week, minutes, total: weekTotal, effort: week.total > 0 ? Math.round((week.effort * weekTotal) / week.total) : weekTotal };
  if (week.longRide === undefined || bike >= 1) delete out.longRide;
  else if (bike > 0) out.longRide = Math.min(week.longRide, longRideRoom(minutes.bike, longRideShare));
  return out;
}

/** Remove only what falls on unavailable dates. A different return is a proposal, not a side effect of a stop. */
export function withAbsences(skeleton: Skeleton, unavailable: readonly Unavailable[]): Skeleton {
  if (unavailable.length === 0) return skeleton;
  const absent = (week: SkeletonWeek) => absentWeek(unavailable, week.weekStart);
  const weeks = skeleton.weeks.map((week) => absent(week) ? reduced(week, unavailable, skeleton.longRideShare) : { ...week });
  const phases = phasesOf(weeks, skeleton.phases.at(-1)!.endDate);
  for (const phase of phases) {
    const trained = weeks.filter((week) => week.phase === phase.index && !absent(week));
    if (trained.length > 0) phase.weeklyHours = Math.round((trained.reduce((sum, week) => sum + week.total, 0) / trained.length / 60) * 20) / 20;
  }
  return { ...skeleton, weeks, phases };
}
