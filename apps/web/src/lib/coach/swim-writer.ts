import type { SupabaseClient } from "@supabase/supabase-js";
import { scheduleRequestId } from "../schedule/storage";
import type { StoredSwimPlan } from "./reply-store";
import { formDataOf, previewDigestOf, storedPreviewOf, type SwimForm } from "./swim-choice";
import type { SwimPreviewed } from "./swim-plan-request";

/** What the swimming module's own server actions answer, as far as the coach reads it. */
type ModuleAnswer = { ok?: boolean; error?: string; errorCode?: string; guidance?: string; planId?: string };
export type SwimActions = {
  /** The module's own preview of a setup: the plan it would write, and what is on the same days. Nothing is written. */
  preview: (form: FormData) => Promise<ModuleAnswer & { preview?: Parameters<typeof storedPreviewOf>[0] & { id: string; overlaps: readonly unknown[] } }>;
  /** The module's own save of a setup: the plan, its workouts and the schedule, in one commit, and a request made twice is made once. */
  create: (form: FormData) => Promise<ModuleAnswer>;
};

/** What came of writing an accepted swimming plan. `exists` is a plan already written from this proposal, as when the answer to a first accept was lost. */
export type SwimWritten = { status: "written"; swims: number } | { status: "exists"; swims: number } | { status: "changed" } | { status: "off" } | { status: "failed" };
export type SwimWriter = { write(input: { proposalId: string; plan: StoredSwimPlan }): Promise<SwimWritten> };

const NOT_AVAILABLE = /not available/i;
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

/**
 * Writes an accepted swimming plan with the swimming module's own actions, so that its generator, its checks and its schedule commit are the ones that write every swimming plan, and row-level security scopes the write. A plan already
 * active from this proposal is found first and is not written again. The module's preview is taken again, and the plan is written only if it is the plan they were shown; one request id belongs to a proposal, so a request made twice is made once.
 */
export function swimWriter(own: SupabaseClient, userId: string, actions: SwimActions): SwimWriter {
  return {
    async write({ proposalId, plan }) {
      try {
        const active = await own.from("swim_plans").select("id, status, ends_on, definition").eq("user_id", userId).eq("status", "active");
        if (active.error) throw new Error("plans", { cause: active.error });
        const replacing = typeof plan.form["replacePlanId"] === "string" ? plan.form["replacePlanId"] : undefined;
        for (const row of active.data ?? []) {
          // The plan this one replaces is active until it is replaced: it is not a plan written from this proposal, and does not stop it.
          if (replacing !== undefined && (row as { id?: unknown }).id === replacing) continue;
          const definition = (row as { definition?: { schedule?: { startDate?: unknown; weeks?: unknown; weekdays?: unknown }; setup?: { sessionBudgetMinutes?: unknown } } }).definition;
          const schedule = definition?.schedule;
          const same = schedule?.startDate === plan.start && schedule?.weeks === plan.weeks && JSON.stringify([...(Array.isArray(schedule?.weekdays) ? (schedule!.weekdays as number[]) : [])].sort()) === JSON.stringify([...plan.weekdays].sort())
            && definition?.setup?.sessionBudgetMinutes === plan.sessionMinutes;
          return same ? { status: "exists", swims: swimsOf(plan) } : { status: "changed" };
        }
        // The plan to replace is the one they were shown: still active, and ended on the day it was said to have. One they have paused, finished or taken up again since is theirs, and is not replaced.
        if (replacing !== undefined) {
          const old = (active.data ?? []).find((row) => (row as { id?: unknown }).id === replacing) as { ends_on?: unknown } | undefined;
          if (!old || old.ends_on !== plan.replaces?.endedOn) return { status: "changed" };
        }
        const previewed = await actions.preview(formDataOf(plan.form));
        if (!previewed.preview) {
          if (previewed.error && NOT_AVAILABLE.test(previewed.error)) return { status: "off" };
          if (previewed.error && NOT_REPLACEABLE.test(previewed.error)) return { status: "changed" };
          return previewed.guidance || previewed.errorCode === "validation" ? { status: "changed" } : { status: "failed" };
        }
        if (previewDigestOf(storedPreviewOf({ ...previewed.preview, overlaps: previewed.preview.overlaps as never })) !== previewDigestOf(plan.preview)) return { status: "changed" };
        const created = await actions.create(formDataOf(plan.form, {
          requestId: scheduleRequestId({ kind: "coach-swim", proposalId }), previewId: previewed.preview.id,
          ...(previewed.preview.overlaps.length > 0 ? { acceptOverlap: "on" } : {}),
          ...(plan.form["replacePlanId"] !== undefined ? { acceptReplacement: "on" } : {}),
        }));
        if (created.error) return created.errorCode === "validation" ? { status: "changed" } : { status: "failed" };
        return { status: "written", swims: swimsOf(plan) };
      } catch (error) {
        console.error(JSON.stringify({ event: "coach_swim_write_failed", step: error instanceof Error ? error.message : "unknown" }));
        return { status: "failed" };
      }
    },
  };
}
