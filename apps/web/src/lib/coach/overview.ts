import { addDaysToYmd, mondayOfYmd } from "../dates";
import type { GarminHealth } from "./garmin-health";
import { doneDetailOf } from "./done-detail";
import type { FusedSource } from "./load-fusion";
import { PLANNED, type UsualDays, type UsualSessions } from "./layout-lived";
import { DAYS, type Day } from "./plan-eval";
import type { SkeletonWeek } from "./progression-skeleton";
import { SPORTS, SPORT_LABEL, type SportKey } from "./overview-sports";
import { BUDGET_FAIL, BUDGET_FAIL_FLOOR_MINUTES } from "./skeleton-plan";
import type { WeekLayout } from "./week-layout";
import { acceptedLayoutOf, type KeptLayout } from "./week-layout";

/**
 * What the athlete did against the plan, week by week, as the Coach view shows it: counted from their record (the app and the watch together) and set against the plan the coach holds. Pure; the page reads the record and
 * the plan and this says what they come to. Sessions are counted, and not minutes, since a session runs as long as its rests: minutes are used only to say whether a sport is behind, by the same bounds the plan's own checks use.
 */

type DayLabel = (ymd: string) => string;
type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const rowsOf = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRow) : []);
const text = (row: Row, key: string) => (typeof row[key] === "string" ? (row[key] as string) : null);

/** The sports the view shows. Mobility is not among them: the plan holds it as minutes of classes and walks the athlete does, and programs no session of it. */
export { SPORTS, SPORT_LABEL, type SportKey };
const lower = (sport: SportKey): string => (sport === "hyrox" ? "HYROX" : SPORT_LABEL[sport].toLowerCase());
const isSport = (value: string | undefined): value is SportKey => value !== undefined && (SPORTS as readonly string[]).includes(value);

/** What a trend counts for a sport: the sets logged for lifting, the distance for the cardio sports, and sessions for HYROX, whose distance is not one number. */
export const TREND_UNIT: Record<SportKey, "sets" | "km" | "sessions"> = { strength: "sets", swim: "km", run: "km", hyrox: "sessions", bike: "km" };
export const TREND_CAPTION: Record<SportKey, string> = { strength: "Sets a week", swim: "Kilometres a week", run: "Kilometres a week", hyrox: "Sessions a week", bike: "Kilometres a week" };

/** The shortest stretch of movement the record counts as a session: a watch logs a few minutes of walking about as an activity. The same bound `usualSessionsOf` counts by. */
export const COUNTED_MINUTES = 5;
/** How many weeks the matrix and the trends show, the current one included. */
export const TREND_WEEKS = 8;
/** How many full weeks a sport's standing is read over, and how many of them must be short for it to be behind: a named default, not a measurement. */
export const STANDING_WEEKS = 3;
export const BEHIND_SHORT_WEEKS = 2;
/** A sport's amount a week has changed when its last full week is this many times its first, or this share of it: a named default. */
export const CHANGE_RATIO = 1.5;
/** The fewest full weeks with an amount in them that a change is read over. */
export const CHANGE_MIN_WEEKS = 4;
/** A kind of session is usual on a weekday when it was done there in at least this share of the weeks read: a named default. */
export const USUAL_SHARE = 0.5;
/** The most things the view says stand out. */
export const STANDOUTS_MAX = 4;

/* ─────────── what the record covers ─────────── */

/**
 * The last day the athlete's record reaches, from how the Garmin sync stands: a sync that succeeded reaches the day it ran; one that failed reaches the day the watch's activities were last stored, and none was stored is not an end
 * but the lack of one (null). With no watch sync at all, the app's own log is the record and it reaches today.
 */
export function recordEndsOf(health: GarminHealth | null, today: string): string | null {
  if (health === null) return today;
  if (health.status === "ok") return health.triedOn ?? today;
  return health.savedOn;
}

export type WeekCoverage = "full" | "partial" | "none";

/** Whether the record covers a week: every day of it up to today, some of them, or none. */
export function coverageOf(weekStart: string, today: string, recordEnds: string | null): WeekCoverage {
  if (recordEnds === null) return "none";
  const through = addDaysToYmd(weekStart, 6) < today ? addDaysToYmd(weekStart, 6) : today;
  if (recordEnds >= through) return "full";
  return recordEnds >= weekStart ? "partial" : "none";
}

/* ─────────── a week, counted ─────────── */

export type SportWeek = {
  /** Sessions in the record. Meaningless when the week's coverage is none. */
  sessions: number;
  /** Minutes in the record, for saying whether the sport is behind; never shown. */
  minutes: number;
  /** Sets (lifting) or kilometres (swimming, running, riding) in the record; null where the record holds none of it, and for HYROX. */
  amount: number | null;
  /** The sessions the plan has: from the week's layout when the athlete accepted one, else the plan's minutes over the length of the athlete's usual session of that sport. Null when neither is known. */
  planned: number | null;
  /** The minutes the plan has for the sport that week. Null when the plan holds no such week. */
  plannedMinutes: number | null;
};
export type WeekFacts = { weekStart: string; coverage: WeekCoverage; current: boolean; sports: Record<SportKey, SportWeek> };

export type PlanInput = {
  skeleton: readonly Pick<SkeletonWeek, "weekStart" | "minutes">[];
  /** The week layouts the athlete has been offered, oldest first. */
  layouts: readonly KeptLayout[];
  usual: UsualSessions | null;
  /** The week the athlete is in: a layout still open for it counts as the plan for it. */
  currentWeek: string;
};

/** The layout a week is held to: the one the athlete accepted; for the week they are in, the newest still open when none was accepted. */
export function layoutOfWeek(layouts: readonly KeptLayout[], weekStart: string, currentWeek: string): WeekLayout | null {
  const accepted = acceptedLayoutOf(layouts, weekStart);
  if (accepted) return accepted.layout;
  return weekStart === currentWeek ? layouts.filter((entry) => entry.weekStart === weekStart && entry.status === "pending").at(-1)?.layout ?? null : null;
}

const sessionsInLayout = (layout: WeekLayout, sport: SportKey): number => DAYS.reduce((sum, day) => sum + layout.days[day].filter((session) => session.modality === sport).length, 0);

/** What the plan has for a sport in a week: sessions and minutes. */
export function plannedFor(sport: SportKey, weekStart: string, plan: PlanInput): { sessions: number | null; minutes: number | null } {
  const week = plan.skeleton.find((entry) => entry.weekStart === weekStart);
  const minutes = week ? week.minutes[sport] : null;
  const layout = layoutOfWeek(plan.layouts, weekStart, plan.currentWeek);
  if (layout) return { sessions: sessionsInLayout(layout, sport), minutes };
  if (minutes === null) return { sessions: null, minutes };
  if (minutes <= 0) return { sessions: 0, minutes };
  const usual = plan.usual?.kinds[sport]?.minutes;
  return { sessions: usual && usual > 0 ? Math.max(1, Math.round(minutes / usual)) : null, minutes };
}

/** The sets the app holds of each session, warm-up and skipped sets left out: the same sets `done-detail` counts. */
function workingSetsBySession(raw: Row): Map<string, number> {
  const counts = new Map<string, number>();
  for (const set of rowsOf(raw["set_logs"])) {
    const id = text(set, "session_id");
    if (!id || set["skipped"] === true || set["set_kind"] === "warmup") continue;
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

type Tally = { sessions: number; minutes: number; sets: number; setsSeen: boolean; metres: number; metresSeen: boolean };
const emptyTally = (): Tally => ({ sessions: 0, minutes: 0, sets: 0, setsSeen: false, metres: 0, metresSeen: false });

/** Each of the weeks as counted from the record: sessions, the amount of each sport, and what the plan had. `weeks` are the Mondays asked for, oldest first. */
export function weekFacts(input: { raw: Row; sessions: readonly FusedSource[]; weeks: readonly string[]; today: string; recordEnds: string | null; plan: PlanInput }): WeekFacts[] {
  const setCounts = workingSetsBySession(input.raw);
  const tallies = new Map<string, Record<SportKey, Tally>>(input.weeks.map((week) => [week, Object.fromEntries(SPORTS.map((sport) => [sport, emptyTally()])) as Record<SportKey, Tally>]));
  for (const session of input.sessions) {
    const kind = PLANNED[session.modality];
    if (!isSport(kind) || !(session.minutes >= COUNTED_MINUTES)) continue;
    const tally = tallies.get(mondayOfYmd(session.day))?.[kind];
    if (!tally) continue;
    tally.sessions++;
    tally.minutes += session.minutes;
    if (kind === "strength") {
      const id = session.session ? text(session.session, "id") : null;
      if (id && setCounts.has(id)) {
        tally.sets += setCounts.get(id)!;
        tally.setsSeen = true;
      }
    } else if (kind !== "hyrox") {
      const metres = doneDetailOf(input.raw, session)?.cardio?.distanceM;
      if (metres !== undefined) {
        tally.metres += metres;
        tally.metresSeen = true;
      }
    }
  }
  const currentWeek = mondayOfYmd(input.today);
  const plan = { ...input.plan, currentWeek };
  return input.weeks.map((weekStart): WeekFacts => {
    const counted = tallies.get(weekStart)!;
    return {
      weekStart,
      coverage: coverageOf(weekStart, input.today, input.recordEnds),
      current: weekStart === currentWeek,
      sports: Object.fromEntries(SPORTS.map((sport): [SportKey, SportWeek] => {
        const tally = counted[sport];
        const planned = plannedFor(sport, weekStart, plan);
        const amount = sport === "strength" ? (tally.setsSeen ? tally.sets : null) : sport === "hyrox" ? null : tally.metresSeen ? Math.round(tally.metres / 100) / 10 : null;
        return [sport, { sessions: tally.sessions, minutes: Math.round(tally.minutes), amount, planned: planned.sessions, plannedMinutes: planned.minutes }];
      })) as Record<SportKey, SportWeek>,
    };
  });
}

/** The Mondays of the `count` weeks ending with the one `today` is in. */
export const weeksEndingAt = (today: string, count: number): string[] => Array.from({ length: count }, (_, index) => addDaysToYmd(mondayOfYmd(today), -7 * (count - 1 - index)));

/* ─────────── is a sport behind ─────────── */

/** A sport was short of its plan in a week by the bounds the plan's own checks fail a week by: more than a quarter and more than twenty minutes. Null when the plan holds no minutes for the week. */
export function sportShort(week: SportWeek): boolean | null {
  if (week.plannedMinutes === null) return null;
  if (week.plannedMinutes <= 0) return false;
  const gap = week.plannedMinutes - week.minutes;
  return gap > week.plannedMinutes * BUDGET_FAIL && gap > BUDGET_FAIL_FLOOR_MINUTES;
}

/** The weeks a standing is read over: the latest full weeks the record covers, not the one in progress. */
const readWeeks = (weeks: readonly WeekFacts[]): WeekFacts[] => weeks.filter((week) => week.coverage === "full" && !week.current).slice(-STANDING_WEEKS);

export type Standing = "behind" | "on" | "unknown";

/** Where each sport stands against the plan: behind when it was short in at least two of the last three full weeks, on plan when it was not and at least two of them had something planned, and unknown otherwise. */
export function standingsOf(weeks: readonly WeekFacts[]): Record<SportKey, Standing> {
  const read = readWeeks(weeks);
  return Object.fromEntries(SPORTS.map((sport): [SportKey, Standing] => {
    const verdicts = read.map((week) => sportShort(week.sports[sport])).filter((short): short is boolean => short !== null);
    const planned = read.filter((week) => (week.sports[sport].plannedMinutes ?? 0) > 0).length;
    if (verdicts.length < BEHIND_SHORT_WEEKS || planned < BEHIND_SHORT_WEEKS) return [sport, "unknown"];
    return [sport, verdicts.filter(Boolean).length >= BEHIND_SHORT_WEEKS ? "behind" : "on"];
  })) as Record<SportKey, Standing>;
}

const listOf = (items: readonly string[]): string => (items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);
const sentence = (value: string): string => (value === "" ? value : `${value[0]!.toUpperCase()}${value.slice(1)}`);

export type Verdict = { lead: string; behind: SportKey[]; on: SportKey[]; /** The weeks it was read over, in words. Null when none. */ basis: string | null };

/** What the athlete is told first: which sports are behind and which are on plan, over the latest full weeks, and nothing when there are none to read. */
export function verdictOf(weeks: readonly WeekFacts[], day: DayLabel): Verdict {
  const standing = standingsOf(weeks);
  const behind = SPORTS.filter((sport) => standing[sport] === "behind");
  const on = SPORTS.filter((sport) => standing[sport] === "on");
  const read = readWeeks(weeks);
  const basis = (behind.length > 0 || on.length > 0) && read.length > 0 ? `${read.length === 1 ? "The last full week" : `The last ${read.length} full weeks`} in the record, ${day(read[0]!.weekStart)} to ${day(addDaysToYmd(read.at(-1)!.weekStart, 6))}, against the plan.` : null;
  if (behind.length === 0 && on.length === 0) return { lead: "Nothing to compare with the plan yet.", behind, on, basis };
  if (behind.length === 0) return { lead: on.length === SPORTS.filter((sport) => standing[sport] !== "unknown").length && on.length > 1 ? "Everything is on plan." : `${sentence(listOf(on.map(lower)))} ${on.length > 1 ? "are" : "is"} on plan.`, behind, on, basis };
  return { lead: `Behind on ${listOf(behind.map(lower))}.${on.length > 0 ? ` ${sentence(listOf(on.map(lower)))} ${on.length > 1 ? "are" : "is"} on plan.` : ""}`, behind, on, basis };
}

/** The week's standing as the season ribbon colours it: short when any sport was, on plan when none was, and none when the record or the plan does not say. */
export function weekStanding(week: WeekFacts): "on" | "short" | null {
  if (week.coverage !== "full" || week.current) return null;
  const verdicts = SPORTS.map((sport) => sportShort(week.sports[sport])).filter((short): short is boolean => short !== null);
  if (verdicts.length === 0) return null;
  return verdicts.some(Boolean) ? "short" : "on";
}

/* ─────────── the matrix: a dot for every session ─────────── */

export type DotState = "done" | "plan" | "extra" | "unknown";
export type MatrixCell = { weekStart: string; current: boolean; coverage: WeekCoverage; dots: DotState[]; label: string };
export type MatrixRow = { sport: SportKey; label: string; behind: boolean; cells: MatrixCell[] };

const countOf = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

export function matrixOf(weeks: readonly WeekFacts[], day: DayLabel): MatrixRow[] {
  const standing = standingsOf(weeks);
  return SPORTS.map((sport) => ({
    sport,
    label: SPORT_LABEL[sport],
    behind: standing[sport] === "behind",
    cells: weeks.map((week): MatrixCell => {
      const { sessions, planned } = week.sports[sport];
      const where = `${SPORT_LABEL[sport]}, week of ${day(week.weekStart)}`;
      if (week.coverage === "none") return { weekStart: week.weekStart, current: week.current, coverage: week.coverage, dots: ["unknown"], label: `${where}: not in the record` };
      const total = Math.max(sessions, planned ?? 0);
      const dots = Array.from({ length: total }, (_, index): DotState => (index >= sessions ? "plan" : planned !== null && index >= planned ? "extra" : "done"));
      const part = week.coverage === "partial" || week.current ? " so far" : "";
      return { weekStart: week.weekStart, current: week.current, coverage: week.coverage, dots, label: `${where}: ${countOf(sessions, "session")}${part}${planned !== null ? `, ${planned} planned` : ""}` };
    }),
  }));
}

/* ─────────── the trends ─────────── */

export type TrendBar = {
  weekStart: string;
  /** "7 Dec". */
  label: string;
  /** "7 Dec – 13 Dec". */
  range: string;
  /** Null when the record does not say: the week is not in it, or it holds none of the amount. */
  value: number | null;
  /** Why the value is not known, when it is not. */
  missing: "not in the record" | "no distance recorded" | "no sets logged" | null;
  /** The week is not over, or the record does not reach its end. */
  partial: boolean;
  current: boolean;
  /** Sessions the plan has, for the sessions chart. */
  planned: number | null;
};
export type TrendView = { sport: SportKey; label: string; caption: string; unit: "sets" | "km" | "sessions"; bars: TrendBar[]; max: number; ticks: number[] };

const TOPS = [1, 2, 3, 4, 5, 10, 15, 20, 25, 30, 40, 50, 60, 80, 100, 150, 200, 250, 300, 400, 500, 600, 800, 1000];
/** The top of an axis: the smallest round number above the largest value. */
export function axisTop(largest: number): number {
  return TOPS.find((top) => top >= largest * 1.05) ?? Math.ceil(largest / 100) * 100;
}
const ticksOf = (top: number, integers: boolean): number[] => (integers && top <= 4 ? Array.from({ length: top + 1 }, (_, index) => index) : [0, top / 2, top]);

/** What a week holds of a sport's amount: nothing when the sport was not done in a week the record covers, and unknown when it was done and the record holds none of the amount. */
export const amountOf = (week: WeekFacts, sport: SportKey): number | null => (week.coverage === "none" ? null : week.sports[sport].sessions === 0 ? 0 : week.sports[sport].amount);

export function trendsOf(weeks: readonly WeekFacts[], day: DayLabel): TrendView[] {
  return SPORTS.map((sport): TrendView => {
    const unit = TREND_UNIT[sport];
    const bars = weeks.map((week): TrendBar => {
      const { sessions, planned } = week.sports[sport];
      const range = `${day(week.weekStart)} – ${day(addDaysToYmd(week.weekStart, 6))}`;
      const partial = week.current || week.coverage === "partial";
      const value = unit === "sessions" ? (week.coverage === "none" ? null : sessions) : amountOf(week, sport);
      const missing = week.coverage === "none" ? "not in the record" as const : value === null ? (unit === "sets" ? "no sets logged" as const : "no distance recorded" as const) : null;
      return { weekStart: week.weekStart, label: day(week.weekStart), range, value, missing, partial, current: week.current, planned: unit === "sessions" ? planned : null };
    });
    const largest = Math.max(1, ...bars.map((bar) => Math.max(bar.value ?? 0, bar.planned ?? 0)));
    const max = axisTop(largest);
    return { sport, label: SPORT_LABEL[sport], caption: TREND_CAPTION[sport], unit, bars, max, ticks: ticksOf(max, unit === "sessions") };
  });
}

/* ─────────── what stands out ─────────── */

export type Standout = { sport: SportKey | null; head: string; detail: string | null };

const kmText = (value: number): string => String(Math.round(value * 10) / 10);

/** The last day of each sport's session in the record, among the sessions given. */
export function lastDoneOf(sessions: readonly FusedSource[]): Partial<Record<SportKey, string>> {
  const out: Partial<Record<SportKey, string>> = {};
  for (const session of sessions) {
    const kind = PLANNED[session.modality];
    if (!isSport(kind) || !(session.minutes >= COUNTED_MINUTES)) continue;
    if (out[kind] === undefined || session.day > out[kind]!) out[kind] = session.day;
  }
  return out;
}

/**
 * What the record and the plan show that the athlete would want to know, each stated with the figures it stands on: a sport short of its plan for weeks running, a sport with nothing in the weeks read though the plan has it, and a sport whose
 * weekly amount has changed a lot over the weeks. No claim about why, and none about what the athlete can or cannot do.
 */
export function standoutsOf(input: { weeks: readonly WeekFacts[]; lastDone: Partial<Record<SportKey, string>>; day: DayLabel }): Standout[] {
  const standing = standingsOf(input.weeks);
  const read = readWeeks(input.weeks);
  const out: Standout[] = [];
  for (const sport of SPORTS) {
    if (standing[sport] === "unknown") continue;
    const weeksRead = read.filter((week) => week.sports[sport].plannedMinutes !== null);
    const empty = weeksRead.length >= STANDING_WEEKS && weeksRead.every((week) => week.sports[sport].sessions === 0 && (week.sports[sport].plannedMinutes ?? 0) > 0);
    if (empty) {
      const last = input.lastDone[sport];
      out.push({ sport, head: last && last < weeksRead[0]!.weekStart ? `No ${lower(sport)} since ${input.day(last)}.` : `No ${lower(sport)} in the last ${STANDING_WEEKS} full weeks.`, detail: null });
      continue;
    }
    if (standing[sport] !== "behind") continue;
    let running = 0;
    for (const week of [...read].reverse()) {
      if (sportShort(week.sports[sport]) !== true) break;
      running++;
    }
    const counted = read.filter((week) => week.sports[sport].planned !== null);
    const did = counted.reduce((sum, week) => sum + week.sports[sport].sessions, 0);
    const planned = counted.reduce((sum, week) => sum + (week.sports[sport].planned ?? 0), 0);
    out.push({
      sport,
      head: running >= BEHIND_SHORT_WEEKS ? `${SPORT_LABEL[sport]} has been short ${running} weeks running.` : `${SPORT_LABEL[sport]} was short of its plan in ${BEHIND_SHORT_WEEKS} of the last ${read.length} full weeks.`,
      detail: counted.length === read.length && planned > 0 ? `${countOf(did, "session")} in the last ${countOf(read.length, "full week")}, ${planned} planned.` : null,
    });
  }
  const full = input.weeks.filter((week) => week.coverage === "full" && !week.current);
  for (const sport of SPORTS) {
    const unit = TREND_UNIT[sport];
    const counted = full.filter((week) => amountOf(week, sport) !== null);
    if (unit === "sessions" || counted.length < CHANGE_MIN_WEEKS || out.some((entry) => entry.sport === sport)) continue;
    // The weeks' own ups and downs are not a change: the first two weeks of the stretch are set against the last two.
    const mean = (list: readonly WeekFacts[]) => list.reduce((sum, week) => sum + amountOf(week, sport)!, 0) / list.length;
    const first = mean(counted.slice(0, 2));
    const last = mean(counted.slice(-2));
    const figure = (value: number) => (unit === "km" ? `${kmText(value)} km` : `${Math.round(value)} sets`);
    if (first > 0 && (last >= first * CHANGE_RATIO || last <= first / CHANGE_RATIO)) {
      out.push({ sport, head: `${SPORT_LABEL[sport]} is ${last > first ? "up" : "down"} from ${figure(first)} to ${figure(last)} a week.`, detail: `The first two against the last two of the last ${countOf(counted.length, "full week")}, from the week of ${input.day(counted[0]!.weekStart)}.` });
    }
  }
  return out.slice(0, STANDOUTS_MAX);
}

/* ─────────── the days ─────────── */

export type PillState = "done" | "plan" | "missed" | "unknown";
export type Pill = { sport: SportKey | "class"; label: string; state: PillState; tag: string | null };
export type DayTile = { date: string; weekday: Day; number: number; label: string; today: boolean; past: boolean; pills: Pill[]; /** What a day with no session says: that it is a rest day, or that the record does not reach it. Null when nothing is known of it, as for a day to come in a week with no layout. */ note: "Rest" | "Not in the record" | null };

const dayNumber = (ymd: string): number => Number(ymd.slice(8, 10));
/** A class as the athlete named it, with its first letter capital. */
const classLabel = (classes: readonly { name: string; weekday: string }[], weekday: string): string => {
  const name = classes.find((entry) => entry.weekday === weekday)?.name;
  return name ? `${name[0]!.toUpperCase()}${name.slice(1)}` : "Class";
};

/**
 * The seven days of the week the athlete is in: each session the layout has on a day, as done when the record holds a session of that sport on the day, as planned when the day has not gone by, as not done when it has and the
 * record reaches it, and as not known when the record does not reach it; and each session the record holds that the layout did not have. Without a layout, the sessions the record holds.
 */
export function weekTiles(input: {
  weekStart: string; today: string; recordEnds: string | null; sessions: readonly FusedSource[]; layout: WeekLayout | null; weekdayLabel: DayLabel;
  /** What to call a run the layout holds that someone else sets: the name the athlete gave it. */
  heldTag: string | null;
  /** The classes the athlete told the watch rules about, by weekday. */
  classes: readonly { name: string; weekday: string }[];
}): DayTile[] {
  return DAYS.map((weekday, index): DayTile => {
    const date = addDaysToYmd(input.weekStart, index);
    const done = input.sessions.filter((session) => session.day === date && session.minutes >= COUNTED_MINUTES && (PLANNED[session.modality] !== undefined)).map((session) => PLANNED[session.modality]!);
    const unmatched = [...done];
    const pills: Pill[] = [];
    for (const planned of input.layout?.days[weekday] ?? []) {
      if (!isSport(planned.modality)) continue;
      const tag = planned.held && planned.modality === "run" ? input.heldTag ?? "Set elsewhere" : planned.setBy === "swim_plan" ? "Swim plan" : null;
      const at = unmatched.indexOf(planned.modality);
      if (at >= 0) {
        unmatched.splice(at, 1);
        pills.push({ sport: planned.modality, label: SPORT_LABEL[planned.modality], state: "done", tag });
        continue;
      }
      const gone = date < input.today;
      const state: PillState = !gone ? "plan" : input.recordEnds !== null && date <= input.recordEnds ? "missed" : "unknown";
      pills.push({ sport: planned.modality, label: SPORT_LABEL[planned.modality], state, tag });
    }
    for (const kind of unmatched) {
      if (isSport(kind)) pills.push({ sport: kind, label: SPORT_LABEL[kind], state: "done", tag: null });
      else if (kind === "mobility") pills.push({ sport: "class", label: classLabel(input.classes, weekday), state: "done", tag: null });
    }
    const reached = input.recordEnds !== null && date <= input.recordEnds;
    const note: DayTile["note"] = pills.length > 0 ? null : date < input.today ? (reached ? "Rest" : "Not in the record") : date === input.today ? (!reached ? "Not in the record" : input.layout ? "Rest" : null) : input.layout ? "Rest" : null;
    return { date, weekday, number: dayNumber(date), label: input.weekdayLabel(date), today: date === input.today, past: date < input.today, pills, note };
  });
}

export type UsualTile = { weekday: Day; pills: Pill[] };

/** The athlete's usual week, from the days their record shows them training on: a kind of session is on a weekday when it was done there in at least half of the weeks read. */
export function usualTiles(usual: UsualDays | null, classes: readonly { name: string; weekday: string }[]): UsualTile[] | null {
  if (!usual) return null;
  return DAYS.map((weekday): UsualTile => {
    const entry = usual.days[weekday];
    const pills: Pill[] = [];
    for (const [kind, count] of Object.entries(entry?.sessions ?? {})) {
      if (count / usual.weeks < USUAL_SHARE) continue;
      if (isSport(kind)) pills.push({ sport: kind, label: SPORT_LABEL[kind], state: "plan", tag: null });
      else if (kind === "mobility") pills.push({ sport: "class", label: classLabel(classes, weekday), state: "plan", tag: null });
    }
    return { weekday, pills };
  });
}
