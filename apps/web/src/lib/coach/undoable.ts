import type { SupabaseClient } from "@supabase/supabase-js";
import { addDaysToYmd } from "../dates";
import type { StoredSwimProposal, StoredWeekProposal } from "./reply-store";
import { isPlanOf, type ActiveSwimPlan } from "./swim-writer";
import { touched, type StoredWeekRow } from "./week-write";

/** The most accepted weeks looked at, newest first: an acceptance further back is not one the page offers to take back. */
export const UNDOABLE_WEEKS = 3;

const isRow = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * The accepted weeks that can still be taken back out of the athlete's plan: a week that is not over, with at least one session its acceptance wrote that the athlete has not touched. It is read from the plan itself, by the layout's id
 * that each session it wrote carries, so a week that was never written, or whose sessions the athlete has since removed or done, is not offered. A read that fails offers nothing.
 */
export async function undoableWeeks(own: SupabaseClient, userId: string, proposals: readonly StoredWeekProposal[], today: string): Promise<ReadonlySet<string>> {
  const found = new Set<string>();
  const candidates = proposals.filter((proposal) => proposal.status === "approved" && addDaysToYmd(proposal.weekStart, 6) >= today).slice(-UNDOABLE_WEEKS);
  for (const proposal of candidates) {
    const { data, error } = await own.from("planned_sessions").select("id,week_index,day_index,slot,role,prescription,completed_session_id,skipped_at,planned_at,notes")
      .eq("user_id", userId).eq("prescription->meta->coachSession->>proposalId", proposal.id);
    if (error || !Array.isArray(data)) continue;
    const rows = data.filter((row): row is StoredWeekRow => isRow(row) && isRow(row["prescription"]));
    if (rows.some((row) => !touched(row))) found.add(proposal.id);
  }
  return found;
}

/**
 * The accepted swimming plans that can still be taken back: the plan is active and none of its swims has been started. A plan the athlete has begun swimming, paused, finished or archived is theirs. A read that fails offers nothing.
 */
export async function undoableSwimPlans(own: SupabaseClient, userId: string, proposals: readonly StoredSwimProposal[]): Promise<ReadonlySet<string>> {
  const found = new Set<string>();
  const accepted = proposals.filter((proposal) => proposal.status === "approved" && proposal.plan !== null);
  if (accepted.length === 0) return found;
  const active = await own.from("swim_plans").select("id, revision, definition").eq("user_id", userId).eq("status", "active");
  if (active.error || !Array.isArray(active.data)) return found;
  for (const proposal of accepted) {
    const row = active.data.map((entry) => entry as unknown as ActiveSwimPlan).find((entry) => isPlanOf(entry, proposal.plan!));
    if (!row) continue;
    const begun = await own.from("swim_workouts").select("id").eq("user_id", userId).eq("plan_id", row.id).neq("status", "scheduled").limit(1);
    if (!begun.error && (begun.data ?? []).length === 0) found.add(proposal.id);
  }
  return found;
}
