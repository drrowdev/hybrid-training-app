import { daysBetweenYmd } from "../dates";
import type { Revision } from "./accepted-roadmap";
import { decisionsFor, discretionarySports } from "./coach-decisions";
import { eventBrief, eventLegs, isOngoingGoal, type TrainingEvent } from "./events";
import type { LivedAccount } from "./lived-vs-roadmap";
import type { LoadWeek } from "./load-fusion";
import { MODALITIES, type ModalityMinutes } from "./progression-eval";
import { RISE_EVIDENCE } from "./rise";
import { BUDGET_FAIL, BUDGET_FAIL_FLOOR_MINUTES, datedWeeksByModality } from "./skeleton-plan";

/** How many of the coming events the note is told about. */
export const EVENTS_SHOWN = 3;
/** An event is soon when it is within four weeks of the day the note is written. */
export const EVENT_SOON_DAYS = 28;

// A comparison convention for elapsed time only, never a completion or safety test.
export const WEEK_SLACK = 0.1;
export const nearOrAboveTime = (logged: number, planned: number) => planned > 0 && logged >= planned * (1 - WEEK_SLACK);

/** What the cited studies say of a week's size, in words the coach can pass on with the limits that go with them. */
export const LOAD_BASIS = `Within ${RISE_EVIDENCE.acuteChronic.low} to ${RISE_EVIDENCE.acuteChronic.ratio} times the mean of the last four weeks, itself included, is where a pooled analysis of team-sport cohorts found the fewest injuries. ${RISE_EVIDENCE.acuteChronic.limits}`;
export const RISE_BASIS = `The one study of rises is of novice runners: more than ${Math.round((RISE_EVIDENCE.rail - 1) * 100)}% on weekly distance over two weeks went with more distance-related injuries. ${RISE_EVIDENCE.limits} For any other modality a rise that large is a flag and not a finding.`;

type Row = ModalityMinutes;
const total = (minutes: Partial<Row>) => MODALITIES.reduce((sum, key) => sum + (minutes[key] ?? 0), 0);
const pct = (ratio: number) => Math.round((ratio - 1) * 100);

export type ModalityRead = {
  modality: keyof Row;
  optional?: true;
  did: number;
  planned: number;
  /** Signed share of the plan, 42 for 42% above; null when nothing was planned. */
  vsPlanPct: number | null;
  /** The week before it, the larger of the two before, and the rise on that. Null when the record does not reach back that far. */
  before: number | null;
  largerOfTwoBefore: number | null;
  vsLargerOfTwoBeforePct: number | null;
};

export type WeekRead = {
  /** The latest complete week gone by, which this reads. */
  weekStart: string;
  load: {
    did: number;
    planned: number;
    optionalMinutes?: number;
    vsPlanPct: number | null;
    /** The week against the mean of the four weeks ending with it, as the cited studies take it; null when the record holds fewer. The position is read from the ratio as it is given, to two decimals. */
    vsFourWeeks: { mean: number; ratio: number; position: "below" | "within" | "above" } | null;
    /** The week against the larger of the two weeks before it, and the rise a cited study supports. */
    vsLargerOfTwoBefore: { larger: number; risePct: number; limitPct: number } | null;
  };
  modalities: ModalityRead[];
  /** The modalities far from their plan, the biggest first; `forNextEvent` marks the one the nearest event is done in, which an event of no particular kind has none of. */
  gaps: { modality: keyof Row; did: number; planned: number; direction: "under" | "over"; forNextEvent: boolean }[];
  /** The coming events, with the days to each and what the work an event is done in came to that week. An event of no particular kind (`general`) has no work of its own: the planner treats it as HYROX work, which is an assumption and not something to tell the athlete. */
  events: { name?: string; date: string; kind: string; course?: ReturnType<typeof eventBrief>["course"]; priority: string; daysAway: number; soon: boolean; modality: keyof Row | null; /** The kinds of training a race is done in, when it is done in more than one. `did` and `planned` are then the sum of them. */ legs?: (keyof Row)[]; did: number | null; planned: number | null }[];
  /** The first week the plan holds, against what it held before the carry-forward and against the week gone by. */
  nextWeek: { weekStart: string; total: number; before: number | null; vsWeekGoneByPct: number | null } | null;
  basis: { load: string; rise: string };
};

/** A week is far from its plan by the share and the minutes the plan's own checks call a failure. */
export const materialWeekGap = (did: number, planned: number) => Math.abs(did - planned) > planned * BUDGET_FAIL && Math.abs(did - planned) > BUDGET_FAIL_FLOOR_MINUTES;

/** The kinds of work an event is done in, when the athlete said what kind it is: none for an event of no particular kind. */
const workOf = (event: TrainingEvent): (keyof Row)[] => (event.kind === "general" ? [] : [...eventLegs(event)]);

/**
 * What the latest complete week was, worked out from the record and the roadmap and not left to the coach to add up: how big it was against the plan and against the athlete's own recent
 * weeks, which modalities were far from their plan, how far off the events are and what the work each is done in came to, and what the first planned week asks. Measured unless it says
 * otherwise; the ratios are derived, and the range they are read against is cited with its limits.
 */
export function weekRead(input: { lived: LivedAccount; history: readonly LoadWeek[]; events: readonly TrainingEvent[]; before: Pick<Revision, "skeleton"> & Partial<Pick<Revision, "intents">>; head: Pick<Revision, "skeleton">; asOf: string }): WeekRead | null {
  const last = input.lived.weeks.at(-1);
  if (!last) return null;
  const record = datedWeeksByModality(input.history, input.asOf);
  const at = record.findIndex((week) => week.weekStart === last.weekStart);
  const totals = record.map((week) => total(week.minutes));
  const did = last.livedTotal;
  const earlier = (count: number): number[] => (at < 0 ? [] : totals.slice(Math.max(0, at - count), at));

  const lastTwo = earlier(2);
  const larger = lastTwo.length === 2 ? Math.max(...lastTwo) : null;
  const threeBefore = earlier(3);
  const mean = threeBefore.length === 3 ? (threeBefore.reduce((sum, value) => sum + value, 0) + did) / 4 : null;
  // Given to two decimals, and read at the figure given: 1.3 is within the range and is never told as past it.
  const ratio = mean !== null && mean > 0 ? Math.round((did / mean) * 100) / 100 : null;
  const { low, ratio: high } = RISE_EVIDENCE.acuteChronic;

  const discretionary = discretionarySports(decisionsFor(input.before.intents ?? [], last.weekStart));
  const modalities = MODALITIES.flatMap((modality): ModalityRead[] => {
    const planned = last.planned[modality];
    const done = last.lived[modality];
    if (planned === 0 && done === 0) return [];
    const prior = at < 0 ? [] : record.slice(Math.max(0, at - 2), at).map((week) => week.minutes[modality]);
    const biggest = prior.length === 2 ? Math.max(...prior) : null;
    return [{
      modality, did: done, planned, ...(discretionary.has(modality) ? { optional: true as const } : {}),
      vsPlanPct: planned > 0 && !discretionary.has(modality) ? pct(done / planned) : null,
      before: at > 0 ? record[at - 1]!.minutes[modality] : null, largerOfTwoBefore: biggest, vsLargerOfTwoBeforePct: biggest !== null && biggest > 0 ? pct(done / biggest) : null,
    }];
  });

  const upcoming = input.events.filter((event) => !isOngoingGoal(event) && event.date >= input.asOf).sort((a, b) => a.date.localeCompare(b.date));
  const nearest = upcoming.find((event) => event.priority !== "C") ?? upcoming[0];
  const nextWork = nearest ? workOf(nearest) : [];
  const gaps = modalities
    .filter((entry) => (!entry.optional || entry.did > entry.planned) && materialWeekGap(entry.did, entry.planned))
    .sort((a, b) => Math.abs(b.did - b.planned) - Math.abs(a.did - a.planned))
    .map((entry) => ({ modality: entry.modality, did: entry.did, planned: entry.planned, direction: entry.did < entry.planned ? ("under" as const) : ("over" as const), forNextEvent: nextWork.includes(entry.modality) }));

  const optionalMinutes = [...discretionary].reduce((sum, sport) => sum + last.planned[sport], 0);
  return {
    weekStart: last.weekStart,
    load: {
      did, planned: last.plannedTotal, ...(optionalMinutes ? { optionalMinutes } : {}),
      vsPlanPct: last.plannedTotal > 0 && !optionalMinutes ? pct(did / last.plannedTotal) : null,
      vsFourWeeks: mean !== null && ratio !== null ? { mean: Math.round(mean), ratio, position: ratio < low ? "below" : ratio > high ? "above" : "within" } : null,
      vsLargerOfTwoBefore: larger !== null && larger > 0 ? { larger, risePct: pct(did / larger), limitPct: pct(RISE_EVIDENCE.rail) } : null,
    },
    modalities,
    gaps,
    events: upcoming.slice(0, EVENTS_SHOWN).map((event) => {
      const work = workOf(event);
      const daysAway = daysBetweenYmd(input.asOf, event.date);
      return {
        ...(event.name !== undefined ? { name: event.name } : {}), date: event.date, kind: event.kind, ...eventBrief(event), priority: event.priority, daysAway, soon: daysAway <= EVENT_SOON_DAYS,
        modality: work.length === 1 ? work[0]! : null,
        did: work.length > 0 ? work.reduce((sum, key) => sum + last.lived[key], 0) : null, planned: work.length > 0 ? work.reduce((sum, key) => sum + last.planned[key], 0) : null,
      };
    }),
    nextWeek: nextWeekOf(input.before, input.head, did),
    basis: { load: LOAD_BASIS, rise: RISE_BASIS },
  };
}

const nextWeekOf = (before: Pick<Revision, "skeleton">, head: Pick<Revision, "skeleton">, did: number): WeekRead["nextWeek"] => {
  const first = head.skeleton.weeks?.[0];
  if (!first) return null;
  const was = before.skeleton.weeks?.find((week) => week.weekStart === first.weekStart);
  return { weekStart: first.weekStart, total: first.total, before: was ? was.total : null, vsWeekGoneByPct: did > 0 ? pct(first.total / did) : null };
};
