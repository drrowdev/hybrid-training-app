import { bindFollowUps, headOf, overwritePhases, phasesFrom, type Because } from "./accepted-roadmap";
import { athleteSkeleton, correctedPlanningFacts, roadmapFactsOf } from "./athlete-skeleton";
import { assembleCoachContext } from "./context";
import type { CoachState } from "./coach-state";
import { exportDay } from "./effort-facts";
import { storedEvidence } from "./figure";
import { contextInputFromExport } from "./export-input";
import { longHistory } from "./history-brief";
import { detailPhases } from "./planning-horizon";
import { postRaceContext } from "./post-race";
import { intakeToLedger, isExternallyProgrammed } from "./intake";
import { bindRaceFocus, racePlanning, RACE_PHASE, RACE_PLANNING } from "./competition-review";
import { livedAgainstRoadmap } from "./lived-vs-roadmap";
import { prepareModelPayload } from "./outbound";
import { correctionCause, RESOLVE_PLAN, withPrescription, type PlanRepair } from "./prescription-review";
import { CoachProviderError, type CoachResult } from "./provider";
import { demandChanged, eventIdOf, eventLegs, eventsFromIntake } from "./events";
import { planDates, readDoses, type EventDose, type RoadmapCandidate } from "./roadmap-candidate";
import { parseCandidateReply, PROPOSAL_TASK_ADDENDUM, ROADMAP_SYSTEM, roadmapBrief, roadmapTask, withProgramme } from "./roadmap-ask";
import type { Conversation } from "./conversation";
import { phasesOf, seasonContext } from "./season-state";
import type { Ask } from "./week-run";
import { scheduledSwims } from "./swim-plan";

/** The season the coach drew again for events that changed, and why it was asked: what a reply that moves, adds or removes an event is worked out with. Nothing changes until the athlete accepts it. */
export type Redraw = {
  candidate: RoadmapCandidate;
  because: Because;
  /** What the weeks it comes to were when the athlete was shown them, so that it is applied only if they are still those weeks. */
  digest?: string;
};

export type Redrawn =
  | { status: "redrawn"; redraw: Redraw; costUsd: number }
  | { status: "failed"; code: string; costUsd: number }
  /** What the coach wrote was not whole phases, which is addressed to the coach and is not about the athlete's plan. */
  | { status: "refused"; reasons: string[]; costUsd: number }
  | { status: "stopped"; reason: "not_shared" | "no_roadmap" | "no_date" | "no_history" | "no_event" };

/**
 * Asks the coach to draw the season again for the events the athlete told it of, in the words they said it in. It is asked against the events the told intake gives and the weeks the season was worked out from,
 * and writes only the phases it changes; the application stands them in for whole phases and the checks of a revision hold the result to the cited bounds. What an event asks stays as the coach said it for
 * every event that is still there, on whatever day it now is, whatever it writes of it now, and is the coach's to say only for an event that is new; nothing is kept for an event that is no longer there. What the
 * coach wrote is read only if it is whole in shape: anything else is an answer that could not be read. Nothing is kept here and nothing changes: the season it draws is the athlete's to accept.
 */
export async function redrawSeason(input: { raw: Record<string, unknown>; state: CoachState; told: Record<string, unknown>; said: string; ask: Ask; conversation?: Conversation | null; repair?: PlanRepair; retryRunning?: boolean }): Promise<Redrawn> {
  const { raw, state, told, ask } = input;
  // The athlete chose whether the model is sent their training data.
  if (!state.shared) return { status: "stopped", reason: "not_shared" };
  if (!state.roadmap) return { status: "stopped", reason: "no_roadmap" };
  const today = exportDay(raw);
  if (!today) return { status: "stopped", reason: "no_date" };
  const head = headOf(state.roadmap.roadmap);

  const externalRuns = isExternallyProgrammed(told, "run");
  const handoff = !externalRuns && isExternallyProgrammed(state.intake, "run");
  const season = seasonContext(head, today);
  let built: ReturnType<typeof athleteSkeleton>;
  try {
    built = athleteSkeleton(raw, told, { asOf: today, externalRuns, start: season.start });
  } catch (error) {
    if (error instanceof Error && /some recent training/.test(error.message)) return { status: "stopped", reason: "no_history" };
    if (error instanceof Error && /no reported event|needs a race/.test(error.message)) return { status: "stopped", reason: "no_event" };
    throw error;
  }
  const facts = correctedPlanningFacts(season.facts(roadmapFactsOf(built, { externalRuns })), raw, told);
  const racing = facts.events.filter((event) => event.priority !== "C");
  const lastEvent = planDates(facts).at(-1);
  if (!lastEvent) return { status: "stopped", reason: "no_event" };
  // A dose follows its event, found by id and not by day: an event that moved keeps what the coach said it asks, on its new day, and one that is gone keeps none. A dose kept before ids is for the event that was on its day in the season as it stood.
  const priorEvents = eventsFromIntake(state.intake);
  const earlierDoses = (season.fresh ? [] : head.doses ?? []).flatMap((dose): EventDose[] => {
    const was = head.facts.events.find((event) => event.date === dose.event);
    const id = dose.eventId ?? (was ? eventIdOf(was) : undefined);
    const event = id !== undefined ? racing.find((entry) => eventIdOf(entry) === id) : racing.find((entry) => entry.date === dose.event);
    const prior = priorEvents.find((entry) => entry.date === dose.event) ?? was;
    if (prior && event && demandChanged(prior, event)) return [];
    return event && !facts.externalPrograms?.some((program) => program.modality === dose.modality) ? [{ ...dose, event: event.date, eventId: eventIdOf(event) }] : [];
  });

  const because: Because = { athleteSaid: input.said };
  const parent = season.fresh ? head : state.roadmap.roadmap.revisions.find((revision) => revision.id === head.parent);
  const current = (season.fresh ? [] : phasesFrom(head.intents, season.start)).map((phase) => {
    // A legacy target for a reserved run is not a prescription from the new owner.
    const targets = Object.fromEntries(Object.entries(phase.targets).filter(([modality]) =>
      !(handoff && modality === "run") && !facts.externalPrograms?.some((program) => program.modality === modality)));
    const { longRide, longestSwimMetres, swimOrigin, keySessions, weekly: priorWeeks, protect: priorProtection, ...retained } = phase;
    const bike = !facts.externalPrograms?.some((program) => program.modality === "bike");
    const swim = !facts.externalPrograms?.some((program) => program.modality === "swim");
    const retainedKeys = {
      ...(bike && keySessions?.longRide && { longRide: keySessions.longRide }),
      ...(swim && keySessions?.longestSwimMetres && { longestSwimMetres: keySessions.longestSwimMetres }),
    };
    const weekly = priorWeeks?.filter(({ modality }) =>
      !(handoff && modality === "run") && !facts.externalPrograms?.some((program) => program.modality === modality));
    const protect = priorProtection?.filter((modality) => !facts.externalPrograms?.some((program) => program.modality === modality));
    return {
      ...retained,
      targets,
      ...(weekly?.length && { weekly }),
      ...(protect && protect.length > 0 ? { protect } : {}),
      ...(bike && longRide !== undefined && { longRide }),
      ...(swim && longestSwimMetres !== undefined && { longestSwimMetres }),
      ...(swim && swimOrigin && { swimOrigin }),
      ...(Object.keys(retainedKeys).length && { keySessions: retainedKeys }),
    };
  });
  const memory = intakeToLedger(told, today);
  const raceReviews = racePlanning(state.roadmap.raceReviews, told, built.events, today, state.roadmap.racePlans, input.conversation?.performance);
  const profile = (raw["profile"] ?? {}) as Record<string, unknown>;
  const prepared = prepareModelPayload({
    today, context: assembleCoachContext(contextInputFromExport(raw), memory), memory, limitations: built.avoid,
    identity: [typeof profile["display_name"] === "string" ? (profile["display_name"] as string) : ""],
    brief: withPrescription(roadmapBrief({
      today, facts, raceReviews, ...(!season.fresh ? { acceptedWeeks: head.skeleton } : {}),
      postRace: postRaceContext(told, built.history, state.roadmap.roadmap, today, facts.start, raw),
      weeklyTime: { minutes: built.availability.weeklyMinutes, stated: built.availability.stated, ...(built.availability.sustainedMinutes !== undefined ? { bestFourWeeksInARowMinutes: built.availability.sustainedMinutes } : {}) },
      sessionLimits: built.sessionLimits, unavailable: built.unavailable, athleteLongestRideMinutes: built.longestRideMinutes,
      rideHistory: built.rideHistory, coachRunning: built.coachRunning,
      scheduledSwims: scheduledSwims(raw, facts.start, today, told),
      history: longHistory(built.history, today), progress: built.progress, program: built.program, earlierDoses,
      revising: { current, lived: parent ? livedAgainstRoadmap(parent, built.history, today) : null, because, earlierTradeoffs: state.roadmap.tradeoffs, ...(input.conversation ? { conversation: input.conversation } : {}) },
    }), input.repair),
  }, { granted: true, garmin: true });

  const compared = input.repair && (input.repair.prescription.initialGaps?.length || input.repair.prescription.brittle?.length)
    ? input.repair.previous : undefined;
  let result: CoachResult;
  try {
    const transfer = handoff ? ` ${input.retryRunning ? "The last draft omitted running targets. " : ""}The athlete just transferred running to you. All remaining phases are affected: replace them with explicit targets.run in minutes, zero for a deliberate pause. Previous external running instructions are history.` : "";
    const scope = season.fresh
      ? "Write all phases of the new season. The previous season is history only. Use compact JSON, short IDs and one short clause per explanation. Omit unused fields and repeated reasoning. Keep substantive commitments through detailUntil."
      : PROPOSAL_TASK_ADDENDUM;
    const comparison = compared
      ? " Compare any initialGaps and brittle dependencies against simulatedBuildBalance. These are estimates, not requirements. Never add work solely to close a gap. Keep firstDraft doses by returning doses:[]. Explain remaining compromises and the decision needed. Only if keeping firstDraft intact, return just phases:[] and tradeoffs with your additional reasoning." : "";
    result = await ask({ system: input.repair ? `${ROADMAP_SYSTEM}\n${RESOLVE_PLAN}` : ROADMAP_SYSTEM, task: `${roadmapTask({ today, start: season.start, to: lastEvent })} ${scope}${transfer}${comparison}${raceReviews.length ? ` ${RACE_PLANNING} ${RACE_PHASE}` : ""}`, prepared, day: today,
      stage: input.repair || input.retryRunning ? "correction" : "proposal", correction: input.repair && correctionCause(input.repair) });
  } catch (error) {
    return { status: "failed", code: error instanceof CoachProviderError ? error.code : "error", costUsd: 0 };
  }
  const { costUsd } = result;
  const read = parseCandidateReply(result.text, prepared.payload.brief, undefined, false, facts.start);
  if (!("candidate" in read)) return { status: "failed", code: "not_read", costUsd };
  // A well-shaped answer is not always a season: what cannot be read as phases is an answer that was not read, and is paid for as one.
  const parsed = phasesOf(read.candidate.phases);
  const phases = parsed && detailPhases(parsed, facts.start);
  if (!phases || !bindRaceFocus(phases, raceReviews)) return { status: "failed", code: "not_read", costUsd };
  if (compared && !phases.length) {
    const prior = compared.tradeoffs ?? [];
    const added = read.candidate.tradeoffs ?? [];
    const citations = (read.candidate.evidence ?? []).flatMap((entry) => {
      const [field, index] = entry.field.split(".");
      return field === "tradeoffs" ? [{ ...entry, field: `tradeoffs.${prior.length + Number(index)}` }] : [];
    });
    const evidence = storedEvidence.safeParse([...(compared.evidence ?? []), ...citations]);
    if (!added.length || !evidence.success) return { status: "failed", code: "not_read", costUsd };
    return { status: "redrawn", costUsd, redraw: { because, candidate: {
      ...compared, tradeoffs: [...prior, ...added], evidence: evidence.data,
    } } };
  }
  // No phase written is the season's phases standing as they are for the events as they now are. A season the coach never drew has no phases to stand in for, so what it writes is the whole of it.
  let written: ReturnType<typeof overwritePhases>;
  try {
    written = phases.length === 0 ? { phases: current } : current.length === 0 ? { phases } : overwritePhases(current, phases, { end: lastEvent });
  } catch {
    return { status: "failed", code: "not_read", costUsd };
  }
  if ("errors" in written) return { status: "refused", reasons: written.errors, costUsd };

  // Preserve accepted guides. Taking over one leg can add its missing guide
  // even when the other legs already have guides for the same event.
  const doses = [...(compared?.doses ?? earlierDoses)];
  for (const dose of readDoses(read.candidate.doses, facts).doses) {
    if (doses.some((item) => item.event === dose.event && item.modality === dose.modality)) continue;
    if (earlierDoses.some((item) => item.event === dose.event)) {
      const event = racing.find((item) => item.date === dose.event);
      if (!event || !eventLegs(event).includes(dose.modality) || !isExternallyProgrammed(state.intake, dose.modality)) continue;
    }
    doses.push(dose);
  }
  const candidate = withProgramme(read.candidate, bindFollowUps(written.phases, current), doses);
  const retained = compared?.evidence?.filter((entry) => entry.field.startsWith("doses."));
  if (retained?.length) {
    const paths = new Set(retained.map((entry) => entry.field));
    const evidence = storedEvidence.safeParse([...retained, ...(candidate.evidence ?? []).filter((entry) => !paths.has(entry.field))]);
    if (!evidence.success) return { status: "failed", code: "not_read", costUsd };
    candidate.evidence = evidence.data;
  }
  return { status: "redrawn", costUsd, redraw: { because, candidate } };
}
