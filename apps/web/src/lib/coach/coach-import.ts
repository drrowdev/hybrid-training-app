import { headOf } from "./accepted-roadmap";
import { parseRoadmapState, type CoachState, type RoadmapState } from "./coach-state";

type Row = Record<string, unknown>;

/** The most the database keeps of what the athlete has told the coach. */
const MAX_INTAKE_CHARS = 262_144;

export type ImportRead = { ok: true; intake: Row; roadmap: RoadmapState; summary: string } | { ok: false; errors: string[] };

const parse = (text: string): { value: unknown } | null => {
  try {
    return { value: JSON.parse(text) as unknown };
  } catch {
    return null;
  }
};

/**
 * What the owner moves from files to the application: what they told the coach, and the roadmap it has kept. Either file that is not what the coach reads back is refused, so that a
 * wrong file cannot leave the coach with nothing to go on.
 */
export function readImport(intakeText: string, roadmapText: string): ImportRead {
  const errors: string[] = [];
  const intake = parse(intakeText);
  if (!intake || typeof intake.value !== "object" || intake.value === null || Array.isArray(intake.value)) errors.push("The intake file is not a JSON object.");
  else if (JSON.stringify(intake.value).length > MAX_INTAKE_CHARS) errors.push("The intake file is larger than the coach keeps.");
  const read = parse(roadmapText);
  const roadmap = read ? parseRoadmapState(read.value) : null;
  if (!roadmap) errors.push("The roadmap file is not a kept roadmap with at least one revision.");
  if (errors.length > 0 || !intake || !roadmap) return { ok: false, errors };
  const head = headOf(roadmap.roadmap);
  return {
    ok: true,
    intake: intake.value as Row,
    roadmap,
    summary: `roadmap ${head.id} (${head.cause.kind}), ${roadmap.roadmap.revisions.length} revision${roadmap.roadmap.revisions.length === 1 ? "" : "s"}, from ${head.facts.start}; intake with ${Object.keys(intake.value as Row).length} sections`,
  };
}

/** A coach that holds a roadmap or something the athlete told it is changed only on request: it has been kept since, and is theirs. */
export function importAction(existing: CoachState | null, replace: boolean): "create" | "replace" | "refuse" {
  if (!existing || (existing.roadmap === null && Object.keys(existing.intake).length === 0)) return "create";
  return replace ? "replace" : "refuse";
}
