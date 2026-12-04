import { generateSwimPlan } from "@hta/engine";
import { estimateCriticalSwimSpeed } from "@hta/domain";
import { parseSetupForm } from "@/lib/swim/forms";
import { standaloneWeekRequests } from "@/lib/swim/model";
import { planPreviewPresentation } from "@/lib/swim/presentation";
import { formDataOf, type SwimForm } from "./swim-choice";
import type { SwimPreviewed } from "./swim-plan-request";

/**
 * The swimming module's own preview of a setup, without the database: its own form parser, its own generator and its own preview, as `previewSwimPlan` works them out, and with the same answers for a setup it refuses or cannot write. What it
 * leaves out is what needs the athlete's data: the schedule it would overlap, which is given.
 */
export function offlinePreview(sameDay: readonly { date: string; title: string }[] = []): (form: SwimForm) => Promise<SwimPreviewed> {
  return async (form) => {
    try {
      const input = parseSetupForm(formDataOf(form));
      const calibration = input.observation ? estimateCriticalSwimSpeed(input.observation) : null;
      const generated = generateSwimPlan({
        setup: input.setup, calibration: calibration?.ok ? calibration.value : null, weeks: standaloneWeekRequests(input.startDate, input.weeks, input.weekdays),
      });
      if (!generated.ok) return { ok: false, reason: "invalid" };
      const slots = generated.value.weeks.flatMap((week) => week.slots);
      if (slots.some((slot) => slot.kind !== "workout")) return { ok: false, reason: "guidance" };
      return { ok: true, preview: { ...planPreviewPresentation(generated.value), overlaps: sameDay.map((entry) => ({ date: entry.date, title: entry.title })) } };
    } catch {
      return { ok: false, reason: "invalid" };
    }
  };
}
