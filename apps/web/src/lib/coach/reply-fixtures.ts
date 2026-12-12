import { acceptCandidate, headOf, phasesFrom } from "./accepted-roadmap";
import { athleteSkeleton, roadmapFactsOf, type AthleteSkeleton } from "./athlete-skeleton";
import type { RoadmapState } from "./coach-state";
import type { PhaseIntent, RoadmapCandidate } from "./roadmap-candidate";
import { syntheticExport } from "./synthetic-athlete";
import type { Tell } from "./tell";

/** The synthetic athlete, the season the coach keeps for them, and the weeks of it: what the reply tests start from. */
export const AS_OF = "2027-01-17";
export const raw = syntheticExport({ asOf: AS_OF });
export const events = [{ name: "HYROX Open", date: "2027-04-16", kind: "hyrox", provenance: "reported" }, { name: "Half marathon", date: "2027-06-06", kind: "general", provenance: "reported" }];
export const intakeOf = (list: readonly Record<string, unknown>[] = events): Record<string, unknown> => ({ goals: { main: "keep fit", events: list } });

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
export function roadmapFor(intake: Record<string, unknown>, options: { externalRuns?: boolean; raw?: Record<string, unknown> } = {}): RoadmapState {
  const { raw: record = raw, ...skeletonOptions } = options;
  const built = athleteSkeleton(record, intake, { asOf: AS_OF, ...skeletonOptions });
  const accepted = acceptCandidate(proposalFrom(built), { at: AS_OF, facts: roadmapFactsOf(built, skeletonOptions), baseline: built.skeleton, unavailable: built.unavailable });
  if (!accepted.accepted) throw new Error(`refused: ${accepted.reasons.join("; ")}`);
  return { roadmap: accepted.roadmap, assumptions: [], tradeoffs: [] };
}

export const intake = intakeOf();
export const roadmap = roadmapFor(intake);
export const weeks = headOf(roadmap.roadmap).skeleton.weeks;

/** The HYROX a week later, as the athlete tells it: the event on its old day goes and one on the new day comes. */
export const moveHyrox: Tell[] = [{ kind: "remove-event", date: "2027-04-16" }, { kind: "add-event", name: "HYROX Open", date: "2027-04-23", eventKind: "hyrox" }];
export const REASON = "I moved the taper a week later, because the event is a week later.";

/** What the coach writes when it draws the season again for that: the two phases around the event, written whole, with its reason. Every other phase stays as it is. */
export function hyroxRedraw(extra: Record<string, unknown> = {}): string {
  const head = headOf(roadmap.roadmap);
  const current = phasesFrom(head.intents, head.facts.start);
  const build = current.find((phase) => phase.until === "2027-04-04")!;
  const taper = current.find((phase) => phase.from === "2027-04-05")!;
  const phases: PhaseIntent[] = [{ ...taper, id: "n1", role: "build", objective: "Build a week longer.", targets: build.targets }, { ...taper, id: "n2", from: "2027-04-19", until: "2027-04-25", objective: "Taper into the event." }];
  return JSON.stringify({ id: "c2", phases, assumptions: [], tradeoffs: [REASON], ...extra });
}

/** What the coach may write that is well shaped and is not a season: a day that is not on the calendar, a phase that is nothing, a phase with no targets, minutes that are not numbers. */
export function unusableRedraws(): [string, string][] {
  const { phases } = JSON.parse(hyroxRedraw()) as { phases: Record<string, unknown>[] };
  const [first, second] = phases as [Record<string, unknown>, Record<string, unknown>];
  const { targets: _dropped, ...noTargets } = first;
  void _dropped;
  return [
    ["a day that is not on the calendar", hyroxRedraw({ phases: [first, { ...second, until: "2027-13-01" }] })],
    ["a phase that is null", hyroxRedraw({ phases: [first, null] })],
    ["a phase with no targets", hyroxRedraw({ phases: [noTargets, second] })],
    ["targets that are not numbers", hyroxRedraw({ phases: [{ ...first, targets: { run: "a lot" } }, second] })],
  ];
}
