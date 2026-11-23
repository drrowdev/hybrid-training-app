/**
 * Program progression — advance a platform program's instance after a session is
 * logged, and persist its program-owned recommendations.
 *
 * Called before completion is acknowledged. For ARCHETYPE blocks (no
 * `program_instances` row) it is a no-op, so the legacy path is untouched. For a
 * platform block it:
 *   1. reads the engine instance + the completed session's engine `ref`
 *      (stored on `planned_sessions.prescription.programRef`),
 *   2. rebuilds the `LoggedSession` from `set_logs` (mapping each set's movement
 *      back to its engine key),
 *   3. calls `engine.onSessionLogged(instance, log, ctx)`,
 *   4. persists the (possibly advanced) instance back to `program_instances`, and
 *   5. inserts the returned recommendations into `program_recommendations`
 *      (dedup per block+kind). Legacy `tm-bump`s retain the generic
 *      AMRAP→`tm_suggestions` banner; typed programs keep their own advice.
 *
 * User-scoped client only. The caller reports deferred failures; the atomic
 * path refuses late completions and retries an instance changed by another log.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { LoggedSession, LoggedSet, ProgramRecommendation } from "@hta/program-core";
import type { Prescription } from "@hta/db";
import { COACH_PROGRAM_ID } from "@hta/domain";
import { getNativeProgramEngine, getProgramEngine } from "./registry";
import { buildPlatformContext } from "./context";
import { engineKeyForSlug } from "./movement-keys";
import { isMissingScheduleFunction } from "@/lib/schedule/storage";
import { loadBlockProgramKinds } from "@/lib/programs/ownership";

type Db = Pick<SupabaseClient, "from" | "rpc">;

// Legacy tm-bumps retain their existing account-level workflow.
const SURFACED_KINDS = new Set<ProgramRecommendation["kind"]>([
  "tm-test",
  "tm-reset",
  "next-block",
  "deload",
  "info",
]);

type ProgressionArgs = {
  supabase: Db;
  userId: string;
  sessionId: string;
  blockId: string;
  performedAt?: string;
};

export async function applyProgramProgression(args: ProgressionArgs): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (await applyProgressionAttempt(args) !== "stale") return;
  }
  throw new Error("Program progression changed during completion. Retry saving the workout.");
}

async function applyProgressionAttempt(args: ProgressionArgs): Promise<"stale" | void> {
  const { supabase, userId, sessionId, blockId, performedAt } = args;

  // Active program instance for this block? If not, it's an archetype block.
  const { data: pi, error: instanceError } = await supabase
    .from("program_instances")
    .select("id, program_id, instance")
    .eq("user_id", userId)
    .eq("block_id", blockId)
    .eq("status", "active")
    .is("deleted_at", null)
    .maybeSingle();
  if (instanceError) throw new Error("Could not read program progression.", { cause: instanceError });
  if (!pi) return;

  const engine = getProgramEngine(pi.program_id as string);
  if (!engine && pi.program_id !== "authored" && pi.program_id !== COACH_PROGRAM_ID && !getNativeProgramEngine(pi.program_id)) {
    if ((await loadBlockProgramKinds(supabase, userId, [blockId])).get(blockId) == null) return;
    throw new Error("This program's progression is unavailable.");
  }

  // The engine ref lives on the completed planned session's prescription.
  const { data: planned, error: plannedError } = await supabase
    .from("planned_sessions")
    .select("prescription")
    .eq("completed_session_id", sessionId)
    .eq("user_id", userId)
    .eq("block_id", blockId)
    .maybeSingle();
  if (plannedError) throw new Error("Could not read the completed workout.", { cause: plannedError });
  const programRef = (planned?.prescription as Prescription | null)?.programRef;
  if (!planned) throw new Error("The completed workout is no longer linked to this program.");
  let nextInstance = pi.instance;
  let recommendations: ProgramRecommendation[] = [];

  if (engine && programRef) {
    const { data: rawSets, error: setsError } = await supabase
      .from("set_logs")
      .select("weight_kg, reps, rpe, set_kind, notes, prescription_item_index, movement:movements(slug)")
      .eq("session_id", sessionId)
      .eq("skipped", false);
    if (setsError) throw new Error("Could not read the workout sets.", { cause: setsError });

    const items = (planned.prescription as Prescription | null)?.items ?? [];
    const sets: LoggedSet[] = [];
    for (const r of (rawSets ?? []) as unknown as RawSetRow[]) {
      const slug = r.movement?.slug;
      const key = slug ? engineKeyForSlug(slug) : undefined;
      const weightKg = r.weight_kg == null ? 0 : Number(r.weight_kg);
      const reps = r.reps == null ? 0 : Number(r.reps);
      if (reps <= 0) continue;
      const idx = r.prescription_item_index;
      const isAmrap =
        (typeof idx === "number" && items[idx]?.isAmrap === true) ||
        /amrap/i.test(r.notes ?? "");
      sets.push({
        ...(key ? { movement: key } : {}),
        weightKg,
        reps,
        ...(r.rpe == null ? {} : { rpe: Number(r.rpe) }),
        ...(isAmrap ? { isAmrap: true } : {}),
      });
    }

    const { ctx } = await buildPlatformContext(supabase, userId);
    const log: LoggedSession = {
      ref: programRef,
      performedAt: performedAt ?? new Date().toISOString(),
      sets,
    };
    ({ instance: nextInstance, recommendations } = engine.onSessionLogged(pi.instance, log, ctx));
  }
  const typedBump = recommendations.some((r) => r.kind === "tm-bump") &&
    (await loadBlockProgramKinds(supabase, userId, [blockId])).get(blockId) != null;
  const toSurface = recommendations
    .filter((r) => SURFACED_KINDS.has(r.kind) || (typedBump && r.kind === "tm-bump"))
    .map((r, index) => typedBump && r.kind === "tm-bump" ? {
      ...r, occurrenceKey: r.occurrenceKey ?? `${sessionId}:${r.data?.movement ?? index}`,
    } : r);
  const committed = await supabase.rpc("commit_program_progression", {
    p_block_id: blockId, p_instance_id: pi.id, p_session_id: sessionId,
    p_expected_instance: pi.instance, p_next_instance: nextInstance, p_recommendations: toSurface,
  });
  if (!isMissingScheduleFunction(committed.error, "commit_program_progression")) {
    if (committed.error) throw new Error("Could not save program progression.", { cause: committed.error });
    if (committed.data === "stale") return "stale";
    if (!["applied", "replayed", "inactive"].includes(committed.data)) throw new Error("Program progression was not confirmed.");
    return;
  }
  const block = await supabase.from("training_blocks").select("*").eq("id", blockId).eq("user_id", userId).maybeSingle();
  if (block.error || !block.data || block.data.program_kind) throw new Error("Program progression is temporarily unavailable.");
  if (block.data.status !== "active" || block.data.deleted_at) return;

  // Persist the advanced instance (no-op for stateless engines, but keeps the
  // contract honest for stateful ones).
  const updated = await supabase
    .from("program_instances")
    .update({ instance: nextInstance, updated_at: new Date().toISOString() })
    .eq("id", pi.id)
    .eq("user_id", userId)
    .eq("status", "active").is("deleted_at", null);
  if (updated.error) throw new Error("Could not save program progression.", { cause: updated.error });

  if (toSurface.length === 0) return;

  // Dedup by (kind, occurrence), not by kind: one `training_blocks` row holds
  // every engine block of an instance, so filtering on kind alone swallowed
  // block 2's "retest your maxes" behind block 1's. A pending row for the SAME
  // occurrence is still skipped, so re-completing a session doesn't stack nudges.
  const { data: existing, error: existingError } = await supabase
    .from("program_recommendations")
    .select("kind, occurrence_key")
    .eq("user_id", userId)
    .eq("block_id", blockId)
    .eq("status", "pending");
  if (existingError) throw new Error("Could not read program recommendations.", { cause: existingError });
  const pending = new Set(
    (existing ?? []).map((e) => `${e.kind as string}\u0000${e.occurrence_key ?? ""}`),
  );

  const rows = toSurface
    .filter((r) => !pending.has(`${r.kind}\u0000${r.occurrenceKey ?? ""}`))
    .map((r) => ({
      user_id: userId,
      program_instance_id: pi.id as string,
      block_id: blockId,
      session_id: sessionId,
      kind: r.kind,
      // Always a string: the unique index (migration 0135) is over the plain
      // column, and a NULL would make every row distinct to it.
      occurrence_key: r.occurrenceKey ?? "",
      title: r.title,
      detail: r.detail,
      data: r.data ?? null,
      status: "pending",
    }));
  if (rows.length > 0) {
    // Idempotent: the unique (user_id, block_id, kind, occurrence_key) index
    // (migration 0135) makes a concurrent re-completion a no-op rather than a
    // duplicate insert.
    const { error } = await supabase
      .from("program_recommendations")
      .upsert(rows, {
        onConflict: "user_id,block_id,kind,occurrence_key",
        ignoreDuplicates: true,
      });
    // A silent failure here means the lifter is never told to retest or deload,
    // with nothing anywhere to say why. Log it; never fail the logged session.
    if (error) console.error("program recommendation insert failed:", error.message);
  }
}

interface RawSetRow {
  weight_kg: string | number | null;
  reps: string | number | null;
  rpe: string | number | null;
  set_kind: string | null;
  notes: string | null;
  prescription_item_index: number | null;
  movement: { slug: string } | null;
}
