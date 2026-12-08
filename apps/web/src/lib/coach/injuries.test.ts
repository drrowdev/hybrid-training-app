import { describe, expect, it } from "vitest";
import { activeInjuriesOf, avoidFromInjuries, injuryArea, injuryKind, injuryName, injuryProblem, injuryReach, limitationInputOf, type InjuryTell } from "./injuries";
import { injuryIdFor, injuryWritesOf } from "./injury-writes";
import { seedCatalog } from "./seed-catalog";
import { triggeredBy, type MovementFacts } from "./triggers";

const ID = "6f1c2a40-5d9e-4a51-9c7e-0b8a1f2d3c4e";
const OTHER = "0a9b8c7d-1e2f-4a3b-8c4d-5e6f7a8b9c0d";
const row = (over: Record<string, unknown> = {}) => ({ id: ID, region: "knee", kind: "Knee strain", severity: "moderate", affected_side: "left", affected_muscles: ["quads"], started_at: "2026-12-07T10:00:00Z", resolved_at: null, ...over });
const knee: InjuryTell = { kind: "injury", what: "strain", region: "knee", muscles: ["quads"], severity: "moderate", side: "left" };
const catalog = seedCatalog();
const facts = (movement: (typeof catalog)[number]): MovementFacts => ({
  slug: movement.slug, pattern: movement.pattern, ...(movement.primaryRegion ? { primaryRegion: movement.primaryRegion } : {}), ...(movement.secondaryRegions ? { secondaryRegions: movement.secondaryRegions } : {}),
  ...(movement.primaryMuscles ? { primaryMuscles: movement.primaryMuscles } : {}), ...(movement.secondaryMuscles ? { secondaryMuscles: movement.secondaryMuscles } : {}),
});

describe("the injuries on the athlete's list in the app", () => {
  it("are the rows that are not resolved, read as the list holds them", () => {
    const list = activeInjuriesOf({ limitations: [row(), row({ id: OTHER, resolved_at: "2026-12-01T00:00:00Z" }), row({ id: "not-an-id" }), row({ id: "1b2c3d4e-0000-4000-8000-000000000000", severity: "bad" }), { resolved_at: null }] });
    expect(list).toEqual([{ id: ID, region: "knee", kind: "Knee strain", severity: "moderate", side: "left", muscles: ["quads"], startedOn: "2026-12-07" }]);
    expect(activeInjuriesOf({})).toEqual([]);
  });

  it("are called by where they are, as the athlete would say it", () => {
    expect(injuryArea({ region: "knee", side: "left" })).toBe("left knee");
    expect(injuryArea({ region: "adductor_groin", side: "right" })).toBe("right adductor / groin");
    expect(injuryArea({ region: null, muscles: ["quads", "glutes"] })).toBe("quads, glutes");
    expect(injuryName({ region: "knee", side: "left", kind: "Knee strain" })).toBe("left knee strain");
    expect(injuryName({ region: "adductor_groin", side: "right", kind: "Adductor strain" })).toBe("right adductor strain");
    // A name that does not say where it is is given where, from the region.
    expect(injuryName({ region: "adductor_groin", side: "right", kind: "strain" })).toBe("right adductor / groin strain");
    expect(injuryName({ region: "knee", side: null, kind: "ACL tear" })).toBe("knee ACL tear");
    expect(injuryName({ region: null, side: "left", kind: "Quad pull" })).toBe("left quad pull");
    expect(injuryName({ region: "knee", side: "right" })).toBe("right knee");
    expect(injuryKind("adductor_groin", "  strain ")).toBe("Adductor / groin strain");
  });
});

describe("what the coach may not prescribe because of the injuries on the list (DC-V1: the list is the binding input)", () => {
  const loadingKnee = catalog.find((movement) => movement.primaryRegion === "knee" && !(movement.secondaryRegions ?? []).includes("shoulder_scapular") && !(movement.primaryMuscles ?? []).some((muscle) => ["shoulders", "biceps", "triceps"].includes(muscle)))!;

  it("holds back a movement that loads the region of an injury, and lets it go once the injury is resolved: one input, the same movement", () => {
    const active = avoidFromInjuries(activeInjuriesOf({ limitations: [row()] }));
    const resolved = avoidFromInjuries(activeInjuriesOf({ limitations: [row({ resolved_at: "2026-12-08T00:00:00Z" })] }));
    expect(triggeredBy(facts(loadingKnee), active)).not.toBeNull();
    expect(triggeredBy(facts(loadingKnee), resolved)).toBeNull();
  });

  it("holds back what the region and muscles of an injury say and not what another injury says, and it does so for a region it was not written for", () => {
    const shoulder = avoidFromInjuries(activeInjuriesOf({ limitations: [row({ region: "shoulder_scapular", affected_muscles: ["shoulders"], affected_side: "right", kind: "Shoulder / scapular impingement" })] }));
    expect(triggeredBy(facts(loadingKnee), shoulder)).toBeNull();
    const pressing = catalog.find((movement) => movement.primaryRegion === "shoulder_scapular")!;
    expect(triggeredBy(facts(pressing), shoulder)).not.toBeNull();
    expect(shoulder[0]).toMatchObject({ label: "right shoulder / scapular impingement", regions: ["shoulder_scapular"], muscles: ["shoulders"] });
  });

  it("holds back nothing for an injury that names neither a region nor a muscle", () => {
    expect(avoidFromInjuries(activeInjuriesOf({ limitations: [row({ region: null, affected_muscles: [] })] }))).toEqual([]);
  });

  it("is what the injury leaves out of the athlete's training, named from the catalog, the movements it loads most directly first", () => {
    const left = injuryReach({ region: "knee", muscles: [] }, catalog);
    expect(left).toContain(loadingKnee.displayName);
    const direct = left.filter((name) => catalog.find((movement) => movement.displayName === name)!.primaryRegion === "knee");
    expect(left.slice(0, direct.length).sort()).toEqual([...direct].sort());
    expect(direct).toEqual([...direct].sort((a, b) => a.localeCompare(b)));
    expect(injuryReach({ region: null, muscles: [] }, catalog)).toEqual([]);
  });

  it("counts a movement as loaded directly when it works a muscle of the injury as its main one, whatever its region, and holds back one that loads the region only as a secondary one", () => {
    const biceps = catalog.filter((movement) => movement.primaryRegion !== "knee" && (movement.primaryMuscles ?? []).includes("biceps"));
    expect(biceps.length).toBeGreaterThan(0);
    const reach = injuryReach({ region: "knee", muscles: ["biceps"] }, catalog);
    const direct = catalog.filter((movement) => movement.primaryRegion === "knee" || (movement.primaryMuscles ?? []).includes("biceps")).map((movement) => movement.displayName);
    expect(reach.slice(0, direct.length).sort()).toEqual([...direct].sort());
    const secondary = catalog.find((movement) => movement.primaryRegion !== "shoulder_scapular" && (movement.secondaryRegions ?? []).includes("shoulder_scapular") && !(movement.primaryMuscles ?? []).includes("shoulders") && !(movement.secondaryMuscles ?? []).includes("shoulders"))!;
    expect(triggeredBy(facts(secondary), [{ label: "shoulder", regions: ["shoulder_scapular"] }])).not.toBeNull();
    expect(triggeredBy({ ...facts(secondary), secondaryRegions: [] }, [{ label: "shoulder", regions: ["shoulder_scapular"] }])).toBeNull();
  });
});

describe("an injury the athlete tells the coach of", () => {
  it("is held to what the injuries list takes, and says what is missing in plain words", () => {
    expect(injuryProblem(knee, [])).toBeNull();
    expect(injuryProblem({ ...knee, what: "  " }, [])).toBe("Say what the injury is, such as a strain.");
    expect(injuryProblem({ ...knee, muscles: [] }, [])).toBeNull();
    expect(injuryProblem({ ...knee, region: "ankle" as never }, [])).toMatch(/^An injury is in one of foot \/ ankle \/ calf, knee, /);
    expect(injuryProblem({ ...knee, severity: "bad" as never }, [])).toBe("Say whether it is mild, moderate or severe.");
    expect(injuryProblem({ ...knee, muscles: ["wings"] }, [])).toBe("That isn't an injury the app can record.");
    expect(injuryProblem({ ...knee, what: "x".repeat(80) }, [])).toBe("That isn't an injury the app can record.");
  });

  it("is not put on the list twice", () => {
    const held = activeInjuriesOf({ limitations: [row()] });
    expect(injuryProblem(knee, held)).toBe("left knee strain is already on your list.");
    expect(injuryProblem({ ...knee, side: "right" }, held)).toBeNull();
    expect(injuryProblem({ ...knee, what: "tendinopathy" }, held)).toBeNull();
  });

  it("is the input the injuries form takes, so the row is the one the form would make, titled by where it is and what it is", () => {
    expect(limitationInputOf({ ...knee, notes: "football" })).toEqual({ kind: "Knee strain", severity: "moderate", region: "knee", affectedMuscles: ["quads"], affectedMovementIds: [], allowedMovementIds: [], affectedSide: "left", notes: "football" });
    expect(limitationInputOf({ kind: "injury", what: "strain", region: "knee", muscles: [], severity: "mild" })).toMatchObject({ affectedMuscles: [], affectedSide: null, notes: null });
  });
});

describe("what a reading writes to the list", () => {
  const held = activeInjuriesOf({ limitations: [row()] });

  it("is a new injury with an id of its own, a severity and a resolved injury, in the order they were told", () => {
    const writes = injuryWritesOf([{ kind: "note" }, knee, { kind: "injury-change", id: ID, severity: "mild" }, { kind: "injury-resolved", id: ID }], held, "p1");
    expect(writes).toEqual([
      { op: "create", id: injuryIdFor("p1", 1), input: limitationInputOf(knee) },
      { op: "severity", id: ID, severity: "mild", was: "moderate" },
      { op: "resolve", id: ID },
    ]);
  });

  it("gives an injury the same id however many times the same proposal is applied, and another id for another proposal or place", () => {
    expect(injuryIdFor("p1", 0)).toBe(injuryIdFor("p1", 0));
    expect(injuryIdFor("p1", 0)).not.toBe(injuryIdFor("p1", 1));
    expect(injuryIdFor("p1", 0)).not.toBe(injuryIdFor("p2", 0));
    expect(injuryIdFor("p1", 0)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("leaves out a change to an injury that is not on the list any more", () => {
    expect(injuryWritesOf([{ kind: "injury-change", id: OTHER, severity: "mild" }], held, "p1")).toEqual([]);
  });
});
