import type { Prescription } from "@hta/db";
import { authoredCardioModality, trainingScheduleAdvice } from "@hta/domain";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { assertCatalogMovementAllowed, deriveLimitationsContext } from "../planner/limitations-context";
import { CATALOG_SELECT, toCatalogMovement, type DbMovement } from "../planner/picker-catalog";
import { commitTrainingSchedule, loadTrainingSchedule, scheduleInputHash, scheduleRequestId, type ScheduleReview } from "../schedule/storage";
import { addDaysToYmd, daysBetweenYmd, mondayOfYmd } from "../dates";
import { COACH_PROGRAM_ID } from "./coach-program";
import { slugsOfParts } from "./layout-detail";
import { DAYS } from "./plan-eval";
import { readRecord } from "./record-reader";
import { recordedOf } from "./recorded-facts";
import { sharedSeedCatalog } from "./seed-catalog";
import { privateMovementRows } from "./movement-library";
import type { CatalogMovement } from "./session-parts";
import { linkPlanned } from "./watch-match-writer";
import { daysPerWeekOf, notAddedOf, planWeekRemoval, planWeekWrite, type StoredWeekRow, type WeekRemover, type WeekWriter, type WeekWritten, type WeekWriteOutcome, type WeekPreflight } from "./week-write";

const NAME = "Coach plan";
const INSTANCE = { version: 2, source: "coach-weeks" };
/** What the schedule commit says when a row or the schedule is no longer as it was read. */
const CHANGED = /changed|reload|review/i;

/** The kinds of cardio a program records or holds a place for, and the movement each is recorded on: the first movement of the kind in the app's own catalog, by its slug. A named default, and not the coach's choice. */
const CARDIO_KINDS = ["run", "bike", "row"] as const;
const cardioDefaults = (): Map<(typeof CARDIO_KINDS)[number], string> => {
  const out = new Map<(typeof CARDIO_KINDS)[number], string>();
  for (const entry of [...sharedSeedCatalog()].sort((a, b) => a.slug.localeCompare(b.slug))) {
    const kind = authoredCardioModality(entry.modality);
    if (kind && kind !== "ski" && !out.has(kind)) out.set(kind, entry.slug);
  }
  return out;
};

const blockRow = z.object({ id: z.string().uuid(), notes: z.string().nullable(), started_on: z.string(), weeks: z.number(), program_id: z.string().nullable(), program_kind: z.enum(["strength", "running", "hybrid"]).nullable() });
const plannedRow = z.object({
  id: z.string().uuid(), week_index: z.number(), day_index: z.number(), slot: z.string(), role: z.string(), prescription: z.custom<Prescription>((value) => typeof value === "object" && value !== null),
  completed_session_id: z.string().nullable(), skipped_at: z.string().nullable(), planned_at: z.string().nullable(), notes: z.string().nullable(),
});
const catalogRow = z.object({ id: z.string(), slug: z.string(), display_name: z.string(), pattern: z.string(), metadata: z.record(z.unknown()).nullable() }).passthrough();

/**
 * Writes an accepted week into the athlete's own program, the coach's, with the athlete's own client and the app's own schedule commit, so that row-level security scopes every write, the schedule is checked for what
 * it already holds, and a request made twice is made once. The first week accepted starts the program, replacing a program of the same kind only when the athlete has said so; later weeks are added to it. Anything that
 * stops it from being written at all, such as an account the independent programs do not cover, leaves the week open for retry.
 */
export function weekWriter(own: SupabaseClient, userId: string): WeekWriter & WeekRemover {
  async function run({ proposalId, layout, today, confirm, rules, now, reviewed, completedRuns }: Parameters<WeekWriter["write"]>[0], preflight: boolean): Promise<WeekWriteOutcome | WeekPreflight> {
      try {
        if (layout.movementReview) return { status: "failed" };
        const requestId = scheduleRequestId({ kind: "coach-week", proposalId });
        const done = await own.from("engine_override_events").select("id").eq("id", requestId).eq("user_id", userId).maybeSingle();
        if (done.error) throw new Error("replay", { cause: done.error });
        if (done.data) return preflight ? { status: "ready" } : { status: "written", added: null, notAdded: [] };

        const ready = await own.rpc("independent_programs_ready");
        if (ready.error) throw new Error("readiness", { cause: ready.error });
        if (ready.data !== true) return { status: "off" };
        const blocksResult = await own.from("training_blocks").select("id,notes,started_on,weeks,program_id,program_kind").eq("user_id", userId).eq("status", "active").is("deleted_at", null);
        if (blocksResult.error) throw new Error("blocks", { cause: blocksResult.error });
        const blocks = z.array(blockRow).parse(blocksResult.data);
        // A program from before programs had a type, or two of the same type, is for the athlete to sort out where they manage their programs.
        if (blocks.some((block) => block.program_kind === null) || blocks.filter((block) => block.program_kind === "hybrid").length > 1) return { status: "off" };
        const target = blocks.find((block) => block.program_kind === "hybrid") ?? null;
        const coach = target && target.program_id === COACH_PROGRAM_ID ? target : null;

        // What the athlete did on the days of the week that have gone is recorded in the program; a record that cannot be read leaves the week written as it would be without it.
        const record = today > layout.weekStart ? await readRecord(own, userId, layout.weekStart, now ?? new Date()) : null;
        const recorded = record ? recordedOf(record.raw, rules, layout.weekStart, today, { linked: record.linked, rejected: record.rejected }) : [];
        const defaults = cardioDefaults();
        const cardioKinds = new Set([
          ...recorded.flatMap((entry) => (entry.kind === "cardio" ? [entry.modality] : [])),
          ...DAYS.flatMap((day) => layout.days[day].flatMap((session) => (session.held === true && session.modality === "run" ? ["run" as const] : []))),
        ]);
        const upcoming = DAYS.flatMap((day, index) => addDaysToYmd(layout.weekStart, index) < today ? [] :
          layout.days[day].flatMap((session) => slugsOfParts(session.parts ?? [])));
        const slugs = [...new Set([
          ...upcoming,
          ...recorded.flatMap((entry) => (entry.kind === "strength" ? slugsOfParts(entry.parts) : [])),
          ...[...cardioKinds].flatMap((kind) => (defaults.has(kind) ? [defaults.get(kind)!] : [])),
        ])];
        const [catalogResult, limitsResult, plannedResult, snapshot, privateRows] = await Promise.all([
          slugs.length > 0 ? own.from("movements").select(`${CATALOG_SELECT},metadata`).is("user_id", null).in("slug", slugs) : Promise.resolve({ data: [], error: null }),
          own.from("limitations").select("region,kind,resolved_at,affected_muscles,affected_movement_ids,allowed_movement_ids").eq("user_id", userId).is("resolved_at", null),
          coach
            ? own.from("planned_sessions").select("id,week_index,day_index,slot,role,prescription,completed_session_id,skipped_at,planned_at,notes").eq("user_id", userId).eq("block_id", coach.id)
            : Promise.resolve({ data: [], error: null }),
          loadTrainingSchedule(own),
          privateMovementRows(own, userId, slugs),
        ]);
        if (!privateRows) throw new Error("private movements");
        if (catalogResult.error || limitsResult.error || plannedResult.error) throw new Error("reads", { cause: catalogResult.error ?? limitsResult.error ?? plannedResult.error });

        // A movement the athlete's limitations rule out is not in the catalog the week is built from, so a session that uses it is left out and named.
        const limits = deriveLimitationsContext(limitsResult.data ?? []);
        const entries = [...(catalogResult.data ?? []).filter((row) => !row.slug.startsWith("coach-")), ...privateRows];
        const allowed = entries.filter((row) => { try { assertCatalogMovementAllowed(toCatalogMovement(row as DbMovement), limits); return true; } catch { return false; } });
        if (upcoming.some((key) => key.startsWith("coach-") && !allowed.some((row) => row.slug === key))) return { status: "failed" };
        const catalog: CatalogMovement[] = z.array(catalogRow).parse(allowed).map((row) => ({
          id: row.id, slug: row.slug, displayName: row.display_name, pattern: row.pattern, modality: authoredCardioModality(row.metadata?.modality),
        }));
        const existing: StoredWeekRow[] = z.array(plannedRow).parse(plannedResult.data);
        const cardioSlug = (kind: (typeof CARDIO_KINDS)[number]): string | undefined => { const slug = defaults.get(kind); return slug && catalog.some((entry) => entry.slug === slug) ? slug : undefined; };

        const decision = planWeekWrite({ layout, block: coach ? { id: coach.id, startedOn: coach.started_on, weeks: coach.weeks } : null, existing, today, catalog, proposalId, recorded, cardioSlug });
        const skipped = decision.status === "plan" ? decision.plan.skipped : decision.skipped;
        if (decision.status === "before_start" || (preflight && skipped.some((entry) => entry.date >= today && entry.reason === "cannot_build"))) return { status: "failed" };
        if (decision.status !== "plan") return preflight ? { status: "ready" } : { status: "written", added: [], notAdded: notAddedOf(decision.skipped) };
        const { plan } = decision;

        // A day that has gone holds a row for the session that was done on it, so that session is what that row overlaps: only the days still to come are put to the athlete.
        const advice = trainingScheduleAdvice(snapshot.entries, plan.insertions.map((row) => row.date),
          target ? { source: "primary", programId: target.id, retainExistingOverlaps: coach !== null } : undefined);
        const runs = plan.insertions.some(({ date, prescription }) => date === today && prescription.meta?.coachSession?.modality === "run")
          ? completedRuns ?? [] : [];
        const ahead = advice.overlaps.filter((entry) => entry.date >= today && !runs.some((run) =>
          (entry.source === "session" && entry.id === run.sessionId) || (entry.source === "primary" && entry.id === run.plannedId)));
        // A linked import changes the revision. Carry confirmation across only the expected swim changes, never a different replacement or another overlap.
        const linked = DAYS.flatMap((day, index) => layout.days[day].filter((session) => session.setBy === "swim_plan")
          .map((session) => ({ date: addDaysToYmd(layout.weekStart, index), title: session.title })))
          .filter((swim) => plan.insertions.some((row) => row.date === swim.date));
        const others = ahead.filter((entry) => entry.source !== "swim" || !linked.some((swim) => swim.date === entry.date));
        const overlaps = [...(preflight ? [...others, ...linked] : ahead),
          ...runs.map((run) => ({ date: today, title: `${run.minutes} min run already logged` }))];
        const replaces = target && !coach ? target : null;
        const scope = JSON.stringify({ replaces: replaces?.id, others, linked, runs });
        // The schedule revision alone doesn't change when a watch run arrives.
        // Bind the confirmation to both, but keep the database's own revision for commit.
        const revision = runs.length ? scheduleInputHash([snapshot.revision, proposalId, today, runs]).slice(0, 32) : snapshot.revision;
        const needsReview = replaces !== null || overlaps.length > 0;
        const confirmed = (confirm?.revision === revision || reviewed === scope) && (!replaces || confirm?.replaceBlockId === replaces.id) && (overlaps.length === 0 || confirm?.acceptOverlap === true);
        if (needsReview && !confirmed) {
          return {
            status: "review", revision, replaces: replaces ? replaces.notes ?? "Current program" : null, replacesBlockId: replaces?.id ?? null,
            overlaps: overlaps.map((entry) => ({ date: entry.date, title: entry.title })),
          };
        }

        if (preflight) return { status: "ready", reviewed: scope };
        const review: ScheduleReview = { revision: snapshot.revision, requestId, acceptOverlap: confirm?.acceptOverlap === true || (advice.overlaps.length > 0 && ahead.length === 0), ...(replaces ? { replaceBlockId: replaces.id } : {}) };
        // Matching runs immediately after the write. An explicitly additional
        // run cannot be fulfilled by a workout that preceded its confirmation.
        const matchAfter = runs.length ? (now ?? new Date()).toISOString() : null;
        const inserted = plan.insertions.map(({ ref: _ref, date, linkSessionId: _link, ...row }) => {
          const { prescription } = row;
          const coachSession = prescription.meta?.coachSession;
          if (!matchAfter || date !== today || coachSession?.modality !== "run") return row;
          return { ...row, prescription: { ...prescription, meta: { ...prescription.meta, coachSession: { ...coachSession, matchAfter } } } };
        });
        const metadata = { weeks: plan.weeks, days_per_week: daysPerWeekOf(plan.trainingDays), day_index_overrides: { days: plan.trainingDays, twoADay: plan.twoADay }, cardio_source: "internal", notes: NAME };
        const setup = { version: 1, source: "coach-weeks", startedOn: plan.startedOn };
        const result = coach
          ? await commitTrainingSchedule(own, "primary-update", {
            p_block_id: coach.id, programKind: "hybrid", p_strength_updates: [],
            p_deletions: plan.deletions.map((row) => ({ id: row.id, weekIndex: row.week_index, dayIndex: row.day_index, slot: row.slot, role: row.role, currentPrescription: row.prescription })),
            p_insertions: inserted, p_block_metadata: metadata, p_tm_percents: [],
            p_program_instance: { instance: INSTANCE, setup_input: setup, display_name: NAME, customization_version: 1 },
          }, review, { kind: "coach-week", proposalId })
          : await commitTrainingSchedule(own, "primary-create", {
            p_block: { ...metadata, program_kind: "hybrid", program_id: COACH_PROGRAM_ID, program_family: COACH_PROGRAM_ID, started_on: plan.startedOn, allows_two_a_days: plan.twoADay, accessory_volume: "medium" },
            p_planned_sessions: inserted, p_tm_percents: [],
            p_program_instance: { program_id: COACH_PROGRAM_ID, program_family: COACH_PROGRAM_ID, display_name: NAME, customization_version: 1, instance: INSTANCE, setup_input: setup },
            p_rehab_bindings: [],
          }, review, { kind: "coach-week", proposalId });
        if (result.error) throw new Error("commit", { cause: result.error });
        // A session of theirs that a recorded row stands for is what marks it done: the row is read back by its place in the program and linked, and a link that fails is left for the athlete to make by hand and does not undo the week.
        await linkRecorded(own, userId, plan.weekIndex, plan.insertions).catch((error: unknown) => console.error(JSON.stringify({ event: "coach_week_link_failed", detail: error instanceof Error ? error.message.slice(0, 200) : null })));
        const written: WeekWritten = { added: plan.insertions.map((row) => ({ date: row.date, title: row.title })), notAdded: notAddedOf(plan.skipped) };
        return { status: "written", ...written };
      } catch (error) {
        const cause = error instanceof Error && typeof error.cause === "object" && error.cause !== null ? error.cause as { code?: unknown; message?: unknown } : {};
        console.error(JSON.stringify({ event: "coach_week_write_failed", step: error instanceof Error ? error.message : "unknown", code: typeof cause.code === "string" ? cause.code : null, detail: typeof cause.message === "string" ? cause.message.slice(0, 200) : null }));
        return { status: "failed" };
      }
  }
  return {
    async preflight(args) {
      const result = await run(args, true);
      return result.status === "written" ? { status: "failed" } : result;
    },
    async write(args) {
      const result = await run(args, false);
      return result.status === "ready" ? { status: "failed" } : result;
    },

    /**
     * Takes what one accepted week wrote back out of the coach's program with the same schedule commit that wrote it, as the deletions of that week's own sessions and nothing else: the rows that carry the layout's id, still exactly as they were
     * written, since the database refuses to delete a row that has been started, moved, skipped, written on or changed. What the athlete has touched stays. One request id belongs to a proposal, so a request made twice is made once.
     */
    async remove({ proposalId, weekStart }) {
      try {
        const requestId = scheduleRequestId({ kind: "coach-week-undo", proposalId });
        const done = await own.from("engine_override_events").select("id").eq("id", requestId).eq("user_id", userId).maybeSingle();
        if (done.error) throw new Error("replay", { cause: done.error });
        if (done.data) return { status: "removed", removed: 0, kept: 0 };

        const ready = await own.rpc("independent_programs_ready");
        if (ready.error || ready.data !== true) return { status: "off" };
        const blockResult = await own.from("training_blocks").select("id,notes,started_on,weeks,program_id,program_kind").eq("user_id", userId).eq("program_id", COACH_PROGRAM_ID).eq("status", "active").is("deleted_at", null).maybeSingle();
        if (blockResult.error) throw new Error("block", { cause: blockResult.error });
        if (!blockResult.data) return { status: "nothing" };
        const block = blockRow.parse(blockResult.data);
        const weekIndex = daysBetweenYmd(mondayOfYmd(block.started_on), weekStart) / 7;
        if (!Number.isInteger(weekIndex) || weekIndex < 0) return { status: "nothing" };
        const [plannedResult, snapshot] = await Promise.all([
          own.from("planned_sessions").select("id,week_index,day_index,slot,role,prescription,completed_session_id,skipped_at,planned_at,notes").eq("user_id", userId).eq("block_id", block.id),
          loadTrainingSchedule(own),
        ]);
        if (plannedResult.error) throw new Error("planned", { cause: plannedResult.error });
        const decision = planWeekRemoval({ proposalId, weekIndex, existing: z.array(plannedRow).parse(plannedResult.data) });
        if (decision.status === "nothing") return { status: "nothing" };
        if (decision.status === "touched") return { status: "changed" };
        const { plan } = decision;

        const review: ScheduleReview = { revision: snapshot.revision, requestId, acceptOverlap: false };
        const metadata = { weeks: block.weeks, days_per_week: daysPerWeekOf(plan.trainingDays), day_index_overrides: { days: plan.trainingDays, twoADay: plan.twoADay }, cardio_source: "internal", notes: NAME };
        const setup = { version: 1, source: "coach-weeks", startedOn: block.started_on };
        const result = await commitTrainingSchedule(own, "primary-update", {
          p_block_id: block.id, programKind: "hybrid", p_strength_updates: [],
          p_deletions: plan.deletions.map((row) => ({ id: row.id, weekIndex: row.week_index, dayIndex: row.day_index, slot: row.slot, role: row.role, currentPrescription: row.prescription })),
          p_insertions: [], p_block_metadata: metadata, p_tm_percents: [],
          p_program_instance: { instance: INSTANCE, setup_input: setup, display_name: NAME, customization_version: 1 },
        }, review, { kind: "coach-week-undo", proposalId });
        if (result.error) {
          // A schedule or a session that moved since the page was drawn is the athlete's change, and is not taken out from under them.
          if (result.error.code === "40001" || CHANGED.test(result.error.message ?? "")) return { status: "changed" };
          throw new Error("commit", { cause: result.error });
        }
        return { status: "removed", removed: plan.deletions.length, kept: plan.kept };
      } catch (error) {
        const cause = error instanceof Error && typeof error.cause === "object" && error.cause !== null ? error.cause as { code?: unknown; message?: unknown } : {};
        console.error(JSON.stringify({ event: "coach_week_remove_failed", step: error instanceof Error ? error.message : "unknown", code: typeof cause.code === "string" ? cause.code : null, detail: typeof cause.message === "string" ? cause.message.slice(0, 200) : null }));
        return { status: "failed" };
      }
    },
  };
}

/** Marks the recorded rows of the week that stand for a session of the athlete's own done by that session. */
async function linkRecorded(own: SupabaseClient, userId: string, weekIndex: number, rows: readonly { week_index: number; day_index: number; slot: string; linkSessionId?: string }[]): Promise<void> {
  const links = rows.filter((row) => row.linkSessionId !== undefined);
  if (links.length === 0) return;
  const block = await own.from("training_blocks").select("id").eq("user_id", userId).eq("program_id", COACH_PROGRAM_ID).eq("status", "active").is("deleted_at", null).maybeSingle();
  if (block.error || !block.data) throw new Error("block");
  const planned = await own.from("planned_sessions").select("id, day_index, slot").eq("user_id", userId).eq("block_id", block.data.id).eq("week_index", weekIndex);
  if (planned.error) throw new Error("planned");
  for (const row of links) {
    const found = (planned.data ?? []).find((entry) => entry.day_index === row.day_index && entry.slot === row.slot);
    if (found) await linkPlanned(own, userId, String(found.id), row.linkSessionId!);
  }
}
