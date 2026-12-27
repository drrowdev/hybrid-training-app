import { addDaysToYmd, daysBetweenYmd } from "../dates";
import { liftsOf } from "./block";
import type { StatedRun } from "./intake";
import { unavailableOn, type Unavailable } from "./limits";
import type { GarminModality } from "./garmin-modality";
import { loadKg, movementsOf, readableSlug } from "./layout-detail";
import { isLighterWeek, LIGHTER_BASELINE_WEEKS, LIGHTER_SHARE } from "./lighter-week";
import type { LiftProgress } from "./lift-progress";
import { DAYS, type Day, type Modality } from "./plan-eval";
import { targetsIn } from "./run-checks";
import { intensityOfCardioParts, type CatalogMovement, type CoachPart } from "./session-parts";
import type { WeekLayout } from "./week-layout";
import { DAY_NAME, listOf } from "./week-words";

/**
 * What coaches do, as guidelines for a layout and not rules for it: the coach may lay out a week that departs from one, and a departure is shown to the athlete with the coach's reason, or with none given (DC-K4: a default
 * is overridden and warned of, never silently overruled). Nothing here refuses a layout. Each guideline says what it rests on: `practice` is what named coaches write and agree on, `research` is a study, and `convention` is a
 * figure with no source that is a named default. The numbers are defaults and not facts about the athlete: every one is measured against the athlete's own record, and one that cannot be measured is said to be unknown.
 */
export type GuidelineId = "week-rise" | "long-run" | "lighter-week" | "rest-day" | "sport-frequency" | "quality-sessions" | "heavy-legs" | "leg-spacing" | "falling-lift" | "block-lifts" | "working-sets" | "event-practice" | "strength-continuity" | "run-plan" | "sport-balance";
export type Guideline = { id: GuidelineId; basis: "practice" | "research" | "convention"; rule: string; source: string };

/** A week may come to this multiple of the biggest of the `WEEK_RISE_WEEKS` complete weeks before it. Coaches build about 10% a week; it is read against the athlete's biggest recent week and not their average, which a break pulls down far enough that a return to their usual weeks would read as a rise. Not checked until the record goes back `WEEK_RISE_MIN_RECORD_WEEKS` weeks. */
export const WEEK_RISE_RATIO = 1.1;
export const WEEK_RISE_WEEKS = 8;
export const WEEK_RISE_MIN_RECORD_WEEKS = 4;
/** A run may be this far past the longest run of the last 30 days before it is asked about: the larger of a step in minutes and a share of that run. */
export const LONG_RUN_STEP_MINUTES = 15;
export const LONG_RUN_STEP_SHARE = 0.3;
export const LONG_RUN_DAYS = 30;
/** A lighter week (`lighter-week.ts`) is due after this many weeks in a row without one. */
export const LIGHTER_DUE_WEEKS = 6;
export const MAX_HEAVY_LEG_SESSIONS = 2;
/** A session with at least this many working sets of leg work (squat, hinge, lunge, sled or jump work) is a heavy leg session without a main squat, hinge or Olympic lift in it, such as a station session. A convention with no source. */
export const HEAVY_LEG_SETS = 10;
/** The regions of the body a leg set loads as its main one, as the catalog has them. */
const LEG_REGIONS = new Set(["knee", "adductor_groin", "hamstring_posterior", "foot_ankle_calf"]);
/** A lift whose sets have been falling is held at the heaviest top set of this many of the weeks it was done in, and not raised past it. */
export const FALLING_BASELINE_WEEKS = 3;

export const GUIDELINES: readonly Guideline[] = [
  {
    id: "week-rise", basis: "practice",
    rule: `A week comes to no more than ${WEEK_RISE_RATIO} times the biggest of the last ${WEEK_RISE_WEEKS} weeks.`,
    source: "Friel, Fink, Bernhardt and Maffetone build about 10% a week; the sources do not say which week the 10% is added to, so the biggest recent week is an assumption. Frandsen et al., Br J Sports Med 2025 found no link between weekly jumps and injury in 5,205 runners, so this rests on practice and not on research.",
  },
  {
    id: "long-run", basis: "practice",
    rule: `The longest run is no more than ${LONG_RUN_STEP_MINUTES} min or ${LONG_RUN_STEP_SHARE * 100}% past the longest run of the last ${LONG_RUN_DAYS} days, whichever is more.`,
    source: "Friel adds 15 to 20 min at a time to the long run; Frandsen et al., Br J Sports Med 2025 (5,205 runners): a run more than 10% past the longest of the last 30 days went with more injuries, and one more than double with the most.",
  },
  {
    id: "lighter-week", basis: "practice",
    rule: `A lighter week, at most ${(LIGHTER_SHARE * 100).toFixed(0)}% of the biggest of the ${LIGHTER_BASELINE_WEEKS} weeks before it, comes at least every ${LIGHTER_DUE_WEEKS} weeks.`,
    source: "Friel 2 to 5 weeks, Dixon 3, Fink 4, a consensus of 21 strength coaches 4 to 6 (Bell et al. 2023); they cut 20 to 50%. Trindall (19 Feb 2026) every 3 to 4 weeks, cutting 30 to 40%; Walsh (Roadman Cycling, 2026) cuts 40 to 60%; Moody (TrainingPeaks) goes to 50 to 60% of the week before. The season plans a 25% cut and a week counts from 20% (`lighter-week.ts`).",
  },
  {
    id: "rest-day", basis: "practice",
    rule: "A week has at least one day with no session.",
    source: "Mosley (MyProCoach, 26 Feb 2025): at least one full rest day a week, with active recovery listed apart from it; the IRONMAN 70.3 16-week guide (Newsom, 4 Aug 2026) takes at least one full day off at four sessions a sport; Trindall (19 Feb 2026) makes Monday a rest or recovery day.",
  },
  {
    id: "sport-frequency", basis: "practice",
    rule: "A week has at least the sessions of each sport that its events ask for (brief.training.week.practice.sessions), shared between the events and never added up.",
    source: "Mosley (MyProCoach, 26 Feb 2025): two swims, two rides and two runs a week, and two rides the least for a bike; the IRONMAN 70.3 16-week guide (Newsom, 4 Aug 2026): two of each sport is enough to finish and three the sweet spot; Trindall (19 Feb 2026): 2 to 3 swims, 2 to 3 rides with one long, 3 runs; Onward Physical Therapy's 16-week HYROX plan (11 May 2026) has a station session each week. A sport with too few minutes in the plan for that many sessions is not asked for them.",
  },
  {
    id: "quality-sessions", basis: "practice",
    rule: "A building week has at least the hard sessions of cardio or station work in brief.training.week.practice.quality (a quality run someone else sets counts): 1 in base, 2 from 12 weeks before an event, and 1 short one in a taper. A lighter week owes none.",
    source: "Trindall (19 Feb 2026) puts two quality sessions in a week and Mosley (26 Feb 2025) a bike interval session and a quality run; a research pass gives one hard session for someone new to intensity, two for many recreational athletes and three selectively (JustZone2, 2026). Easy training is most of the week in every source, and none fixes a count for each phase, so the counts are a default.",
  },
  {
    id: "heavy-legs", basis: "practice",
    rule: `At most ${MAX_HEAVY_LEG_SESSIONS} sessions a week with heavy leg work, which is a main squat, hinge or Olympic lift, or ${HEAVY_LEG_SETS} sets of leg work in a strength or station session.`,
    source: "Wendler, Westside, Viada and HWPO keep it to 2 a week; Tactical Barbell to 1 while maintaining. Counting sets of leg work as well as the main lifts is a convention with no source, so that a station session is not read as having none.",
  },
  {
    id: "leg-spacing", basis: "convention",
    rule: "Check heavy legs against hard runs and hard station sessions on the same or adjacent days.",
    source: "No study or published plan reviewed fixes this. It is the Coach's rule for athletes whose runs someone else sets (the day before a run day), kept as a named default, and it is read only where the run is known to be hard: one the layout writes as hard, or a quality run someone else sets.",
  },
  {
    id: "falling-lift", basis: "practice",
    rule: `A main lift whose sets have been falling is not taken above the heaviest top set of the last ${FALLING_BASELINE_WEEKS} weeks it was done in.`,
    source: "Wendler and Tactical Barbell hold a stalled lift and then lower its training max; Nuckols and Tuchscherer do not add to a lift that is going backwards. No study fixes how long a lift is held, so the app's own reading of a falling lift (its weekly estimates against their usual scatter) stands for it.",
  },
  {
    id: "block-lifts", basis: "practice",
    rule: "The main lifts of a block's strength sessions stay the same through the block.",
    source: "Wendler (5/3/1) and Tactical Barbell keep a block's main lifts so that their loads can be compared from week to week; Westside rotates its max-effort lifts every week or two, so this is a default and not a rule.",
  },
  {
    id: "event-practice", basis: "convention",
    rule: "Check eventWork against latest feedback. belowFrequencyGuide is a scheduling estimate, not a quota. Unverified is not missed. For isolatedWeeks consider replacing part of a session with a familiar transition, not adding time. Respect external work and restrictions. If holding, explain why, what to observe and when to reassess. Never assume recovery.",
    source: "Review convention for consecutive easy prescriptions during specific preparation.",
  },
  {
    id: "working-sets", basis: "convention",
    rule: "In a build or return, explain fewer working sets by movement pattern than in most recent lifting weeks. Consider load, reps, effort and competing sessions.",
    source: "Review convention using the athlete's own logged sets, not a minimum dose.",
  },
  {
    id: "strength-continuity", basis: "convention",
    rule: "For targeted lift changes keep other work, order and rests from lastWeek.days[].layout[].parts unless you explain a change. These are prescriptions, not results. Allow time for rests.",
    source: "Compare a targeted strength revision with the athlete’s accepted prescription, not a minute estimate.",
  },
  {
    id: "run-plan", basis: "convention",
    rule: "For Coach runs, explain departures from preferred days or roles. Prepare and finish easily around hard work and recover between hard repeats.",
    source: "Athlete-stated preferences and running session structure from ADR 0093, not a required dose.",
  },
  {
    id: "sport-balance", basis: "convention",
    rule: "Compare swim visits and the actual week with the season and poolStrategy. Restore displaced work, including shorter rides, or explain the priority, trade-off and when to review. Sport estimates are not quotas.",
    source: "Weekly allocation review, not an athlete limit.",
  },
];

export const GUIDELINE_IDS: readonly GuidelineId[] = GUIDELINES.map((guideline) => guideline.id);
export const isGuidelineId = (value: unknown): value is GuidelineId => typeof value === "string" && (GUIDELINE_IDS as readonly string[]).includes(value);

/** The coach's reason for laying out a week that departs from a guideline. */
export type Departure = { guideline: GuidelineId; why: string };
export const MAX_DEPARTURE_CHARS = 500;

/** One session of the athlete's record: the day it was on where they live, its kind and its minutes. */
export type HistorySession = { day: string; modality: GarminModality; minutes: number };

/** What counts as training in a week's load: a walk and what the watch could not name do not. */
const LOADED = new Set<GarminModality>(["run", "bike", "swim", "row", "strength", "hyrox", "class"]);

const minutesIn = (history: readonly HistorySession[], from: string, until: string): number =>
  history.reduce((sum, entry) => (LOADED.has(entry.modality) && entry.minutes > 0 && entry.day >= from && entry.day < until ? sum + entry.minutes : sum), 0);

const weekTotal = (history: readonly HistorySession[], weekStart: string): number => minutesIn(history, weekStart, addDaysToYmd(weekStart, 7));

/** The first day the layout can have a session on: today when the week has begun, else the week's first day. */
const startOf = (weekStart: string, today: string): string => (today > weekStart ? today : weekStart);

/** The totals of the complete weeks before `weekStart`, oldest first. */
function priorWeeks(history: readonly HistorySession[], weekStart: string, count: number): number[] {
  return Array.from({ length: count }, (_, index) => weekTotal(history, addDaysToYmd(weekStart, -7 * (count - index))));
}

/**
 * How many weeks in a row before `weekStart` were not a lighter week. When the record ends before a lighter week is found, the count is what the record shows (at least that many), and is given only once it is enough for a lighter week to be
 * due; before that it is null, since it cannot be said.
 */
export function weeksWithoutLighterBefore(history: readonly HistorySession[], weekStart: string): number | null {
  const first = history.reduce<string | null>((earliest, entry) => (earliest === null || entry.day < earliest ? entry.day : earliest), null);
  if (first === null) return null;
  let count = 0;
  for (let back = 1; back <= LIGHTER_DUE_WEEKS + 6; back++) {
    const start = addDaysToYmd(weekStart, -7 * back);
    if (first > addDaysToYmd(start, -7 * LIGHTER_BASELINE_WEEKS)) return count >= LIGHTER_DUE_WEEKS - 1 ? count : null;
    if (isLighterWeek(weekTotal(history, start), priorWeeks(history, start, LIGHTER_BASELINE_WEEKS))) return count;
    count++;
  }
  return count;
}

/** The longest session of a kind in the `days` before `from`, or null when there is none. */
function longestBefore(history: readonly HistorySession[], modality: GarminModality, from: string, days: number): number | null {
  const since = addDaysToYmd(from, -days);
  const found = history.filter((entry) => entry.modality === modality && entry.minutes > 0 && entry.day >= since && entry.day < from).map((entry) => entry.minutes);
  return found.length > 0 ? Math.max(...found) : null;
}

/** The athlete's own recent record that the guidelines are measured against, for the coach to lay the week out by. */
export type RecentFacts = { weeklyMinutes: number[]; biggestWeekMinutes: number; longestRunMinutes: number | null; weeksWithoutLighter: number | null };

export function recentFacts(history: readonly HistorySession[], weekStart: string, today: string): RecentFacts | null {
  if (history.length === 0) return null;
  const weeks = priorWeeks(history, weekStart, WEEK_RISE_WEEKS).map(Math.round);
  return {
    weeklyMinutes: weeks,
    biggestWeekMinutes: Math.max(...weeks),
    longestRunMinutes: longestBefore(history, "run", startOf(weekStart, today), LONG_RUN_DAYS),
    weeksWithoutLighter: weeksWithoutLighterBefore(history, weekStart),
  };
}

export type Finding = { id: GuidelineId; text: string; /** Set by someone else, so the coach's reason does not apply to it. */ held: boolean };

/** DC-K4: a preferred quality day is not an instruction to push through fatigue. */
export function runPlanChanges(layout: WeekLayout, preferences: readonly StatedRun[], today: string,
  unavailable: readonly Unavailable[], building: boolean, ranToday = false): string[] {
  const changes: string[] = [];
  const runs = DAYS.flatMap((day) => layout.days[day].filter((s) => s.modality === "run" && !s.held)
    .map((session) => ({ day, session })));
  for (const { day, kind } of preferences) {
    const date = addDaysToYmd(layout.weekStart, DAYS.indexOf(day));
    if (date < today || (date === today && ranToday) || unavailableOn(unavailable, "run", date)) continue;
    const onDay = runs.filter((r) => r.day === day);
    if (!onDay.length) changes.push(`There’s no run on your preferred ${DAY_NAME[day]}.`);
    else if (building && kind === "long" && !onDay.some((r) => runs.every((other) => other.session.minutes <= r.session.minutes))) {
      changes.push(`${DAY_NAME[day]} is your preferred long run day, but the longest run is on another day.`);
    } else if (building && kind === "quality" && onDay.every(({ session }) => intensityOfCardioParts(session.parts ?? []) !== "hard")) {
      changes.push(`${DAY_NAME[day]} has no quality intervals or tempo work.`);
    }
  }
  for (const { day, session } of runs) {
    const part = session.parts?.[0];
    if (part?.kind !== "cardio") continue;
    if (ranToday && addDaysToYmd(layout.weekStart, DAYS.indexOf(day)) === today) {
      changes.push("You already logged a run today. This adds another.");
    }
    const targets = targetsIn([session.title, session.note, part.notes, ...part.intervals.map((i) => i.label)].join("\n"));
    if (targets.paces.length || targets.heart.length) {
      changes.push(`${DAY_NAME[day]}’s run includes an unverified ${targets.paces.length && targets.heart.length ? "pace and heart rate" : targets.paces.length ? "pace" : "heart rate"} target. Use effort instead.`);
    }
    if (intensityOfCardioParts([part]) !== "hard") continue;
    const easy = (effort?: string) => effort === "easy" || effort === "recovery";
    if ((!session.brick && !easy(part.intervals[0]?.effort)) || !easy(part.intervals.at(-1)?.effort)) {
      changes.push(`${DAY_NAME[day]}’s hard run is missing an easy start or finish.`);
    }
    if (part.intervals.some((interval, i) => interval.effort === "hard" && part.intervals[i - 1]?.effort === "hard") ||
        ((part.repeats ?? 1) > 1 && part.intervals[0]?.effort === "hard" && part.intervals.at(-1)?.effort === "hard")) {
      changes.push(`${DAY_NAME[day]} has consecutive hard intervals without recovery.`);
    }
  }
  return changes;
}

const round = (value: number): number => Math.round(value);
const kgText = (kg: number): string => String(Math.round(kg * 100) / 100);

/** What the athlete's record holds that a layout is read against: their sessions, the catalog for what a movement is, and the lifts whose sets have been falling with the heaviest top set each was last taken to. */
export type GuidelineInput = {
  history: readonly HistorySession[];
  today: string;
  catalog?: readonly CatalogMovement[];
  fallingLifts?: Readonly<Record<string, number>>;
  /** The main lifts of the block under way, when the week is one of a block that has them: a main lift of the week's strength sessions that is not one of them is a departure. */
  blockLifts?: readonly string[];
  /** A movement's name for the athlete; the slug as words when it is not given. */
  name?: (slug: string) => string;
  /** What the week owes the events it trains for (`practice.ts`): a sport with fewer sessions than it asks, or fewer hard sessions than it asks, is a departure. `heldQualityDays` are the days of the quality runs someone else sets: such a run, when the layout holds it that day and it is not easy, counts as a hard session. */
  practice?: { sessions: Partial<Record<Modality, number>>; quality: number; heldQualityDays?: readonly Day[] };
  /** Whether last week's accepted layout ended on a day with heavy leg work, so that a hard run on Monday is the day after it. Absent when there was no such layout. */
  lastWeekEndedHeavyLegs?: boolean;
};

/**
 * Whether a session's parts are heavy leg work: a main squat, hinge or Olympic lift, or at least `HEAVY_LEG_SETS` working sets of movements whose main region is the leg's. Read from the exercises and their sets, and
 * not from the session's label; it is false for a session with no parts, whose content is not known.
 */
export function hasHeavyLegs(parts: readonly CoachPart[], catalog: readonly CatalogMovement[]): boolean {
  const entry = new Map(catalog.map((movement) => [movement.slug, movement]));
  const setsOf = (sets: number | string | undefined): number => { const count = typeof sets === "number" ? sets : Number.parseInt(String(sets ?? ""), 10); return Number.isFinite(count) && count > 0 ? count : 1; };
  let legSets = 0;
  for (const part of parts) {
    if (part.kind === "cardio") continue;
    const works = part.kind === "movement" ? [{ movement: part, count: setsOf(part.sets) }] : part.movements.map((movement) => ({ movement, count: Math.max(1, part.rounds) }));
    for (const { movement, count } of works) {
      if (movement.role === "warmup") continue;
      const found = entry.get(movement.slug);
      if (!found) continue;
      if (movement.role === "main" && ["squat", "hinge", "olympic"].includes(found.pattern)) return true;
      if (found.primaryRegion !== undefined && LEG_REGIONS.has(found.primaryRegion) && found.pattern !== "drill") legSets += count;
    }
  }
  return legSets >= HEAVY_LEG_SETS;
}

/**
 * The lifts whose sets have been falling (the app's reading of the weekly estimates against the lift's own scatter) and the heaviest top set of each in the last `FALLING_BASELINE_WEEKS` weeks it was done in. Only a lift whose logged weight is
 * the load itself: for one that counts the athlete's body the logged part is the added load and the top set is not what a layout writes, so it is left out.
 */
export function fallingLifts(lifts: readonly Pick<LiftProgress, "slug" | "frame" | "reading" | "weeks">[]): Record<string, number> {
  return Object.fromEntries(
    lifts.filter((lift) => lift.frame === "external" && lift.reading === "falling" && lift.weeks.length > 0)
      .map((lift) => [lift.slug, Math.max(...lift.weeks.slice(-FALLING_BASELINE_WEEKS).map((week) => week.topSet.kg))]),
  );
}

/**
 * Where a layout departs from the guidelines, measured against the athlete's own record. Each finding is a sentence a coach would say: the athlete's own figures, and the rule of thumb it is held to as the coach's own default, with no source claimed for it. It says nothing of what the athlete should do. The days of the week that have gone by are
 * counted from the record, since the layout holds none of them. A guideline whose measure is not in the record finds nothing, so a layout is not read against a record that does not exist.
 */
export function guidelineFindings(layout: WeekLayout, input: GuidelineInput): Finding[] {
  return [...restDayFindings(layout, input), ...practiceFindings(layout, input), ...historyFindings(layout, input), ...legSpacingFindings(layout, input), ...fallingLiftFindings(layout, input), ...blockLiftFindings(layout, input)];
}

const SPORT_WORD: Partial<Record<Modality, readonly [string, string]>> = { bike: ["ride", "rides"], swim: ["swim", "swims"], run: ["run", "runs"], hyrox: ["station session", "station sessions"] };
const sportCount = (modality: Modality, count: number): string => `${count} ${SPORT_WORD[modality]?.[count === 1 ? 0 : 1] ?? modality}`;
/** The kinds of session that are a hard one of cardio or station work when the coach says they are hard. */
const QUALITY_KINDS = new Set<Modality>(["bike", "swim", "run", "hyrox"]);

/**
 * A sport with fewer sessions than the events ask, and a week with fewer hard sessions than they ask. The sessions of the days gone by are counted from the record; the hard ones only for a week that has not begun, since the record holds no
 * hardness. A session someone else sets counts as a session, and the run they set as a quality run as a hard one.
 */
function practiceFindings(layout: WeekLayout, input: GuidelineInput): Finding[] {
  const { practice } = input;
  if (!practice) return [];
  const out: Finding[] = [];
  const sessions = DAYS.flatMap((day) => layout.days[day]);
  const recorded = (modality: Modality): number => input.history.filter((entry) => (entry.modality as string) === modality && entry.minutes > 0 && entry.day >= layout.weekStart && entry.day <= input.today).length;
  const short = (Object.entries(practice.sessions) as [Modality, number][])
    .map(([modality, least]) => ({ modality, least, have: sessions.filter((session) => session.modality === modality).length + recorded(modality) }))
    .filter((entry) => entry.have < entry.least);
  if (short.length > 0) out.push({ id: "sport-frequency", held: false, text: `This week has ${listOf(short.map((entry) => sportCount(entry.modality, entry.have)))}. I usually give at least ${listOf(short.map((entry) => sportCount(entry.modality, entry.least)))}.` });
  if (practice.quality > 0 && input.today <= layout.weekStart) {
    const heldQuality = (practice.heldQualityDays ?? []).filter((day) => layout.days[day].some((session) => session.modality === "run" && session.held === true && session.intensity !== "easy")).length;
    const hard = sessions.filter((session) => QUALITY_KINDS.has(session.modality) && session.intensity === "hard" && !(session.held === true && session.modality === "run")).length + heldQuality;
    if (hard < practice.quality) out.push({ id: "quality-sessions", held: false, text: `This week has ${hard === 0 ? "no" : hard} hard ${hard === 1 ? "session" : "sessions"} of cardio or station work. I usually give at least ${practice.quality}.` });
  }
  return out;
}

/**
 * A week with a session on every day. A day gone by has one when the record shows a session on it, and a day to come when the layout does; it is the athlete's record that is read, so a week with no record leaves its days gone by as days off.
 * The finding is held when someone else's sessions or the record fill every day, so that nothing the coach laid out takes the day off.
 */
function restDayFindings(layout: WeekLayout, input: GuidelineInput): Finding[] {
  const from = startOf(layout.weekStart, input.today);
  const days = DAYS.map((day, index) => ({ day, date: addDaysToYmd(layout.weekStart, index) }));
  const recorded = (date: string): boolean => input.history.some((entry) => entry.day === date && LOADED.has(entry.modality) && entry.minutes > 0);
  if (!days.every(({ day, date }) => (date <= input.today && recorded(date)) || (date >= from && layout.days[day].length > 0))) return [];
  const held = days.every(({ day, date }) => (date <= input.today && recorded(date)) || layout.days[day].some((session) => session.held === true));
  return [{ id: "rest-day", held, text: "Every day this week has a session, so there's no day off. I usually leave at least one." }];
}

/** The main lifts of a layout that are not among those of the block under way: one finding for all of them, with the block's lifts. */
function blockLiftFindings(layout: WeekLayout, input: GuidelineInput): Finding[] {
  const { blockLifts } = input;
  if (!blockLifts || blockLifts.length === 0) return [];
  const outside = liftsOf(layout).filter((slug) => !blockLifts.includes(slug));
  if (outside.length === 0) return [];
  const name = (slug: string): string => input.name?.(slug) ?? readableSlug(slug);
  const one = outside.length === 1;
  return [{ id: "block-lifts", held: false, text: `${listOf(outside.map(name))} ${one ? "is a main lift" : "are main lifts"} this week, but ${one ? "isn't" : "aren't"} among this block's main lifts (${listOf(blockLifts.map(name))}). I usually keep a block's main lifts the same, so you can compare week to week.` }];
}

/** The main lifts of a layout that go above what a lift whose sets have been falling was last taken to: one finding for all of them, each with both loads. */
function fallingLiftFindings(layout: WeekLayout, input: GuidelineInput): Finding[] {
  const { fallingLifts: falling } = input;
  if (!falling) return [];
  const heaviest = new Map<string, number>();
  for (const day of DAYS) {
    for (const session of layout.days[day]) {
      for (const movement of movementsOf(session.parts ?? [])) {
        const kg = movement.role === "main" ? loadKg(movement.load) : null;
        if (kg !== null && kg > (heaviest.get(movement.slug) ?? 0)) heaviest.set(movement.slug, kg);
      }
    }
  }
  const lines: string[] = [];
  for (const [slug, kg] of heaviest) {
    const was = Object.prototype.hasOwnProperty.call(falling, slug) ? falling[slug] : undefined;
    if (was !== undefined && kg > was) lines.push(`${input.name?.(slug) ?? readableSlug(slug)} is at ${kgText(kg)} kg this week, above the ${kgText(was)} kg you last worked up to, and your numbers on it have been dropping.`);
  }
  return lines.length === 0 ? [] : [{ id: "falling-lift", held: false, text: `${lines.join(" ")} I usually hold a lift where it is while it's dropping.` }];
}

export function weekComparison(layout: WeekLayout, history: readonly HistorySession[], today: string) {
  if (!history.length) return null;
  const laid = Object.values(layout.days).flat().reduce((sum, session) => session.modality === "mobility" ? sum : sum + session.minutes, 0);
  const total = minutesIn(history, layout.weekStart, addDaysToYmd(today, 1)) + laid;
  const before = priorWeeks(history, layout.weekStart, WEEK_RISE_WEEKS);
  const biggest = Math.max(...before);
  const first = history.reduce((earliest, entry) => (entry.day < earliest ? entry.day : earliest), history[0]!.day);
  const rise = laid > 0 && first <= addDaysToYmd(layout.weekStart, -7 * WEEK_RISE_MIN_RECORD_WEEKS) &&
    total > WEEK_RISE_RATIO * biggest;
  return { total, biggest, before, rise };
}

function historyFindings(layout: WeekLayout, input: GuidelineInput): Finding[] {
  const { history, today } = input;
  const comparison = weekComparison(layout, history, today);
  if (!comparison) return [];
  const out: Finding[] = [];
  const from = startOf(layout.weekStart, today);
  const sessions = DAYS.flatMap((day, index) => layout.days[day].map((session) => ({ day, date: addDaysToYmd(layout.weekStart, index), session })));
  const { total, biggest, before, rise } = comparison;
  if (rise) {
    if (biggest <= 0) out.push({ id: "week-rise", held: false, text: `This week is ${round(total)} minutes, and there's nothing logged in the last ${WEEK_RISE_WEEKS} weeks to compare it with.` });
    else out.push({ id: "week-rise", held: false, text: `This week is ${round(total)} minutes, ${round((total / biggest - 1) * 100)}% more than your biggest of the last ${WEEK_RISE_WEEKS} weeks (${round(biggest)}). I usually stay within ${round((WEEK_RISE_RATIO - 1) * 100)}% of that.` });
  }

  const runs = sessions.filter(({ session }) => session.modality === "run").sort((a, b) => (a.date < b.date ? -1 : 1));
  const flagged: { minutes: number; held: boolean; text: string }[] = [];
  runs.forEach(({ session, date }, index) => {
    const earlier = runs.slice(0, index).filter((run) => daysBetweenYmd(run.date, date) <= LONG_RUN_DAYS).map((run) => run.session.minutes);
    const recorded = longestBefore(history, "run", date <= from ? from : date, LONG_RUN_DAYS);
    const prior = Math.max(recorded ?? 0, ...earlier);
    const held = session.held === true;
    if (prior <= 0) flagged.push({ minutes: session.minutes, held, text: `${held ? `The run set elsewhere this week is ${session.minutes} minutes` : `You have a ${session.minutes}-minute run this week`}, and there's no run logged in the last ${LONG_RUN_DAYS} days to compare it with.` });
    else if (session.minutes > prior + Math.max(LONG_RUN_STEP_MINUTES, LONG_RUN_STEP_SHARE * prior)) {
      const longest = `Your longest run in the last ${LONG_RUN_DAYS} days is ${round(prior)} minutes, and ${held ? `the run set elsewhere this week is ${session.minutes} minutes` : `you have a ${session.minutes}-minute run this week`}.`;
      flagged.push({ minutes: session.minutes, held, text: held ? longest : `${longest} I usually go no further than ${round(prior + Math.max(LONG_RUN_STEP_MINUTES, LONG_RUN_STEP_SHARE * prior))}.` });
    }
  });
  if (flagged.length > 0) {
    const worst = flagged.reduce((a, b) => (b.minutes > a.minutes ? b : a));
    out.push({ id: "long-run", held: worst.held, text: worst.text });
  }

  const streak = weeksWithoutLighterBefore(history, layout.weekStart);
  if (streak !== null && streak + 1 >= LIGHTER_DUE_WEEKS && !isLighterWeek(total, before)) {
    out.push({ id: "lighter-week", held: false, text: `That's ${streak + 1} weeks in a row without a week at least ${round((1 - LIGHTER_SHARE) * 100)}% lighter than the ones before it, counting this week. I usually plan one at least every ${LIGHTER_DUE_WEEKS} weeks.` });
  }

  if (input.catalog) {
    const catalog = input.catalog;
    const days = sessions.filter(({ session }) => (session.modality === "strength" || session.modality === "hyrox") && session.parts !== undefined && hasHeavyLegs(session.parts, catalog)).map(({ day }) => day);
    if (days.length > MAX_HEAVY_LEG_SESSIONS) out.push({ id: "heavy-legs", held: false, text: `${days.length} sessions this week have heavy leg work (a main squat, hinge or Olympic lift, or ${HEAVY_LEG_SETS} sets of leg work), on ${listOf([...new Set(days)].map((day) => DAY_NAME[day]))}. I usually keep it to ${MAX_HEAVY_LEG_SESSIONS}.` });
  }
  return out;
}

/** A hard run on a day of the layout: one it writes as hard, or a quality run someone else sets that is not easy. */
const hardRunOn = (layout: WeekLayout, day: Day, input: GuidelineInput): boolean =>
  layout.days[day].some((session) => session.modality === "run" && (session.intensity === "hard" || (session.held === true && session.intensity !== "easy" && (input.practice?.heldQualityDays ?? []).includes(day))));

/**
 * Heavy leg work on the day before a hard run, including on Monday after a Sunday that closed last week with it, and on the day of one, where nothing says which comes first. Read from the exercises of the sessions that have them: a
 * session with none is not known to be heavy, and a run is read as hard only where the layout says so or the athlete called it a quality run.
 */
function legSpacingFindings(layout: WeekLayout, input: GuidelineInput): Finding[] {
  const catalog = input.catalog;
  if (!catalog) return [];
  const heavy = (day: Day): boolean => layout.days[day].some((session) => (session.modality === "strength" || session.modality === "hyrox") && session.parts !== undefined && hasHeavyLegs(session.parts, catalog));
  const lifting = (d: Day) => layout.days[d].some((s) => s.modality === "strength" && s.parts && hasHeavyLegs(s.parts, catalog));
  const stations = (d: Day) => layout.days[d].some((s) => s.modality === "hyrox" && s.intensity === "hard" && s.parts && hasHeavyLegs(s.parts, catalog));
  const lines: string[] = [];
  DAYS.forEach((day, index) => {
    const next = DAYS[index + 1];
    if (heavy(day) && hardRunOn(layout, day, input)) lines.push(`${DAY_NAME[day]} has heavy leg work and a hard run, and nothing says which comes first.`);
    if (next !== undefined && heavy(day) && hardRunOn(layout, next, input)) lines.push(`${DAY_NAME[day]}'s heavy leg work is the day before ${DAY_NAME[next]}'s hard run.`);
    if (next && hardRunOn(layout, day, input) && heavy(next)) lines.push(`${DAY_NAME[next]}'s heavy leg work follows ${DAY_NAME[day]}'s hard run.`);
    if (lifting(day) && stations(day)) lines.push(`${DAY_NAME[day]} combines heavy lifting and hard leg stations.`);
    if (next && ((lifting(day) && stations(next)) || (stations(day) && lifting(next)))) {
      lines.push(`${DAY_NAME[day]} and ${DAY_NAME[next]} put heavy lifting and hard leg stations back to back.`);
    }
  });
  if (input.lastWeekEndedHeavyLegs === true && hardRunOn(layout, "Mon", input)) lines.push("Sunday's heavy leg work, which closed last week, is the day before Monday's hard run.");
  return lines.length === 0 ? [] : [{ id: "leg-spacing", held: false, text: lines.join(" ") }];
}

/** A finding as the athlete is shown it: the sentence and, unless someone else sets the session, the coach's reason for the departure when it gave one. A departure with no reason is shown without one. */
export function findingLine(finding: Finding, departures: readonly Departure[]): string {
  if (finding.held) return finding.text;
  const reason = departures.find((entry) => entry.guideline === finding.id)?.why;
  return reason ? `${finding.text} My reason: ${reason}` : finding.text;
}

/** The guidelines as the coach is told them: one line each, with the id its departure is given under. */
export const guidelineLines = (): string[] => GUIDELINES.map((guideline) => `${guideline.id}: ${guideline.rule}`);
