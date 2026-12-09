import type { Modality } from "./plan-eval";
import type { FocusFacts, FocusUntil } from "./focus";
import { MODALITIES, type ModalityMinutes } from "./progression-eval";
import { longRideRoom, phasesOf, type Skeleton, type SkeletonWeek } from "./progression-skeleton";

const total = (minutes: ModalityMinutes) => MODALITIES.reduce((sum, key) => sum + minutes[key], 0);

/**
 * What a stance holds a sport to in a week: a sport put down has nothing but what is held in it, and one kept where it is does not rise above where the athlete is (the minutes the skeleton starts from, with what is held in it). Build is not held, since no number of minutes is what
 * building is. A stance with a last day holds only the weeks up to it. Undefined where the sport is free.
 */
export function stanceCeiling(modality: Modality, weekStart: string, facts: { focus?: FocusFacts; focusUntil?: FocusUntil }, held: number, started: number): number | undefined {
  const stance = facts.focus?.[modality];
  if (stance !== "pause" && stance !== "maintain") return undefined;
  const until = facts.focusUntil?.[modality];
  if (until !== undefined && weekStart > until) return undefined;
  return stance === "pause" ? held : Math.max(started, held);
}

/**
 * The code-built season held to what the athlete said they want of a sport, as the coach's own season is (`reconcileCandidate`): the weeks a pause or a keep-as-it-is covers have the sport cut to what it allows, and what was cut is not given to another sport. The weeks after
 * a stance's last day are the skeleton's own. The same facts always give the same weeks, and no stance gives the skeleton itself.
 */
export function withFocus(skeleton: Skeleton, facts: { focus: FocusFacts; focusUntil: FocusUntil }, held: Partial<ModalityMinutes>): Skeleton {
  const stanced = MODALITIES.filter((key) => facts.focus[key] === "pause" || facts.focus[key] === "maintain");
  if (stanced.length === 0) return skeleton;
  let changed = false;
  const weeks = skeleton.weeks.map((week): SkeletonWeek => {
    const minutes = { ...week.minutes };
    for (const key of stanced) {
      const ceiling = stanceCeiling(key, week.weekStart, facts, held[key] ?? 0, skeleton.baseline[key]);
      if (ceiling !== undefined && minutes[key] > ceiling) minutes[key] = ceiling;
    }
    const weekTotal = total(minutes);
    if (weekTotal === week.total) return week;
    changed = true;
    const out: SkeletonWeek = { ...week, minutes, total: weekTotal, effort: week.total > 0 ? Math.round((week.effort * weekTotal) / week.total) : weekTotal };
    if (out.longRide !== undefined) {
      if (minutes.bike <= 0) delete out.longRide;
      else out.longRide = Math.min(out.longRide, longRideRoom(minutes.bike, skeleton.longRideShare));
    }
    return out;
  });
  if (!changed) return skeleton;
  const phases = phasesOf(weeks, skeleton.phases.at(-1)!.endDate);
  return { ...skeleton, weeks, phases };
}
