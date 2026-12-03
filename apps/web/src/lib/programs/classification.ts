import type { Prescription } from "@hta/db";
import { classifySessionModality, effectiveStressLoad, type ClassifierMovement } from "@/lib/planner/session-modality";

/** What the planner stamps on a saved workout: its role, modality and stress load, derived from its items. */
export function workoutClassification(prescription: Prescription) {
  const movements: ClassifierMovement[] = prescription.items.map((item) => item.kind.startsWith("cardio_")
    ? { kind: "conditioning", cardioBlock: { mode: item.kind === "cardio_z2" ? "z2" : "hiit", durationMinutes: item.durationMin ?? 0 }, estimatedHardSets: 0 }
    : item.kind === "warmup" ? { kind: "warmup", estimatedHardSets: 0 }
    : { kind: item.kind === "main" ? "main" : "accessory", bucket: item.kind === "main" ? "main" : "accessory", estimatedHardSets: 1 });
  const sessionModality = classifySessionModality({ movements });
  return {
    role: prescription.items.every((item) => item.kind.startsWith("cardio_")) ? "cardio" : "strength",
    session_modality: sessionModality,
    effective_stress_load: effectiveStressLoad({ modality: sessionModality, hardSets: movements.reduce((sum, movement) => sum + movement.estimatedHardSets, 0) }),
  };
}
