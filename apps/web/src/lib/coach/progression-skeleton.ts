import { addDaysISO } from "@hta/domain";
import { MODALITIES, type ModalityMinutes } from "./progression-eval";

/**
 * The volume skeleton of a plan: how many minutes of each modality every week to the last race, built by fixed rules from the
 * athlete's own recent weeks. The head coach writes phase names, reasons and sessions inside it; it never computes volume.
 * Pure and deterministic, so two plans for the same athlete and data start from the same numbers.
 */

// heuristic, no calibration data: common practice for an experienced recreational athlete building toward a race.
/** The fastest weekly growth of a modality's minutes in a building week. A long plan grows more slowly, so that it peaks at its end. */
export const GROWTH: ModalityMinutes = { strength: 0.015, run: 0.04, hyrox: 0.06, swim: 0, mobility: 0 };
/** What a modality may grow to, as a multiple of the athlete's recent weekly minutes. */
export const PEAK_FACTOR: ModalityMinutes = { strength: 1.15, run: 1.5, hyrox: 2.5, swim: 1, mobility: 1 };
/** The whole week at its peak, as a multiple of the athlete's typical week; the audit warns above 1.3. */
export const PEAK_TOTAL = 1.25;
/** Station work is built up from at least this many minutes a week, from the second week of the plan. */
export const HYROX_FLOOR = 20;
/** The usual run of building weeks before an easier week, and the most a block may be stretched to so that it ends cleanly at a taper. */
export const BUILD_WEEKS = 3;
export const MAX_BUILD_WEEKS = 4;
/** An easier week, as a share of the building week before it. */
export const DELOAD_SHARE = 0.75;
const TAPER_SHARES = { final: [0.8, 0.65], other: [0.8] } as const;
const RACE_WEEK_SHARE = { final: 0.5, other: 0.55 } as const;
const RECOVERY_SHARE = 0.65;
/** After a recovery week the athlete climbs back to this share of the last building week. */
const RETURN_SHARE = 0.85;
/** A week of climbing back adds at most this share to a modality, and to the whole week; running adds a tenth at most, or ten minutes, whichever is more. */
const CLIMB = 1.13;
const RUN_CLIMB = 1.09;
const RUN_CLIMB_MINUTES = 10;
const CLIMB_TOTAL_FLOOR = 29;
/** Minutes are kept in fives, so a small modality climbs by at least five. */
const CLIMB_MIN_MINUTES = 5;
/** The first week is at most this multiple of the mean of the last four weeks (the evaluator warns at 1.3) and of the last three (the audit warns at 1.15). */
const EASE_IN = 1.2;
const START_BASELINE = 1.1;
export const DEFAULT_MAX_WEEKLY_MINUTES = 480;
/** The athlete's recent weeks the baseline is the median of. */
export const BASELINE_WEEKS = 6;
/** A race is added to its week's hours so a taper is judged the way the audit does, race day included. */
export const RACE_MINUTES = 90;

export type SkeletonKind = "build" | "deload" | "taper" | "recovery";
export type SkeletonWeek = { weekStart: string; kind: SkeletonKind; race: boolean; phase: number; minutes: ModalityMinutes; total: number };
export type SkeletonPhase = { index: number; kind: SkeletonKind; startDate: string; endDate: string; weeklyHours: number };
export type Skeleton = { weeks: SkeletonWeek[]; phases: SkeletonPhase[]; baseline: ModalityMinutes & { total: number } };

export type SkeletonInput = {
  /** A Monday. */
  start: string;
  /** Race dates in order; the last is the one the plan peaks for. */
  races: readonly string[];
  /** The athlete's recent complete weeks by modality, oldest first. */
  recent: readonly Partial<ModalityMinutes>[];
  maxWeeklyMinutes?: number;
  /** Scales the first week and half of the second, for an athlete who is not recovered: a readiness load factor. */
  startFactor?: number;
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

/** The athlete's typical week: the median of each modality over the recent weeks, so one illness week or one big week does not set it. */
export function baselineFrom(recent: readonly Partial<ModalityMinutes>[]): ModalityMinutes & { total: number } {
  const last = recent.slice(-BASELINE_WEEKS);
  const minutes = zero();
  for (const key of MODALITIES) minutes[key] = round5(median(last.map((week) => week[key] ?? 0)));
  return { ...minutes, total: total(minutes) };
}

type Role = { kind: SkeletonKind; share: number; race: boolean };

/** One week's step up from `before` towards `target`, in fives: no modality, and not the whole week, rises faster than the evaluator allows. */
function climbStep(before: ModalityMinutes, target: ModalityMinutes, totalLimit = Infinity): ModalityMinutes {
  const next = zero();
  for (const key of MODALITIES) {
    const up = key === "run" ? Math.max(RUN_CLIMB_MINUTES, before.run * (RUN_CLIMB - 1)) : Math.max(CLIMB_MIN_MINUTES, before[key] * (CLIMB - 1));
    next[key] = Math.min(target[key], before[key] + Math.max(5, round5(up)));
  }
  const previous = total(before);
  const limit = Math.min(Math.max(previous * CLIMB, previous + CLIMB_TOTAL_FLOOR), totalLimit);
  while (total(next) > limit) {
    const biggest = MODALITIES.reduce((a, b) => (next[b] > next[a] ? b : a));
    if (next[biggest] < 5) break;
    next[biggest] -= 5;
  }
  return next;
}

export function buildSkeleton(input: SkeletonInput): Skeleton {
  const races = [...input.races].sort();
  const lastRace = races.at(-1);
  if (!lastRace) throw new Error("A skeleton needs a race.");
  const baseline = baselineFrom(input.recent);
  if (baseline.total <= 0) throw new Error("A skeleton needs some recent training to start from.");
  const cap = input.maxWeeklyMinutes ?? DEFAULT_MAX_WEEKLY_MINUTES;
  const weekCount = weeksBetween(input.start, mondayOf(lastRace)) + 1;
  if (weekCount < 1) throw new Error("The last race is before the start.");
  const starts = Array.from({ length: weekCount }, (_, index) => addDaysISO(input.start, index * 7));
  const ceiling = Math.min(cap, baseline.total * PEAK_TOTAL);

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
  // block runs straight into the taper and none is longer than MAX_BUILD_WEEKS. A recovery week before the stretch counts as the
  // first week of its first block, the way the evaluator counts it.
  const deloads = new Set<number>();
  for (let from = 0; from < weekCount; ) {
    if (role.has(from)) { from++; continue; }
    let to = from;
    while (to < weekCount && !role.has(to)) to++;
    const lead = role.get(from - 1)?.kind === "recovery" ? 1 : 0;
    const weeks = to - from + lead;
    const blocks = Math.max(1, Math.floor((weeks + 1) / (BUILD_WEEKS + 1)), Math.ceil((weeks + 1) / (MAX_BUILD_WEEKS + 1)));
    const building = weeks - (blocks - 1);
    let at = from - lead;
    for (let block = 0; block < blocks - 1; block++) {
      at += Math.floor(building / blocks) + (block < building % blocks ? 1 : 0);
      deloads.add(at++);
    }
    from = to;
  }

  // The first week steps up from the weeks just done, not from the typical week: an athlete who has been below it is eased back to it.
  const weeklyTotal = (week: Partial<ModalityMinutes>) => MODALITIES.reduce((sum, key) => sum + (week[key] ?? 0), 0);
  const meanOfLast = (count: number) => { const last = input.recent.slice(-count).map(weeklyTotal); return last.reduce((sum, value) => sum + value, 0) / Math.max(1, last.length); };
  const lastTwo = input.recent.slice(-2);
  const startFrom = zero();
  for (const key of MODALITIES) startFrom[key] = Math.max(0, ...lastTwo.map((week) => week[key] ?? 0));
  const largerOfLastTwo = Math.max(0, ...lastTwo.map(weeklyTotal));
  const startLimit = Math.min(Math.max(largerOfLastTwo * CLIMB, largerOfLastTwo + CLIMB_TOTAL_FLOOR), EASE_IN * meanOfLast(4), START_BASELINE * meanOfLast(3));

  /** Lays out the weeks with the growth rates scaled; `clipped` says whether a ceiling held the volume back. */
  const simulate = (scale: number): { weeks: SkeletonWeek[]; clipped: boolean } => {
    const weeks: SkeletonWeek[] = [];
    let clipped = false;
    let chain: ModalityMinutes = { ...baseline };
    // While the athlete is climbing back to a level, weeks step up towards it and no easier week is put in the way.
    let climbTo: ModalityMinutes | null = null;
    // Weeks in a row without an easier one, the way the evaluator counts them: a recovery week is not one.
    let sinceEasier = 0;
    const freeAhead = (index: number) => { let count = 0; while (index + count < weekCount && !role.has(index + count)) count++; return count; };
    starts.forEach((weekStart, index) => {
      const fixed = role.get(index);
      let kind: SkeletonKind;
      let minutes: ModalityMinutes;
      if (fixed) {
        kind = fixed.kind;
        minutes = scaled(chain, fixed.share);
        sinceEasier = fixed.kind === "recovery" ? 1 : 0;
        if (fixed.kind === "recovery") { climbTo = scaled(chain, RETURN_SHARE); chain = minutes; }
      } else if (!climbTo && (deloads.has(index) || (sinceEasier >= MAX_BUILD_WEEKS && freeAhead(index) >= 2))) {
        kind = "deload";
        minutes = scaled(chain, DELOAD_SHARE);
        sinceEasier = 0;
      } else {
        kind = "build";
        sinceEasier++;
        const next = zero();
        const before = weeks.at(-1)?.minutes;
        if (index === 0) {
          Object.assign(next, climbStep(startFrom, baseline, startLimit));
          if (MODALITIES.some((key) => next[key] < baseline[key])) climbTo = { ...baseline };
        } else if (climbTo && before) {
          Object.assign(next, climbStep(before, climbTo));
          if (MODALITIES.every((key) => next[key] >= climbTo![key])) climbTo = null;
        } else {
          for (const key of MODALITIES) {
            const from = key === "hyrox" && index > 0 ? Math.max(chain[key], HYROX_FLOOR) : chain[key];
            const grown = index === 0 ? from : from * (1 + GROWTH[key] * scale);
            const limit = Math.max(baseline[key], key === "hyrox" ? HYROX_FLOOR : 0) * PEAK_FACTOR[key];
            if (grown > limit + 0.5) clipped = true;
            next[key] = Math.min(grown, limit);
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
      }
      weeks.push({ weekStart, kind, race: fixed?.race ?? false, phase: 0, minutes, total: total(minutes) });
    });
    return { weeks, clipped };
  };

  // The athlete grows as fast as the rates allow unless that would reach a ceiling early and sit there: then as fast as still arrives at the end.
  let weeks = simulate(1).weeks;
  if (simulate(1).clipped) {
    let low = 0;
    let high = 1;
    for (let step = 0; step < 24; step++) {
      const mid = (low + high) / 2;
      if (simulate(mid).clipped) high = mid; else low = mid;
    }
    weeks = simulate(low).weeks;
  }

  if (input.startFactor !== undefined && input.startFactor < 1 && weeks[0]) {
    weeks.slice(0, 2).forEach((week, at) => {
      const factor = at === 0 ? input.startFactor! : (1 + input.startFactor!) / 2;
      week.minutes = scaled(week.minutes, factor);
      week.total = total(week.minutes);
    });
  }

  // Phases: a run of building weeks is one phase; an easier week, a taper with its race week, and a recovery each stand alone.
  const phases: SkeletonPhase[] = [];
  weeks.forEach((week, index) => {
    const previous = weeks[index - 1];
    const joins = previous !== undefined && week.kind === previous.kind && week.kind === "build";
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
  return { weeks, phases, baseline };
}
