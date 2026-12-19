import type { SupabaseClient } from "@supabase/supabase-js";

type Job = "note" | "week";
type Outcome = { ok: boolean; status: string; code?: string; sessionEnded?: false };
export type ScheduledFailure = { at: string; code: string };

/** Keep only the operational outcome, even when the owner's session couldn't be opened. */
export async function recordSchedule(client: SupabaseClient, userId: string, job: Job, result: Outcome) {
  const { error } = await client.from("coach_memory").insert({
    user_id: userId, kind: "action", source: "app", topic: `scheduled-${job}`,
    data: { ok: result.ok, status: result.status, code: result.code ?? result.status },
  });
  if (error) throw new Error("Could not save the scheduled coach outcome.");
}

export async function scheduledFailure(client: SupabaseClient, userId: string, job: Job): Promise<ScheduledFailure | null> {
  const { data, error } = await client.from("coach_memory").select("recorded_at, data")
    .eq("user_id", userId).eq("kind", "action").eq("topic", `scheduled-${job}`)
    .order("recorded_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error("Could not read the scheduled coach outcome.");
  if (data?.data?.ok !== false || ["made", "already", "written", "swim_questions", "nothing_new"].includes(data.data.status)) return null;
  return { at: data.recorded_at, code: data.data.code };
}
