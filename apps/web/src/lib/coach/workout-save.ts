import { createHash } from "node:crypto";
import { localDate, profileTimeZone } from "./effort-facts";
import { classifyActivity, type GarminModality, type WatchRule } from "./garmin-modality";
import { watchLinks } from "./load-fusion";
import type { SavedWatch } from "./reply-store";
import { logProblems, type CardioModality, type WorkoutLog } from "./workout-log";
import type { CatalogMovement } from "./session-parts";

/**
 * Saving a workout the athlete told the coach, once they say so: a free session the way the app's own logger makes one, with the sets and cardio it holds, completed so that what the app derives from a finished session
 * (training-max suggestions, stress load, region state) treats it as it does a logged one. Nothing here knows how the rows are written: `WorkoutWriter` does that through the logger's own calls, so what is checked here can be
 * checked without a database.
 *
 * Every id is derived from the proposal's, and every step can be done again: the session, its movements, each set and each cardio block are found when a first attempt wrote them, and completing a completed session changes
 * nothing. So a save that failed part of the way is finished by the next one and writes nothing twice, and the session is the one the proposal's id names.
 */

/** A UUID derived from a seed, so that the same seed gives the same id each time. */
export function idFrom(seed: string): string {
  const hash = createHash("sha256").update(seed).digest("hex");
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}
export const sessionIdOf = (proposalId: string): string => idFrom(`coach-log:${proposalId}:session`);
export const setClientIdOf = (proposalId: string, exercise: number, set: number): string => idFrom(`coach-log:${proposalId}:set:${exercise}:${set}`);
export const cardioClientIdOf = (proposalId: string, entry: number): string => idFrom(`coach-log:${proposalId}:cardio:${entry}`);

/** A movement as the app holds it: its id, and whether it is one the athlete can do with no load added (their own weight): a set of it with no load given is a set of 0 kg, as the logger's cards record it. */
export type MovementRef = { id: string; bodyweight: boolean };
export type SetRow = { clientLogId: string; movementId: string; weightKg: number | null; reps: number | null; durationSec: number | null; distanceM: number | null; rpe: number | null };
export type CardioRow = { sessionId: string; clientLogId: string; /** None for a swim, which is no catalog movement. */ movementId: string | null; modality: CardioModality; durationSec: number; distanceKm: number | null };

/** What `startSession` found: the session, made or found, and the time it holds; or that it was deleted since, or could not be read or made. */
export type Started = { status: "created" | "found"; performedAt: string } | { status: "gone" | "failed" };

/** What saving needs of the app: each call does what the logger's does and is safe to make again. A call says whether it was done. */
export type WorkoutWriter = {
  /** The app's movements with these slugs, by slug; null when they could not be read. */
  movements(slugs: readonly string[]): Promise<Record<string, MovementRef> | null>;
  /** Makes the free session with this id, or finds the one a first attempt made, with the time it holds: `gone` when it was deleted since. */
  startSession(session: { id: string; title: string; performedAt: string }): Promise<Started>;
  addMovement(sessionId: string, movementId: string): Promise<boolean>;
  addSets(sessionId: string, sets: readonly SetRow[]): Promise<boolean>;
  addCardio(block: CardioRow): Promise<boolean>;
  /** Completes the session the way the logger does, with `entryId` as the receipt that does it once. */
  complete(sessionId: string, notes: string | null, entryId: string): Promise<boolean>;
  /** The minutes the session took, when they are known: a completed session has none of its own until they are set. */
  setDuration(sessionId: string, minutes: number): Promise<boolean>;
};

type Row = Record<string, unknown>;
const rowsOf = (value: unknown): Row[] => (Array.isArray(value) ? value.filter((entry): entry is Row => typeof entry === "object" && entry !== null && !Array.isArray(entry)) : []);

/** The instant of a wall-clock time in a time zone: the time the athlete saw on their own clock. */
export function localInstant(day: string, clock: string, zone: string): Date {
  const wallAsUtc = (at: number): number => {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(at));
    const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
    return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  };
  const wall = Date.parse(`${day}T${clock}:00Z`);
  try {
    let at = wall - (wallAsUtc(wall) - wall);
    at = wall - (wallAsUtc(at) - at);
    return new Date(at);
  } catch {
    return new Date(wall);
  }
}

const CARDIO_KIND: Partial<Record<CardioModality, GarminModality>> = { run: "run", bike: "bike", row: "row", swim: "swim" };

/** The kind of watch activity a workout would be: strength when it holds exercises, else the one kind its cardio is; none when it is no one kind of them. */
export function kindOfLog(log: WorkoutLog): GarminModality | null {
  if (log.exercises.length > 0) return "strength";
  const kinds = new Set(log.cardio.map((entry) => CARDIO_KIND[entry.modality] ?? null));
  const [only] = [...kinds];
  return kinds.size === 1 && only ? only : null;
}

export type Placed = {
  performedAt: string;
  /** The minutes the session took when they are known: the watch activity's, or the minutes of the cardio of a workout that is cardio only. Not known for a workout of exercises. */
  durationMin: number | null;
  /** The watch activity the workout was taken to be, when it was. */
  watch: SavedWatch | null;
};

/**
 * When a workout was done, and so where the coach's load counts it. The time the athlete gave is the time, and a time still to come today is now. Without one: when exactly one watch activity of the workout's kind starts on that day of
 * theirs and is not already one of the sessions in the app ({@link watchLinks}, which is also what the coach's weekly load takes a session of the app to be that activity by), the workout is that activity, with its start and its length,
 * so that the coach's weekly load counts it once. Otherwise it is now when the day is today, and midday on an earlier day. `ownSessionId` is the session this workout is already when a first attempt made it: it is not an
 * existing session. `at` is the time that session holds when it exists, and is the time the workout is at: it is the watch activity only when it is that activity's own start, and a session that was made at another time is not claimed to be one.
 */
export function choosePerformedAt(input: { log: WorkoutLog; raw: Row; rules?: readonly WatchRule[]; now: Date; ownSessionId?: string; at?: string }): Placed {
  const { log, raw, now } = input;
  const zone = profileTimeZone(raw);
  const cardioOnly = log.exercises.length === 0 && log.cardio.length > 0;
  const ownMinutes = cardioOnly ? Math.max(1, Math.round(log.cardio.reduce((sum, entry) => sum + entry.minutes, 0))) : null;
  if (log.time) {
    const stated = localInstant(log.date, log.time, zone);
    return { performedAt: input.at !== undefined ? new Date(input.at).toISOString() : (stated.getTime() > now.getTime() ? now : stated).toISOString(), durationMin: ownMinutes, watch: null };
  }

  const kind = kindOfLog(log);
  if (kind) {
    // The session a first attempt made is this workout, and is not another session of the app that the activity belongs to.
    const others = input.ownSessionId === undefined ? raw : { ...raw, sessions: rowsOf(raw["sessions"]).filter((session) => session["id"] !== input.ownSessionId) };
    const linked = watchLinks(others, input.rules).activities;
    const found = rowsOf(raw["garmin_activities"]).flatMap((activity) => {
      const startedAt = typeof activity["started_at"] === "string" ? activity["started_at"] : null;
      const seconds = typeof activity["duration_s"] === "number" && Number.isFinite(activity["duration_s"]) ? activity["duration_s"] : null;
      if (!startedAt || seconds === null || seconds <= 0 || Number.isNaN(Date.parse(startedAt)) || localDate(startedAt, zone) !== log.date) return [];
      if (classifyActivity(typeof activity["sport"] === "string" ? activity["sport"] : "", startedAt, input.rules, zone) !== kind) return [];
      return linked.has(activity) ? [] : [{ startedAt: new Date(startedAt).toISOString(), minutes: Math.max(1, Math.round(seconds / 60)) }];
    });
    const only = input.at !== undefined ? found.find((entry) => entry.startedAt === new Date(input.at!).toISOString()) : found.length === 1 ? found[0] : undefined;
    if (only) return { performedAt: only.startedAt, durationMin: only.minutes, watch: { modality: kind, startedAt: only.startedAt, minutes: only.minutes } };
  }
  if (input.at !== undefined) return { performedAt: new Date(input.at).toISOString(), durationMin: ownMinutes, watch: null };
  return { performedAt: (log.date === localDate(now.toISOString(), zone) ? now : localInstant(log.date, "12:00", zone)).toISOString(), durationMin: ownMinutes, watch: null };
}

/** The sets of a workout as the writer takes them: each with the id that names it for the proposal, and the load the athlete stated in kilograms, as the logger's cards post it. A movement they can do with no load, with none stated, is 0 kg. */
export function setRowsOf(proposalId: string, log: WorkoutLog, movements: Readonly<Record<string, MovementRef>>): SetRow[] {
  return log.exercises.flatMap((exercise, i) => exercise.sets.map((set, j): SetRow => {
    const movement = movements[exercise.slug]!;
    return {
      clientLogId: setClientIdOf(proposalId, i, j), movementId: movement.id,
      weightKg: set.kg ?? (movement.bodyweight ? 0 : null),
      reps: set.reps, durationSec: set.seconds, distanceM: set.metres, rpe: set.rpe,
    };
  }));
}

export type SaveResult =
  | { status: "saved"; sessionId: string; watch: SavedWatch | null }
  /** The log no longer holds to the bounds or the catalog, or a movement of it is not in the app: nothing is written. */
  | { status: "invalid"; problems: string[] }
  /** The session a first attempt made has been deleted since. */
  | { status: "gone" }
  | { status: "failed"; step: "movements" | "session" | "sets" | "cardio" | "complete" | "duration" };

/** Saves a workout the athlete was shown, or finishes saving it. Written once whatever the number of attempts; the caller marks the proposal approved once this says `saved`. */
export async function saveWorkout(input: {
  proposalId: string; log: WorkoutLog; catalog: readonly CatalogMovement[]; writer: WorkoutWriter; raw: Row; rules?: readonly WatchRule[]; now: Date;
}): Promise<SaveResult> {
  const { proposalId, log, writer } = input;
  const problems = logProblems(log, input.catalog);
  if (problems.length > 0) return { status: "invalid", problems };
  const slugs = [...new Set([...log.exercises.map((entry) => entry.slug), ...log.cardio.flatMap((entry) => (entry.slug === null ? [] : [entry.slug]))])];
  const movements = await writer.movements(slugs);
  if (!movements) return { status: "failed", step: "movements" };
  if (slugs.some((slug) => !movements[slug])) return { status: "invalid", problems: ["a movement is not in the app"] };

  const sessionId = sessionIdOf(proposalId);
  const base = { log, raw: input.raw, ...(input.rules ? { rules: input.rules } : {}), now: input.now, ownSessionId: sessionId };
  const wanted = choosePerformedAt(base);
  const started = await writer.startSession({ id: sessionId, title: log.title, performedAt: wanted.performedAt });
  if (started.status === "gone") return { status: "gone" };
  if (started.status === "failed") return { status: "failed", step: "session" };
  // A session a first attempt made holds the time it was made at, and is the watch activity only if that is the activity's own start.
  const placed = started.status === "found" ? choosePerformedAt({ ...base, at: started.performedAt }) : wanted;

  for (const exercise of log.exercises) if (!(await writer.addMovement(sessionId, movements[exercise.slug]!.id))) return { status: "failed", step: "sets" };
  const sets = setRowsOf(proposalId, log, movements);
  if (sets.length > 0 && !(await writer.addSets(sessionId, sets))) return { status: "failed", step: "sets" };
  for (const [i, entry] of log.cardio.entries()) {
    const done = await writer.addCardio({ sessionId, clientLogId: cardioClientIdOf(proposalId, i), movementId: entry.slug === null ? null : movements[entry.slug]!.id, modality: entry.modality, durationSec: Math.round(entry.minutes * 60), distanceKm: entry.km });
    if (!done) return { status: "failed", step: "cardio" };
  }
  if (!(await writer.complete(sessionId, log.notes, proposalId))) return { status: "failed", step: "complete" };
  if (placed.durationMin !== null && !(await writer.setDuration(sessionId, placed.durationMin))) return { status: "failed", step: "duration" };
  return { status: "saved", sessionId, watch: placed.watch };
}
