import { assembleCoachContext } from "./context";
import type { EarlierWords } from "./earlier";
import { exportDay } from "./effort-facts";
import { contextInputFromExport } from "./export-input";
import { lastDoneFromExport } from "./last-done";
import { prepareModelPayload } from "./outbound";
import { CoachProviderError } from "./provider";
import { sharedSeedCatalog } from "./seed-catalog";
import { catalogLines, type CatalogMovement } from "./session-parts";
import type { Ask } from "./week-run";
import { checkWorkoutLog, parseWorkoutLog, workoutLogBrief, WORKOUT_LOG_SYSTEM, WORKOUT_LOG_TASK, type CheckedLog } from "./workout-log";

export type LogRead =
  /** The model answered in the shape asked for. `checked` says whether code holds the first workout to be one that can be shown, and `also` the same of each separate workout told with it, in the order they were done. */
  | { status: "read"; checked: CheckedLog; also?: CheckedLog[]; costUsd: number }
  /** The model answered with what it needs to know before the workout can be written down. Nothing is made of the workout yet. */
  | { status: "asking"; ask: string[]; costUsd: number }
  /** The model was asked and no reading came of it. */
  | { status: "failed"; code: string; costUsd: number };

/**
 * Reads a workout the athlete told into the log the app can record, with the model once, and holds it to the bounds and the catalog in code. The model only reads: the movements it names are checked as exact slugs of the catalog, and
 * nothing is filled in that the athlete did not say. What the athlete wrote goes out as data and without anything the watch or the health record holds (`granted: false`). Nothing is kept here. When no workout comes of it, one line says why,
 * with counts and codes and never the athlete's words: the exercises they named are theirs.
 * The model says what it still needs to know, and the athlete is asked, but only once: when the last thing in `earlier` is something the coach already asked, the question is dropped and the workout is written down from what is known.
 */
export async function readWorkoutLog(input: { raw: Record<string, unknown>; said: string; ask: Ask; catalog?: readonly CatalogMovement[]; today?: string; earlier?: readonly EarlierWords[] }): Promise<LogRead> {
  const { raw, said, ask } = input;
  const today = input.today ?? exportDay(raw);
  if (!today) return { status: "failed", code: "no_date", costUsd: 0 };
  const catalog = input.catalog ?? sharedSeedCatalog();
  const lastDone = lastDoneFromExport(raw, today);
  const profile = (raw["profile"] ?? {}) as Record<string, unknown>;
  const prepared = prepareModelPayload({
    today, context: assembleCoachContext(contextInputFromExport(raw), []), memory: [], limitations: [], catalog: catalogLines(catalog),
    identity: [typeof profile["display_name"] === "string" ? (profile["display_name"] as string) : ""],
    brief: workoutLogBrief(said, today, lastDone, input.earlier),
  }, { granted: false });

  let reply: Awaited<ReturnType<Ask>>;
  try {
    reply = await ask({ system: WORKOUT_LOG_SYSTEM, task: WORKOUT_LOG_TASK, prepared, day: today });
  } catch (error) {
    return { status: "failed", code: error instanceof CoachProviderError ? error.code : "error", costUsd: 0 };
  }
  const read = parseWorkoutLog(reply.text);
  if ("errors" in read) {
    console.error(JSON.stringify({ event: "coach_log_refused", kind: "not_read", reasons: read.errors.slice(0, 8).map((reason) => reason.slice(0, 160)) }));
    return { status: "failed", code: "not_read", costUsd: reply.costUsd };
  }
  // A question is not asked twice about the same words. This holds the loop shut and decides nothing about the workout: what the coach asks is the model's.
  if (read.ask.length > 0 && (input.earlier?.at(-1)?.asked.length ?? 0) === 0) return { status: "asking", ask: read.ask, costUsd: reply.costUsd };
  const facts = { today, catalog, lastDone };
  const drafts = [read.draft, ...(read.also ?? [])];
  const [checked, ...also] = drafts.map((draft) => checkWorkoutLog(draft, facts)) as [CheckedLog, ...CheckedLog[]];
  [checked, ...also].forEach((one, index) => {
    if (!one.ok) console.error(JSON.stringify({ event: "coach_log_refused", kind: one.kind, reasons: one.reasons.slice(0, 8).map((reason) => reason.slice(0, 160)), workout: index, exercises: drafts[index]!.exercises.length, cardio: drafts[index]!.cardio.length }));
  });
  return { status: "read", checked, ...(also.length > 0 ? { also } : {}), costUsd: reply.costUsd };
}
