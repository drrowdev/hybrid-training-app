import type { Prescription } from "@hta/db";
import { authoredCardioModality, trainingScheduleAdvice } from "@hta/domain";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { assertCatalogMovementAllowed, deriveLimitationsContext } from "../planner/limitations-context";
import { CATALOG_SELECT, toCatalogMovement, type DbMovement } from "../planner/picker-catalog";
import { commitTrainingSchedule, loadTrainingSchedule, scheduleRequestId, type ScheduleReview } from "../schedule/storage";
import { COACH_PROGRAM_ID } from "./coach-program";
import { slugsOfParts } from "./layout-detail";
import { DAYS } from "./plan-eval";
import type { CatalogMovement } from "./session-parts";
import { daysPerWeekOf, notAddedOf, planWeekWrite, type StoredWeekRow, type WeekWriter, type WeekWritten } from "./week-write";

const NAME = "Coach plan";
const INSTANCE = { version: 2, source: "coach-weeks" };

const blockRow = z.object({ id: z.string().uuid(), notes: z.string().nullable(), started_on: z.string(), weeks: z.number(), program_id: z.string().nullable(), program_kind: z.enum(["strength", "running", "hybrid"]).nullable() });
const plannedRow = z.object({
  id: z.string().uuid(), week_index: z.number(), day_index: z.number(), slot: z.string(), role: z.string(), prescription: z.custom<Prescription>((value) => typeof value === "object" && value !== null),
  completed_session_id: z.string().nullable(), skipped_at: z.string().nullable(), planned_at: z.string().nullable(), notes: z.string().nullable(),
});
const catalogRow = z.object({ id: z.string(), slug: z.string(), display_name: z.string(), pattern: z.string(), metadata: z.record(z.unknown()).nullable() }).passthrough();

/**
 * Writes an accepted week into the athlete's own program, the coach's, with the athlete's own client and the app's own schedule commit, so that row-level security scopes every write, the schedule is checked for what
 * it already holds, and a request made twice is made once. The first week accepted starts the program, replacing a program of the same kind only when the athlete has said so; later weeks are added to it. Anything that
 * stops it from being written at all, such as an account the independent programs do not cover, leaves the week accepted and writes nothing.
 */
export function weekWriter(own: SupabaseClient, userId: string): WeekWriter {
  return {
    async write({ proposalId, layout, today, confirm }) {
      try {
        const requestId = scheduleRequestId({ kind: "coach-week", proposalId });
        const done = await own.from("engine_override_events").select("id").eq("id", requestId).eq("user_id", userId).maybeSingle();
        if (done.error) throw new Error("replay", { cause: done.error });
        if (done.data) return { status: "written", added: null, notAdded: [] };

        const ready = await own.rpc("independent_programs_ready");
        if (ready.error || ready.data !== true) return { status: "off" };
        const blocksResult = await own.from("training_blocks").select("id,notes,started_on,weeks,program_id,program_kind").eq("user_id", userId).eq("status", "active").is("deleted_at", null);
        if (blocksResult.error) throw new Error("blocks", { cause: blocksResult.error });
        const blocks = z.array(blockRow).parse(blocksResult.data);
        // A program from before programs had a type, or two of the same type, is for the athlete to sort out where they manage their programs.
        if (blocks.some((block) => block.program_kind === null) || blocks.filter((block) => block.program_kind === "hybrid").length > 1) return { status: "off" };
        const target = blocks.find((block) => block.program_kind === "hybrid") ?? null;
        const coach = target && target.program_id === COACH_PROGRAM_ID ? target : null;

        const slugs = [...new Set(DAYS.flatMap((day) => layout.days[day].flatMap((session) => slugsOfParts(session.parts ?? []))))];
        const [catalogResult, limitsResult, plannedResult, snapshot] = await Promise.all([
          slugs.length > 0 ? own.from("movements").select(`${CATALOG_SELECT},metadata`).is("user_id", null).in("slug", slugs) : Promise.resolve({ data: [], error: null }),
          own.from("limitations").select("region,kind,resolved_at,affected_muscles,affected_movement_ids,allowed_movement_ids").eq("user_id", userId).is("resolved_at", null),
          coach
            ? own.from("planned_sessions").select("id,week_index,day_index,slot,role,prescription,completed_session_id,skipped_at,planned_at,notes").eq("user_id", userId).eq("block_id", coach.id)
            : Promise.resolve({ data: [], error: null }),
          loadTrainingSchedule(own),
        ]);
        if (catalogResult.error || limitsResult.error || plannedResult.error) throw new Error("reads", { cause: catalogResult.error ?? limitsResult.error ?? plannedResult.error });

        // A movement the athlete's limitations rule out is not in the catalog the week is built from, so a session that uses it is left out and named.
        const limits = deriveLimitationsContext(limitsResult.data ?? []);
        const allowed = (catalogResult.data ?? []).filter((row) => { try { assertCatalogMovementAllowed(toCatalogMovement(row as DbMovement), limits); return true; } catch { return false; } });
        const catalog: CatalogMovement[] = z.array(catalogRow).parse(allowed).map((row) => ({
          id: row.id, slug: row.slug, displayName: row.display_name, pattern: row.pattern, modality: authoredCardioModality(row.metadata?.modality),
        }));
        const existing: StoredWeekRow[] = z.array(plannedRow).parse(plannedResult.data);

        const decision = planWeekWrite({ layout, block: coach ? { id: coach.id, startedOn: coach.started_on, weeks: coach.weeks } : null, existing, today, catalog, proposalId });
        if (decision.status !== "plan") return { status: "written", added: [], notAdded: notAddedOf(decision.skipped) };
        const { plan } = decision;

        const advice = trainingScheduleAdvice(snapshot.entries, plan.insertions.map((row) => row.date),
          target ? { source: "primary", programId: target.id, retainExistingOverlaps: coach !== null } : undefined);
        const replaces = target && !coach ? target : null;
        const needsReview = replaces !== null || advice.overlaps.length > 0;
        const confirmed = confirm?.revision === snapshot.revision && (!replaces || confirm?.replaceBlockId === replaces.id) && (advice.overlaps.length === 0 || confirm?.acceptOverlap === true);
        if (needsReview && !confirmed) {
          return {
            status: "review", revision: snapshot.revision, replaces: replaces ? replaces.notes ?? "Current program" : null, replacesBlockId: replaces?.id ?? null,
            overlaps: advice.overlaps.map((entry) => ({ date: entry.date, title: entry.title })),
          };
        }

        const review: ScheduleReview = { revision: snapshot.revision, requestId, acceptOverlap: confirm?.acceptOverlap === true, ...(replaces ? { replaceBlockId: replaces.id } : {}) };
        const inserted = plan.insertions.map(({ ref: _ref, date: _date, ...row }) => row);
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
        const written: WeekWritten = { added: plan.insertions.map((row) => ({ date: row.date, title: row.title })), notAdded: notAddedOf(plan.skipped) };
        return { status: "written", ...written };
      } catch (error) {
        const cause = error instanceof Error && typeof error.cause === "object" && error.cause !== null ? error.cause as { code?: unknown; message?: unknown } : {};
        console.error(JSON.stringify({ event: "coach_week_write_failed", step: error instanceof Error ? error.message : "unknown", code: typeof cause.code === "string" ? cause.code : null, detail: typeof cause.message === "string" ? cause.message.slice(0, 200) : null }));
        return { status: "failed" };
      }
    },
  };
}
