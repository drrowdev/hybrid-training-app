import { z } from "zod";
import { addDaysToYmd } from "../dates";
import type { Revision } from "./accepted-roadmap";
import type { DoneSession } from "./done-before";
import { sportLabel } from "./focus";
import { DAYS, type Day, type Modality } from "./plan-eval";
import type { PhaseIntent } from "./roadmap-candidate";
import type { LayoutSession } from "./week-layout";
import type { CatalogMovement, PartMovement } from "./session-parts";

const words = z.string().trim().min(1);
const slug = words.regex(/^[a-z0-9][a-z0-9_-]*$/);
const positive = z.number().int().positive().safe();
export const decisionModalities = ["strength", "run", "hyrox", "swim", "bike", "mobility"] as const;
export const decisionMetrics = ["minutes", "sessions", "trainingDays", "fullBodySessions", "supportMinutes", "longestMetres", "movement", "sequence"] as const;
export const strengthCoverage = [["lower body", ["squat", "hinge"]], ["a press", ["press"]], ["a pull", ["pull"]]] as const;
const repRange = z.string().regex(/^[1-9]\d*\s*[-–]\s*[1-9]\d*$/).refine((value) => {
  const [min, max] = value.split(/[-–]/).map(Number);
  return Number.isSafeInteger(max) && min! <= max!;
});
export const decisionFields = z.object({
  modality: z.enum(decisionModalities),
  metric: z.enum(decisionMetrics),
  minimum: positive,
  timing: z.enum(["weekly", "phaseEnd"]),
  why: words, expected: words, review: words,
  tradeoff: words.optional(),
  day: z.enum(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]).optional(),
  slug: slug.optional(), then: slug.optional(), sets: positive.optional(), reps: z.union([positive, repRange]).optional(), restSeconds: positive.optional(),
}).strict();
export const commitment = decisionFields.superRefine((item, ctx) => {
  const invalid = (field: keyof typeof item) => ctx.addIssue({ code: "custom", path: [field], message: "Inconsistent commitment field." });
  if (item.metric === "movement" || item.metric === "sequence") {
    if (!item.slug) invalid("slug");
    if (item.metric === "sequence" && !item.then) invalid("then");
    return;
  }
  if (item.metric === "fullBodySessions" && item.modality !== "strength") invalid("modality");
  for (const field of ["slug", "then", "sets", "reps", "restSeconds"] as const) if (item[field] !== undefined) invalid(field);
  if (item.metric === "supportMinutes") {
    if (item.modality !== "bike") invalid("modality");
    if (item.day) invalid("day");
  }
});
export const commitments = commitment.array();
export type Commitment = z.infer<typeof commitment>;

const advice = z.object({ action: z.enum(["continue", "progress", "adjust", "stop", "unknown"]), reason: words });
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const response = z.union([
  z.object({ date, basis: z.literal("stated"), rpe: z.number().min(0).max(10), source: z.enum(["watch", "tapped", "session"]) }),
  z.object({ date, basis: z.literal("measured"), distanceM: z.number().positive(), seconds: z.number().positive() }),
  z.object({ date, basis: z.literal("measured"), lift: words, reps: positive, kg: z.number().positive(), n: positive.optional() }),
]);
export type DecisionEvidence = z.infer<typeof response>;
const observation = z.object({
  weekStart: date, decision: commitment,
  logged: z.object({ status: z.enum(["fulfilled", "partial", "compromised", "unknown"]), value: z.number().nullable() }),
  evidence: response.array().optional(),
});
const nextCheck = z.object({ weekStart: date, criterion: words });
export const decisionReviews = observation.merge(advice).extend({ nextCheck: nextCheck.optional() }).array();
export type DecisionReview = z.infer<typeof decisionReviews>[number];

/** Resolve advice against the latest due week, never against a model-supplied
 * result. A missing review must not erase the check from the weekly record. */
export function readDecisionReviews(value: unknown, history: unknown, includeUnknown = false, upcoming: readonly string[] = []): DecisionReview[] {
  if (!Array.isArray(history)) return [];
  const shared = observation.extend({ ref: words });
  const latest = new Map<string, z.infer<typeof shared>>();
  for (const item of history) {
    const row = shared.safeParse(item);
    if (!row.success) continue;
    const key = JSON.stringify(row.data.decision);
    if ((latest.get(key)?.weekStart ?? "") < row.data.weekStart) latest.set(key, row.data);
  }
  const opinion = advice.extend({ ref: words, evidenceIndexes: z.number().int().nonnegative().array().max(8).optional(), nextCheck: z.unknown().optional() });
  const priority = new Map<string, number>();
  if (Array.isArray(value)) value.forEach((entry, index) => { if (typeof entry?.ref === "string") priority.set(entry.ref, index); });
  const ordered = [...latest.values()].sort((a, b) => (priority.get(a.ref) ?? Infinity) - (priority.get(b.ref) ?? Infinity));
  return ordered.flatMap<DecisionReview>(({ ref, evidence, ...source }) => {
    const rows = Array.isArray(value) ? value.filter((row) => row?.ref === ref) : [];
    const parsed = opinion.safeParse(rows.length === 1 ? rows[0] : undefined);
    if (parsed.success) {
      const { action, reason, evidenceIndexes = [] } = parsed.data;
      const selected = [...new Set(evidenceIndexes)].map((index) => evidence?.[index]);
      if (selected.every((item) => item !== undefined) && (action === "unknown" ||
        (source.logged.status !== "unknown" && source.logged.value !== null && selected.length))) {
        const next = nextCheck.safeParse(parsed.data.nextCheck);
        return [{ ...source, action, reason, ...(selected.length ? { evidence: selected } : {}),
          ...(next.success && upcoming.includes(next.data.weekStart) && next.data.weekStart > source.weekStart ? { nextCheck: next.data } : {}) }];
      }
    }
    return includeUnknown ? [{ ...source, action: "unknown", reason: source.decision.review }] : [];
  });
}

export const DECISION_GUIDANCE = `For each substantive training recommendation put a check in the affected phase's commitments array. Use {modality,metric:${decisionMetrics.join("|")},minimum:positive integer,timing:"weekly"|"phaseEnd",why,expected,review}. Match the claim: fullBodySessions requires lower body, press and pull in each session. For frequency use trainingDays (distinct days) or sessions, not minutes. supportMinutes counts cycling outside the longest ride, not frequency. For transitions use sequence with slug and then (immediately following exercise or interval slug) in one session. For movement and sequence, minimum counts matching sessions. Use supplied exercise slugs and include all known constraints: day (Mon..Sun), sets, reps (integer minimum or exact range like "6-8"), restSeconds. Never infer an unsupported dose. In why connect a dated observation or explicit assumption to the decision. In expected name the intended benefit, not just completion. In review say when (each weekly review or the phase's final week, matching timing), what comparable performance or athlete feedback to check and which measurable result would change the decision. Use a supported threshold or direction against a named baseline, never generic logged time or an invented benchmark. Include tradeoff only for a deliberate compromise. Preserve prior decisions unless deliberately replacing them. Keep distant strategy in objectives, not exact weekly promises.`;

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
      (other.sets ?? 0) >= (item.sets ?? 0) && (!item.reps || matchesReps(other.reps, item.reps, false)) &&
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
  value && /^\d+(?:\s*[-–]\s*\d+)?$/.test(value) ? Number.parseInt(value, 10) : undefined;

function matchesReps(actual: Commitment["reps"], wanted: NonNullable<Commitment["reps"]>, logged: boolean) {
  if (typeof wanted === "number") return (lower(actual) ?? 0) >= wanted;
  const [min, max] = wanted.split(/[-–]/).map(Number);
  if (logged) return typeof actual === "number" && actual >= min! && actual <= max!;
  if (typeof actual !== "string" || !repRange.safeParse(actual).success) return false;
  const [from, to] = actual.split(/[-–]/).map(Number);
  return min === from && max === to;
}

function hasMovement(session: DecisionSession, decision: Commitment): boolean | null {
  if (session.logged) {
    // Logged sets are grouped by movement. They don't prove order or rest.
    if (!session.exercises?.length || decision.then || decision.restSeconds) return null;
    const exercise = session.exercises.find((entry) => entry.slug === decision.slug);
    if (!exercise) return false;
    return exercise.sets.reduce((n, set) => n + (decision.reps && !matchesReps(set.reps, decision.reps, true) ? 0 : set.n ?? 1), 0) >= (decision.sets ?? 1);
  }
  if (!session.parts?.length) return null;
  const parts = session.parts.flatMap<PartMovement>((part) => part.kind === "circuit" ?
    part.movements.map((move) => ({ ...move, sets: part.rounds })) : [part]);
  return parts.some((part, i) => {
    if (part.slug !== decision.slug || part.role === "warmup") return false;
    if (decision.then && (parts[i + 1]?.slug !== decision.then || parts[i + 1]?.role === "warmup")) return false;
    if (decision.sets && (lower(part.sets) ?? 0) < decision.sets) return false;
    if (decision.reps && !matchesReps(part.reps, decision.reps, false)) return false;
    return !decision.restSeconds || part.restSeconds === decision.restSeconds;
  });
}

function fullBody(session: DecisionSession, catalog: readonly CatalogMovement[]) {
  const slugs = session.logged ? session.exercises?.map((exercise) => exercise.slug) :
    session.parts?.flatMap((part) => part.kind === "circuit" ? part.movements : part.kind === "movement" ? [part] : [])
      .filter((part) => part.role !== "warmup").map((part) => part.slug);
  if (!slugs?.length) return null;
  const patterns = slugs.map((key) => catalog.find((entry) => entry.slug === key)?.pattern);
  if (strengthCoverage.every(([, wanted]) => wanted.some((pattern) => patterns.includes(pattern)))) return true;
  return patterns.includes(undefined) ? null : false;
}

export function sessionCheck(decision: Commitment, weekStart: string, sessions: readonly DecisionSession[], basis: "scheduled" | "logged" | "mixed", catalog: readonly CatalogMovement[] = []) {
  const mine = sessions.filter((session) => session.modality === decision.modality && (!decision.day || session.day === decision.day));
  const total = mine.reduce((sum, session) => sum + session.minutes, 0);
  let value: number | null;
  switch (decision.metric) {
    case "minutes": value = total; break;
    case "sessions": value = mine.length; break;
    case "trainingDays": value = new Set(mine.map((entry) => entry.day)).size; break;
    case "supportMinutes": value = total - Math.max(0, ...mine.map((session) => session.minutes)); break;
    case "longestMetres": {
      value = Math.max(0, ...mine.map((session) => session.metres ?? 0));
      if (value < decision.minimum && mine.some((session) => session.metres === undefined)) value = null;
      break;
    }
    case "fullBodySessions":
    case "sequence":
    case "movement": {
      const matches = mine.map((session) => decision.metric === "fullBodySessions" ? fullBody(session, catalog) : hasMovement(session, decision));
      value = matches.filter(Boolean).length;
      if (value < decision.minimum && matches.includes(null)) value = null;
      break;
    }
  }
  if (basis === "logged" && !mine.length) value = null;
  return result(decision, weekStart, value, basis);
}

export function loggedSession(day: Day, { modality, minutes, detail }: DoneSession): DecisionSession {
  return { day, modality, minutes, logged: true, metres: detail?.cardio?.distanceM, exercises: detail?.exercises };
}

export function loggedSessions(days: readonly { day: Day; sessions: DoneSession[] }[]): DecisionSession[] {
  return days.flatMap(({ day, sessions }) => sessions.map((session) => loggedSession(day, session)));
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
  const unit = { minutes: "min", sessions, trainingDays: decision.minimum === 1 ? "day" : "days", fullBodySessions: `full-body ${sessions}`,
    longestMetres: "m", supportMinutes: "min outside the longest ride", movement: `matching ${sessions}`, sequence: `matching ${sessions}` }[decision.metric];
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
