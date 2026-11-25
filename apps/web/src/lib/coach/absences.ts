import { absentWeek, unavailableShare, type Unavailable } from "./limits";
import { MODALITIES, type ModalityMinutes } from "./progression-eval";
import { heldToRamp, holdFloors, longRideRoom, phasesOf, resumeSkeleton, type Skeleton, type SkeletonWeek } from "./progression-skeleton";
import type { RisePolicy } from "./rise";

const round5 = (value: number) => Math.round(value / 5) * 5;
const total = (minutes: ModalityMinutes) => MODALITIES.reduce((sum, key) => sum + minutes[key], 0);

/** A week with what the athlete cannot do on some of its days taken out of it. Nothing is moved to other days or other kinds of training. */
function reduced(week: SkeletonWeek, unavailable: readonly Unavailable[], longRideShare: number | undefined): SkeletonWeek {
  const minutes = Object.fromEntries(MODALITIES.map((key) => [key, round5(week.minutes[key] * (1 - unavailableShare(unavailable, key, week.weekStart)))])) as ModalityMinutes;
  const weekTotal = total(minutes);
  const bike = unavailableShare(unavailable, "bike", week.weekStart);
  const out: SkeletonWeek = { ...week, minutes, total: weekTotal, effort: week.total > 0 ? Math.round((week.effort * weekTotal) / week.total) : weekTotal };
  if (week.longRide === undefined || bike >= 1) delete out.longRide;
  else if (bike > 0) out.longRide = Math.min(week.longRide, longRideRoom(minutes.bike, longRideShare));
  return out;
}

/** A week with what is held put back in it, and its long ride no longer than the riding left in the week allows. */
function withHeld(week: SkeletonWeek, held: Partial<ModalityMinutes>, longRideShare: number | undefined): SkeletonWeek {
  const out: SkeletonWeek = { ...week, minutes: holdFloors(week.minutes, held) };
  if (out.longRide !== undefined) {
    if (out.minutes.bike <= 0) delete out.longRide;
    else out.longRide = Math.min(out.longRide, longRideRoom(out.minutes.bike, longRideShare));
  }
  return out;
}

/**
 * The skeleton for an athlete who has said they cannot do some kind of training on some dates. The weeks the dates fall in have what falls in
 * them taken out, and are not made up. The weeks after are the skeleton again from the weeks the athlete could train in, as the weekly review
 * resumes it: a week is held to what the athlete's last weeks allow, so after a stop the plan climbs back from where they were and not from
 * the stop. The evaluator and the audit read the weeks the dates fall in apart from the others, and phase hours are those of the weeks the
 * athlete could train in. The same dates and the same skeleton always give the same weeks. With a `rise`, the weeks after the stop are then held to it, week by week
 * from the athlete's own, as the roadmap's weeks are when they are first worked out: the climb back the skeleton makes can otherwise rise past what a roadmap allows.
 */
export function withAbsences(skeleton: Skeleton, unavailable: readonly Unavailable[], history: readonly Partial<ModalityMinutes>[], held: Partial<ModalityMinutes> = {}, rise?: RisePolicy): Skeleton {
  if (unavailable.length === 0) return skeleton;
  const absent = (week: SkeletonWeek) => absentWeek(unavailable, week.weekStart);
  let current = skeleton;
  let at = 0;
  while (at < current.weeks.length) {
    if (!absent(current.weeks[at]!)) { at++; continue; }
    let last = at;
    while (last + 1 < current.weeks.length && absent(current.weeks[last + 1]!)) last++;
    const next = current.weeks[last + 1];
    if (next) {
      // What the athlete did, with the weeks they could not train in left out: the plan climbs back from where they were.
      const lived = [...history, ...current.weeks.slice(0, at).filter((week) => !absent(week)).map((week) => week.minutes)];
      current = resumeSkeleton(current, { from: next.weekStart, recent: lived.slice(0, -1), ...(lived.length > 0 ? { current: lived.at(-1)! } : {}) });
    }
    at = last + 1;
  }
  if (rise) {
    const full = (minutes: Partial<ModalityMinutes>) => Object.fromEntries(MODALITIES.map((key) => [key, minutes[key] ?? 0])) as ModalityMinutes;
    const sequence = history.map(full);
    // A step is taken from the last two weeks of the plan that the athlete could train in, and from their own weeks only for the first, as the audit reads it.
    const planned: ModalityMinutes[] = [];
    current = {
      ...current,
      weeks: current.weeks.map((week) => {
        if (absent(week)) return week;
        const minutes = holdFloors(heldToRamp(week.minutes, sequence, planned.length > 0 ? planned.slice(-2) : sequence.slice(-2), rise), held);
        sequence.push(minutes);
        planned.push(minutes);
        return total(minutes) === total(week.minutes) ? week : { ...week, minutes, total: total(minutes), effort: week.total > 0 ? Math.round((week.effort * total(minutes)) / week.total) : total(minutes) };
      }),
    };
  }
  // What is held is in every week the athlete can train in: a ramp that trimmed it is made good by the rest of the week giving way.
  const weeks = current.weeks.map((week) => (absent(week) ? reduced(week, unavailable, skeleton.longRideShare) : withHeld(week, held, skeleton.longRideShare)));
  for (const week of weeks) week.total = total(week.minutes);
  const phases = phasesOf(weeks, skeleton.phases.at(-1)!.endDate);
  for (const phase of phases) {
    const trained = weeks.filter((week) => week.phase === phase.index && !absent(week));
    if (trained.length > 0) phase.weeklyHours = Math.round((trained.reduce((sum, week) => sum + week.total, 0) / trained.length / 60) * 20) / 20;
  }
  return { ...current, weeks, phases };
}
