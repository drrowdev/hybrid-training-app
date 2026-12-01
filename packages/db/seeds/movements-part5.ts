/**
 * Movement catalog seed — part 5: library additions (2026-11-30).
 *
 * Movements athletes have told the coach that the library did not hold: a bar muscle-up, a Lu raise, a GHD
 * half-moon rotation and a dumbbell reverse curl. Same conventions as part 4; the rows are inserted by migration 0176.
 */
import type { NewMovement } from "../src/schema/movements";
import { biceps, core, delt, pull } from "./movements-part4";

export const PATTERNS_PART_5: NewMovement[] = [
  pull("bar-muscle-up", "Bar Muscle-Up", {
    equipment: "bar",
    bodyWeightLoaded: true,
    primaryMuscles: ["lats", "mid_back", "triceps"],
    secondaryMuscles: ["chest", "biceps", "front_delts", "abs"],
    experienceMin: 3,
    metadata: { cns_cost: "moderate", stim_fatigue_ratio: "moderate", emphasis: "pull-to-support-transition" },
  }),
  delt("lu-raise", "Lu Raise", {
    equipment: "dumbbells",
    primaryMuscles: ["side_delts", "front_delts"],
    secondaryMuscles: ["traps"],
    experienceMin: 1,
  }),
  core("ghd-half-moon-rotation", "GHD Half-Moon Rotation", {
    equipment: "ghd-machine",
    primaryMuscles: ["obliques", "abs"],
    secondaryMuscles: ["lower_back", "quads"],
    experienceMin: 2,
    metadata: { emphasis: "rotational-trunk" },
  }),
  biceps("reverse-curl-db", "Reverse Curl (DB)", { equipment: "dumbbells", primaryMuscles: ["forearms", "biceps"], secondaryMuscles: [] }),
];
