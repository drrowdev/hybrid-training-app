import { describe, expect, it } from "vitest";
import type { Prescription } from "@hta/db";
import { resolveTargetLoadKg } from "@hta/domain";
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
const pullUp: AuthoredWarmupMovement = { id: "weighted-pull-up", slug: "weighted-pull-up", equipment: "bodyweight", oneRmKg: 132, tmKg: 119, loadOptions: { availablePlateWeightsKg: [1.25] } };
const mainLift: CoachPart = { kind: "movement", slug: "bench-press-flat", role: "main", sets: 3, reps: "5", load: "75%", restSeconds: 150 };
const accessory: CoachPart = { kind: "movement", slug: "leg-press-45", sets: 3, reps: "8-10", load: "RIR 2" };
const ramp: CoachPart = { kind: "movement", slug: "bench-press-flat", role: "warmup", sets: 2, reps: "8", load: "50%" };
const drill: CoachPart = { kind: "movement", slug: "goblet-squat", role: "warmup", sets: 2, reps: "10", load: "RIR 3" };

function prescriptionOf(parts: CoachPart[]): Prescription {
  const session: LayoutSession = { modality: "strength", title: "Upper", minutes: 60, intensity: "moderate", parts };
  const layout: WeekLayout = { weekStart: "2027-01-18", reasons: [], days: { Mon: [session], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [] } };
  const { rows, skipped } = weekToRows(layout, { today: "2027-01-17", catalog, weekIndex: 1 });
  expect(skipped).toEqual([]);
  return rows[0]!.prescription;
}

/** The session as it is when the athlete starts it: with the warm-ups the application issues from their warm-up settings (null: the default). */
const started = (prescription: Prescription, scheme: unknown = null, movements: AuthoredWarmupMovement[] = [bench, pullUp]): Prescription => prepareAuthoredWarmups(prescription, movements, scheme, 87);
const warmupsOf = (prescription: Prescription, slug: string) => prescription.items.filter((item) => item.kind === "warmup" && item.movementSlug === slug);

describe("a coach session's warm-up sets, once the athlete starts it", () => {
  const written = prescriptionOf([drill, ramp, mainLift, accessory]);
  const session = started(written);

  it("holds the coach's drill as warm-up sets and the lift's ramp as the application's, and the coach's ramp of the lift is not in what was written", () => {
    expect(written.items.map((item) => `${item.kind} ${item.movementSlug}`)).toEqual([
      "warmup goblet-squat", "warmup goblet-squat", "main bench-press-flat", "main bench-press-flat", "main bench-press-flat", "accessory leg-press-45", "accessory leg-press-45", "accessory leg-press-45",
    ]);
    expect(warmupsOf(session, "bench-press-flat")).toHaveLength(3);
    expect(session.items.map((item) => item.kind)).toEqual(["warmup", "warmup", "warmup", "warmup", "warmup", "main", "main", "main", "accessory", "accessory", "accessory"]);
  });

  it("does not ask for the warm-up sets to be logged and does not count them as work", () => {
    expect(requiredStrengthItemIndices(session)).toHaveLength(3 + 3);
    expect(requiredStrengthItemIndices(session).every((index) => session.items[index]!.kind !== "warmup")).toBe(true);
    expect(countProgrammedWorkingSets(session)).toBe(3 + 3);
  });

  it("puts the lift's ramp with the lift, as warm-up sets before its working sets, and the drill in a place of its own", () => {
    const groups = groupPrescriptionByMovement(session);
    const lift = groups.find((group) => group.movementSlug === "bench-press-flat")!;
    expect(lift.slotBuckets).toEqual({ warmup: [0, 1, 2], working: [3, 4, 5], accessory: [] });
    const goblet = groups.find((group) => group.movementSlug === "goblet-squat")!;
    expect(goblet.slotBuckets).toEqual({ warmup: [0, 1], working: [], accessory: [] });
    expect(groups).toHaveLength(3);
  });

  it("makes the logged sets warm-up sets, so they leave out what the athlete last did", () => {
    expect(planMissingPrescriptionSets("session-1", session.items, []).map((set) => set.setKind))
      .toEqual(["warmup", "warmup", "warmup", "warmup", "warmup", "main", "main", "main", "accessory", "accessory", "accessory"]);
  });

  it("is the athlete's own warm-up scheme that gives the lift its ramp, and the coach's ramp neither stands in for it nor adds to it (varying only the scheme)", () => {
    const without = prescriptionOf([drill, mainLift, accessory]);
    const slugs = (prescription: Prescription) => warmupsOf(started(prescription, scheme), "bench-press-flat").length;
    const scheme: { setCount: number; percentLadder: number[]; repLadder: number[]; anchor?: string } = { setCount: 0, percentLadder: [], repLadder: [] };
    expect([slugs(written), slugs(without)]).toEqual([0, 0]);
    scheme.setCount = 2; scheme.percentLadder = [35, 65]; scheme.repLadder = [8, 2]; scheme.anchor = "training_max";
    expect([slugs(written), slugs(without)]).toEqual([2, 2]);
    expect(warmupsOf(started(written), "bench-press-flat")).toHaveLength(3);
  });
});

describe("a coach session's weighted pull-up, whose load counts the bodyweight", () => {
  const heavy: CoachPart = { kind: "movement", slug: "weighted-pull-up", role: "main", sets: 3, reps: "5", load: "20 kg" };
  const easier: CoachPart = { kind: "movement", slug: "pull-up-overhand", role: "warmup", sets: 2, reps: "5" };
  const context = { isSystemLoad: true, bodyweightKg: 87, oneRmKg: 132, tmKg: 119 };

  it("gets the application's ramp on its own card, and the easier pull-up the coach wrote is a warm-up of its own before it", () => {
    const session = started(prescriptionOf([easier, heavy, accessory]));
    const groups = groupPrescriptionByMovement(session);
    const lift = groups.find((group) => group.movementSlug === "weighted-pull-up")!;
    expect(lift.slotBuckets.warmup.length).toBeGreaterThan(0);
    expect(lift.slotBuckets.working).toHaveLength(3);
    expect(groups.filter((group) => group.movementSlug === "weighted-pull-up")).toHaveLength(1);
    expect(groups.find((group) => group.movementSlug === "pull-up-overhand")!.slotBuckets).toEqual({ warmup: [0, 1], working: [], accessory: [] });
    expect(requiredStrengthItemIndices(session).filter((index) => session.items[index]!.movementSlug === "weighted-pull-up")).toHaveLength(3);
  });

  it("reads the kilograms of a warm-up the coach gave a bodyweight-counted movement as the load added to the belt (varying only the marker)", () => {
    const warmups = prescriptionOf([{ kind: "movement", slug: "weighted-pull-up", role: "warmup", sets: 2, reps: "5", load: "10 kg" }, mainLift, accessory]).items.filter((item) => item.kind === "warmup");
    expect(warmups.map((item) => resolveTargetLoadKg(item, context))).toEqual([10, 10]);
    const unmarked = warmups.map((item) => { const { systemLoad: _marker, ...rest } = item; void _marker; return resolveTargetLoadKg(rest, context); });
    expect(unmarked).toEqual([0, 0]);
  });
});
