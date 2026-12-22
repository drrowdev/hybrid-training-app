import type { DoneCardio, DoneDetail, DoneExercise, DoneSession, DoneSet } from "./done-before";
import type { FusedSource } from "./load-fusion";

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const rowsOf = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRow) : []);
const text = (row: Row, key: string) => (typeof row[key] === "string" ? (row[key] as string) : null);
const num = (row: Row, key: string): number | null => {
  const value = row[key];
  const parsed = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof parsed === "number" && Number.isFinite(parsed) ? parsed : null;
};

const same = (a: DoneSet, b: DoneSet): boolean => a.reps === b.reps && a.kg === b.kg && a.seconds === b.seconds && a.rpe === b.rpe && a.metres === b.metres;

/** The working sets a session holds, by movement in the order they were done, with consecutive sets that were the same counted together. Warm-up and skipped sets are left out, as in what they last did of a movement. */
function exercisesOf(raw: Row, sessionId: string, forReview = false): DoneExercise[] {
  const bySlug = new Map<string, DoneSet[]>();
  for (const set of rowsOf(raw["set_logs"])) {
    if (text(set, "session_id") !== sessionId || set["skipped"] === true || set["set_kind"] === "warmup") continue;
    const slug = isRow(set["movement"]) ? text(set["movement"], "slug") : null;
    if (!slug) continue;
    const external = num(set, "external_load_kg");
    const kg = external !== null ? external : num(set, "weight_kg");
    const reps = num(set, "reps");
    const seconds = num(set, "duration_sec");
    const read: DoneSet = { ...(reps !== null && reps >= 1 ? { reps: Math.round(reps) } : {}), ...(kg !== null && kg > 0 ? { kg: Math.round(kg * 100) / 100 } : {}), ...(seconds !== null && seconds > 0 ? { seconds: Math.round(seconds) } : {}) };
    if (forReview) {
      const rpe = num(set, "rpe");
      const metres = num(set, "distance_m");
      if (rpe !== null && rpe >= 0 && rpe <= 10) read.rpe = rpe;
      if (metres !== null && metres > 0) read.metres = metres;
      if (kg === 0) read.kg = 0;
    }
    if (read.reps === undefined && read.seconds === undefined && read.metres === undefined) continue;
    const mine = bySlug.get(slug) ?? bySlug.set(slug, []).get(slug)!;
    const last = mine.at(-1);
    if (last && same(last, read)) last.n = (last.n ?? 1) + 1;
    else mine.push(read);
  }
  return [...bySlug].map(([slug, sets]) => ({ slug, sets }));
}

export function loggedWork(raw: Row, source: FusedSource) {
  const id = source.session?.id;
  if (typeof id !== "string" || (source.modality !== "strength" && source.modality !== "hyrox")) return null;
  const exercises = exercisesOf(raw, id, true);
  if (!exercises.length) return null;
  const effort = num(source.session!, "session_rpe");
  return { date: source.day, modality: source.modality, exercises,
    ...(effort !== null && effort >= 0 && effort <= 10 ? { sessionRpe: effort } : {}) };
}

/** The time and distance the watch measured; moving time takes precedence over recorded duration. */
export function watchCardioOf(activity: Row): { cardio: DoneCardio; moving: boolean } {
  const summary = isRow(activity["summary"]) ? activity["summary"] : {};
  const distance = num(activity, "distance_m");
  const moving = num(summary, "movingDuration");
  const seconds = moving !== null && moving > 0 ? moving : num(activity, "duration_s");
  const hr = num(summary, "averageHR");
  const cardio: DoneCardio = { ...(distance !== null && distance > 0 ? { distanceM: Math.round(distance) } : {}), ...(seconds !== null && seconds > 0 ? { seconds: Math.round(seconds) } : {}), ...(hr !== null && hr >= 30 ? { avgHr: Math.round(hr) } : {}) };
  return { cardio, moving: moving !== null && moving > 0 };
}

/** What was logged in the app. A distance for the whole workout needs a distance on every block. */
export function loggedCardioOf(logs: readonly Row[], completeDistance = false): DoneCardio | undefined {
  if (logs.length === 0) return undefined;
  const seconds = logs.reduce((sum, row) => sum + (num(row, "duration_sec") ?? 0), 0);
  const distances = logs.map((row) => num(row, "distance_km") ?? 0);
  const km = completeDistance && distances.some((distance) => distance <= 0) ? 0 : distances.reduce((sum, distance) => sum + distance, 0);
  const hr = logs.length === 1 ? num(logs[0]!, "avg_hr_bpm") : null;
  const out: DoneCardio = { ...(km > 0 ? { distanceM: Math.round(km * 1000) } : {}), ...(seconds > 0 ? { seconds: Math.round(seconds) } : {}), ...(hr !== null && hr >= 30 ? { avgHr: Math.round(hr) } : {}) };
  return Object.keys(out).length > 0 ? out : undefined;
}

/** The figures of a cardio session: from the watch's activity when there is one, else from what the athlete logged in the app. */
function cardioOf(raw: Row, source: FusedSource): DoneCardio | undefined {
  if (source.activity) {
    const { cardio } = watchCardioOf(source.activity);
    return Object.keys(cardio).length > 0 ? cardio : undefined;
  }
  const id = source.session ? text(source.session, "id") : null;
  return loggedCardioOf(id ? rowsOf(raw["cardio_logs"]).filter((row) => text(row, "session_id") === id) : []);
}

/**
 * What the coach is given of a session they did: its kind and minutes, the exercises of a strength or HYROX session with their sets (at most 14 exercises and 12 groups of sets each, as the card keeps them), and the figures
 * of a cardio session: distance, the seconds it moved for, average heart rate, and for a run its pace per kilometre and for a swim its time per 100 metres, whichever the record has. Heart rate during a session is the
 * session's own; sleep, heart rate variability, resting heart rate and stress are not in the record the coach reads (DC-P4).
 */
export type CoachSession = { modality: DoneSession["modality"]; minutes: number; exercises?: DoneExercise[]; cardio?: DoneCardio & { paceSecPerKm?: number; secPer100m?: number } };

const MAX_EXERCISES = 14;
const MAX_SET_GROUPS = 12;

export function coachSessionOf(session: DoneSession): CoachSession {
  const exercises = (session.detail?.exercises ?? []).slice(0, MAX_EXERCISES).map((exercise) => ({ slug: exercise.slug, sets: exercise.sets.slice(0, MAX_SET_GROUPS) }));
  const cardio = session.detail?.cardio;
  const paced = cardio && cardio.distanceM !== undefined && cardio.seconds !== undefined && cardio.distanceM > 0 && cardio.seconds > 0
    ? session.modality === "run" ? { paceSecPerKm: Math.round(cardio.seconds / (cardio.distanceM / 1000)) }
      : session.modality === "swim" ? { secPer100m: Math.round(cardio.seconds / (cardio.distanceM / 100)) } : {}
    : {};
  return { modality: session.modality, minutes: session.minutes, ...(exercises.length > 0 ? { exercises } : {}), ...(cardio ? { cardio: { ...cardio, ...paced } } : {}) };
}

/**
 * What the athlete's record holds of a session they did, for the card to show when it is opened: a strength or HYROX session's exercises with their sets, from the app session it is or holds; and a run, a ride or a swim's distance,
 * time moving and average heart rate, from the watch's activity or the app's cardio log. Nothing when the record holds none of it.
 */
export function doneDetailOf(raw: Row, source: FusedSource): DoneDetail | undefined {
  const sessionId = source.session ? text(source.session, "id") : null;
  const exercises = (source.modality === "strength" || source.modality === "hyrox") && sessionId ? exercisesOf(raw, sessionId) : [];
  const cardio = source.modality === "run" || source.modality === "bike" || source.modality === "swim" || source.modality === "row" || source.modality === "hyrox" ? cardioOf(raw, source) : undefined;
  const out: DoneDetail = { ...(exercises.length > 0 ? { exercises } : {}), ...(cardio ? { cardio } : {}) };
  return Object.keys(out).length > 0 ? out : undefined;
}
