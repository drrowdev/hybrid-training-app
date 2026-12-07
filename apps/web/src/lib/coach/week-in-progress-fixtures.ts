import { headOf, patchRoadmap } from "./accepted-roadmap";
import { athleteSkeleton, roadmapChangeOf } from "./athlete-skeleton";
import type { RoadmapState } from "./coach-state";
import { intake, roadmap } from "./reply-fixtures";
import { syntheticExport } from "./synthetic-athlete";

/**
 * The plan of the fixtures after a note written on the Monday of the week in progress moved it to the Monday after, by the rule a note used to have: the week in progress is left out of it. `asOf` is the day the note was written.
 */
export function planMovedPastTheWeek(asOf = "2027-01-25", movedTo = "2027-02-01"): RoadmapState {
  const built = athleteSkeleton(syntheticExport({ asOf }), intake, { asOf, start: movedTo });
  const moved = patchRoadmap(roadmap.roadmap, roadmapChangeOf(built, headOf(roadmap.roadmap).id, asOf));
  if (!moved.committed) throw new Error(`refused: ${moved.reason}`);
  return { ...roadmap, roadmap: moved.roadmap };
}
