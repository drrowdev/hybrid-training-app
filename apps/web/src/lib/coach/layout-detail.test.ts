import { describe, expect, it } from "vitest";
import { cleanParts, withoutLiftRamps } from "./layout-detail";
import type { CoachPart, PartMovement } from "./session-parts";

const part = (slug: string, role?: PartMovement["role"], extra: Partial<PartMovement> = {}): CoachPart => ({ kind: "movement", slug, sets: 3, reps: 5, ...(role ? { role } : {}), ...extra });
const slugs = (parts: readonly CoachPart[]) => withoutLiftRamps(parts).map((entry) => (entry.kind === "movement" ? `${entry.slug}:${entry.role ?? "accessory"}` : entry.kind));
const circuit: CoachPart = { kind: "circuit", name: "Carry", rounds: 3, movements: [{ slug: "farmer-carry-db", reps: 1, metres: 30 }] };

it("DC-R3: preserves per-implement loads in circuits without inferring totals or accepting relative increases", () => {
  const station = { slug: "farmer-carry-db", metres: 25 };
  const read = (load: string, notes?: string) => cleanParts([{ ...circuit, movements: [{ ...station, load, notes }, station] }], true);
  expect(read("17,5 kg/dumbbell")).toMatchObject({ parts: [{ movements: [{ load: "17,5 kg", notes: expect.stringContaining("per dumbbell") }, station] }] });
  expect(read("20 kg per hand", "x".repeat(498))).toHaveProperty("problem");
});

it("keeps unilateral ranges and rejects ambiguous rep counts and cues that would lose instructions", () => {
  const movement = part("reverse-lunge", "accessory");
  expect(cleanParts([{ ...movement, reps: "8-10 per leg" }])).toMatchObject({ parts: [{ reps: "8-10/leg" }] });
  expect(cleanParts([{ ...movement, reps: "6 or 8 per side" }])).toHaveProperty("problem");
  expect(cleanParts([{ ...movement, load: "Band-assisted, RIR 2", notes: "x".repeat(500) }])).toHaveProperty("problem");
});

it("DC-R3: new exercises fit the set logger without rounding or deleting historical doses", () => {
  const movement = { kind: "movement", slug: "plank", sets: 1 };
  for (const dose of [{ seconds: 7201 }, { metres: 50001 }, { seconds: 0.5 }, { reps: "4-5.5/leg" }, { sets: 2.5, reps: 4 }]) {
    const given = [{ ...movement, ...dose }];
    expect(cleanParts(given, true)).toHaveProperty("problem");
    expect(cleanParts(given)).toEqual({ parts: given });
  }
  const ride = { kind: "cardio", slug: "bike-outdoor-easy", intensity: "z2", repeats: 5,
    intervals: [{ label: "Steady", effort: "easy", metres: 200000 }] };
  expect(cleanParts([ride], true)).toHaveProperty("parts");
  expect(cleanParts([{ ...ride, repeats: 6 }], true)).toHaveProperty("problem");
});

describe("the warm-ups of a session that are the coach's and not the application's", () => {
  it("leaves out a warm-up part of a lift the session has a main part of, wherever it is, and keeps it for a movement the session does not work (varying only the movement)", () => {
    expect(slugs([part("bench", "warmup"), part("bench", "main"), part("row", "accessory")])).toEqual(["bench:main", "row:accessory"]);
    expect(slugs([part("bench", "main"), part("bench", "warmup")])).toEqual(["bench:main"]);
    expect(slugs([part("scapular-push-up", "warmup"), part("bench", "main")])).toEqual(["scapular-push-up:warmup", "bench:main"]);
  });

  it("leaves out a warm-up part of an accessory the session works, which needs no ramp, and keeps an easier version of a lift, which is another movement", () => {
    expect(slugs([part("incline", "warmup"), part("incline", "accessory")])).toEqual(["incline:accessory"]);
    expect(slugs([part("pull-up", "warmup"), part("weighted-pull-up", "main")])).toEqual(["pull-up:warmup", "weighted-pull-up:main"]);
  });

  it("reads only what the coach marked as a warm-up, and nothing from the order of the exercises", () => {
    const unmarked = [part("scapular-push-up"), part("bench", "accessory"), part("bench", "main")];
    expect(withoutLiftRamps(unmarked)).toEqual(unmarked);
  });

  it("keeps a lift's work that was marked main, accessory or tendon, even when the same lift is also marked as a warm-up", () => {
    expect(slugs([part("bench", "main"), part("bench", "main"), part("bench", "warmup"), part("copenhagen", "tendon")])).toEqual(["bench:main", "bench:main", "copenhagen:tendon"]);
  });

  it("keeps circuits and cardio parts, and changes nothing it is given", () => {
    const cardio: CoachPart = { kind: "cardio", slug: "row-erg", intensity: "z2", intervals: [{ label: "Row", effort: "easy", seconds: 300 }] };
    const given: CoachPart[] = [cardio, circuit, part("bench", "warmup"), part("bench", "main")];
    expect(slugs(given)).toEqual(["cardio", "circuit", "bench:main"]);
    expect(given).toHaveLength(4);
    expect(withoutLiftRamps([circuit])[0]).toBe(circuit);
  });
});
