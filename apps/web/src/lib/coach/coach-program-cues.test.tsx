import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Prescription } from "@hta/db";
import { FocusStripLogger } from "@/components/session/FocusStripLogger";
import { WorkoutExercises } from "@/components/today/WorkoutExercises";
import { prepareAuthoredWarmups } from "../planner/authored-warmups";
import { groupPrescriptionByMovement } from "../sessions/movement-grouping";
import { seedCatalog } from "./seed-catalog";
import type { LayoutSession } from "./week-layout";
import { planWeekWrite } from "./week-write";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }) }));

const catalog = seedCatalog();
function scheduled({ modality, parts, note }: Pick<LayoutSession, "modality" | "parts" | "note">) {
  const session: LayoutSession = { title: "Monday", intensity: "moderate", minutes: 45, modality, parts, note };
  const today = "2027-01-18";
  const decision = planWeekWrite({
    block: null, existing: [], today, catalog,
    layout: { weekStart: today, reasons: [], days: { Mon: [session], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [] } },
  });
  if (decision.status !== "plan") throw new Error("Workout not scheduled");
  return decision.plan.insertions[0]!.prescription;
}

function logger(prescription: Prescription) {
  return renderToStaticMarkup(<FocusStripLogger
    sessionId="session" groups={groupPrescriptionByMovement(prescription, true)} preserveOrder
    setsByMovement={new Map()} tmBySlug={{}} oneRmBySlug={{}} loggedItemIndices={new Set()}
    loggedSetIdByItemIndex={{}} priorBests={{}} addStrengthSet={vi.fn()} updateStrengthSet={vi.fn()}
    hapticsEnabled={false} timerSoundEnabled={false} restTimerEnabled={false}
    authoredCardio={{ units: "metric", logs: [], action: vi.fn() }}
  />);
}

describe("DC-K4: session instructions at workout start", () => {
  it("keeps the whole condition through ramp replacement without splitting the lift or replacing its cue", () => {
    const note = "Keep it upper-body only if walking or stairs still feel off, or if easy activity made soreness worse the next day.";
    const cue = "Pause at the chest.";
    const written = scheduled({ modality: "strength", note, parts: [
      { kind: "movement", slug: "bench-press-flat", role: "warmup", sets: 2, reps: 8, load: "20 kg" },
      { kind: "movement", slug: "bench-press-flat", role: "main", sets: 3, reps: 5, load: "70 kg", notes: cue },
      { kind: "movement", slug: "leg-press-45", sets: 2, reps: 10 },
    ] });
    const started = prepareAuthoredWarmups(written, [{
      id: "bench-press-flat", slug: "bench-press-flat", equipment: "barbell", oneRmKg: 100, tmKg: 90,
      loadOptions: { barWeightKg: 20, availablePlateWeightsKg: [1.25] },
    }], null, null);
    expect(written.items[0]?.kind).toBe("main");
    expect(started.items[0]?.kind).toBe("warmup");
    expect(started.items.filter((item) => item.movementSlug === "leg-press-45")).toHaveLength(2);
    for (const detailed of [false, true]) {
      const preview = renderToStaticMarkup(<WorkoutExercises items={written.items} detailed={detailed} />);
      expect(preview.split(note)).toHaveLength(2);
      expect(preview.split(cue)).toHaveLength(2);
      expect(preview).toContain("3 × 5");
    }
    expect(logger(started).split(note)).toHaveLength(2);
  });

  it("keeps a circuit instruction once alongside the opening station's own note", () => {
    const note = "Stop the circuit if your stride changes.";
    const cue = "Short steps.";
    const prescription = scheduled({ modality: "hyrox", note, parts: [
      { kind: "circuit", name: "Carry", rounds: 3, movements: [
        { slug: "sled-push-heavy", metres: 15, notes: cue }, { slug: "farmer-carry-db", metres: 30 },
      ] },
    ] });
    expect(prescription.items).toHaveLength(6);
    for (const html of [renderToStaticMarkup(<WorkoutExercises items={prescription.items} />), logger(prescription)]) {
      expect(html.split(note)).toHaveLength(2);
      expect(html.split(cue)).toHaveLength(2);
    }
  });

  it("keeps an identical drill and session cue once before a mobility workout", () => {
    const note = "Stay in a comfortable range.";
    const prescription = scheduled({ modality: "mobility", note, parts: [
      { kind: "movement", role: "warmup", slug: "goblet-squat", sets: 2, reps: 8, notes: note },
      { kind: "movement", slug: "pull-up-overhand", sets: 2, reps: 3 },
    ] });
    expect(prescription.items[0]).toMatchObject({ kind: "warmup", notes: note });
    for (const html of [renderToStaticMarkup(<WorkoutExercises items={prescription.items} />), logger(prescription)]) {
      expect(html.split(note)).toHaveLength(2);
      expect(html.indexOf(note)).toBeLessThan(html.indexOf(prescription.items[0]!.movementName!));
    }
  });

  it("keeps the condition with the interval cue when a mixed workout opens with cardio", () => {
    const note = "Skip the stations if your legs feel heavy.";
    const cue = "Keep this easy.";
    const prescription = scheduled({ modality: "hyrox", note, parts: [
      { kind: "cardio", slug: "run-easy-z2", intensity: "z2", notes: cue,
        intervals: [{ label: "Easy", effort: "easy", seconds: 300 }] },
      { kind: "movement", slug: "farmer-carry-db", sets: 2, metres: 30 },
    ] });
    for (const html of [renderToStaticMarkup(<WorkoutExercises items={prescription.items} />), logger(prescription)]) {
      expect(html.split(note)).toHaveLength(2);
      expect(html.split(cue)).toHaveLength(2);
    }
  });
});
