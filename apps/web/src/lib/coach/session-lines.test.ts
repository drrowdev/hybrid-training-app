import { describe, expect, it } from "vitest";
import type { CoachPlan, PlanSession } from "./plan-eval";
import { planToProgram } from "./coach-program";
import { seedCatalog } from "./seed-catalog";
import { movementsNeedingMax, sessionLines } from "./session-lines";
import type { CoachPart } from "./session-parts";

const parts: CoachPart[] = [
  { kind: "movement", slug: "bench-press-flat", role: "main", sets: 4, reps: "5", load: "70%", restSeconds: 150, notes: "Smooth bar speed." },
  { kind: "movement", slug: "pull-up-overhand", sets: 3, reps: "6-8", load: "RIR 2" },
  { kind: "circuit", name: "Carry", rounds: 3, movements: [{ slug: "farmer-carry-db", metres: 30, load: "24 kg", restSeconds: 60 }, { slug: "plank", seconds: 30 }] },
  { kind: "circuit", name: "Sled", rounds: 2, movements: [{ slug: "sled-push-heavy", metres: 12, load: "90 kg", restSeconds: 60, notes: "Short steps." }, { slug: "farmer-carry-db", metres: 20, load: "RIR 4" }] },
  { kind: "cardio", slug: "run-tempo", intensity: "threshold", repeats: 3, intervals: [{ label: "Tempo", effort: "steady", seconds: 240 }, { label: "Jog", effort: "recovery", seconds: 120 }] },
];
const session: PlanSession = { modality: "hyrox", title: "Mixed", minutes: 60, intensity: "moderate", parts };
const plan: CoachPlan = {
  goalAssessment: "x", assumptions: [], questions: [], lifestyle: [], monitoring: [], phases: [],
  detailedWeeks: [{ weekStart: "2027-01-18", days: { Mon: [session] } }],
};
const prescription = planToProgram(plan, { today: "2027-01-17", catalog: seedCatalog() }).rows[0]!.prescription;

describe("a coach session read back as lines", () => {
  it("counts stored sets back into sets and reps, and shows weight, rest, circuits and intervals", () => {
    const lines = sessionLines(prescription, { oneRmByMovementId: { "bench-press-flat": 100 } });
    expect(lines.map((line) => [line.name, line.detail, line.group])).toEqual([
      ["Bench Press (flat)", "4 × 5 · 70 kg · 70% · rest 2:30", undefined],
      ["Pull-Up (overhand)", "3 × 6–8 · RIR 2 · rest 1:30", undefined],
      ["Farmer Carry (DB)", "30 m · 24 kg · rest 1:00", "Carry · 3 rounds"],
      ["Plank", "30 s · rest 1:30", "Carry · 3 rounds"],
      ["Sled Push", "12 m · 90 kg · rest 1:00", "Sled · 2 rounds"],
      ["Farmer Carry (DB)", "20 m · RIR 4 · rest 1:30", "Sled · 2 rounds"],
      ["Tempo Run", "3 rounds: Tempo 4 min steady · Jog 2 min recovery", undefined],
    ]);
    expect(lines[0]!.note).toBe("Smooth bar speed.");
    expect(lines[4]!.note).toBe("Short steps.");
  });

  it("flags a percentage load the app has no one-rep max for, once per exercise", () => {
    const lines = sessionLines(prescription, { oneRmByMovementId: {} });
    expect(lines[0]).toMatchObject({ detail: "4 × 5 · 70% · no saved 1RM · rest 2:30", needsMax: true });
    expect(movementsNeedingMax([...lines, ...lines])).toEqual(["Bench Press (flat)"]);
  });
});
