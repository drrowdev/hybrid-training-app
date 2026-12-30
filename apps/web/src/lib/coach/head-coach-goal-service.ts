import type { SupabaseClient } from "@supabase/supabase-js";
import { refreshRecord } from "../../../../coach/src/training";
import { coachStore } from "./coach-store";
import { goalEditor } from "./head-coach-goal-edit";
import { goalSnapshot, type GoalRequest, type GoalSnapshot } from "./head-coach-goals";
import { JournalConflict, journalStore, plannerOf, type JournalStore } from "./head-coach-journal";
import { liveRecord, trainingRef } from "./head-coach-live";
import { readHeadCoachRecord } from "./head-coach-record";
import { TellError } from "./tell";

export class GoalSharingRequired extends Error {}
export class GoalSaveUnconfirmed extends Error {}
type Saved = NonNullable<Awaited<ReturnType<JournalStore["read"]>>>;

export async function headCoachGoals(own: SupabaseClient, admin: () => SupabaseClient, userId: string,
  now: Date, input?: GoalRequest): Promise<GoalSnapshot> {
  const state = await coachStore(own, userId).state();
  if (!state?.shared) throw new GoalSharingRequired();
  if (state.storagePending || !state.updatedAt) throw new JournalConflict();
  const store = journalStore(own, admin, userId);
  const saved = await store.read();
  if (!saved || plannerOf(saved) !== "head" || (saved.definition.leaseUntil ?? 0) > Date.now()) throw new JournalConflict();
  const current = await readHeadCoachRecord(own, userId, state.intake, now);
  const { source } = current;
  const settings = source.tables.priority_events;
  function view(intake: Record<string, unknown>, projection: ReturnType<typeof source.projectGoals>) {
    const record = liveRecord(projection.athlete, userId);
    const editor = goalEditor(intake, settings, record.athlete, projection.origins);
    const read = (journal: Saved, updatedAt: string) => {
      const { pending, draft } = journal.definition.state;
      const version = trainingRef(userId, JSON.stringify([journal.version, updatedAt, record.revision, pending, draft, settings]));
      return goalSnapshot.parse({ version, asOf: record.athlete.asOf, pending: !!pending, goals: editor.rows });
    };
    return { record, read, apply: editor.apply };
  }
  const before = view(state.intake, current);
  const seen = before.read(saved, state.updatedAt);
  if (!input) return seen;
  if (input.version !== seen.version || (seen.pending && !input.discardPending)) throw new JournalConflict();
  const intake = before.apply(input.change);
  const after = view(intake, source.projectGoals(intake));
  const expected = seen.goals.length + (input.change.action === "create" ? 1 : input.change.action === "remove" ? -1 : 0);
  if (after.record.athlete.goals.length !== expected) throw new TellError("Choose a date without a completed event.");

  // Fence planner switches, consultations and approvals across the intake CAS. Never retire a draft on a lost write.
  const original = saved.definition;
  const claim = await store.replace(saved.version, { ...original, leaseUntil: Date.now() + 120_000 });
  let updatedAt: string;
  try {
    // 0178: NULL asks the trigger to stamp a versioned write, including when the roadmap has an archive.
    const { data, error } = await admin().from("coach_state").update({ intake, updated_at: null })
      .eq("user_id", userId).eq("shared", true).eq("updated_at", state.updatedAt).select("updated_at").maybeSingle();
    if (error) throw Error("Couldn’t save goals.");
    if (!data) throw new JournalConflict();
    updatedAt = data.updated_at;
  } catch (error) {
    await store.replace(claim.version, original);
    throw error;
  }
  try {
    const next = await store.replace(claim.version, {
      ...original, state: refreshRecord(original.state, false),
      basis: original.basis === before.record.basis ? after.record.basis : original.basis,
    });
    return after.read(next, updatedAt);
  } catch (cause) {
    // The intake CAS already committed. Do not present this as a rejected edit or retry the mutation.
    throw new GoalSaveUnconfirmed("Refresh goals after the journal write.", { cause });
  }
}
