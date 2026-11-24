import type { Unavailable } from "./limits";
import { MODALITIES, type ModalityMinutes } from "./progression-eval";
import type { Skeleton } from "./progression-skeleton";
import { withAbsences } from "./absences";
import { checkCandidate, reconcileCandidate, type PhaseIntent, type Reconciliation, type RoadmapCandidate, type RoadmapFacts } from "./roadmap-candidate";
import { skeletonFindings, type ContractFinding } from "./skeleton-contract";

/**
 * One accepted version of the plan's macro and meso structure. A revision is never changed: a change to the plan is a new revision that names its
 * parent and what caused it, and the roadmap is the list of them. `plain` is the weeks before any dates the athlete cannot train; `skeleton` is
 * the weeks with those taken out.
 */
export type Revision = {
  id: string;
  parent: string | null;
  at: string;
  cause: { kind: "candidate" | "baseline" | "absence"; ref: string };
  plain: Skeleton;
  unavailable: Unavailable[];
  skeleton: Skeleton;
  /** The phases as the coach proposed them, empty when the revision is the baseline. */
  intents: PhaseIntent[];
  /** What code changed of the proposal, and why. */
  reconciled: Reconciliation[];
  /** Findings that did not refuse the revision, so that they are not lost. */
  warnings: string[];
  /** Minutes by modality, over the plan, that this revision is away from the first one: counted by code, so a series of small changes cannot add up unseen. */
  drift: ModalityMinutes;
};
export type AcceptedRoadmap = { revisions: Revision[] };

export type AcceptContext = {
  at: string;
  /** What the athlete is held to whoever wrote the plan. */
  facts: RoadmapFacts;
  unavailable?: readonly Unavailable[];
  /** Only when the athlete said it: an assumed time is not held against a plan. */
  statedWeeklyMinutes?: number;
  /** The skeleton code builds on its own, which the roadmap falls back to when a candidate is refused. */
  baseline: Skeleton;
};

const zero = (): ModalityMinutes => ({ strength: 0, run: 0, hyrox: 0, swim: 0, mobility: 0, bike: 0 });
const describe = (finding: ContractFinding) => `${finding.source}/${finding.code}: ${finding.detail}`;

const driftFrom = (first: Skeleton, now: Skeleton): ModalityMinutes => {
  const out = zero();
  now.weeks.forEach((week, index) => { for (const key of MODALITIES) out[key] += week.minutes[key] - (first.weeks[index]?.minutes[key] ?? 0); });
  return out;
};

const judge = (skeleton: Skeleton, unavailable: readonly Unavailable[], context: Pick<AcceptContext, "facts" | "statedWeeklyMinutes">): ContractFinding[] =>
  skeletonFindings(skeleton, context.facts.events, context.facts.recent, context.facts.start, { unavailable, ...(context.statedWeeklyMinutes !== undefined ? { statedWeeklyMinutes: context.statedWeeklyMinutes } : {}) });

export type Accepted = { accepted: true; roadmap: AcceptedRoadmap; warnings: string[] };
export type Refused = { accepted: false; reasons: string[] };

/**
 * Takes a candidate as the first revision if it is a plan from the start to the last event that passes every check the planner's own weeks do,
 * with the athlete's dates and limits worked in. What it says of itself is not read. A candidate that fails any check is refused whole, with why.
 */
export function acceptCandidate(candidate: RoadmapCandidate, context: AcceptContext): Accepted | Refused {
  const errors = checkCandidate(candidate, context.facts);
  if (errors.length > 0) return { accepted: false, reasons: errors };
  const { skeleton: plain, reconciled } = reconcileCandidate(candidate, context.facts);
  const unavailable = [...(context.unavailable ?? [])];
  const skeleton = withAbsences(plain, unavailable, context.facts.recent, context.facts.held);
  const findings = judge(skeleton, unavailable, context);
  const failing = findings.filter((finding) => finding.level === "fail");
  if (failing.length > 0) return { accepted: false, reasons: failing.map(describe) };
  const warnings = findings.map(describe);
  const first: Revision = { id: "r1", parent: null, at: context.at, cause: { kind: "candidate", ref: candidate.id }, plain, unavailable, skeleton, intents: candidate.phases, reconciled, warnings, drift: zero() };
  return { accepted: true, roadmap: { revisions: [first] }, warnings };
}

/** The roadmap to work from: the candidate when it is accepted, and otherwise the skeleton code builds, with why the candidate was not. */
export function startFromCandidateOrBaseline(candidate: RoadmapCandidate | undefined, context: AcceptContext): { roadmap: AcceptedRoadmap; refused: string[] } {
  const taken = candidate ? acceptCandidate(candidate, context) : undefined;
  if (taken?.accepted) return { roadmap: taken.roadmap, refused: [] };
  const unavailable = [...(context.unavailable ?? [])];
  const skeleton = withAbsences(context.baseline, unavailable, context.facts.recent, context.facts.held);
  const refused = taken ? taken.reasons : [];
  const first: Revision = { id: "r1", parent: null, at: context.at, cause: { kind: "baseline", ref: "baseline" }, plain: context.baseline, unavailable, skeleton, intents: [], reconciled: [], warnings: refused.map((reason) => `candidate refused: ${reason}`), drift: zero() };
  return { roadmap: { revisions: [first] }, refused };
}

export const headOf = (roadmap: AcceptedRoadmap): Revision => roadmap.revisions.at(-1)!;

export type Patched =
  | { committed: true; duplicate: boolean; roadmap: AcceptedRoadmap }
  | { committed: false; reason: "stale" | "failed"; detail: string[] };

/**
 * A change the athlete told the coach, in dates they cannot train, as the next revision: made against the head, committed once however often it
 * arrives, and refused whole if the weeks it makes fail a check. The earlier revisions stay exactly as they were.
 */
export function patchAbsence(roadmap: AcceptedRoadmap, patch: { id: string; base: string; at: string; unavailable: readonly Unavailable[] }, context: Pick<AcceptContext, "facts" | "statedWeeklyMinutes">): Patched {
  if (roadmap.revisions.some((revision) => revision.cause.ref === patch.id)) return { committed: true, duplicate: true, roadmap };
  const head = headOf(roadmap);
  if (patch.base !== head.id) return { committed: false, reason: "stale", detail: [`made against ${patch.base}, the roadmap is at ${head.id}`] };
  const seen = new Set(head.unavailable.map((entry) => JSON.stringify(entry)));
  const unavailable = [...head.unavailable, ...patch.unavailable.filter((entry) => !seen.has(JSON.stringify(entry)))];
  const skeleton = withAbsences(head.plain, unavailable, context.facts.recent, context.facts.held);
  const failing = judge(skeleton, unavailable, context).filter((finding) => finding.level === "fail");
  if (failing.length > 0) return { committed: false, reason: "failed", detail: failing.map(describe) };
  const warnings = judge(skeleton, unavailable, context).filter((finding) => finding.level === "warn").map(describe);
  const next: Revision = {
    id: `r${roadmap.revisions.length + 1}`, parent: head.id, at: patch.at, cause: { kind: "absence", ref: patch.id }, plain: head.plain, unavailable, skeleton,
    intents: head.intents, reconciled: head.reconciled, warnings, drift: driftFrom(roadmap.revisions[0]!.skeleton, skeleton),
  };
  return { committed: true, duplicate: false, roadmap: { revisions: [...roadmap.revisions, next] } };
}
