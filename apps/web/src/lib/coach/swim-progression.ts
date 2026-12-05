import type { SwimActualResult } from "@hta/db";
import { formatSwimDistance, type SwimDecisionKind, type SwimProposalReason } from "@hta/domain";
import { swimWorkoutDefinition, type SwimHistoryRow } from "@/lib/swim/model";
import { deriveSwimWeekCandidate } from "@/lib/swim/queries";
import type { SwimPlanRow } from "@/lib/swim/storage";
import { swimWeekKey } from "./reply-store";

/** One swim of the week just ended whose effort is not known, as the card lists it. */
export type SwimEffortSwim = { date: string; distance: string };

/** A swim of the next week the module's recommendation changes. */
export type SwimProgressionChange = { date: string; before: string; after: string };

/**
 * What the weekly swim card says, as plain facts. `effort`: the week's swims have no effort, and the swimming module holds the plan as it is until it has one. `proposal`: what the module recommends for the week ahead from the week
 * just ended, with what it rests on. The rule is the module's own, and the coach adds none to it.
 */
export type SwimProgressionFacts =
  | { kind: "effort"; planId: string; week: number; weekStart: string; swims: SwimEffortSwim[] }
  | {
    kind: "proposal"; planId: string; proposalId: string; week: number; weekStart: string; nextStart: string;
    decision: SwimDecisionKind; reasons: SwimProposalReason[];
    /** What was swum of what was planned, by the athlete's own record: swims that were not missed, and the distance. */
    done: { swims: number; planned: number; plannedDistance: string; doneDistance: string };
    /** The effort given, the mean of what was given, and how many swims it was given for. Null when none was. */
    effort: { mean: number; swims: number } | null;
    /** The thresholds the module read the week with: its own defaults, kept with the recommendation. */
    rules: { easyRpe: number; highRpe: number; strongCompletion: number; capFraction: number };
    changes: SwimProgressionChange[];
  };

/** A swim whose result is to be given an effort: the module's own edit needs the swim, its session, its revision and the result as it is. */
export type SwimEffortRow = { workoutId: string; sessionId: string; revision: number; result: SwimActualResult };

export type SwimProgression = { facts: SwimProgressionFacts; planRevision: number; rows: SwimEffortRow[] };

/**
 * The week of swims the athlete is asked about, or the recommendation for the week ahead, from the swimming module's own derivation (`deriveSwimWeekCandidate`): the last week that is settled, and the next that has swims to do.
 * When the module holds the plan because no effort is known, the athlete is asked once for the week (`asked` has the weeks that were), and the recommendation is shown once there is one. Null when the module has nothing to recommend,
 * or when the effort was asked and not given: the plan then stays as it is.
 */
export function swimProgressionOf(input: { plan: SwimPlanRow; history: SwimHistoryRow[]; today: string; asked: ReadonlySet<string> }): SwimProgression | null {
  const candidate = deriveSwimWeekCandidate(input.plan, input.history, input.today);
  if (!candidate) return null;
  const weekOf = (index: number) => candidate.generated.weeks.find((week) => week.weekIndex === index)?.startDateISO ?? null;
  const weekStart = weekOf(candidate.sourceWeek);
  const nextStart = weekOf(candidate.targetWeek);
  if (!weekStart || !nextStart) return null;
  const { proposal } = candidate;
  const course = proposal.snapshot.setup.course;

  if (proposal.reasons.includes("effort_not_reported")) {
    if (input.asked.has(swimWeekKey(input.plan.id, candidate.sourceWeek))) return null;
    const rows = input.history.filter((row) => swimWorkoutDefinition(row.workout).weekIndex === candidate.sourceWeek &&
      row.result !== null && row.completedAt !== null && !row.deleted && !row.sourceGone && row.workout.session_id !== null && row.result.rpe === null);
    return {
      planRevision: input.plan.revision,
      rows: rows.map((row) => ({ workoutId: row.workout.id, sessionId: row.workout.session_id!, revision: row.workout.revision, result: row.result! })),
      facts: {
        kind: "effort", planId: input.plan.id, week: candidate.sourceWeek, weekStart,
        swims: rows.map((row) => ({ date: row.workout.scheduled_date, distance: formatSwimDistance(row.result!.lengths, row.result!.snapshot.course) })),
      },
    };
  }

  const swum = proposal.snapshot.consideredResults.filter((result) => result.completion !== "missed");
  const changes = candidate.generated.weeks.find((week) => week.weekIndex === candidate.targetWeek)!.slots.flatMap((slot): SwimProgressionChange[] => {
    const prior = input.history.find((row) => swimWorkoutDefinition(row.workout).slotId === slot.slotId);
    if (!prior || slot.kind !== "workout") return [];
    const before = formatSwimDistance(prior.workout.definition.issued.totalLengths, prior.workout.definition.issued.snapshot.course);
    const after = formatSwimDistance(slot.issued.totalLengths, slot.issued.snapshot.course);
    return before === after ? [] : [{ date: prior.workout.scheduled_date, before, after }];
  }).sort((a, b) => a.date.localeCompare(b.date));
  return {
    planRevision: input.plan.revision,
    rows: [],
    facts: {
      kind: "proposal", planId: input.plan.id, proposalId: candidate.id, week: candidate.sourceWeek, weekStart, nextStart,
      decision: proposal.decision, reasons: [...proposal.reasons],
      done: {
        swims: swum.length, planned: proposal.snapshot.consideredResults.length,
        plannedDistance: formatSwimDistance(proposal.snapshot.plannedLengths, course), doneDistance: formatSwimDistance(proposal.snapshot.actualLengths, course),
      },
      effort: proposal.snapshot.meanRpe === null ? null : { mean: proposal.snapshot.meanRpe, swims: proposal.snapshot.rpeReported },
      rules: { easyRpe: proposal.snapshot.rules.easyRpe, highRpe: proposal.snapshot.rules.highRpe, strongCompletion: proposal.snapshot.rules.strongCompletion, capFraction: proposal.snapshot.rules.capFraction },
      changes,
    },
  };
}
