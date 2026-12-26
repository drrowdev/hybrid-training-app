/**
 * Shared movement catalog seed.
 *
 * Organised by pattern + region per v2 vocabulary. Each movement carries
 * the metadata needed by the scheduler and the aesthetics dashboard.
 *
 * Helpers below set sensible category defaults; per-movement overrides
 * specify only what differs. Run with `pnpm db:seed`.
 */
import type { NewMovement } from "../src/schema/movements";
import { PATTERNS_PART_1 } from "./movements-part1";
import { PATTERNS_PART_2 } from "./movements-part2";
import { PATTERNS_PART_3 } from "./movements-part3";
import { PATTERNS_PART_4 } from "./movements-part4";
import { PATTERNS_PART_5 } from "./movements-part5";
import { PATTERNS_PART_6 } from "./movements-part6";
import { deriveAccessoryRoles } from "./derive-roles";

const PRIMARY_MUSCLE_TAXONOMY_EXCEPTIONS = new Set([
  // The current enum has no hip-flexor category. A false quad/adductor tag
  // would corrupt volume and limitation logic, so region + protocol metadata
  // carry these movements until the taxonomy gains an exact muscle.
  "hip-flexor-raise-kettlebell",
  "standing-banded-hip-flexion",
]);

export function requiresPrimaryMuscle(movement: {
  slug: string;
  pattern: string;
}): boolean {
  return (
    movement.pattern !== "carry" &&
    !PRIMARY_MUSCLE_TAXONOMY_EXCEPTIONS.has(movement.slug)
  );
}

/**
 * Apply deterministic role derivation to every movement so each seed row
 * ships with its `bulletproof_roles` + `functional_roles`. This is what
 * makes the seed the single source of truth for role tagging — a reseed
 * (run.ts upserts `excluded.bulletproof_roles`/`functional_roles`) now
 * PRESERVES the tags instead of wiping them. See `derive-roles.ts`.
 */
function withRoles(m: NewMovement): NewMovement {
  const { bulletproofRoles, functionalRoles } = deriveAccessoryRoles({
    slug: m.slug,
    pattern: m.pattern,
    bilateral: m.bilateral,
    isCompound: m.isCompound,
    primaryRegion: m.primaryRegion,
    experienceMin: m.experienceMin,
    functionalRoles: m.functionalRoles as string[] | undefined,
    metadata: m.metadata as Record<string, unknown> | undefined,
  });
  return { ...m, bulletproofRoles, functionalRoles };
}

export const SEED_MOVEMENTS: NewMovement[] = [
  ...PATTERNS_PART_1,
  ...PATTERNS_PART_2,
  ...PATTERNS_PART_3,
  ...PATTERNS_PART_4,
  ...PATTERNS_PART_5,
  ...PATTERNS_PART_6,
].map(withRoles);

// Migration 0107 owns these global rows. Include them in read-only catalogue
// projections without deriving accessory roles or changing the seed upsert.
export const MIGRATED_STATIONS: NewMovement[] = [
  {
    slug: "sled-pull", displayName: "Sled Pull", pattern: "cardio", equipment: "sled",
    primaryRegion: "lumbar_trunk", secondaryRegions: ["shoulder_scapular", "hamstring_posterior"],
    primaryMuscles: ["lats", "mid_back", "biceps"], secondaryMuscles: ["forearms", "traps", "rear_delts", "glutes", "hamstrings"],
    isCompound: true, interferenceCost: "low_moderate", metadata: { modality: "sled", station: "hyrox", emphasis: "posterior-chain-pull" },
  },
  {
    slug: "burpee-broad-jump", displayName: "Burpee Broad Jump", pattern: "cardio", equipment: "bodyweight",
    primaryRegion: "knee", secondaryRegions: ["foot_ankle_calf", "shoulder_scapular", "lumbar_trunk"],
    primaryMuscles: ["quads", "glutes", "chest"], secondaryMuscles: ["triceps", "front_delts", "calves", "abs", "hamstrings"],
    isCompound: true, bodyWeightLoaded: true, interferenceCost: "moderate",
    metadata: { modality: "calisthenics", station: "hyrox", impact: "high", emphasis: "full-body-conditioning" },
  },
  {
    slug: "sandbag-lunge", displayName: "Sandbag Lunge", pattern: "compound", equipment: "sandbag",
    primaryRegion: "knee", secondaryRegions: ["hamstring_posterior", "adductor_groin", "lumbar_trunk"],
    primaryMuscles: ["quads", "glutes"], secondaryMuscles: ["hamstrings", "adductors", "calves", "abs"],
    isCompound: true, bilateral: false, interferenceCost: "moderate", axialLoad: "moderate",
    metadata: { modality: "loaded-lunge", station: "hyrox", emphasis: "quad-endurance-loaded" },
  },
  {
    slug: "wall-ball", displayName: "Wall Ball", pattern: "compound", equipment: "wall-ball",
    primaryRegion: "knee", secondaryRegions: ["shoulder_scapular", "lumbar_trunk"],
    primaryMuscles: ["quads", "glutes", "front_delts"], secondaryMuscles: ["triceps", "upper_chest", "abs", "calves"],
    isCompound: true, interferenceCost: "moderate",
    metadata: { modality: "ballistic", station: "hyrox", emphasis: "squat-throw-power-endurance", target_height_m_men: 3, target_height_m_women: 2.7 },
  },
];
