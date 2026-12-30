"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authoredCardioModality, trainingScheduleAdvice, type TrainingCommitment } from "@hta/domain";
import { createClient, getAuthUser } from "@/lib/supabase/server";
import { todayYmd } from "@/lib/dates";
import { assertCatalogMovementAllowed, deriveLimitationsContext } from "@/lib/planner/limitations-context";
import { CATALOG_SELECT, toCatalogMovement, type DbMovement } from "@/lib/planner/picker-catalog";
import { loadOwnedActivePrograms, requireIndependentPrograms, selectProgramTarget } from "@/lib/programs/ownership";
import { commitTrainingSchedule, loadTrainingSchedule, scheduleInputHash, scheduleReviewSchema, type ScheduleReview } from "@/lib/schedule/storage";
import { COACH_PROGRAM_ID, coachProgramInstance, planToProgram, type CoachProgramIssue, type SkippedSession } from "./coach-program";
import { parsePlan } from "./plan-eval";
import { movementsNeedingMax, sessionLines, type SessionLine, type SessionLoads } from "./session-lines";
import { readParts, type CatalogMovement } from "./session-parts";
import { daysPerWeekOf } from "./week-write";
import { headSelected, legacyWork } from "./planner-gate";

const MAX_PLAN_BYTES = 200_000;

const catalogRowSchema = z.object({
  id: z.string(), slug: z.string(), display_name: z.string(), pattern: z.string(),
  metadata: z.record(z.unknown()).nullable(),
}).passthrough();

export interface CoachPlanPreview {
  id: string;
  revision: string;
  startedOn: string;
  weeks: number;
  dates: { date: string; title: string; slot: "single" | "am" | "pm"; lines: SessionLine[] }[];
  /** Exercises with a percentage load and no saved one-rep max, so no weight can be shown. */
  needsMax: string[];
  skipped: SkippedSession[];
  /** Anything here means the plan cannot be applied as written. */
  issues: CoachProgramIssue[];
  overlaps: TrainingCommitment[];
  plannedRest: TrainingCommitment[];
  replaces: string | null;
  replacesBlockId: string | null;
}

function readPlan(raw: unknown) {
  const text = JSON.stringify(raw ?? null);
  if (text.length > MAX_PLAN_BYTES) throw new Error("This plan is too large to apply.");
  const parsed = parsePlan(text);
  if (!("plan" in parsed)) throw new Error("This is not a plan the coach wrote.");
  return parsed.plan;
}

async function prepare(raw: unknown) {
  const plan = readPlan(raw);
  const { data: { user } } = await getAuthUser();
  if (!user) throw new Error("Sign in to apply a plan.");
  if (await headSelected(user.id)) throw new Error("Review your plan in Head Coach.");
  const client = await createClient();
  await requireIndependentPrograms(client);
  // Capture before any dependent read, then revalidate inside the write transaction.
  const snapshot = await loadTrainingSchedule(client);

  const slugs = [...new Set(plan.detailedWeeks.flatMap((week) => Object.values(week.days).flatMap((sessions) =>
    (sessions ?? []).flatMap((session) => readParts(session.parts).parts.flatMap((part) =>
      part.kind === "movement" ? [part.slug] : part.kind === "circuit" ? part.movements.map((entry) => entry.slug) : [part.slug])))))];
  const [catalogResult, limitationsResult, profileResult, active, maxesResult] = await Promise.all([
    slugs.length > 0 ? client.from("movements").select(`${CATALOG_SELECT},metadata`).in("slug", slugs) : Promise.resolve({ data: [], error: null }),
    client.from("limitations").select("region,kind,resolved_at,affected_muscles,affected_movement_ids,allowed_movement_ids")
      .eq("user_id", user.id).is("resolved_at", null),
    client.from("profiles").select("timezone,bodyweight_kg").eq("id", user.id).maybeSingle(),
    loadOwnedActivePrograms(client, user.id),
    client.from("training_maxes").select("movement_id,one_rm_kg").eq("user_id", user.id),
  ]);
  if (catalogResult.error || limitationsResult.error || profileResult.error || maxesResult.error) throw new Error("Could not check the plan and your exercises. Try again.");
  const loads: SessionLoads = {
    oneRmByMovementId: Object.fromEntries((maxesResult.data ?? []).map((row) => [String(row.movement_id), Number(row.one_rm_kg)])),
    ...(profileResult.data?.bodyweight_kg == null ? {} : { bodyweightKg: Number(profileResult.data.bodyweight_kg) }),
  };

  const rows = z.array(catalogRowSchema).parse(catalogResult.data);
  const catalog: CatalogMovement[] = rows.map((row) => ({
    id: row.id, slug: row.slug, displayName: row.display_name, pattern: row.pattern, modality: authoredCardioModality(row.metadata?.modality),
  }));
  const limits = deriveLimitationsContext(limitationsResult.data ?? []);
  const limitationIssues: CoachProgramIssue[] = [];
  for (const row of catalogResult.data ?? []) {
    try { assertCatalogMovementAllowed(toCatalogMovement(row as DbMovement), limits); }
    catch { limitationIssues.push({ where: "plan", code: "limitation", detail: `${(row as { display_name: string }).display_name} does not fit your limitations.` }); }
  }

  const today = todayYmd(profileResult.data?.timezone ?? "UTC");
  const program = planToProgram(plan, { today, catalog });
  const issues = [...program.issues, ...limitationIssues];
  const target = selectProgramTarget(active, "hybrid");
  const advice = trainingScheduleAdvice(snapshot.entries, program.rows.map((row) => row.date),
    target ? { source: "primary", programId: target.id, retainExistingOverlaps: false } : undefined);
  const lines = program.rows.map((row) => sessionLines(row.prescription, loads));
  const preview: CoachPlanPreview = {
    id: scheduleInputHash({ plan, revision: snapshot.revision }), revision: snapshot.revision,
    startedOn: program.startedOn, weeks: program.weeks,
    dates: program.rows.map((row, index) => ({ date: row.date, title: row.title, slot: row.slot, lines: lines[index]! })),
    needsMax: movementsNeedingMax(lines.flat()),
    skipped: program.skipped, issues, overlaps: advice.overlaps, plannedRest: advice.plannedRest,
    replaces: target ? target.notes ?? "Current program" : null, replacesBlockId: target?.id ?? null,
  };
  return { plan, user, client, program, preview };
}

function failure(error: unknown, fallback: string): { ok: false; error: string } {
  return { ok: false, error: error instanceof z.ZodError ? error.issues[0]?.message ?? fallback : error instanceof Error ? error.message : fallback };
}

export async function previewCoachPlan(raw: unknown): Promise<{ ok: true; preview: CoachPlanPreview } | { ok: false; error: string }> {
  try { return { ok: true, preview: (await prepare(raw)).preview }; }
  catch (error) { return failure(error, "Could not review the plan."); }
}

export async function applyCoachPlan(
  raw: unknown, expectedPreview: string, rawReview: ScheduleReview,
): Promise<{ ok: true; blockId: string } | { ok: false; error: string }> {
  const { data: { user } } = await getAuthUser();
  if (!user) return { ok: false, error: "Sign in to apply a plan." };
  return await legacyWork(user.id, () => applyLegacyPlan(raw, expectedPreview, rawReview, user.id))
    ?? { ok: false, error: "Review your plan in Head Coach." };
}

async function applyLegacyPlan(raw: unknown, expectedPreview: string, rawReview: ScheduleReview, userId: string):
Promise<{ ok: true; blockId: string } | { ok: false; error: string }> {
  try {
    const review = scheduleReviewSchema.parse(rawReview);
    const plan = readPlan(raw);
    const client = await createClient();
    const input = { plan };
    const replay = await client.from("engine_override_events").select("context").eq("id", review.requestId).eq("user_id", userId).maybeSingle();
    if (replay.error) throw new Error("Could not check this request. Try again.");
    if (replay.data) {
      const context = z.object({ kind: z.literal("training-schedule-v1"), operation: z.string(), inputHash: z.string(), result: z.unknown(),
        replacedBlockId: z.string().nullable().optional() }).parse(replay.data.context);
      if (context.operation !== "primary-create" || context.inputHash !== scheduleInputHash(input)) throw new Error("This request was already used for a different change.");
      return { ok: true, blockId: z.object({ block_id: z.string().uuid() }).parse(context.result).block_id };
    }
    const { program, preview } = await prepare(raw);
    if (preview.id !== expectedPreview || preview.revision !== review.revision) throw new Error("Your plan or schedule changed. Review it again.");
    if (preview.issues.length > 0) throw new Error("This plan has sessions the app cannot build yet.");
    if (preview.overlaps.length > 0 && !review.acceptOverlap) throw new Error("Accept the overlapping workouts before applying.");
    if (preview.replacesBlockId && review.replaceBlockId !== preview.replacesBlockId) throw new Error("Confirm which program to replace.");
    if (program.rows.length === 0) throw new Error("This plan has no workouts to add.");

    const name = `Coach plan from ${program.startedOn}`;
    const result = await commitTrainingSchedule(client, "primary-create", {
      p_block: {
        weeks: program.weeks, days_per_week: daysPerWeekOf(program.trainingDays), day_index_overrides: { days: program.trainingDays, twoADay: program.twoADay },
        cardio_source: "internal", notes: name, program_kind: "hybrid", program_id: COACH_PROGRAM_ID, program_family: COACH_PROGRAM_ID,
        started_on: program.startedOn, allows_two_a_days: program.twoADay, accessory_volume: "medium",
      },
      p_planned_sessions: program.rows.map(({ ref: _ref, date: _date, ...row }) => row),
      p_tm_percents: [],
      p_program_instance: {
        program_id: COACH_PROGRAM_ID, program_family: COACH_PROGRAM_ID, display_name: name, customization_version: 1,
        instance: coachProgramInstance(plan), setup_input: { version: 1, source: "coach", startedOn: program.startedOn },
      },
      p_rehab_bindings: [],
    }, review, input);
    if (result.error) throw new Error(result.error.message);
    const blockId = z.object({ block_id: z.string().uuid() }).parse(result.data).block_id;
    revalidatePath("/app"); revalidatePath("/app/plan"); revalidatePath("/app/programs");
    return { ok: true, blockId };
  } catch (error) {
    return failure(error, "Could not apply the plan.");
  }
}
