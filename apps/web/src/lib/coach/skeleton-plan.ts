import { addDaysISO } from "@hta/domain";
import type { LoadWeek } from "./load-fusion";
import type { SpecialistBrief } from "./outbound";
import type { Readiness } from "./readiness";
import { DAYS, type CoachPlan, type PlanPhase } from "./plan-eval";
import { MODALITIES, weekProfiles, type ModalityMinutes } from "./progression-eval";
import type { TrainingEvent } from "./events";
import type { SessionLimit, Unavailable } from "./limits";
import type { Goal, Skeleton, SkeletonKind } from "./progression-skeleton";

/** Between a plan and the skeleton it was written inside: what the model is shown, what code fixes, and how far the sessions follow it. */

/** A week's minutes of a modality may differ from its budget by this share, and by at least this many minutes, before it is a finding. */
export const BUDGET_TOLERANCE = 0.1;
export const BUDGET_FLOOR_MINUTES = 10;
/** Beyond this share, and this many minutes, a deviation is a failure. */
export const BUDGET_FAIL = 0.25;
export const BUDGET_FAIL_FLOOR_MINUTES = 20;
const LONG_RIDE_FLOOR_MINUTES = 15;

const KIND_WORD: Record<SkeletonKind, RegExp | null> = { build: null, deload: /deload/i, taper: /taper/i, recovery: /recover/i, return: /return/i };
const KIND_LABEL: Record<SkeletonKind, string> = { build: "Build", deload: "Deload", taper: "Taper", recovery: "Recovery", return: "Return" };

export type SkeletonFinding = { level: "fail" | "warn" | "info"; code: string; where: string; detail: string };

/**
 * The athlete's complete weeks by modality, oldest first. Station work, HYROX-style sessions and rowing count as HYROX work, and a class
 * the athlete named as mobility; cycling of every kind, indoors and out, is bike. Hiking, skiing, racket sports and the like are not the coach's
 * to plan and are left out.
 */
/** The athlete's complete weeks by modality with the Monday each began, oldest first. */
export function datedWeeksByModality(load: readonly LoadWeek[], asOf: string): { weekStart: string; minutes: ModalityMinutes }[] {
  const by = (week: LoadWeek, ...keys: (keyof LoadWeek["byModality"])[]) => Math.round(keys.reduce((sum, key) => sum + (week.byModality[key] ?? 0), 0));
  return [...load].filter((week) => addDaysISO(week.weekStart, 6) <= asOf).sort((a, b) => a.weekStart.localeCompare(b.weekStart)).map((week) => ({
    weekStart: week.weekStart,
    minutes: { strength: by(week, "strength"), run: by(week, "run"), swim: by(week, "swim"), hyrox: by(week, "hyrox", "row"), mobility: by(week, "class"), bike: by(week, "bike") },
  }));
}

export function recentWeeksByModality(load: readonly LoadWeek[], asOf: string): ModalityMinutes[] {
  return datedWeeksByModality(load, asOf).map((week) => week.minutes);
}

/** Weeks in a row the athlete's best stretch is judged over. */
export const SUSTAINED_WINDOW_WEEKS = 4;

/**
 * The most the athlete has trained in a week on average over a stretch of SUSTAINED_WINDOW_WEEKS weeks in a row in the history they have, in minutes: what
 * their own record shows they can keep up. Null when the history is shorter than the stretch.
 */
export function sustainedWeeklyMinutes(weeks: readonly Partial<ModalityMinutes>[]): number | null {
  const totals = weeks.map((week) => MODALITIES.reduce((sum, key) => sum + (week[key] ?? 0), 0));
  let best: number | null = null;
  for (let from = 0; from + SUSTAINED_WINDOW_WEEKS <= totals.length; from++) {
    const mean = totals.slice(from, from + SUSTAINED_WINDOW_WEEKS).reduce((sum, value) => sum + value, 0) / SUSTAINED_WINDOW_WEEKS;
    if (best === null || mean > best) best = mean;
  }
  return best === null ? null : Math.round(best);
}

/**
 * How far above the athlete's usual week the audit lets the peak phase be, for this skeleton: the usual 1.3, or more where the skeleton builds
 * to a long event on purpose, since the audit judges a plan against a typical week and the skeleton is the plan's own statement of how far it goes.
 */
export function auditPeakAllowance(skeleton: Skeleton): number {
  const peak = Math.max(0, ...skeleton.phases.map((phase) => phase.weeklyHours));
  const usual = skeleton.baseline.total / 60;
  return usual > 0 ? Math.max(1.3, Math.ceil((peak / usual) * 1.02 * 20) / 20) : 1.3;
}

/**
 * What a draft's long rides reach before an event, beside what the event is expected to take and the longest ride the athlete has recorded. These
 * are numbers about the draft and the athlete's record; whether the athlete can prepare for the event is not decided here, since the draft's
 * reach follows from the weekly time, what is held for other training and the limits it was built with.
 */
export type EventCapacity = { date: string; name?: string; expectedMinutes: number; expectedMinutesFrom?: TrainingEvent["minutesBasis"]; peakLongRideMinutes: number; athleteLongestRideMinutes?: number };

/** For each ride the athlete has an event in, the longest ride the skeleton reaches before it. */
export function rideCapacity(skeleton: Skeleton, events: readonly TrainingEvent[], athleteLongestRideMinutes?: number | null): EventCapacity[] {
  return events.filter((event) => event.kind === "ride" && event.minutes !== undefined && event.priority !== "C").map((event) => {
    const peak = Math.max(0, ...skeleton.weeks.filter((week) => week.weekStart < event.date).map((week) => week.longRide ?? 0));
    return {
      date: event.date, ...(event.name !== undefined ? { name: event.name } : {}), expectedMinutes: event.minutes!, ...(event.minutesBasis ? { expectedMinutesFrom: event.minutesBasis } : {}),
      peakLongRideMinutes: peak, ...(athleteLongestRideMinutes ? { athleteLongestRideMinutes } : {}),
    };
  });
}

/** What a plan builds for, from the race it ends on: a HYROX race asks for station work, anything else is a general plan. */
export function goalFromRaces(races: readonly { name?: string }[]): Goal {
  return /hyrox/i.test(races.at(-1)?.name ?? "") ? "hyrox" : "general";
}

/** Garmin training load of a minute of ordinary moderate training: the athlete's own strength sessions average about this. */
export const LOAD_PER_MINUTE = 0.6;
/** Minutes of watch activities with a training load a modality needs before its own cost is trusted over 1. */
const MIN_WEIGHED_MINUTES = 120;
const GARMIN_OF: Record<keyof ModalityMinutes, (keyof LoadWeek["byModality"])[]> = { strength: ["strength"], run: ["run"], swim: ["swim"], hyrox: ["hyrox", "row"], mobility: ["class"], bike: ["bike"] };

/** How many of the athlete's last weeks are searched for what they have already sustained, and how many in a row count as sustained. */
const DEMONSTRATED_WEEKS = 52;
const SUSTAINED_WEEKS = 4;

/**
 * The most the athlete has sustained in each modality: the best mean of four weeks in a row over the last year, in minutes a week.
 * A plan may build a modality back towards this, which the last few weeks alone cannot show.
 */
export function demonstratedPeaks(load: readonly LoadWeek[], asOf: string): ModalityMinutes {
  const weeks = recentWeeksByModality(load, asOf).slice(-DEMONSTRATED_WEEKS);
  const peaks = { strength: 0, run: 0, hyrox: 0, swim: 0, mobility: 0, bike: 0 } as ModalityMinutes;
  for (const key of MODALITIES) {
    for (let at = 0; at + SUSTAINED_WEEKS <= weeks.length; at++) {
      const mean = weeks.slice(at, at + SUSTAINED_WEEKS).reduce((sum, week) => sum + week[key], 0) / SUSTAINED_WEEKS;
      peaks[key] = Math.max(peaks[key], Math.round(mean / 5) * 5);
    }
  }
  return peaks;
}

/**
 * What a minute of each modality costs the athlete against a minute of ordinary moderate training, from the training load their
 * watch recorded: a gymnastics class is a fraction of one, a hard station session several. A modality with too little
 * history to tell is weighted 1, so an athlete whose watch records no load is planned exactly as by minutes.
 */
export function effortWeights(load: readonly LoadWeek[]): ModalityMinutes {
  const weights = { strength: 1, run: 1, hyrox: 1, swim: 1, mobility: 1, bike: 1 } as ModalityMinutes;
  for (const key of MODALITIES) {
    let points = 0;
    let minutes = 0;
    for (const week of load) for (const garmin of GARMIN_OF[key]) { points += week.load[garmin]?.points ?? 0; minutes += week.load[garmin]?.minutes ?? 0; }
    if (minutes >= MIN_WEIGHED_MINUTES) weights[key] = Math.round(Math.min(3, Math.max(0.25, points / minutes / LOAD_PER_MINUTE)) * 100) / 100;
  }
  return weights;
}

/**
 * The skeleton as the model reads it, added to whatever brief the plan already has. It is a plan, so it goes with the training tier.
 * When readiness has eased the first weeks, the signals behind it go with the health tier, so the coach can name them.
 */
/** What the plan was built to as to time: the minutes a week, whether the athlete said so, and the longest sessions they said they can fit in. */
export type Availability = { weeklyMinutes: number; stated: boolean; /** The most the athlete's own record shows they sustain, which the time is judged against when they have not said. */ sustainedMinutes?: number; sessionLimits?: readonly SessionLimit[]; /** Dates the athlete said they cannot train; the skeleton already has them out of its weeks. */ unavailable?: readonly Unavailable[] };

export function withSkeleton(brief: SpecialistBrief | undefined, skeleton: Skeleton, readiness?: Pick<Readiness, "state" | "loadFactor" | "reasons">, events?: readonly TrainingEvent[], availability?: Availability, athleteLongestRideMinutes?: number | null): SpecialistBrief {
  const capacity = events ? rideCapacity(skeleton, events, athleteLongestRideMinutes) : [];
  const training = {
    ...(brief?.training !== null && typeof brief?.training === "object" ? brief.training : {}),
    skeleton: {
      phases: skeleton.phases.map((phase) => ({ index: phase.index, kind: phase.kind, startDate: phase.startDate, endDate: phase.endDate, weeklyHours: phase.weeklyHours })),
      weeks: skeleton.weeks.map((week) => ({ weekStart: week.weekStart, phase: week.phase, kind: week.kind, ...(week.race ? { raceWeek: true } : {}), minutes: week.minutes, total: week.total, ...(week.longRide !== undefined ? { longRide: week.longRide } : {}) })),
      ...(availability ? { availability: { weeklyMinutes: availability.weeklyMinutes, weeklyMinutesStatedByAthlete: availability.stated, ...(availability.sustainedMinutes !== undefined ? { bestFourWeeksInARowMinutes: availability.sustainedMinutes } : {}), ...(availability.sessionLimits && availability.sessionLimits.length > 0 ? { sessionLimits: availability.sessionLimits } : {}), ...(availability.unavailable && availability.unavailable.length > 0 ? { unavailable: availability.unavailable } : {}) } } : {}),
      ...(events && events.length > 0 ? { events: events.map((event) => ({ date: event.date, ...(event.name !== undefined ? { name: event.name } : {}), kind: event.kind, priority: event.priority, ...(event.minutes !== undefined ? { expectedMinutes: event.minutes, expectedMinutesFrom: event.minutesBasis } : {}), ...(() => { const reach = capacity.find((entry) => entry.date === event.date); return reach ? { peakLongRideMinutes: reach.peakLongRideMinutes, ...(reach.athleteLongestRideMinutes ? { athleteLongestRideMinutes: reach.athleteLongestRideMinutes } : {}) } : {}; })() })) } : {}),
    },
  };
  const eased = readiness !== undefined && readiness.loadFactor < 1;
  const health = eased ? { ...(brief?.health !== null && typeof brief?.health === "object" ? brief.health : {}), readiness: { state: readiness.state, loadFactor: readiness.loadFactor, reasons: readiness.reasons } } : brief?.health;
  return { ...(brief ?? { kind: "plan-skeleton" }), training, ...(health !== undefined ? { health } : {}) };
}

const isKind = (phase: PlanPhase, kind: SkeletonKind) => KIND_WORD[kind]?.test(phase.name) ?? false;

/** A weekly total in a phase's text: three-digit minutes or a few hours. The skeleton is the only place the plan states volume. */
const VOLUME_FIGURE = /\b\d{3}\s*(?:minutes?|mins?)\b|\b\d(?:\.\d+)?\s*(?:hours?|hrs?|h)\b/i;

/**
 * Puts the skeleton's dates and weekly hours on the plan's phases, so they cannot drift, and keeps the model's names, emphasis and
 * reasons. A phase the model left out is added with its kind as its name; an easier phase's name always says what it is. An
 * adjustment for a week the plan does not detail is dropped, since the skeleton holds every week beyond them.
 */
export function applySkeleton(plan: CoachPlan, skeleton: Skeleton): { plan: CoachPlan; findings: SkeletonFinding[] } {
  const findings: SkeletonFinding[] = [];
  const detailed = new Set(plan.detailedWeeks.map((week) => week.weekStart));
  const adjustments = (plan.adjustments ?? []).filter((entry) => {
    if (detailed.has(entry.weekStart)) return true;
    findings.push({ level: "warn", code: "adjustment_outside_detail", where: entry.weekStart, detail: "An adjustment for a week the plan does not detail; the skeleton holds it." });
    return false;
  });
  const written = [...plan.phases].sort((a, b) => a.startDate.localeCompare(b.startDate));
  const phases: PlanPhase[] = skeleton.phases.map((own) => {
    const match = written.find((phase) => phase.startDate === own.startDate) ?? written.find((phase) => phase.startDate <= own.startDate && own.startDate <= phase.endDate);
    if (match?.startDate !== own.startDate) findings.push({ level: "warn", code: "phase_boundary", where: own.startDate, detail: `The plan has no phase starting ${own.startDate} (${KIND_LABEL[own.kind]}, to ${own.endDate}).` });
    const base = match ?? { name: KIND_LABEL[own.kind], emphasis: [], rationale: "" };
    if (VOLUME_FIGURE.test([...base.emphasis, base.rationale].join(" "))) findings.push({ level: "warn", code: "phase_text_volume", where: own.startDate, detail: "The phase's text states minutes or hours; the skeleton holds the volume." });
    const named = KIND_WORD[own.kind] === null || isKind(base as PlanPhase, own.kind) ? base.name : `${KIND_LABEL[own.kind]}: ${base.name}`;
    return { name: named, startDate: own.startDate, endDate: own.endDate, emphasis: base.emphasis, weeklyHours: own.weeklyHours, rationale: base.rationale };
  });
  const { adjustments: _written, ...rest } = plan;
  return { plan: { ...rest, phases, ...(adjustments.length > 0 ? { adjustments } : {}) }, findings };
}

/**
 * How closely a plan's detailed weeks follow the skeleton's minutes by modality, race sessions left out. A week the plan lists
 * under adjustments is allowed to differ, and is reported as information. `skip` leaves out a modality that someone else programs.
 */
export function checkSkeleton(plan: CoachPlan, skeleton: Skeleton, options: { skip?: readonly (keyof ModalityMinutes)[]; weekStarts?: readonly string[] } = {}): SkeletonFinding[] {
  const findings: SkeletonFinding[] = [];
  const budget = new Map(skeleton.weeks.map((week) => [week.weekStart, week]));
  const explained = new Map((plan.adjustments ?? []).map((entry) => [entry.weekStart, entry.why]));
  for (const week of weekProfiles(plan)) {
    if (options.weekStarts && !options.weekStarts.includes(week.weekStart)) continue;
    const planned = budget.get(week.weekStart);
    if (!planned) { findings.push({ level: "warn", code: "week_outside_skeleton", where: week.weekStart, detail: "The skeleton has no week starting here." }); continue; }
    if (planned.race) continue;
    if (planned.longRide !== undefined && !options.skip?.includes("bike")) {
      const sessions = plan.detailedWeeks.find((entry) => entry.weekStart === week.weekStart);
      const longest = Math.max(0, ...DAYS.flatMap((day) => sessions?.days[day] ?? []).filter((session) => session.modality === "bike" && !session.race).map((session) => session.minutes));
      const gap = Math.abs(longest - planned.longRide);
      if (gap > LONG_RIDE_FLOOR_MINUTES && gap > planned.longRide * BUDGET_TOLERANCE) {
        const detail = `longest ride ${longest} min against a long ride of ${planned.longRide}.`;
        const why = explained.get(week.weekStart);
        const failing = longest < planned.longRide * (1 - BUDGET_FAIL) && gap > BUDGET_FAIL_FLOOR_MINUTES;
        // A reason eases a deviation that is within the margin and no further: how far a plan may leave the skeleton does not depend on what it says of itself.
        findings.push(why !== undefined && !failing ? { level: "info", code: "long_ride_adjusted", where: week.weekStart, detail: `${detail} Adjusted: ${why}` } : { level: failing ? "fail" : "warn", code: "long_ride_deviation", where: week.weekStart, detail: why !== undefined ? `${detail} Beyond what a reason can adjust: ${why}` : detail });
      }
    }
    for (const modality of MODALITIES) {
      if (options.skip?.includes(modality)) continue;
      const wanted = planned.minutes[modality];
      const actual = week.minutes[modality];
      const gap = Math.abs(actual - wanted);
      if (gap <= BUDGET_FLOOR_MINUTES || gap <= wanted * BUDGET_TOLERANCE) continue;
      const failing = gap > BUDGET_FAIL_FLOOR_MINUTES && gap > wanted * BUDGET_FAIL;
      const detail = `${modality} ${actual} min against a budget of ${wanted}.`;
      const why = explained.get(week.weekStart);
      findings.push(why !== undefined && !failing ? { level: "info", code: "budget_adjusted", where: week.weekStart, detail: `${detail} Adjusted: ${why}` } : { level: failing ? "fail" : "warn", code: "budget_deviation", where: week.weekStart, detail: why !== undefined ? `${detail} Beyond what a reason can adjust: ${why}` : detail });
    }
  }
  return findings;
}
