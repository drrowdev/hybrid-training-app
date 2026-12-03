import type { DoneCardio, DoneDetail, DoneExercise, DoneSet } from "./done-before";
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

const same = (a: DoneSet, b: DoneSet): boolean => a.reps === b.reps && a.kg === b.kg && a.seconds === b.seconds;

/** The working sets a session holds, by movement in the order they were done, with consecutive sets that were the same counted together. Warm-up and skipped sets are left out, as in what they last did of a movement. */
function exercisesOf(raw: Row, sessionId: string): DoneExercise[] {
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
    if (read.reps === undefined && read.seconds === undefined) continue;
    const mine = bySlug.get(slug) ?? bySlug.set(slug, []).get(slug)!;
    const last = mine.at(-1);
    if (last && same(last, read)) last.n = (last.n ?? 1) + 1;
    else mine.push(read);
  }
  return [...bySlug].map(([slug, sets]) => ({ slug, sets }));
}

/** The figures of a cardio session: from the watch's activity when there is one, else from what the athlete logged in the app. */
function cardioOf(raw: Row, source: FusedSource): DoneCardio | undefined {
  const activity = source.activity;
  if (activity) {
    const summary = isRow(activity["summary"]) ? activity["summary"] : {};
    const distance = num(activity, "distance_m");
    const moving = num(summary, "movingDuration");
    const seconds = moving !== null && moving > 0 ? moving : num(activity, "duration_s");
    const hr = num(summary, "averageHR");
    const out: DoneCardio = { ...(distance !== null && distance > 0 ? { distanceM: Math.round(distance) } : {}), ...(seconds !== null && seconds > 0 ? { seconds: Math.round(seconds) } : {}), ...(hr !== null && hr >= 30 ? { avgHr: Math.round(hr) } : {}) };
    return Object.keys(out).length > 0 ? out : undefined;
  }
  const id = source.session ? text(source.session, "id") : null;
  const logs = id ? rowsOf(raw["cardio_logs"]).filter((row) => text(row, "session_id") === id) : [];
  if (logs.length === 0) return undefined;
  const seconds = logs.reduce((sum, row) => sum + (num(row, "duration_sec") ?? 0), 0);
  const km = logs.reduce((sum, row) => sum + (num(row, "distance_km") ?? 0), 0);
  const hr = logs.length === 1 ? num(logs[0]!, "avg_hr_bpm") : null;
  const out: DoneCardio = { ...(km > 0 ? { distanceM: Math.round(km * 1000) } : {}), ...(seconds > 0 ? { seconds: Math.round(seconds) } : {}), ...(hr !== null && hr >= 30 ? { avgHr: Math.round(hr) } : {}) };
  return Object.keys(out).length > 0 ? out : undefined;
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
