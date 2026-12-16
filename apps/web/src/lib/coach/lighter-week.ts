/**
 * What a lighter week is, in one place: the season plans one and the weekly check counts one, and both read it from here.
 *
 * Current practice cuts 30 to 40% (Trindall, 19 Feb 2026, every 3 to 4 weeks), 40 to 60% (Walsh, Roadman Cycling, 2026) or to 50 to 60% of the week before (Moody, TrainingPeaks); Friel, Dixon and Fink cut 20 to 50%.
 * The season plans a 25% cut, which is inside the older range and shallower than the current ones; the climb back after it is tuned to that depth, so it is not deepened here. A week counts as lighter from a cut of 20%, the shallowest any source gives.
 * Both read against the biggest of the weeks before, which is the building week a coach cuts from: a mean of them is pulled down by a rising block, so a lighter week planned off the last building week cannot read as one against it
 * (at 10% a week the planned week is 82% of that mean, over the 80% that counts).
 */
export const LIGHTER_PLAN_SHARE = 0.75;
export const LIGHTER_SHARE = 0.8;
export const LIGHTER_BASELINE_WEEKS = 3;

/** Whether a week of `total` minutes is a lighter one against the weeks before it, oldest first. */
export function isLighterWeek(total: number, before: readonly number[]): boolean {
  const recent = before.slice(-LIGHTER_BASELINE_WEEKS);
  return recent.length > 0 && total <= LIGHTER_SHARE * Math.max(...recent);
}
