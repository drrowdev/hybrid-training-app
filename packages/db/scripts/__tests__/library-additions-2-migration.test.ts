import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MOVEMENT_INSTRUCTIONS } from "../../seeds/movement-instructions";
import { SEED_MOVEMENTS } from "../../seeds/movements";
import { PATTERNS_PART_5 } from "../../seeds/movements-part5";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replaceAll("\r\n", "\n");

describe("library additions the coach asked for (0176)", () => {
  const up = read("../../drizzle/0176_library_gaps_from_coach.sql");
  const down = read("../../rollbacks/0176_library_gaps_from_coach.down.sql");
  const seeded = PATTERNS_PART_5.map((m) => m.slug);

  it("inserts exactly the movements and how-to text in the seed", () => {
    const inserted = [...up.matchAll(/VALUES \(\n  NULL, '([^']+)'/g)].map((m) => m[1]);
    const instructed = [...up.matchAll(/WHERE user_id IS NULL AND slug = '([^']+)'\nON CONFLICT \(movement_id\)/g)].map((m) => m[1]);
    expect(seeded).toEqual(["bar-muscle-up", "lu-raise", "ghd-half-moon-rotation", "reverse-curl-db"]);
    expect(inserted.sort()).toEqual([...seeded].sort());
    expect(instructed.sort()).toEqual([...seeded].sort());
  });

  it("never overwrites an existing catalog row", () => {
    expect(up.match(/ON CONFLICT \(user_id, slug\) DO NOTHING/g)).toHaveLength(seeded.length);
    expect(up).not.toMatch(/DO UPDATE|DELETE FROM|UPDATE public\./);
  });

  it("gives every new movement how-to text and a slug no other movement has", () => {
    expect(seeded.filter((slug) => !MOVEMENT_INSTRUCTIONS.some((i) => i.slug === slug))).toEqual([]);
    for (const slug of seeded) expect(SEED_MOVEMENTS.filter((m) => m.slug === slug)).toHaveLength(1);
  });

  it("carries the figures that other code reads: the equipment the app can resolve and the experience bands, in the seed and in the SQL alike", () => {
    const bySlug = new Map(SEED_MOVEMENTS.map((m) => [m.slug, m]));
    expect(bySlug.get("bar-muscle-up")).toMatchObject({ equipment: "bar", bodyWeightLoaded: true, experienceMin: 3, experienceMax: 4 });
    expect(bySlug.get("ghd-half-moon-rotation")).toMatchObject({ equipment: "ghd-machine" });
    expect(bySlug.get("reverse-curl-db")).toMatchObject({ equipment: "dumbbells", primaryMuscles: ["forearms", "biceps"] });
    expect(bySlug.get("lu-raise")).toMatchObject({ equipment: "dumbbells" });
    for (const slug of seeded) {
      const seed = bySlug.get(slug)!;
      const block = up.slice(up.indexOf(`NULL, '${slug}'`)).split("ON CONFLICT")[0]!;
      expect(block, slug).toContain(`'${seed.displayName}', '${seed.pattern}'`);
      expect(block, slug).toContain(`'${seed.equipment}', ${seed.isCompound},`);
      expect(block, slug).toContain(`${seed.bodyWeightLoaded}, ${seed.experienceMin}, ${seed.experienceMax},`);
      expect(block, slug).toContain(`'{${(seed.primaryMuscles as string[]).join(",")}}'::public.muscle[]`);
    }
  });

  it("is the last journalled migration and refuses the rollback while a movement is referenced", () => {
    const journal = JSON.parse(read("../../drizzle/meta/_journal.json")) as { entries: { idx: number; tag: string }[] };
    expect(journal.entries.find((entry) => entry.idx === 176)).toMatchObject({ tag: "0176_library_gaps_from_coach" });
    expect(down).toContain("ERRCODE = '55000'");
    for (const slug of seeded) expect(down).toContain(`'${slug}'`);
    expect(down).not.toContain("push-up");
  });
});
