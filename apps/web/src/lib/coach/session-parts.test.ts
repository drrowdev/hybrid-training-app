import { describe, expect, it } from "vitest";
import { compileAuthoredWorkout, type AuthoredProgramDefinition } from "@hta/domain";
import { authoredProgramSchema } from "../programs/authored/schema";
import { seedCatalog } from "./seed-catalog";
import type { CoachPlan, PlanSession } from "./plan-eval";
import { catalogLines, checkSessionParts, checkSessionPartsOf, estimateMinutes, partsToAuthored, readParts, type CatalogMovement, type CoachPart } from "./session-parts";

const uuid = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const catalog: CatalogMovement[] = [
  { id: uuid(1), slug: "bench-press-flat", displayName: "Bench", pattern: "press", equipment: "barbell-bench", primaryMuscles: ["chest"] },
  { id: uuid(2), slug: "back-squat-high-bar", displayName: "Back squat", pattern: "squat", equipment: "barbell" },
  { id: uuid(3), slug: "leg-press-45", displayName: "Leg press", pattern: "squat", equipment: "machine-leg-press" },
  { id: uuid(4), slug: "run-easy-z2", displayName: "Easy run", pattern: "cardio", modality: "run", equipment: "shoes" },
  { id: uuid(5), slug: "sled-drag-light", displayName: "Sled drag", pattern: "cardio", equipment: "sled" },
  { id: uuid(6), slug: "farmer-carry-db", displayName: "Farmer carry", pattern: "carry", equipment: "dumbbells" },
  { id: uuid(7), slug: "burpee", displayName: "Burpee", pattern: "cardio", equipment: "bodyweight" },
  { id: uuid(8), slug: "broad-jump", displayName: "Broad jump", pattern: "plyometric", equipment: "bodyweight" },
];
const triggers = [{ label: "deep squats", patterns: ["squat"], except: ["leg-press-45"] }];
const ids = () => { let n = 100; return () => uuid(++n); };

const strength: CoachPart[] = [
  { kind: "movement", slug: "bench-press-flat", role: "main", sets: 3, reps: "5", load: "80 kg", restSeconds: 150 },
  { kind: "movement", slug: "leg-press-45", sets: 3, reps: "8-10", load: "RIR 2" },
];
const session = (modality: PlanSession["modality"], minutes: number, parts?: CoachPart[]): PlanSession =>
  ({ modality, title: "Session", minutes, intensity: "moderate", ...(parts ? { parts } : {}) });
const planOf = (...sessions: PlanSession[]): CoachPlan => ({
  goalAssessment: "x", assumptions: [], questions: [], lifestyle: [], monitoring: [], phases: [],
  detailedWeeks: [{ weekStart: "2027-01-18", days: { Mon: sessions } }],
});
const codes = (plan: CoachPlan) => checkSessionParts(plan, catalog, triggers).map((finding) => `${finding.level}:${finding.code}`);

describe("coach session parts", () => {
  it("DC-R3: every shared catalogue entry compiles with its own identity and an executable dose", () => {
    const all = seedCatalog();
    expect(new Set(all.map((move) => move.slug)).size).toBe(all.length);
    for (const { slug, pattern, modality } of all) {
      const part: CoachPart = pattern !== "cardio" ? { kind: "movement", slug, reps: 5, sets: 1 }
        : modality ? { kind: "cardio", slug, intensity: "z2", intervals: [{ label: "Steady", effort: "easy", seconds: 300 }] }
          : { kind: "circuit", name: "Stations", rounds: 2, movements: [{ slug, metres: 20 }, { slug: "plank", seconds: 30 }] };
      const { problems, parts } = partsToAuthored([part], all, ids());
      expect(problems, slug).toEqual([]);
      const { items } = compileAuthoredWorkout({ id: "w", name: "Trial", weekday: 0, parts }, all);
      expect(items[0], slug).toMatchObject({ movementSlug: slug, ...(part.kind === "cardio" ? { durationMin: 5 } :
        part.kind === "circuit" ? { distanceM: { min: 20 } } : { reps: 5 }) });
    }
  });

  it("lists the catalog as one compact line per movement, with nothing about the athlete", () => {
    expect(catalogLines(catalog)[3]).toBe("run-easy-z2|cardio|shoes|run");
  });

  it("converts strength, circuit and cardio parts into a workout that the builder's own schema and compiler accept", () => {
    const next = ids();
    const converted = partsToAuthored([
      ...strength,
      { kind: "circuit", name: "Carry", rounds: 4, movements: [{ slug: "sled-drag-light", metres: 10 }, { slug: "farmer-carry-db", metres: 30, load: "24 kg" }] },
      { kind: "cardio", slug: "run-easy-z2", intensity: "z2", intervals: [{ label: "Run", effort: "easy", seconds: 1800 }] },
    ], catalog, next);
    expect(converted.problems).toEqual([]);
    const workout = { id: next(), name: "Monday", weekday: 0, parts: converted.parts };
    const definition: AuthoredProgramDefinition = {
      version: 2, activity: "hybrid", name: "Coach week", weeks: [{ type: "Build", sets: "3", reps: "5", pct: 75 }], workouts: [workout],
    };
    expect(authoredProgramSchema.safeParse(definition).success).toBe(true);
    expect(compileAuthoredWorkout(workout, catalog).items.length).toBe(3 + 3 + 8 + 1);
  });

  it("builds a warm-up part as the accessory work the builder has, rests it as a warm-up, and still refuses a part that does not fit", () => {
    const next = ids();
    const converted = partsToAuthored([
      { kind: "movement", slug: "bench-press-flat", role: "warmup", sets: 2, reps: "5", load: "RIR 5" },
      { kind: "movement", slug: "bench-press-flat", role: "warmup", sets: 1, reps: "5", load: "40 kg", restSeconds: 30 },
      { kind: "movement", slug: "bench-press-flat", role: "main", sets: 3, reps: "5", load: "80 kg" },
    ], catalog, next);
    expect(converted.problems).toEqual([]);
    const movements = converted.parts.map((part) => (part.kind === "movement" ? part.movement : null));
    expect(movements.map((movement) => [movement?.role, movement?.restSeconds])).toEqual([["accessory", 60], ["accessory", 30], ["main", 180]]);
    expect(converted.warmupIds).toEqual(new Set([converted.parts[0]!.id, converted.parts[1]!.id]));
    const workout = { id: next(), name: "Monday", weekday: 0, parts: converted.parts };
    const definition: AuthoredProgramDefinition = { version: 2, activity: "hybrid", name: "Coach week", weeks: [{ type: "Build", sets: "3", reps: "5", pct: 75 }], workouts: [workout] };
    expect(authoredProgramSchema.safeParse(definition).success).toBe(true);
    expect(compileAuthoredWorkout(workout, catalog).items.length).toBe(2 + 1 + 3);
  });

  it("reads \"bodyweight\" as no external load, and reports any other words", () => {
    const converted = (load: string) => partsToAuthored([{ kind: "movement", slug: "bench-press-flat", sets: 3, reps: "5", load }], catalog, ids()).problems.map((problem) => problem.code);
    expect(converted("bodyweight")).toEqual([]);
    expect(converted("heavy")).toEqual(["bad_load"]);
  });

  it("DC-R3: keeps the unit on a direct circuit import and rejects ambiguous amounts", () => {
    const imported = (load: string) => partsToAuthored([{ kind: "circuit", name: "Pair", rounds: 2, movements: [
      { slug: "farmer-carry-db", metres: 20, load, notes: "Walk tall." }, { slug: "broad-jump", reps: 2 },
    ] }], catalog, ids());
    const { parts, problems } = imported("12.5 kg each hand");
    expect(problems).toEqual([]);
    const { items } = compileAuthoredWorkout({ id: "w", name: "Pair", weekday: 0, parts }, catalog);
    expect(items.filter((item) => item.movementSlug === "farmer-carry-db")).toMatchObject(
      [1, 2].map(() => ({ targetWeightKg: 12.5, notes: expect.stringMatching(/per hand.*Walk tall/) })));
    for (const load of ["+5 kg per hand", "20 kg per side", "10-20 kg per hand"]) {
      expect(imported(load).problems).toMatchObject([{ code: "bad_load" }]);
    }
  });

  it("reports what does not fit instead of repairing it", () => {
    const converted = partsToAuthored([
      { kind: "movement", slug: "made-up-lift", sets: 3, reps: "5" },
      { kind: "movement", slug: "bench-press-flat", sets: "lots", reps: "5", load: "heavy" },
      { kind: "cardio", slug: "sled-drag-light", intensity: "z2", intervals: [{ label: "Drag", effort: "easy", seconds: 300 }] },
      { kind: "circuit", name: "One", rounds: 3, movements: [{ slug: "farmer-carry-db", metres: 30 }] },
    ], catalog, ids());
    expect(converted.problems.map((problem) => problem.code)).toEqual(["unknown_slug", "bad_load", "bad_sets", "not_cardio_machine", "short_circuit"]);
    expect(readParts("nope").problems[0]?.code).toBe("parts_shape");
    expect(readParts([{ kind: "mystery" }]).problems[0]?.code).toBe("part_kind");
  });

  it("fails a movement that matches a limitation and accepts the variant the limitation vouches for", () => {
    const bad = planOf(session("strength", 60, [{ kind: "movement", slug: "back-squat-high-bar", sets: 3, reps: "5" }, ...strength]));
    expect(codes(bad)).toContain("fail:limitation");
    expect(codes(planOf(session("strength", 50, strength)))).not.toContain("fail:limitation");
  });

  it("fails a percentage load, since the app would turn it into a weight from its own saved max", () => {
    const percent: CoachPart[] = [{ kind: "movement", slug: "bench-press-flat", role: "main", sets: 3, reps: "5", load: "75%" }];
    expect(codes(planOf(session("strength", 20, percent)))).toContain("fail:percent_load");
    expect(codes(planOf(session("strength", 50, strength)))).not.toContain("fail:percent_load");
  });

  it("fails a session the builder's compiler refuses, such as a burpee given reps", () => {
    const burpees: CoachPart[] = [{ kind: "circuit", name: "Floor", rounds: 2, movements: [{ slug: "burpee", reps: 4 }, { slug: "broad-jump", reps: 3 }] }];
    expect(codes(planOf(session("hyrox", 5, burpees)))).toContain("fail:cannot_compile");
    expect(codes(planOf(session("strength", 50, strength)))).not.toContain("fail:cannot_compile");
  });

  it("warns about a strength or run session with no parts, and about parts that do not fit the minutes", () => {
    expect(codes(planOf(session("strength", 60), session("swim", 40)))).toEqual(["warn:parts_missing"]);
    expect(codes(planOf(session("strength", 60, strength)))).toContain("warn:length_mismatch");
    expect(estimateMinutes(strength, catalog)).toBeGreaterThan(10);
  });

  it("does not ask for parts on a run reserved for the athlete's other coach", () => {
    const reserved = { ...session("run", 30), external: true };
    expect(codes(planOf(reserved))).toEqual([]);
  });

  it("checks one session as the plan's checks do: the same findings, for the place it is said to be", () => {
    const burpees: CoachPart[] = [{ kind: "circuit", name: "Floor", rounds: 2, movements: [{ slug: "burpee", reps: 4 }, { slug: "broad-jump", reps: 3 }] }];
    const squat: CoachPart[] = [{ kind: "movement", slug: "back-squat-high-bar", sets: 3, reps: "5", load: "75%" }, ...strength];
    const sessions = [session("strength", 60, squat), session("strength", 60), session("swim", 40, strength), session("hyrox", 5, burpees), session("run", 30, [{ kind: "mystery" } as unknown as CoachPart])];
    const fromPlan = checkSessionParts(planOf(...sessions), catalog, triggers);
    const direct = sessions.flatMap((entry, index) => checkSessionPartsOf(entry, `2027-01-18 Mon #${index + 1} ${entry.modality}`, catalog, triggers));
    expect(direct).toEqual(fromPlan);
    expect(new Set(direct.map((finding) => `${finding.level}:${finding.code}`))).toEqual(new Set([
      "fail:limitation", "fail:percent_load", "warn:length_mismatch", "warn:parts_missing", "warn:swim_has_parts", "fail:cannot_compile", "fail:part_kind",
    ]));
    expect(checkSessionPartsOf(session("strength", 60, strength), "Mon", catalog, [])[0]).toMatchObject({ where: "Mon" });
  });
});
