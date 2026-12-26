import { addDaysToYmd } from "../dates";
import type { RecordedSession } from "./coach-program";
import { doneDetailOf } from "./done-detail";
import type { DoneExercise } from "./done-before";
import type { WatchRule } from "./garmin-modality";
import { cardioOnlySessions, fusedSessionsWithSources } from "./load-fusion";
import { MIN_MATCH_MINUTES } from "./watch-match";
import type { CoachPart } from "./session-parts";

type Row = Record<string, unknown>;
const text = (row: Row, key: string): string | null => (typeof row[key] === "string" && (row[key] as string).trim() !== "" ? (row[key] as string).trim() : null);
const num = (row: Row, key: string): number | null => (typeof row[key] === "number" && Number.isFinite(row[key]) ? (row[key] as number) : null);

/** The most sets of one movement a part of a session holds. */
const MAX_SETS = 20;
/** The most exercises a recorded session holds. */
const MAX_EXERCISES = 14;

const mostCommon = (values: readonly number[]): number | undefined => {
  const counts = new Map<number, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0];
};

/** The usual logged dose and the heaviest load. Do not invent reps for a distance or hold. */
export function partOfExercise(exercise: DoneExercise): CoachPart {
  const sets = exercise.sets.reduce((sum, set) => sum + (set.n ?? 1), 0);
  const reps = mostCommon(exercise.sets.flatMap((set) => (set.reps !== undefined ? Array<number>(set.n ?? 1).fill(set.reps) : [])));
  const seconds = reps === undefined ? mostCommon(exercise.sets.flatMap((set) => (set.seconds !== undefined ? Array<number>(set.n ?? 1).fill(set.seconds) : []))) : undefined;
  const metres = mostCommon(exercise.sets.flatMap((set) => set.metres !== undefined ? Array<number>(set.n ?? 1).fill(set.metres) : []));
  const heaviest = Math.max(0, ...exercise.sets.map((set) => set.kg ?? 0));
  return {
    kind: "movement", slug: exercise.slug, sets: Math.min(MAX_SETS, Math.max(1, sets)),
    ...(reps !== undefined ? { reps } : metres !== undefined ? { metres } : seconds !== undefined ? { seconds } : { reps: 1 }),
    ...(heaviest > 0 ? { load: `${Math.round(heaviest * 100) / 100} kg` } : {}),
  };
}

/** The kind of cardio the program records a watch sport as, when it records it. */
const CARDIO = { run: "run", bike: "bike", row: "row" } as const;

/**
 * What the athlete did on the days of the week that have gone, in the form the program records it, from the same record the coach reads (`fusedSessionsWithSources`): a run, ride or row the watch recorded (or one they logged in
 * the app as cardio and nothing else) and that is at least as long as a session the watch can be matched to, and a strength or HYROX session they logged with sets, whose exercises are what they did. One that is a session of theirs
 * already in a planned session (`linked`), or a watch activity they put in Trash (`rejected`), is not recorded again. Pure.
 */
export function recordedOf(raw: Row, rules: readonly WatchRule[] | undefined, weekStart: string, today: string, skip: { linked: ReadonlySet<string>; rejected: ReadonlySet<number> }): RecordedSession[] {
  const appCardio = new Map(cardioOnlySessions(raw).map((session) => [session.id, session.sport] as const));
  const out: RecordedSession[] = [];
  for (const source of fusedSessionsWithSources(raw, rules)) {
    if (source.day < weekStart || source.day >= today || source.day > addDaysToYmd(weekStart, 6)) continue;
    const sessionId = source.session ? text(source.session, "id") : null;
    if (sessionId && skip.linked.has(sessionId)) continue;
    const appSport = sessionId ? appCardio.get(sessionId) : undefined;
    // A session of theirs with no activity from the watch is a run, ride or row only when all it holds is cardio of that sport.
    const kind = CARDIO[(source.activity ? source.modality : appSport) as keyof typeof CARDIO];
    if (kind) {
      const activityId = source.activity ? num(source.activity, "garmin_activity_id") : null;
      const matchable = source.activity ? (!sessionId || appSport !== undefined) : appSport !== undefined;
      if (!matchable || source.minutes < MIN_MATCH_MINUTES || (activityId !== null && skip.rejected.has(activityId))) continue;
      out.push({ kind: "cardio", date: source.day, modality: kind, minutes: Math.round(source.minutes), title: kind === "run" ? "Running" : kind === "bike" ? "Cycling" : "Rowing" });
    } else if ((source.modality === "strength" || source.modality === "hyrox") && sessionId && source.session) {
      const exercises = (doneDetailOf(raw, source)?.exercises ?? [])
        .filter((exercise) => exercise.sets.some((set) => set.reps || set.metres || set.seconds)).slice(0, MAX_EXERCISES);
      if (exercises.length === 0) continue;
      out.push({
        kind: "strength", date: source.day, modality: source.modality, minutes: Math.max(1, Math.round(source.minutes)), title: (text(source.session, "title") ?? (source.modality === "hyrox" ? "HYROX" : "Strength")).slice(0, 100),
        parts: exercises.map(partOfExercise), sessionId,
      });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.kind === b.kind ? 0 : a.kind === "strength" ? -1 : 1));
}
