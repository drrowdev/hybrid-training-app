import type { SupabaseClient } from "@supabase/supabase-js";
import { resolveRegion } from "./region";
import type { LimitationFormInput } from "./schema";

/**
 * Writes to the injuries list, as the list's own form does and as the coach does when the athlete tells it of an injury: one place, so that a row is the same whichever way it was made. They run with the athlete's own client,
 * so row-level security scopes every write. Pure of cookies and paths: the form's server actions add those.
 */
export type LimitationWritten = { ok: true; id: string; created: false } | { ok: true; id: string; created: true; row: Record<string, unknown> } | { ok: false; error: string };

/**
 * Puts an injury on the list, with the event that says it started. With an `id` it is put there once: an injury that is already on the list under that id is left as it is and says it was not created, so that the same
 * request made twice is made once. A started event that cannot be written leaves the injury on the list.
 */
export async function insertLimitation(client: SupabaseClient, userId: string, input: LimitationFormInput, id?: string): Promise<LimitationWritten> {
  if (id) {
    const held = await client.from("limitations").select("id").eq("id", id).eq("user_id", userId).maybeSingle();
    if (held.error) return { ok: false, error: held.error.message };
    if (held.data) return { ok: true, id, created: false };
  }
  const { data, error } = await client
    .from("limitations")
    .insert({
      ...(id ? { id } : {}),
      user_id: userId,
      kind: input.kind,
      severity: input.severity,
      region: resolveRegion(input.region, input.affectedMuscles),
      affected_muscles: input.affectedMuscles,
      affected_movement_ids: input.affectedMovementIds,
      allowed_movement_ids: input.allowedMovementIds,
      affected_side: input.affectedSide,
      notes: input.notes ?? null,
    })
    .select("*")
    .single();
  if (error || !data) return { ok: false, error: error?.message ?? "Insert failed" };
  // Append-only audit row for the lifecycle timeline (migration 0070). Best-effort: the injury is not orphaned for it.
  const event = await client.from("limitation_events").insert({ limitation_id: data.id, user_id: userId, kind: "started" });
  if (event.error) console.warn("[limitations] started-event insert failed", event.error.message);
  return { ok: true, id: data.id, created: true, row: data };
}

/**
 * Resolves an injury, or reopens it, with the event that says so. Idempotent: an injury that is already as asked is left alone and no second event is written. Says whether it changed anything.
 */
export async function setLimitationResolved(client: SupabaseClient, userId: string, id: string, resolved: boolean, note?: string, expected?: string): Promise<{ ok: true; changed: false } | { ok: true; changed: true; version: string } | { ok: false; error: string; conflict?: true }> {
  const { data: existing, error: readError } = await client.from("limitations").select("id, resolved_at, updated_at").eq("user_id", userId).eq("id", id).maybeSingle();
  if (readError) return { ok: false, error: readError.message };
  if (!existing) return { ok: false, error: "Not found" };
  if (expected && existing.updated_at !== expected) return { ok: false, conflict: true, error: "Injury changed." };
  if ((existing.resolved_at != null) === resolved) return { ok: true, changed: false };
  const now = new Date().toISOString();
  const { data, error } = await client.from("limitations").update({ resolved_at: resolved ? now : null })
    .eq("user_id", userId).eq("id", id).eq("updated_at", existing.updated_at).select("updated_at").maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, conflict: true, error: "Injury changed." };
  const event = await client.from("limitation_events").insert({ limitation_id: id, user_id: userId, kind: resolved ? "resolved" : "reopened", occurred_at: now, note: note ?? null });
  if (event.error) console.warn(`[limitations] ${resolved ? "resolved" : "reopened"}-event insert failed`, event.error.message);
  return { ok: true, changed: true, version: data.updated_at };
}
