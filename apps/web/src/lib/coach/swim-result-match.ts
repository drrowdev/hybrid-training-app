import { addDaysToYmd } from "../dates";

/** How many days back a swim of the watch is offered to be recorded. */
export const SWIM_RECORD_DAYS = 14;
/** How far from the day a swim was planned for the watch's swim may be and still be taken for it. */
export const SWIM_MATCH_DAYS = 3;
/** How far from a whole number of lengths the distance of a swim may be, in metres: the watch counts lengths, so a distance that is not whole lengths is not a pool swim of this pool. */
const LENGTH_SLACK_M = 1;

/** A pool swim of the watch, as the coach reads it: when it was, how far, the time spent swimming, and the pool. */
export type WatchSwim = {
  activityId: string;
  startedAt: string;
  /** The day it was on where the athlete lives. */
  swumOn: string;
  metres: number;
  /** The time spent swimming, rests left out; null when the watch did not record it. */
  movingSeconds: number | null;
  /** The pool length, in metres; null when the watch did not record it. */
  poolM: number | null;
};

/** A swim of the athlete's swimming plan that has no result yet. */
export type PlannedSwim = {
  id: string;
  planId: string;
  revision: number;
  plannedOn: string;
  plannedLengths: number;
  /** The pool the swim is planned for, in metres. */
  poolM: number;
};

/** A swim of the watch taken to be a swim of the plan, as the athlete is offered to record it: what the watch recorded, in the units of the swimming module's result. */
export type SwimResultCandidate = {
  activityId: string;
  workoutId: string;
  workoutRevision: number;
  startedAt: string;
  swumOn: string;
  plannedOn: string;
  lengths: number;
  metres: number;
  plannedLengths: number;
  timeMs: number;
  /** Nothing else could be taken for either swim, so it is recorded without asking: see {@link swimResultCandidates}. */
  clear: boolean;
};

const dayNumber = (ymd: string): number => Math.round(Date.parse(`${ymd}T00:00:00Z`) / 86_400_000);

/** The whole lengths a watch swim is, or null when its distance is not whole lengths of the pool it was in. */
export function lengthsOf(swim: Pick<WatchSwim, "metres" | "poolM">): number | null {
  if (!swim.poolM || swim.poolM <= 0 || swim.metres <= 0) return null;
  const lengths = Math.round(swim.metres / swim.poolM);
  return lengths >= 1 && Math.abs(swim.metres - lengths * swim.poolM) <= LENGTH_SLACK_M ? lengths : null;
}

/**
 * The swims of the watch to offer to be recorded as swims of the plan, one swim to one planned swim. A swim of the watch is offered when it is a pool swim of whole lengths with its swimming time recorded, from the last
 * {@link SWIM_RECORD_DAYS} days, not one already recorded or put aside, in the pool the planned swim is in. It is taken for the planned swim of its own day; one with none is taken for the planned swim nearest to its day, within
 * {@link SWIM_MATCH_DAYS}, that no other swim of the watch is nearer to. Of several swims that are as near, the one whose length is closest to the planned length goes first, then the earlier. Pure.
 *
 * A candidate is `clear` when the athlete need not be asked which swim it is: it is the only pair either swim is in, or it is of the planned day and no other pair of either swim is of that day (a second swim of the watch that
 * day, or a second planned swim). A swim that could be taken for two planned swims, or a planned swim for two swims, is not clear, and is left for the athlete to say.
 */
export function swimResultCandidates(input: { swims: readonly WatchSwim[]; planned: readonly PlannedSwim[]; used: ReadonlySet<string>; today: string }): SwimResultCandidate[] {
  const from = addDaysToYmd(input.today, -SWIM_RECORD_DAYS);
  const pairs: { swim: WatchSwim; lengths: number; plan: PlannedSwim; apart: number; off: number }[] = [];
  for (const swim of input.swims) {
    if (input.used.has(swim.activityId) || swim.swumOn < from || swim.swumOn > input.today) continue;
    if (swim.movingSeconds === null || swim.movingSeconds <= 0) continue;
    const lengths = lengthsOf(swim);
    if (lengths === null) continue;
    for (const plan of input.planned) {
      const apart = Math.abs(dayNumber(plan.plannedOn) - dayNumber(swim.swumOn));
      if (apart > SWIM_MATCH_DAYS || Math.abs(plan.poolM - swim.poolM!) > 0.05) continue;
      pairs.push({ swim, lengths, plan, apart, off: Math.abs(lengths - plan.plannedLengths) });
    }
  }
  pairs.sort((a, b) => a.apart - b.apart || a.off - b.off || a.swim.startedAt.localeCompare(b.swim.startedAt) || a.plan.plannedOn.localeCompare(b.plan.plannedOn) || a.plan.id.localeCompare(b.plan.id));
  const takenSwims = new Set<string>();
  const takenPlans = new Set<string>();
  const out: SwimResultCandidate[] = [];
  for (const pair of pairs) {
    const { swim, lengths, plan } = pair;
    if (takenSwims.has(swim.activityId) || takenPlans.has(plan.id)) continue;
    takenSwims.add(swim.activityId);
    takenPlans.add(plan.id);
    const rivals = pairs.filter((other) => other !== pair && (other.swim === swim || other.plan === plan));
    out.push({
      activityId: swim.activityId, workoutId: plan.id, workoutRevision: plan.revision, startedAt: swim.startedAt, swumOn: swim.swumOn, plannedOn: plan.plannedOn,
      lengths, metres: swim.metres, plannedLengths: plan.plannedLengths, timeMs: Math.round(swim.movingSeconds! * 1000),
      clear: rivals.length === 0 || (pair.apart === 0 && rivals.every((other) => other.apart > 0)),
    });
  }
  return out.sort((a, b) => a.startedAt.localeCompare(b.startedAt));
}
