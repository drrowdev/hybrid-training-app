import { addDaysISO, commitmentWeekday, trainingScheduleAdvice, type TrainingCommitment } from "@hta/domain";
import type { SwimDateEditInput } from "../swim/view-types";
import { DEFAULT_POLICY, type AuthorityPolicy } from "./authority";
import { assembleCoachContext } from "./context";
import { activeMemory, appendMemory, memoryHistory, isSuperseded, type MemoryLedger } from "./memory";
import { approveProposal, buildProposal, type Proposal } from "./pipeline";

export type PoolBlackout = {
  weekday: number; // Monday = 0
  from: string;
  through: string;
};

export type CoachSwim = {
  id: string;
  date: string;
  status: "scheduled" | "started" | "completed" | "skipped";
  planId: string;
  planRevision: number;
  workoutRevision: number;
  range: { min: string; max: string };
};

export function proposePoolMove(
  today: string,
  blackout: PoolBlackout | null,
  swims: readonly CoachSwim[],
  calendar: readonly TrainingCommitment[],
): SwimDateEditInput | null {
  if (!blackout || blackout.through <= today) return null;
  const blocked = (date: string) =>
    date >= blackout.from && date <= blackout.through && commitmentWeekday(date) === blackout.weekday;
  const next = [...swims].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
    .find((swim) => swim.status === "scheduled" && swim.date > today && blocked(swim.date));
  if (!next) return null;
  const start = next.range.min > today ? next.range.min : addDaysISO(today, 1);
  for (let date = start; date <= next.range.max; date = addDaysISO(date, 1)) {
    if (blocked(date)) continue;
    const { overlaps, plannedRest } = trainingScheduleAdvice(calendar.filter((entry) => entry.id !== next.id), [date]);
    if (overlaps.length || plannedRest.length) continue;
    return {
      planId: next.planId,
      revision: next.planRevision,
      workoutId: next.id,
      workoutRevision: next.workoutRevision,
      date,
      reason: `Pool unavailable on ${next.date}; availability restriction ends ${blackout.through}.`,
    };
  }
  return null;
}

export const prototypeStart = "2026-11-23";

type Move = SwimDateEditInput & { previousDate: string };
type Review = { id: string; basis: string; move: Move; proposal: Proposal; verdict: "ask" | "auto"; applied: boolean };

type CoachFixture = {
  today: string;
  revision: number;
  memory: MemoryLedger;
  swims: CoachSwim[];
  calendar: TrainingCommitment[];
  review: Review | null;
  approved: Review[];
};

const POOL_TOPIC = "pool-availability";
const AUTHORITY_TOPIC = "authority";

function recordStatement(state: CoachFixture, topic: string, data: unknown, window: { validFrom?: string; validUntil?: string } = {}) {
  const previous = memoryHistory(state.memory, topic).filter((entry) => !isSuperseded(state.memory, entry.id)).at(-1);
  state.memory = appendMemory(state.memory, {
    id: `${topic}-${memoryHistory(state.memory, topic).length + 1}`,
    kind: "statement", topic, source: "athlete", recordedAt: state.today, ...window,
    ...(window.validUntil === undefined ? { standing: true } : {}),
    ...(previous ? { supersedes: previous.id } : {}), data,
  });
  state.revision++;
}

/** The athlete's latest uncorrected pool statement that has not yet ended. */
export function activePoolBlackout(state: Pick<CoachFixture, "memory" | "today">): PoolBlackout | null {
  const entry = activeMemory(state.memory, state.today, POOL_TOPIC, { includeUpcoming: true }).at(-1);
  return entry ? (entry.data as PoolBlackout) : null;
}

export function recordPoolClosure(state: CoachFixture, blackout: PoolBlackout) {
  recordStatement(state, POOL_TOPIC, blackout, { validFrom: blackout.from, validUntil: blackout.through });
}

/** What the coach may do unasked. Derived from what the athlete last said, never from the model. */
export function activePolicy(state: Pick<CoachFixture, "memory" | "today">): AuthorityPolicy {
  const entry = activeMemory(state.memory, state.today, AUTHORITY_TOPIC).at(-1);
  return entry ? (entry.data as AuthorityPolicy) : DEFAULT_POLICY;
}

export function grantSwimMoves(state: CoachFixture, maxShiftDays: number, weeklyCap: number) {
  recordStatement(state, AUTHORITY_TOPIC, {
    auto: [{ kind: "move_future_swim", maxShiftDays, sameWeekOnly: true }], maxAutoChangesPerWeek: weeklyCap,
  } satisfies AuthorityPolicy);
}

export function revokeGrants(state: CoachFixture) {
  recordStatement(state, AUTHORITY_TOPIC, DEFAULT_POLICY);
}

/** A fictional athlete with every context input present, so authority is the only gate under test. */
function fixtureContext(today: string) {
  return assembleCoachContext({
    today, profile: { trainingDaysPerWeek: 5, allowsTwoADays: false },
    limitations: { read: "ok", active: 1 }, goals: { priorityEvents: 1, seasons: 1, unstructuredNotes: false },
    programs: [{ endsOn: addDaysISO(today, 60) }], upcoming: [], sessions: [], sessionsWithLoggedWork: new Set(),
    loggedRows: 0, rowCap: 1000, swim: { plans: 1 }, readiness: { latestDate: today },
  });
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function newCoachFixture(): CoachFixture {
  const planId = "00000000-0000-4000-8000-000000000100";
  const swims = Array.from({ length: 4 }, (_, index): CoachSwim => {
    const week = addDaysISO(prototypeStart, 7 * Math.floor(index / 2));
    return {
      id: `00000000-0000-4000-8000-${String(101 + index).padStart(12, "0")}`,
      date: addDaysISO(week, index % 2 === 0 ? 2 : 5),
      status: "scheduled", planId, planRevision: 1, workoutRevision: 1,
      range: { min: week, max: addDaysISO(week, 6) },
    };
  });
  return {
    today: "2026-11-21", revision: 0, memory: [], swims, review: null, approved: [],
    calendar: [0, 7].flatMap((offset) => [0, 1, 4, 6].map((day): TrainingCommitment => ({
      id: `hybrid-${offset + day}`, source: "primary", programId: "fixture-hybrid",
      date: addDaysISO(prototypeStart, offset + day),
      title: day === 6 ? "Rest" : "Hybrid workout", state: day === 6 ? "rest" : "scheduled",
    }))),
  };
}

function applyMove(state: CoachFixture, review: Review) {
  const { move } = review;
  const target = state.swims.find((swim) => swim.id === move.workoutId);
  if (!target || target.status !== "scheduled" || target.date <= state.today ||
      target.date !== move.previousDate || target.workoutRevision !== move.workoutRevision ||
      target.planRevision !== move.revision) {
    throw new Error("This swim changed. Run review again.");
  }
  target.date = move.date;
  target.workoutRevision++;
  for (const swim of state.swims) {
    if (swim.planId === move.planId) swim.planRevision++;
  }
  state.revision++;
  if (review.verdict === "ask") {
    state.memory = appendMemory(state.memory, {
      id: `decision-${review.id}`, kind: "decision", topic: POOL_TOPIC, source: "athlete",
      recordedAt: state.today, data: { approved: review.id },
    });
  }
  state.memory = appendMemory(state.memory, {
    id: `action-${review.id}`, kind: "action", topic: POOL_TOPIC, source: "app", recordedAt: state.today,
    data: { workoutId: move.workoutId, from: move.previousDate, to: move.date, auto: review.verdict === "auto", week: weekStart(state.today) },
  });
  review.applied = true;
  state.approved.push(review);
  state.review = null;
}

const weekStart = (day: string) => addDaysISO(day, -commitmentWeekday(day));

/**
 * Proposes the next swim move through the pipeline. Under a grant that covers it, the move is
 * made at once and recorded as automatic; otherwise it waits for approval of this exact proposal.
 */
export function previewFixtureMove(state: CoachFixture): Review | null {
  const calendar = [...state.calendar, ...state.swims.flatMap((swim): TrainingCommitment[] =>
    swim.status === "skipped" ? [] : [{
      id: swim.id, date: swim.date, programId: swim.planId, source: "swim", title: "Freestyle swim", state: swim.status,
    }])];
  const proposed = proposePoolMove(state.today, activePoolBlackout(state), state.swims, calendar);
  const target = proposed && state.swims.find((swim) => swim.id === proposed.workoutId);
  if (!proposed || !target) return state.review = null;
  const move: Move = { ...proposed, previousDate: target.date };
  const week = weekStart(state.today);
  const autoThisWeek = state.memory.filter((entry) =>
    entry.kind === "action" && (entry.data as { auto?: boolean; week?: string }).auto === true &&
    (entry.data as { week?: string }).week === week).length;
  const proposal = buildProposal({
    basis: String(state.revision), context: fixtureContext(state.today), triggers: [], protectedSlugs: [],
    policy: activePolicy(state), autoChangesThisWeek: autoThisWeek,
    candidates: [{
      id: move.workoutId, summary: `Move swim ${move.previousDate} to ${move.date}`,
      action: { kind: "move_future_swim", shiftDays: daysBetween(move.previousDate, move.date), sameWeek: true },
    }],
  });
  const verdict = proposal.items[0]!.verdict;
  if (verdict === "blocked") return state.review = null;
  const review: Review = { id: proposal.digest, basis: proposal.basis, move, proposal, verdict, applied: false };
  state.memory = appendMemory(state.memory, {
    id: `proposal-${review.id}`, kind: "proposal", topic: POOL_TOPIC, source: "coach",
    recordedAt: state.today, data: move,
  });
  if (verdict === "auto") {
    applyMove(state, review);
    return review;
  }
  return state.review = review;
}

export function approveFixtureMove(state: CoachFixture, id: string) {
  const receipt = state.approved.find((entry) => entry.id === id);
  if (receipt) return { receipt, replayed: true };
  const review = state.review;
  if (!review || review.id !== id) throw new Error("Run review and use its approval ID.");
  const result = approveProposal(review.proposal, id, String(state.revision), new Set(state.approved.map((entry) => entry.id)));
  if (result.status === "stale") throw new Error("Calendar, pool availability or permissions changed. Run review again.");
  if (result.status !== "applied") throw new Error("Nothing to approve. Run review again.");
  applyMove(state, review);
  return { receipt: review, replayed: false };
}
