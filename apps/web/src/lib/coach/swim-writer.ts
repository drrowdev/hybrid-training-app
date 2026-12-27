import type { SupabaseClient } from "@supabase/supabase-js";
import { parseSwimCourseFile } from "../swim/course-file";
import { SwimInputError } from "../swim/input-error";
import { scheduleInputHash, scheduleRequestId } from "../schedule/storage";
import type { StoredSwimPlan } from "./reply-store";
import { formDataOf, previewDigestOf, storedPreviewOf, type SwimForm } from "./swim-choice";
import { swimFactsOfPlan } from "./swim-facts-tell";
import { writeSwimSteps, type ProfileClient } from "../settings/swim-profile-store";
import type { SwimPreviewed } from "./swim-plan-request";

/** What the swimming module's own server actions answer, as far as the coach reads it. */
type ModuleAnswer = { ok?: boolean; error?: string; errorCode?: string; guidance?: string; planId?: string };
export type SwimActions = {
  /** The module's own preview of a setup: the plan it would write, and what is on the same days. Nothing is written. */
  preview: (form: FormData) => Promise<ModuleAnswer & { preview?: Parameters<typeof storedPreviewOf>[0] & { id: string; overlaps: readonly unknown[] } }>;
  /** The module's own save of a setup: the plan, its workouts and the schedule, in one commit, and a request made twice is made once. */
  create: (form: FormData) => Promise<ModuleAnswer>;
  /** The module's own ending of a plan the athlete archives, which takes the swims still to come out of their calendar and keeps what was swum. Absent where a plan cannot be taken back. */
  archive?: (planId: string, revision: number) => Promise<ModuleAnswer>;
};

/** What came of writing an accepted swimming plan. `exists` is a plan already written from this proposal, as when the answer to a first accept was lost. */
export type SwimWritten = { status: "written"; swims: number } | { status: "exists"; swims: number } | { status: "changed" } | { status: "off" } | { status: "failed" };
/** What came of taking an accepted swimming plan back: `nothing` is no active plan from this proposal, as when it was finished, paused or archived since; `changed` is one that has been started or changed, which is the athlete's. */
export type SwimRemoved = { status: "removed" } | { status: "nothing" } | { status: "changed" } | { status: "off" } | { status: "failed" };
export type SwimWriter = { write(input: { proposalId: string; plan: StoredSwimPlan }): Promise<SwimWritten> };
/** Takes an accepted swimming plan back, with the athlete's own client and the swimming module's own action. */
export type SwimRemover = { remove(input: { plan: StoredSwimPlan }): Promise<SwimRemoved> };

/** What the swimming module's own server actions for a plan given as a course answer, as far as the coach reads them: the preview of the course, and the import that writes it. */
type CoursePlan = Omit<Parameters<typeof storedPreviewOf>[0], "overlaps">;
export type CourseActions = {
  preview: (form: FormData) => Promise<ModuleAnswer & { preview?: { id: string; plan: CoursePlan; overlaps?: readonly unknown[] } }>;
  import: (form: FormData, expectedPreview: string) => Promise<ModuleAnswer>;
  archive?: SwimActions["archive"];
};

export function courseSwimPreview(previewCourse: CourseActions["preview"]): SwimActions["preview"] {
  return async (form) => {
    const { preview, ...rest } = await previewCourse(form);
    return preview ? { ...rest, preview: { id: preview.id, course: preview.plan.course, weeks: preview.plan.weeks, overlaps: (preview.overlaps ?? []) as readonly { date: string; title: string }[] } } : rest;
  };
}

/** The module's actions for a course, as the swims of a plan the coach wrote are previewed and written: the preview is the plan it would write and what is on the same days, and the import is the one the athlete's accept makes, which they have reviewed. */
export function courseSwimActions(actions: CourseActions): SwimActions {
  return {
    preview: courseSwimPreview(actions.preview),
    create(form) {
      form.set("reviewed", "on");
      return actions.import(form, String(form.get("previewId") ?? ""));
    },
    ...(actions.archive ? { archive: actions.archive } : {}),
  };
}

/** What the athlete's active swimming plan says of itself, as far as it is told apart from another: the setup it was written from. */
export type ActiveSwimPlan = { id: string; revision?: number; definition?: { generatorVersion?: unknown; schedule?: { startDate?: unknown; weeks?: unknown; weekdays?: unknown; weekdaysByWeek?: unknown; activeWeeks?: unknown; courseHash?: unknown; calendarWeeks?: unknown } } };

/** A weekday union cannot identify a dated plan: the same days can belong to different weeks. */
export function isPlanOf(row: ActiveSwimPlan, plan: StoredSwimPlan): boolean {
  const schedule = row.definition?.schedule;
  if (schedule?.startDate !== plan.start || (schedule.activeWeeks ?? schedule.weeks) !== plan.weeks ||
    row.definition?.generatorVersion !== plan.generator || !Array.isArray(schedule.weekdays) ||
    [...schedule.weekdays].sort().join() !== [...plan.weekdays].sort().join()) return false;
  const source = plan.form.courseFile;
  if (schedule.courseHash !== undefined && (typeof source !== "string" || schedule.courseHash !== scheduleInputHash(source))) return false;
  try {
    const course = typeof source === "string" ? parseSwimCourseFile(source) : undefined;
    if (course?.weeks.some((week) => week.workouts.some((workout) => workout.elapsed)) && !schedule.courseHash) return false;
    if (schedule.calendarWeeks !== course?.calendarWeeks) return false;
    const days = course?.weekdaysByWeek;
    if (!days) return schedule.weekdaysByWeek === undefined;
    return JSON.stringify(schedule.weekdaysByWeek) === JSON.stringify(plan.weeks === 1 ? [...days, []] : days);
  } catch (error) {
    if (error instanceof SwimInputError) return false;
    throw error;
  }
}

const NOT_AVAILABLE = /not available|unavailable/i;
/** What the module says when the plan the new one was to replace is not there to replace any more: finished or archived by the athlete since. */
const NOT_REPLACEABLE = /no longer available to replace/i;

/** The module's preview of a form as the request reads it: the plan it would write, or why it would not. */
export function swimPreviewer(actions: Pick<SwimActions, "preview">): (form: SwimForm) => Promise<SwimPreviewed> {
  return async (form) => {
    try {
      const answer = await actions.preview(formDataOf(form));
      if (answer.preview) return { ok: true, preview: { ...answer.preview, overlaps: answer.preview.overlaps as never } };
      if (answer.guidance) return { ok: false, reason: "guidance" };
      if (answer.error && NOT_AVAILABLE.test(answer.error)) return { ok: false, reason: "off" };
      return { ok: false, reason: answer.errorCode === "validation" ? "invalid" : "failed" };
    } catch (error) {
      return { ok: false, reason: error instanceof Error && NOT_AVAILABLE.test(error.message) ? "off" : "failed" };
    }
  };
}

const swimsOf = (plan: StoredSwimPlan): number => plan.preview.weeks.reduce((sum, week) => sum + week.swims.length, 0);

/** Recording a past swim advances the plan revision. Only reuse a preview
 * if the source plan and every visit being replaced are still identical. */
export function replacementScope(definition: unknown, workouts: unknown, planId: string, start: string, futureOnly = false) {
  if (!definition || !Array.isArray(workouts)) return;
  const visits: [string, string, string, number][] = [];
  for (const row of workouts) {
    if (row?.plan_id !== planId) continue;
    if (typeof row.scheduled_date !== "string") return;
    if (row.scheduled_date < start) continue;
    if (futureOnly && row.scheduled_date === start) {
      if (row.status === "completed" || row.status === "skipped") continue;
      return;
    }
    if (typeof row.id !== "string" || typeof row.slot !== "string" || !Number.isInteger(row.revision) ||
      row.status !== "scheduled" || row.session_id) return;
    visits.push([row.id, row.scheduled_date, row.slot, row.revision]);
  }
  return scheduleInputHash([definition, visits.sort((a, b) => a[0].localeCompare(b[0]))]);
}

/**
 * Writes an accepted swimming plan with the swimming module's own actions, so that its generator, its checks and its schedule commit are the ones that write every swimming plan, and row-level security scopes the write. A plan already
 * active from this proposal is found first and is not written again. The module's preview is taken again, and the plan is written only if it is the plan they were shown; one request id belongs to a proposal, so a request made twice is made once.
 */
export function swimWriter(own: SupabaseClient, userId: string, actions: SwimActions, today: () => string = () => new Date().toISOString().slice(0, 10)): SwimWriter & SwimRemover {
  return {
    async write({ proposalId, plan }) {
      try {
        const active = await own.from("swim_plans").select("id, status, revision, ends_on, definition").eq("user_id", userId).eq("status", "active");
        if (active.error) throw new Error("plans", { cause: active.error });
        const replacing = typeof plan.form["replacePlanId"] === "string" ? plan.form["replacePlanId"] : undefined;
        for (const row of active.data ?? []) {
          // The plan this one replaces is active until it is replaced: it is not a plan written from this proposal, and does not stop it.
          if (replacing !== undefined && (row as { id?: unknown }).id === replacing) continue;
          return isPlanOf(row as ActiveSwimPlan, plan) ? { status: "exists", swims: swimsOf(plan) } : { status: "changed" };
        }
        // The plan to replace is the one they were shown: still active, and ended on the day it was said to have. One they have paused, finished or taken up again since is theirs, and is not replaced.
        const form = { ...plan.form };
        if (replacing !== undefined) {
          const old = (active.data ?? []).find((row) => row.id === replacing);
          if (!old || old.ends_on !== plan.replaces?.endedOn) return { status: "changed" };
          const partial = typeof form.courseFile === "string" && parseSwimCourseFile(form.courseFile).calendarWeeks === true;
          const changed = form.replacePlanRevision !== undefined && String(old.revision) !== form.replacePlanRevision;
          if (partial || changed) {
            if (typeof form.replaceScope !== "string" || !Number.isInteger(old.revision) ||
              (changed && old.revision <= Number(form.replacePlanRevision))) return { status: "changed" };
            // Finishing the old plan also removes any bookings before the new
            // course starts. Never absorb a new booking in that gap.
            const from = today();
            if (partial && from !== plan.start) return { status: "changed" };
            const visits = await own.from("swim_workouts").select("id,plan_id,scheduled_date,slot,revision,status,session_id")
              .eq("user_id", userId).eq("plan_id", replacing).gte("scheduled_date", from);
            if (visits.error) throw new Error("visits", { cause: visits.error });
            if (replacementScope(old.definition, visits.data, replacing, from, partial) !== form.replaceScope) return { status: "changed" };
            form.replacePlanRevision = String(old.revision);
          }
        }
        const previewed = await actions.preview(formDataOf(form));
        if (!previewed.preview) {
          if (previewed.error && NOT_AVAILABLE.test(previewed.error)) return { status: "off" };
          if (previewed.error && NOT_REPLACEABLE.test(previewed.error)) return { status: "changed" };
          return previewed.guidance || previewed.errorCode === "validation" ? { status: "changed" } : { status: "failed" };
        }
        if (previewDigestOf(storedPreviewOf({ ...previewed.preview, overlaps: previewed.preview.overlaps as never })) !== previewDigestOf(plan.preview)) return { status: "changed" };
        const created = await actions.create(formDataOf(form, {
          requestId: scheduleRequestId({ kind: "coach-swim", proposalId }), previewId: previewed.preview.id,
          ...(previewed.preview.overlaps.length > 0 ? { acceptOverlap: "on" } : {}),
          ...(plan.form["replacePlanId"] !== undefined ? { acceptReplacement: "on" } : {}),
        }));
        if (created.error) return created.errorCode === "validation" ? { status: "changed" } : { status: "failed" };
        // What the plan was written from that rests on their words is theirs to keep: it goes in their profile, so that the next plan and Settings have it and they are not asked again. A profile that cannot be written leaves the plan as it is.
        const facts = swimFactsOfPlan(plan);
        if (Object.keys(facts).length > 0) await writeSwimSteps(own as unknown as ProfileClient, userId, [{ change: facts, on: today() }]).catch(() => undefined);
        return { status: "written", swims: swimsOf(plan) };
      } catch (error) {
        console.error(JSON.stringify({ event: "coach_swim_write_failed", step: error instanceof Error ? error.message : "unknown" }));
        return { status: "failed" };
      }
    },

    /**
     * Takes an accepted swimming plan back with the swimming module's own ending of a plan, which the athlete has in the module as Archive: the swims still to come leave their calendar and what was swum is kept. Only the plan that was written
     * from this proposal, still active and with no swim started, is taken back; a plan the athlete has begun swimming, paused, finished or changed is theirs.
     */
    async remove({ plan }) {
      try {
        if (!actions.archive) return { status: "off" };
        const active = await own.from("swim_plans").select("id, status, revision, ends_on, definition").eq("user_id", userId).eq("status", "active");
        if (active.error) throw new Error("plans", { cause: active.error });
        const row = (active.data ?? []).map((entry) => entry as unknown as ActiveSwimPlan).find((entry) => isPlanOf(entry, plan));
        if (!row || typeof row.revision !== "number") return { status: "nothing" };
        const begun = await own.from("swim_workouts").select("id").eq("user_id", userId).eq("plan_id", row.id).neq("status", "scheduled").limit(1);
        if (begun.error) throw new Error("workouts", { cause: begun.error });
        if ((begun.data ?? []).length > 0) return { status: "changed" };
        const archived = await actions.archive(row.id, row.revision);
        if (archived.error || archived.ok === false) {
          if (archived.error && NOT_AVAILABLE.test(archived.error)) return { status: "off" };
          return archived.errorCode === "validation" ? { status: "changed" } : { status: "failed" };
        }
        return { status: "removed" };
      } catch (error) {
        console.error(JSON.stringify({ event: "coach_swim_remove_failed", step: error instanceof Error ? error.message : "unknown" }));
        return { status: "failed" };
      }
    },
  };
}
