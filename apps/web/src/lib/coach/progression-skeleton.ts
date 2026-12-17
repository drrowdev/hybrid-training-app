import { addDaysISO } from "@hta/domain";
import { plannedEvents, racedEvents, type EventKind, type TrainingEvent } from "./events";
import { LIGHTER_PLAN_SHARE } from "./lighter-week";
import { MODALITIES, type ModalityMinutes } from "./progression-eval";
import { CONVENTIONAL_RISE, type RisePolicy } from "./rise";

/**
 * The volume skeleton of a plan: how many minutes of each modality every week to the last race, built by fixed rules from the
 * athlete's own recent weeks. The head coach writes phase names, reasons and sessions inside it; it never computes volume.
 * Pure and deterministic, so two plans for the same athlete and data start from the same numbers.
 */

// heuristic, no calibration data: common practice for an experienced recreational athlete building toward a race.
/** The usual weekly growth of a modality's minutes in a building week. A plan grows at up to GROWTH_SCALE_MAX times this, as fast as still arrives at its ceiling only at its end. */
export const GROWTH: ModalityMinutes = { strength: 0.015, run: 0.04, hyrox: 0.06, swim: 0, mobility: 0, bike: 0.04 };
/** What a modality may grow to, as a multiple of the athlete's recent weekly minutes. */
export const PEAK_FACTOR: ModalityMinutes = { strength: 1.15, run: 1.5, hyrox: 2.5, swim: 1, mobility: 1, bike: 1.5 };
/** What a plan with one kind of event in it asks for, kept as before: a plan for HYROX events, or for nothing in particular. */
export type Goal = "general" | "hyrox";

/**
 * What a kind of event asks of the plan at full emphasis: how fast each modality grows, how far it may go as a multiple of the athlete's
 * usual week, and the least it may step up in a week. A kind with a `lead` is emphasised from `floor` at that many weeks before the event
 * to full on its day, so training for it starts early and rises as it nears; after the event it asks for nothing. The sport an event is in is
 * written here and nowhere else.
 */
export type KindProfile = { growth: ModalityMinutes; peak: ModalityMinutes; stepMinutes: ModalityMinutes; hold: ModalityMinutes; lead: number; floor: number; /** The minutes a week a growing modality is built up from at least, for an athlete who has little of it: a first session. A kind with none builds station work up from HYROX_FLOOR and has no floor for anything else. */ start?: ModalityMinutes };
const STEPS: ModalityMinutes = { strength: 5, run: 5, hyrox: 5, swim: 5, mobility: 5, bike: 5 };
const ALL: ModalityMinutes = { strength: 1, run: 1, hyrox: 1, swim: 1, mobility: 1, bike: 1 };
const NONE: ModalityMinutes = { strength: 0, run: 0, hyrox: 0, swim: 0, mobility: 0, bike: 0 };
export const KIND_PROFILES: Record<EventKind, KindProfile> = {
  general: { growth: GROWTH, peak: PEAK_FACTOR, stepMinutes: STEPS, hold: ALL, lead: 0, floor: 1 },
  // A race of stations asks for station work to grow and the lifting to be held at what the athlete has, since a long lifting background is
  // kept with the sets it already does. Station work may step up ten minutes a week where a tenth of it is less; the evaluator allows twenty.
  hyrox: { growth: { ...GROWTH, strength: 0, hyrox: 0.08 }, peak: { ...PEAK_FACTOR, strength: 1 }, stepMinutes: { ...STEPS, hyrox: 10 }, hold: ALL, lead: 0, floor: 1 },
  // A long ride asks for riding, built towards a weekly target and a long day; everything else is held at what the athlete has.
  ride: { growth: { ...GROWTH, strength: 0, hyrox: 0, run: 0.02, bike: 0.06 }, peak: { ...PEAK_FACTOR, strength: 1, hyrox: 1, run: 1.2, bike: 1.5 }, stepMinutes: { ...STEPS, bike: 20 }, hold: { ...ALL, strength: 0.75, hyrox: 0.75 }, lead: 30, floor: 0.2 },
  // An event of one kind of training asks for that training to grow and everything else to be held as it is, as `general` and a HYROX event do: nothing gives way until the week's ceiling asks it to. Unlike a long ride or a triathlon, the build is at full
  // emphasis from the first week: there is no named lead for these kinds. heuristic, no source: the rates, the first sessions and the multiples are a convention, and what the athlete says of their hours or their priorities moves them.
  run: { growth: { ...NONE, run: 0.04 }, peak: { ...PEAK_FACTOR, strength: 1, hyrox: 1, bike: 1 }, stepMinutes: STEPS, hold: ALL, lead: 0, floor: 1, start: NONE },
  swim: { growth: { ...NONE, swim: 0.06 }, peak: { ...PEAK_FACTOR, strength: 1, hyrox: 1, run: 1, bike: 1, swim: 2.5 }, stepMinutes: STEPS, hold: ALL, lead: 0, floor: 1, start: { ...NONE, swim: 30 } },
    // A triathlon asks for swimming, riding and running to grow together, each from a first session where the athlete has none, and for the lifting and the station work to be kept at three quarters of what the athlete has.
    // heuristic, no source: the rates, the shares and the first sessions are a convention, and what the athlete says of their hours or their priorities moves them.
    triathlon: { growth: { ...GROWTH, strength: 0, hyrox: 0, run: 0.04, swim: 0.06, bike: 0.06 }, peak: { ...PEAK_FACTOR, strength: 1, hyrox: 1, run: 1.5, swim: 2.5, bike: 2 }, stepMinutes: { ...STEPS, bike: 10 }, hold: { ...ALL, strength: 0.75, hyrox: 0.75 }, lead: 30, floor: 0.2, start: { ...NONE, swim: 30, bike: 45, run: 30 } },
};
/** A modality below what the athlete has sustained is rebuilt faster, by up to this much more of its usual rate, the further below it is. */
const REBUILD_BOOST_MAX = 2;
/** Growth is never more than this multiple of GROWTH: a modality still rises well under what the evaluator allows in a week. */
export const GROWTH_SCALE_MAX = 2;
/** The whole week at its peak, as a multiple of the athlete's typical week; the audit warns above 1.3. */
export const PEAK_TOTAL = 1.25;
/** Station work is built up from at least this many minutes a week, from the second week of the plan. */
export const HYROX_FLOOR = 20;
/** The usual run of building weeks before an easier week, and the most a block may be stretched to so that it ends cleanly at a taper. */
export const BUILD_WEEKS = 3;
export const MAX_BUILD_WEEKS = 4;
/** An easier week, as a share of the building week before it (`lighter-week.ts`). */
export const DELOAD_SHARE = LIGHTER_PLAN_SHARE;
/** An easier week is also this much of the average of the block before it at most: a block that rose steeply ends far above its own average. */
const DELOAD_BLOCK_SHARE = 0.78;
const DELOAD_FLOOR = 0.6;
/** How much of the building weeks' average an easier phase is at most in training minutes: the evaluator and the audit read an easier phase against the build before it. */
const EASIER_BLOCK_SHARE: Record<"deload" | "taper" | "recovery", number> = { deload: 0.8, taper: 0.76, recovery: 0.72 };
/** A week at or below this share of the one before it counts as an easier one. */
const DIP = 0.9;
/** A week below this share of the athlete's typical week is rebuilding, not building, as the evaluator reads it. */
const REBUILDING_SHARE = 0.9;
const TAPER_SHARES = { final: [0.8, 0.65], other: [0.8] } as const;
const RACE_WEEK_SHARE = { final: 0.5, other: 0.55 } as const;
const RECOVERY_SHARE = 0.65;
/** After a recovery week the athlete climbs back to this share of the last building week. */
const RETURN_SHARE = 0.85;
/** A week of climbing back adds at most this share to a modality, and to the whole week; running adds a tenth at most, or ten minutes, whichever is more. */
/** The least of itself the rest of a week keeps when held sessions take more than the week has room for. */
const HELD_GIVE_MIN = 0.4;
const CLIMB = 1.13;
const RUN_CLIMB = CONVENTIONAL_RISE.hold.run;
const RUN_CLIMB_MINUTES = 10;
const CLIMB_TOTAL_FLOOR = 29;
/** Minutes are kept in fives, so a small modality climbs by at least five. */
const CLIMB_MIN_MINUTES = 5;
/** The first week is at most this multiple of the mean of the last four weeks (the evaluator warns at 1.3) and of the last three (the audit warns at 1.15). */
const EASE_IN = 1.2;
const START_BASELINE = 1.1;
/** A building week is at most this multiple of the mean of the four weeks before it; the evaluator warns at 1.3. */
const ACUTE_CHRONIC = CONVENTIONAL_RISE.hold.chronic!;
/** A climbing week is a return week while it is below this share of the level it climbs to. */
const RETURN_PHASE_SHARE = 0.95;
export const DEFAULT_MAX_WEEKLY_MINUTES = 480;
/** Training a week assumed for an athlete who has an endurance event to ride and has not said how much they have; they are asked. */
export const RIDE_DEFAULT_MAX_WEEKLY_MINUTES = 660;
/** The most of the weekly minutes of a long ride's event that the weekly riding is built to, and of the event's own length that the longest ride reaches. */
export const RIDE_WEEK_SHARE = 0.7;
export const RIDE_LONG_SHARE = 0.55;
/** The longest ride is never more than this, and is never more than this share of the riding in its week. */
export const RIDE_LONG_MAX_MINUTES = 480;
/** The longest ride a plan builds to for an event that takes this long, in minutes. */
export const rideLongTarget = (eventMinutes: number): number => Math.min(eventMinutes * RIDE_LONG_SHARE, RIDE_LONG_MAX_MINUTES);
export const RIDE_LONG_OF_WEEK = 0.7;
/** The most a long ride can be in a week with this much riding, in fives of minutes. */
export const longRideRoom = (bikeMinutes: number, share: number = RIDE_LONG_OF_WEEK): number => Math.round((bikeMinutes * share) / 5) * 5;
/** A ride this long is taken as where the long rides start, when the athlete has not done one lately, and each is at most this much longer than the larger of the two before it. */
const RIDE_LONG_START = 90;
const RIDE_LONG_STEP = 1.2;
/** An easier week's long ride, as a share of the last building week's. */
const DELOAD_LONG_SHARE = 0.7;
/** What a minute of steady riding costs at most, against a moderate minute, in a plan with a long ride to train for. */
const RIDE_WEIGHT_MAX = 1;
/** What the rest of the week is taken to hold, as a share of the athlete's usual week for it, when riding is at its peak. */
const RIDE_OTHERS_SHARE = 0.75;
const RIDE_START_MINUTES = 20;
/** The way riding rises towards its target over the plan: in a straight line from where the athlete is, held back only by the step a week allows. */
const RIDE_CURVE = 1;
/** The athlete's recent weeks the baseline is the median of. */
export const BASELINE_WEEKS = 6;

/** A return week is one of those that climb back to the level the plan is built from, after a recovery week or a poor start. */
export type SkeletonKind = "build" | "deload" | "taper" | "recovery" | "return";
/** `total` is the week's minutes; `effort` is what they cost, in minutes of ordinary moderate training (the same as `total` when every modality is weighted 1). */
/** `longRide` is the day's longest ride, in minutes, in a plan with a long ride to train for; it is in `minutes.bike` too. */
export type SkeletonWeek = { weekStart: string; kind: SkeletonKind; race: boolean; phase: number; minutes: ModalityMinutes; total: number; effort: number; longRide?: number };
export type SkeletonPhase = { index: number; kind: SkeletonKind; startDate: string; endDate: string; weeklyHours: number };
/** `longRideShare` is the most of a week's riding that its longest ride may be, when it is not RIDE_LONG_OF_WEEK: what the athlete's own long-ride weeks show. */
export type Skeleton = { weeks: SkeletonWeek[]; phases: SkeletonPhase[]; baseline: ModalityMinutes & { total: number; effort: number }; longRideShare?: number };
export type SkeletonInput = {
  /** A Monday. */
  start: string;
  /** Race dates in order; the last is the one the plan peaks for. Not needed when `events` are given. */
  races?: readonly string[];
  /** What the athlete is training for. Events of priority A and B are raced, with a taper, and the last of them is the one the plan peaks for. */
  events?: readonly TrainingEvent[];
  /** The athlete's recent complete weeks by modality, oldest first. */
  recent: readonly Partial<ModalityMinutes>[];
  /** Minutes a week the athlete can train at most. */
  maxWeeklyMinutes?: number;
  /**
   * What a minute of each modality costs against a minute of ordinary moderate training, from the athlete's own watch load: a
   * gymnastics class is a fraction of one and a hard station session is several. Ramps, the ceiling and the weekly cap are
   * judged on effort, so minutes of an easy modality do not use up room that hard work needs. 1 for every modality when not given.
   */
  weights?: ModalityMinutes;
  /**
   * Minutes a week the athlete says are a regular commitment in a modality, such as a class or their swims. The typical week
   * is mixed to include them, without being any bigger than the recent weeks show.
   */
  commitments?: Partial<ModalityMinutes>;
  /**
   * Minutes a week the athlete does whatever the week is, because someone else sets them: a booked class, runs programmed by another
   * coach. Every week has at least these, the other modalities give way so that the week is no bigger in minutes, and they are part of
   * the typical week.
   */
  held?: Partial<ModalityMinutes>;
  /** The most of each modality the athlete has sustained, in minutes a week. A modality may be built up to this as well as to its usual multiple of the typical week. */
  demonstrated?: Partial<ModalityMinutes>;
  /** The readiness load factor: below 1 the first week is that share of the typical week, and the weeks after climb back to it. */
  startFactor?: number;
  /** What the plan builds for; "general" when not given. */
  goal?: Goal;
  /** The longest ride the athlete has done lately, in minutes: where the long rides start from. */
  longestRide?: number;
  /** The longest single ride the athlete can fit in, from what they have said; the long rides rise towards it and no further. */
  maxLongRideMinutes?: number;
  /** The most of a week's riding its longest ride may be; RIDE_LONG_OF_WEEK when not given. */
  longRideShare?: number;
};

const median = (values: readonly number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length === 0 ? 0 : sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};
const zero = (): ModalityMinutes => ({ strength: 0, run: 0, hyrox: 0, swim: 0, mobility: 0, bike: 0 });
const total = (minutes: ModalityMinutes) => MODALITIES.reduce((sum, key) => sum + minutes[key], 0);
const round5 = (value: number) => Math.round(value / 5) * 5;
const scaled = (minutes: ModalityMinutes, share: number): ModalityMinutes => Object.fromEntries(MODALITIES.map((key) => [key, round5(minutes[key] * share)])) as ModalityMinutes;
export const weeksBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / (7 * 86_400_000));
export const mondayOf = (date: string) => addDaysISO(date, -((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7));

/**
 * The athlete's typical week: the median of the weekly totals over the recent weeks, so one illness week or one big week does not set
 * it, split by the mix of modalities over those weeks. Modalities that rise and fall on their own do not add up to a week that happened.
 */
export function baselineFrom(recent: readonly Partial<ModalityMinutes>[]): ModalityMinutes & { total: number } {
  const last = recent.slice(-BASELINE_WEEKS);
  const typical = median(last.map((week) => MODALITIES.reduce((sum, key) => sum + (week[key] ?? 0), 0)));
  const sums = zero();
  for (const week of last) for (const key of MODALITIES) sums[key] += week[key] ?? 0;
  const all = total(sums);
  const minutes = zero();
  for (const key of MODALITIES) minutes[key] = all > 0 ? round5((typical * sums[key]) / all) : 0;
  return { ...minutes, total: total(minutes) };
}

type Role = { kind: SkeletonKind; share: number; race: boolean };

/** Takes five minutes at a time off the biggest modality until the week is within the limit. */
function trimTo(minutes: ModalityMinutes, limit: number): ModalityMinutes {
  const trimmed = { ...minutes };
  while (total(trimmed) > limit) {
    const biggest = MODALITIES.reduce((a, b) => (trimmed[b] > trimmed[a] ? b : a));
    if (trimmed[biggest] < 5) break;
    trimmed[biggest] -= 5;
  }
  return trimmed;
}

/**
 * The minutes of a week with what is held back in it, the rest giving way five minutes at a time from the biggest so that the week is no bigger than it
 * was. Short of anything to give, a held modality keeps its minutes and the week is bigger by what could not.
 */
export function holdFloors(minutes: ModalityMinutes, held: Partial<ModalityMinutes>): ModalityMinutes {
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
 * Raises each modality the athlete commits to up to the commitment, paid for by the modalities that are above their own, so that the
 * typical week is as big as the athlete has shown it to be, only mixed differently. Short of room, the commitments are met in proportion.
 */
export function withCommitments(baseline: ModalityMinutes & { total: number }, committed: ModalityMinutes): ModalityMinutes & { total: number } {
  const need = MODALITIES.reduce((sum, key) => sum + Math.max(0, committed[key] - baseline[key]), 0);
  const spare = MODALITIES.reduce((sum, key) => sum + Math.max(0, baseline[key] - committed[key]), 0);
  if (need <= 0 || spare <= 0) return baseline;
  const moved = Math.min(need, spare);
  const out = zero();
  for (const key of MODALITIES) {
    const change = committed[key] > baseline[key] ? ((committed[key] - baseline[key]) * moved) / need : (-(baseline[key] - committed[key]) * moved) / spare;
    out[key] = round5(baseline[key] + change);
  }
  return { ...out, total: total(out) };
}

/**
 * Holds a week to what the evaluator allows after the weeks before it: no modality more than a step above the larger of its last two
 * weeks, the whole week no more than a step above the larger of its last two and ACUTE_CHRONIC times the mean of its last four.
 * `prior` is the weeks before it, oldest first, the athlete's own first. `step` is the two weeks a step is taken from, the last two of `prior`
 * unless the week climbs back from an easier one. `rise` is how much a week may rise: the planner's convention unless a policy is given.
 */
export function heldToRamp(week: ModalityMinutes, prior: readonly ModalityMinutes[], step: readonly ModalityMinutes[] = prior.slice(-2), rise: RisePolicy = CONVENTIONAL_RISE): ModalityMinutes {
  const over = (ratio: number) => Math.round((ratio - 1) * 1000) / 1000;
  const out = { ...week };
  for (const key of MODALITIES) {
    const reference = Math.max(...step.map((entry) => entry[key]), 0);
    if (reference <= 0) continue;
    const reach = reference + (key === "run" ? Math.max(RUN_CLIMB_MINUTES, Math.floor((reference * over(rise.hold.run)) / 5) * 5) : Math.max(20, Math.floor((reference * over(rise.hold.other)) / 5) * 5));
    out[key] = Math.min(out[key], reach);
  }
  const totals = prior.map(total);
  const reference = Math.max(...step.map(total), 0);
  const chronic = totals.slice(-4).reduce((sum, value) => sum + value, 0) / Math.max(1, totals.slice(-4).length);
  const limits: number[] = [];
  if (rise.hold.chronic !== null && !rise.hold.chronicCoupled) limits.push(chronic * rise.hold.chronic);
  // With the week in the four, a ratio of r is a week of r/4 of the four taken together: at most (r/4 of the last three) over what is left.
  if (rise.hold.chronic !== null && rise.hold.chronicCoupled && totals.length >= 3) limits.push(((rise.hold.chronic / 4) * totals.slice(-3).reduce((sum, value) => sum + value, 0)) / (1 - rise.hold.chronic / 4));
  if (reference > 0) limits.push(reference + Math.max(CLIMB_TOTAL_FLOOR, Math.floor((reference * over(rise.hold.total)) / 5) * 5));
  return limits.length === 0 ? out : trimTo(out, Math.min(...limits));
}

/** One week's step up from `before` towards `target`, in fives: no modality, and not the whole week, rises faster than the evaluator allows. */
function climbStep(before: ModalityMinutes, target: ModalityMinutes, totalLimit = Infinity): ModalityMinutes {
  const next = zero();
  for (const key of MODALITIES) {
    const up = key === "run" ? Math.max(RUN_CLIMB_MINUTES, before.run * (RUN_CLIMB - 1)) : Math.max(CLIMB_MIN_MINUTES, before[key] * (CLIMB - 1));
    next[key] = Math.min(target[key], before[key] + Math.max(5, Math.floor(up / 5) * 5));
  }
  const previous = total(before);
  return trimTo(next, Math.min(Math.max(previous * CLIMB, previous + CLIMB_TOTAL_FLOOR), totalLimit));
}

/** Phases: a run of building weeks is one phase, and so is a run of return weeks; an easier week, a taper with its race week, and a recovery each stand alone. Sets each week's phase. */
export function phasesOf(weeks: SkeletonWeek[], lastRace: string): SkeletonPhase[] {
  const phases: SkeletonPhase[] = [];
  weeks.forEach((week, index) => {
    const previous = weeks[index - 1];
    const joins = previous !== undefined && week.kind === previous.kind && (week.kind === "build" || week.kind === "return");
    const joinsTaper = previous !== undefined && week.kind === "taper" && previous.kind === "taper" && !previous.race;
    if (joins || joinsTaper) { week.phase = phases.length - 1; return; }
    week.phase = phases.length;
    phases.push({ index: phases.length, kind: week.kind, startDate: week.weekStart, endDate: week.weekStart, weeklyHours: 0 });
  });
  for (const phase of phases) {
    const own = weeks.filter((week) => week.phase === phase.index);
    phase.startDate = own[0]!.weekStart;
    phase.endDate = phase.index === phases.length - 1 ? lastRace : addDaysISO(own.at(-1)!.weekStart, 6);
    // Training time only: the length of an event is the event's, and says nothing about how hard its phase is.
    phase.weeklyHours = Math.round((own.reduce((sum, week) => sum + week.total, 0) / own.length / 60) * 20) / 20;
  }
  return phases;
}

/** The most minutes a week the plan builds to: what the athlete has said, or, when they have not, the hours a plan for the kind of event assumes. */
export function weeklyCap(events: readonly TrainingEvent[], stated?: number): number {
  const ride = events.some((event) => event.kind === "ride" && event.minutes !== undefined && event.priority !== "C");
  return stated ?? (ride ? RIDE_DEFAULT_MAX_WEEKLY_MINUTES : DEFAULT_MAX_WEEKLY_MINUTES);
}

export function buildSkeleton(input: SkeletonInput): Skeleton {
  // What the athlete is training for. A plan given only race dates is a plan for one kind of event, as it always was.
  const events: TrainingEvent[] = input.events
    ? [...input.events].sort((a, b) => a.date.localeCompare(b.date))
    : [...(input.races ?? [])].sort().map((date, index, all): TrainingEvent => ({ date, kind: input.goal === "hyrox" ? "hyrox" : "general", priority: index === all.length - 1 ? "A" : "B" }));
  const planned = [...new Set(plannedEvents(events).map((event) => event.date))].sort();
  const lastRace = planned.at(-1);
  if (!lastRace) throw new Error("A skeleton needs a race.");
  // Everything below runs in effort: a minute of each modality weighted by what it costs, and is turned back into minutes at the end.
  const weights = Object.fromEntries(MODALITIES.map((key) => [key, Math.min(3, Math.max(0.25, input.weights?.[key] ?? 1))])) as ModalityMinutes;
  // Steady riding costs no more than a moderate minute, whatever the athlete's short hard rides cost them.
  if ((input.events ?? []).some((event) => event.kind === "ride" && event.minutes !== undefined && event.priority !== "C")) weights.bike = Math.min(weights.bike, RIDE_WEIGHT_MAX);
  const weigh = (minutes: Partial<ModalityMinutes>): ModalityMinutes => Object.fromEntries(MODALITIES.map((key) => [key, (minutes[key] ?? 0) * weights[key]])) as ModalityMinutes;
  const unweigh = (effort: ModalityMinutes): ModalityMinutes => Object.fromEntries(MODALITIES.map((key) => [key, round5(effort[key] / weights[key])])) as ModalityMinutes;
  const recent = input.recent.map(weigh);
  const demonstrated = weigh(input.demonstrated ?? {});
  const held = Object.fromEntries(MODALITIES.map((key) => [key, round5(Math.max(0, input.held?.[key] ?? 0))])) as ModalityMinutes;
  const baseline = withCommitments(baselineFrom(recent), weigh(Object.fromEntries(MODALITIES.map((key) => [key, Math.max(input.commitments?.[key] ?? 0, held[key])])) as ModalityMinutes));
  if (baseline.total <= 0) throw new Error("A skeleton needs some recent training to start from.");
  const weekCount = weeksBetween(input.start, mondayOf(lastRace)) + 1;
  if (weekCount < 1) throw new Error("The last race is before the start.");
  const starts = Array.from({ length: weekCount }, (_, index) => addDaysISO(input.start, index * 7));
  const eventWeek = (event: TrainingEvent) => weeksBetween(input.start, mondayOf(event.date));

  // How much each event asks for in a week, as the weeks go by, and what that makes of the rates and limits of the week: the most any one asks.
  const emphasis = (event: TrainingEvent, index: number): number => {
    const at = eventWeek(event);
    const own = KIND_PROFILES[event.kind];
    if (index > at) return 0;
    return own.lead <= 0 ? 1 : own.floor + (1 - own.floor) * Math.min(1, Math.max(0, 1 - (at - index) / own.lead));
  };
  const profileAt = (index: number): { growth: ModalityMinutes; peak: ModalityMinutes; stepMinutes: ModalityMinutes; hold: ModalityMinutes; start: ModalityMinutes } => {
    const asks = events.map((event) => ({ own: KIND_PROFILES[event.kind], weight: emphasis(event, index) })).filter((entry) => entry.weight > 0);
    const out = { growth: zero(), peak: { ...STEPS }, stepMinutes: { ...STEPS }, hold: { ...STEPS }, start: zero() };
    for (const key of MODALITIES) {
      out.growth[key] = Math.max(0, ...asks.map((entry) => entry.weight * entry.own.growth[key]));
      out.start[key] = Math.max(0, ...asks.map((entry) => entry.own.start?.[key] ?? (key === "hyrox" ? HYROX_FLOOR : 0)));
      out.peak[key] = Math.max(1, ...asks.map((entry) => 1 + entry.weight * (entry.own.peak[key] - 1)));
      out.stepMinutes[key] = Math.max(5, ...asks.map((entry) => entry.own.stepMinutes[key]));
      // What the athlete keeps of their usual week for a modality that is not growing: all of it for any event that keeps it, less for one that gives way to its own.
      out.hold[key] = Math.max(0, ...asks.map((entry) => 1 - entry.weight * (1 - entry.own.hold[key])));
    }
    return out;
  };

  // A long ride to train for: riding is led by a target the athlete is taken to over the plan, instead of by a rate of growth, since a rate of growth
  // from a few minutes of riding never arrives, and the athlete's own weekly hours are what it is fitted into.
  const ride = [...events].reverse().find((event) => event.kind === "ride" && event.minutes !== undefined && event.priority !== "C");
  // A triathlon to train for: swimming and riding grow with the running, and give way to the week's ceiling with it, where in other plans a swim is kept and a ride is led by a target.
  const triathlon = events.some((event) => event.kind === "triathlon" && event.priority !== "C");
  const cap = weeklyCap(events, input.maxWeeklyMinutes);
  const others = total(unweigh(baseline)) - unweigh(baseline).bike;
  // Riding starts at a ride's worth of minutes at least: a few minutes a week is not a session.
  const bikeBaseline = Math.max(unweigh(baseline).bike, RIDE_START_MINUTES);
  const bikeTarget = ride ? Math.max(bikeBaseline, Math.min(ride.minutes! * RIDE_WEEK_SHARE, cap - others * RIDE_OTHERS_SHARE)) : 0;
  const rideBuildEnd = ride ? Math.max(1, eventWeek(ride) - TAPER_SHARES.final.length - 1) : 0;
  const rideProgress = (index: number) => (ride ? Math.min(1, Math.max(0, index / rideBuildEnd)) ** RIDE_CURVE : 0);
  /** What riding is taken to in a week, in effort. */
  const bikeLed = (index: number): number => weights.bike * (bikeBaseline + (bikeTarget - bikeBaseline) * rideProgress(index));
  // The weekly cap is hours the athlete has, so it is turned into effort at the cost per minute of their own mix.
  const effortPerMinute = baseline.total / Math.max(1, total(unweigh(baseline)));
  const ceiling = ride ? cap * effortPerMinute : Math.min(cap * effortPerMinute, baseline.total * PEAK_TOTAL);

  // What each week is, decided by the races: race week, the taper before it, the recovery after it. A goal with no race has none of them: its own week is an easier one, and the plan climbs to it.
  const role = new Map<number, Role>();
  const races = [...new Set(racedEvents(events).map((event) => event.date))].sort();
  races.forEach((race) => {
    const index = weeksBetween(input.start, mondayOf(race));
    if (index < 0 || index >= weekCount) return;
    const final = race === lastRace;
    const tapers = final ? TAPER_SHARES.final : TAPER_SHARES.other;
    role.set(index, { kind: "taper", share: final ? RACE_WEEK_SHARE.final : RACE_WEEK_SHARE.other, race: true });
    tapers.forEach((share, back) => { const at = index - tapers.length + back; if (at >= 0 && !role.has(at)) role.set(at, { kind: "taper", share, race: false }); });
    if (!final && index + 1 < weekCount && !role.has(index + 1)) role.set(index + 1, { kind: "recovery", share: RECOVERY_SHARE, race: false });
  });
  for (const date of plannedEvents(events).filter((event) => event.goal && !event.horizon).map((event) => event.date)) {
    const index = weeksBetween(input.start, mondayOf(date));
    if (index >= 0 && index < weekCount && !role.has(index)) role.set(index, { kind: "deload", share: DELOAD_SHARE, race: false });
  }

  // The weeks between races are cut into blocks of building weeks, each but the last closed by an easier week, so that the last
  // block runs straight into the taper and none is longer than MAX_BUILD_WEEKS.
  const deloads = new Set<number>();
  for (let from = 0; from < weekCount; ) {
    if (role.has(from)) { from++; continue; }
    let to = from;
    while (to < weekCount && !role.has(to)) to++;
    const weeks = to - from;
    const blocks = Math.max(1, Math.floor((weeks + 1) / (BUILD_WEEKS + 1)), Math.ceil((weeks + 1) / (MAX_BUILD_WEEKS + 1)));
    const building = weeks - (blocks - 1);
    let at = from;
    for (let block = 0; block < blocks - 1; block++) {
      at += Math.floor(building / blocks) + (block < building % blocks ? 1 : 0);
      deloads.add(at++);
    }
    from = to;
  }

  // The first week steps up from the weeks just done, not from the typical week: an athlete who has been below it is eased back to it.
  const weeklyTotal = (week: Partial<ModalityMinutes>) => MODALITIES.reduce((sum, key) => sum + (week[key] ?? 0), 0);
  const meanOfLast = (count: number) => { const last = recent.slice(-count).map(weeklyTotal); return last.reduce((sum, value) => sum + value, 0) / Math.max(1, last.length); };
  const priorTotals = recent.map(weeklyTotal);
  const lastTwo = recent.slice(-2);
  const startFrom = zero();
  for (const key of MODALITIES) startFrom[key] = Math.max(0, ...lastTwo.map((week) => week[key] ?? 0));
  const largerOfLastTwo = Math.max(0, ...lastTwo.map(weeklyTotal));
  const factor = Math.min(1, Math.max(0.3, input.startFactor ?? 1));
  const startLimit = Math.min(Math.max(largerOfLastTwo * CLIMB, largerOfLastTwo + CLIMB_TOTAL_FLOOR), EASE_IN * meanOfLast(4), START_BASELINE * meanOfLast(3));

  /** Lays out the weeks with the growth rates scaled; `clipped` says whether a ceiling held the volume back. */
  const simulate = (scale: number): { weeks: SkeletonWeek[]; clipped: boolean } => {
    const weeks: SkeletonWeek[] = [];
    let clipped = false;
    let chain: ModalityMinutes = { ...baseline };
    // While the athlete is climbing back to a level, weeks step up towards it and no easier week is put in the way.
    let climbTo: ModalityMinutes | null = null;
    // Weeks in a row without an easier one, the way the evaluator counts them, and whether a planned easier week was held back by a climb.
    let sinceEasier = 0;
    let owed = false;
    // The average of the building weeks the last easier week, taper or recovery follows, in effort; 0 when there are none.
    const blockMean = (): number => {
      let back = weeks.length - 1;
      while (back >= 0 && (weeks[back]!.kind === "taper" || weeks[back]!.kind === "recovery")) back--;
      const block: number[] = [];
      for (; back >= 0 && weeks[back]!.kind === "build"; back--) block.push(weeks[back]!.total);
      return block.length > 0 ? block.reduce((sum, value) => sum + value, 0) / block.length : 0;
    };
    const freeAhead = (index: number) => { let count = 0; while (index + count < weekCount && !role.has(index + count)) count++; return count; };
    starts.forEach((weekStart, index) => {
      const fixed = role.get(index);
      let kind: SkeletonKind;
      let minutes: ModalityMinutes;
      if (fixed) {
        kind = fixed.kind;
        // A taper, a race week or a recovery is a share of the lower of the last building week and the block's average: a block that rose steeply ends above its own average.
        const mean = blockMean();
        minutes = scaled(chain, mean > 0 ? (fixed.share * Math.min(total(chain), mean)) / Math.max(1, total(chain)) : fixed.share);
        sinceEasier = 0;
        // The climb back is to the athlete's own level, not to a first week that was eased for how they started.
        if (fixed.kind === "recovery") { climbTo = scaled(Object.fromEntries(MODALITIES.map((key) => [key, Math.max(chain[key], baseline[key])])) as ModalityMinutes, RETURN_SHARE); chain = minutes; }
      } else if (((deloads.has(index) || owed) && (!climbTo || sinceEasier >= BUILD_WEEKS) && freeAhead(index) >= 2) || (sinceEasier >= MAX_BUILD_WEEKS && freeAhead(index) >= 2)) {
        kind = "deload";
        const mean = blockMean();
        minutes = scaled(chain, mean > 0 ? Math.max(DELOAD_FLOOR, Math.min(DELOAD_SHARE, (DELOAD_BLOCK_SHARE * mean) / Math.max(1, total(chain)))) : DELOAD_SHARE);
        sinceEasier = 0;
        owed = false;
      } else {
        if (deloads.has(index) || owed) owed = freeAhead(index) >= 2;
        kind = "build";
        sinceEasier++;
        const next = zero();
        let aim = 0;
        let stepped = false;
        if (index === 0) {
          stepped = true;
          aim = baseline.total;
          Object.assign(next, climbStep(startFrom, factor < 1 ? scaled(baseline, factor) : baseline, startLimit));
          if (MODALITIES.some((key) => !(ride && key === "bike") && next[key] < baseline[key])) climbTo = { ...baseline };
          if (total(next) <= weeklyTotal(recent.at(-1) ?? {}) * DIP) sinceEasier = 0;
        } else if (climbTo) {
          stepped = true;
          // From the last building week, so an easier week in the middle of a climb does not restart it.
          aim = total(climbTo);
          Object.assign(next, climbStep(scaled(chain, 1), climbTo));
          if (MODALITIES.every((key) => (ride && key === "bike") || next[key] >= climbTo![key])) climbTo = null;
        } else {
          const profile = profileAt(index);
          for (const key of MODALITIES) {
            const floorOf = key === "hyrox" ? profile.start.hyrox : profile.start[key] * weights[key];
            const from = index > 0 ? Math.max(chain[key], floorOf) : chain[key];
            // Never more than a step above what last week showed, rounding included, or the evaluator reads it as a ramp.
            const shown = round5(chain[key]);
            const step = key === "run" ? Math.max(RUN_CLIMB_MINUTES, shown * (RUN_CLIMB - 1)) : Math.max(profile.stepMinutes[key], shown * (CLIMB - 1));
            const reach = shown + Math.max(5, Math.floor(step / 5) * 5);
            if (key === "bike" && ride) {
              // Led by the target: as far towards it as a step allows, and never clipped, since a step is what holds it back.
              next[key] = Math.min(bikeLed(index), Math.max(reach, from));
              continue;
            }
            const gap = demonstrated[key] > 0 ? Math.min(REBUILD_BOOST_MAX, Math.max(0, demonstrated[key] / Math.max(from, 1) - 1)) : 0;
            const grown = index === 0 ? from : Math.min(from * (1 + profile.growth[key] * scale * (1 + gap)), Math.max(reach, from));
            const limit = Math.max(Math.max(baseline[key], floorOf) * profile.peak[key], demonstrated[key]);
            // A modality that does not grow, a swim or a class, still comes back to the athlete's usual week for it; it is not left at the share it climbed to.
            const restored = profile.growth[key] === 0 ? Math.min(baseline[key] * profile.hold[key], reach) : 0;
            if (grown > limit + 0.5) clipped = true;
            // A modality the athlete keeps only part of eases down to that part, a tenth a week at most.
            const heldDown = profile.growth[key] === 0 && from > baseline[key] * profile.hold[key] + 0.5 ? Math.max(baseline[key] * profile.hold[key], from * 0.9) : Infinity;
            next[key] = Math.min(Math.max(grown, restored), limit, heldDown);
          }
        }
        // Riding led by a target steps towards it whatever else the week is doing.
        if (ride && stepped) {
          const shown = round5(chain.bike);
          const step = Math.max(profileAt(index).stepMinutes.bike, shown * (CLIMB - 1));
          next.bike = Math.min(bikeLed(index), shown + Math.max(5, Math.floor(step / 5) * 5));
        }
        // Over the ceiling, only what is growing gives way, in proportion; swimming and mobility keep their minutes, and so does riding that is led by a target.
        const giving: readonly (keyof ModalityMinutes)[] = ["strength", "run", "hyrox", ...(triathlon ? (["swim"] as const) : []), ...(triathlon && !ride ? (["bike"] as const) : [])];
        const fixedMinutes = next.mobility + (triathlon ? 0 : next.swim) + (ride ? next.bike : 0);
        const growing = giving.reduce((sum, key) => sum + next[key], 0);
        if (fixedMinutes + growing > ceiling + 0.5 && growing > 0) {
          clipped = true;
          const share = Math.max(0, (ceiling - fixedMinutes) / growing);
          for (const key of giving) next[key] *= share;
        }
        // The cap is hours on the clock, whatever the mix of the week: the same effort costs more minutes in a week of swimming and mobility than in the athlete's usual one.
        const clock = (key: keyof ModalityMinutes) => next[key] / weights[key];
        const clockGiving: readonly (keyof ModalityMinutes)[] = ["strength", "run", "hyrox", ...(triathlon ? (["swim"] as const) : []), ...(ride ? [] : (["bike"] as const))];
        const clockFixed = clock("mobility") + (triathlon ? 0 : clock("swim")) + (ride ? clock("bike") : 0);
        const clockGrowing = clockGiving.reduce((sum, key) => sum + clock(key), 0);
        if (clockFixed + clockGrowing > cap + 0.5 && clockGrowing > 0) {
          clipped = true;
          const share = Math.max(0, (cap - clockFixed) / clockGrowing);
          for (const key of clockGiving) next[key] *= share;
        }
        chain = next;
        minutes = scaled(chain, 1);
        // Against the mean of the four weeks before it, the athlete's own history first.
        const lastFour = [...priorTotals, ...weeks.map((week) => week.total)].slice(-4);
        const chronic = lastFour.reduce((sum, value) => sum + value, 0) / Math.max(1, lastFour.length);
        if (total(minutes) > ACUTE_CHRONIC * chronic) { minutes = trimTo(minutes, ACUTE_CHRONIC * chronic); chain = { ...minutes }; }
        if (total(minutes) < aim * RETURN_PHASE_SHARE) kind = "return";
      }
      weeks.push({ weekStart, kind, race: fixed?.race ?? false, phase: 0, minutes, total: total(minutes), effort: total(minutes) });
    });
    return { weeks, clipped };
  };

  // The athlete grows as fast as still arrives at a ceiling only at the end of the build: a long plan more slowly than the usual rates,
  // a short one faster, up to GROWTH_SCALE_MAX. A ceiling reached early would be sat on for weeks, with nothing left to progress.
  let weeks = simulate(GROWTH_SCALE_MAX).weeks;
  if (simulate(GROWTH_SCALE_MAX).clipped) {
    let low = 0;
    let high = GROWTH_SCALE_MAX;
    for (let step = 0; step < 24; step++) {
      const mid = (low + high) / 2;
      if (simulate(mid).clipped) high = mid; else low = mid;
    }
    weeks = simulate(low).weeks;
  }

  for (const week of weeks) {
    week.minutes = unweigh(week.minutes);
    week.total = total(week.minutes);
  }
  // What is held is in every week, however light; the rest of the week gives way for it, down to HELD_GIVE_MIN of itself.
  const heldKeys = MODALITIES.filter((key) => held[key] > 0);
  const givers = MODALITIES.filter((key) => !heldKeys.includes(key) && !(ride && key === "bike"));
  if (heldKeys.length > 0) {
    for (const week of weeks) {
      const target = total(week.minutes);
      const next = { ...week.minutes };
      for (const key of heldKeys) next[key] = Math.max(next[key], held[key]);
      const kept = heldKeys.reduce((sum, key) => sum + next[key], 0);
      const rest = givers.reduce((sum, key) => sum + week.minutes[key], 0);
      const scale = rest > 0 ? Math.min(1, Math.max(HELD_GIVE_MIN, (target - kept) / rest)) : 1;
      for (const key of givers) next[key] = round5(week.minutes[key] * scale);
      week.minutes = next;
      week.total = total(next);
    }
  }
  // The evaluator judges minutes, and weighting then rounding can leave a building week a few minutes over what its rules allow:
  // each one is held to them in minutes, against the larger of the two weeks before it, the athlete's own weeks first.
  const priorMinutes = input.recent.map((week) => Object.fromEntries(MODALITIES.map((key) => [key, week[key] ?? 0])) as ModalityMinutes);
  const rampBuilds = (): void => {
    weeks.forEach((week, index) => {
      if (week.kind !== "build" && week.kind !== "return") return;
      week.minutes = heldToRamp(week.minutes, [...priorMinutes, ...weeks.slice(0, index).map((entry) => entry.minutes)]);
      week.total = total(week.minutes);
    });
  };
  rampBuilds();
  // An easier phase is judged in minutes against the average of the building weeks it follows, so a week eased in effort that the steps above
  // have since held below its plan, or one that a held class keeps up, is eased again until its phase is as far under the build as it has to be.
  const buildBefore = (index: number): number[] => {
    let back = index - 1;
    while (back >= 0 && weeks[back]!.kind !== "build") back--;
    const block: number[] = [];
    for (; back >= 0 && weeks[back]!.kind === "build"; back--) block.push(weeks[back]!.total);
    return block;
  };
  const easeTo = (week: SkeletonWeek, target: number): void => {
    const now = total(week.minutes);
    const keep = heldKeys.reduce((sum, key) => sum + week.minutes[key], 0);
    if (now <= target || now - keep <= 0) return;
    const scale = Math.max(HELD_GIVE_MIN, (target - keep) / (now - keep));
    for (const key of MODALITIES) if (!heldKeys.includes(key)) week.minutes[key] = round5(week.minutes[key] * scale);
    week.total = total(week.minutes);
  };
  const easeEasier = (): void => {
    for (let index = 0; index < weeks.length; ) {
      const kind = weeks[index]!.kind;
      let end = index + 1;
      while (end < weeks.length && weeks[end]!.kind === kind) end++;
      const block = buildBefore(index);
      if (block.length > 0 && kind !== "build" && kind !== "return") {
        const reference = block.reduce((sum, value) => sum + value, 0) / block.length;
        const run = weeks.slice(index, end);
        const wanted = reference * EASIER_BLOCK_SHARE[kind] * run.length;
        const now = run.reduce((sum, week) => sum + week.total, 0);
        if (now > wanted && wanted > 0) for (const week of run) easeTo(week, week.total * (wanted / now));
      }
      index = end;
    }
  };
  // The builds after an easier week are held to the ramps again from the weeks as they now are, and the easier weeks once more from the builds as they now are.
  for (let pass = 0; pass < 2; pass++) { easeEasier(); rampBuilds(); }
  easeEasier();
  // What is held is in every week the steps above could have trimmed it from: the rest of the week gives way, so no week is bigger than the steps allowed.
  if (heldKeys.length > 0) for (const week of weeks) { week.minutes = holdFloors(week.minutes, held); week.total = total(week.minutes); }
  for (const week of weeks) week.effort = Math.round(MODALITIES.reduce((sum, key) => sum + week.minutes[key] * weights[key], 0));

  // The long ride of each week: the day's ride the event is trained for, rising towards its own target and no more than a step above the larger of
  // the two before it, easier in an easier week, and never most of the riding of its week.
  if (ride) {
    const longPeak = Math.min(rideLongTarget(ride.minutes!), input.maxLongRideMinutes ?? Infinity);
    const longStart = Math.min(input.longestRide ?? RIDE_LONG_START, longPeak);
    const longs = [longStart];
    let lastBuilding = longStart;
    const rideWeek = eventWeek(ride);
    weeks.forEach((week, index) => {
      if (index === rideWeek) return;
      const room = longRideRoom(week.minutes.bike, input.longRideShare);
      let long: number;
      if (week.kind === "build" || week.kind === "return") {
        const target = longStart + (longPeak - longStart) * rideProgress(index);
        long = Math.min(target, Math.max(...longs.slice(-2)) * RIDE_LONG_STEP + 15, room, longPeak);
        lastBuilding = Math.max(0, round5(long));
      } else long = Math.min(lastBuilding * DELOAD_LONG_SHARE, room);
      week.longRide = Math.max(0, round5(long));
      longs.push(week.longRide);
    });
  }

  const phases = phasesOf(weeks, lastRace);
  const baselineMinutes = unweigh(baseline);
  return { weeks, phases, baseline: { ...baselineMinutes, total: total(baselineMinutes), effort: baseline.total }, ...(input.longRideShare !== undefined ? { longRideShare: input.longRideShare } : {}) };
}

export type ResumeInput = {
  /** The first week to plan again, a Monday. Weeks before it are done or under way. */
  from: string;
  /** The athlete's complete weeks by modality before `from`, oldest first, as they happened. */
  recent: readonly Partial<ModalityMinutes>[];
  /** The week under way, as it is going to be: what was planned less what was missed. When not given it is taken as planned. */
  current?: Partial<ModalityMinutes>;
  /** The readiness load factor: below 1 the first week is that share of what was planned and the weeks after climb back to the plan. */
  startFactor?: number;
};

const filled = (minutes: Partial<ModalityMinutes>): ModalityMinutes => Object.fromEntries(MODALITIES.map((key) => [key, round5(Math.max(0, minutes[key] ?? 0))])) as ModalityMinutes;

/**
 * Weeks since the last easier one, counting back from the last of `totals`: an easier week is at or below DIP of the larger of the two before
 * it, or below `usual` of the athlete's typical week, which is rebuilding and not building.
 */
function weeksSinceEasier(totals: readonly number[], usual: number): number {
  let since = 0;
  for (let index = totals.length - 1; index >= 0; index--) {
    const reference = Math.max(totals[index - 1] ?? 0, totals[index - 2] ?? 0);
    if ((reference > 0 && totals[index]! <= reference * DIP) || totals[index]! < usual) break;
    since++;
  }
  return since;
}

/**
 * The skeleton again from a later week, from what the athlete did and how they are recovering. It keeps the layout, the peak and every
 * week the plan already had: a week is as planned unless the athlete's own weeks or their recovery do not allow it, and then it is
 * eased as far as they require and climbs back to the plan at the evaluator's own pace. An athlete who followed the plan gets the same
 * weeks back. A planned easier week is left out while the athlete is still below the level it would ease from, unless that would leave more
 * than MAX_BUILD_WEEKS of building before the next easier week, and a taper or recovery after a lighter week is lighter by as much. Never above the plan: what an athlete
 * does beyond it is not progress the plan has not earned.
 * Pure and deterministic.
 */
export function resumeSkeleton(original: Skeleton, input: ResumeInput): Skeleton {
  const ahead = original.weeks.filter((week) => week.weekStart >= input.from);
  if (ahead.length === 0) return original;
  const done = original.weeks.filter((week) => week.weekStart < input.from);
  const lastRace = original.phases.at(-1)!.endDate;
  const underway = done.at(-1)?.weekStart === addDaysISO(input.from, -7) ? done.at(-1) : undefined;

  const sequence = input.recent.map(filled);
  if (underway) sequence.push(input.current ? filled(input.current) : { ...underway.minutes });
  // What the evaluator will take the athlete's usual week to be: the median of their last twelve weeks as the review finds them.
  const lastTwelve = sequence.map(total).slice(-12).sort((a, b) => a - b);
  const usual = (lastTwelve[Math.floor(lastTwelve.length / 2)] ?? 0) * REBUILDING_SHARE;
  let since = weeksSinceEasier(sequence.map(total), usual);
  const factor = Math.min(1, Math.max(0.3, input.startFactor ?? 1));

  const weeks: SkeletonWeek[] = [];
  // A building week eased below its plan is a week the athlete climbs back from: the next one is a step above it, not a return to the level before.
  let climbing = false;
  ahead.forEach((planned, index) => {
    const wasPlanned = index === 0 ? underway : ahead[index - 1];
    // How far the athlete is below the plan, as the evaluator reads a level: the larger of the last two weeks against the larger of the two planned.
    const at = original.weeks.indexOf(planned);
    const plannedLevel = Math.max(original.weeks[at - 1]?.total ?? 0, original.weeks[at - 2]?.total ?? 0);
    const level = Math.max(...sequence.slice(-2).map(total), 0);
    const ratio = plannedLevel > 0 ? level / plannedLevel : 1;
    const behind = ratio < RETURN_PHASE_SHARE;
    // The easier week is left out only if the weeks of building that follow still end in an easier one within MAX_BUILD_WEEKS.
    let building = 0;
    while ((ahead[index + 1 + building]?.kind === "build" || ahead[index + 1 + building]?.kind === "return")) building++;
    const skipped = planned.kind === "deload" && behind && wasPlanned !== undefined && since + 1 + building <= MAX_BUILD_WEEKS;
    // An easier week, a taper or a recovery keeps its size against the week before it: after a lighter week it is lighter by as much.
    const eases = behind && !skipped && (planned.kind === "deload" || planned.kind === "taper" || planned.kind === "recovery");
    const target = skipped ? { ...wasPlanned!.minutes } : eases ? scaled(planned.minutes, ratio) : { ...planned.minutes };
    // Readiness eases the first week whatever it was, except a race week, which is already as light as it is going to be.
    const minutes = heldToRamp(index === 0 && factor < 1 && !planned.race ? scaled(target, factor) : target, sequence, climbing ? [sequence.at(-1)!] : undefined);
    const weekTotal = total(minutes);
    const reference = Math.max(...sequence.slice(-2).map(total), 0);
    since = (reference > 0 && weekTotal <= reference * DIP) || weekTotal < usual ? 0 : since + 1;
    const kind: SkeletonKind = skipped ? "return" : (planned.kind === "build" || planned.kind === "return") && weekTotal < planned.total * RETURN_PHASE_SHARE ? "return" : planned.kind;
    weeks.push({
      weekStart: planned.weekStart, kind, race: planned.race, phase: 0, minutes, total: weekTotal,
      effort: planned.total > 0 ? Math.round((planned.effort * weekTotal) / planned.total) : weekTotal,
      ...(planned.longRide !== undefined ? { longRide: Math.min(planned.longRide, longRideRoom(minutes.bike, original.longRideShare)) } : {}),
    });
    climbing = (planned.kind === "build" || planned.kind === "return") && !skipped && weekTotal < planned.total * RETURN_PHASE_SHARE;
    sequence.push(minutes);
  });

  const all = [...done.map((week) => ({ ...week, minutes: { ...week.minutes } })), ...weeks];
  return { weeks: all, phases: phasesOf(all, lastRace), baseline: original.baseline, ...(original.longRideShare !== undefined ? { longRideShare: original.longRideShare } : {}) };
}