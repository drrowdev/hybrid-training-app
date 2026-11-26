import { acceptCandidate, headOf } from "./accepted-roadmap";
import { athleteSkeleton, roadmapFactsOf, type AthleteSkeleton } from "./athlete-skeleton";
import type { RoadmapState } from "./coach-state";
import type { PhaseIntent, RoadmapCandidate } from "./roadmap-candidate";
import { syntheticExport } from "./synthetic-athlete";

/** The synthetic athlete, the season the coach keeps for them, and the weeks of it: what the reply tests start from. */
export const AS_OF = "2027-01-17";
export const raw = syntheticExport({ asOf: AS_OF });
export const events = [{ name: "HYROX Open", date: "2027-04-16", kind: "hyrox", provenance: "reported" }, { name: "Half marathon", date: "2027-06-06", kind: "general", provenance: "reported" }];
export const intakeOf = (list = events): Record<string, unknown> => ({ goals: { main: "keep fit", events: list } });

function proposalFrom(built: AthleteSkeleton): RoadmapCandidate {
  const weeks = built.skeleton.weeks;
  return {
    id: "c1",
    phases: built.skeleton.phases.map((phase): PhaseIntent => {
      const last = weeks.filter((week) => week.phase === phase.index).at(-1)!;
      return {
        id: `p${phase.index}`, role: phase.kind, from: phase.startDate, until: phase.endDate, objective: `${phase.kind} objective`, basis: "assumed",
        targets: { strength: last.minutes.strength, run: last.minutes.run, hyrox: last.minutes.hyrox, swim: last.minutes.swim, mobility: last.minutes.mobility, bike: last.minutes.bike },
        ...(last.longRide !== undefined ? { longRide: last.longRide } : {}),
      };
    }),
  };
}
export function roadmapFor(intake: Record<string, unknown>): RoadmapState {
  const built = athleteSkeleton(raw, intake, { asOf: AS_OF });
  const accepted = acceptCandidate(proposalFrom(built), { at: AS_OF, facts: roadmapFactsOf(built), baseline: built.skeleton, unavailable: built.unavailable });
  if (!accepted.accepted) throw new Error(`refused: ${accepted.reasons.join("; ")}`);
  return { roadmap: accepted.roadmap, assumptions: [], tradeoffs: [] };
}

export const intake = intakeOf();
export const roadmap = roadmapFor(intake);
export const weeks = headOf(roadmap.roadmap).skeleton.weeks;
