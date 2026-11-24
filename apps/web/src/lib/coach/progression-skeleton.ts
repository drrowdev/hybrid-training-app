import { addDaysISO } from "@hta/domain";
import { MODALITIES, type ModalityMinutes } from "./progression-eval";

/**
 * The volume skeleton of a plan: how many minutes of each modality every week to the last race, built by fixed rules from the
 * athlete's own recent weeks. The head coach writes phase names, reasons and sessions inside it; it never computes volume.
 * Pure and deterministic, so two plans for the same athlete and data start from the same numbers.
 */

// heuristic, no calibration data: common practice for an experienced recreational athlete building toward a race.
/** The usual weekly growth of a modality's minutes in a building week. A plan grows at up to GROWTH_SCALE_MAX times this, as fast as still arrives at its ceiling only at its end. */
export const GROWTH: ModalityMinutes = { strength: 0.015, run: 0.04, hyrox: 0.06, swim: 0, mobility: 0 };
/** What a modality may grow to, as a multiple of the athlete's recent weekly minutes. */
export const PEAK_FACTOR: ModalityMinutes = { strength: 1.15, run: 1.5, hyrox: 2.5, swim: 1, mobility: 1 };
/**
 * What a plan builds for decides how its minutes are shared. A race of stations asks for station work to grow and the lifting to be
 * held at what the athlete has, since a long lifting background is kept with the sets it already does; a general plan grows both.
 */
export type Goal = "general" | "hyrox";
export const GOAL_PROFILES: Record<Goal, { growth: ModalityMinutes; peak: ModalityMinutes; stepMinutes: ModalityMinutes }> = {
  general: { growth: GROWTH, peak: PEAK_FACTOR, stepMinutes: { strength: 5, run: 5, hyrox: 5, swim: 5, mobility: 5 } },
  // Station work may step up ten minutes a week where a tenth of it is less; the evaluator allows twenty.
  hyrox: { growth: { ...GROWTH, strength: 0, hyrox: 0.08 }, peak: { ...PEAK_FACTOR, strength: 1 }, stepMinutes: { strength: 5, run: 5, hyrox: 10, swim: 5, mobility: 5 } },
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
/** An easier week, as a share of the building week before it. */
export const DELOAD_SHARE = 0.75;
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
const RUN_CLIMB = 1.09;
const RUN_CLIMB_MINUTES = 10;
const CLIMB_TOTAL_FLOOR = 29;
/** Minutes are kept in fives, so a small modality climbs by at least five. */
const CLIMB_MIN_MINUTES = 5;
/** The first week is at most this multiple of the mean of the last four weeks (the evaluator warns at 1.3) and of the last three (the audit warns at 1.15). */
const EASE_IN = 1.2;
const START_BASELINE = 1.1;
/** A building week is at most this multiple of the mean of the four weeks before it; the evaluator warns at 1.3. */
const ACUTE_CHRONIC = 1.25;
/** A climbing week is a return week while it is below this share of the level it climbs to. */
const RETURN_PHASE_SHARE = 0.95;
export const DEFAULT_MAX_WEEKLY_MINUTES = 480;
/** The athlete's recent weeks the baseline is the median of. */
export const BASELINE_WEEKS = 6;
/** A race is added to its week's hours so a taper is judged the way the audit does, race day included. */
export const RACE_MINUTES = 90;

/** A return week is one of those that climb back to the level the plan is built from, after a recovery week or a poor start. */
export type SkeletonKind = "build" | "deload" | "taper" | "recovery" | "return";
/** `total` is the week's minutes; `effort` is what they cost, in minutes of ordinary moderate training (the same as `total` when every modality is weighted 1). */
export type SkeletonWeek = { weekStart: string; kind: SkeletonKind; race: boolean; phase: number; minutes: ModalityMinutes; total: number; effort: number };
export type SkeletonPhase = { index: number; kind: SkeletonKind; startDate: string; endDate: string; weeklyHours: number };
export type Skeleton = { weeks: SkeletonWeek[]; phases: SkeletonPhase[]; baseline: ModalityMinutes & { total: number; effort: number } };

export type SkeletonInput = {
  /** A Monday. */
  start: string;
  /** Race dates in order; the last is the one the plan peaks for. */
  races: readonly string[];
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
};

const median = (values: readonly number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length === 0 ? 0 : sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};
const zero = (): ModalityMinutes => ({ strength: 0, run: 0, hyrox: 0, swim: 0, mobility: 0 });
const total = (minutes: ModalityMinutes) => MODALITIES.reduce((sum, key) => sum + minutes[key], 0);
const round5 = (value: number) => Math.round(value / 5) * 5;
const scaled = (minutes: ModalityMinutes, share: number): ModalityMinutes => Object.fromEntries(MODALITIES.map((key) => [key, round5(minutes[key] * share)])) as ModalityMinutes;
const weeksBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / (7 * 86_400_000));
const mondayOf = (date: string) => addDaysISO(date, -((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7));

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
 * Raises each modality the athlete commits to up to the commitment, paid for by the modalities that are above their own, so that the
 * typical week is as big as the athlete has shown it to be, only mixed differently. Short of room, the commitments are met in proportion.
 */
function withCommitments(baseline: ModalityMinutes & { total: number }, committed: ModalityMinutes): ModalityMinutes & { total: number } {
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
 * unless the week climbs back from an easier one.
 */
function heldToRamp(week: ModalityMinutes, prior: readonly ModalityMinutes[], step: readonly ModalityMinutes[] = prior.slice(-2)): ModalityMinutes {
  const out = { ...week };
  for (const key of MODALITIES) {
    const reference = Math.max(...step.map((entry) => entry[key]), 0);
    if (reference <= 0) continue;
    const reach = reference + (key === "run" ? Math.max(RUN_CLIMB_MINUTES, Math.floor((reference * (RUN_CLIMB - 1)) / 5) * 5) : Math.max(20, Math.floor((reference * 0.15) / 5) * 5));
    out[key] = Math.min(out[key], reach);
  }
  const totals = prior.map(total);
  const reference = Math.max(...step.map(total), 0);
  const chronic = totals.slice(-4).reduce((sum, value) => sum + value, 0) / Math.max(1, totals.slice(-4).length);
  const limits = [chronic * ACUTE_CHRONIC];
  if (reference > 0) limits.push(reference + Math.max(CLIMB_TOTAL_FLOOR, Math.floor((reference * 0.15) / 5) * 5));
  return trimTo(out, Math.min(...limits));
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
function phasesOf(weeks: SkeletonWeek[], lastRace: string): SkeletonPhase[] {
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
    const minutes = own.map((week) => week.total + (week.race ? RACE_MINUTES : 0));
    phase.weeklyHours = Math.round((minutes.reduce((sum, value) => sum + value, 0) / minutes.length / 60) * 20) / 20;
  }
  return phases;
}

export function buildSkeleton(input: SkeletonInput): Skeleton {
  const races = [...input.races].sort();
  const lastRace = races.at(-1);
  if (!lastRace) throw new Error("A skeleton needs a race.");
  // Everything below runs in effort: a minute of each modality weighted by what it costs, and is turned back into minutes at the end.
  const weights = Object.fromEntries(MODALITIES.map((key) => [key, Math.min(3, Math.max(0.25, input.weights?.[key] ?? 1))])) as ModalityMinutes;
  const weigh = (minutes: Partial<ModalityMinutes>): ModalityMinutes => Object.fromEntries(MODALITIES.map((key) => [key, (minutes[key] ?? 0) * weights[key]])) as ModalityMinutes;
  const unweigh = (effort: ModalityMinutes): ModalityMinutes => Object.fromEntries(MODALITIES.map((key) => [key, round5(effort[key] / weights[key])])) as ModalityMinutes;
  const recent = input.recent.map(weigh);
  const demonstrated = weigh(input.demonstrated ?? {});
  const held = Object.fromEntries(MODALITIES.map((key) => [key, round5(Math.max(0, input.held?.[key] ?? 0))])) as ModalityMinutes;
  const baseline = withCommitments(baselineFrom(recent), weigh(Object.fromEntries(MODALITIES.map((key) => [key, Math.max(input.commitments?.[key] ?? 0, held[key])])) as ModalityMinutes));
  if (baseline.total <= 0) throw new Error("A skeleton needs some recent training to start from.");
  const profile = GOAL_PROFILES[input.goal ?? "general"];
  const cap = input.maxWeeklyMinutes ?? DEFAULT_MAX_WEEKLY_MINUTES;
  const weekCount = weeksBetween(input.start, mondayOf(lastRace)) + 1;
  if (weekCount < 1) throw new Error("The last race is before the start.");
  const starts = Array.from({ length: weekCount }, (_, index) => addDaysISO(input.start, index * 7));
  // The weekly cap is hours the athlete has, so it is turned into effort at the cost per minute of their own mix.
  const effortPerMinute = baseline.total / Math.max(1, total(unweigh(baseline)));
  const ceiling = Math.min(cap * effortPerMinute, baseline.total * PEAK_TOTAL);

  // What each week is, decided by the races: race week, the taper before it, the recovery after it.
  const role = new Map<number, Role>();
  races.forEach((race) => {
    const index = weeksBetween(input.start, mondayOf(race));
    if (index < 0 || index >= weekCount) return;
    const final = race === lastRace;
    const tapers = final ? TAPER_SHARES.final : TAPER_SHARES.other;
    role.set(index, { kind: "taper", share: final ? RACE_WEEK_SHARE.final : RACE_WEEK_SHARE.other, race: true });
    tapers.forEach((share, back) => { const at = index - tapers.length + back; if (at >= 0 && !role.has(at)) role.set(at, { kind: "taper", share, race: false }); });
    if (!final && index + 1 < weekCount && !role.has(index + 1)) role.set(index + 1, { kind: "recovery", share: RECOVERY_SHARE, race: false });
  });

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
    const freeAhead = (index: number) => { let count = 0; while (index + count < weekCount && !role.has(index + count)) count++; return count; };
    starts.forEach((weekStart, index) => {
      const fixed = role.get(index);
      let kind: SkeletonKind;
      let minutes: ModalityMinutes;
      if (fixed) {
        kind = fixed.kind;
        minutes = scaled(chain, fixed.share);
        sinceEasier = 0;
        // The climb back is to the athlete's own level, not to a first week that was eased for how they started.
        if (fixed.kind === "recovery") { climbTo = scaled(Object.fromEntries(MODALITIES.map((key) => [key, Math.max(chain[key], baseline[key])])) as ModalityMinutes, RETURN_SHARE); chain = minutes; }
      } else if (((deloads.has(index) || owed) && (!climbTo || sinceEasier >= BUILD_WEEKS) && freeAhead(index) >= 2) || (sinceEasier >= MAX_BUILD_WEEKS && freeAhead(index) >= 2)) {
        kind = "deload";
        minutes = scaled(chain, DELOAD_SHARE);
        sinceEasier = 0;
        owed = false;
      } else {
        if (deloads.has(index) || owed) owed = freeAhead(index) >= 2;
        kind = "build";
        sinceEasier++;
        const next = zero();
        let aim = 0;
        if (index === 0) {
          aim = baseline.total;
          Object.assign(next, climbStep(startFrom, factor < 1 ? scaled(baseline, factor) : baseline, startLimit));
          if (MODALITIES.some((key) => next[key] < baseline[key])) climbTo = { ...baseline };
          if (total(next) <= weeklyTotal(recent.at(-1) ?? {}) * DIP) sinceEasier = 0;
        } else if (climbTo) {
          // From the last building week, so an easier week in the middle of a climb does not restart it.
          aim = total(climbTo);
          Object.assign(next, climbStep(scaled(chain, 1), climbTo));
          if (MODALITIES.every((key) => next[key] >= climbTo![key])) climbTo = null;
        } else {
          for (const key of MODALITIES) {
            const from = key === "hyrox" && index > 0 ? Math.max(chain[key], HYROX_FLOOR) : chain[key];
            // Never more than a step above what last week showed, rounding included, or the evaluator reads it as a ramp.
            const shown = round5(chain[key]);
            const step = key === "run" ? Math.max(RUN_CLIMB_MINUTES, shown * (RUN_CLIMB - 1)) : Math.max(profile.stepMinutes[key], shown * (CLIMB - 1));
            const reach = shown + Math.max(5, Math.floor(step / 5) * 5);
            const gap = demonstrated[key] > 0 ? Math.min(REBUILD_BOOST_MAX, Math.max(0, demonstrated[key] / Math.max(from, 1) - 1)) : 0;
            const grown = index === 0 ? from : Math.min(from * (1 + profile.growth[key] * scale * (1 + gap)), Math.max(reach, from));
            const limit = Math.max(Math.max(baseline[key], key === "hyrox" ? HYROX_FLOOR : 0) * profile.peak[key], demonstrated[key]);
            // A modality that does not grow, a swim or a class, still comes back to the athlete's usual week for it; it is not left at the share it climbed to.
            const restored = profile.growth[key] === 0 ? Math.min(baseline[key], reach) : 0;
            if (grown > limit + 0.5) clipped = true;
            next[key] = Math.min(Math.max(grown, restored), limit);
          }
        }
        // Over the ceiling, only what is growing gives way, in proportion; swimming and mobility keep their minutes.
        const fixedMinutes = next.swim + next.mobility;
        const growing = next.strength + next.run + next.hyrox;
        if (fixedMinutes + growing > ceiling + 0.5 && growing > 0) {
          clipped = true;
          const share = Math.max(0, (ceiling - fixedMinutes) / growing);
          for (const key of ["strength", "run", "hyrox"] as const) next[key] *= share;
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
  const others = MODALITIES.filter((key) => !heldKeys.includes(key));
  if (heldKeys.length > 0) {
    for (const week of weeks) {
      const target = total(week.minutes);
      const next = { ...week.minutes };
      for (const key of heldKeys) next[key] = Math.max(next[key], held[key]);
      const kept = heldKeys.reduce((sum, key) => sum + next[key], 0);
      const rest = others.reduce((sum, key) => sum + week.minutes[key], 0);
      const scale = rest > 0 ? Math.min(1, Math.max(HELD_GIVE_MIN, (target - kept) / rest)) : 1;
      for (const key of others) next[key] = round5(week.minutes[key] * scale);
      week.minutes = next;
      week.total = total(next);
    }
  }
  // The evaluator judges minutes, and weighting then rounding can leave a building week a few minutes over what its rules allow:
  // each one is held to them in minutes, against the larger of the two weeks before it, the athlete's own weeks first.
  const priorMinutes = input.recent.map((week) => Object.fromEntries(MODALITIES.map((key) => [key, week[key] ?? 0])) as ModalityMinutes);
  weeks.forEach((week, index) => {
    if (week.kind !== "build" && week.kind !== "return") return;
    week.minutes = heldToRamp(week.minutes, [...priorMinutes, ...weeks.slice(0, index).map((entry) => entry.minutes)]);
    week.total = total(week.minutes);
  });
  for (const week of weeks) week.effort = Math.round(MODALITIES.reduce((sum, key) => sum + week.minutes[key] * weights[key], 0));

  const phases = phasesOf(weeks, lastRace);
  const baselineMinutes = unweigh(baseline);
  return { weeks, phases, baseline: { ...baselineMinutes, total: total(baselineMinutes), effort: baseline.total } };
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
    });
    climbing = (planned.kind === "build" || planned.kind === "return") && !skipped && weekTotal < planned.total * RETURN_PHASE_SHARE;
    sequence.push(minutes);
  });

  const all = [...done.map((week) => ({ ...week, minutes: { ...week.minutes } })), ...weeks];
  return { weeks: all, phases: phasesOf(all, lastRace), baseline: original.baseline };
}