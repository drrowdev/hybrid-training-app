import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { PrescriptionItem } from "@hta/db";
import { WorkoutExercises } from "./WorkoutExercises";

const render = (items: unknown[]) =>
  renderToStaticMarkup(<WorkoutExercises items={items as PrescriptionItem[]} detailed />);

describe("WorkoutExercises detailed view", () => {
  it("keeps an authored workout's rehab where the lifter placed it, labelled Rehab", () => {
    const item = (kind: string, movementId: string, movementName: string, part: string, extra: Record<string, unknown> = {}) =>
      ({ kind, movementId, movementName, sets: 1, reps: 8, meta: { authoredPartId: part, ...extra } });
    const html = render([
      item("main", "bench", "Bench Press", "p1"),
      item("accessory", "row", "Chest-Supported Row", "p2"),
      item("tendon", "cph", "Copenhagen Plank", "p3", { rehab: true }),
    ]);
    expect(html).not.toContain("Warm-up rehab");
    expect(html.indexOf("Main lifts")).toBeLessThan(html.indexOf("Accessories"));
    expect(html.indexOf("Accessories")).toBeLessThan(html.indexOf(">Rehab<"));
    expect(html).toContain('data-testid="session-preview-section-rehab"');
  });

  it("keeps Warm-up rehab first on a program that is not authored", () => {
    const html = render([
      { kind: "main", movementId: "bench", movementName: "Bench Press", sets: 1, reps: 8, meta: {} },
      { kind: "tendon", movementId: "cph", movementName: "Copenhagen Plank", sets: 1, reps: 8, meta: { rehab: true } },
    ]);
    expect(html.indexOf("Warm-up rehab")).toBeLessThan(html.indexOf("Main lifts"));
  });

  it("shows a mixed circuit once, with its round count, outside Accessories", () => {
    const station = (round: number, position: number, over: Record<string, unknown>) => {
      const id = `part-1:${round}:${position}`;
      return {
        sets: 1, circuit: { id, name: "Station circuit", position: 0, size: 1, rounds: 1 },
        meta: { authoredPartId: id }, ...over,
      };
    };
    const items = [
      { kind: "accessory", movementId: "cossack", movementName: "Loaded Cossack Squat", sets: 1, reps: 8 },
      ...[0, 1, 2].flatMap((round) => [
        station(round, 0, { kind: "accessory", movementId: "carry", movementName: "Farmer Carry (KB)", distanceM: { min: 40, max: 40 } }),
        station(round, 1, { kind: "cardio_threshold", movementId: "ski", movementName: "Ski Erg",
          cardioPlan: { summary: "Ski Erg", segments: [{ label: "Ski Erg", detail: "500 m" }], effort: "" } }),
      ]),
    ];
    const html = render(items);
    expect(html).toContain("Station circuit");
    expect(html).toContain("3 rounds");
    expect(html.match(/Farmer Carry/g)).toHaveLength(1);
    expect(html.match(/Ski Erg/g)).toHaveLength(1);
    expect(html).toContain("40 m");
    expect(html).not.toContain("1 × 40 m");
    const accessories = html.slice(html.indexOf("Accessories"), html.indexOf("Station circuit"));
    expect(accessories).toContain("Loaded Cossack Squat");
    expect(accessories).not.toContain("Farmer Carry");
  });

  it("shows a note once, as the cue", () => {
    const html = render([{
      kind: "tendon", movementId: "c", movementName: "Copenhagen Plank", sets: 1,
      holdSec: { min: 20, max: 20 }, notes: "Isometric. Side plank for lower leg",
      meta: { rehab: true },
    }]);
    expect(html.match(/Side plank for lower leg/g)).toHaveLength(1);
    expect(html).toContain("1 × 20s hold");
  });

  it("shows a movement with warm-up sets only under Warm-up and not as a main lift, and keeps a lift's own warm-up sets with it", () => {
    const html = renderToStaticMarkup(<WorkoutExercises items={[
      { kind: "warmup", movementId: "d", movementName: "Band Pull-Apart", sets: 1, reps: 15, meta: { authoredPartId: "p0" } },
      { kind: "warmup", movementId: "b", movementName: "Bench", sets: 1, reps: 8, meta: { authoredPartId: "p1" } },
      { kind: "main", movementId: "b", movementName: "Bench", sets: 1, reps: 5, percentTm: 75, meta: { authoredPartId: "p1" } },
      { kind: "accessory", movementId: "a", movementName: "Curl", sets: 1, reps: 10, meta: { authoredPartId: "p2" } },
    ] as unknown as PrescriptionItem[]} />);
    expect(html.indexOf("Warm-up")).toBeGreaterThan(-1);
    expect(html.indexOf("Warm-up")).toBeLessThan(html.indexOf("Band Pull-Apart"));
    expect(html.indexOf("Band Pull-Apart")).toBeLessThan(html.indexOf("Main lifts"));
    expect(html.indexOf("Main lifts")).toBeLessThan(html.indexOf("Bench"));
    expect(html.match(/Band Pull-Apart/g)).toHaveLength(1);
    const asAccessory = renderToStaticMarkup(<WorkoutExercises items={[
      { kind: "accessory", movementId: "d", movementName: "Band Pull-Apart", sets: 1, reps: 15, meta: { authoredPartId: "p0" } },
      { kind: "main", movementId: "b", movementName: "Bench", sets: 1, reps: 5, percentTm: 75, meta: { authoredPartId: "p1" } },
    ] as unknown as PrescriptionItem[]} />);
    expect(asAccessory).not.toContain("Warm-up");
  });

  it("lists accessories after the main lifts", () => {
    const html = render([
      { kind: "main", movementId: "b", movementName: "Bench", sets: 1, reps: 5, percentTm: 75 },
      { kind: "accessory", movementId: "a", movementName: "Curl", sets: 1, reps: 10 },
      { kind: "accessory", movementId: "a", movementName: "Curl", sets: 1, reps: 10 },
    ]);
    expect(html).toContain("Accessories");
    expect(html).toContain("2 × 10");
  });

  it("does not repeat the conditioning name or effort", () => {
    const html = render([{
      kind: "cardio_easy", movementId: "r", movementName: "Easy Run — Z2",
      cardioPlan: {
        summary: "Easy Run — Z2", meta: "",
        segments: [{ label: "Easy Run — Z2", detail: "40–60 min Zone 2" }], effort: "Zone 2",
      },
    }]);
    expect(html.match(/Easy Run — Z2/g)).toHaveLength(1);
    expect(html.match(/Zone 2/g)).toHaveLength(1);
  });
});
