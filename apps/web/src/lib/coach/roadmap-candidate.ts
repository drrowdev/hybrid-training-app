import { addDaysISO, isISODate } from "@hta/domain";
import { z } from "zod";
import type { Revision } from "./accepted-roadmap";
import { commitments, decisionModalities, exceedsWorkoutTime, pausedIn, type Commitment, type FollowUp } from "./coach-decisions";
import { MINUTES } from "./log-bounds";
import { eventIdOf, plannedEvents, racedEvents, type TrainingEvent } from "./events";
import { EXPLANATION_CHARS } from "./figure";
import type { FocusFacts, FocusUntil } from "./focus";
import { stanceCeiling } from "./focus-skeleton";
import type { Day } from "./plan-eval";
import { recentAsRead, type Interruption } from "./interruption";
import { MODALITIES, type ModalityMinutes } from "./progression-eval";
import type { RisePolicy } from "./rise";
import { baselineFrom, heldToRamp, mondayOf, phasesOf, longRideRoom, weeksBetween, withCommitments, type Skeleton, type SkeletonKind, type SkeletonWeek } from "./progression-skeleton";

export const BASES = ["stated", "measured", "derived", "assumed", "unknown"] as const;
/** Where a number a phase rests on comes from, so that an assumption is never taken for a fact. */
export type Basis = (typeof BASES)[number];
export const ROLES: readonly SkeletonKind[] = ["build", "deload", "taper", "recovery", "return"];

/**
 * One stretch of the plan as the coach proposes it: what it is for, and where the athlete's typical week is to be by its end. The numbers are a
 * proposal. The coach can shape individual weeks; code applies the athlete's limits.
 */
export type PhaseIntent = {
  followUps?: FollowUp[];
  commitments?: Commitment[];
  raceFocus?: { source: string; why: string; quote?: string };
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
  /** Minutes from the phase's first Monday. Null uses the normal interpolation. */
  weekly?: z.infer<typeof weeklyAllocations>;
  /** Dated key sessions, independent of the total time allocated to the sport. */
  keySessions?: z.infer<typeof keySessions>;
  /** Original distance curve when the first part of a swim phase has elapsed. Never supplied by the writer. */
  swimOrigin?: { from: string; metres: number };
  /** The first Monday and starting value of a ride curve whose origin has rolled out of the plan. */
  rideOrigin?: { from: string; minutes: number };
  /** The longest ride at the end of the phase, in minutes. */
  longRide?: number;
  /** Total distance of the longest complete swim workout at the end of the phase, in metres. */
  longestSwimMetres?: number;
  /** What the phase must not give up first when the athlete's time is short: the application takes minutes from the other modalities, in proportion, and only then from these. */
  protect?: (keyof ModalityMinutes)[];
  basis: Basis;
};

/** What an event asks of the athlete before it, at one level. A figure left out is one the coach did not give. */
export type DoseLevel = {
  /** The longest single session of the event's own kind, in minutes. */
  longestSessionMinutes?: number;
  /** Minutes a week of the modality in the weeks before the event, in the busiest of them. */
  peakWeekMinutes?: number;
  /** Sessions of the modality in the busiest week. */
  sessionsPerWeek?: number;
};

/**
 * What the coach says an event asks of this athlete: the least that is reasonable to arrive prepared and what it recommends, with where the numbers
 * come from. The weeks are not worked out from it: it is measured against the weeks, and the athlete is told where they fall short.
 */
export type EventDose = {
  /** The date of the event it is for. */
  event: string;
  /** Which event it is for, whatever day it is on: a dose follows its event when the event moves. Doses kept before events had ids have none. */
  eventId?: string;
  modality: keyof ModalityMinutes;
  minimum: DoseLevel;
  recommended: DoseLevel;
  basis: Basis;
  /** In the coach's words, for the athlete. Code never reads it. */
  why: string;
};

/** What the coach proposes for the whole plan: phases in order, from the start to the last event. */
/** `assumptions` and `tradeoffs` are the coach's words for the athlete. Code never reads them. */
export type RoadmapCandidate = { id: string; phases: PhaseIntent[]; doses?: EventDose[]; assumptions?: string[]; tradeoffs?: string[]; evidence?: import("./figure").Evidence[] };

/** What the athlete's own record and statements require of any plan, whoever wrote it. */
export type RoadmapFacts = {
  /** A Monday. */
  start: string;
  events: readonly TrainingEvent[];
  /** The athlete's recent complete weeks by modality, oldest first. */
  recent: readonly Partial<ModalityMinutes>[];
  /** Minutes a week of a modality that is in every week because someone else sets it. */
  held?: Partial<ModalityMinutes>;
  /** Modalities assigned elsewhere, with only stated or measured weekly volume. */
  externalPrograms?: readonly { modality: keyof ModalityMinutes; days?: readonly Day[]; minutesPerWeek?: number; basis: "stated" | "measured" | "unknown" }[];
  /** The most minutes a week the athlete can train, on the clock. */
  maxWeeklyMinutes?: number;
  /** The longest single ride they can fit in. */
  maxLongRideMinutes?: number;
  /** Typical share from the athlete's long-ride weeks, not an availability limit. */
  longRideShare?: number;
  /** Where the athlete is now when that is not their typical week: the last week they lived, for a plan that carries on from weeks already gone. */
  level?: Partial<ModalityMinutes>;
  /** What the athlete said they want of a sport across the season. A sport left out is for the coach to decide. */
  focus?: FocusFacts;
  /** The last day a stance holds, for the ones they gave one for: the weeks after it are the coach's to decide again. */
  focusUntil?: FocusUntil;
  /** Swim-distance context uses total workout distance, not continuous distance. */
  swimming?: { recentLongestSessionMetres?: number; goalLongestSessionMetres?: number; poolMetres?: number };
  /** The stretch of weeks they did not train that ends `recent`, when there is one: the weeks the plan returns from are read from it. `recent` stays what they did. */
  returning?: Interruption;
  /** Classes and walks in the record or stated schedule, separate from prescribed mobility exercises. */
  classes?: number;
};

/** What code did to a proposed week and why: the proposal is never silently changed. */
/** `of` says the entry is the week's longest ride rather than its minutes. */
export type Reconciliation = { weekStart: string; modality: keyof ModalityMinutes; proposed: number; used: number; of?: "long ride"; because: "ramp" | "weekly time" | "held" | "session limit" | "riding share" | "easier" | "your focus" | "accepted plan" | "class schedule" };

const isDate = (value: unknown): value is string => typeof value === "string" && isISODate(value);
const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
export const PLAN_STEP_MINUTES = 5;
const round5 = (value: number) => Math.round(value / PLAN_STEP_MINUTES) * PLAN_STEP_MINUTES;
const total = (minutes: ModalityMinutes) => MODALITIES.reduce((sum, key) => sum + minutes[key], 0);
const zero = (): ModalityMinutes => ({ strength: 0, run: 0, hyrox: 0, swim: 0, mobility: 0, bike: 0 });
const filled = (minutes: Partial<ModalityMinutes>): ModalityMinutes => Object.fromEntries(MODALITIES.map((key) => [key, round5(Math.max(0, minutes[key] ?? 0))])) as ModalityMinutes;
/** The athlete's own weeks as a rise is taken from them: rounded down to five, so that a week held to a rise from them is never more than the checks' rise from the minutes they really did. */
const settled = (minutes: Partial<ModalityMinutes>): ModalityMinutes => Object.fromEntries(MODALITIES.map((key) => [key, Math.floor(Math.max(0, minutes[key] ?? 0) / 5) * 5])) as ModalityMinutes;
const MAX_TARGET_MINUTES = 3000;
const MAX_SWIM_SESSION_METRES = 50_000;
export const KEY_SESSIONS = ["longRide", "longestSwimMetres"] as const;
const weeklyValues = (maximum: number) => z.array(z.number().int().min(0).max(maximum).nullable()).min(1);
export const keySessions = z.object({
  longRide: weeklyValues(MINUTES.max).optional(),
  longestSwimMetres: weeklyValues(MAX_SWIM_SESSION_METRES).optional(),
}).strict();

export function validKeySessions(phase: { from: string; until: string; keySessions?: unknown; longRide?: unknown; longestSwimMetres?: unknown }) {
  if (phase.keySessions === undefined) return true;
  const parsed = keySessions.safeParse(phase.keySessions);
  if (!parsed.success) return false;
  const count = weeksBetween(phase.from, mondayOf(phase.until)) + 1;
  return KEY_SESSIONS.every((key) => {
    const series = parsed.data[key];
    return !series || (series.length === count && series.at(-1) != null && series.at(-1) === phase[key]);
  });
}

export const weeklyAllocations = z.array(z.object({
  modality: z.enum(decisionModalities),
  minutes: weeklyValues(MAX_TARGET_MINUTES),
}).strict()).max(decisionModalities.length).refine((rows) => new Set(rows.map((row) => row.modality)).size === rows.length);

export function weeklyOf(phase: PhaseIntent, key: keyof ModalityMinutes) {
  return phase.weekly?.find((row) => row.modality === key)?.minutes;
}

/** Keep endpoint consumers numeric while the writer sees one value or series per sport. */
export function writerPhase(phase: PhaseIntent) {
  const { weekly, keySessions, ...rest } = phase;
  delete rest.swimOrigin;
  delete rest.rideOrigin;
  return { ...rest, ...keySessions, targets: { ...phase.targets, ...Object.fromEntries((weekly ?? []).map(({ modality, minutes }) => [modality, minutes])) } };
}

export function phaseFrom(phase: PhaseIntent, start: string): PhaseIntent {
  if (phase.from >= start) return phase;
  const { weekly, keySessions, ...rest } = phase;
  const elapsed = weeksBetween(phase.from, start);
  const remaining = weekly?.flatMap(({ modality, minutes }) =>
    minutes.length > elapsed ? [{ modality, minutes: minutes.slice(elapsed) }] : []);
  return { ...rest, from: start, ...(remaining?.length && { weekly: remaining }),
    ...(keySessions && { keySessions: {
      ...(keySessions.longRide && { longRide: keySessions.longRide.slice(elapsed) }),
      ...(keySessions.longestSwimMetres && { longestSwimMetres: keySessions.longestSwimMetres.slice(elapsed) }),
    } }) };
}
const pauses = (phase: PhaseIntent, key: keyof ModalityMinutes) => JSON.stringify((phase.commitments ?? [])
  .filter((item) => item.metric === "pause" && item.modality === key).map((item) => [item.from, item.until]));

/** Whether the Coach owns swim planning for this season and has enough signal to plan workout-distance progression. */
export function hasSwimProgression(facts: RoadmapFacts): boolean {
  if ((facts.externalPrograms ?? []).some((program) => program.modality === "swim")) return false;
  return facts.swimming?.goalLongestSessionMetres !== undefined
    || facts.recent.some((week) => (week.swim ?? 0) > 0)
    || facts.events.some((event) => event.triathlon !== undefined)
    || facts.focus?.swim !== undefined;
}

function toLength(metres: number, pool?: number) {
  if (!pool || !Number.isFinite(pool) || pool <= 0 || metres <= 0) return Math.max(0, Math.round(metres));
  return Math.max(0, Math.round((Math.round(metres / pool) * pool) * 10) / 10);
}

export function swimBaseline(swimming: RoadmapFacts["swimming"]) {
  return swimming?.recentLongestSessionMetres === undefined ? undefined : toLength(swimming.recentLongestSessionMetres, swimming.poolMetres);
}

/** A null week uses the original phase's projection, not the previous override. */
export function longestSwimByWeek(
  phases: readonly PhaseIntent[],
  weeks: readonly Pick<SkeletonWeek, "weekStart">[],
  swimming: RoadmapFacts["swimming"] = {},
): Map<string, number | null> {
  const targets = new Map<string, number | null>(weeks.map((week) => [week.weekStart, null]));
  let previous = swimBaseline(swimming);
  for (const phase of phases) {
    if (phase.longestSwimMetres === undefined) continue;
    const phaseWeeks = weeks.filter((week) => week.weekStart >= phase.from && week.weekStart <= phase.until);
    const end = phase.longestSwimMetres;
    const start = phase.swimOrigin?.metres ?? previous ?? end;
    const origin = phase.swimOrigin?.from ?? phase.from;
    const count = weeksBetween(origin, mondayOf(phase.until)) + 1;
    const weekly = weeklyOf(phase, "swim");
    phaseWeeks.forEach((week) => {
      const index = weeksBetween(phase.from, week.weekStart);
      const projected = start + ((end - start) * (weeksBetween(origin, week.weekStart) + 1)) / count;
      const metres = phase.keySessions?.longestSwimMetres?.[index] ?? projected;
      targets.set(week.weekStart, weekly?.[index] === 0 || pausedIn(phase, "swim", week.weekStart) ? 0 : toLength(metres, swimming.poolMetres));
    });
    previous = end;
  }
  return targets;
}

/** The effective targets the writers can use, distinguishing a chosen value
 * (including zero) from an app projection or a constrained choice. */
export function keySessionBrief(head: Pick<Revision, "skeleton" | "facts"> & { intents: readonly PhaseIntent[] }) {
  const swim = longestSwimByWeek(head.intents, head.skeleton.weeks, head.facts.swimming);
  const external = new Set(head.facts.externalPrograms?.map((entry) => entry.modality));
  return new Map(head.skeleton.weeks.map(({ weekStart, longRide, minutes }) => {
    const phase = head.intents.find((item) => item.from <= weekStart && weekStart <= item.until);
    const chosen = (key: typeof KEY_SESSIONS[number]) => phase && (phase.keySessions?.[key]?.[weeksBetween(phase.from, weekStart)] ??
      (weekStart === mondayOf(phase.until) ? phase[key] : undefined));
    const basis = (asked: number | undefined, effective: number) =>
      asked === undefined ? "projection" : asked === effective ? "coach" : "adjusted";
    const requestedRide = chosen("longRide");
    const ride = longRide ?? (requestedRide === 0 ? 0 : undefined);
    const metres = swim.get(weekStart);
    return [weekStart, {
      ...(ride !== undefined && !external.has("bike") && { longRideMinutes: ride, longRideBasis: basis(requestedRide, ride) }),
      ...(metres != null && (minutes.swim > 0 || metres === 0) && !external.has("swim") &&
        { longestSwimMetres: metres, longestSwimBasis: basis(chosen("longestSwimMetres"), metres) }),
    }];
  }));
}

/** An elapsed event is evidence, not a date that a remaining phase must cover. */
export const planDates = (facts: RoadmapFacts) => [...new Set(plannedEvents(facts.events)
  .filter((event) => event.date >= facts.start).map((event) => event.date))].sort();

const raceFocus = z.object({
  source: z.string().min(1), why: z.string().max(EXPLANATION_CHARS).refine((text) => !!text.trim()), quote: z.string().optional(),
});
export const validRaceFocus = (value: unknown) => raceFocus.safeParse(value).success;

/** What is wrong with a candidate as a plan from the start to the last event, in words. Empty when it is one. Never depends on what it says of itself.
 * `accepted` is the phases the athlete accepted before: a rule that arrived after they were accepted (who sets a sport, the swim workout totals) is asked of what the coach writes now, so a fault such a phase already had is not held against it. */
export function checkCandidate(candidate: unknown, facts: RoadmapFacts, accepted: readonly PhaseIntent[] = []): string[] {
  const errors: string[] = [];
  const races = planDates(facts);
  const lastRace = races.at(-1);
  if (!lastRace) return ["There is no event to plan towards."];
  if (typeof candidate !== "object" || candidate === null || !Array.isArray((candidate as RoadmapCandidate).phases) || (candidate as RoadmapCandidate).phases.length === 0) return ["The candidate has no phases."];
  const phases = (candidate as RoadmapCandidate).phases;
  const external = new Set((facts.externalPrograms ?? []).map((program) => program.modality));
  const needsSwimProgression = hasSwimProgression(facts);
  const earlier = new Map(accepted.map((entry) => [entry.id, entry]));
  // A phase the coach has written over is written now: only one still as it was accepted keeps the faults it was accepted with. What a sport set elsewhere leaves out of a phase is not a difference.
  const asAccepted = (phase: PhaseIntent, before: PhaseIntent): boolean => {
    const shape = (entry: PhaseIntent) => JSON.stringify([
      entry.role, entry.until, entry.objective, entry.basis,
      Object.entries(entry.targets ?? {}).filter(([key]) => !external.has(key as keyof ModalityMinutes)).sort(([a], [b]) => a.localeCompare(b)),
      (entry.protect ?? []).filter((key) => !external.has(key)).sort(),
      external.has("bike") ? null : entry.longRide ?? null, external.has("swim") ? null : entry.longestSwimMetres ?? null,
    ]);
    const prior = phaseFrom(before, phase.from);
    return shape(phase) === shape(before) && KEY_SESSIONS.every((key) =>
      JSON.stringify(phase.keySessions?.[key]) === JSON.stringify(prior.keySessions?.[key])) && MODALITIES.every((key) =>
      JSON.stringify(weeklyOf(phase, key)) === JSON.stringify(weeklyOf(prior, key)));
  };
  const had = (phase: PhaseIntent, fault: (before: PhaseIntent) => boolean): boolean => {
    const before = earlier.get(phase.id);
    return before !== undefined && asAccepted(phase, before) && fault(before);
  };
  const ids = new Set<string>();
  phases.forEach((phase, index) => {
    const at = `Phase ${index + 1}`;
    if (typeof phase !== "object" || phase === null) { errors.push(`${at} is not a phase.`); return; }
    const checks = commitments.safeParse(phase.commitments === undefined ? [] : phase.commitments);
    if (!checks.success) errors.push(`${at} has invalid training commitments.`);
    else if (checks.data.some((item) => exceedsWorkoutTime(item) && !earlier.get(phase.id)?.commitments?.some((prior) =>
      prior.modality === item.modality && prior.metric === item.metric && prior.minimum === item.minimum && prior.slotMinutes === item.slotMinutes))) {
      errors.push(`${at} asks for a single workout longer than the calendar can hold.`);
    }
    if (typeof phase.id !== "string" || phase.id === "" || ids.has(phase.id)) errors.push(`${at} has no unique id.`);
    ids.add(String(phase.id));
    if (!ROLES.includes(phase.role)) errors.push(`${at} has no role of ${ROLES.join(", ")}.`);
    if (!BASES.includes(phase.basis)) errors.push(`${at} does not say where its numbers come from (${BASES.join(", ")}).`);
    if (typeof phase.objective !== "string" || phase.objective.trim() === "") errors.push(`${at} does not say what it is for.`);
    if (phase.raceFocus !== undefined && !validRaceFocus(phase.raceFocus)) errors.push(`${at} has no valid race focus.`);
    if (!isDate(phase.from) || !isDate(phase.until)) { errors.push(`${at} has no dates as YYYY-MM-DD.`); return; }
    if (phase.until < phase.from) errors.push(`${at} ends before it starts.`);
    if (weekday(phase.from) !== 1) errors.push(`${at} does not start on a Monday.`);
    if (index < phases.length - 1 && weekday(phase.until) !== 0) errors.push(`${at} does not end on a Sunday.`);
    if (!validKeySessions(phase)) { errors.push(`${at} needs a valid key session value for each week ending at its target.`); return; }
    if (phase.weekly !== undefined) {
      const parsed = weeklyAllocations.safeParse(phase.weekly);
      if (!parsed.success) { errors.push(`${at} has invalid or repeated weekly allocations.`); return; }
      const count = weeksBetween(phase.from, mondayOf(phase.until)) + 1;
      for (const { modality, minutes } of parsed.data) {
        if (minutes.length !== count || minutes.at(-1) !== phase.targets?.[modality]) errors.push(`${at} needs one value per week ending at its ${modality} target.`);
        if (external.has(modality)) errors.push(`${at} allocates weekly ${modality}, which the athlete has assigned elsewhere.`);
      }
    }
    for (const [key, value] of Object.entries(phase.targets ?? {})) {
      if (!MODALITIES.includes(key as never) || typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > MAX_TARGET_MINUTES) errors.push(`${at} has a target for ${key} that is not between 0 and ${MAX_TARGET_MINUTES} minutes.`);
      else if (external.has(key as keyof ModalityMinutes) && !had(phase, (before) => before.targets?.[key as keyof ModalityMinutes] !== undefined)) errors.push(`${at} targets ${key}, which the athlete has assigned elsewhere.`);
    }
    if (phase.protect !== undefined && (!Array.isArray(phase.protect) || phase.protect.some((key) => !MODALITIES.includes(key)))) errors.push(`${at} protects something that is not one of ${MODALITIES.join(", ")}.`);
    else if (phase.protect?.some((key) => external.has(key) && !had(phase, (before) => before.protect?.includes(key) === true))) errors.push(`${at} protects a modality the athlete has assigned elsewhere.`);
    if (phase.longRide !== undefined && (typeof phase.longRide !== "number" || !Number.isFinite(phase.longRide) || phase.longRide < 0 ||
      (phase.longRide > MINUTES.max && !had(phase, (before) => before.longRide === phase.longRide)))) errors.push(`${at} has a long ride that is not between 0 and ${MINUTES.max} minutes.`);
    else if (phase.longRide !== undefined && external.has("bike") && !had(phase, (before) => before.longRide !== undefined)) errors.push(`${at} gives a long-ride target for cycling, which the athlete has assigned elsewhere.`);
    if (phase.longestSwimMetres !== undefined && (typeof phase.longestSwimMetres !== "number" || !Number.isFinite(phase.longestSwimMetres) || phase.longestSwimMetres < 0 || phase.longestSwimMetres > MAX_SWIM_SESSION_METRES)) errors.push(`${at} has a longest-swim workout total that is not between 0 and ${MAX_SWIM_SESSION_METRES} metres.`);
    else if (phase.longestSwimMetres !== undefined && external.has("swim") && !had(phase, (before) => before.longestSwimMetres !== undefined)) errors.push(`${at} gives a swim distance target, which the athlete has assigned elsewhere.`);
    else if (needsSwimProgression && phase.longestSwimMetres === undefined && !had(phase, (before) => before.longestSwimMetres === undefined)) errors.push(`${at} does not give the total distance of its longest swim workout.`);
  });
  if (errors.length > 0) return errors;
  if (phases[0]!.from !== facts.start) errors.push(`The plan starts ${facts.start}, the first phase ${phases[0]!.from}.`);
  phases.forEach((phase, index) => { if (index > 0 && phase.from !== addDaysISO(phases[index - 1]!.until, 1)) errors.push(`${phase.id} does not follow ${phases[index - 1]!.id} directly.`); });
  if (phases.at(-1)!.until !== lastRace) errors.push(`The plan ends ${lastRace}, the last phase ${phases.at(-1)!.until}.`);
  for (const race of races) {
    const holding = phases.find((phase) => phase.from <= mondayOf(race) && mondayOf(race) <= phase.until);
    if (!holding) errors.push(`The event on ${race} falls in no phase.`);
  }
  return errors;
}

const LEVEL_KEYS = ["longestSessionMinutes", "peakWeekMinutes", "sessionsPerWeek"] as const;
const MAX_SESSIONS_PER_WEEK = 14;

/**
 * The doses of a candidate that are what a dose is, and why any other was left out. A dose is advice and never refuses a candidate, but one that
 * cannot be read is said to be dropped and is never repaired: it is for an event that is still to come, in a modality, with figures in range and a
 * minimum no higher than what is recommended.
 */
export function readDoses(doses: unknown, facts: RoadmapFacts): { doses: EventDose[]; dropped: string[] } {
  if (doses === undefined) return { doses: [], dropped: [] };
  if (!Array.isArray(doses)) return { doses: [], dropped: ["doses are not a list"] };
  const events = new Map(plannedEvents(facts.events).filter((event) => event.date >= facts.start).map((event) => [event.date, event]));
  const kept: EventDose[] = [];
  const dropped: string[] = [];
  doses.forEach((raw, index) => {
    const at = `dose ${index + 1}`;
    const dose = raw as Partial<EventDose> | null;
    if (typeof dose !== "object" || dose === null) { dropped.push(`${at} is not a dose`); return; }
    const problem = ((): string | undefined => {
      if (typeof dose.event !== "string" || !events.has(dose.event)) return "is not for an event that is still to come";
      if (typeof dose.modality !== "string" || !MODALITIES.includes(dose.modality as never)) return `has no modality of ${MODALITIES.join(", ")}`;
      if ((facts.externalPrograms ?? []).some((program) => program.modality === dose.modality)) return `is for ${dose.modality}, which the athlete has assigned elsewhere`;
      if (!BASES.includes(dose.basis as never)) return "does not say where its numbers come from";
      if (typeof dose.why !== "string" || dose.why.trim() === "") return "does not say why";
      for (const level of ["minimum", "recommended"] as const) {
        const given = dose[level];
        if (typeof given !== "object" || given === null) return `has no ${level}`;
        for (const key of LEVEL_KEYS) {
          const value = given[key];
          const most = key === "sessionsPerWeek" ? MAX_SESSIONS_PER_WEEK : MAX_TARGET_MINUTES;
          if (value !== undefined && (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > most)) return `has a ${key} in its ${level} that is not between 0 and ${most}`;
        }
      }
      for (const key of LEVEL_KEYS) if (dose.minimum![key] !== undefined && dose.recommended![key] !== undefined && dose.minimum![key]! > dose.recommended![key]!) return `has a minimum ${key} above what it recommends`;
      return undefined;
    })();
    if (problem) dropped.push(`${at} ${problem}`);
    else kept.push({ event: dose.event!, modality: dose.modality!, minimum: dose.minimum!, recommended: dose.recommended!, basis: dose.basis!, why: dose.why!, eventId: eventIdOf(events.get(dose.event!)!) });
  });
  return { doses: kept, dropped };
}
/**
 * A carry (`accepted`) starts from each accepted date, never a new interpolation
 * from performance. A proposal (`revision`) can change the allocation in either
 * direction. Both respect stated limits. `rise` is for simulations only.
 */
export function reconcileCandidate(candidate: RoadmapCandidate, facts: RoadmapFacts, rise?: RisePolicy, accepted?: {
  weeks: ReadonlyMap<string, SkeletonWeek>; facts: RoadmapFacts;
  revision?: { phases: readonly PhaseIntent[]; reconciled: readonly Reconciliation[] };
}): { skeleton: Skeleton; reconciled: Reconciliation[] } {
  const revision = accepted?.revision;
  const races = planDates(facts);
  const raced = racedEvents(facts.events).map((event) => event.date);
  const lastRace = races.at(-1)!;
  const weekCount = weeksBetween(facts.start, mondayOf(lastRace)) + 1;
  const held = filled(facts.held ?? {});
  // What someone else sets is held at its volume and not stepped towards a target: a season kept before that was recorded may still carry one.
  const external = new Set((facts.externalPrograms ?? []).map((program) => program.modality));
  const cap = facts.maxWeeklyMinutes ?? Infinity;
  const limit = facts.maxLongRideMinutes ?? Infinity;
  const recent = recentAsRead(facts.recent, facts.returning);
  const baseline = baselineFrom(recent);
  const sequence: ModalityMinutes[] = recent.map(settled);
  const reconciled: Reconciliation[] = [];
  const weeks: SkeletonWeek[] = [];
  // The athlete's typical week with what is held in it, as big as their weeks show and only mixed differently.
  let level: ModalityMinutes = facts.level ? filled(facts.level) : filled(withCommitments(baseline, held));
  // Historical scalar targets reserved classes and walks. Explicit weekly
  // mobility can also include Coach-authored exercise sessions.
  const classRoom = facts.classes === undefined ? Infinity : round5(facts.classes);
  // A cancelled reservation frees time. Missing a class or a sync does not.
  const released = Math.max(0, round5(accepted?.facts.held?.mobility ?? 0) - held.mobility);
  const retainedBookings = new Set((facts.externalPrograms ?? []).flatMap(({ modality, basis, minutesPerWeek }) => {
    const prior = accepted?.facts.externalPrograms?.find((entry) => entry.modality === modality);
    if (!prior || facts.held?.[modality] !== accepted?.facts.held?.[modality]) return [];
    if (basis === "stated" && (prior.basis !== "stated" || prior.minutesPerWeek !== minutesPerWeek)) return [];
    return [modality];
  }));
  let programmedMobility = false;
  level = { ...level, mobility: Math.min(level.mobility, classRoom) };
  let previousLong: number | undefined;
  // What they said they want of a sport is held to: a sport they put down has nothing but what is held in it, and one they keep where it is does not rise above where they are now, up to the last day of the stance when it has one.
  const started = { ...level };
  const ceilingOf = (key: keyof ModalityMinutes, weekStart: string): number | undefined => stanceCeiling(key, weekStart, facts, held[key], started[key]);

  for (const phase of candidate.phases) {
    programmedMobility ||= !!weeklyOf(phase, "mobility") || !!accepted?.weeks.get(phase.from)?.programmedMobility;
    const previous = revision?.phases.find((entry) => entry.from === phase.from && entry.until === phase.until && entry.role === phase.role);
    // Wording and swim distance edits do not change the accepted minutes.
    const unchanged = new Set(MODALITIES.filter((key) => external.has(key) || (previous &&
      previous.targets[key] === phase.targets[key] && JSON.stringify(weeklyOf(previous, key)) === JSON.stringify(weeklyOf(phase, key)) &&
      pauses(previous, key) === pauses(phase, key) && !!previous.protect?.includes(key) === !!phase.protect?.includes(key))));
    const sameRide = previous && previous.longRide === phase.longRide &&
      JSON.stringify(previous.keySessions?.longRide) === JSON.stringify(phase.keySessions?.longRide);
    const keep = sameRide && unchanged.size === MODALITIES.length;
    const inPhase = Array.from({ length: weekCount }, (_, index) => addDaysISO(facts.start, index * 7)).filter((weekStart) => phase.from <= weekStart && weekStart <= phase.until);
    const from = { ...level };
    const origin = accepted?.revision && phase.rideOrigin;
    const elapsed = origin ? weeksBetween(origin.from, phase.from) : 0;
    let rideOrigin = origin?.minutes ?? previousLong;
    const target: ModalityMinutes = { ...level, ...Object.fromEntries(Object.entries(phase.targets).filter(([key]) => !external.has(key as keyof ModalityMinutes)).map(([key, value]) => [key, round5(value)])) } as ModalityMinutes;
    if (!programmedMobility) target.mobility = Math.min(target.mobility, classRoom);
    inPhase.forEach((weekStart, step) => {
      const original = accepted?.weeks.get(weekStart);
      const carried = revision ? undefined : original;
      const race = raced.some((date) => date >= weekStart && date <= addDaysISO(weekStart, 6));
      if (revision && keep && original) {
        weeks.push({ ...original, race, minutes: { ...original.minutes } });
        reconciled.push(...revision.reconciled.filter((entry) => entry.weekStart === weekStart));
        level = { ...original.minutes };
        previousLong = original.longRide ?? previousLong;
        sequence.push(level);
        return;
      }
      const note = (key: keyof ModalityMinutes, wanted: number, used: number, because: Reconciliation["because"]) => { if (Math.abs(wanted - used) >= 10 || (wanted > 0 && used === 0 && because === "weekly time")) reconciled.push({ weekStart, modality: key, proposed: wanted, used, because }); };
      const proposed = zero();
      // The accepted slot may differ from the rounded historical estimate.
      // Replace it only when the booking itself changes.
      const floors = { ...held };
      for (const key of MODALITIES) {
        if (external.has(key)) {
          floors[key] = original && retainedBookings.has(key) ? original.minutes[key] : facts.held?.[key] ?? 0;
          proposed[key] = floors[key];
          continue;
        }
        // Carry dates, not a new curve starting at the latest observation.
        if (carried) proposed[key] = carried.minutes[key];
        else if (original && unchanged.has(key)) proposed[key] = original.minutes[key];
        else {
          const stepped = round5(from[key] + ((target[key] - from[key]) * (step + 1)) / inPhase.length);
          const written = weeklyOf(phase, key)?.[step] ?? stepped;
          proposed[key] = pausedIn(phase, key, weekStart) ? 0 :
            key === "mobility" && !programmedMobility ? Math.min(written, classRoom) : written;
          const ceiling = ceilingOf(key, weekStart);
          if (ceiling !== undefined && proposed[key] > ceiling) { note(key, proposed[key], ceiling, "your focus"); proposed[key] = ceiling; }
        }
        if (carried && key === "mobility" && released) {
          const used = Math.max(held[key], proposed[key] - released);
          if (used < proposed[key]) reconciled.push({ weekStart, modality: key, proposed: proposed[key], used, because: "class schedule" });
          proposed[key] = used;
        }
        if (floors[key] > proposed[key]) { note(key, proposed[key], floors[key], "held"); proposed[key] = floors[key]; }
      }
      // A step is taken from the last two weeks of the plan, as the audit reads it, and from the athlete's own weeks only for the first. A week is held to a rise only when a policy is given: the application's roadmap is not, and a rise is warned of.
      const ramped = rise ? { ...heldToRamp(proposed, sequence, weeks.length > 0 ? weeks.slice(-2).map((week) => week.minutes) : sequence.slice(-2), rise) } : { ...proposed };
      for (const key of MODALITIES) note(key, proposed[key], ramped[key], "ramp");
      const minutes = { ...ramped };
      for (const key of MODALITIES) minutes[key] = Math.max(minutes[key], floors[key]);
      // The week is no bigger than the time they have; what is not held gives way, what the phase protects last.
      const fitted = fitTo(minutes, floors, phase.protect ?? [], Math.min(cap, total(ramped)));
      for (const key of MODALITIES) minutes[key] = fitted[key];
      for (const key of MODALITIES) if (minutes[key] < Math.max(ramped[key], floors[key])) note(key, Math.max(ramped[key], floors[key]), minutes[key], total(ramped) > cap ? "weekly time" : "held");
      let longRide: number | undefined;
      // An approved allocation edit can make room for a previously clipped
      // choice. An unchanged date or a passive carry keeps the accepted ride.
      const chosen = phase.keySessions?.longRide?.[step];
      const refit = original && original.minutes.bike !== minutes.bike &&
        (!unchanged.has("bike") || chosen != null || step === inPhase.length - 1);
      const preserveRide = carried ?? (sameRide && !refit ? original : undefined);
      const ride = preserveRide ? preserveRide.longRide : phase.longRide;
      if (ride !== undefined && minutes.bike > 0 && !external.has("bike")) {
        rideOrigin ??= longRideRoom(minutes.bike, facts.longRideShare);
        const wanted = preserveRide ? ride : chosen ??
          round5(rideOrigin + ((ride - rideOrigin) * (elapsed + step + 1)) / (elapsed + inPhase.length));
        longRide = Math.max(0, Math.min(wanted, limit, minutes.bike));
        if (longRide < wanted) reconciled.push({ weekStart, modality: "bike", proposed: wanted, used: longRide, of: "long ride",
          because: limit <= minutes.bike ? "session limit" : "riding share" });
        else if (revision && preserveRide) reconciled.push(...revision.reconciled.filter((entry) =>
          entry.weekStart === weekStart && entry.of === "long ride" && entry.used === longRide));
        previousLong = longRide;
      }
      weeks.push({ weekStart, kind: phase.role, race, phase: 0, minutes, total: total(minutes), effort: total(minutes),
        ...(programmedMobility && { programmedMobility: true }), ...(longRide !== undefined ? { longRide } : {}) });
      sequence.push(minutes);
      level = minutes;
    });
  }
  const phases = phasesOf(weeks, lastRace);
  return { skeleton: { weeks, phases, baseline: { ...filled(baseline), total: baseline.total, effort: baseline.total }, ...(facts.longRideShare !== undefined ? { longRideShare: facts.longRideShare } : {}) }, reconciled };
}

/** A short name for a value that is the same whenever the value is the same, so that the same change sent twice is recognised without anyone keeping a counter. */
export function stableId(value: unknown): string {
  const text = JSON.stringify(value);
  let hash = 5381;
  for (let index = 0; index < text.length; index++) hash = ((hash * 33) ^ text.charCodeAt(index)) >>> 0;
  return hash.toString(16).padStart(8, "0");
}

/**
 * A week brought down to `room` minutes: what is above each modality's floor (what is held) gives way in proportion, in fives, first in the modalities
 * the phase does not protect and only then in those it does. Nothing goes below a floor, and a week already within `room` is left as it is.
 */
export function fitTo(minutes: ModalityMinutes, floors: ModalityMinutes, protect: readonly (keyof ModalityMinutes)[], room: number): ModalityMinutes {
  const out = { ...minutes };
  const free = (key: keyof ModalityMinutes) => Math.max(0, out[key] - floors[key]);
  for (const keys of [MODALITIES.filter((key) => !protect.includes(key)), MODALITIES.filter((key) => protect.includes(key))]) {
    const over = total(out) - room;
    const available = keys.reduce((sum, key) => sum + free(key), 0);
    if (over <= 0) break;
    if (available <= 0) continue;
    const share = Math.max(0, available - over) / available;
    for (const key of keys) out[key] = floors[key] + Math.min(free(key), round5(free(key) * share));
    // Rounding can leave the week a few minutes over: take them five at a time from the biggest still above its floor.
    while (total(out) > room) {
      const giver = keys.reduce((a, b) => (free(b) > free(a) ? b : a));
      if (!free(giver)) break;
      out[giver] -= Math.min(free(giver), PLAN_STEP_MINUTES);
    }
  }
  return out;
}
