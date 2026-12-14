import { describe, expect, it } from "vitest";
import { seedCatalog } from "./seed-catalog";
import { strengthLoadingOf } from "./strength-loading";

const catalog = seedCatalog();

describe("Coach strength loading", () => {
  it("advances the block's work wave and does not turn its last week into a max test", () => {
    const raw = { training_maxes: [{ movement: { slug: "bench-press-flat" }, one_rm_kg: 100 }] };
    expect([1, 2, 3, 4, 5, 6].map((week) => strengthLoadingOf(raw, catalog, "build", week)?.targets["bench-press-flat"]?.kg))
      .toEqual([75, 80, 85, 75, 80, 80]);
    expect(strengthLoadingOf(raw, catalog, "deload", 3)?.targets["bench-press-flat"]?.kg).toBe(65);
  });

  it("uses the added load for a weighted pull-up, and does not guess missing bodyweight or needed assistance", () => {
    const raw = { training_maxes: [{ movement: { slug: "weighted-pull-up" }, one_rm_kg: 120 }] };
    expect(strengthLoadingOf({ ...raw, profile: { bodyweight_kg: 80 } }, catalog, "build", 1)?.targets["weighted-pull-up"]?.kg).toBe(10);
    expect(strengthLoadingOf(raw, catalog, "build", 1)).toBeUndefined();
    expect(strengthLoadingOf({ ...raw, profile: { bodyweight_kg: 95 } }, catalog, "build", 1)).toBeUndefined();
  });
});
