/**
 * What a run or a ride was, read from what the watch recorded of it: the workout it was made from, the kinds of split the watch summarised, and the time it spent at each heart rate. Pure, and the one home of the answer:
 * the Coach is told it, and the checks count hard sessions with it, so that a session someone else sets (a run of Runna's) is read from what was done and not from a guess.
 *
 * What it reads, in this order, and where each stops:
 *   1. The workout's steps (`summary.workout`): repeats of a work step with recovery are intervals. The structure wins over the heart there, since the heart lags short repeats and shows less of them than they
 *      were. One sustained work step between a warm-up or a cool-down is only a candidate for a tempo: the same steps are a steady run with a pace target, which the structure cannot tell from a tempo, so it is a tempo
 *      only when the heart also shows hard work (below), is read by the heart when it does not, and is `unknown` when there is no heart to read. A run made from a workout with neither shape goes on to the next.
 *   2. The split summaries (`summary.laps`, one for each kind of split Garmin names): the same two shapes, from the kinds `INTERVAL_ACTIVE`, `INTERVAL_REST`, `INTERVAL_RECOVERY`, `INTERVAL_WARMUP` and `INTERVAL_COOLDOWN`.
 *   3. The heart (`hrTimeInZone_1..5`, the watch's own zones): time in zones 4 and 5 makes the session hard, more time in zones 1 and 2 than in 3 makes it easy, and the rest steady. Heart alone cannot say intervals
 *      from a tempo, so a hard session read from the heart alone is `hard`; with a sustained block in its steps it is a `tempo`. A session of at least 1.5 times the athlete's usual length that is not hard is `long`.
 * The name of the workout is not read: a name is the athlete's or the program's word and not a measure, and it goes to the Coach as it is, to read as it reads anything the athlete says.
 *
 * Every reading is derived (AGENTS.md, "Coach claims"): it says which of the three it comes from and the figures it rests on, and it is `unknown`, with `hard: null`, when there is nothing to read. The cut-offs below are named
 * defaults and not findings: they were set from the training literature's description of the work (a repeat longer than a stride, a block long enough to be a tempo, time at threshold or above that is more than touching it) and
 * then checked on one athlete's record (`run-kind.test.ts`), which is not a calibration. They are the first thing to change when a reading is wrong.
 */
import { addDaysToYmd } from "../dates";
import { classifyActivity, isLeftOut, type WatchRule } from "./garmin-modality";
import { localDate, profileTimeZone } from "./effort-facts";
import type { Day } from "./plan-eval";

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const rowsOf = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRow) : []);
const num = (row: Row | undefined, key: string) => (row && typeof row[key] === "number" && Number.isFinite(row[key]) ? (row[key] as number) : null);
const text = (row: Row, key: string) => (typeof row[key] === "string" ? (row[key] as string) : null);
const median = (values: readonly number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length === 0 ? null : sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

export type SessionKind = "easy" | "steady" | "long" | "tempo" | "intervals" | "hard" | "unknown";
/** Where a reading comes from: the steps of the workout, the watch's split summaries, or the heart rate. A tempo comes from the first two and is confirmed by the heart, whose figures its `why` carries. */
export type KindSource = "workout" | "splits" | "heart";
export type SessionRead = {
  kind: SessionKind;
  /** Whether it counts as one of the week's hard sessions; null when what it was is not known. */
  hard: boolean | null;
  source: KindSource | null;
  /** The figures it rests on, in a short line. */
  why: string;
};

/** A repeat shorter than this is a stride and not interval work. */
export const REP_SECONDS = 60;
export const REP_METRES = 300;
export const MIN_REPS = 3;
/** One sustained work step this long, between a warm-up or a cool-down, is a candidate for a tempo, which the heart confirms. */
export const BLOCK_SECONDS = 600;
export const BLOCK_METRES = 2000;
/** Time in zones 4 and 5 that makes a session hard: at least this many minutes and at least this share of the session. Less is touching threshold. */
export const HARD_MINUTES = 8;
export const HARD_SHARE = 0.15;
/** More of the session than this in zones 1 and 2 makes it easy; less, steady. */
export const EASY_SHARE = 0.5;
/** The heart is read only when the watch's zones account for this much of the session's time. */
export const ZONE_COVERAGE = 0.6;
/** A session this many times the athlete's usual length, and at least `LONG_MINUTES`, that is not hard, is a long one. */
export const LONG_RATIO = 1.5;
export const LONG_MINUTES = 45;
/** The activities needed to say what is usual. */
export const USUAL_ACTIVITIES = 4;

const unreadable = (why: string): SessionRead => ({ kind: "unknown", hard: null, source: null, why });
const read = (kind: Exclude<SessionKind, "unknown">, source: KindSource, why: string): SessionRead => ({ kind, hard: kind === "tempo" || kind === "intervals" || kind === "hard", source, why });
const mins = (seconds: number) => `${Math.round(seconds / 60)} min`;

type Step = { index: number; role: string; end: string; value: number; repeats: number | null };

function stepsOf(workout: unknown): Step[] {
  if (!isRow(workout)) return [];
  return rowsOf(workout["steps"]).flatMap((step) => {
    const index = num(step, "stepIndex");
    if (index === null) return [];
    const end = text(step, "durationType") ?? "";
    return [{ index, role: text(step, "intensity") ?? "", end, value: num(step, "durationValue") ?? 0, repeats: end === "REPEAT_UNTIL_STEPS_CMPLT" ? num(step, "targetValue") : null }];
  });
}

const isWork = (step: Step) => step.repeats === null && (step.role === "ACTIVE" || step.role === "INTERVAL");
const isRest = (step: Step) => step.repeats === null && (step.role === "REST" || step.role === "RECOVERY");
const longRep = (end: string, value: number) => (end === "TIME" && value >= REP_SECONDS) || (end === "DISTANCE" && value >= REP_METRES);
const longBlock = (end: string, value: number) => (end === "TIME" && value >= BLOCK_SECONDS) || (end === "DISTANCE" && value >= BLOCK_METRES);

/** What the structure says: repeated work with recovery, which stands by itself, or one sustained block, which only the heart can make a tempo. */
type Shape = { read: SessionRead } | { block: { source: Exclude<KindSource, "heart">; shape: string } };

/** The structure of a workout's steps: repeated work with recovery, or one sustained block between a warm-up or a cool-down; null for anything else. */
function fromWorkout(workout: unknown): Shape | null {
  const steps = stepsOf(workout);
  if (steps.length === 0) return null;
  // How many times each step is done: a repeat step goes back to the step its value names and does the steps from there up to itself `repeats` times in all.
  const times = new Map<number, number>(steps.map((step) => [step.index, 1]));
  for (const repeat of steps.filter((step) => step.repeats !== null)) {
    for (const step of steps) if (step.index >= repeat.value && step.index < repeat.index) times.set(step.index, (times.get(step.index) ?? 1) * Math.max(1, repeat.repeats!));
  }
  const reps = steps.filter((step) => isWork(step) && longRep(step.end, step.value)).reduce((sum, step) => sum + (times.get(step.index) ?? 1), 0);
  if (reps >= MIN_REPS && steps.some(isRest)) return { read: read("intervals", "workout", `${reps} work steps with recovery between them`) };
  const warmed = steps.some((step) => step.role === "WARMUP" || step.role === "COOLDOWN");
  const block = steps.find((step) => isWork(step) && longBlock(step.end, step.value));
  if (warmed && block && reps < MIN_REPS) return { block: { source: "workout", shape: `one sustained work step of ${block.end === "TIME" ? mins(block.value) : `${Math.round(block.value)} m`} between a warm-up and a cool-down` } };
  return null;
}

/** The same shapes from the kinds of split the watch summarised, one entry for all the splits of a kind with how many it covers. */
function splitWork(laps: readonly Row[]) {
  const of = (...types: string[]) => laps.filter((lap) => types.includes(text(lap, "splitType") ?? ""));
  const work = of("INTERVAL_ACTIVE");
  if (work.length === 0) return null;
  const reps = work.reduce((sum, lap) => sum + Math.max(1, num(lap, "noOfSplits") ?? 1), 0);
  const seconds = work.reduce((sum, lap) => sum + (num(lap, "duration") ?? 0), 0);
  const metres = work.reduce((sum, lap) => sum + (num(lap, "distance") ?? 0), 0);
  const each = { seconds: seconds / reps, metres: metres / reps };
  const recovery = of("INTERVAL_REST", "INTERVAL_RECOVERY");
  const repeated = reps >= MIN_REPS && recovery.length > 0 && (each.seconds >= REP_SECONDS || each.metres >= REP_METRES);
  const warmed = of("INTERVAL_WARMUP", "INTERVAL_COOLDOWN").length > 0;
  return { work, recovery, reps, seconds, metres, repeated, warmed };
}

/** Report measurements only, not a hard-session verdict or a guessed repetition count. */
export function recordedIntervals(laps: unknown, recordedSeconds: number, recordedMetres: number | null) {
  const result = splitWork(rowsOf(laps));
  if (!result?.repeated || result.seconds > recordedSeconds || !Number.isSafeInteger(result.reps)) return;
  const { work, recovery, reps, seconds, metres } = result;
  if (recordedMetres !== null && metres > recordedMetres) return;
  if (!work.every(lap => Number.isSafeInteger(lap.noOfSplits) && Number(lap.noOfSplits) > 0)) return;
  const timed = work.every(lap => (num(lap, "duration") ?? 0) > 0);
  const measured = work.every(lap => (num(lap, "distance") ?? 0) > 0);
  if (!timed && !measured) return;
  // Do not assume separate rest and recovery summaries are disjoint.
  const rest = recovery.length === 1 ? num(recovery[0], "duration") : null;
  return {
    repeats: reps,
    ...(timed && { workSeconds: seconds }),
    ...(measured && { workMetres: metres }),
    ...(timed && rest !== null && rest > 0 && seconds + rest <= recordedSeconds && { recoverySeconds: rest }),
  };
}

function fromSplits(laps: readonly Row[]): Shape | null {
  const result = splitWork(laps);
  if (!result) return null;
  const { reps, seconds, metres, repeated, warmed } = result;
  if (repeated) return { read: read("intervals", "splits", `${reps} work splits of about ${mins(seconds / reps)} with recovery between them`) };
  if (reps < MIN_REPS && warmed && (seconds >= BLOCK_SECONDS || metres >= BLOCK_METRES)) return { block: { source: "splits", shape: `one sustained work split of ${mins(seconds)} between a warm-up and a cool-down` } };
  return null;
}

/** The heart: the seconds the watch put in each of its five zones, or null when they do not account for enough of the session. */
function zonesOf(summary: Row, minutes: number): number[] | null {
  const zones = [1, 2, 3, 4, 5].map((zone) => num(summary, `hrTimeInZone_${zone}`));
  if (zones.some((seconds) => seconds === null)) return null;
  const seconds = zones as number[];
  const total = seconds.reduce((sum, value) => sum + value, 0);
  return total > 0 && total >= minutes * 60 * ZONE_COVERAGE ? seconds : null;
}

/**
 * What one run or ride was. `usualMinutes` is how long the athlete's sessions of the kind usually are (`usualMinutes` below), for the long one; without it a session is never read as long.
 */
export function kindOfSession(input: { minutes: number; summary: Row; usualMinutes?: number | null }): SessionRead {
  const { minutes, summary } = input;
  if (!(minutes > 0)) return unreadable("no length");
  const shapes = [fromWorkout(summary["workout"]), fromSplits(rowsOf(summary["laps"]))];
  const repeated = shapes.find((shape): shape is { read: SessionRead } => shape !== null && "read" in shape);
  if (repeated) return repeated.read;
  const sustained = shapes.find((shape): shape is Extract<Shape, { block: unknown }> => shape !== null && "block" in shape)?.block ?? null;
  const zones = zonesOf(summary, minutes);
  if (!zones) return unreadable(sustained ? `${sustained.shape}, and no heart rate to tell a tempo from a steady run` : "no structure and no heart rate to read");
  const total = zones.reduce((sum, value) => sum + value, 0);
  const high = zones[3]! + zones[4]!;
  const low = zones[0]! + zones[1]!;
  const percent = (seconds: number) => `${Math.round((100 * seconds) / total)}%`;
  if (high >= HARD_MINUTES * 60 && high / total >= HARD_SHARE) {
    const figures = `${percent(high)} of ${Math.round(total / 60)} min in zones 4 and 5 (${mins(high)})`;
    return sustained ? read("tempo", sustained.source, `${sustained.shape}, and ${figures}`) : read("hard", "heart", figures);
  }
  const usual = input.usualMinutes ?? null;
  if (usual !== null && minutes >= LONG_MINUTES && minutes >= usual * LONG_RATIO) return read("long", "heart", `${Math.round(minutes)} min against a usual ${Math.round(usual)}, and ${percent(high)} in zones 4 and 5`);
  return low / total >= EASY_SHARE
    ? read("easy", "heart", `${percent(low)} of ${Math.round(total / 60)} min in zones 1 and 2`)
    : read("steady", "heart", `${percent(zones[2]!)} of ${Math.round(total / 60)} min in zone 3 and ${percent(high)} in zones 4 and 5`);
}

/** How long the athlete's sessions of a kind usually are: the middle of their lengths, once there are enough to say. */
export function usualMinutes(lengths: readonly number[]): number | null {
  return lengths.length >= USUAL_ACTIVITIES ? median(lengths) : null;
}

/** The name of the workout an activity was made from, when it was made from one. */
export function workoutNameOf(summary: Row): string | null {
  const workout = summary["workout"];
  return isRow(workout) && typeof workout["name"] === "string" && workout["name"] !== "" ? (workout["name"] as string) : null;
}

/* ─────────── a day of the week, over the weeks ─────────── */

export const OBSERVED_WEEKS = 8;
export const OBSERVED_RUNS = 6;
/** Runs needed on a weekday, and how many of the runs that could be read must have been hard, before a day's runs are said to have usually been hard; and the same for not hard, which asks for more, since the athlete's own word for the day is what a run that is not clearly otherwise is taken as. */
export const OBSERVED_HARD_MIN = 3;
export const OBSERVED_HARD_SHARE = 0.5;
export const OBSERVED_EASY_MIN = 4;
export const OBSERVED_EASY_SHARE = 0.25;

export type ObservedRun = { date: string; minutes: number; kind: SessionKind; hard: boolean | null; workout?: string };
export type ObservedDay = { runs: ObservedRun[]; hard: number; of: number };

const WEEKDAYS: readonly Day[] = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const dayOf = (date: string): Day => WEEKDAYS[(new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7]!;

/**
 * What the athlete's runs on each weekday were over the last weeks, newest first, with how many of those that could be read were hard. A weekday with no run in those weeks is absent.
 * Run lengths for what is long are the athlete's own over the same weeks.
 */
export function observedRunsByDay(raw: Record<string, unknown>, options: { asOf: string; rules?: readonly WatchRule[] }): Partial<Record<Day, ObservedDay>> {
  const timeZone = profileTimeZone(raw);
  const from = addDaysToYmd(options.asOf, -OBSERVED_WEEKS * 7);
  const runs: Array<{ date: string; minutes: number; summary: Row }> = [];
  for (const row of rowsOf(raw["garmin_activities"])) {
    const startedAt = text(row, "started_at");
    const seconds = num(row, "duration_s");
    if (!startedAt || seconds === null || seconds <= 0) continue;
    const sport = text(row, "sport") ?? "";
    if (isLeftOut(sport, startedAt, options.rules, timeZone) || classifyActivity(sport, startedAt, options.rules, timeZone, row.garmin_activity_id) !== "run") continue;
    const date = localDate(startedAt, timeZone);
    if (date > options.asOf || date <= from) continue;
    runs.push({ date, minutes: seconds / 60, summary: isRow(row["summary"]) ? row["summary"] : {} });
  }
  const usual = usualMinutes(runs.map((run) => run.minutes));
  const out: Partial<Record<Day, ObservedDay>> = {};
  for (const run of runs.sort((a, b) => b.date.localeCompare(a.date))) {
    const day = dayOf(run.date);
    const entry = out[day] ?? { runs: [], hard: 0, of: 0 };
    if (entry.runs.length >= OBSERVED_RUNS) continue;
    const kind = kindOfSession({ minutes: run.minutes, summary: run.summary, usualMinutes: usual });
    const workout = workoutNameOf(run.summary);
    entry.runs.push({ date: run.date, minutes: Math.round(run.minutes), kind: kind.kind, hard: kind.hard, ...(workout ? { workout } : {}) });
    if (kind.hard !== null) entry.of++;
    if (kind.hard === true) entry.hard++;
    out[day] = entry;
  }
  return out;
}

/**
 * Whether the runs on a day have usually been hard: true when at least half of those that could be read were, once there are three; false when at most a quarter were, once there are four; otherwise null,
 * which is no evidence either way. What the athlete said of the day stands until the record clearly says otherwise.
 */
export function runsUsuallyHard(observed: ObservedDay | undefined): boolean | null {
  if (!observed) return null;
  if (observed.of >= OBSERVED_HARD_MIN && observed.hard / observed.of >= OBSERVED_HARD_SHARE) return true;
  if (observed.of >= OBSERVED_EASY_MIN && observed.hard / observed.of <= OBSERVED_EASY_SHARE) return false;
  return null;
}
