import { z } from "zod";
import { addDaysToYmd } from "../dates";
import type { Revision } from "./accepted-roadmap";
import type { DoneSession } from "./done-before";
import { sportLabel } from "./focus";
import { DAYS, type Day, type Modality } from "./plan-eval";
import type { PhaseIntent } from "./roadmap-candidate";
import type { LayoutSession } from "./week-layout";
import type { PartMovement } from "./session-parts";

const words = z.string().trim().min(1);
const slug = words.regex(/^[a-z0-9][a-z0-9_-]*$/);
const positive = z.number().int().positive().safe();
export const decisionModalities = ["strength", "run", "hyrox", "swim", "bike", "mobility"] as const;
export const decisionMetrics = ["minutes", "sessions", "supportMinutes", "longestMetres", "movement"] as const;
export const decisionFields = z.object({
  modality: z.enum(decisionModalities),
  metric: z.enum(decisionMetrics),
  minimum: positive,
  timing: z.enum(["weekly", "phaseEnd"]),
  why: words, expected: words, review: words,
  tradeoff: words.optional(),
  day: z.enum(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]).optional(),
  slug: slug.optional(), then: slug.optional(), sets: positive.optional(), reps: positive.optional(), restSeconds: positive.optional(),
}).strict();
export const commitment = decisionFields.superRefine((item, ctx) => {
  const invalid = (field: keyof typeof item) => ctx.addIssue({ code: "custom", path: [field], message: "Inconsistent commitment field." });
  if (item.metric === "movement") {
    if (!item.slug) invalid("slug");
    return;
  }
  for (const field of ["slug", "then", "sets", "reps", "restSeconds"] as const) if (item[field] !== undefined) invalid(field);
  if (item.metric === "supportMinutes") {
    if (item.modality !== "bike") invalid("modality");
    if (item.day) invalid("day");
  }
});
export const commitments = commitment.array();
export type Commitment = z.infer<typeof commitment>;

const advice = z.object({ action: z.enum(["continue", "progress", "adjust", "stop", "unknown"]), reason: words });
const observation = z.object({
  weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), decision: commitment,
  logged: z.object({ status: z.enum(["fulfilled", "partial", "compromised", "unknown"]), value: z.number().nullable() }),
});
export const decisionReviews = observation.merge(advice).array();
export type DecisionReview = z.infer<typeof decisionReviews>[number];

/** An opinion can refer to a supplied observation, never supply its own
 * results. A week with no comparable record cannot justify progression. */
export function readDecisionReviews(value: unknown, history: unknown): DecisionReview[] {
  if (!Array.isArray(history)) return [];
  const rows = advice.extend({ ref: words }).array().safeParse(value);
  if (!rows.success) return [];
  return rows.data.flatMap(({ ref, action, reason }) => {
    const match = history.find((row) => row?.ref === ref);
    const source = observation.safeParse(match);
    if (!source.success || rows.data.filter((row) => row.ref === ref).length !== 1) return [];
    if (history.some((row) => row?.weekStart > source.data.weekStart &&
      JSON.stringify(commitment.safeParse(row?.decision).data) === JSON.stringify(source.data.decision))) return [];
    if (source.data.logged.status === "unknown" && action !== "unknown") return [];
    return [{ ...source.data, action, reason }];
  });
}

export const DECISION_GUIDANCE = `For each substantive training recommendation put a check in the affected phase's commitments array. Use {modality,metric:"minutes"|"sessions"|"supportMinutes"|"longestMetres"|"movement",minimum:positive integer,timing:"weekly"|"phaseEnd",why,expected,review}. Minimum is the intended amount, not a safety rule. supportMinutes is cycling outside the longest ride. For movement, minimum counts sessions containing the exercise; include slug from the supplied record, optionally then (next exercise or interval slug), sets, reps per set, restSeconds and day (Mon..Sun) only when supported. In why name the action and its premise. Give expected response and observable reassessment trigger in concise plain language. Include tradeoff only for a deliberate compromise, naming what yields and when to revisit it. Preserve earlier decisions unless deliberately replacing them. Never claim that weekly minutes prove frequency, exercises or results. Keep distant strategy in objectives, not exact weekly promises.`;

export function decisionsFor(phases: readonly PhaseIntent[], weekStart: string) {
  const phase = phases.find((entry) => entry.from <= weekStart && weekStart <= entry.until);
  return phase?.commitments?.filter((item) => item.timing === "weekly" || phase.until <= addDaysToYmd(weekStart, 6)) ?? [];
}

export function missingDecisions(previous: readonly PhaseIntent[], next: readonly PhaseIntent[]) {
  return previous.flatMap((phase) => (phase.commitments ?? []).filter((item) => {
    const overlaps = next.filter((other) => other.from <= phase.until && other.until >= phase.from &&
      (item.timing === "weekly" || other.until >= phase.until));
    return !overlaps.length || overlaps.some((candidate) => !candidate.commitments?.some((other) =>
      other.modality === item.modality && other.metric === item.metric &&
      other.slug === item.slug && other.then === item.then && other.day === item.day && other.minimum >= item.minimum &&
      (other.sets ?? 0) >= (item.sets ?? 0) && (other.reps ?? 0) >= (item.reps ?? 0) &&
      (!item.restSeconds || other.restSeconds === item.restSeconds) &&
      (other.timing === "weekly" || (item.timing === "phaseEnd" && candidate.until === phase.until))));
  }));
}

export type DecisionStatus = "fulfilled" | "partial" | "compromised" | "deferred" | "unknown";
export type DecisionCheck = { decision: Commitment; weekStart: string; status: DecisionStatus; value: number | null; basis: "calculated" | "scheduled" | "logged" | "mixed" };
export type DecisionSession = { day: Day; modality: Modality; minutes: number; metres?: number;
  parts?: LayoutSession["parts"]; exercises?: NonNullable<DoneSession["detail"]>["exercises"]; logged?: boolean };

function result(decision: Commitment, weekStart: string, value: number | null, basis: DecisionCheck["basis"]): DecisionCheck {
  const status = value === null ? "unknown" : value >= decision.minimum ? "fulfilled"
    : decision.tradeoff || !value ? "compromised" : "partial";
  return { decision, weekStart, value, basis, status };
}

/** A budget can establish volume or disprove a commitment, but it cannot
 * establish that an exercise, a second session or a transition was written. */
function budgetCheck(decision: Commitment, week: Pick<Revision["skeleton"]["weeks"][number], "weekStart" | "minutes" | "longRide">, swim: number | null): DecisionCheck {
  const minutes = week.minutes[decision.modality];
  let value: number | null = null;
  if (!minutes) value = 0;
  else if (decision.metric === "minutes" && !decision.day) value = minutes;
  else if (decision.metric === "supportMinutes" && week.longRide) value = minutes - week.longRide;
  else if (decision.metric === "longestMetres" && decision.modality === "swim" && !decision.day) value = swim;
  return result(decision, week.weekStart, value, "calculated");
}

export function phaseChecks(head: Revision, week: Parameters<typeof budgetCheck>[1], swim: number | null): DecisionCheck[] {
  const phase = head.intents.find((item) => item.from <= week.weekStart && item.until >= week.weekStart);
  if (!phase?.commitments) return [];
  const due = decisionsFor([phase], week.weekStart);
  return phase.commitments.map((decision) => head.facts.externalPrograms?.some((entry) => entry.modality === decision.modality)
    ? result(decision, week.weekStart, null, "calculated") : due.includes(decision) ? budgetCheck(decision, week, swim) :
    { decision, weekStart: week.weekStart, status: "deferred", value: null, basis: "calculated" });
}

const lower = (value: number | string | undefined) => typeof value === "number" ? value :
  value && /^\d+(?:[-–]\d+)?$/.test(value) ? Number.parseInt(value, 10) : undefined;

function hasMovement(session: DecisionSession, decision: Commitment): boolean | null {
  if (session.logged) {
    // Logged sets are grouped by movement. They don't prove order or rest.
    if (!session.exercises?.length || decision.then || decision.restSeconds) return null;
    const exercise = session.exercises.find((entry) => entry.slug === decision.slug);
    if (!exercise) return false;
    return exercise.sets.reduce((n, set) => n + (decision.reps && (set.reps ?? 0) < decision.reps ? 0 : set.n ?? 1), 0) >= (decision.sets ?? 1);
  }
  if (!session.parts?.length) return null;
  const parts = session.parts.flatMap<PartMovement>((part) => part.kind === "circuit" ?
    part.movements.map((move) => ({ ...move, sets: part.rounds })) : [part]);
  return parts.some((part, i) => {
    if (part.slug !== decision.slug || part.role === "warmup") return false;
    if (decision.then && parts[i + 1]?.slug !== decision.then) return false;
    if (decision.sets && (lower(part.sets) ?? 0) < decision.sets) return false;
    if (decision.reps && (lower(part.reps) ?? 0) < decision.reps) return false;
    return !decision.restSeconds || part.restSeconds === decision.restSeconds;
  });
}

export function sessionCheck(decision: Commitment, weekStart: string, sessions: readonly DecisionSession[], basis: "scheduled" | "logged" | "mixed") {
  const mine = sessions.filter((session) => session.modality === decision.modality && (!decision.day || session.day === decision.day));
  const total = mine.reduce((sum, session) => sum + session.minutes, 0);
  let value: number | null;
  switch (decision.metric) {
    case "minutes": value = total; break;
    case "sessions": value = mine.length; break;
    case "supportMinutes": value = total - Math.max(0, ...mine.map((session) => session.minutes)); break;
    case "longestMetres": {
      value = Math.max(0, ...mine.map((session) => session.metres ?? 0));
      if (value < decision.minimum && mine.some((session) => session.metres === undefined)) value = null;
      break;
    }
    case "movement": {
      const matches = mine.map((session) => hasMovement(session, decision));
      value = matches.filter(Boolean).length;
      if (value < decision.minimum && matches.includes(null)) value = null;
      break;
    }
  }
  if (basis === "logged" && !mine.length) value = null;
  return result(decision, weekStart, value, basis);
}

export function loggedSessions(days: readonly { day: Day; sessions: DoneSession[] }[]): DecisionSession[] {
  return days.flatMap(({ day, sessions }) => sessions.map(({ modality, minutes, detail }) =>
    ({ day, modality, minutes, logged: true, metres: detail?.cardio?.distanceM, exercises: detail?.exercises })));
}

export function scheduledSessions(days: Record<Day, LayoutSession[]>, swims: readonly { day: Day; metres?: number }[] = []): DecisionSession[] {
  return DAYS.flatMap((day) => {
    const pool = swims.filter((swim) => swim.day === day);
    return days[day].map((session) => ({
      day, modality: session.modality, minutes: session.minutes, parts: session.parts,
      metres: session.setBy === "swim_plan" ? pool.shift()?.metres : undefined,
    }));
  });
}

export function shortfall(check: DecisionCheck) {
  return check.status === "partial" || check.status === "compromised";
}

export function decisionWarning({ decision, value, basis }: DecisionCheck) {
  const sessions = decision.minimum === 1 ? "session" : "sessions";
  const unit = { minutes: "min", sessions, longestMetres: "m", supportMinutes: "min outside the longest ride", movement: `matching ${sessions}` }[decision.metric];
  const source = { calculated: "Planned", mixed: "Completed and scheduled", scheduled: "Scheduled", logged: "Logged" }[basis];
  const amount = value === null ? "Not enough workout detail to verify this." : `${source}: ${value} of ${decision.minimum} ${unit}.`;
  return `${sportLabel(decision.modality)}: ${decision.why} ${amount} ${decision.tradeoff ? `${decision.tradeoff} ` : ""}${decision.review}`;
}

/** Group the same issue across weeks without hiding differences in the amount. */
export function decisionWarnings(checks: DecisionCheck[]) {
  const grouped = new Map<string, Set<string>>();
  for (const check of checks) {
    const warning = decisionWarning(check);
    if (!grouped.has(warning)) grouped.set(warning, new Set());
    grouped.get(warning)!.add(check.weekStart);
  }
  return [...grouped].map(([warning, dates]) => `${[...dates].join(", ")}: ${warning}`);
}
