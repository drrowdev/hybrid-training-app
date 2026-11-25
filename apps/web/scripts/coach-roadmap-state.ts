import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { AcceptedRoadmap } from "../src/lib/coach/accepted-roadmap";

/**
 * The accepted roadmap as the scripts keep it between runs, next to the other local files under .cache. It is the whole list of revisions, so a
 * change told later is the next revision of the same roadmap, and what the coach said of it (assumptions, tradeoffs) is kept with it.
 */
export type RoadmapState = { roadmap: AcceptedRoadmap; assumptions: string[]; tradeoffs: string[] };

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
