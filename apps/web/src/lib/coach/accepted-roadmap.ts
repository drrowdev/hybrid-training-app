import { addDaysISO } from "@hta/domain";
import type { FollowUp } from "./coach-decisions";
import { demandChanged, relevantFrom } from "./events";
import type { Unavailable } from "./limits";
import { MODALITIES, type ModalityMinutes } from "./progression-eval";
import { longRideRoom, type Skeleton } from "./progression-skeleton";
import { fullyUnavailable, withAbsences } from "./absences";
import { checkCandidate, phaseFrom, readDoses, reconcileCandidate, swimBaseline, type EventDose, type PhaseIntent, type Reconciliation, type RoadmapCandidate, type RoadmapFacts } from "./roadmap-candidate";
import { skeletonFindings, type ContractFinding } from "./skeleton-contract";
import { RISE_WARNS_ONLY } from "./rise";
import { taperFindings } from "./taper";
import { SPORT } from "./focus";
import { recentAsRead } from "./interruption";

/**
 * One accepted version of the plan's macro and meso structure. A revision is never changed: a change to the plan is a new revision that names its
 * parent and what caused it, and the roadmap is the list of them. `plain` is the weeks before any dates the athlete cannot train; `skeleton` is
 * the weeks with those taken out. `facts` and `statedWeeklyMinutes` are what it was worked out and held to, so that a later change is read against them.
 */
export type Revision = {
  id: string;
  parent: string | null;
  at: string;
  cause: { kind: "candidate" | "baseline" | "absence" | "facts" | "rebase"; ref: string };
  facts: RoadmapFacts;
  statedWeeklyMinutes?: number;
  plain: Skeleton;
  unavailable: Unavailable[];
  skeleton: Skeleton;
  /** The phases as the coach proposed them, empty when the revision is the baseline. */
  intents: PhaseIntent[];
  /** What code changed of the proposal, and why. */
  reconciled: Reconciliation[];
  /** What the coach said each event asks of the athlete, as it said it. Revisions kept before it was asked for have none. */
  doses?: EventDose[];
  /** Findings that did not refuse the revision, so that they are not lost. */
  warnings: string[];
  /** Minutes by modality, over the plan, that this revision is away from the first one: counted by code, so a series of small changes cannot add up unseen. */
  drift: ModalityMinutes;
  /** Why the coach was asked for this proposal, in the words it was given: what the athlete said and what the coach had suggested to them. Kept so that what changed the season is not lost. */
  because?: Because;
};
export type Because = { athleteSaid?: string; coachSuggested?: string };

/** The phases of a proposal that are still to come from `start`: the ones that are over are dropped and the one under way continues from `start`. */
export const phasesFrom = (phases: readonly PhaseIntent[], start: string): PhaseIntent[] =>
  phases.filter((phase) => phase.until >= start).map((phase) => phaseFrom(phase, start));

/** Preserve both projection origins before the calendar drops their dates. */
function remainingPhases(head: Revision, start: string) {
  const phases = phasesFrom(head.intents, start);
  if (start === head.facts.start) return phases;
  const swim = phases.find((phase) => phase.longestSwimMetres !== undefined);
  const ride = phases.find((phase) => phase.longRide !== undefined);
  return phases.map((phase) => {
    if (phase !== swim && phase !== ride) return phase;
    const { from } = head.intents.find((entry) => entry.id === phase.id)!;
    const next = { ...phase };
    if (phase === swim && !phase.swimOrigin) {
      const prior = head.intents.findLast((entry) => entry.until < from && entry.longestSwimMetres !== undefined);
      next.swimOrigin = { from, metres: prior?.longestSwimMetres ?? swimBaseline(head.facts.swimming) ?? phase.longestSwimMetres! };
    }
    if (phase === ride && !phase.rideOrigin) {
      const prior = head.plain.weeks.findLast((week) => week.weekStart < from && week.longRide !== undefined);
      const first = head.plain.weeks.find((week) => week.weekStart >= from && week.weekStart <= phase.until && week.minutes.bike > 0);
      if (prior?.longRide !== undefined) next.rideOrigin = { from, minutes: prior.longRide };
      else if (first && from < start) next.rideOrigin = { from, minutes: longRideRoom(first.minutes.bike, head.facts.longRideShare) };
    }
    return next;
  });
}

/** A review belongs to a calendar week, not to the phase boundaries a
 * programme writer happened to choose. It never prescribes a workout. */
export function bindFollowUps(phases: PhaseIntent[], current: readonly PhaseIntent[], updates: readonly FollowUp[] = []) {
  const prior = current.flatMap((phase) => phase.followUps ?? [])
    .filter((item) => !updates.some((next) => next.modality === item.modality));
  const reviews = [...prior, ...updates];
  if (!reviews.length) return phases;
  return phases.map((phase) => {
    const followUps = reviews.filter(({ weekStart }) => phase.from <= weekStart && weekStart <= phase.until);
    if (!followUps.length && !phase.followUps) return phase;
    return { ...phase, followUps };
  });
}

/**
 * The phases a revision comes to when the coach writes only the ones it changes. The changes stand in for whole phases: they start where a phase of the roadmap starts and
 * end where one ends, and may be more or fewer than the phases they stand in for. Every other phase is the same phase, so the numbers the coach did not decide to change
 * cannot drift in the copying, and a phase is never cut short, which would make its weeks climb faster to the same target. What results is read like any candidate: a gap, an
 * overlap or a plan that does not end at the last event is refused by `checkCandidate`.
 * When the athlete's events changed, the plan's end moved with them: `end` is the day it now ends, and a change may then end on it, even inside a phase, start the day after the last phase ends,
 * and the phases that start after it are no longer part of the plan.
 */
export function overwritePhases(current: readonly PhaseIntent[], changes: readonly PhaseIntent[], plan: { end?: string } = {}): { phases: PhaseIntent[] } | { errors: string[] } {
  const runs: { from: string; until: string }[] = [];
  for (const change of [...changes].sort((a, b) => a.from.localeCompare(b.from))) {
    const last = runs.at(-1);
    if (last && change.from <= addDaysISO(last.until, 1)) last.until = change.until > last.until ? change.until : last.until;
    else runs.push({ from: change.from, until: change.until });
  }
  const appended = plan.end !== undefined && current.length > 0 ? addDaysISO(current.at(-1)!.until, 1) : undefined;
  const errors = runs.flatMap((run) => [
    ...(current.some((phase) => phase.from === run.from) || run.from === appended ? [] : [`The change from ${run.from} to ${run.until} does not start where a phase starts: write the whole phase.`]),
    ...(current.some((phase) => phase.until === run.until) || run.until === plan.end ? [] : [`The change from ${run.from} to ${run.until} does not end where a phase ends: write the whole phase.`]),
  ]);
  if (errors.length > 0) return { errors };
  const taken = new Set<string>();
  const kept = current.filter((phase) => (plan.end === undefined || phase.from <= plan.end) && !runs.some((run) => run.from <= phase.from && phase.from <= run.until));
  for (const phase of kept) taken.add(phase.id);
  const added = changes.map((phase): PhaseIntent => {
    let id = phase.id;
    for (let suffix = 2; taken.has(id); suffix++) id = `${phase.id}.${suffix}`;
    taken.add(id);
    return id === phase.id ? phase : { ...phase, id };
  });
  return { phases: [...kept, ...added].sort((a, b) => a.from.localeCompare(b.from)) };
}

export type AcceptedRoadmap = { revisions: Revision[]; reviewedFinalHead?: string };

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
const describe = (finding: { source: string; code: string; detail: string }) => `${finding.source}/${finding.code}: ${finding.detail}`;

/** Minutes by modality that `now` is away from `first`, week by week by date, so that a plan that gains or loses weeks is still counted. */
const driftFrom = (first: Skeleton, now: Skeleton): ModalityMinutes => {
  const out = zero();
  const was = new Map(first.weeks.map((week) => [week.weekStart, week]));
  for (const week of now.weeks) for (const key of MODALITIES) out[key] += week.minutes[key] - (was.get(week.weekStart)?.minutes[key] ?? 0);
  return out;
};

/** The weeks the athlete lived as a plan is held to them: a stretch they did not train is the week they return from, not a run of nothing that every step would be a share of. */
const read = (facts: RoadmapFacts): ModalityMinutes[] => recentAsRead(facts.recent, facts.returning);

/** What the first week is read against for a plan carried on from weeks gone by: the larger of the last two weeks, as the ramp checks read it. */
const startFrom = (facts: RoadmapFacts): number | undefined => (facts.level ? Math.max(0, ...read(facts).slice(-2).map((week) => MODALITIES.reduce((sum, key) => sum + (week[key] ?? 0), 0))) : undefined);

/** The skeleton's own findings, and for each event of priority A a warning when the taper before it is shallower than the evidence supports. The coach's roadmap is judged against it; the season code builds on its own is not. */
/** What the code-built season fails for and a roadmap only warns of: how much to taper is the athlete's call, and a hard block is for safety (DC-K4). How fast a week rises is the athlete's call too: every ramp finding is a warning (`RISE_WARNS_ONLY`). */
const THE_ATHLETES_CALL: readonly string[] = ["no_taper", "race_week_not_reduced"];

const judge = (skeleton: Skeleton, unavailable: readonly Unavailable[], facts: RoadmapFacts, statedWeeklyMinutes: number | undefined): ContractFinding[] => {
  const from = startFrom(facts);
  const own = skeletonFindings(skeleton, facts.events, read(facts), facts.start, { unavailable, ...(statedWeeklyMinutes !== undefined ? { statedWeeklyMinutes } : {}), ...(from !== undefined && from > 0 ? { startFromMinutes: from } : {}), riseFail: RISE_WARNS_ONLY, ...(facts.held ? { held: facts.held } : {}) });
  return [...own.map((finding): ContractFinding => (finding.source === "audit" && finding.level === "fail" && THE_ATHLETES_CALL.includes(finding.code) ? { ...finding, level: "warn" } : finding)), ...taperFindings(skeleton, facts.events).map((finding): ContractFinding => ({ level: "warn", source: "taper", ...finding }))];
};

export type Accepted = { accepted: true; roadmap: AcceptedRoadmap; warnings: string[] };
export type Refused = { accepted: false; reasons: string[] };

/**
 * Takes a candidate as the first revision if it is a plan from the start to the last event that passes every check the planner's own weeks do,
 * with the athlete's dates and limits worked in. What it says of itself is not read. A candidate that fails any check is refused whole, with why.
 */
export function acceptCandidate(candidate: RoadmapCandidate, context: AcceptContext): Accepted | Refused {
  const errors = checkCandidate(candidate, context.facts);
  if (errors.length > 0) return { accepted: false, reasons: errors };
  const intents = candidate.phases.map((phase) => {
    const written = { ...phase };
    delete written.swimOrigin;
    delete written.rideOrigin;
    return written;
  });
  const { skeleton: plain, reconciled } = reconcileCandidate({ ...candidate, phases: intents }, context.facts);
  const unavailable = [...(context.unavailable ?? [])];
  const skeleton = withAbsences(plain, unavailable);
  const findings = judge(skeleton, unavailable, context.facts, context.statedWeeklyMinutes);
  const failing = findings.filter((finding) => finding.level === "fail");
  if (failing.length > 0) return { accepted: false, reasons: failing.map(describe) };
  const { doses, dropped } = readDoses(candidate.doses, context.facts);
  const warnings = [...findings.map(describe), ...dropped.map((reason) => `dose left out: ${reason}`)];
  const first: Revision = {
    id: "r1", parent: null, at: context.at, cause: { kind: "candidate", ref: candidate.id }, facts: context.facts, ...(context.statedWeeklyMinutes !== undefined ? { statedWeeklyMinutes: context.statedWeeklyMinutes } : {}),
    plain, unavailable, skeleton, intents, reconciled, doses, warnings, drift: zero(),
  };
  return { accepted: true, roadmap: { revisions: [first] }, warnings };
}

/** The roadmap to work from: the candidate when it is accepted, and otherwise the skeleton code builds, with why the candidate was not. */
export function startFromCandidateOrBaseline(candidate: RoadmapCandidate | undefined, context: AcceptContext): { roadmap: AcceptedRoadmap; refused: string[] } {
  const taken = candidate ? acceptCandidate(candidate, context) : undefined;
  if (taken?.accepted) return { roadmap: taken.roadmap, refused: [] };
  const unavailable = [...(context.unavailable ?? [])];
  const skeleton = withAbsences(context.baseline, unavailable);
  const refused = taken ? taken.reasons : [];
  const first: Revision = {
    id: "r1", parent: null, at: context.at, cause: { kind: "baseline", ref: "baseline" }, facts: context.facts, ...(context.statedWeeklyMinutes !== undefined ? { statedWeeklyMinutes: context.statedWeeklyMinutes } : {}),
    plain: context.baseline, unavailable, skeleton, intents: [], reconciled: [], warnings: refused.map((reason) => `candidate refused: ${reason}`), drift: zero(),
  };
  return { roadmap: { revisions: [first] }, refused };
}

export const headOf = (roadmap: AcceptedRoadmap): Revision => roadmap.revisions.at(-1)!;

/** Old revisions could reduce a sport for even one blocked day, or after a
 * break. Preserve those accepted reductions. Only a full closure masks the
 * underlying prescription until the athlete makes those dates available. */
function acceptedWeeks(head: Revision) {
  const plain = new Map(head.plain.weeks.map((week) => [week.weekStart, week]));
  return head.skeleton.weeks.map((week) => {
    const original = plain.get(week.weekStart);
    if (!original || original.total === week.total) return week;
    const minutes = { ...week.minutes };
    for (const key of MODALITIES) {
      if (fullyUnavailable(head.unavailable, key, week.weekStart, head.plain.phases.at(-1)!.endDate)) minutes[key] = original.minutes[key];
    }
    const total = MODALITIES.reduce((sum, key) => sum + minutes[key], 0);
    if (total === original.total) return original;
    return { ...week, minutes, total, effort: week.effort + total - week.total,
      ...(minutes.bike !== week.minutes.bike && original.longRide !== undefined ? { longRide: original.longRide } : {}) };
  });
}

/** Why a change did not become a revision: it was made against an older one, it fails a check, it needs the coach to propose the season again, or it changes nothing. */
export type Patched =
  | { committed: true; duplicate: boolean; roadmap: AcceptedRoadmap }
  | { committed: false; reason: "stale" | "failed" | "needs-candidate" | "unchanged"; detail: string[] };

export type RoadmapChange = {
  /** Names the change, so that the same one sent again is recognised and commits once. */
  id: string;
  /** The revision it was made against. */
  base: string;
  at: string;
  /** What the athlete's facts are now. */
  facts: RoadmapFacts;
  unavailable: readonly Unavailable[];
  statedWeeklyMinutes?: number;
  /** The skeleton code builds from `facts`, for a roadmap that is that skeleton and has no proposal to work out again. */
  baseline?: Skeleton;
};

const eventKey = (event: RoadmapFacts["events"][number]) => `${event.date} ${event.kind} ${event.priority}${event.horizon ? " horizon" : event.goal ? " goal" : ""}${event.from ? ` from ${event.from}` : ""}${event.triathlon ? ` ${event.triathlon.swimM}/${event.triathlon.bikeKm}/${event.triathlon.runKm}` : ""}`;
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** What changed in the events that are still to come from `from` on, as sentences: an event added or moved, or removed or moved. Events ridden through (priority C) are not what a plan is for. */
const eventChanges = (earlier: RoadmapFacts, later: RoadmapFacts, from: string): string[] => {
  const keys = (facts: RoadmapFacts) => new Set(facts.events.filter((event) => event.priority !== "C" && relevantFrom(event, from)).map(eventKey));
  const before = keys(earlier);
  const after = keys(later);
  // The level of what the coach says an event asks that the athlete wants to be built towards is what the plan is for, as the event is.
  const chosen = (facts: RoadmapFacts) => new Map(facts.events.filter((event) => event.priority !== "C" && relevantFrom(event, from)).map((event) => [event.date, event.buildTo ?? "none"]));
  const [levelThen, levelNow] = [chosen(earlier), chosen(later)];
  return [
    ...[...after].filter((key) => !before.has(key)).map((key) => `an event is added or moved: ${key}`),
    ...[...before].filter((key) => !after.has(key)).map((key) => `an event is removed or moved: ${key}`),
    ...[...levelNow].filter(([date, level]) => levelThen.has(date) && levelThen.get(date) !== level).map(([date, level]) => `the level to build towards for the event on ${date} is now ${level === "none" ? "none" : level === "minimum" ? "the least" : "what is recommended"}`),
  ];
};
const byDate = (entries: readonly Unavailable[]) => [...entries].sort((a, b) => a.from.localeCompare(b.from) || (a.modality ?? "").localeCompare(b.modality ?? "") || a.until.localeCompare(b.until));
/** What the athlete wants of each sport is what the season is for, as the events are: a change in it is not one the weeks can be patched for. */
const focusChanges = (earlier: RoadmapFacts, later: RoadmapFacts): string[] =>
  MODALITIES.flatMap((key) => (same(earlier.focus?.[key], later.focus?.[key]) && same(earlier.focusUntil?.[key], later.focusUntil?.[key]) ? [] : [`the focus on ${key} is now ${later.focus?.[key] ?? "left to the coach"}${later.focusUntil?.[key] ? ` until ${later.focusUntil[key]}` : ""}`]));
const externalOwnershipChanges = (earlier: RoadmapFacts, later: RoadmapFacts): string[] => {
  const before = new Set((earlier.externalPrograms ?? []).map((program) => program.modality));
  const after = new Set((later.externalPrograms ?? []).map((program) => program.modality));
  // A season kept before it recorded who sets a sport held what someone else sets in every week and recorded nothing more, so a sport it held was already set elsewhere: the athlete saying so now is not a change.
  const heldThen = (modality: (typeof MODALITIES)[number]) => earlier.externalPrograms === undefined && (earlier.held?.[modality] ?? 0) > 0;
  return MODALITIES.flatMap((modality) => before.has(modality) === after.has(modality) || (after.has(modality) && heldThen(modality)) ? [] : [`${SPORT[modality]} is ${after.has(modality) ? "now programmed elsewhere" : "no longer programmed elsewhere"}`]);
};

/** A new measured estimate is evidence, not a new booking. The latest
 * estimate remains in externalPrograms alongside the accepted reservation. */
function heldForCarry(previous: RoadmapFacts, current: RoadmapFacts) {
  const held = { ...current.held };
  for (const { modality, basis } of current.externalPrograms ?? []) {
    if (basis === "stated" || !previous.externalPrograms?.some((entry) => entry.modality === modality)) continue;
    const accepted = previous.held?.[modality];
    if (accepted === undefined) delete held[modality];
    else held[modality] = accepted;
  }
  return held;
}

/**
 * A change in what the athlete has told the coach as the next revision: the time they have, the longest ride they can fit in, what is held,
 * or the dates they cannot train. The proposal stays as the coach made it and is worked out again, so the same change always gives the same weeks.
 * It is committed once however often it arrives, refused if it was made against an older revision or if its weeks fail a check, and the earlier
 * revisions stay exactly as they were. A change of the events or of the start is not a change of weeks but of what the plan is for, so it needs the
 * coach to propose the season again (`reviseRoadmap`), and says what changed.
 */
export function patchRoadmap(roadmap: AcceptedRoadmap, change: RoadmapChange): Patched {
  if (roadmap.revisions.some((revision) => revision.cause.ref === change.id)) return { committed: true, duplicate: true, roadmap };
  const head = headOf(roadmap);
  if (change.base !== head.id) return { committed: false, reason: "stale", detail: [`made against ${change.base}, the roadmap is at ${head.id}`] };

  // A plan that starts on a later day carries on from the weeks that have gone: that is a rebase, which also takes in whatever else changed.
  if (change.facts.start > head.facts.start) return rebaseRoadmap(roadmap, change);
  const needs = [...eventChanges(head.facts, change.facts, head.facts.start), ...focusChanges(head.facts, change.facts), ...externalOwnershipChanges(head.facts, change.facts)];
  if (change.facts.start < head.facts.start) needs.push(`the plan now starts ${change.facts.start}, before ${head.facts.start}`);
  if (needs.length > 0) return { committed: false, reason: "needs-candidate", detail: needs };

  // What the athlete can change is taken from the change; everything else the revision was worked out from stays as it was, the week the plan carries on from included.
  // The events keep the day, kind and priority they were drawn for: only a name changes, since a name is not what the weeks are worked out from but is what the athlete reads.
  const renamed = head.facts.events.some((event) => change.facts.events.some((entry) => entry.date === event.date && entry.name !== undefined && entry.name !== event.name));
  const events = renamed
    ? head.facts.events.map((event) => {
      const now = change.facts.events.find((entry) => entry.date === event.date);
      return now?.name !== undefined && now.name !== event.name ? { ...event, name: now.name } : event;
    })
    : head.facts.events;
  const facts: RoadmapFacts = {
    start: head.facts.start, events, recent: head.facts.recent, held: heldForCarry(head.facts, change.facts), ...(head.facts.returning ? { returning: head.facts.returning } : {}), ...(head.facts.level ? { level: head.facts.level } : {}), ...(head.facts.focus ? { focus: head.facts.focus } : {}), ...(head.facts.focusUntil ? { focusUntil: head.facts.focusUntil } : {}),
    ...(change.facts.maxWeeklyMinutes !== undefined ? { maxWeeklyMinutes: change.facts.maxWeeklyMinutes } : {}),
    ...(change.facts.maxLongRideMinutes !== undefined ? { maxLongRideMinutes: change.facts.maxLongRideMinutes } : {}), ...(change.facts.longRideShare !== undefined ? { longRideShare: change.facts.longRideShare } : {}),
    ...(change.facts.classes !== undefined ? { classes: change.facts.classes } : {}),
    ...(change.facts.swimming ? { swimming: change.facts.swimming } : {}),
    ...(change.facts.externalPrograms && change.facts.externalPrograms.length > 0 ? { externalPrograms: change.facts.externalPrograms } : {}),
  };
  const factsChanged = renamed || !same(facts.maxWeeklyMinutes, head.facts.maxWeeklyMinutes) || !same(facts.maxLongRideMinutes, head.facts.maxLongRideMinutes) || !same(facts.longRideShare, head.facts.longRideShare) || !same(facts.swimming ?? {}, head.facts.swimming ?? {}) || !same(facts.held ?? {}, head.facts.held ?? {}) || !same(facts.externalPrograms ?? [], head.facts.externalPrograms ?? []) || !same(change.statedWeeklyMinutes, head.statedWeeklyMinutes) || (head.facts.classes !== undefined && !same(facts.classes, head.facts.classes));
  const unavailable = byDate(change.unavailable);
  const absencesChanged = !same(unavailable, byDate(head.unavailable));
  if (!factsChanged && !absencesChanged) return { committed: false, reason: "unchanged", detail: ["nothing the plan is worked out from has changed"] };

  let plain = { ...head.plain, weeks: acceptedWeeks(head) };
  let reconciled = head.reconciled;
  if (factsChanged) {
    // More time is not acceptance of more work. A proposal may use it.
    if (head.intents.length > 0) ({ skeleton: plain, reconciled } = reconcileCandidate({ id: head.cause.ref, phases: head.intents }, facts,
      undefined, { weeks: new Map(plain.weeks.map((week) => [week.weekStart, week])), facts: head.facts }));
    else if (change.baseline) { plain = change.baseline; reconciled = []; } else return { committed: false, reason: "needs-candidate", detail: ["the roadmap is the skeleton code builds and has no proposal to work out again"] };
  }
  const skeleton = withAbsences(plain, unavailable);
  const findings = judge(skeleton, unavailable, facts, change.statedWeeklyMinutes);
  const failing = findings.filter((finding) => finding.level === "fail");
  if (failing.length > 0) return { committed: false, reason: "failed", detail: failing.map(describe) };
  const next: Revision = {
    id: `r${roadmap.revisions.length + 1}`, parent: head.id, at: change.at, cause: { kind: factsChanged ? "facts" : "absence", ref: change.id }, facts,
    ...(change.statedWeeklyMinutes !== undefined ? { statedWeeklyMinutes: change.statedWeeklyMinutes } : {}),
    plain, unavailable, skeleton, intents: head.intents, reconciled, ...(head.doses ? { doses: head.doses } : {}), warnings: findings.map(describe), drift: driftFrom(roadmap.revisions[0]!.skeleton, skeleton),
  };
  return { committed: true, duplicate: false, roadmap: { revisions: [...roadmap.revisions, next] } };
}

/**
 * Keep the latest observed level for warnings and new proposals, not as a
 * replacement for accepted weeks.
 */
const carriedFacts = (facts: RoadmapFacts): RoadmapFacts => {
  const last = read(facts).at(-1);
  return { ...facts, events: facts.events.filter((event) => relevantFrom(event, facts.start)), ...(last ? { level: last } : {}) };
};

export type Revising = RoadmapChange & { candidate: RoadmapCandidate; because?: Because };

/**
 * A new proposal from the coach as the next revision, for a change patching cannot make: an event added, moved or removed, or the plan starting
 * on another day. It passes the same gate as the first, against the facts as they are now, and a refused proposal leaves the roadmap as it was.
 */
export function reviseRoadmap(roadmap: AcceptedRoadmap, revising: Revising): Patched {
  if (roadmap.revisions.some((revision) => revision.cause.ref === revising.id)) return { committed: true, duplicate: true, roadmap };
  const head = headOf(roadmap);
  if (revising.base !== head.id) return { committed: false, reason: "stale", detail: [`made against ${revising.base}, the roadmap is at ${head.id}`] };
  // A revision made weeks into the plan carries on from the week the athlete last lived, as a rebase does.
  const continuing = head.facts.events.some((event) => event.priority !== "C" && event.date >= revising.facts.start);
  const current = continuing && revising.facts.externalPrograms?.length
    ? { ...revising.facts, held: heldForCarry(head.facts, revising.facts) } : revising.facts;
  const facts = continuing && current.start > head.facts.start ? carriedFacts(current) : current;
  const errors = checkCandidate(revising.candidate, facts, continuing ? head.intents : []);
  if (errors.length > 0) return { committed: false, reason: "failed", detail: errors };
  // Reuse the accepted prescription before absences, not a fresh interpolation
  // under today's planning rules. A changed limit or ownership still applies.
  const sameConstraints = continuing && facts.maxWeeklyMinutes === head.facts.maxWeeklyMinutes
    && facts.maxLongRideMinutes === head.facts.maxLongRideMinutes && facts.classes === head.facts.classes
    && same(facts.held, head.facts.held) && same(facts.externalPrograms, head.facts.externalPrograms)
    && same(facts.focus, head.facts.focus) && same(facts.focusUntil, head.facts.focusUntil)
    && facts.longRideShare === head.facts.longRideShare;
  // Moving a race changes the starting point for recovery and the following build.
  const changedDates = (before: RoadmapFacts, after: RoadmapFacts) => before.events.filter((event) =>
    event.priority !== "C" && event.date >= facts.start && !after.events.some((other) =>
      eventKey(other) === eventKey(event) && other.buildTo === event.buildTo && !demandChanged(event, other))).map((event) => event.date);
  const firstChange = [...changedDates(head.facts, facts), ...changedDates(facts, head.facts)].sort()[0];
  const remaining = continuing ? remainingPhases(head, facts.start) : [];
  const original = continuing ? {
    facts: head.facts,
    weeks: new Map(acceptedWeeks(head).map((week) => [week.weekStart, week])),
    revision: {
      phases: sameConstraints ? remaining.filter((phase) => !firstChange || phase.until < firstChange) : [],
      reconciled: head.reconciled,
    },
  } : undefined;
  const intents = revising.candidate.phases.map((phase) => {
    const prior = original?.revision.phases.find((entry) => entry.from === phase.from && entry.until === phase.until);
    const written = { ...phase };
    const ride = remaining.find((entry) => entry.from === phase.from && entry.until === phase.until && entry.role === phase.role);
    if (ride?.rideOrigin && phase.longRide !== undefined && !facts.externalPrograms?.some((item) => item.modality === "bike")) {
      written.rideOrigin = ride.rideOrigin;
    } else delete written.rideOrigin;
    if (prior?.swimOrigin && prior.longestSwimMetres === phase.longestSwimMetres) written.swimOrigin = prior.swimOrigin;
    else delete written.swimOrigin;
    return written;
  });
  const { skeleton: plain, reconciled } = reconcileCandidate({ ...revising.candidate, phases: intents }, facts, undefined, original);
  const { doses, dropped } = readDoses(revising.candidate.doses, facts);
  const unavailable = byDate(revising.unavailable);
  const skeleton = withAbsences(plain, unavailable);
  const findings = judge(skeleton, unavailable, facts, revising.statedWeeklyMinutes);
  const failing = findings.filter((finding) => finding.level === "fail");
  if (failing.length > 0) return { committed: false, reason: "failed", detail: failing.map(describe) };
  const next: Revision = {
    id: `r${roadmap.revisions.length + 1}`, parent: head.id, at: revising.at, cause: { kind: "candidate", ref: revising.id }, facts,
    ...(revising.statedWeeklyMinutes !== undefined ? { statedWeeklyMinutes: revising.statedWeeklyMinutes } : {}),
    plain, unavailable, skeleton, intents, reconciled, doses, warnings: [...findings.map(describe), ...dropped.map((reason) => `dose left out: ${reason}`)], drift: driftFrom(roadmap.revisions[0]!.skeleton, skeleton),
    ...(revising.because && (revising.because.athleteSaid || revising.because.coachSuggested) ? { because: revising.because } : {}),
  };
  return { committed: true, duplicate: false, roadmap: { revisions: [...roadmap.revisions, next] } };
}

/**
 * Drop elapsed dates and refresh the evidence. Only changed constraints
 * affect the remaining weeks. A performance adjustment needs a proposal.
 */
export function rebaseRoadmap(roadmap: AcceptedRoadmap, change: RoadmapChange): Patched {
  if (roadmap.revisions.some((revision) => revision.cause.ref === change.id)) return { committed: true, duplicate: true, roadmap };
  const head = headOf(roadmap);
  if (change.base !== head.id) return { committed: false, reason: "stale", detail: [`made against ${change.base}, the roadmap is at ${head.id}`] };
  if (change.facts.start <= head.facts.start) return { committed: false, reason: "unchanged", detail: [`the plan does not start later than ${head.facts.start}`] };
  // A goal that already passed its block boundary may have been dropped by
  // an older roll. Its restoration from intake is not a new event.
  const compared = change.facts.events.filter((event) => event.date >= head.facts.start ||
    head.facts.events.some((prior) => prior.date === event.date));
  const needs = [...eventChanges(head.facts, { ...change.facts, events: compared }, change.facts.start), ...focusChanges(head.facts, change.facts), ...externalOwnershipChanges(head.facts, change.facts)];
  if (needs.length > 0) return { committed: false, reason: "needs-candidate", detail: needs };
  if (head.intents.length === 0) return { committed: false, reason: "needs-candidate", detail: ["the roadmap is the skeleton code builds and has no proposal to carry forward"] };

  const phases = remainingPhases(head, change.facts.start);
  if (phases.length === 0) return { committed: false, reason: "failed", detail: [`every phase of the proposal is over by ${change.facts.start}`] };
  const facts = carriedFacts({ ...change.facts, held: heldForCarry(head.facts, change.facts) });
  // A weekly carry can see an updated intake without a chat redraw. Legacy
  // revisions did not record distance or target, so absence alone proves nothing.
  const doses = head.doses?.filter((dose) => {
    const before = head.facts.events.find((event) => event.date === dose.event);
    const now = facts.events.find((event) => event.date === dose.event);
    return !before || !now || (before.distanceKm === undefined && before.target === undefined) || !demandChanged(before, now);
  });
  const candidate: RoadmapCandidate = { id: head.cause.ref, phases };
  const errors = checkCandidate(candidate, facts, head.intents);
  if (errors.length > 0) return { committed: false, reason: "needs-candidate", detail: errors };
  const accepted = new Map(acceptedWeeks(head).map((week) => [week.weekStart, week]));
  const { skeleton: plain, reconciled } = reconcileCandidate(candidate, facts, undefined, { weeks: accepted, facts: head.facts });
  const missing = plain.weeks.find((week) => !accepted.has(week.weekStart));
  if (missing) return { committed: false, reason: "needs-candidate", detail: [`No accepted week for ${missing.weekStart}.`] };
  // Carry the reasons for retained compromises too. A new constraint has
  // its own reconciliation and must not inherit an obsolete explanation.
  const remaining = new Map(plain.weeks.map((week) => [week.weekStart, week]));
  for (const entry of head.reconciled) {
    if (entry.because === "weekly time" && facts.maxWeeklyMinutes !== head.facts.maxWeeklyMinutes) continue;
    if (entry.because === "session limit" && facts.maxLongRideMinutes !== head.facts.maxLongRideMinutes) continue;
    if (entry.because === "held" && facts.held?.[entry.modality] !== head.facts.held?.[entry.modality]) continue;
    const week = remaining.get(entry.weekStart);
    if (week && (entry.of ? week.longRide : week.minutes[entry.modality]) === entry.used &&
      !reconciled.some((row) => row.weekStart === entry.weekStart && row.modality === entry.modality && row.of === entry.of)) {
      reconciled.push(entry);
    }
  }
  const unavailable = byDate(change.unavailable);
  const skeleton = withAbsences(plain, unavailable);
  const findings = judge(skeleton, unavailable, facts, change.statedWeeklyMinutes);
  const failing = findings.filter((finding) => finding.level === "fail");
  if (failing.length > 0) return { committed: false, reason: "failed", detail: failing.map(describe) };
  const next: Revision = {
    id: `r${roadmap.revisions.length + 1}`, parent: head.id, at: change.at, cause: { kind: "rebase", ref: change.id }, facts,
    ...(change.statedWeeklyMinutes !== undefined ? { statedWeeklyMinutes: change.statedWeeklyMinutes } : {}),
    plain, unavailable, skeleton, intents: phases, reconciled, ...(doses ? { doses } : {}), warnings: findings.map(describe), drift: driftFrom(roadmap.revisions[0]!.skeleton, skeleton),
  };
  return { committed: true, duplicate: false, roadmap: { revisions: [...roadmap.revisions, next] } };
}