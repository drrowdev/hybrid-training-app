import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { RoadmapState } from "../src/lib/coach/coach-state";

/** The accepted roadmap between runs under .cache, in the same logical form coachStore reads from the state and its archive. */
export type { RoadmapState };

export const roadmapStatePath = (): string => join(process.env["COACH_RUN_DIR"] ?? join(process.cwd(), ".cache", "coach-run"), "roadmap-state.json");

export function readRoadmapState(): RoadmapState | null {
  const path = roadmapStatePath();
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as RoadmapState) : null;
}

export function writeRoadmapState(state: RoadmapState): string {
  const path = roadmapStatePath();
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(state, null, 2) + "\n");
  return path;
}
