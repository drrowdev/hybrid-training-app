import { MODALITIES, type ModalityMinutes } from "./progression-eval";
import { baselineFrom, BASELINE_WEEKS } from "./progression-skeleton";

/**
 * A stretch of weeks the athlete did not train, and the week the plan returns from after it. Pure.
 *
 * A rise is read from the weeks before it, and a week against the mean of the last four (`rise.ts`). Read from weeks of nothing, the first has no room and the second is a share of zero, so three weeks off cut every
 * week of the season to nothing and four stopped the weeks being worked out. The bounds are cited for an athlete who is training and say nothing of how to start again. So the arithmetic of the bounds and the start of the
 * weeks ahead read a stretch as the week they return from, and what the athlete did stays as it was for everything that says what happened.
 *
 * What counts as a stretch, and the share they return from, are named defaults: heuristic, no source, replaceable, and told to the coach as assumed.
 */

/** A week is one they did not train when it is under this share of the typical week before it. */
export const OFF_SHARE = 0.4;
/** Weeks in a row that make a stretch: one light week is an easy week, an illness or a trip, and the weeks climb back from it as they always have. */
export const OFF_MIN_WEEKS = 2;
/** The weeks before a stretch that must be there for there to be a typical week to return to. */
export const OFF_MIN_BEFORE = 3;
/** What share of the typical week the plan returns from, by how many weeks they were off: heuristic, no source. */
export const RETURN_SHARES: readonly { upToWeeks: number; share: number }[] = [{ upToWeeks: 3, share: 0.6 }, { upToWeeks: 7, share: 0.5 }, { upToWeeks: Infinity, share: 0.4 }];

export const returnShare = (weeks: number): number => RETURN_SHARES.find((entry) => weeks <= entry.upToWeeks)!.share;

/** What the coach is told of the weeks just gone when they were a stretch they did not train: how long, what a typical week before it was, and the week the weeks ahead return from. */
export type Interruption = {
  weeks: number;
  /** The typical week before it, as the weeks before it show. */
  typical: ModalityMinutes;
  /** The share of that week the plan returns from: an assumption of this application. */
  share: number;
  /** The week the plan returns from. */
  level: ModalityMinutes;
};

const total = (minutes: Partial<ModalityMinutes>) => MODALITIES.reduce((sum, key) => sum + (minutes[key] ?? 0), 0);
const filled = (minutes: Partial<ModalityMinutes>): ModalityMinutes => Object.fromEntries(MODALITIES.map((key) => [key, minutes[key] ?? 0])) as ModalityMinutes;
const round5 = (value: number) => Math.round(value / 5) * 5;
const median = (values: readonly number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length === 0 ? 0 : sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

/**
 * The athlete's complete weeks, oldest first, with every stretch they did not train taken as the week they return from, and the stretch that ends the series when there is one. A week is off when it is under
 * `OFF_SHARE` of the median of the weeks before the stretch, so an athlete who is building up from little, or has always trained little, has no stretch: it is read against their own weeks and not against a level of
 * someone else's.
 */
export function withInterruptions(series: readonly Partial<ModalityMinutes>[]): { bounded: ModalityMinutes[]; trailing: Interruption | null } {
  const weeks = series.map(filled);
  const out = weeks.map((week) => ({ ...week }));
  let trailing: Interruption | null = null;
  let at = 0;
  while (at < weeks.length) {
    const before = out.slice(Math.max(0, at - BASELINE_WEEKS), at);
    const typicalTotal = median(before.map(total));
    if (before.length < OFF_MIN_BEFORE || !(typicalTotal > 0) || !(total(weeks[at]!) < OFF_SHARE * typicalTotal)) { at++; continue; }
    let last = at;
    while (last + 1 < weeks.length && total(weeks[last + 1]!) < OFF_SHARE * typicalTotal) last++;
    const length = last - at + 1;
    if (length >= OFF_MIN_WEEKS) {
      const typical = baselineFrom(before);
      const share = returnShare(length);
      const level = Object.fromEntries(MODALITIES.map((key) => [key, round5(typical[key] * share)])) as ModalityMinutes;
      for (let index = at; index <= last; index++) out[index] = { ...level };
      if (last === weeks.length - 1) trailing = { weeks: length, typical: filled(typical), share, level };
    }
    at = last + 1;
  }
  return { bounded: out, trailing };
}

/** What the coach is told of a stretch they did not train, each number with where it comes from. */
export function interruptionForBrief(returning: Interruption) {
  return {
    weeksNotTrained: returning.weeks,
    typicalWeekBeforeMinutes: { minutes: MODALITIES.reduce((sum, key) => sum + returning.typical[key], 0), basis: "measured" },
    returnWeekMinutes: { minutes: MODALITIES.reduce((sum, key) => sum + returning.level[key], 0), share: returning.share, basis: "assumed" },
  };
}

/**
 * The weeks a plan reads its steps and its starting week from: the athlete's weeks with a stretch they did not train taken as the week they return from. `returning` is the stretch that ends the record when
 * the record kept for the plan is too short to show the weeks before it, as it is for a long one.
 */
export function recentAsRead(recent: readonly Partial<ModalityMinutes>[], returning?: Interruption): ModalityMinutes[] {
  const { bounded } = withInterruptions(recent);
  return returning ? bounded.map((week, at) => (at >= bounded.length - returning.weeks ? { ...returning.level } : week)) : bounded;
}
