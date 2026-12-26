/** Low-equipment strength progressions and technique work (migration 0180). */
import type { NewMovement } from "../src/schema/movements";
import { drill } from "./movements-part3";
import { legIso, pull, pushup, squat } from "./movements-part4";

const unloadedSquat = {
  equipment: "bodyweight",
  bodyWeightLoaded: true,
  axialLoad: "low",
  secondaryRegions: ["hamstring_posterior", "lumbar_trunk", "foot_ankle_calf", "adductor_groin"],
  metadata: { eccentric_cost: "low", cns_cost: "low", stim_fatigue_ratio: "moderate" },
} satisfies Partial<NewMovement>;

export const PATTERNS_PART_6: NewMovement[] = [
  squat("bodyweight-squat", "Bodyweight Squat", unloadedSquat),
  squat("split-squat", "Bodyweight Split Squat", { ...unloadedSquat, bilateral: false }),
  squat("lateral-step-down", "Lateral Step-Down", {
    ...unloadedSquat, bilateral: false,
    secondaryMuscles: ["abductors", "hamstrings", "adductors", "calves"],
    metadata: { eccentric_cost: "moderate", cns_cost: "low", emphasis: "single-leg-lowering" },
  }),
  pushup("push-up-knees", "Knee Push-Up", {
    secondaryRegions: ["elbow_forearm", "lumbar_trunk", "knee"],
  }),
  legIso("glute-bridge", "Bodyweight Glute Bridge", {
    equipment: "bodyweight", primaryRegion: "hamstring_posterior", secondaryRegions: ["lumbar_trunk"],
    primaryMuscles: ["glutes"], secondaryMuscles: ["hamstrings", "abs"],
  }),
  legIso("hip-hike", "Hip Hike", {
    equipment: "bodyweight", primaryRegion: "hamstring_posterior", bilateral: false,
    secondaryRegions: ["lumbar_trunk", "knee", "foot_ankle_calf"],
    primaryMuscles: ["abductors", "glutes"], secondaryMuscles: ["obliques"],
    metadata: { emphasis: "pelvic-control" },
  }),
  legIso("side-lying-hip-adduction", "Side-Lying Hip Adduction", {
    equipment: "bodyweight", primaryRegion: "adductor_groin", primaryMuscles: ["adductors"],
    bilateral: false, stability: "supported", isSupported: true,
  }),
  legIso("reverse-clamshell", "Reverse Clamshell", {
    equipment: "bodyweight", primaryRegion: "hamstring_posterior", secondaryRegions: ["adductor_groin"],
    primaryMuscles: ["glutes", "abductors"], secondaryMuscles: ["adductors"],
    bilateral: false, stability: "supported", isSupported: true, metadata: { emphasis: "hip-internal-rotation" },
  }),
  legIso("bent-knee-calf-raise", "Bent-Knee Calf Raise", {
    equipment: "bodyweight", primaryRegion: "foot_ankle_calf", secondaryRegions: ["knee"],
    primaryMuscles: ["calves"], secondaryMuscles: ["quads"], highStrainTendon: true,
    metadata: { emphasis: "soleus" },
  }),
  drill("a-march", "A-March", {
    equipment: "shoes", experienceMin: 0, interferenceCost: "low",
    metadata: { emphasis: "running-form", impact: "low" },
  }),
  pull("band-swim-pull", "Band Swim Pull", {
    equipment: "band", secondaryRegions: ["elbow_forearm", "lumbar_trunk"],
    primaryMuscles: ["lats", "triceps"], secondaryMuscles: ["mid_back", "rear_delts", "chest", "abs", "lower_back"],
    metadata: { cns_cost: "low", emphasis: "dryland-catch-and-pull" },
  }),
];
