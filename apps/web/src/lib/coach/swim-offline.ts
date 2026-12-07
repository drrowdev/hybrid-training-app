import { parseSwimCourseFile } from "@/lib/swim/course-file";
import { planPrivateSwimCourse } from "@/lib/swim/course-planning";
import { parseSetupForm } from "@/lib/swim/forms";
import { formDataOf, type SwimForm } from "./swim-choice";
import type { SwimPreviewed } from "./swim-plan-request";

/**
 * The swimming module's own preview of a plan given as a course, without the database: its own form parser, its own course reader and its own planning, as `previewPrivateSwimCourse` works them out, and with the same answers for a setup or a course
 * it refuses. What it leaves out is what needs the athlete's data: the schedule it would overlap, which is given.
 */
export function offlinePreview(sameDay: readonly { date: string; title: string }[] = []): (form: SwimForm) => Promise<SwimPreviewed> {
  return async (form) => {
    try {
      const source = parseSwimCourseFile(String(form["courseFile"] ?? ""));
      const data = formDataOf(form);
      data.set("weeks", String(source.weeks.length));
      const input = parseSetupForm(data, "course");
      const planned = planPrivateSwimCourse({ source, ...input, poolChoices: [] });
      return { ok: true, preview: { ...planned.preview, overlaps: sameDay.map((entry) => ({ date: entry.date, title: entry.title })) } };
    } catch {
      return { ok: false, reason: "invalid" };
    }
  };
}
