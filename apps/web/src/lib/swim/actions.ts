"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  estimateCriticalSwimSpeed, poolCourseEquals, normalizePoolCourse, SWIM_POOL_CHANGE_VERSION,
  trainingScheduleAdvice,
  SWIM_ASSESSMENT_VERSION, type SwimError, type SwimSetup,
} from "@hta/domain";
import {
  generateSwimPlan, applySwimProposal, applyAcceptedBenchmark, recordSwimDecision, proposeSwimAdjustment,
  SWIM_GENERATOR_VERSION, changeSwimWorkoutPool, type SwimPlan,
} from "@hta/engine";
import type { SwimActualResult, SwimDecisionRecord } from "@hta/db";
import { addDaysToYmd } from "@/lib/dates";
import { recomputeAfterCompletedSessionMutation } from "@/lib/sessions/post-completion-recompute";
import type { ActionResult } from "@/lib/offline/outbox-core";
import { prescriptionsEquivalent } from "@/lib/platform/forward-rewrite";
import * as storage from "./storage";
import { checkSwimWorkouts as checkWorkouts } from "./workout-safety";
import { parseActualForm, parseSetupForm, parseBenchmarkForm, parseSwimDate, parseSwimObservation } from "./forms";
import { swimContext, ownedSwimPlan, ownedSwimWorkout, swimActionFailure, SwimActionError } from "./server-context";
import {
  courseWeekRequests, standaloneWeekRequests, swimPlanDefinition, swimWorkoutDefinition, swimWorkoutDateRange, swimWorkoutWeekRange, SWIM_SCHEDULE_VERSION,
  type StandalonePlanDefinition, type StandaloneWorkoutDefinition, type SwimBenchmarkPreview,
  requireGeneratedSwimPlan,
} from "./model";
import {
  swimToday, loadSwimHistory, deriveSwimWeekCandidate, persistedSwimPlan, swimInputId, loadSwimHubView, swimWorkoutViewFromRow, swimWeekDose,
} from "./queries";
import { confirmedSwimCompletionView, type SwimCompletion, type SwimHubView, type SwimSetupPreview, type SwimResumePreview, type SwimWorkoutView, type SwimWeekEditInput, type SwimWeekEditPreview, type SwimDateEditInput, type SwimDateEditPreview } from "./view-types";
import { planPreviewPresentation } from "./presentation";
import { formatPoolCourse, formatSwimDistance } from "@hta/domain";
import { formatSwimTime } from "./time";
import { SWIM_REFRESH_WARNING } from "./action-feedback";
import { loadSwimStrengthContext } from "./strength-schedule";
import { swimPoolEditingAvailable, swimProgrammePool } from "./pool-editing";
import type { SwimPoolEditInput, SwimPoolEditPreview } from "./view-types";
import { loadTrainingSchedule, scheduleReplay, scheduleRequestId, scheduleReviewSchema } from "@/lib/schedule/storage";
import { loadSwimReplacement, replacementPlanId } from "./replacement";
import { experienceOfSetup, SWIM_STROKES, type SwimStrokeFact } from "@/lib/settings/swim-profile";
import { writeSwimFacts, type ProfileClient } from "@/lib/settings/swim-profile-store";

function refreshSwims(sessionId?: string) {
  for (const path of ["/app", "/app/plan", "/app/swim", "/app/stats", "/app/sessions"]) revalidatePath(path);
  revalidatePath("/app/swim/[workoutId]", "page");
  if (sessionId) revalidatePath(`/app/sessions/${sessionId}`);
}

function refreshSavedSwim(sessionId?: string): ActionResult & { warning?: string } {
  try {
    refreshSwims(sessionId);
    return { ok: true };
  } catch {
    return { ok: true, warning: SWIM_REFRESH_WARNING };
  }
}

async function confirmedPlanView(
  client: Parameters<typeof loadSwimHubView>[0], userId: string, plan: storage.SwimPlanRow,
): Promise<ActionResult & { warning?: string; view?: SwimHubView }> {
  const refreshed = refreshSavedSwim();
  try {
    return { ...refreshed, view: await loadSwimHubView(client, userId, plan) };
  } catch {
    return { ok: true, warning: SWIM_REFRESH_WARNING };
  }
}

function decision(kind: SwimDecisionRecord["kind"], selected: SwimDecisionRecord["decision"], inputSnapshot: Record<string, unknown>, id: string = randomUUID(), reason?: string): SwimDecisionRecord {
  return {
    id, kind, decision: selected, recordedAt: new Date().toISOString(),
    ruleVersion: kind === "assessment" ? SWIM_ASSESSMENT_VERSION : kind === "schedule" ? SWIM_SCHEDULE_VERSION : SWIM_GENERATOR_VERSION,
    generatorVersion: SWIM_GENERATOR_VERSION,
    inputSnapshot, ...(reason ? { reason } : {}),
  };
}

function resultFromForm(fields: ReturnType<typeof parseActualForm>, workout: storage.SwimWorkoutRow, existing?: SwimActualResult | null): SwimActualResult {
  const snapshot = existing?.snapshot ?? workout.definition.issued.snapshot;
  const course = fields.course ?? snapshot.course;
  if (!poolCourseEquals(course, workout.definition.issued.snapshot.course) && !fields.reason.trim()) {
    throw new SwimActionError("Add a reason for the different pool.", "validation");
  }
  const strokes = fields.stroke === "planned" ? snapshot.strokes : [fields.stroke];
  const unchangedConditions = poolCourseEquals(course, snapshot.course) &&
    JSON.stringify(strokes) === JSON.stringify(snapshot.strokes) &&
    JSON.stringify([...snapshot.equipment].sort()) === JSON.stringify([...fields.equipment].sort());
  return {
    version: 1,
    snapshot: {
      ...snapshot, course, strokes, equipment: fields.equipment,
      ...(unchangedConditions ? {} : { calibration: null, protocol: null, versions: { ...snapshot.versions, assessment: null } }),
    },
    lengths: fields.lengths, timeMs: fields.timeMs, rpe: fields.rpe,
    completion: fields.lengths < workout.definition.issued.totalLengths || fields.reason ? "partial" : "completed",
    splits: fields.splits,
    provenance: { source: "manual", recordedAt: existing?.provenance.recordedAt ?? new Date().toISOString(), ...(fields.reason ? { deviationReason: fields.reason } : {}) },
  };
}

function setupConflict(error: SwimError): ActionResult & { options: string[] } {
  const options = z.array(z.string()).safeParse(error.details?.options);
  return { error: error.message, errorCode: "validation", options: options.success ? options.data : [] };
}

type SwimSetupResponse = ActionResult & {
  planId?: string;
  preview?: SwimSetupPreview;
  guidance?: string;
  options?: string[];
  warning?: string;
};

async function prepareSwimPlan(form: FormData) {
  const { client, user } = await swimContext(true);
  const schedule = await loadTrainingSchedule(client);
  const replaces = await loadSwimReplacement(client, user.id, replacementPlanId(form));
  const input = parseSetupForm(form);
  const { today } = await swimToday(client, user.id);
  if (input.startDate < today) throw new SwimActionError("Choose today or a future start date.", "validation");
  if (input.observation && input.observation.observedOn > today) throw new SwimActionError("Choose the date you swam the assessment.", "validation");
  const calibration = input.observation ? estimateCriticalSwimSpeed(input.observation) : null;
  if (calibration && !calibration.ok) throw new SwimActionError(calibration.error.message, "validation");
  const generated = generateSwimPlan({
    setup: input.setup, calibration: calibration?.ok ? calibration.value : null,
    weeks: standaloneWeekRequests(input.startDate, input.weeks, input.weekdays),
  });
  if (!generated.ok) return { ok: false as const, response: setupConflict(generated.error) };
  const slots = generated.value.weeks.flatMap((week) => week.slots);
  const guidance = slots.find((slot) => slot.kind === "guidance");
  if (guidance?.kind === "guidance") return { ok: false as const, response: { guidance: guidance.guidance.steps.join(" ") } };
  const conflict = slots.find((slot) => slot.kind === "conflict");
  if (conflict?.kind === "conflict") return { ok: false as const, response: setupConflict(conflict.conflict) };
  const workouts: storage.SwimWorkoutInput[] = generated.value.weeks.flatMap((week) => week.slots.flatMap((slot) => {
    if (slot.kind !== "workout") return [];
    const definition: StandaloneWorkoutDefinition = {
      version: 1, original: slot.original, issued: slot.issued, modifications: [],
      weekIndex: week.weekIndex, slotId: slot.slotId, intent: slot.intent, provisional: week.provisional,
    };
    return [{ scheduled_date: slot.dateISO, slot: "single" as const, definition }];
  }));
  await checkWorkouts(client, user.id, workouts.map((row) => row.definition.issued));
  const advice = trainingScheduleAdvice(schedule.entries, workouts.map((row) => row.scheduled_date),
    replaces ? { source: "swim", programId: replaces.id } : undefined);
  const preview: SwimSetupPreview = {
    ...planPreviewPresentation(generated.value),
    id: swimInputId({ userId: user.id, input, generated: generated.value, today, scheduleRevision: schedule.revision, replaces }),
    replaces,
    scheduleRevision: schedule.revision, overlaps: advice.overlaps,
  };
  return { ok: true as const, client, input, preview, generated: generated.value, workouts };
}

export async function previewSwimPlan(form: FormData): Promise<SwimSetupResponse> {
  try {
    const prepared = await prepareSwimPlan(form);
    if (!prepared.ok) return prepared.response;
    return { ok: true, preview: prepared.preview };
  } catch (error) { return swimActionFailure(error); }
}

export async function createSwimPlan(form: FormData): Promise<SwimSetupResponse> {
  try {
    const requestId = z.string().uuid().parse(form.get("requestId"));
    const replacePlanId = replacementPlanId(form);
    const requestInput = { input: parseSetupForm(form), previewId: String(form.get("previewId") ?? ""), ...(replacePlanId ? { replacePlanId } : {}) };
    const context = await swimContext(true);
    const replay = await scheduleReplay(context.client, requestId, replacePlanId ? "swim-replace" : "swim-create", requestInput);
    if (replay) return { ok: true, planId: z.object({ plan: z.object({ id: z.string().uuid() }) }).parse(replay).plan.id };
    const prepared = await prepareSwimPlan(form);
    if (!prepared.ok) return prepared.response;
    const { client, input, preview, generated, workouts } = prepared;
    if (preview.replaces && form.get("acceptReplacement") !== "on") throw new SwimActionError("Confirm the swimming program replacement.", "validation");
    if (requestInput.previewId !== preview.id) throw new SwimActionError("The plan changed. Preview it again before saving.", "validation");
    const overlapConfirmed = form.get("acceptOverlap") === "on";
    if (preview.overlaps.length && !overlapConfirmed) {
      throw new SwimActionError("Confirm both workouts on the overlapping dates before saving.", "validation");
    }
    const definition: StandalonePlanDefinition = {
      version: 1, setup: input.setup, generatorVersion: SWIM_GENERATOR_VERSION,
      schedule: { startDate: input.startDate, weeks: input.weeks, weekdays: input.weekdays },
      initialDose: generated.dose,
    };
    const created = await storage.createSwimPlan(client, {
      replaces: preview.replaces,
      scheduleReview: { revision: preview.scheduleRevision, requestId, acceptOverlap: overlapConfirmed },
      scheduleInput: requestInput,
      startedOn: input.startDate, endsOn: addDaysToYmd(input.startDate, input.weeks * 7 - 1), definition,
      state: {
        version: 1, observations: input.observation ? [input.observation] : [],
        acceptedCalibration: generated.calibration,
        decisions: [
          decision("setup", "accepted", { ...input, versions: generated.versions }),
          ...(preview.overlaps.length ? [decision("schedule", "overridden", {
            overlaps: preview.overlaps, startDate: input.startDate, weeks: input.weeks, weekdays: input.weekdays,
            scheduleRevision: preview.scheduleRevision,
          }, undefined, "Confirmed workouts on the same dates.")] : []),
        ],
      }, workouts,
    });
    await rememberSwimFacts(context, input.setup, form);
    return { ...refreshSavedSwim(), planId: created.plan.id };
  } catch (error) { return swimActionFailure(error); }
}

/** What a plan was set up with that is true of the athlete and not of the plan, kept with them so that the next setup starts from it. A plan that was made stands whether this is kept or not. */
async function rememberSwimFacts(context: { client: unknown; user: { id: string } }, setup: SwimSetup, form: FormData): Promise<void> {
  try {
    const { today } = await swimToday(context.client as Parameters<typeof swimToday>[0], context.user.id);
    const metres = Number(form.get("comfortableDistance"));
    await writeSwimFacts(context.client as ProfileClient, context.user.id, {
      pool: setup.course,
      strokes: setup.knownStrokes.filter((stroke): stroke is SwimStrokeFact => (SWIM_STROKES as readonly string[]).includes(stroke)),
      equipment: [...setup.equipment],
      experience: experienceOfSetup(setup.experience),
      ...(Number.isInteger(metres) && metres >= 0 ? { comfortableMetres: metres } : {}),
    }, today);
  } catch {
    // The plan is made; what is kept of the athlete is not part of it.
  }
}

export async function startSwimWorkout(workoutId: string, revision: number): Promise<ActionResult & { warning?: string; view?: SwimWorkoutView }> {
  let context: Awaited<ReturnType<typeof swimContext>>;
  let returnedWorkout: storage.SwimWorkoutRow;
  try {
    context = await swimContext();
    const { client, user } = context;
    const workout = await ownedSwimWorkout(client, user.id, workoutId);
    if (!workout.session_id) await checkWorkouts(client, user.id, [workout.definition.issued]);
    returnedWorkout = await storage.startSwimWorkout(client, workoutId, z.number().int().positive().parse(revision));
  } catch (error) { return swimActionFailure(error); }
  const refreshed = refreshSavedSwim();
  try {
    const view = await swimWorkoutViewFromRow(context.client, context.user.id, returnedWorkout);
    return view ? { ...refreshed, view } : { ok: true, warning: SWIM_REFRESH_WARNING };
  } catch {
    return { ok: true, warning: SWIM_REFRESH_WARNING };
  }
}

export async function completeSwimWorkoutResult(form: FormData): Promise<ActionResult & { completion?: SwimCompletion }> {
  let context: Awaited<ReturnType<typeof swimContext>>;
  let completed: Awaited<ReturnType<typeof storage.completeSwimWorkout>>;
  let fields: ReturnType<typeof parseActualForm>;
  try {
    fields = parseActualForm(form);
    if (!fields.clientLogId) throw new SwimActionError("A saved completion receipt is required.", "validation");
    context = await swimContext();
    const { client, user } = context;
    const workout = await ownedSwimWorkout(client, user.id, fields.workoutId);
    if (workout.session_id !== fields.sessionId) throw new SwimActionError("This session does not belong to the swim.", "forbidden");
    completed = await storage.completeSwimWorkout(client, {
      workoutId: workout.id, expectedRevision: fields.expectedRevision,
      result: resultFromForm(fields, workout), notes: fields.notes || null,
      clientLogId: fields.clientLogId, completionEntryId: fields.clientLogId,
      allowChangedCourse: !!fields.course,
    });
    // Rebuilding the existing ledger is replay-safe, including a retry after an
    // acknowledged database commit but a lost response. It never appends load.
    await recomputeAfterCompletedSessionMutation({ supabase: client, userId: user.id, sessionId: completed.session_id });
  } catch (error) { return swimActionFailure(error); }
  const refreshed = refreshSavedSwim(completed.session_id);
  const completion: SwimCompletion = {
    receiptId: fields.clientLogId!, workoutId: fields.workoutId,
    sessionId: fields.sessionId, userId: context.user.id,
    ...(refreshed.warning ? { warning: refreshed.warning } : {}),
  };
  try {
    const view = await swimWorkoutViewFromRow(context.client, context.user.id, completed.workout);
    const confirmed = view && confirmedSwimCompletionView({ ...completion, view }, {
      id: fields.workoutId, sessionId: fields.sessionId, revision: fields.expectedRevision,
    });
    return { ok: true, completion: confirmed ? { ...completion, view: confirmed } : { ...completion, warning: SWIM_REFRESH_WARNING } };
  } catch {
    return { ok: true, completion: { ...completion, warning: SWIM_REFRESH_WARNING } };
  }
}

export async function editSwimResult(form: FormData): Promise<ActionResult & { warning?: string; view?: SwimWorkoutView }> {
  let context: Awaited<ReturnType<typeof swimContext>>;
  let returnedWorkout: storage.SwimWorkoutRow;
  let sessionId: string;
  try {
    const fields = parseActualForm(form);
    context = await swimContext();
    const { client, user } = context;
    const workout = await ownedSwimWorkout(client, user.id, fields.workoutId);
    if (workout.session_id !== fields.sessionId) throw new SwimActionError("This session does not belong to the swim.", "forbidden");
    const existing = await storage.getSwimResult(client, fields.sessionId);
    if (!existing) throw new SwimActionError("No saved swim result was found.", "not_found");
    const edited = await storage.editSwimResult(client, {
      workoutId: workout.id, expectedRevision: fields.expectedRevision,
      result: resultFromForm(fields, workout, existing),
      ...(fields.notesSupplied ? { notes: fields.notes || null } : {}),
      allowChangedCourse: !!fields.course || !poolCourseEquals(existing.snapshot.course, workout.definition.issued.snapshot.course),
    });
    await recomputeAfterCompletedSessionMutation({ supabase: client, userId: user.id, sessionId: edited.session_id });
    returnedWorkout = edited.workout;
    sessionId = edited.session_id;
  } catch (error) { return swimActionFailure(error); }
  const refreshed = refreshSavedSwim(sessionId);
  try {
    const view = await swimWorkoutViewFromRow(context.client, context.user.id, returnedWorkout);
    return view ? { ...refreshed, view } : { ok: true, warning: SWIM_REFRESH_WARNING };
  } catch {
    return { ok: true, warning: SWIM_REFRESH_WARNING };
  }
}

export async function skipSwimWorkout(workoutId: string, revision: number, reason: string): Promise<ActionResult> {
  try {
    const { client, user } = await swimContext();
    const workout = await ownedSwimWorkout(client, user.id, workoutId);
    const { plan } = await ownedSwimPlan(client, user.id, workout.plan_id);
    if (plan.status !== "active") throw new SwimActionError("Only an active swim plan can skip workouts.", "validation");
    const why = z.string().trim().min(1).max(1000).parse(reason);
    await storage.skipSwimWorkout(client, workoutId, z.number().int().positive().parse(revision), why);
    refreshSwims();
    return { ok: true };
  } catch (error) { return swimActionFailure(error); }
}

export async function changeSwimPlanStatus(planId: string, revision: number, status: "paused" | "finished" | "archived"): Promise<ActionResult & { warning?: string; view?: SwimHubView }> {
  let context: Awaited<ReturnType<typeof swimContext>>;
  let returnedPlan: storage.SwimPlanRow;
  try {
    context = await swimContext();
    const { client, user } = context;
    await ownedSwimPlan(client, user.id, planId, revision);
    returnedPlan = await storage.setSwimPlanStatus(client, planId, revision, z.enum(["paused", "finished", "archived"]).parse(status));
  } catch (error) { return swimActionFailure(error); }
  return confirmedPlanView(context.client, context.user.id, returnedPlan);
}

export async function proposeSwimWeek(planId: string, revision: number): Promise<ActionResult & { view?: SwimHubView }> {
  try {
    const { client, user } = await swimContext();
    const { plan, workouts } = await ownedSwimPlan(client, user.id, planId, revision);
    const { today } = await swimToday(client, user.id);
    if (!deriveSwimWeekCandidate(plan, await loadSwimHistory(client, workouts), today)) {
      throw new SwimActionError("Finish this week's swims before reviewing the next week.", "validation");
    }
    return { ok: true, view: await loadSwimHubView(client, user.id, plan) };
  } catch (error) { return swimActionFailure(error); }
}

function futureUpdates(plan: SwimPlan, workouts: storage.SwimWorkoutRow[], today: string, decisionId: string, reason: string, confirmWorkoutIds?: readonly string[]) {
  const issued = new Map(plan.weeks.flatMap((week) => week.slots.flatMap((slot) => slot.kind === "workout" ? [[slot.slotId, slot.issued] as const] : [])));
  return workouts.flatMap((row) => {
    if (row.session_id || row.status !== "scheduled" || row.scheduled_date <= today) return [];
    const current = swimWorkoutDefinition(row);
    const next = issued.get(current.slotId);
    if (!next) return [];
    const changed = !prescriptionsEquivalent(next, row.definition.issued);
    const confirmed = confirmWorkoutIds?.includes(row.id) ?? false;
    if (!changed && !(confirmed && current.provisional)) return [];
    const definition: StandaloneWorkoutDefinition = {
      ...current, issued: next, provisional: confirmed ? false : current.provisional,
      modifications: changed ? [...row.definition.modifications, { id: randomUUID(), recordedAt: new Date().toISOString(), decisionId, reason, previous: row.definition.issued }] : row.definition.modifications,
    };
    return [{ id: row.id, expected_revision: row.revision, scheduled_date: row.scheduled_date, slot: row.slot, definition }];
  });
}

const weekEditInput = z.object({
  planId: z.string().uuid(), revision: z.number().int().positive(),
  week: z.number().int().positive(), mainRepeats: z.number().int().min(1).max(2000),
  reason: z.string().trim().min(1).max(1000),
});

const poolEditInput = z.object({
  planId: z.string().uuid(), revision: z.number().int().positive(),
  target: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("plan") }),
    z.object({ kind: z.literal("workout"), id: z.string().uuid(), revision: z.number().int().positive() }),
  ]),
  course: z.object({
    numerator: z.number().int().positive(), denominator: z.number().int().positive(), unit: z.enum(["m", "yd"]),
  }).nullable(),
});

async function prepareSwimPoolEdit(raw: SwimPoolEditInput) {
  const parsed = poolEditInput.parse(raw);
  const normalized = parsed.course && normalizePoolCourse(parsed.course);
  if (normalized && !normalized.ok) throw new SwimActionError(normalized.error.message, "validation");
  const input: SwimPoolEditInput = { ...parsed, course: normalized?.ok ? normalized.value : null };
  const { client, user } = await swimContext();
  if (!await swimPoolEditingAvailable(client)) throw new SwimActionError("Pool changes are not available yet.", "validation");
  const { plan, workouts } = await ownedSwimPlan(client, user.id, input.planId, input.revision);
  if (plan.status !== "active" && plan.status !== "paused") throw new SwimActionError("This swim plan is no longer editable.", "validation");
  const { today } = await swimToday(client, user.id);
  const target = input.target;
  const selected = target.kind === "workout" ? workouts.find((row) => row.id === target.id && row.plan_id === plan.id) : undefined;
  if (target.kind === "workout" && (!selected || selected.revision !== target.revision)) {
    throw new SwimActionError("This swim changed. Reload and try again.", "validation");
  }
  const eligible = (row: storage.SwimWorkoutRow) => row.status === "scheduled" && !row.session_id && row.scheduled_date >= today;
  if (selected && !eligible(selected)) throw new SwimActionError("Only today’s or future unstarted swims can change pool.", "validation");
  if (target.kind === "plan" && !input.course) throw new SwimActionError("Choose a programme pool.", "validation");
  const course = input.course ?? swimProgrammePool(plan);
  if (target.kind === "plan" && poolCourseEquals(course, swimProgrammePool(plan))) {
    throw new SwimActionError("Choose a different programme pool.", "validation");
  }
  if (selected && (input.course === null ? !selected.definition.poolCourse && poolCourseEquals(course, selected.definition.issued.snapshot.course)
    : selected.definition.poolCourse && poolCourseEquals(input.course, selected.definition.poolCourse))) {
    throw new SwimActionError("Choose a different pool setting.", "validation");
  }
  const targets = selected ? [selected] : workouts.filter((row) => eligible(row) && !row.definition.poolCourse);
  const exactInputs = {
    operation: "pool", scope: target.kind, course: input.course,
    ruleVersion: SWIM_POOL_CHANGE_VERSION,
    ...(selected ? { slotId: swimWorkoutDefinition(selected).slotId } : {}),
    request: input, today,
    previousDefault: swimProgrammePool(plan),
    targets: targets.map((row) => ({ id: row.id, revision: row.revision, date: row.scheduled_date, definition: row.definition })),
  };
  const id = swimInputId(exactInputs);
  const changes: SwimPoolEditPreview["changes"] = [];
  let removedPace = false;
  const updates = targets.map((row) => {
    const current = swimWorkoutDefinition(row);
    const converted = poolCourseEquals(current.issued.snapshot.course, course)
      ? { ok: true as const, value: current.issued }
      : changeSwimWorkoutPool(current.issued, course, plan.state.acceptedCalibration);
    if (!converted.ok) throw new SwimActionError(`${row.scheduled_date}: ${converted.error.message}`, "validation");
    removedPace ||= !!current.issued.snapshot.calibration && !converted.value.snapshot.calibration;
    const { poolCourse: previousOverride, ...withoutOverride } = current;
    const override = selected ? input.course : previousOverride;
    const definition: StandaloneWorkoutDefinition = {
      ...withoutOverride, ...(override ? { poolCourse: override } : {}), issued: converted.value,
      modifications: [...current.modifications, {
        id: randomUUID(), recordedAt: new Date().toISOString(), decisionId: id,
        reason: `Pool set to ${formatPoolCourse(course)}.`, previous: current.issued,
      }],
    };
    changes.push({
      id: row.id, date: row.scheduled_date,
      beforeCourse: formatPoolCourse(current.issued.snapshot.course), afterCourse: formatPoolCourse(course),
      distance: formatSwimDistance(converted.value.totalLengths, course),
      beforeLengths: current.issued.totalLengths, afterLengths: converted.value.totalLengths,
    });
    return { id: row.id, expected_revision: row.revision, scheduled_date: row.scheduled_date, slot: row.slot, definition };
  });
  if (updates.length) await checkWorkouts(client, user.id, updates.map((row) => row.definition.issued));
  const preview: SwimPoolEditPreview = {
    ...input, id, courseLabel: formatPoolCourse(course), changes,
    ...(removedPace ? { warning: "Pace targets will be removed from swims without a matching assessment." } : {}),
  };
  return { client, user, plan, updates, exactInputs, preview, course };
}

export async function previewSwimPoolEdit(input: SwimPoolEditInput): Promise<ActionResult & { preview?: SwimPoolEditPreview }> {
  try { return { ok: true, preview: (await prepareSwimPoolEdit(input)).preview }; }
  catch (error) { return swimActionFailure(error); }
}

export async function applySwimPoolEdit(preview: SwimPoolEditPreview): Promise<ActionResult & {
  warning?: string; view?: SwimHubView; workoutView?: SwimWorkoutView;
}> {
  let prepared: Awaited<ReturnType<typeof prepareSwimPoolEdit>>;
  let result: Awaited<ReturnType<typeof storage.updateSwimPlan>>;
  try {
    prepared = await prepareSwimPoolEdit(preview);
    if (JSON.stringify(prepared.preview) !== JSON.stringify(preview)) throw new SwimActionError("This pool change is out of date. Preview it again.", "validation");
    const record = { ...decision("setup", "accepted", prepared.exactInputs, preview.id), ruleVersion: SWIM_POOL_CHANGE_VERSION };
    result = await storage.updateSwimPlan(prepared.client, {
      planId: prepared.plan.id, expectedRevision: prepared.plan.revision, definition: prepared.plan.definition,
      state: {
        ...prepared.plan.state, ...(preview.target.kind === "plan" ? { poolCourse: prepared.course } : {}),
        decisions: [...prepared.plan.state.decisions, record],
      },
      workouts: prepared.updates,
    });
  } catch (error) { return swimActionFailure(error); }
  const saved = await confirmedPlanView(prepared.client, prepared.user.id, result.plan);
  if (preview.target.kind === "workout") {
    const id = preview.target.id;
    try {
      const row = result.workouts.find((workout) => workout.id === id);
      const workoutView = row && await swimWorkoutViewFromRow(prepared.client, prepared.user.id, row);
      if (workoutView) return { ...saved, workoutView };
    } catch { return { ...saved, warning: SWIM_REFRESH_WARNING }; }
    return { ...saved, warning: SWIM_REFRESH_WARNING };
  }
  return saved;
}

async function prepareSwimWeekEdit(raw: SwimWeekEditInput) {
  const input = weekEditInput.parse(raw);
  const { client, user } = await swimContext();
  const { plan, workouts } = await ownedSwimPlan(client, user.id, input.planId, input.revision);
  if (plan.status !== "active" && plan.status !== "paused") throw new SwimActionError("This swim plan is no longer editable.", "validation");
  const { today } = await swimToday(client, user.id);
  const weekIndex = input.week - 1;
  const weekRows = workouts.filter((row) => swimWorkoutDefinition(row).weekIndex === weekIndex);
  const targets = weekRows.filter((row) => row.status === "scheduled" && !row.session_id && row.scheduled_date > today);
  if (!targets.length) throw new SwimActionError("No future unstarted swims remain in this week.", "validation");
  const targetIds = targets.map((row) => row.id);
  const from = swimWeekDose(plan, weekIndex);
  const proposal = proposeSwimAdjustment({ setup: requireGeneratedSwimPlan(plan).setup, dose: from, history: [], asOfISO: today });
  const ledger = recordSwimDecision(null, {
    proposal, action: "override", atISO: new Date().toISOString(),
    override: { ...from, mainRepeats: input.mainRepeats }, note: input.reason,
  });
  const generated = applySwimProposal({ ...persistedSwimPlan(plan, workouts), dose: from }, ledger.currentDose, {
    asOfISO: today, startedSlotIds: workouts.filter((row) => !targetIds.includes(row.id)).map((row) => swimWorkoutDefinition(row).slotId),
  });
  if (!generated.ok) throw new SwimActionError(generated.error.message, "validation");
  const exactInputs = {
    manual: true, request: input, targetWeek: weekIndex, from, appliedDose: ledger.currentDose,
    versions: generated.value.versions,
    targets: targets.map((row) => ({ id: row.id, revision: row.revision, date: row.scheduled_date, issued: row.definition.issued })),
  };
  const id = swimInputId(exactInputs);
  const updates = futureUpdates(generated.value, workouts, today, id, input.reason, targetIds);
  if (!updates.length) throw new SwimActionError("Choose a different repeat count.", "validation");
  await checkWorkouts(client, user.id, updates.map((row) => row.definition.issued));
  const previewPlan = planPreviewPresentation({
    ...generated.value,
    weeks: generated.value.weeks.filter((week) => week.weekIndex === weekIndex).map((week) => ({
      ...week, startDateISO: swimWorkoutWeekRange(plan, workouts, targets[0]!).min, provisional: false,
      slots: week.slots.filter((slot) => targets.some((row) => swimWorkoutDefinition(row).slotId === slot.slotId)),
    })),
  });
  const warning = ledger.entries[0]?.warning ??
    (input.mainRepeats !== from.mainRepeats ? "This overrides the suggested repeat count for this week." : undefined);
  const preview: SwimWeekEditPreview = {
    ...input, id, ...(warning ? { warning } : {}),
    excludedCount: weekRows.length - targets.length,
    changes: targets.map((row) => ({
      date: row.scheduled_date, before: formatSwimDistance(row.definition.issued.totalLengths, row.definition.issued.snapshot.course),
      after: previewPlan.weeks[0]!.workouts.find((workout) => workout.slotId === swimWorkoutDefinition(row).slotId)!.total,
    })),
    plan: previewPlan,
  };
  return { client, user, plan, preview, updates, exactInputs, engineDecision: { ...ledger.entries[0], ...(warning ? { warning } : {}) } };
}

export async function previewSwimWeekEdit(input: SwimWeekEditInput): Promise<ActionResult & { preview?: SwimWeekEditPreview }> {
  try {
    return { ok: true, preview: (await prepareSwimWeekEdit(input)).preview };
  } catch (error) { return swimActionFailure(error); }
}

export async function applySwimWeekEdit(preview: SwimWeekEditPreview): Promise<ActionResult & { warning?: string; view?: SwimHubView }> {
  let prepared: Awaited<ReturnType<typeof prepareSwimWeekEdit>>;
  let returnedPlan: storage.SwimPlanRow;
  try {
    prepared = await prepareSwimWeekEdit(preview);
    if (JSON.stringify(prepared.preview) !== JSON.stringify(preview)) throw new SwimActionError("This week changed. Preview it again.", "validation");
    const { client, plan, updates, exactInputs, engineDecision } = prepared;
    const record = decision("progression", "overridden", { ...exactInputs, engineDecision }, preview.id, prepared.preview.reason);
    returnedPlan = (await storage.updateSwimPlan(client, {
      planId: plan.id, expectedRevision: plan.revision, definition: plan.definition,
      state: { ...plan.state, decisions: [...plan.state.decisions, record] }, workouts: updates,
    })).plan;
  } catch (error) { return swimActionFailure(error); }
  return confirmedPlanView(prepared.client, prepared.user.id, returnedPlan);
}

const dateEditInput = z.object({
  planId: z.string().uuid(), revision: z.number().int().positive(),
  workoutId: z.string().uuid(), workoutRevision: z.number().int().positive(),
  date: z.string(), reason: z.string().trim().min(1).max(1000),
});

async function prepareSwimDateEdit(raw: SwimDateEditInput) {
  const input = dateEditInput.parse(raw);
  parseSwimDate(input.date);
  const { client, user } = await swimContext();
  const schedule = await loadTrainingSchedule(client);
  const { plan, workouts } = await ownedSwimPlan(client, user.id, input.planId, input.revision);
  if (plan.status !== "active") throw new SwimActionError("Resume this plan before moving a swim.", "validation");
  const row = workouts.find((workout) => workout.id === input.workoutId);
  const { today } = await swimToday(client, user.id);
  if (!row || row.session_id || row.status !== "scheduled" || row.scheduled_date <= today) {
    throw new SwimActionError("Only future unstarted swims can move.", "validation");
  }
  if (row.revision !== input.workoutRevision) throw new SwimActionError("This swim changed. Reload and try again.", "validation");
  const range = swimWorkoutDateRange(plan, workouts, row, today);
  if (input.date <= today || input.date < range.min || input.date > range.max) {
    throw new SwimActionError(`Choose a future date in this swim's week: ${range.min} to ${range.max}.`, "validation");
  }
  if (input.date === row.scheduled_date) throw new SwimActionError("Choose a different date.", "validation");
  const strengthContext = await loadSwimStrengthContext(client, user.id);
  const otherSwims = workouts.filter((other) => other.id !== row.id && other.scheduled_date === input.date && other.status !== "skipped");
  const overlaps = trainingScheduleAdvice(schedule.entries.filter((entry) => entry.id !== row.id), [input.date]).overlaps;
  const warnings = [
    ...overlaps.map((entry) => `${entry.title} is scheduled on ${entry.date}.`),
  ];
  await checkWorkouts(client, user.id, [row.definition.issued]);
  const exactInputs = {
    operation: "reschedule", request: input, previousDate: row.scheduled_date,
    weekIndex: swimWorkoutDefinition(row).weekIndex, range, issued: row.definition.issued,
    strengthContext, otherSwims: otherSwims.map((other) => ({ id: other.id, revision: other.revision, status: other.status })),
    warnings, scheduleRevision: schedule.revision,
  };
  const preview: SwimDateEditPreview = { ...input, id: swimInputId(exactInputs), previousDate: row.scheduled_date, warnings,
    scheduleRevision: schedule.revision, overlaps };
  return { client, user, plan, row, exactInputs, preview };
}

export async function previewSwimDateEdit(input: SwimDateEditInput): Promise<ActionResult & { preview?: SwimDateEditPreview }> {
  try { return { ok: true, preview: (await prepareSwimDateEdit(input)).preview }; }
  catch (error) { return swimActionFailure(error); }
}

export async function applySwimDateEdit(preview: SwimDateEditPreview, acceptOverlap = false): Promise<ActionResult & { warning?: string; view?: SwimHubView }> {
  let prepared: Awaited<ReturnType<typeof prepareSwimDateEdit>>;
  let returnedPlan: storage.SwimPlanRow;
  try {
    const context = await swimContext();
    const requestId = scheduleRequestId({ operation: "swim-date", preview });
    if (await scheduleReplay(context.client, requestId, "swim-update", preview)) {
      const { plan } = await ownedSwimPlan(context.client, context.user.id, preview.planId);
      return confirmedPlanView(context.client, context.user.id, plan);
    }
    prepared = await prepareSwimDateEdit(preview);
    if (JSON.stringify(prepared.preview) !== JSON.stringify(preview)) throw new SwimActionError("These dates changed. Preview them again.", "validation");
    const { client, plan, row, exactInputs } = prepared;
    if (prepared.preview.overlaps?.length && !acceptOverlap) throw new SwimActionError("Accept both workouts on this date before saving.", "validation");
    const record = decision("schedule", "overridden", exactInputs, preview.id, prepared.preview.reason);
    returnedPlan = (await storage.updateSwimPlan(client, {
      scheduleReview: scheduleReviewSchema.parse({ revision: preview.scheduleRevision, requestId, acceptOverlap }),
      scheduleInput: preview,
      planId: plan.id, expectedRevision: plan.revision, definition: plan.definition,
      state: { ...plan.state, decisions: [...plan.state.decisions, record] },
      workouts: [{
        id: row.id, expected_revision: row.revision, scheduled_date: prepared.preview.date,
        slot: row.slot, definition: row.definition,
      }],
    })).plan;
  } catch (error) { return swimActionFailure(error); }
  return confirmedPlanView(prepared.client, prepared.user.id, returnedPlan);
}

export async function decideSwimProposal(planId: string, revision: number, proposalId: string, choice: "accepted" | "rejected" | "overridden", override?: string, reason?: string): Promise<ActionResult & { warning?: string; refreshWarning?: string; view?: SwimHubView }> {
  let context: Awaited<ReturnType<typeof swimContext>>;
  let returnedPlan: storage.SwimPlanRow;
  let warning: string | undefined;
  try {
    context = await swimContext();
    const { client, user } = context;
    const { plan, workouts } = await ownedSwimPlan(client, user.id, planId, revision);
    const { today } = await swimToday(client, user.id);
    const history = await loadSwimHistory(client, workouts);
    const candidate = deriveSwimWeekCandidate(plan, history, today);
    if (!candidate || candidate.id !== proposalId) throw new SwimActionError("This recommendation changed. Reload and review it again.", "validation");
    const selected = z.enum(["accepted", "rejected", "overridden"]).parse(choice);
    let dose = candidate.proposal.to;
    if (selected === "overridden") {
      const mainRepeats = z.coerce.number().int().min(1).max(2000).parse(override);
      z.string().trim().min(1).max(1000).parse(reason);
      const from = candidate.proposal.from;
      dose = { ...from, mainRepeats };
    }
    const ledger = recordSwimDecision(null, {
      proposal: candidate.proposal, action: selected === "accepted" ? "accept" : selected === "rejected" ? "reject" : "override",
      atISO: new Date().toISOString(), ...(selected === "overridden" ? { override: dose, note: reason } : {}),
    });
    const appliedDose = ledger.currentDose;
    const generated = applySwimProposal(persistedSwimPlan(plan, workouts), appliedDose, {
      asOfISO: today, startedSlotIds: workouts.filter((row) => row.session_id || row.status !== "scheduled" || !candidate.targetWorkoutIds.includes(row.id)).map((row) => swimWorkoutDefinition(row).slotId),
    });
    if (!generated.ok) throw new SwimActionError(generated.error.message, "validation");
    const record = decision("progression", selected, { ...candidate.exactInputs, proposal: candidate.proposal, engineDecision: ledger.entries[0], appliedDose }, candidate.id, reason);
    const updates = selected === "rejected" ? [] : futureUpdates(generated.value, workouts, today, record.id, reason ?? `Week ${candidate.targetWeek + 1}: ${candidate.proposal.decision}`, candidate.targetWorkoutIds);
    if (updates.length) await checkWorkouts(client, user.id, updates.map((row) => row.definition.issued));
    warning = ledger.entries[0]?.warning ?? undefined;
    const updated = await storage.updateSwimPlan(client, { planId, expectedRevision: revision, definition: plan.definition, state: { ...plan.state, decisions: [...plan.state.decisions, record] }, workouts: updates });
    returnedPlan = updated.plan;
  } catch (error) { return swimActionFailure(error); }
  const { warning: refreshWarning, ...confirmed } = await confirmedPlanView(context.client, context.user.id, returnedPlan);
  return { ...confirmed, ...(warning ? { warning } : {}), ...(refreshWarning ? { refreshWarning } : {}) };
}

export async function proposeSwimBenchmark(planId: string, revision: number, form: FormData): Promise<ActionResult & { preview?: SwimBenchmarkPreview }> {
  try {
    const { client, user } = await swimContext();
    const { plan } = await ownedSwimPlan(client, user.id, planId, revision);
    requireGeneratedSwimPlan(plan);
    const observation = parseBenchmarkForm(form, plan.definition.setup.course);
    if (!observation) throw new SwimActionError("Enter both 200 and 400 times.", "validation");
    const { today } = await swimToday(client, user.id);
    if (observation.observedOn > today) throw new SwimActionError("Choose the date you swam the assessment.", "validation");
    const calibration = estimateCriticalSwimSpeed(observation);
    if (!calibration.ok) throw new SwimActionError(calibration.error.message, "validation");
    return { ok: true, preview: {
      id: swimInputId({ observation, revision }), observation, planRevision: revision,
      changes: [{ title: `${formatPoolCourse(observation.course)} · 200 / 400 ${observation.course.unit === "yd" ? "yard" : "field"} estimate`,
        before: plan.state.acceptedCalibration ? `${formatSwimTime(Math.round(plan.state.acceptedCalibration.msPer100))} / 100 ${observation.course.unit}` : "Effort only",
        after: `${formatSwimTime(Math.round(calibration.value.msPer100))} / 100 ${observation.course.unit}` }],
    } };
  } catch (error) { return swimActionFailure(error); }
}

export async function decideSwimBenchmark(planId: string, preview: SwimBenchmarkPreview, choice: "accepted" | "rejected"): Promise<ActionResult & { warning?: string; view?: SwimHubView }> {
  let context: Awaited<ReturnType<typeof swimContext>>;
  let returnedPlan: storage.SwimPlanRow;
  try {
    context = await swimContext();
    const { client, user } = context;
    const { plan, workouts } = await ownedSwimPlan(client, user.id, planId, preview.planRevision);
    const observation = parseSwimObservation(preview.observation);
    const calibration = estimateCriticalSwimSpeed(observation);
    if (!calibration.ok) throw new SwimActionError(calibration.error.message, "validation");
    if (!poolCourseEquals(preview.observation.course, plan.definition.setup.course) ||
      preview.id !== swimInputId({ observation: preview.observation, revision: preview.planRevision })) throw new SwimActionError("Review this assessment again.", "validation");
    const selected = z.enum(["accepted", "rejected"]).parse(choice);
    const { today } = await swimToday(client, user.id);
    if (observation.observedOn > today) throw new SwimActionError("Choose the date you swam the assessment.", "validation");
    const generated = applyAcceptedBenchmark(persistedSwimPlan(plan, workouts), calibration.value, {
      asOfISO: today, startedSlotIds: workouts.filter((row) => row.session_id || row.status !== "scheduled").map((row) => swimWorkoutDefinition(row).slotId),
    });
    const record = decision("assessment", selected, { observation, calibration: calibration.value, revision: preview.planRevision, workouts: workouts.map((row) => ({ id: row.id, revision: row.revision, issued: row.definition.issued })) }, preview.id);
    const updates = selected === "rejected" ? [] : futureUpdates(generated, workouts, today, record.id, "Accepted assessment");
    if (updates.length) await checkWorkouts(client, user.id, updates.map((row) => row.definition.issued));
    const updated = await storage.updateSwimPlan(client, {
      planId, expectedRevision: preview.planRevision, definition: plan.definition,
      state: { ...plan.state, observations: [...plan.state.observations, observation],
        acceptedCalibration: selected === "accepted" ? calibration.value : plan.state.acceptedCalibration,
        decisions: [...plan.state.decisions, record] }, workouts: updates,
    });
    returnedPlan = updated.plan;
  } catch (error) { return swimActionFailure(error); }
  return confirmedPlanView(context.client, context.user.id, returnedPlan);
}

export async function previewSwimResume(planId: string, revision: number, startDate: string): Promise<ActionResult & { preview?: SwimResumePreview }> {
  try {
    const { client, user } = await swimContext();
    const schedule = await loadTrainingSchedule(client);
    const { plan, workouts } = await ownedSwimPlan(client, user.id, planId, revision);
    const { today } = await swimToday(client, user.id);
    if (plan.status !== "paused") throw new SwimActionError("Only a paused plan can be resumed.", "validation");
    parseSwimDate(startDate);
    if (startDate < today) throw new SwimActionError("Choose today or a future resume date.", "validation");
    const pause = plan.state.pauseSnapshot;
    if (!pause) throw new SwimActionError("The paused schedule is unavailable. Reload and try again.", "validation");
    const remaining = workouts.filter((row) => pause.workoutIds.includes(row.id) && !row.session_id && row.status === "scheduled")
      .sort((a, b) => a.scheduled_date.localeCompare(b.scheduled_date) || a.id.localeCompare(b.id));
    if (!remaining.length) throw new SwimActionError("No swims remain. Finish this plan and set up another.", "validation");
    const weekIndexes = remaining.map((row) => swimWorkoutDefinition(row).weekIndex);
    const firstWeek = Math.min(...weekIndexes);
    const { weekdays, weekdaysByWeek } = swimPlanDefinition(plan).schedule;
    const weeks = courseWeekRequests(startDate, Math.max(...weekIndexes) - firstWeek + 1, weekdays, weekdaysByWeek?.slice(firstWeek));
    const used = new Map<number, number>();
    // Keep partial weeks and gaps; never pack two issued weeks into one new week.
    const dates = remaining.map((row) => {
      const week = swimWorkoutDefinition(row).weekIndex;
      const index = used.get(week) ?? 0;
      const slot = weeks[week - firstWeek]?.slots[index];
      if (!slot) throw new SwimActionError("The remaining swims need more days. Review the schedule.", "validation");
      used.set(week, index + 1);
      return { id: row.id, revision: row.revision, date: slot.dateISO };
    });
    const overlaps = trainingScheduleAdvice(schedule.entries, dates.map((entry) => entry.date), { source: "swim", programId: planId }).overlaps;
    return { ok: true, preview: { planId, revision, startDate, dates, scheduleRevision: schedule.revision, overlaps } };
  } catch (error) { return swimActionFailure(error); }
}

export async function resumeSwimPlan(preview: SwimResumePreview, acceptOverlap = false): Promise<ActionResult & { warning?: string; view?: SwimHubView }> {
  let context: Awaited<ReturnType<typeof swimContext>>;
  let returnedPlan: storage.SwimPlanRow;
  try {
    context = await swimContext();
    const requestId = scheduleRequestId({ operation: "swim-resume", preview });
    if (await scheduleReplay(context.client, requestId, "swim-resume", preview)) {
      const { plan } = await ownedSwimPlan(context.client, context.user.id, preview.planId);
      return confirmedPlanView(context.client, context.user.id, plan);
    }
    const fresh = await previewSwimResume(preview.planId, preview.revision, preview.startDate);
    if (fresh.error) return fresh;
    if (JSON.stringify(fresh.preview) !== JSON.stringify(preview)) throw new SwimActionError("These dates changed. Preview them again.", "validation");
    if (fresh.preview?.overlaps?.length && !acceptOverlap) throw new SwimActionError("Accept the overlapping workouts before resuming.", "validation");
    context = await swimContext();
    const { client, user } = context;
    const { plan, workouts } = await ownedSwimPlan(client, user.id, preview.planId, preview.revision);
    const updates = preview.dates.map((entry) => {
      const row = workouts.find((workout) => workout.id === entry.id)!;
      return { id: row.id, expected_revision: entry.revision, scheduled_date: entry.date, slot: row.slot, definition: row.definition };
    });
    await checkWorkouts(client, user.id, updates.map((row) => row.definition.issued));
    const record = decision("schedule", "accepted", { preview });
    const resumed = await storage.resumeSwimPlan(client, {
      scheduleReview: scheduleReviewSchema.parse({ revision: preview.scheduleRevision, requestId, acceptOverlap }),
      scheduleInput: preview,
      planId: plan.id, expectedRevision: preview.revision, definition: plan.definition,
      state: { ...plan.state, decisions: [...plan.state.decisions, record] }, workouts: updates,
    });
    returnedPlan = resumed.plan;
  } catch (error) { return swimActionFailure(error); }
  return confirmedPlanView(context.client, context.user.id, returnedPlan);
}
