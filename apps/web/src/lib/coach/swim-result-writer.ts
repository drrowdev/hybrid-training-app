import type { SupabaseClient } from "@supabase/supabase-js";
import { scheduleRequestId } from "../schedule/storage";
import type { SwimResultCandidate } from "./swim-result-match";

/** What the swimming module's own server actions answer, as far as the coach reads it. */
type ModuleAnswer = { ok?: boolean; error?: string; errorCode?: string };
export type SwimResultActions = {
  /** The module's own start of a swim: it checks the swim may be started and opens its session. */
  start: (workoutId: string, revision: number) => Promise<ModuleAnswer>;
  /** The module's own completion of a started swim with a result. */
  complete: (form: FormData) => Promise<ModuleAnswer>;
};

/** What came of recording a watch swim as a swim of the plan. `refused` is what the module's own checks say, to be shown as they are. */
export type SwimRecorded =
  | { status: "recorded"; sessionId: string }
  | { status: "changed" }
  | { status: "refused"; message: string }
  | { status: "off" }
  | { status: "failed" };
export type SwimResultWriter = {
  /** The session a watch swim was recorded as, when it was recorded as this swim of the plan; null when it was not. */
  recorded(workoutId: string, activityId: string): Promise<string | null>;
  record(input: { candidate: SwimResultCandidate; rpe: number | null }): Promise<SwimRecorded>;
};

const NOT_AVAILABLE = /not available/i;
const CHANGED = /changed|reload/i;
/** The module puts its own name before what its database says. */
const MODULE_PREFIX = /^Swimming: /;
/** The note the swim is kept with. */
export const WATCH_NOTE = "From the watch.";

/** One receipt belongs to one watch swim recorded as one swim of the plan, so a request made twice is made once. */
export const resultReceiptOf = (workoutId: string, activityId: string): string => scheduleRequestId({ kind: "coach-swim-result", workoutId, activityId });

type WorkoutRow = { id: string; status: string; revision: number; session_id: string | null; definition: unknown };
const isRow = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** The equipment the swim was planned with, which the result is recorded with so that the swim is not taken to have been done with other. */
function plannedEquipmentOf(definition: unknown): string[] {
  const snapshot = isRow(definition) && isRow(definition["issued"]) && isRow(definition["issued"]["snapshot"]) ? definition["issued"]["snapshot"] : null;
  const equipment = snapshot?.["equipment"];
  return Array.isArray(equipment) ? equipment.filter((item): item is string => typeof item === "string") : [];
}

/**
 * Records a watch swim as a swim of the athlete's swimming plan with the swimming module's own actions, so that its checks, its result and its progression are the ones every swim has, and row-level security scopes every write. The swim is
 * started if it is not (the module checks that it may be), dated as the watch swim is, and completed with what the watch recorded: the lengths, and the time spent swimming and not the time recorded. The planned equipment, stroke and pool are
 * kept as planned. One receipt belongs to one watch swim and one swim of the plan, so a request made twice records it once.
 */
export function swimResultWriter(own: SupabaseClient, userId: string, actions: SwimResultActions): SwimResultWriter {
  const read = async (workoutId: string): Promise<WorkoutRow | null> => {
    const { data, error } = await own.from("swim_workouts").select("id, status, revision, session_id, definition").eq("id", workoutId).eq("user_id", userId).maybeSingle();
    if (error) throw new Error("workout", { cause: error });
    return isRow(data) && typeof data["id"] === "string" && typeof data["status"] === "string" && typeof data["revision"] === "number"
      ? { id: data["id"], status: data["status"], revision: data["revision"], session_id: typeof data["session_id"] === "string" ? data["session_id"] : null, definition: data["definition"] }
      : null;
  };
  const failure = (answer: ModuleAnswer): SwimRecorded => {
    if (answer.error && NOT_AVAILABLE.test(answer.error)) return { status: "off" };
    if (answer.errorCode === "validation" && answer.error) return CHANGED.test(answer.error) ? { status: "changed" } : { status: "refused", message: answer.error.replace(MODULE_PREFIX, "") };
    return { status: "failed" };
  };

  return {
    async recorded(workoutId, activityId) {
      try {
        const workout = await read(workoutId);
        if (!workout?.session_id || workout.status !== "completed") return null;
        const log = await own.from("cardio_logs").select("id").eq("session_id", workout.session_id).eq("client_log_id", resultReceiptOf(workoutId, activityId)).maybeSingle();
        if (log.error) throw new Error("receipt", { cause: log.error });
        return log.data ? workout.session_id : null;
      } catch (error) {
        console.error(JSON.stringify({ event: "coach_swim_result_read_failed", step: error instanceof Error ? error.message : "unknown" }));
        return null;
      }
    },

    async record({ candidate, rpe }) {
      try {
        let workout = await read(candidate.workoutId);
        if (!workout || workout.revision !== candidate.workoutRevision || (workout.status !== "scheduled" && workout.status !== "started")) return { status: "changed" };
        if (workout.session_id === null) {
          const started = await actions.start(workout.id, workout.revision);
          if (started.error) return failure(started);
          workout = await read(candidate.workoutId);
          if (!workout?.session_id || workout.status !== "started") return { status: "failed" };
        }
        // The module's own date edit: the swim is on the day it was swum, which is the week it counts for, and not the day it was recorded.
        const dated = await own.from("sessions").update({ performed_at: candidate.startedAt }).eq("id", workout.session_id).eq("user_id", userId);
        if (dated.error) throw new Error("date", { cause: dated.error });
        const form = new FormData();
        const fields: Record<string, string> = {
          workoutId: workout.id, sessionId: workout.session_id, expectedRevision: String(workout.revision),
          lengths: String(candidate.lengths), timeMs: String(candidate.timeMs), rpe: rpe === null ? "" : String(rpe),
          notes: WATCH_NOTE, reason: "", stroke: "planned", pool: "planned", equipment: JSON.stringify(plannedEquipmentOf(workout.definition)),
          clientLogId: resultReceiptOf(workout.id, candidate.activityId),
        };
        for (const [key, value] of Object.entries(fields)) form.set(key, value);
        const completed = await actions.complete(form);
        if (completed.error || completed.ok === false) return failure(completed);
        return { status: "recorded", sessionId: workout.session_id };
      } catch (error) {
        console.error(JSON.stringify({ event: "coach_swim_result_failed", step: error instanceof Error ? error.message : "unknown" }));
        return { status: "failed" };
      }
    },
  };
}
