import { describe, expect, it } from "vitest";
import type { Prescription } from "@hta/db";
import { weekToRows } from "./coach-program";
import { seedCatalog } from "./seed-catalog";
import type { CoachPart } from "./session-parts";
import type { LayoutSession, WeekLayout } from "./week-layout";
import { prepareAuthoredWarmups, type AuthoredWarmupMovement } from "../planner/authored-warmups";
import { groupPrescriptionByMovement } from "../sessions/movement-grouping";
import { countProgrammedWorkingSets, requiredStrengthItemIndices } from "../sessions/prescription-progress";
import { planMissingPrescriptionSets } from "../sessions/fill-plan-sets";

const catalog = seedCatalog();
const bench: AuthoredWarmupMovement = { id: "bench-press-flat", slug: "bench-press-flat", equipment: "barbell", oneRmKg: 100, tmKg: 90, loadOptions: { barWeightKg: 20, availablePlateWeightsKg: [1.25] } };
const mainLift: CoachPart = { kind: "movement", slug: "bench-press-flat", role: "main", sets: 3, reps: "5", load: "75%", restSeconds: 150 };
const accessory: CoachPart = { kind: "movement", slug: "leg-press-45", sets: 3, reps: "8-10", load: "RIR 2" };
const ramp: CoachPart = { kind: "movement", slug: "bench-press-flat", role: "warmup", sets: 2, reps: "8", load: "50%" };
const drill: CoachPart = { kind: "movement", slug: "goblet-squat", role: "warmup", sets: 1, reps: "10", load: "RIR 5" };

function prescriptionOf(parts: CoachPart[]): Prescription {
  const session: LayoutSession = { modality: "strength", title: "Upper", minutes: 60, intensity: "moderate", parts };
  const layout: WeekLayout = { weekStart: "2027-01-18", reasons: [], days: { Mon: [session], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [] } };
  const { rows, skipped } = weekToRows(layout, { today: "2027-01-17", catalog, weekIndex: 1 });
  expect(skipped).toEqual([]);
  return rows[0]!.prescription;
}

describe("a coach session's warm-up sets in the logger", () => {
  const withRamp = prescriptionOf([ramp, drill, mainLift, accessory]);
  const asAccessory = prescriptionOf([{ ...ramp, role: "accessory" } as CoachPart, { ...drill, role: "accessory" } as CoachPart, mainLift, accessory]);

  it("does not ask for the warm-up sets to be logged and does not count them as work (varying only the role)", () => {
    expect(requiredStrengthItemIndices(asAccessory)).toHaveLength(2 + 1 + 3 + 3);
    expect(requiredStrengthItemIndices(withRamp)).toHaveLength(3 + 3);
    expect(requiredStrengthItemIndices(withRamp).every((index) => withRamp.items[index]!.kind !== "warmup")).toBe(true);
    expect(countProgrammedWorkingSets(withRamp)).toBe(3 + 3);
    expect(countProgrammedWorkingSets(asAccessory)).toBe(2 + 1 + 3 + 3);
  });

  it("puts a lift's warm-up sets with the lift and a drill's with the drill, as warm-up sets", () => {
    const groups = groupPrescriptionByMovement(withRamp);
    const lift = groups.find((group) => group.movementSlug === "bench-press-flat")!;
    expect(lift.slotBuckets).toEqual({ warmup: [0, 1], working: [2, 3, 4], accessory: [] });
    const goblet = groups.find((group) => group.movementSlug === "goblet-squat")!;
    expect(goblet.slotBuckets).toEqual({ warmup: [0], working: [], accessory: [] });
  });

  it("makes the logged sets warm-up sets, so they leave out what the athlete last did", () => {
    const planned = planMissingPrescriptionSets("session-1", withRamp.items, []);
    expect(planned.map((set) => set.setKind)).toEqual(["warmup", "warmup", "warmup", "main", "main", "main", "accessory", "accessory", "accessory"]);
  });

  it("leaves the app's own ramp off a lift the coach gave one for, and adds it for a lift the coach gave none for (varying only the ramp)", () => {
    const warmupsOf = (prescription: Prescription) => prepareAuthoredWarmups(prescription, [bench], null, 87).items.filter((item) => item.kind === "warmup" && item.movementSlug === "bench-press-flat");
    expect(warmupsOf(withRamp)).toHaveLength(2);
    expect(warmupsOf(prescriptionOf([mainLift, accessory])).length).toBeGreaterThan(0);
  });
});
