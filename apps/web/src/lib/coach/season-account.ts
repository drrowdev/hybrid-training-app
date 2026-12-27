import type { Revision } from "./accepted-roadmap";
import { fullyUnavailable } from "./absences";
import { eventLegs, eventName, isOngoingGoal, plannedEvents, racedEvents, relevantFrom, type EventKind, type TrainingEvent } from "./events";
import { decisionsFor, discretionarySports } from "./coach-decisions";
import type { Unavailable } from "./limits";
import { reviewExclusion } from "./lived-vs-roadmap";
import type { LongHistory } from "./history-brief";
import { MODALITIES, type ModalityMinutes } from "./progression-eval";
import { mondayOf, weeksBetween, type SkeletonWeek } from "./progression-skeleton";
import { RISE_EVIDENCE } from "./rise";
import { longestSwimByWeek, weeklyOf, type DoseLevel, type EventDose, type PhaseIntent, type Reconciliation } from "./roadmap-candidate";
import { materialWeekGap } from "./week-read";

/** How far a plan has to fall short of what was asked before it is said: the same ten minutes the reconciliation itself records. */
const SHORT_BY = 10;

type Cause = Reconciliation["because"];
/** Where a plan peaks against what the coach asked for it, and what held it back. */
export type Shortfall = { asked: number; reaches: number; week: string; because: Cause };
export type EventTakes = { name?: string; date: string; kind: EventKind; minutes: number; basis: NonNullable<TrainingEvent["minutesBasis"]> | "unknown" };

/**
 * What a season reaches, set against what the coach asked of it and against what its events ask: the busiest week of each modality, the longest
 * ride, and the time each event is estimated to take. Counted from the revision, never from what the coach said about it, so that the athlete is
 * told what the plan is and not what it was meant to be.
 */
/** One figure of a dose against the weeks: null where the plan does not set it (it sets minutes a week and the longest ride, not sessions). */
export type DoseMeasure = { measure: keyof DoseLevel; minimum?: number; recommended?: number; plan: number | null; status: "below minimum" | "meets minimum" | "meets recommended" | "not set by the plan" };
/** The minutes a week a dose comes to with what is fixed in the athlete's week as well, and the limit the athlete gave on their time when they gave one. */
export type DoseTime = { minimum?: number; recommended?: number; limit?: number };
export type DoseAccount = { event: { date: string; name?: string; kind: EventKind }; modality: keyof ModalityMinutes; basis: "stated" | "measured" | "derived" | "assumed" | "unknown"; why: string; measures: DoseMeasure[]; time?: DoseTime; chosen?: "minimum" | "recommended" };

export type SeasonAccount = {
  weeks: ({ modality: keyof ModalityMinutes } & Shortfall)[];
  longRide?: Shortfall;
  /** The longest ride the plan has in it, in minutes, when it has one. */
  longestRide: number | null;
  events: EventTakes[];
  /** What the coach said each event asks, against the weeks of the plan before the event. */
  doses: DoseAccount[];
};

const LABEL: Record<keyof ModalityMinutes, string> = { strength: "Strength", run: "Running", hyrox: "HYROX", swim: "Swimming", mobility: "Classes", bike: "Cycling" };
const BECAUSE: Record<Cause, string> = {
  ramp: `the week was held to at most ${Math.round((RISE_EVIDENCE.rail - 1) * 100)}% on the weeks before it.`,
  "weekly time": "there is not that much time in a week.",
  held: "what is fixed in the week already takes the room.",
  "class schedule": "you reduced your class time.",
  "session limit": "it is longer than the longest ride that fits.",
  "riding share": "a long ride can only be part of the week's riding.",
  easier: "an easier week stays lighter than the one before it.",
  "your focus": "it is kept to what you asked of it.",
  "accepted plan": "it is kept to the week you accepted.",
};
const DOSE_BASIS = { stated: "as you said", measured: "from your record", derived: "worked out from your record", assumed: "assumed", unknown: "with no basis given" } as const;
const MEASURE_LABEL = (modality: keyof ModalityMinutes): Record<keyof DoseLevel, string> => ({ longestSessionMinutes: modality === "bike" ? "Longest ride" : "Longest session", peakWeekMinutes: "Busiest week", sessionsPerWeek: "Sessions in the busiest week" });
const STATUS: Record<DoseMeasure["status"], string> = { "below minimum": "below the least", "meets minimum": "at the least or more", "meets recommended": "at what is recommended or more", "not set by the plan": "the plan does not set this: tell the coach whether you can" };
const BASIS = { stated: "as you said", rides: "at the pace of your own long rides", assumed: "at an assumed pace", unknown: "with no basis for it" } as const;

/**
 * What kept the plan from the peak asked: the week proposed highest above where the plan peaks is the one that was meant to be the peak, and the
 * largest of the cuts made to it is what held it back.
 */
function holdBack(reconciled: readonly Reconciliation[], pick: (entry: Reconciliation) => boolean, reaches: number): Cause | undefined {
  const above = reconciled.filter((entry) => pick(entry) && entry.proposed > reaches);
  const peak = above.reduce<Reconciliation | undefined>((best, entry) => (!best || entry.proposed > best.proposed ? entry : best), undefined);
  if (!peak) return undefined;
  const cuts = above.filter((entry) => entry.weekStart === peak.weekStart && entry.modality === peak.modality && entry.of === peak.of && entry.proposed > entry.used);
  if (cuts.length === 0) return undefined;
  const largest = cuts.reduce((best, entry) => (entry.proposed - entry.used > best.proposed - best.used ? entry : best));
  return largest.because;
}

export function preparationWeeks(skeleton: Revision["skeleton"], event: TrainingEvent) {
  const raceWeek = mondayOf(event.date);
  return skeleton.weeks.filter((week) => (isOngoingGoal(event) || week.weekStart < raceWeek) && (!event.from || week.weekStart >= event.from));
}

/** Compare the same remaining dates before and after the weekly roll. These
 * are opportunities, not sessions owed or estimates of race readiness. */
export function goalOutlook(before: Revision, head: Revision, detailUntil: string, history?: LongHistory | null) {
  const start = head.facts.start;
  const previous = new Map(before.skeleton.weeks.map((week) => [week.weekStart, week]));
  const end = head.skeleton.phases?.at(-1)?.endDate;
  return plannedEvents(head.facts.events).filter((event) => relevantFrom(event, start) && (!event.from || event.from <= start)).map((event) => {
    const builds = preparationWeeks(head.skeleton, event).filter((week) => week.weekStart >= start && week.kind === "build" && !week.race);
    const legs = event.kind === "general" ? [] : eventLegs(event).map((modality) => {
      const available = builds.filter(({ weekStart }) => !fullyUnavailable(head.unavailable, modality, weekStart, end)
        && reviewExclusion(head, weekStart, modality) !== "pause");
      const allocated = available.filter((week) => week.minutes[modality] > 0);
      const earlier = available.map((week) => previous.get(week.weekStart)?.minutes[modality]);
      const prior = history?.modalities[modality];
      const estimate = !event.goal && event.date > detailUntil && !head.facts.externalPrograms?.some((p) => p.modality === modality)
        ? head.doses?.find((dose) => dose.event === event.date && dose.modality === modality) : undefined;
      return {
        modality, currentConstraint: reviewExclusion(head, start, modality),
        availableBuildWeeks: available.length, allocatedBuildWeeks: allocated.length,
        ...(prior && history && { loggedThrough: history.to, bestFourWeekMeanMinutes: prior.bestFourWeeksInARowMinutes }),
        ...(estimate && available.length && { priorEstimate: { basis: estimate.basis, why: estimate.why,
          comparisons: measuresOf(estimate, { ...head.skeleton, weeks: available }) } }),
        inDetail: allocated.filter((week) => week.weekStart <= detailUntil).length,
        firstAllocation: allocated[0]?.weekStart ?? null,
        ...(earlier.length && earlier.every((minutes) => minutes !== undefined) ? {
          changeInBuildMinutes: available.reduce((sum, week, i) => sum + week.minutes[modality] - earlier[i]!, 0),
        } : {}),
      };
    });
    return { ...(isOngoingGoal(event) ? { ongoing: event.name ?? event.kind } : { event: event.date }), basis: "derived from remaining plan; provisional",
      kind: event.kind, priority: event.priority, remainingBuildWeeks: builds.length, legs };
  });
}

/** Compare shared build time either side of real races. A fitness block ending
 * doesn't split the season, and a zero allocation still counts in the mean. */
export function buildWindows(skeleton: Revision["skeleton"], events: readonly TrainingEvent[], start: string) {
  const races = racedEvents(events).filter((event) => event.date >= start).sort((a, b) => a.date.localeCompare(b.date));
  const builds = skeleton.weeks.filter((week) => week.weekStart >= start && week.kind === "build" && !week.race);
  const boundaries = [...new Set(races.map((event) => mondayOf(event.date)))];
  return [...boundaries, undefined].map((until, index) => {
    const after = boundaries[index - 1];
    const weeks = builds.filter(({ weekStart }) => (!after || weekStart > after) && (!until || weekStart < until));
    return { after, until, weeks };
  });
}

export function buildBalance(skeleton: Revision["skeleton"], events: readonly TrainingEvent[], start: string) {
  return buildWindows(skeleton, events, start).flatMap(({ after, until, weeks }) => {
    if (!weeks.length && !until) return [];
    const meanMinutes = weeks.length ? Object.fromEntries(MODALITIES.map((sport) =>
      [sport, Math.round(weeks.reduce((sum, week) => sum + week.minutes[sport], 0) / weeks.length)])) : null;
    const longest = weeks.reduce<(typeof weeks)[number] | undefined>((best, week) =>
      (week.longRide ?? 0) > (best?.longRide ?? 0) ? week : best, undefined);
    return [{
      ...(after && { afterRaceWeek: after }), ...(until && { beforeRaceWeek: until }),
      buildWeeks: weeks.length, meanMinutes,
      ...(longest?.longRide && { longestRideWeek: { rideMinutes: longest.longRide,
        otherBikeMinutes: longest.minutes.bike - longest.longRide, minutes: longest.minutes, total: longest.total } }),
    }];
  });
}

export const DISTRIBUTION_GUIDANCE = "Use buildDistribution privately. Compare investing earlier with waiting until after a race. The even split is a same-total comparison, not a prescription. Check concurrent work, limits and support alongside the longest ride. oneBuildLost tests each available build separately without catch-up. Compare surviving steps, spacing and later opportunities even when peaks match. Minutes alone do not prove readiness. Decide which goals and legs develop, hold or temporarily yield, why, and what evidence would change that choice. Explain the consequential alternative rejected, not a list of projections.";

/** Each omission joins just two neighbours. A week with no key session
 * remains an opportunity but can't create a new step between key sessions. */
export function buildLosses(weeks: readonly SkeletonWeek[], modality: keyof ModalityMinutes,
  swims?: ReadonlyMap<string, number | null>) {
  const rides = modality === "bike" && weeks.some((week) => week.minutes.bike && week.longRide != null);
  const distances = modality === "swim" && weeks.some((week) => week.minutes.swim && swims?.get(week.weekStart) != null);
  const measure = rides ? "long ride minutes" : distances ? "longest swim metres" : "weekly minutes";
  const points = weeks.map((week) => {
    const minutes = week.minutes[modality];
    const value = !minutes ? 0 : rides ? week.longRide ?? null : distances ? swims?.get(week.weekStart) ?? null : minutes;
    return { week: week.weekStart, minutes, value, ...(rides && value !== null && { supportMinutes: minutes - value }) };
  });
  const total = points.reduce((sum, point) => sum + point.minutes, 0);
  const support = points.reduce((sum, point) => sum + (point.supportMinutes ?? 0), 0);
  const known = points.every((point) => point.value !== null);
  // A deliberate zero leaves a gap. An unspecified key session doesn't
  // establish a gap, so don't join sessions across it.
  const work = points.filter((point) => point.value !== 0);
  let seen = 0;
  let laterAllocated = points.filter((point) => point.minutes > 0).length;
  const losses = points.map((point, i) => {
    if (point.minutes) laterAllocated--;
    const previous = work[seen - 1];
    if (point.value !== 0) seen++;
    const next = work[seen];
    return {
      lostWeek: point.week, lost: point.value, remainingMinutes: total - point.minutes,
      laterBuilds: points.length - i - 1, laterAllocated, previous, next,
      ...(known && (rides || distances) && { laterKeySessions: work.length - seen }),
      ...(known && point.supportMinutes !== undefined && { remainingSupportMinutes: support - point.supportMinutes }),
      ...(point.value && previous?.value && next?.value ? {
        weeksApart: weeksBetween(previous.week, next.week), rise: next.value - previous.value,
      } : {}),
    };
  });
  return { measure, losses };
}

/** Keep the dated examples bounded independently of the length of the season. */
function lossExamples({ measure, losses }: ReturnType<typeof buildLosses>) {
  type Loss = typeof losses[number];
  let largestRise: Loss | undefined;
  let widestGap: Loss | undefined;
  let leastSupport: Loss | undefined;
  for (const loss of losses) {
    if ((loss.rise ?? 0) > (largestRise?.rise ?? 0)) largestRise = loss;
    if ((loss.weeksApart ?? 0) > (widestGap?.weeksApart ?? 0)) widestGap = loss;
    if ((loss.remainingSupportMinutes ?? Infinity) < (leastSupport?.remainingSupportMinutes ?? Infinity)) leastSupport = loss;
  }
  return { tested: losses.length, measure,
    ...(largestRise && { largestRise }),
    ...(widestGap && widestGap.weeksApart !== largestRise?.weeksApart && { widestGap }),
    ...(!widestGap && { lastBuild: losses.at(-1) }),
    ...(leastSupport && { leastSupport: { lostWeek: leastSupport.lostWeek, remainingMinutes: leastSupport.remainingSupportMinutes } }),
  };
}

/** Counterfactuals over the same dated builds. A race separates windows;
 * absent one, split the available builds in time order, not at a goal horizon.
 * Losing the busiest week and losing the longest ride are distinct scenarios. */
export function buildDistribution(skeleton: Revision["skeleton"], facts: Revision["facts"], intents: readonly PhaseIntent[],
  unavailable: readonly Unavailable[], doses: readonly EventDose[] = []) {
  const { start, events } = facts;
  const end = skeleton.phases?.at(-1)?.endDate;
  const swims = longestSwimByWeek(intents, skeleton.weeks, facts.swimming);
  const races = racedEvents(events).map((event) => mondayOf(event.date)).filter((day) => day >= start).sort();
  const builds = skeleton.weeks.filter((week) => week.weekStart >= start && week.kind === "build" && !week.race && !races.includes(week.weekStart));
  const excluded = new Map(builds.map((week) => {
    const due = decisionsFor(intents, week.weekStart);
    const sports = discretionarySports(due);
    for (const item of due) if (item.metric === "pause") sports.add(item.modality);
    return [week, sports];
  }));
  return plannedEvents(events).flatMap((event) => {
    if (!relevantFrom(event, start) || event.kind === "general") return [];
    const deadline = isOngoingGoal(event) ? undefined : mondayOf(event.date);
    const eligible = builds.filter(({ weekStart }) => (!deadline || weekStart < deadline) && (!event.from || weekStart >= event.from));
    const boundary = races.findLast((day) => (deadline ? day < deadline : day < (eligible.at(-1)?.weekStart ?? start)) && (!event.from || day >= event.from));
    return eventLegs(event).flatMap((modality) => {
      if (facts.externalPrograms?.some((program) => program.modality === modality) ||
        (!facts.externalPrograms && facts.held?.[modality])) return [];
      const weeks = eligible.filter((week) => {
        const until = facts.focusUntil?.[modality];
        const focus = !until || week.weekStart <= until ? facts.focus?.[modality] : undefined;
        return focus !== "pause" && focus !== "maintain" && !fullyUnavailable(unavailable, modality, week.weekStart, end) &&
          !excluded.get(week)!.has(modality);
      });
      if (!weeks.length) return [];
      const earlier = boundary ? weeks.filter(({ weekStart }) => weekStart < boundary) : weeks.slice(0, Math.floor(weeks.length / 2));
      const sum = (rows: typeof weeks) => rows.reduce((total, week) => total + week.minutes[modality], 0);
      const total = sum(weeks);
      const early = sum(earlier);
      const shift = Math.round(total * earlier.length / weeks.length) - early;
      const receiving = shift > 0 ? earlier : weeks.slice(earlier.length);
      const limit = facts.maxWeeklyMinutes;
      const spare = limit === undefined ? null : receiving.reduce((room, week) => room + Math.max(0, limit - week.total), 0);
      const active = weeks.filter((week) => week.minutes[modality] > 0);
      const [peak, fallback] = active.toSorted((a, b) => b.minutes[modality] - a.minutes[modality]);
      const rides = modality === "bike" ? active.flatMap((week) => week.longRide ? [{ ...week, longRide: week.longRide }] : [])
        .sort((a, b) => b.longRide - a.longRide || a.minutes.bike - b.minutes.bike) : [];
      const longest = rides[0];
      const guide = !event.goal ? doses.find((dose) => dose.event === event.date && dose.modality === modality) : undefined;
      const minimum = guide?.minimum.peakWeekMinutes;
      const rideMinimum = guide?.minimum.longestSessionMinutes;
      const dependencies = [];
      if (active.length === 1) dependencies.push("only allocated build");
      if (boundary && earlier.length && !early && total) dependencies.push("all preparation deferred until after the intervening race");
      if (peak && fallback && materialWeekGap(fallback.minutes[modality], peak.minutes[modality])) dependencies.push("peak isolated from other builds");
      if (minimum && peak && peak.minutes[modality] >= minimum && (fallback?.minutes[modality] ?? 0) < minimum) dependencies.push("only build reaching weekly estimate");
      if (longest && rideMinimum && longest.longRide >= rideMinimum && (rides[1]?.longRide ?? 0) < rideMinimum) dependencies.push("only ride reaching duration estimate");
      if (longest && rides.filter((week) => week.longRide === longest.longRide).every((week) => week.minutes.bike === week.longRide)) {
        dependencies.push("no support alongside longest ride");
      }
      return [{
        ...(isOngoingGoal(event) ? { ongoing: eventName(event) } : { event: event.date }), priority: event.priority, modality,
        basis: "projected builds excluding pauses, maintenance, optional and unavailable work; isolation is a comparison convention",
        ...(event.from && { startsOn: event.from }), ...(boundary ? { splitAtRaceWeek: boundary } : { split: "midpoint of available builds" }),
        earlier: { weeks: earlier.length, minutes: early }, later: { weeks: weeks.length - earlier.length, minutes: total - early },
        ...(earlier.length && earlier.length < weeks.length ? { sameTotalEvenSplit: {
          shiftToEarlierMinutes: shift, minimumMinutesDisplacedAtStatedLimit: spare === null ? null : Math.max(0, Math.abs(shift) - spare),
        } } : {}),
        allocatedBuilds: active.length, peakMinutes: peak?.minutes[modality] ?? 0,
        oneBuildLost: lossExamples(buildLosses(weeks, modality, swims)),
        ...(peak && { withoutBusiestBuild: { lostWeek: peak.weekStart, remainingMinutes: total - peak.minutes[modality],
          peakMinutes: fallback?.minutes[modality] ?? 0 } }),
        ...(longest && { longestRide: { week: longest.weekStart, minutes: longest.longRide,
          supportMinutes: longest.minutes.bike - longest.longRide, sameWeekMinutes: longest.minutes,
          longestRemainingIfLost: rides[1]?.longRide ?? null } }),
        ...(guide && { estimate: { basis: guide.basis, peakWeekMinutes: minimum, longestSessionMinutes: rideMinimum } }),
        ...(dependencies.length && { dependencies }),
      }];
    });
  });
}

/** Compare the weeks that will actually be offered, not just the phase objective. */
export function eventPreparation(skeleton: Revision["skeleton"], events: readonly TrainingEvent[], doses: readonly EventDose[], history?: LongHistory | null, detailUntil?: string) {
  return events.flatMap((event) => {
    if (event.priority === "C" || event.kind === "general") return [];
    const weeks = preparationWeeks(skeleton, event);
    if (!weeks.length) return [];
    return eventLegs(event).map((modality) => {
      const builds = weeks.filter((week) => week.kind === "build" && !week.race);
      const rides = modality === "bike" ? builds.flatMap((week) => week.longRide == null || (detailUntil && week.weekStart > detailUntil) ? [] : [{
        weekStart: week.weekStart, longRide: week.longRide, supportMinutes: week.minutes.bike - week.longRide,
      }]) : [];
      const dose = !isOngoingGoal(event) && doses.find((item) => item.event === event.date && item.modality === modality);
      const prior = history?.modalities[modality];
      return {
        event: event.date, ...(isOngoingGoal(event) && { ongoing: true }), modality, basis: "derived from remaining plan",
        buildWeeks: builds.length,
        ...(rides.length ? { rides } : {}),
        firstBuildMinutes: builds[0]?.minutes[modality] ?? null,
        peakBuildMinutes: builds.length ? Math.max(...builds.map((week) => week.minutes[modality])) : null,
        ...(prior && history ? { loggedThrough: history.to, recentWeeklyMinutes: prior.weeklyMinutes.slice(-4), bestFourWeekMeanMinutes: prior.bestFourWeeksInARowMinutes } : {}),
        ...(prior?.loggedReturns ? { loggedReturns: prior.loggedReturns } : {}),
        ...(dose ? { guide: { basis: dose.basis, comparisons: measuresOf(dose, skeleton, event.from) } } : {}),
      };
    });
  });
}

/** The figures of a dose set against the weeks before its event. The plan sets minutes a week and, for riding, the longest ride; it does not set the sessions in a week. */
function measuresOf(dose: EventDose, skeleton: Revision["skeleton"], from?: string): DoseMeasure[] {
  const before = skeleton.weeks.filter((week) => week.weekStart < mondayOf(dose.event) && (!from || week.weekStart >= from));
  const plan: Record<keyof DoseLevel, number | null> = {
    longestSessionMinutes: dose.modality === "bike" ? Math.max(0, ...before.map((week) => week.longRide ?? 0)) : null,
    peakWeekMinutes: Math.max(0, ...before.map((week) => week.minutes[dose.modality])),
    sessionsPerWeek: null,
  };
  return (Object.keys(plan) as (keyof DoseLevel)[]).filter((key) => dose.minimum[key] !== undefined || dose.recommended[key] !== undefined).map((measure) => {
    const [minimum, recommended, reaches] = [dose.minimum[measure], dose.recommended[measure], plan[measure]];
    const status: DoseMeasure["status"] = reaches === null ? "not set by the plan" : minimum !== undefined && reaches < minimum ? "below minimum" : recommended !== undefined && reaches >= recommended ? "meets recommended" : "meets minimum";
    return { measure, ...(minimum !== undefined ? { minimum } : {}), ...(recommended !== undefined ? { recommended } : {}), plan: reaches, status };
  });
}

export function seasonAccount(revision: Pick<Revision, "intents" | "skeleton" | "reconciled" | "facts"> & { doses?: Revision["doses"]; statedWeeklyMinutes?: number }): SeasonAccount {
  const { intents, skeleton, reconciled, facts } = revision;
  const weeks: SeasonAccount["weeks"] = [];
  for (const modality of MODALITIES) {
    const asks = intents.flatMap((intent) => weeklyOf(intent, modality) ?? [intent.targets[modality]]).filter((value): value is number => value != null);
    if (asks.length === 0) continue;
    const asked = Math.max(...asks);
    const peak = skeleton.weeks.reduce((best, week) => (week.minutes[modality] > best.minutes[modality] ? week : best), skeleton.weeks[0]!);
    const reaches = peak.minutes[modality];
    if (asked - reaches < SHORT_BY) continue;
    const held = holdBack(reconciled, (entry) => entry.modality === modality && entry.of === undefined, reaches);
    if (held) weeks.push({ modality, asked, reaches, week: peak.weekStart, because: held });
  }
  const longest = skeleton.weeks.reduce<{ minutes: number; week: string } | undefined>((best, week) => (week.longRide !== undefined && week.longRide > (best?.minutes ?? 0) ? { minutes: week.longRide, week: week.weekStart } : best), undefined);
  const asks = intents.flatMap((intent: PhaseIntent & { keySessions?: { longRide?: readonly (number | null)[] } }) =>
    intent.keySessions?.longRide ?? [intent.longRide ?? null]).filter((value): value is number => value != null);
  const reaches = longest?.minutes ?? 0;
  const asked = asks.length > 0 ? Math.max(...asks) : 0;
  const held = asked - reaches >= SHORT_BY ? holdBack(reconciled, (entry) => entry.of === "long ride", reaches) : undefined;
  const events = facts.events.filter((event) => event.priority !== "C" && event.date >= skeleton.weeks[0]!.weekStart).map((event) => ({
    ...(event.name !== undefined ? { name: event.name } : {}), date: event.date, kind: event.kind, minutes: event.minutes ?? 0, basis: event.minutesBasis ?? ("unknown" as const),
  })).filter((event) => event.minutes > 0);
  const doses = (revision.doses ?? []).filter((dose) => skeleton.weeks.some((week) => week.weekStart < mondayOf(dose.event))).map((dose): DoseAccount => {
    const event = facts.events.find((entry) => entry.date === dose.event);
    // The busiest week of a dose and what is fixed in the rest of the week: the time it takes, whatever else the plan puts in it.
    const fixed = MODALITIES.filter((key) => key !== dose.modality).reduce((sum, key) => sum + (facts.held?.[key] ?? 0), 0);
    const needs = (level: DoseLevel) => (level.peakWeekMinutes !== undefined ? level.peakWeekMinutes + fixed : undefined);
    const [least, best] = [needs(dose.minimum), needs(dose.recommended)];
    const time: DoseTime | undefined = least !== undefined || best !== undefined ? { ...(least !== undefined ? { minimum: least } : {}), ...(best !== undefined ? { recommended: best } : {}), ...(facts.maxWeeklyMinutes !== undefined ? { limit: facts.maxWeeklyMinutes } : {}) } : undefined;
    return { event: { date: dose.event, ...(event?.name !== undefined ? { name: event.name } : {}), kind: event?.kind ?? "general" }, modality: dose.modality, basis: dose.basis, why: dose.why, measures: measuresOf(dose, skeleton, event?.from), ...(time ? { time } : {}), ...(event?.buildTo ? { chosen: event.buildTo } : {}) };
  });
  return { weeks, ...(held ? { longRide: { asked, reaches, week: longest?.week ?? "", because: held } } : {}), longestRide: longest?.minutes ?? null, events, doses };
}

/** The account in the athlete's words, one line each: what the plan peaks at against what was asked, and the length of the events against its longest ride. */
export function describeAccount(account: SeasonAccount): string[] {
  const lines = account.weeks.map((entry) => `${LABEL[entry.modality]} peaks at ${entry.reaches} min a week (week of ${entry.week}). The coach asked for ${entry.asked}: ${BECAUSE[entry.because]}`);
  if (account.longRide) lines.push(`The longest ride is ${account.longRide.reaches} min (week of ${account.longRide.week}). The coach asked for ${account.longRide.asked}: ${BECAUSE[account.longRide.because]}`);
  for (const event of account.events.filter((entry) => entry.kind === "ride")) {
    const label = event.name ?? "The ride";
    const against = account.longestRide === null ? "The plan has no long ride in it." : `The plan's longest ride is ${account.longestRide} min, ${Math.round((account.longestRide / event.minutes) * 100)}% of that.`;
    lines.push(`${label} on ${event.date} is estimated at ${event.minutes} min, ${BASIS[event.basis]}. ${against}`);
  }
  for (const dose of account.doses) {
    const labels = MEASURE_LABEL(dose.modality);
    lines.push(`${dose.event.name ?? dose.event.kind} on ${dose.event.date}, what the coach says it asks in ${LABEL[dose.modality].toLowerCase()} (${DOSE_BASIS[dose.basis]}): ${dose.why}`);
    for (const measure of dose.measures) {
      const unit = measure.measure === "sessionsPerWeek" ? "" : " min";
      const levels = [measure.minimum !== undefined ? `the least ${measure.minimum}${unit}` : undefined, measure.recommended !== undefined ? `recommended ${measure.recommended}${unit}` : undefined].filter(Boolean).join(", ");
      lines.push(`  ${labels[measure.measure]}: ${levels}${measure.plan === null ? "" : `; the plan reaches ${measure.plan}${unit}`} (${STATUS[measure.status]}).`);
    }
    if (dose.chosen) {
      const level = dose.chosen;
      const set = dose.measures.filter((measure) => measure.plan !== null && measure[level] !== undefined);
      const reached = set.filter((measure) => measure.plan! >= measure[level]!);
      const short = set.filter((measure) => measure.plan! < measure[level]!).map((measure) => `${labels[measure.measure].toLowerCase()} ${measure.plan} against ${measure[level]}`);
      const needs = dose.time?.[level];
      const room = needs !== undefined && dose.time?.limit !== undefined && needs > dose.time.limit ? ` It needs ${needs} min a week and your limit is ${dose.time.limit}.` : "";
      lines.push(`  You chose to build towards ${level === "minimum" ? "the least" : "what is recommended"}: the plan reaches it on ${reached.length} of ${set.length} figures it sets${short.length > 0 ? ` (short: ${short.join("; ")})` : ""}.${room}`);
    }
    if (dose.time) {
      const needs = [dose.time.minimum !== undefined ? `the least ${dose.time.minimum}` : undefined, dose.time.recommended !== undefined ? `recommended ${dose.time.recommended}` : undefined].filter(Boolean).join(", ");
      lines.push(`  Time in a week with what is already fixed in it: ${needs} min; ${dose.time.limit !== undefined ? `the limit you gave is ${dose.time.limit} min` : "you have not set a weekly limit"}.`);
    }
  }
  return lines;
}

/**
 * What a revision changed against the one it replaces, from its start on: the busiest week of each modality and the longest ride where they moved, how many of the
 * weeks differ at all, and the weeks that come next. Measured from the two skeletons; it says nothing of why.
 */
export function describeRevision(before: Pick<Revision, "skeleton">, after: Pick<Revision, "skeleton" | "facts">, weeksAhead = 4): string[] {
  const from = after.facts.start;
  const [was, now] = [before, after].map((revision) => revision.skeleton.weeks.filter((week) => week.weekStart >= from));
  const peak = (weeks: typeof was, key: keyof ModalityMinutes) => Math.max(0, ...weeks.map((week) => week.minutes[key]));
  const moved = MODALITIES.filter((key) => peak(was!, key) !== peak(now!, key)).map((key) => `${LABEL[key]} ${peak(was!, key)} to ${peak(now!, key)}`);
  const lines = [moved.length > 0 ? `The busiest week, by modality, before and after: ${moved.join(", ")}.` : "The busiest week of every modality is the same."];
  const [rideWas, rideNow] = [Math.max(0, ...was!.map((week) => week.longRide ?? 0)), Math.max(0, ...now!.map((week) => week.longRide ?? 0))];
  if (rideWas !== rideNow) lines.push(`The longest ride goes from ${rideWas} to ${rideNow} min.`);
  const earlier = new Map(was!.map((week) => [week.weekStart, week]));
  const differing = now!.filter((week) => { const old = earlier.get(week.weekStart); return !old || MODALITIES.some((key) => old.minutes[key] !== week.minutes[key]); });
  lines.push(`${differing.length} of ${now!.length} weeks differ in some modality.`);
  for (const week of now!.slice(0, weeksAhead)) {
    const old = earlier.get(week.weekStart);
    lines.push(`Week of ${week.weekStart} (${week.kind}): ${old ? `${old.total} min before, ${week.total} now` : `${week.total} min`}.`);
  }
  return lines;
}
