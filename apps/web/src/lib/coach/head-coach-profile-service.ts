import type { SupabaseClient } from "@supabase/supabase-js";
import { refreshRecord } from "../../../../coach/src/training";
import { coachStore } from "./coach-store";
import { goalEditor } from "./head-coach-goal-edit";
import { goalSnapshot, type GoalRequest } from "./head-coach-goals";
import { JournalConflict, journalStore, plannerOf, standingOf, type JournalStore } from "./head-coach-journal";
import { editLimit, readLimits } from "./head-coach-limit-edit";
import type { LimitRequest } from "./head-coach-limits";
import { liveRecord, trainingRef } from "./head-coach-live";
import { readHeadCoachRecord } from "./head-coach-record";
import { TellError } from "./tell";

export class ProfileSharingRequired extends Error {}
export class ProfileSaveUnconfirmed extends Error {}
type Saved = NonNullable<Awaited<ReturnType<JournalStore["read"]>>>;

type ProfileRequest = { section: "goals"; input?: GoalRequest } | { section: "limits"; input?: LimitRequest; bookingTimes?: boolean };

export async function headCoachProfile(own: SupabaseClient, admin: () => SupabaseClient, userId: string,
  now: Date, request: ProfileRequest) {
  const state = await coachStore(own, userId).state();
  if (!state?.shared) throw new ProfileSharingRequired();
  if (state.storagePending || !state.updatedAt) throw new JournalConflict();
  const store = journalStore(own, admin, userId);
  const saved = await store.read();
  if (!saved || plannerOf(saved) !== "head" || (saved.definition.leaseUntil ?? 0) > Date.now()) throw new JournalConflict();
  const current = await readHeadCoachRecord(own, userId, state.intake, now);
  const { source } = current;
  const settings = source.tables.priority_events;
  function view(intake: Record<string, unknown>, projection: ReturnType<typeof source.projectGoals>) {
    const record = liveRecord(projection.athlete, userId);
    const editor = request.section === "goals" ? goalEditor(intake, settings, record.athlete, projection.origins) : undefined;
    const read = (journal: Saved, updatedAt: string) => {
      const { pending, draft } = journal.definition.state;
      const basis = [journal.version, updatedAt, record.revision, pending, draft, settings];
      const version = trainingRef(userId, JSON.stringify(editor ? basis : ["limits", ...basis]));
      if (!editor) return readLimits(intake, record.athlete, journal.definition.state, version,
        request.section === "limits" && request.bookingTimes ? projection.programBookings : undefined);
      return goalSnapshot.parse({ version, asOf: record.athlete.asOf, pending: !!pending, goals: editor.rows });
    };
    return { record, read, editor };
  }
  const before = view(state.intake, current);
  const seen = before.read(saved, state.updatedAt);
  if (!request.input) return seen;
  if (request.input.version !== seen.version) throw new JournalConflict();
  const intake = request.section === "limits"
    ? editLimit(state.intake, request.input.change, before.record.athlete, saved.definition.state, current.programBookings)
    : before.editor!.apply(request.input.change);
  const after = view(intake, source.projectGoals(intake));
  if (request.section === "goals") {
    const { action } = request.input.change;
    const expected = before.record.athlete.goals.length + (action === "create" ? 1 : action === "remove" ? -1 : 0);
    if (after.record.athlete.goals.length !== expected) throw new TellError("Choose a date without a completed event.");
  }

  // Fence planner switches, consultations and approvals across the intake CAS. Never retire a draft on a lost write.
  const original = saved.definition;
  const claim = await store.replace(saved.version, { ...original, leaseUntil: Date.now() + 120_000 });
  let updatedAt: string;
  try {
    // 0178: NULL asks the trigger to stamp a versioned write, including when the roadmap has an archive.
    const { data, error } = await admin().from("coach_state").update({ intake, updated_at: null })
      .eq("user_id", userId).eq("shared", true).eq("updated_at", state.updatedAt).select("updated_at").maybeSingle();
    if (error) throw Error("Couldn’t save profile.");
    if (!data) throw new JournalConflict();
    updatedAt = data.updated_at;
  } catch (error) {
    await store.replace(claim.version, original);
    throw error;
  }
  try {
    const next = await store.replace(claim.version, {
      ...original, state: refreshRecord(original.state, false),
      basis: original.basis === before.record.basis || original.basis === before.record.legacyBasis ? after.record.basis : original.basis,
      standing: standingOf(after.record.athlete),
    });
    return after.read(next, updatedAt);
  } catch (cause) {
    // The intake CAS already committed. Do not present this as a rejected edit or retry the mutation.
    throw new ProfileSaveUnconfirmed("Refresh profile after the journal write.", { cause });
  }
}
