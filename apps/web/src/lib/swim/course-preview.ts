import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { swimScheduleAdvice, trainingScheduleAdvice } from "@hta/domain";
import { loadTrainingSchedule } from "@/lib/schedule/storage";
import { privateSwimCourseAvailable } from "./course-capability";
import { parseSwimCourseFile } from "./course-file";
import { planPrivateSwimCourse } from "./course-planning";
import type { SwimCourseImportPreview } from "./course-view";
import { parseSetupForm } from "./forms";
import { swimInputId, swimToday } from "./queries";
import { loadSwimReplacement, replacementPlanId } from "./replacement";
import { SwimActionError } from "./server-context";
import { loadSwimStrengthContext } from "./strength-schedule";
import { checkSwimWorkouts } from "./workout-safety";

const choicesSchema = z.array(z.object({
  weekIndex: z.number().int().min(0).max(15),
  workoutIndex: z.number().int().min(0).max(6),
  course: z.object({
    numerator: z.number().int().min(1).max(1000000),
    denominator: z.number().int().min(1).max(1000000), unit: z.literal("m"),
  }).strict(),
}).strict()).max(112);

/** Uses the caller's authenticated athlete client, for both interactive and scheduled previews. */
export async function preparePrivateSwimCourse(form: FormData, { client, user }: { client: SupabaseClient; user: { id: string } }) {
  const schedule = await loadTrainingSchedule(client);
  const replaces = await loadSwimReplacement(client, user.id, replacementPlanId(form));
  if (!await privateSwimCourseAvailable(client)) throw new SwimActionError("Plan imports are unavailable.", "validation");
  const source = parseSwimCourseFile(z.string().parse(form.get("courseFile")));
  const fields = new FormData();
  form.forEach((value, key) => fields.append(key, value));
  fields.set("weeks", String(source.weeks.length));
  const input = parseSetupForm(fields, "course");
  if (input.observation) throw new SwimActionError("Import the course without an assessment.", "validation");
  const { today } = await swimToday(client, user.id);
  if (input.startDate < today) throw new SwimActionError("Choose today or a future start date.", "validation");
  const poolChoices = choicesSchema.parse(JSON.parse(z.string().parse(form.get("poolChoices") ?? "[]")));
  const planned = planPrivateSwimCourse({ source, ...input, poolChoices });
  const strengthContext = await loadSwimStrengthContext(client, user.id);
  const advice = swimScheduleAdvice(strengthContext, input.startDate, source.weeks.length, input.weekdays);
  const sharedAdvice = trainingScheduleAdvice(schedule.entries, planned.workouts.map((workout) => workout.scheduled_date),
    replaces ? { source: "swim", programId: replaces.id } : undefined);
  await checkSwimWorkouts(client, user.id, planned.workouts.map((row) => row.definition.issued));
  const id = swimInputId({
    userId: user.id, definition: planned.definition, workouts: planned.workouts,
    totals: planned.totals, today, strengthContext, confirmationKey: advice.confirmationKey, scheduleRevision: schedule.revision, replaces,
  });
  const preview: SwimCourseImportPreview = {
    id, title: source.title, plan: planned.preview, totals: planned.totals, strengthDays: advice.conflicts.map((day) => day.label), replaces,
    scheduleRevision: schedule.revision, overlaps: sharedAdvice.overlaps,
  };
  return { client, user, planned, preview, input };
}
