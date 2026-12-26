import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MOVEMENT_INSTRUCTIONS } from "../../seeds/movement-instructions";
import { MIGRATED_STATIONS, SEED_MOVEMENTS } from "../../seeds/movements";
import { PATTERNS_PART_6 } from "../../seeds/movements-part6";

const sql = readFileSync(new URL("../../drizzle/0180_hybrid_library.sql", import.meta.url), "utf8");
const columns = (row: object) => Object.fromEntries(Object.entries(row).map(([key, value]) =>
  [key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`), value]));

describe("0180 hybrid movement library", () => {
  const added = PATTERNS_PART_6.map((row) => row.slug);
  const stations = ["ski-erg", "sled-push-heavy", "row-erg", ...MIGRATED_STATIONS.map((row) => row.slug)];

  it("DC-A6, DC-T1, DC-O4: installs the same anatomy, equipment and derived roles as a fresh seed", () => {
    const seeded = SEED_MOVEMENTS.filter((row) => added.includes(row.slug));
    expect(seeded).toHaveLength(added.length);
    expect(JSON.parse(sql.split("$moves$")[1]!)).toEqual(seeded.map((row) => columns({ isSupported: false, ...row })));
    expect(seeded.every((row) => row.bulletproofRoles?.length === 0)).toBe(true);
    expect(seeded.find((row) => row.slug === "lateral-step-down")?.functionalRoles).toContain("single_leg");
    expect(seeded.find((row) => row.slug === "hip-hike")?.functionalRoles).toContain("hip_stabilizer");
  });

  it("installs the missing how-tos once and leaves the existing farmer carry instructions alone", () => {
    const instructions = [...added, ...stations].map((slug) => {
      const matches = MOVEMENT_INSTRUCTIONS.filter((row) => row.slug === slug);
      expect(matches, slug).toHaveLength(1);
      const row = matches[0]!;
      expect(row.setup, slug).toBeTruthy();
      expect(row.steps.length, slug).toBeGreaterThanOrEqual(3);
      expect(row.cues.length, slug).toBeGreaterThanOrEqual(1);
      return columns({ commonMistakes: [], ...row });
    });
    expect(JSON.parse(sql.split("$instructions$")[1]!)).toEqual(expect.arrayContaining(instructions));
    expect(JSON.parse(sql.split("$instructions$")[1]!)).toHaveLength(instructions.length);
    expect(MOVEMENT_INSTRUCTIONS.filter((row) => row.slug === "farmer-carry-kb")).toHaveLength(1);
  });
});
