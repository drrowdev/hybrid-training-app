import { addDaysToYmd } from "../dates";
import { headOf, overwritePhases, phasesFrom, reviseRoadmap, type AcceptedRoadmap, type Because, type Patched, type Revision } from "./accepted-roadmap";
import { athleteSkeleton } from "./athlete-skeleton";
import { assembleCoachContext } from "./context";
import type { CoachState, RoadmapState } from "./coach-state";
import { exportDay } from "./effort-facts";
import { contextInputFromExport } from "./export-input";
import { longHistory } from "./history-brief";
import { intakeToLedger, runSourceFromIntake } from "./intake";
import { livedAgainstRoadmap } from "./lived-vs-roadmap";
import { prepareModelPayload } from "./outbound";
import { CoachProviderError, type CoachResult } from "./provider";
import { aheadOf, basisOf } from "./reply";
import { factOf, withDays, type PreviewRecord } from "./reply-view";
import { weekChanges } from "./revision-reader";
import { stableId, type RoadmapCandidate } from "./roadmap-candidate";
import { parseCandidateReply, ROADMAP_SYSTEM, roadmapBrief, roadmapTask } from "./roadmap-ask";
import { NOTE_WEEKS, type Ask } from "./week-run";
import type { DayLabel } from "@/components/coach/coach-view";

/** A change to the season the coach proposes, with its reason, for the athlete to accept or decline. Nothing about the season changes until they accept. */
export type SeasonProposal = {
  /** What the season and what the athlete had told the coach were when it was made: it holds only while both are as they were. */
  basis: string;
  /** What the coach said it would change, in its own sentence. */
  suggestion: string;
  because: Because;
  /** The whole proposal of the season with the change in it, as `reviseRoadmap` takes it. */
  candidate: RoadmapCandidate;
  /** What the athlete is shown: the coach's reasons and the weeks as they are and as they would be. */
  preview: PreviewRecord;
};

export type Proposed =
  | { status: "proposed"; proposal: SeasonProposal; costUsd: number }
  /** The coach was asked and left the season as it is, or its change moves no week. */
  | { status: "none"; costUsd: number }
  /** The coach proposed a change the checks do not allow, with their reasons. Nothing is offered to the athlete. */
  | { status: "refused"; reasons: string[]; costUsd: number }
  | { status: "failed"; code: string; costUsd: number }
  | { status: "stopped"; reason: "not_shared" | "no_roadmap" | "no_date" | "no_history" | "no_event" };

/**
 * What the athlete reads of a change is what the coach says it changed, so the coach is asked to write that for them: short, and only about the change. Left to the system instructions, which are
 * for a whole season, it explained the rest of the season too.
 */
export const PROPOSAL_TASK_ADDENDUM = "The athlete reads tradeoffs as the reason for this change before they accept or decline it. Write at most three short sentences there, in plain words, only about what you changed and why, and which of their weeks it rests on. Leave out what stays as it is, what you did not change, and anything about the rest of the season.";

/** How many of what the coach said it changed, and what it assumed, the season keeps: the latest, so that what it said before is still in front of it without the list growing for ever. */
const KEPT_SAYINGS = 30;
const latest = (earlier: readonly string[], added: readonly string[] | undefined): string[] => [...new Set([...earlier, ...(added ?? [])])].slice(-KEPT_SAYINGS);

/**
 * The season with the proposal in it as its next revision, worked out against the season as it stands and not against the day: what is previewed and what is applied are the same working, so
 * the athlete keeps what they were shown. It passes the same gate as any revision: the cited bounds and the checks on the weeks, or it is refused with their reasons.
 */
export function reviseFromProposal(state: RoadmapState, proposal: Pick<SeasonProposal, "candidate" | "because">, today: string): Patched {
  const head = headOf(state.roadmap);
  return reviseRoadmap(state.roadmap, {
    id: `season-${head.id}-${stableId(proposal.candidate.phases)}`, base: head.id, at: today, facts: head.facts, unavailable: head.unavailable,
    ...(head.statedWeeklyMinutes !== undefined ? { statedWeeklyMinutes: head.statedWeeklyMinutes } : {}),
    candidate: proposal.candidate, because: proposal.because,
  });
}

/** The season state once a proposal is in: the revised roadmap, with what the coach said it changed and assumed added to what it said before. */
export const stateWith = (state: RoadmapState, roadmap: AcceptedRoadmap, candidate: RoadmapCandidate): RoadmapState => ({
  roadmap, assumptions: latest(state.assumptions, candidate.assumptions), tradeoffs: latest(state.tradeoffs, candidate.tradeoffs),
});

/** The most findings of the checks a proposal shows: the ones that bear on the weeks it shows, and no more. */
const MAX_FINDINGS = 4;

/**
 * What the checks found of the weeks as proposed that the season did not already have, for the weeks the athlete is shown. Working the weeks out again moves the ones after them too, and a change that
 * reaches a week months away is for the note of that week to say when it comes; a finding with no date is about the season as a whole and is shown.
 */
function newFindings(head: Revision, now: Revision): string[] {
  const from = head.facts.start;
  const until = addDaysToYmd(from, NOTE_WEEKS * 7);
  const shown = (text: string): boolean => {
    const days = text.match(/\d{4}-\d{2}-\d{2}/g);
    return !days || days.some((day) => day >= from && day < until);
  };
  // A dose left out is not a finding about the weeks; the doses a proposal carries are only those for events still to come, so none is.
  return now.warnings.filter((warning) => !head.warnings.includes(warning) && !warning.startsWith("dose left out") && shown(warning)).slice(0, MAX_FINDINGS);
}

function previewOf(head: Revision, now: Revision, input: { suggestion: string; tradeoffs: readonly string[]; day: DayLabel }): PreviewRecord {
  const ahead = aheadOf(head, now, head.facts.start);
  const line = (tone: "ok" | "warn", text: string) => ({ tone, text: withDays(text, input.day) });
  return {
    title: "Proposed change",
    lines: [
      line("ok", input.suggestion),
      ...input.tradeoffs.map((text) => line("ok", text)),
      // Without the name of the check.
      ...newFindings(head, now).map((text) => line("warn", text.replace(/^[a-z_]+\/[a-z_]+: /, ""))),
    ],
    blocked: null,
    ahead: ahead.length > 0 ? ahead : null,
    fact: factOf(ahead, input.day),
  };
}

/**
 * Asks the coach to change the season it proposed, for the reason it gave the athlete in its note, and works out what the change comes to. The coach writes only the phases it changes and says what it
 * changed and why; the application works the weeks out, holds them to the cited bounds and the checks on the weeks, and refuses what does not pass. Nothing is kept here and nothing is changed: the
 * proposal is the athlete's to accept. The roadmap is read as it is after the week's carry-forward, so the weeks previewed are the weeks the athlete would have.
 */
export async function proposeSeason(input: { raw: Record<string, unknown>; state: CoachState; suggestion: string; ask: Ask; day: DayLabel }): Promise<Proposed> {
  const { raw, state, suggestion, ask } = input;
  // The athlete chose whether the model is sent their training data, and may have turned it off since the note was asked for.
  if (!state.shared) return { status: "stopped", reason: "not_shared" };
  if (!state.roadmap) return { status: "stopped", reason: "no_roadmap" };
  const today = exportDay(raw);
  if (!today) return { status: "stopped", reason: "no_date" };
  const head = headOf(state.roadmap.roadmap);
  const lastEvent = head.facts.events.filter((event) => event.priority !== "C").map((event) => event.date).sort().at(-1);
  if (!lastEvent) return { status: "stopped", reason: "no_event" };

  const externalRuns = runSourceFromIntake(state.intake) !== undefined;
  let built: ReturnType<typeof athleteSkeleton>;
  try {
    built = athleteSkeleton(raw, state.intake, { asOf: today, externalRuns, start: head.facts.start });
  } catch (error) {
    if (error instanceof Error && /some recent training/.test(error.message)) return { status: "stopped", reason: "no_history" };
    throw error;
  }

  // What the athlete did is read against the revision the week was lived against, which is the one the carry-forward came from.
  const parent = state.roadmap.roadmap.revisions.find((revision) => revision.id === head.parent);
  const because: Because = { coachSuggested: suggestion };
  const memory = intakeToLedger(state.intake, today);
  const profile = (raw["profile"] ?? {}) as Record<string, unknown>;
  const prepared = prepareModelPayload({
    today, context: assembleCoachContext(contextInputFromExport(raw), memory), memory, limitations: built.avoid,
    identity: [typeof profile["display_name"] === "string" ? (profile["display_name"] as string) : ""],
    brief: roadmapBrief({
      today, facts: head.facts,
      weeklyTime: { minutes: built.availability.weeklyMinutes, stated: built.availability.stated, ...(built.availability.sustainedMinutes !== undefined ? { bestFourWeeksInARowMinutes: built.availability.sustainedMinutes } : {}) },
      sessionLimits: built.sessionLimits, unavailable: head.unavailable, athleteLongestRideMinutes: built.longestRideMinutes,
      history: longHistory(built.history, today), progress: built.progress, program: built.program, earlierDoses: head.doses ?? [],
      revising: { current: phasesFrom(head.intents, head.facts.start), lived: parent ? livedAgainstRoadmap(parent, built.history, today) : null, because, earlierTradeoffs: state.roadmap.tradeoffs },
    }),
  }, { granted: true, garmin: true });

  let result: CoachResult;
  try {
    result = await ask({ system: ROADMAP_SYSTEM, task: `${roadmapTask({ today, start: head.facts.start, to: lastEvent })} ${PROPOSAL_TASK_ADDENDUM}`, prepared, day: today });
  } catch (error) {
    return { status: "failed", code: error instanceof CoachProviderError ? error.code : "error", costUsd: 0 };
  }
  const { costUsd } = result;
  const read = parseCandidateReply(result.text);
  if (!("candidate" in read)) return { status: "failed", code: "not_read", costUsd };
  if (read.candidate.phases.length === 0) return { status: "none", costUsd };
  const written = overwritePhases(phasesFrom(head.intents, head.facts.start), read.candidate.phases);
  if ("errors" in written) return { status: "refused", reasons: written.errors, costUsd };
  // What each event asks is not what a change to the weeks is about: the doses the coach gave before stay as they were, for the events still to come, and any it writes here are not taken.
  const { doses: _written, ...proposed } = read.candidate;
  void _written;
  const doses = (head.doses ?? []).filter((dose) => dose.event >= head.facts.start);
  const candidate: RoadmapCandidate = { ...proposed, phases: written.phases, ...(doses.length > 0 ? { doses } : {}) };

  const revised = reviseFromProposal(state.roadmap, { candidate, because }, today);
  if (!revised.committed) return { status: "refused", reasons: revised.detail, costUsd };
  const now = headOf(revised.roadmap);
  // A change is offered only if it moves a week the athlete is shown: one that moves only weeks beyond them is for the note of those weeks.
  const shown = addDaysToYmd(head.facts.start, NOTE_WEEKS * 7);
  if (!weekChanges(head.skeleton, now.skeleton, head.facts.start).some((change) => change.weekStart < shown)) return { status: "none", costUsd };

  return {
    status: "proposed", costUsd,
    proposal: { basis: basisOf(head.id, state.intake), suggestion, because, candidate, preview: previewOf(head, now, { suggestion, tradeoffs: candidate.tradeoffs ?? [], day: input.day }) },
  };
}
