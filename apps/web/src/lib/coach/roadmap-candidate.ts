import { addDaysISO } from "@hta/domain";
import type { TrainingEvent } from "./events";
import { MODALITIES, type ModalityMinutes } from "./progression-eval";
import { baselineFrom, heldToRamp, mondayOf, phasesOf, RIDE_LONG_OF_WEEK, weeksBetween, withCommitments, type Skeleton, type SkeletonKind, type SkeletonWeek } from "./progression-skeleton";

export const BASES = ["stated", "measured", "derived", "assumed", "unknown"] as const;
/** Where a number a phase rests on comes from, so that an assumption is never taken for a fact. */
export type Basis = (typeof BASES)[number];
export const ROLES: readonly SkeletonKind[] = ["build", "deload", "taper", "recovery", "return"];

/**
 * One stretch of the plan as the coach proposes it: what it is for, and where the athlete's typical week is to be by its end. The numbers are a
 * proposal. How a week gets there, and what the athlete's own limits allow of it, is for code to work out and say.
 */
export type PhaseIntent = {
  id: string;
  role: SkeletonKind;
  /** A Monday. */
  from: string;
  /** A Sunday, or the day of the last event for the last phase. */
  until: string;
  /** In the coach's words, for the athlete. Code never reads it, so it cannot argue a phase past a check. */
  objective: string;
  /** The typical week at the end of the phase, in minutes by modality. A modality left out stays where it was. */
  targets: Partial<ModalityMinutes>;
  /** The longest ride at the end of the phase, in minutes. */
  longRide?: number;
  basis: Basis;
};

/** What the coach proposes for the whole plan: phases in order, from the start to the last event. */
/** `assumptions` and `tradeoffs` are the coach's words for the athlete. Code never reads them. */
export type RoadmapCandidate = { id: string; phases: PhaseIntent[]; assumptions?: string[]; tradeoffs?: string[] };

/** What the athlete's own record and statements require of any plan, whoever wrote it. */
export type RoadmapFacts = {
  /** A Monday. */
  start: string;
  events: readonly TrainingEvent[];
  /** The athlete's recent complete weeks by modality, oldest first. */
  recent: readonly Partial<ModalityMinutes>[];
  /** Minutes a week of a modality that is in every week because someone else sets it. */
  held?: Partial<ModalityMinutes>;
  /** The most minutes a week the athlete can train, on the clock. */
  maxWeeklyMinutes?: number;
  /** The longest single ride they can fit in. */
  maxLongRideMinutes?: number;
};

/** What code did to a proposed week and why: the proposal is never silently changed. */
export type Reconciliation = { weekStart: string; modality: keyof ModalityMinutes; proposed: number; used: number; because: "ramp" | "weekly time" | "held" | "session limit" | "easier" };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (value: unknown): value is string => typeof value === "string" && DATE.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
const round5 = (value: number) => Math.round(value / 5) * 5;
const total = (minutes: ModalityMinutes) => MODALITIES.reduce((sum, key) => sum + minutes[key], 0);
const zero = (): ModalityMinutes => ({ strength: 0, run: 0, hyrox: 0, swim: 0, mobility: 0, bike: 0 });
const filled = (minutes: Partial<ModalityMinutes>): ModalityMinutes => Object.fromEntries(MODALITIES.map((key) => [key, round5(Math.max(0, minutes[key] ?? 0))])) as ModalityMinutes;
const MAX_TARGET_MINUTES = 3000;

const racedDates = (events: readonly TrainingEvent[]) => [...new Set(events.filter((event) => event.priority !== "C").map((event) => event.date))].sort();

/** What is wrong with a candidate as a plan from the start to the last event, in words. Empty when it is one. Never depends on what it says of itself. */
export function checkCandidate(candidate: unknown, facts: RoadmapFacts): string[] {
  const errors: string[] = [];
  const races = racedDates(facts.events);
  const lastRace = races.at(-1);
  if (!lastRace) return ["There is no event to plan towards."];
  if (typeof candidate !== "object" || candidate === null || !Array.isArray((candidate as RoadmapCandidate).phases) || (candidate as RoadmapCandidate).phases.length === 0) return ["The candidate has no phases."];
  const phases = (candidate as RoadmapCandidate).phases;
  const ids = new Set<string>();
  phases.forEach((phase, index) => {
    const at = `Phase ${index + 1}`;
    if (typeof phase !== "object" || phase === null) { errors.push(`${at} is not a phase.`); return; }
    if (typeof phase.id !== "string" || phase.id === "" || ids.has(phase.id)) errors.push(`${at} has no unique id.`);
    ids.add(String(phase.id));
    if (!ROLES.includes(phase.role)) errors.push(`${at} has no role of ${ROLES.join(", ")}.`);
    if (!BASES.includes(phase.basis)) errors.push(`${at} does not say where its numbers come from (${BASES.join(", ")}).`);
    if (typeof phase.objective !== "string" || phase.objective.trim() === "") errors.push(`${at} does not say what it is for.`);
    if (!isDate(phase.from) || !isDate(phase.until)) { errors.push(`${at} has no dates as YYYY-MM-DD.`); return; }
    if (phase.until < phase.from) errors.push(`${at} ends before it starts.`);
    if (weekday(phase.from) !== 1) errors.push(`${at} does not start on a Monday.`);
    if (index < phases.length - 1 && weekday(phase.until) !== 0) errors.push(`${at} does not end on a Sunday.`);
    for (const [key, value] of Object.entries(phase.targets ?? {})) {
      if (!MODALITIES.includes(key as never) || typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > MAX_TARGET_MINUTES) errors.push(`${at} has a target for ${key} that is not between 0 and ${MAX_TARGET_MINUTES} minutes.`);
    }
    if (phase.longRide !== undefined && (typeof phase.longRide !== "number" || !Number.isFinite(phase.longRide) || phase.longRide < 0 || phase.longRide > MAX_TARGET_MINUTES)) errors.push(`${at} has a long ride that is not between 0 and ${MAX_TARGET_MINUTES} minutes.`);
  });
  if (errors.length > 0) return errors;
  if (phases[0]!.from !== facts.start) errors.push(`The plan starts ${facts.start}, the first phase ${phases[0]!.from}.`);
  phases.forEach((phase, index) => { if (index > 0 && phase.from !== addDaysISO(phases[index - 1]!.until, 1)) errors.push(`${phase.id} does not follow ${phases[index - 1]!.id} directly.`); });
  if (phases.at(-1)!.until !== lastRace) errors.push(`The plan ends ${lastRace}, the last phase ${phases.at(-1)!.until}.`);
  for (const race of races) {
    const holding = phases.find((phase) => phase.from <= mondayOf(race) && mondayOf(race) <= phase.until);
    if (!holding) errors.push(`The event on ${race} falls in no phase.`);
    else if (holding.role !== "taper") errors.push(`The week of the event on ${race} is in ${holding.id}, which is not a taper.`);
  }
  return errors;
}

/**
 * The weeks a candidate comes to for an athlete: each phase's weeks step from where the athlete is towards its targets, never faster than the
 * athlete's recent weeks allow, never over the time they have, never under what is held, never past their longest ride. What the proposal asked
 * for and what the week became are both kept. Pure and deterministic; assumes `checkCandidate` passes.
 */
export function reconcileCandidate(candidate: RoadmapCandidate, facts: RoadmapFacts): { skeleton: Skeleton; reconciled: Reconciliation[] } {
  const races = racedDates(facts.events);
  const lastRace = races.at(-1)!;
  const weekCount = weeksBetween(facts.start, mondayOf(lastRace)) + 1;
  const held = filled(facts.held ?? {});
  const heldKeys = MODALITIES.filter((key) => held[key] > 0);
  const cap = facts.maxWeeklyMinutes ?? Infinity;
  const limit = facts.maxLongRideMinutes ?? Infinity;
  const baseline = baselineFrom(facts.recent);
  const sequence: ModalityMinutes[] = facts.recent.map(filled);
  const reconciled: Reconciliation[] = [];
  const weeks: SkeletonWeek[] = [];
  // The athlete's typical week with what is held in it, as big as their weeks show and only mixed differently.
  let level: ModalityMinutes = filled(withCommitments(baseline, held));
  let previousLong: number | undefined;

  for (const phase of candidate.phases) {
    const inPhase = Array.from({ length: weekCount }, (_, index) => addDaysISO(facts.start, index * 7)).filter((weekStart) => phase.from <= weekStart && weekStart <= phase.until);
    const from = { ...level };
    const target: ModalityMinutes = { ...level, ...Object.fromEntries(Object.entries(phase.targets).map(([key, value]) => [key, round5(value)])) } as ModalityMinutes;
    const easier = phase.role === "deload" || phase.role === "taper" || phase.role === "recovery";
    inPhase.forEach((weekStart, step) => {
      const note = (key: keyof ModalityMinutes, wanted: number, used: number, because: Reconciliation["because"]) => { if (Math.abs(wanted - used) >= 10) reconciled.push({ weekStart, modality: key, proposed: wanted, used, because }); };
      // Each week of a phase is a step of the way from where the athlete was to where the phase ends, up or down.
      const proposed = zero();
      for (const key of MODALITIES) {
        const stepped = round5(from[key] + ((target[key] - from[key]) * (step + 1)) / inPhase.length);
        // An easier week is lighter than the week it eases from, in every modality, whatever was proposed for it.
        proposed[key] = easier ? Math.min(stepped, level[key]) : stepped;
        if (easier) note(key, stepped, proposed[key], "easier");
        if (held[key] > proposed[key]) { note(key, proposed[key], held[key], "held"); proposed[key] = held[key]; }
      }
      // A step is taken from the last two weeks of the plan, as the audit reads it, and from the athlete's own weeks only for the first.
      const ramped = { ...heldToRamp(proposed, sequence, weeks.length > 0 ? weeks.slice(-2).map((week) => week.minutes) : sequence.slice(-2)) };
      for (const key of MODALITIES) note(key, proposed[key], ramped[key], "ramp");
      const minutes = { ...ramped };
      for (const key of heldKeys) minutes[key] = Math.max(minutes[key], held[key]);
      // The week is no bigger than the ramp allowed or than the time they have; what is not held gives way, five minutes at a time from the biggest.
      const room = Math.min(cap, total(ramped));
      while (total(minutes) > room) {
        const giver = MODALITIES.reduce((a, b) => (minutes[b] - held[b] > minutes[a] - held[a] ? b : a));
        if (minutes[giver] - held[giver] < 5) break;
        minutes[giver] -= 5;
      }
      for (const key of MODALITIES) if (minutes[key] < Math.max(ramped[key], held[key])) note(key, Math.max(ramped[key], held[key]), minutes[key], total(ramped) > cap ? "weekly time" : "held");
      let longRide: number | undefined;
      if (phase.longRide !== undefined && minutes.bike > 0) {
        const start = previousLong ?? round5(minutes.bike * RIDE_LONG_OF_WEEK);
        const wanted = round5(start + ((phase.longRide - start) * (step + 1)) / inPhase.length);
        longRide = Math.max(0, Math.min(wanted, limit, round5(minutes.bike * RIDE_LONG_OF_WEEK)));
        if (longRide < wanted - 9) reconciled.push({ weekStart, modality: "bike", proposed: wanted, used: longRide, because: wanted > limit ? "session limit" : "ramp" });
        previousLong = longRide;
      }
      const race = races.some((date) => date >= weekStart && date <= addDaysISO(weekStart, 6));
      weeks.push({ weekStart, kind: phase.role, race, phase: 0, minutes, total: total(minutes), effort: total(minutes), ...(longRide !== undefined ? { longRide } : {}) });
      sequence.push(minutes);
      level = minutes;
    });
  }  const phases = phasesOf(weeks, lastRace);
  return { skeleton: { weeks, phases, baseline: { ...filled(baseline), total: baseline.total, effort: baseline.total } }, reconciled };
}
