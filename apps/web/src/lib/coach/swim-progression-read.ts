import type { SupabaseClient } from "@supabase/supabase-js";
import { loadSwimHistory, swimToday } from "@/lib/swim/queries";
import { listSwimPlans, listSwimWorkouts } from "@/lib/swim/storage";
import { SWIM_EFFORT_DAYS, type ReplyStore } from "./reply-store";
import { swimProgressionOf, type SwimProgression } from "./swim-progression";

/** The weeks of swims already asked about, read as far back as one is asked and more besides. */
export const effortsAsked = (replies: Pick<ReplyStore, "swimEffortsAsked">, now: Date): (() => Promise<string[]>) =>
  () => replies.swimEffortsAsked(new Date(now.getTime() - SWIM_EFFORT_DAYS * 86_400_000).toISOString(), 200);

/**
 * Reads, with the athlete's own client, the week of swims to ask about or the swimming module's recommendation for the week ahead. The module holds one active plan; with none, there is nothing to show. A week asked about already is
 * not asked again, and a week whose asking cannot be read is not asked: the read fails.
 */
export async function swimProgressionRead(own: SupabaseClient, userId: string, asked: () => Promise<string[]>): Promise<SwimProgression | null> {
  const plan = (await listSwimPlans(own)).find((row) => row.user_id === userId && row.status === "active");
  if (!plan) return null;
  const workouts = (await listSwimWorkouts(own, plan.id)).filter((row) => row.user_id === userId);
  const [history, { today }, kept] = await Promise.all([loadSwimHistory(own, workouts), swimToday(own, userId), asked()]);
  return swimProgressionOf({ plan, history, today, asked: new Set(kept) });
}
