import type { Prescription, PrescriptionItem } from "@hta/db";
import { z } from "zod/v4";
import { labels, session, timingsFit, type Session } from "../../../../coach/src/training";

const origin = z.object({ meta: z.object({ headCoach: z.object({ date: z.iso.date(), item: session }) }) });
export function headOrigin(prescription: unknown) {
  return origin.safeParse(prescription).data?.meta.headCoach;
}

type Movement = { id: string; slug: string; exercise: string; kg: number };
export const workoutErrors = {
  changed: "This workout changed. Check your plan.",
  max: "A saved max changed. Ask Coach to update this workout.",
  sharing: "Enable Coach sharing in Settings to start this workout.",
  limited: "Review your limitations before starting this workout.",
  booking: "Open the scheduled workout from Plan.",
  date: "Start this workout on its scheduled day.",
  recorded: "Check the recorded workout in Coach before starting another.",
  failed: "Couldn’t start this workout. Try again.",
};
export class WorkoutUnavailable extends Error {
  constructor(readonly code: keyof typeof workoutErrors) { super(workoutErrors[code]); }
}
export function headPrescription(item: Session, date: string, movements: Movement[]) {
  const { minutes, steps, stepMinutes, sport } = item;
  if (!item.id || (stepMinutes && !timingsFit(steps, stepMinutes, minutes))) throw new WorkoutUnavailable("changed");
  const items: PrescriptionItem[] = [];
  for (const lift of item.lifts ?? []) {
    const matches = movements.filter(m => m.exercise === lift.exercise);
    const movement = matches[0];
    if (!movement || matches.length !== 1 || movement.kg !== lift.maxKg) throw new WorkoutUnavailable("max");
    for (let index = 0; index < lift.setsMax; index++) items.push({
      kind: "main", movementId: movement.id, movementName: lift.exercise, movementSlug: movement.slug,
      sets: 1, reps: lift.repsMin, targetWeightKg: lift.kg, isAmrap: false,
      ...(lift.setsMin !== lift.setsMax && { setRange: { min: lift.setsMin, max: lift.setsMax } }),
      ...(lift.repsMin !== lift.repsMax && { repRange: { min: lift.repsMin, max: lift.repsMax } }),
      ...(index >= lift.setsMin && { optional: true }),
    });
  }
  // A timed session uses the native session-level cardio slot, not an invented movement or intensity.
  if (sport !== "strength") items.push({
    kind: "cardio_external", movementId: "", movementName: labels[sport], durationMin: minutes,
    meta: { modality: sport === "hyrox" ? "other_cardio" : sport },
    cardioPlan: { summary: item.purpose, meta: `${minutes} min`, effort: "",
      segments: steps.map((detail, index) => ({ label: stepMinutes ? `${stepMinutes[index]} min` : `${index + 1}`, detail })) },
  });
  const meta = { headCoach: { date, item }, ...(sport === "hyrox" && { hyroxQuickFormat: "circuit" as const }) };
  return { items, meta } satisfies Prescription;
}
