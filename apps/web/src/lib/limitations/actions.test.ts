import { describe, expect, it } from "vitest";
import { limitationFormSchema } from "./schema";

/**
 * Unit tests for the validation contract on the new
 * /app/recovery/injuries form (createLimitation / updateLimitation).
 * The actions themselves talk to Supabase and are covered by the
 * Playwright spec; here we lock down the rules the schema enforces.
 */
describe("limitationFormSchema", () => {
  const base = {
    kind: "knee",
    severity: "mild" as const,
    affectedMuscles: ["quads"],
    affectedMovementIds: [],
    allowedMovementIds: [],
    affectedSide: null,
    notes: null,
  };

  it("accepts a minimal valid input", () => {
    const r = limitationFormSchema.safeParse(base);
    expect(r.success).toBe(true);
  });

  it("requires kind", () => {
    const r = limitationFormSchema.safeParse({ ...base, kind: "" });
    expect(r.success).toBe(false);
  });

  it("rejects unknown severity", () => {
    const r = limitationFormSchema.safeParse({
      ...base,
      severity: "extreme" as unknown as "mild",
    });
    expect(r.success).toBe(false);
  });

  it("requires a muscle, a movement or a region", () => {
    const r = limitationFormSchema.safeParse({
      ...base,
      affectedMuscles: [],
      affectedMovementIds: [],
    });
    expect(r.success).toBe(false);
    expect(r.success === false && r.error.issues[0]?.message).toBe("Pick a muscle, a movement or a region");
  });

  it("accepts a region with no muscle or movement, as an injury in a joint is, and not a region left out or cleared", () => {
    const joint = { ...base, affectedMuscles: [], affectedMovementIds: [] };
    expect(limitationFormSchema.safeParse({ ...joint, region: "knee" }).success).toBe(true);
    expect(limitationFormSchema.safeParse({ ...joint, region: null }).success).toBe(false);
    expect(limitationFormSchema.safeParse({ ...joint, region: undefined }).success).toBe(false);
  });

  it("accepts movement-only selections", () => {
    const r = limitationFormSchema.safeParse({
      ...base,
      affectedMuscles: [],
      affectedMovementIds: ["00000000-0000-4000-8000-000000000000"],
    });
    expect(r.success).toBe(true);
  });

  it("rejects unknown muscle group values", () => {
    const r = limitationFormSchema.safeParse({
      ...base,
      affectedMuscles: ["pecs"],
    });
    expect(r.success).toBe(false);
  });

  it("rejects malformed uuids in movement list", () => {
    const r = limitationFormSchema.safeParse({
      ...base,
      affectedMuscles: [],
      affectedMovementIds: ["not-a-uuid"],
    });
    expect(r.success).toBe(false);
  });

  it("accepts the three known affected-side values + null", () => {
    for (const side of ["left", "right", "bilateral", null] as const) {
      const r = limitationFormSchema.safeParse({ ...base, affectedSide: side });
      expect(r.success).toBe(true);
    }
  });

  it("rejects unknown affected-side values", () => {
    const r = limitationFormSchema.safeParse({
      ...base,
      affectedSide: "diagonal" as unknown as "left",
    });
    expect(r.success).toBe(false);
  });

  it("accepts uuids in allowedMovementIds and rejects malformed entries", () => {
    const ok = limitationFormSchema.safeParse({
      ...base,
      allowedMovementIds: ["00000000-0000-4000-8000-000000000000"],
    });
    expect(ok.success).toBe(true);
    const bad = limitationFormSchema.safeParse({
      ...base,
      allowedMovementIds: ["not-a-uuid"],
    });
    expect(bad.success).toBe(false);
  });

  it("accepts a 2000-char notes field but no longer", () => {
    const ok = limitationFormSchema.safeParse({
      ...base,
      notes: "x".repeat(2000),
    });
    expect(ok.success).toBe(true);
    const tooBig = limitationFormSchema.safeParse({
      ...base,
      notes: "x".repeat(2001),
    });
    expect(tooBig.success).toBe(false);
  });

  it("accepts an optional region (omitted, null, or a valid value)", () => {
    expect(limitationFormSchema.safeParse(base).success).toBe(true);
    expect(
      limitationFormSchema.safeParse({ ...base, region: null }).success,
    ).toBe(true);
    expect(
      limitationFormSchema.safeParse({ ...base, region: "elbow_forearm" })
        .success,
    ).toBe(true);
  });

  it("rejects an unknown region value", () => {
    const r = limitationFormSchema.safeParse({
      ...base,
      region: "wrist" as unknown as "elbow_forearm",
    });
    expect(r.success).toBe(false);
  });
});
