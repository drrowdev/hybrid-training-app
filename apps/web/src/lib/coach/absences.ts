import { absentWeek, unavailableShare, type Unavailable } from "./limits";
import { MODALITIES, type ModalityMinutes } from "./progression-eval";
import { phasesOf, resumeSkeleton, RIDE_LONG_OF_WEEK, type Skeleton, type SkeletonWeek } from "./progression-skeleton";

const round5 = (value: number) => Math.round(value / 5) * 5;
const total = (minutes: ModalityMinutes) => MODALITIES.reduce((sum, key) => sum + minutes[key], 0);

/** A week with what the athlete cannot do on some of its days taken out of it. Nothing is moved to other days or other kinds of training. */
function reduced(week: SkeletonWeek, unavailable: readonly Unavailable[]): SkeletonWeek {
  const minutes = Object.fromEntries(MODALITIES.map((key) => [key, round5(week.minutes[key] * (1 - unavailableShare(unavailable, key, week.weekStart)))])) as ModalityMinutes;
  const weekTotal = total(minutes);
  const bike = unavailableShare(unavailable, "bike", week.weekStart);
  const out: SkeletonWeek = { ...week, minutes, total: weekTotal, effort: week.total > 0 ? Math.round((week.effort * weekTotal) / week.total) : weekTotal };
  if (week.longRide === undefined || bike >= 1) delete out.longRide;
  else if (bike > 0) out.longRide = Math.min(week.longRide, round5(minutes.bike * RIDE_LONG_OF_WEEK));
  return out;
}

/** The minutes of a week with what is held back in it, the rest giving way five minutes at a time from the biggest so that the week is no bigger than it was. */
function holdingFloors(minutes: ModalityMinutes, held: Partial<ModalityMinutes>): ModalityMinutes {
  const floor = (key: keyof ModalityMinutes) => round5(Math.max(0, held[key] ?? 0));
  const before = total(minutes);
  const out = { ...minutes };
  for (const key of MODALITIES) out[key] = Math.max(out[key], floor(key));
  while (total(out) > before) {
    const giver = MODALITIES.reduce((a, b) => (out[b] - floor(b) > out[a] - floor(a) ? b : a));
    if (out[giver] - floor(giver) < 5) break;
    out[giver] -= 5;
  }
  return out;
}

/**
 * The skeleton for an athlete who has said they cannot do some kind of training on some dates. The weeks the dates fall in have what falls in
 * them taken out, and are not made up. The weeks after are the skeleton again from the weeks the athlete could train in, as the weekly review
 * resumes it: a week is held to what the athlete's last weeks allow, so after a stop the plan climbs back from where they were and not from
 * the stop. The evaluator and the audit read the weeks the dates fall in apart from the others, and phase hours are those of the weeks the
 * athlete could train in. The same dates and the same skeleton always give the same weeks.
 */
export function withAbsences(skeleton: Skeleton, unavailable: readonly Unavailable[], history: readonly Partial<ModalityMinutes>[], held: Partial<ModalityMinutes> = {}): Skeleton {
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
  // What is held is in every week the athlete can train in: a ramp that trimmed it is made good by the rest of the week giving way.
  const weeks = current.weeks.map((week) => (absent(week) ? reduced(week, unavailable) : { ...week, minutes: holdingFloors(week.minutes, held) }));
  for (const week of weeks) week.total = total(week.minutes);
  const phases = phasesOf(weeks, skeleton.phases.at(-1)!.endDate);
  for (const phase of phases) {
    const trained = weeks.filter((week) => week.phase === phase.index && !absent(week));
    if (trained.length > 0) phase.weeklyHours = Math.round((trained.reduce((sum, week) => sum + week.total, 0) / trained.length / 60) * 20) / 20;
  }
  return { ...current, weeks, phases };
}
