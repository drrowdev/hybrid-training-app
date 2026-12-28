import { addDaysToYmd, mondayOfYmd } from "../dates";
import { EFFORT_RECENT_WEEKS, EFFORT_WEEKS, exportDay, localDate, profileTimeZone } from "./effort-facts";
import { classifyActivity, type WatchRule } from "./garmin-modality";
import { effectivePool, latestPool, statedPoolFromProfile, swimProfileOfExport, type StatedPool } from "./swim-profile-facts";
import { SWIM_KIT, SWIM_STROKES, type SwimKitFact, type SwimProfile, type SwimStrokeFact } from "../settings/swim-profile";

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const rowsOf = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRow) : []);
const text = (row: Row, key: string) => (typeof row[key] === "string" ? (row[key] as string) : null);
const num = (row: Row, key: string) => (typeof row[key] === "number" && Number.isFinite(row[key]) ? (row[key] as number) : null);
const median = (values: readonly number[]): number | null => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

/** The lengths in metres a pool is taken to have, and the length of a 25-yard pool as the watch gives it in metres: the swims the coach writes are in whole lengths of a pool in metres. */
export const POOL_METRES = { min: 10, max: 100 } as const;
export const YARD_POOL_M = 22.86;

/** A pool's length as it is said: "25 m", "50 m", "25 yd" for the length the watch gives a 25-yard pool. */
export const poolLabel = (metres: number): string => (Math.abs(metres - YARD_POOL_M) < 0.15 ? "25 yd" : `${metres} m`);

export type SwimWeek = {
  weekStart: string;
  swims: number;
  /** Of the swims, how many were in open water. */
  openWaterSwims: number;
  metres: number;
  /** The time the watch recorded for the swims, rests included. */
  minutes: number;
  /** The time spent swimming, rests left out, over the pool swims that recorded it; null when none did. */
  movingMinutes: number | null;
  /** The share of the recorded time of those swims that was rest, in percent: how the session was built, not how fit the athlete is. */
  restPct: number | null;
  /** Seconds to swim 100 m, over the week's pool swims, from the time spent swimming and not the time recorded; null without a pool swim that recorded both. */
  pacePer100m: number | null;
  /** The pool lengths of the week's pool swims, in metres. */
  poolLengthsM: number[];
};
/** Pace of pool swims in one pool length, the length of the latest pool swim: pace in a 25 m pool and in a 50 m pool is not the same thing, so they are not set against each other. */
export type SwimPace = {
  poolLengthM: number;
  recent: number | null;
  earlier: number | null;
  recentSwims: number;
  earlierSwims: number;
  /** The fastest and slowest pace of any swim in that pool over all the weeks: how far one swim differs from another, to read a change against. */
  rangePer100m: { fastest: number; slowest: number };
};
export type SwimProgress = { weeks: SwimWeek[]; pace: SwimPace | null };

type Swim = { date: string; at: number; open: boolean; metres: number; seconds: number; movingSeconds: number | null; poolLengthM: number | null };

/** Garmin gives the pool length in centimetres; a figure under 100 is already metres. Lengths no pool has are dropped. */
export function poolLengthM(summary: Row): number | null {
  const value = num(summary, "poolLength");
  if (value === null || value <= 0) return null;
  const metres = value >= 100 ? value / 100 : value;
  return metres >= POOL_METRES.min && metres <= POOL_METRES.max ? Math.round(metres * 10) / 10 : null;
}

/** Allow rounding at the recorded duration, but not a moving time longer than the workout. */
export function movingSecondsOf(summary: Row, seconds: number): number | null {
  const moving = num(summary, "movingDuration");
  return moving !== null && moving > 0 && moving <= seconds * 1.02 ? Math.min(moving, seconds) : null;
}

function swims(raw: Record<string, unknown>, rules: readonly WatchRule[] | undefined, from: string, until: string): Swim[] {
  const timeZone = profileTimeZone(raw);
  const out: Swim[] = [];
  for (const row of rowsOf(raw["garmin_activities"])) {
    const startedAt = text(row, "started_at");
    const seconds = num(row, "duration_s");
    if (!startedAt || seconds === null || seconds <= 0) continue;
    const date = localDate(startedAt, timeZone);
    if (date < from || date > until) continue;
    const sport = text(row, "sport") ?? "";
    if (classifyActivity(sport, startedAt, rules, timeZone, row.garmin_activity_id) !== "swim") continue;
    const summary = isRow(row["summary"]) ? row["summary"] : {};
    const distance = num(row, "distance_m");
    out.push({
      date, at: Date.parse(startedAt), open: /open/i.test(sport), metres: distance !== null && distance > 0 ? distance : 0, seconds,
      movingSeconds: movingSecondsOf(summary, seconds),
      poolLengthM: poolLengthM(summary),
    });
  }
  return out;
}

const pacePer100m = (swim: Swim): number | null => (!swim.open && swim.movingSeconds !== null && swim.metres > 0 ? swim.movingSeconds / (swim.metres / 100) : null);

/**
 * How much was swum and how fast, from the watch: metres by week and pace per 100 m over the time spent swimming. Pace is from the time spent swimming and not from the time recorded,
 * which on this athlete's record is up to 45% rest and varies with how the session was built. Open water has no pace: it has no walls and is not comparable. Says what the watch recorded
 * and nothing of why. Null when the export holds no swim in the weeks.
 */
export function swimFromExport(raw: Record<string, unknown>, rules?: readonly WatchRule[]): SwimProgress | null {
  const today = exportDay(raw);
  if (!today) return null;
  // Complete weeks only: the week in progress is not a week yet. The same weeks as the watch's effort for running and riding, counted on the athlete's own calendar.
  const thisWeek = mondayOfYmd(today);
  const from = addDaysToYmd(thisWeek, -EFFORT_WEEKS * 7);
  const all = swims(raw, rules, from, addDaysToYmd(thisWeek, -1));
  if (all.length === 0) return null;
  const weeks: SwimWeek[] = [];
  for (let index = 0; index < EFFORT_WEEKS; index++) {
    const weekStart = addDaysToYmd(from, index * 7);
    const inWeek = all.filter((swim) => mondayOfYmd(swim.date) === weekStart);
    const timed = inWeek.filter((swim) => !swim.open && swim.movingSeconds !== null);
    const paced = timed.filter((swim) => swim.metres > 0);
    const recorded = timed.reduce((sum, swim) => sum + swim.seconds, 0);
    const moving = timed.reduce((sum, swim) => sum + swim.movingSeconds!, 0);
    const metresPaced = paced.reduce((sum, swim) => sum + swim.metres, 0);
    weeks.push({
      weekStart, swims: inWeek.length, openWaterSwims: inWeek.filter((swim) => swim.open).length,
      metres: Math.round(inWeek.reduce((sum, swim) => sum + swim.metres, 0)),
      minutes: Math.round(inWeek.reduce((sum, swim) => sum + swim.seconds, 0) / 60),
      movingMinutes: timed.length > 0 ? Math.round(moving / 60) : null,
      restPct: timed.length > 0 ? Math.round(100 * (1 - moving / recorded)) : null,
      pacePer100m: paced.length > 0 ? Math.round(paced.reduce((sum, swim) => sum + swim.movingSeconds!, 0) / (metresPaced / 100)) : null,
      poolLengthsM: [...new Set(inWeek.filter((swim) => !swim.open && swim.poolLengthM !== null).map((swim) => swim.poolLengthM!))].sort((a, b) => a - b),
    });
  }
  // The pool the athlete swims in now is the pool of the latest pool swim that recorded its length, whether or not that swim recorded a pace.
  const latest = [...all].filter((swim) => !swim.open && swim.poolLengthM !== null).sort((a, b) => b.at - a.at)[0];
  let pace: SwimPace | null = null;
  const comparable = latest ? all.filter((swim) => swim.poolLengthM === latest.poolLengthM && pacePer100m(swim) !== null) : [];
  // With no swim in the pool he swims in now that recorded a pace there is nothing to compare, and no spread to give.
  if (latest && comparable.length > 0) {
    const recentFrom = addDaysToYmd(thisWeek, -EFFORT_RECENT_WEEKS * 7);
    const recent = comparable.filter((swim) => swim.date >= recentFrom);
    const earlier = comparable.filter((swim) => swim.date < recentFrom);
    const all100 = comparable.map((swim) => pacePer100m(swim)!);
    const middle = (list: Swim[]) => { const value = median(list.map((swim) => pacePer100m(swim)!)); return value === null ? null : Math.round(value); };
    pace = { poolLengthM: latest.poolLengthM!, recent: middle(recent), earlier: middle(earlier), recentSwims: recent.length, earlierSwims: earlier.length, rangePer100m: { fastest: Math.round(Math.min(...all100)), slowest: Math.round(Math.max(...all100)) } };
  }
  return { weeks, pace };
}

/** The latest pool swim that recorded its length, with the day it was on. Null when no pool swim in the weeks did. */
function latestPoolSwim(raw: Record<string, unknown>, rules?: readonly WatchRule[]): { date: string; poolLengthM: number } | null {
  const today = exportDay(raw);
  if (!today) return null;
  const from = addDaysToYmd(mondayOfYmd(today), -EFFORT_WEEKS * 7);
  const latest = swims(raw, rules, from, today).filter((swim) => !swim.open && swim.poolLengthM !== null).sort((a, b) => b.at - a.at)[0];
  return latest ? { date: latest.date, poolLengthM: latest.poolLengthM! } : null;
}

/** The pool the athlete swims in now: the pool of the latest pool swim that recorded its length, in metres. Null when no pool swim did. */
export function currentPoolFromExport(raw: Record<string, unknown>, rules?: readonly WatchRule[]): number | null {
  return latestPoolSwim(raw, rules)?.poolLengthM ?? null;
}

/**
 * The pool a swimming plan was written for, in metres, from the course its setup holds. Null when it holds none, or not a length a pool has. A pool in yards is given in metres, the length the watch gives a 25-yard pool.
 */
export function planPoolM(plan: Record<string, unknown>): number | null {
  const definition = isRow(plan["definition"]) ? plan["definition"] : {};
  const setup = isRow(definition["setup"]) ? definition["setup"] : {};
  const course = isRow(setup["course"]) ? setup["course"] : null;
  const numerator = course ? num(course, "numerator") : null;
  const denominator = course ? num(course, "denominator") : null;
  if (!course || numerator === null || denominator === null || denominator <= 0) return null;
  const length = (numerator / denominator) * (course["unit"] === "yd" ? 0.9144 : course["unit"] === "m" ? 1 : NaN);
  return Number.isFinite(length) && length >= POOL_METRES.min && length <= POOL_METRES.max ? Math.round(length * 100) / 100 : null;
}

/** Whether two pools are of different lengths: a 25-yard pool as the watch gives it and one a hundredth off are the same pool. */
export const poolsDiffer = (a: number, b: number): boolean => Math.abs(a - b) > 0.15;

/** The shape of a swimming plan as it stands: the days it swims on (0 is Sunday), the longest a swim is held to, and what it is for, as its setup holds them. */
export function planShapeOf(plan: Record<string, unknown>): { weekdays: number[]; sessionMinutes: number | null; goal: string | null } {
  const definition = isRow(plan["definition"]) ? plan["definition"] : {};
  const setup = isRow(definition["setup"]) ? definition["setup"] : {};
  const schedule = isRow(definition["schedule"]) ? definition["schedule"] : {};
  return {
    weekdays: Array.isArray(schedule["weekdays"]) ? schedule["weekdays"].filter((day): day is number => typeof day === "number") : [],
    sessionMinutes: num(setup, "sessionBudgetMinutes"),
    goal: text(setup, "goal"),
  };
}

/**
 * The pool the athlete said they swim in, in metres, the day it holds from (the day they said it when they gave none), and the first day a swim of the watch's is later than what they said: the day they gave, or the day after they said it,
 * since a swim on the day they said it was most likely before they did. Only when `swimming.pool` is their own report of a length.
 */
export function statedPoolFromIntake(intake: Record<string, unknown>): StatedPool | null {
  const swimming = isRow(intake["swimming"]) ? intake["swimming"] : {};
  const pool = swimming["pool"];
  if (!isRow(pool) || pool["provenance"] !== "reported" || typeof pool["lengthM"] !== "number" || !Number.isFinite(pool["lengthM"])) return null;
  const given = typeof pool["from"] === "string" ? pool["from"] : null;
  const said = typeof pool["reportedOn"] === "string" ? pool["reportedOn"] : null;
  if (!given && !said) return null;
  return { poolM: pool["lengthM"], from: (given ?? said)!, laterFrom: given ?? addDaysToYmd(said!, 1) };
}

/**
 * The pool swims are written for: the one the athlete said they swim in, from the day they said it holds. A pool swim the watch recorded after what they said, in another length, is later than what they said, and is the pool instead.
 * With nothing said, it is the watch's. Null when neither gives one.
 */
export function poolToPlanFor(raw: Record<string, unknown>, intake: Record<string, unknown>, rules?: readonly WatchRule[]): { poolM: number; basis: "stated" | "record" } | null {
  const today = exportDay(raw);
  const stated = today ? effectivePool([statedPoolFromProfile(swimProfileOfExport(raw)), statedPoolFromIntake(intake)], today) : null;
  const latest = latestPoolSwim(raw, rules);
  if (stated && !(latest && latest.date >= stated.laterFrom && poolsDiffer(latest.poolLengthM, stated.poolM))) return { poolM: stated.poolM, basis: "stated" };
  return latest ? { poolM: latest.poolLengthM, basis: "record" } : null;
}

/** The pool they gave last, to the coach or to their profile: held from the day they gave. */
export const statedPoolOf = (raw: Record<string, unknown>, intake: Record<string, unknown>): StatedPool | null =>
  latestPool([statedPoolFromProfile(swimProfileOfExport(raw)), statedPoolFromIntake(intake)]);

/** What a running swimming plan was written for that is not what they hold true of their swimming now: the pool, and the strokes and the equipment. Each is only what they have given; a fact they never gave is not one the plan has moved from. */
export type PlanMoved = {
  pool?: { was: number; now: number };
  strokes?: { was: SwimStrokeFact[]; now: SwimStrokeFact[] };
  equipment?: { was: SwimKitFact[]; now: SwimKitFact[] };
};

const sameSet = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((item) => b.includes(item));

/** How a plan's setup differs from what they hold true now: `pool` is the pool they swim in now in metres, when they gave one for a day that has come. Null when it differs in none. A plan that holds no strokes or no equipment list cannot be said to differ in them. */
export function planMovedOf(plan: Record<string, unknown>, held: { pool: number | null; profile: SwimProfile | null }): PlanMoved | null {
  const definition = isRow(plan["definition"]) ? plan["definition"] : {};
  const setup = isRow(definition["setup"]) ? definition["setup"] : {};
  const moved: PlanMoved = {};
  const was = planPoolM(plan);
  if (held.pool !== null && was !== null && poolsDiffer(was, held.pool)) moved.pool = { was, now: held.pool };
  const strokes = Array.isArray(setup["knownStrokes"]) ? SWIM_STROKES.filter((stroke) => (setup["knownStrokes"] as unknown[]).includes(stroke)) : [];
  if (held.profile?.strokes && strokes.length > 0 && !sameSet(strokes, held.profile.strokes.value)) moved.strokes = { was: strokes, now: held.profile.strokes.value };
  const kit = Array.isArray(setup["equipment"]) ? SWIM_KIT.filter((item) => (setup["equipment"] as unknown[]).includes(item)) : null;
  if (held.profile?.equipment && kit !== null && !sameSet(kit, held.profile.equipment.value)) moved.equipment = { was: kit, now: held.profile.equipment.value };
  return Object.keys(moved).length > 0 ? moved : null;
}

/** Completed pool workouts only. Never substitute an issued swim or moving pace for a recorded workout total. */
export function poolWorkoutsInWeeks(raw: Row, rules: readonly WatchRule[], weeks: readonly string[]) {
  if (!weeks.length) return [];
  return swims(raw, rules, weeks[0]!, addDaysToYmd(weeks.at(-1)!, 6))
    .filter((swim) => !swim.open && swim.metres > 0 && weeks.includes(mondayOfYmd(swim.date)))
    .sort((a, b) => a.at - b.at)
    .map(({ date, metres, seconds }) => ({ date, metres: Math.round(metres), elapsedMinutes: Math.round(seconds / 60) }));
}

/** Recent pool-workout totals and attendance, excluding open water. */
export type RecentSwims = { swims: number; weeks: number; medianMetres: number | null; medianMinutes: number | null; shortestMetres: number | null; longestMetres: number | null; weekdays: number[] };
export function recentSwimsFromExport(raw: Record<string, unknown>, rules?: readonly WatchRule[]): RecentSwims | null {
  const today = exportDay(raw);
  if (!today) return null;
  const from = addDaysToYmd(mondayOfYmd(today), -EFFORT_RECENT_WEEKS * 7);
  const pool = swims(raw, rules, from, today).filter((swim) => !swim.open);
  if (pool.length === 0) return null;
  const metres = pool.map((swim) => swim.metres).filter((value) => value > 0);
  const med = (values: readonly number[]) => { const value = median(values); return value === null ? null : Math.round(value); };
  const weekdays = [...new Set(pool.map((swim) => new Date(`${swim.date}T00:00:00Z`).getUTCDay()))].sort((a, b) => a - b);
  return {
    swims: pool.length, weeks: EFFORT_RECENT_WEEKS, medianMetres: med(metres), medianMinutes: med(pool.map((swim) => swim.seconds / 60)),
    shortestMetres: metres.length > 0 ? Math.round(Math.min(...metres)) : null, longestMetres: metres.length > 0 ? Math.round(Math.max(...metres)) : null, weekdays,
  };
}

/** A pace needs distance and elapsed time from the same pool sessions, not open water or rest-only totals. */
export function elapsedPoolPace(raw: Row, rules?: readonly WatchRule[]): number | null {
  const today = exportDay(raw);
  if (!today) return null;
  const monday = mondayOfYmd(today);
  const recentFrom = addDaysToYmd(monday, -EFFORT_RECENT_WEEKS * 7);
  const pool = swims(raw, rules, addDaysToYmd(monday, -EFFORT_WEEKS * 7), today).filter((swim) => !swim.open && swim.metres > 0);
  const recent = pool.filter((swim) => swim.date >= recentFrom);
  const seconds = recent.length ? median(recent.map((swim) => swim.seconds)) : pool.reduce((n, swim) => n + swim.seconds, 0);
  const metres = recent.length ? median(recent.map((swim) => swim.metres)) : pool.reduce((n, swim) => n + swim.metres, 0);
  return seconds && metres ? Math.round((metres / (seconds / 60)) * 10) / 10 : null;
}

/** What the coach is told of `swim`, once, for every brief that carries it. */
export const SWIM_PROMPT =
  "brief.garmin.progress.swim, when present, is the watch's swims by week (weekStart, swims, openWaterSwims, metres, minutes recorded with rests, movingMinutes spent swimming, restPct the share of the recorded time that was rest, pacePer100m in seconds for the week's pool swims, poolLengthsM). Pace is from the time spent swimming, so rests between repeats do not slow it; restPct says how the sessions were built and is not fitness. pace compares the recent weeks (recent, recentSwims) with the weeks before (earlier, earlierSwims) in one pool length (poolLengthM), and rangePer100m is how far one swim's pace differs from another's in that pool: read a change against it before calling it one, and say so when there is no earlier swim in that pool. Open water has no pace. Give pace in seconds per 100 m as it is given. Say where metres and pace moved or did not, and what the watch cannot say; the swim sets, drills and why are his to tell.";
