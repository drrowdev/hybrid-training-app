import type { SupabaseClient } from "@supabase/supabase-js";
import type { CardioRow, MovementRef, SetRow, WorkoutWriter } from "./workout-save";
import { privateMovementRows } from "./movement-library";

/** The logger's own calls that a saved workout goes through: the athlete's cardio block and the completion of a session. */
export type LoggerActions = {
  addCardioBlock(formData: FormData): Promise<{ ok?: true; error?: string }>;
  completeSessionResult(sessionId: string, notes: string | null, completionEntryId?: string | null): Promise<{ ok?: true; error?: string; workoutSaved?: true }>;
};

/** A movement the athlete can do with no load added, with their own weight: the app marks it as loadable bodyweight, or its equipment is the athlete's body. A load they state for it is the weight of the set, as the logger's cards record it. */
const ownWeight = (row: { body_weight_loaded?: unknown; equipment?: unknown }): boolean =>
  row.body_weight_loaded === true || (typeof row.equipment === "string" && row.equipment.toLowerCase().split(/[-_]/).includes("bodyweight"));

/**
 * The sets as the batch RPC the logger fills a session from a plan with takes them. Every set is `main`: that is what the logger's own free-session cards (`FreestyleMovementCard`, `SessionLogClient`) start every set as, whatever the
 * movement; nothing in them, in `startQuickStrengthSession` or in `repeatRecentSession` (which copies no sets) picks a kind from the movement, and the athlete changes it by hand. Only a generated session gets `accessory` or
 * `tendon`, from the planner's slot for the movement. So a coach-saved curl is `main`, as one logged by hand is, and the coach's lift progress (`mainSets`) reads it as it reads that.
 */
export const setPayload = (sessionId: string, set: SetRow): Record<string, unknown> => ({
  session_id: sessionId, movement_id: set.movementId, set_kind: "main", weight_kg: set.weightKg, reps: set.reps, duration_sec: set.durationSec, distance_m: set.distanceM, rpe: set.rpe, client_log_id: set.clientLogId,
});

/** Postgres's code for a unique index refusing a second row. */
const UNIQUE_VIOLATION = "23505";

/**
 * Writes a workout with the athlete's own client and the logger's own calls, so that row-level security scopes every write and the session is completed as a logged one is: a free session row (the one `startSession` makes, with
 * the id the proposal names), its movements (`add_session_movement`), its sets in one `insert_set_logs_with_bw_progress` call, its cardio through `addCardioBlock`, and `completeSessionResult`.
 */
export function workoutWriter(own: SupabaseClient, userId: string, actions: LoggerActions): WorkoutWriter {
  return {
    async movements(slugs) {
      const [{ data, error }, privateRows] = await Promise.all([
        own.from("movements").select("id, slug, body_weight_loaded, equipment").is("user_id", null).in("slug", [...slugs]),
        privateMovementRows(own, userId, slugs),
      ]);
      if (error || !privateRows) return null;
      const rows = [...(data ?? []).filter((row) => !row.slug.startsWith("coach-")), ...privateRows];
      return Object.fromEntries(rows.map((row): [string, MovementRef] => [String(row.slug), { id: String(row.id), bodyweight: ownWeight(row) }]));
    },

    async startSession({ id, title, performedAt }) {
      const made = await own.from("sessions").insert({ id, user_id: userId, title, performed_at: performedAt }).select("id").single();
      if (!made.error) return { status: "created", performedAt };
      if (made.error.code !== UNIQUE_VIOLATION) return { status: "failed" };
      const found = await own.from("sessions").select("id, deleted_at, performed_at").eq("id", id).eq("user_id", userId).maybeSingle();
      if (found.error || !found.data) return { status: "failed" };
      return found.data.deleted_at ? { status: "gone" } : { status: "found", performedAt: new Date(String(found.data.performed_at)).toISOString() };
    },

    async addMovement(sessionId, movementId) {
      // The logger's RPC is not safe to call again for a movement the session has: the update it does on a conflict is refused by row-level security, which has no update policy for the table. So a movement that is there is not added.
      const there = async () => own.from("session_movements").select("movement_id").eq("session_id", sessionId).eq("movement_id", movementId).maybeSingle();
      const found = await there();
      if (found.error) return false;
      if (found.data) return true;
      const { error } = await own.rpc("add_session_movement", { p_session_id: sessionId, p_movement_id: movementId, p_user_id: userId });
      // Another save at the same moment may have added it between the two.
      return !error || (await there()).data !== null;
    },

    async addSets(sessionId, sets) {
      const { error } = await own.rpc("insert_set_logs_with_bw_progress", { p_set_logs: sets.map((set) => setPayload(sessionId, set)) });
      return !error;
    },

    async addCardio(block: CardioRow) {
      const form = new FormData();
      form.set("sessionId", block.sessionId);
      if (block.movementId !== null) form.set("movementId", block.movementId);
      form.set("modality", block.modality);
      form.set("durationSec", String(block.durationSec));
      if (block.distanceKm !== null && block.distanceKm > 0) form.set("distanceKm", String(block.distanceKm));
      form.set("clientLogId", block.clientLogId);
      const result = await actions.addCardioBlock(form);
      return result.ok === true;
    },

    async complete(sessionId, notes, entryId) {
      const result = await actions.completeSessionResult(sessionId, notes, entryId);
      // A workout that is complete and whose program could not be reconciled is complete: the logger says the same and asks for the retry of what is left.
      return result.ok === true || result.workoutSaved === true;
    },

    async setDuration(sessionId, minutes) {
      const { error } = await own.from("sessions").update({ duration_min: minutes }).eq("id", sessionId).eq("user_id", userId);
      return !error;
    },
  };
}
