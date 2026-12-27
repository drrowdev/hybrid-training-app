import { z } from "zod";
import { isISODate } from "@hta/domain";
import { addDaysToYmd } from "../dates";
import type { Revision } from "./accepted-roadmap";
import type { DoneSession } from "./done-before";
import { sportLabel } from "./focus";
import { DAYS, type Day, type Modality } from "./plan-eval";
import { loadKg } from "./layout-detail";
import { MAX_SWIM_MINUTES, MINUTES, sessionMax } from "./log-bounds";
import type { PhaseIntent } from "./roadmap-candidate";
import type { LayoutSession } from "./week-layout";
import type { CatalogMovement, PartMovement } from "./session-parts";

const words = z.string().trim().min(1);
const slug = words.regex(/^[a-z0-9][a-z0-9_-]*$/);
const positive = z.number().int().positive().safe();
export const decisionModalities = ["strength", "run", "hyrox", "swim", "bike", "mobility"] as const;
export const fullBodyMetrics = ["fullBodySessions", "fullBodyDays"] as const;
export const decisionMetrics = ["minutes", "sessions", "trainingDays", ...fullBodyMetrics, "supportMinutes", "longRide", "longestMetres", "movement", "sequence"] as const;
export const isFullBody = (metric: string) => fullBodyMetrics.some((name) => name === metric);
export const isFrequency = (metric: string) => metric === "trainingDays" || metric === "sessions" || isFullBody(metric);
const calendarDay = z.string().refine(isISODate);
export const followUps = z.array(z.object({
  modality: z.enum(decisionModalities), weekStart: calendarDay, criterion: words,
}).strict());
export type FollowUp = z.infer<typeof followUps>[number];

export function followUpsFor(phases: readonly PhaseIntent[], weekStart: string) {
  return phases.flatMap((phase) => phase.followUps?.filter((item) => item.weekStart === weekStart) ?? []);
}
export const strengthCoverage = [["lower body", ["squat", "hinge"]], ["a press", ["press"]], ["a pull", ["pull"]]] as const;
const repRange = z.string().regex(/^[1-9]\d*\s*[-–]\s*[1-9]\d*$/).refine((value) => {
  const [min, max] = value.split(/[-–]/).map(Number);
  return Number.isSafeInteger(max) && min! <= max!;
});
export const decisionFields = z.object({
  modality: z.enum(decisionModalities),
  metric: z.enum([...decisionMetrics, "pause", "optional"]),
  minimum: z.number().int().nonnegative().safe(),
  from: calendarDay.optional(), until: calendarDay.optional(), slotMinutes: positive.optional(),
  timing: z.enum(["weekly", "phaseEnd"]),
  why: words, expected: words, review: words,
  tradeoff: words.optional(),
  day: z.enum(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]).optional(),
  slug: slug.optional(), then: slug.optional(), sets: positive.optional(), reps: z.union([positive, repRange]).optional(),
  restSeconds: z.number().int().nonnegative().safe().optional(),
  loadKg: z.number().finite().positive().optional(),
  setPlan: z.array(z.object({ reps: positive, loadKg: z.number().finite().positive().optional() }).strict()).min(1).optional(),
  trainingDay: positive.max(7).optional(),
}).strict();
export const commitment = decisionFields.superRefine((item, ctx) => {
  const invalid = (field: keyof typeof item) => ctx.addIssue({ code: "custom", path: [field], message: "Inconsistent commitment field." });
  const omission = item.metric === "pause" || item.metric === "optional";
  if (omission !== (item.minimum === 0)) invalid("minimum");
  if (!!item.from !== !!item.until || (item.from && item.until && item.from > item.until)) invalid("until");
  if (omission && (!item.from || item.day || item.timing !== "weekly")) invalid("from");
  if (item.slotMinutes && !isFrequency(item.metric)) invalid("slotMinutes");
  if (item.loadKg !== undefined && (item.metric !== "movement" || item.modality !== "strength")) invalid("loadKg");
  if (item.setPlan) {
    if (item.metric !== "movement" || item.modality !== "strength" || item.then) invalid("setPlan");
    if (item.sets !== undefined && item.sets !== item.setPlan.length) invalid("sets");
    if (item.reps !== undefined && !item.setPlan.every((set) => set.reps === item.reps)) invalid("reps");
    if (item.loadKg !== undefined && !item.setPlan.every((set) => set.loadKg === item.loadKg)) invalid("loadKg");
  }
  if (item.trainingDay !== undefined && (item.metric !== "movement" || item.day || item.minimum !== 1)) invalid("trainingDay");
  if ((item.metric === "trainingDays" || item.metric === "fullBodyDays") && item.minimum > (item.day ? 1 : 7)) invalid("minimum");
  if (item.metric === "movement" || item.metric === "sequence") {
    if (!item.slug) invalid("slug");
    if (item.metric === "sequence" && !item.then) invalid("then");
    return;
  }
  if (isFullBody(item.metric) && item.modality !== "strength") invalid("modality");
  for (const field of ["slug", "then", "sets", "reps", "restSeconds"] as const) {
    if (isFullBody(item.metric) && field === "sets") continue;
    if (item[field] !== undefined) invalid(field);
  }
  if (item.metric === "supportMinutes" || item.metric === "longRide") {
    if (item.modality !== "bike") invalid("modality");
    if (item.day) invalid("day");
  }
}).transform((item) => {
  // Equivalent wire summaries must compare and fingerprint as the same ordered dose.
  if (item.setPlan) {
    delete item.sets;
    delete item.reps;
    delete item.loadKg;
  }
  return item;
});
export const commitments = commitment.array();
export type Commitment = z.infer<typeof commitment>;

/** Check new prescriptions, not historical records, event demands or weekly totals. */
export function exceedsWorkoutTime(item: Commitment) {
  const minutes = item.metric === "longRide" ? item.minimum : item.slotMinutes;
  return minutes !== undefined && minutes > sessionMax(item.modality);
}

/** A weekly recommendation is a dated proposal, not an accepted workout. */
export const weeklyAdjustment = z.object({
  summary: words,
  commitments,
  followUps: followUps.min(1),
}).strict().superRefine((change, ctx) => {
  for (const { from, until, modality } of change.commitments) {
    if (!from || !until || !change.followUps.some((review) =>
      review.modality === modality && review.weekStart >= from)) {
      ctx.addIssue({ code: "custom", message: "A dated decision needs a review for that sport." });
    }
  }
});
export type WeeklyAdjustment = z.infer<typeof weeklyAdjustment>;

export function dueInWeek(item: Commitment, weekStart: string, phaseEnd: string) {
  return (!item.from || item.from <= weekStart) && (!item.until || item.until >= weekStart) &&
    (item.timing === "weekly" || (item.until ?? phaseEnd) <= addDaysToYmd(weekStart, 6));
}

export function pausedIn(phase: PhaseIntent, modality: Modality, weekStart: string) {
  return phase.commitments?.some((item) => item.metric === "pause" && item.modality === modality && dueInWeek(item, weekStart, phase.until)) ?? false;
}

const advice = z.object({ action: z.enum(["continue", "progress", "adjust", "stop", "unknown"]), reason: words });
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const sessionEvidence = z.object({ date, sessionRef: z.string().regex(/^s\d+$/).optional() });
const response = z.union([
  sessionEvidence.extend({ basis: z.literal("stated"), rpe: z.number().min(0).max(10), source: z.enum(["watch", "tapped", "session"]) }),
  sessionEvidence.extend({ basis: z.literal("measured"), distanceM: z.number().positive(), seconds: z.number().positive(), timeBasis: z.enum(["moving", "recorded"]).optional() }),
  sessionEvidence.extend({ basis: z.literal("measured"), lift: words, reps: positive.optional(), kg: z.number().nonnegative().optional(),
    metres: z.number().positive().optional(), seconds: z.number().positive().optional(), n: positive.optional() })
    .refine((set) => set.reps !== undefined || set.metres !== undefined || set.seconds !== undefined || !!set.kg),
]);
export type DecisionEvidence = z.infer<typeof response>;
const observation = z.object({
  weekStart: date, decision: commitment,
  logged: z.object({ status: z.enum(["fulfilled", "partial", "compromised", "unknown"]), value: z.number().nullable(),
    matchedWithoutRest: z.number().int().nonnegative().optional() }),
  delivery: z.enum(["coverage unknown", "none logged", "logged", "stated absence"]).optional(),
  evidence: response.array().optional(),
});
const nextCheck = z.object({ weekStart: date, criterion: words });
export const decisionReviews = observation.merge(advice).extend({ nextCheck: nextCheck.optional(), unreviewed: z.literal(true).optional() }).array();
export type DecisionReview = z.infer<typeof decisionReviews>[number];

/** Changes in dose replace an earlier week's review, not another movement or slot. */
export const decisionFamily = ({ modality, metric, timing, day, slug, then, trainingDay }: Commitment) =>
  JSON.stringify([modality, metric, timing, day, slug, then, trainingDay]);

/** Resolve advice against the latest due week, never against a model-supplied
 * result. A missing review must not erase the check from the weekly record. */
export function readDecisionReviews(value: unknown, history: unknown, includeUnknown = false, upcoming: readonly string[] = []): DecisionReview[] {
  if (!Array.isArray(history)) return [];
  const shared = observation.extend({ ref: words });
  const latest = new Map<string, { week: string; rows: Map<string, z.infer<typeof shared>> }>();
  for (const item of history) {
    const row = shared.safeParse(item);
    if (!row.success) continue;
    const key = decisionFamily(row.data.decision);
    // A new dose replaces the previous week's, but two doses can coexist.
    const current = latest.get(key);
    if (current && current.week > row.data.weekStart) continue;
    const rows = current?.week === row.data.weekStart ? current.rows : new Map<string, z.infer<typeof shared>>();
    const id = JSON.stringify(row.data.decision);
    if (!rows.has(id)) rows.set(id, row.data);
    latest.set(key, { week: row.data.weekStart, rows });
  }
  const opinion = advice.extend({ ref: words, evidenceIndexes: z.number().int().nonnegative().array().max(8).optional(), nextCheck: z.unknown().optional() });
  const priority = new Map<string, number>();
  if (Array.isArray(value)) value.forEach((entry, index) => { if (typeof entry?.ref === "string") priority.set(entry.ref, index); });
  const ordered = [...latest.values()].flatMap(({ rows }) => [...rows.values()])
    .sort((a, b) => (priority.get(a.ref) ?? Infinity) - (priority.get(b.ref) ?? Infinity));
  return ordered.flatMap<DecisionReview>(({ ref, evidence, ...source }) => {
    const rows = Array.isArray(value) ? value.filter((row) => row?.ref === ref) : [];
    const parsed = opinion.safeParse(rows.length === 1 ? rows[0] : undefined);
    if (parsed.success) {
      const { action, reason, evidenceIndexes = [] } = parsed.data;
      const selected = [...new Set(evidenceIndexes)].map((index) => evidence?.[index]);
      const observed = source.delivery === "logged" && (source.decision.metric === "optional" ||
        (source.logged.matchedWithoutRest ?? 0) > 0);
      const supported = source.logged.value !== null && source.logged.status !== "unknown";
      // An optional session can inform an adjustment without becoming a
      // fulfilled promise. A partial dose does not establish progression.
      const progress = source.logged.status === "fulfilled" && source.decision.minimum > 0 &&
        selected.some((item) => item?.basis === "measured" && (!("lift" in item) || item.reps || item.metres || item.seconds));
      if (selected.every((item) => item !== undefined) && (action === "unknown" ||
        ((supported || observed) && selected.length && (action !== "progress" || progress)))) {
        const next = nextCheck.safeParse(parsed.data.nextCheck);
        return [{ ...source, action, reason, ...(selected.length ? { evidence: selected } : {}),
          ...(next.success && upcoming.includes(next.data.weekStart) && next.data.weekStart > source.weekStart ? { nextCheck: next.data } : {}) }];
      }
    }
    return includeUnknown ? [{ ...source, action: "unknown", reason: source.decision.review, unreviewed: true }] : [];
  });
}

export const MEASURE_GUIDANCE = `Full-body work requires lower body, press and pull in each qualifying session; sets is the promised minimum working sets per session, null if unspecified. Day counts are at most seven, one with a fixed day. longRide and supportMinutes are cycling only without day; supportMinutes excludes the longest ride. A single workout (longRide or slotMinutes) fits up to ${MINUTES.max} minutes, ${MAX_SWIM_MINUTES} for swimming. This is not a weekly limit. Other metrics may specify day (Mon..Sun). Only movement and sequence use slug (required), reps (positive integer or ascending range like "6-8"), restSeconds and then (immediately following exercise or interval slug, required for sequence); their sets apply to that movement. Count matching sessions. Never invent a dose. In why connect a dated observation or explicit assumption to the decision. In expected name the intended benefit. In review give timing, comparable evidence and a measurable trigger against a named baseline. Include tradeoff only for a deliberate compromise. Preserve prior decisions unless deliberately replacing them. Keep distant strategy in objectives, not exact weekly promises.`;
export const CHECK_GUIDANCE = `Use {modality,metric:${decisionMetrics.join("|")},minimum:positive integer,timing:"weekly"|"phaseEnd",why,expected,review}. For full-body strength use fullBodyDays for distinct days or fullBodySessions for sessions. Otherwise use trainingDays or sessions. ${MEASURE_GUIDANCE}`;
export const DECISION_GUIDANCE = `For each substantive training recommendation put a check in the affected phase's commitments array. ${CHECK_GUIDANCE}`;

export function decisionsFor(phases: readonly PhaseIntent[], weekStart: string) {
  const phase = phases.find((entry) => entry.from <= weekStart && weekStart <= entry.until);
  return phase?.commitments?.filter((item) => dueInWeek(item, weekStart, phase.until)) ?? [];
}

/** A budget is still available, but skipping it cannot be a shortfall.
 * A separate commitment or fixed workout is never cancelled by this. */
export function discretionarySports(decisions: readonly Commitment[]) {
  return new Set(decisions.filter((item) => item.metric === "optional" &&
    !decisions.some((other) => other.modality === item.modality && other.metric !== "optional")).map((item) => item.modality));
}

export function optionalForWeek(phases: readonly PhaseIntent[], weekStart: string) {
  const optional = [...discretionarySports(decisionsFor(phases, weekStart))];
  return optional.length ? { optional } : {};
}

/** A time allocation is not a session count. Resolve the missing detail
 * when writing the actual week, without inferring a split from minutes. */
export function strengthDetailDue(decisions: readonly Commitment[]) {
  const work = decisions.filter((item) => item.modality === "strength" && item.minimum > 0);
  if (!work.length) return null;
  if (work.every((item) => item.metric === "minutes")) return "sessions" as const;
  return work.some((item) => isFrequency(item.metric) && !item.slotMinutes)
    ? "duration" as const : null;
}

/** A distinct day implies a session, not the other way round. Keep
 * additional qualifiers such as a fixed day or a longer slot visible. */
export function redundantFrequency(item: Commitment, due: readonly Commitment[]) {
  if (!isFrequency(item.metric) || item.slotMinutes || item.day || item.sets) return false;
  return due.some((other) => other.modality === item.modality && other.minimum >= item.minimum &&
    ((item.metric === "sessions" && (other.metric === "trainingDays" || isFullBody(other.metric))) ||
      ((item.metric === "trainingDays" || item.metric === "fullBodySessions") && other.metric === "fullBodyDays")));
}

/** A weekly floor already covers a lesser milestone due in the same week.
 * An allocation alone, or a minimum for a particular day, does not. */
export function redundantMinutes(item: Commitment, due: readonly Commitment[]) {
  return item.metric === "minutes" && !item.day && due.some((other) =>
    other.modality === item.modality && other.metric === "minutes" && !other.day && other.timing === "weekly" &&
    (other.minimum > item.minimum || (item.timing === "phaseEnd" && other.minimum === item.minimum)));
}

export function missingDecisions(previous: readonly PhaseIntent[], next: readonly PhaseIntent[]) {
  return previous.flatMap((phase) => (phase.commitments ?? []).filter((item) => {
    const from = item.from && item.from > phase.from ? item.from : phase.from;
    const until = item.until && item.until < phase.until ? item.until : phase.until;
    if (until < from) return false;
    const covers = (other: Commitment) => other.modality === item.modality && other.metric === item.metric &&
      (other.slotMinutes ?? 0) >= (item.slotMinutes ?? 0) &&
      other.slug === item.slug && other.then === item.then && other.day === item.day && other.minimum >= item.minimum &&
      other.trainingDay === item.trainingDay && (item.loadKg === undefined || other.loadKg === item.loadKg) &&
      (!item.setPlan || JSON.stringify(item.setPlan) === JSON.stringify(other.setPlan)) &&
      (other.sets ?? 0) >= (item.sets ?? 0) && (!item.reps || matchesReps(other.reps, item.reps, false)) &&
      (item.restSeconds === undefined || other.restSeconds === item.restSeconds);
    // Several dated checks can cover one weekly promise, even within a single phase.
    for (let week = from; week <= until; week = addDaysToYmd(week, 7)) {
      if (!dueInWeek(item, week, phase.until)) continue;
      const candidate = next.find((entry) => entry.from <= week && entry.until >= week);
      if (!candidate?.commitments?.some((other) => dueInWeek(other, week, candidate.until) && covers(other) &&
        (other.timing === "weekly" || (item.timing === "phaseEnd" && (other.until ?? candidate.until) === until)))) return true;
    }
    return false;
  }));
}

export type DecisionStatus = "fulfilled" | "partial" | "compromised" | "deferred" | "unknown";
export type DecisionCheck = { decision: Commitment; weekStart: string; status: DecisionStatus; value: number | null; basis: "calculated" | "scheduled" | "logged" | "mixed" };
export type DecisionSession = { day: Day; modality: Modality; minutes: number; metres?: number; swimTimeUnknown?: true;
  parts?: LayoutSession["parts"]; exercises?: NonNullable<DoneSession["detail"]>["exercises"]; unverifiedStations?: string[]; logged?: boolean };

function result(decision: Commitment, weekStart: string, value: number | null, basis: DecisionCheck["basis"]): DecisionCheck {
  const status = value === null || decision.metric === "optional" ? "unknown" :
    decision.metric === "pause" ? value === 0 ? "fulfilled" : "compromised" : value >= decision.minimum ? "fulfilled"
    : decision.tradeoff || !value ? "compromised" : "partial";
  return { decision, weekStart, value, basis, status };
}

/** A budget can establish volume or disprove a commitment, but it cannot
 * establish that an exercise, a second session or a transition was written. */
function budgetCheck(decision: Commitment, week: Pick<Revision["skeleton"]["weeks"][number], "weekStart" | "minutes" | "longRide">, swim: number | null): DecisionCheck {
  const minutes = week.minutes[decision.modality];
  let value: number | null = null;
  if (!minutes) value = 0;
  else if (decision.metric === "pause") value = minutes;
  else if (decision.metric === "longRide") value = week.longRide ?? (minutes < decision.minimum ? minutes : null);
  else if (decision.slotMinutes && minutes < decision.minimum * decision.slotMinutes) value = Math.floor(minutes / decision.slotMinutes);
  else if (decision.metric === "minutes" && !decision.day) value = minutes;
  else if (decision.metric === "supportMinutes" && week.longRide !== undefined) value = minutes - week.longRide;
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

// Match the same rep count the calendar compiles; the side qualifier stays on the prescription.
const repCount = (value: Commitment["reps"]) => typeof value === "string" ? value.replace(/\s*\/\s*(side|leg)$/, "") : value;

function matchesReps(given: Commitment["reps"], wanted: NonNullable<Commitment["reps"]>, logged: boolean) {
  const actual = repCount(given);
  if (typeof wanted === "number") return (lower(actual) ?? 0) >= wanted;
  const [min, max] = wanted.split(/[-–]/).map(Number);
  if (logged) return typeof actual === "number" && actual >= min! && actual <= max!;
  if (typeof actual !== "string" || !repRange.safeParse(actual).success) return false;
  const [from, to] = actual.split(/[-–]/).map(Number);
  return min === from && max === to;
}

type MovementWork = Pick<DecisionSession, "logged" | "exercises" | "parts" | "unverifiedStations">;

function matchesSetPlan(session: MovementWork, decision: Commitment, plan: NonNullable<Commitment["setPlan"]>): boolean | null {
  let index = 0;
  let unknown = false;
  function group(count: number, reps?: number | string, kg?: number | null, relative = false) {
    if (!Number.isSafeInteger(count) || count < 1 || index + count > plan.length) return false;
    for (let n = 0; n < count; n++) {
      const wanted = plan[index++]!;
      if (reps === undefined && session.logged) unknown = true;
      else if (Number(repCount(reps)) !== wanted.reps) return false;
      if (wanted.loadKg !== undefined) {
        if (kg == null && (session.logged || relative)) unknown = true;
        else if (kg !== wanted.loadKg) return false;
      }
    }
    return true;
  }
  if (session.logged) {
    if (!session.exercises?.length) return null;
    if (decision.restSeconds !== undefined) unknown = true;
    for (const exercise of session.exercises) {
      if (exercise.slug !== decision.slug) continue;
      for (const set of exercise.sets) if (!group(set.n ?? 1, set.reps, set.kg)) return false;
    }
  } else {
    if (!session.parts?.length) return null;
    for (const part of session.parts) {
      if (part.kind === "cardio") continue;
      const rounds = part.kind === "circuit" ? part.rounds : 1;
      for (let round = 0; round < rounds; round++) {
        for (const move of part.kind === "circuit" ? part.movements : [part]) {
          if (move.role === "warmup" || move.slug !== decision.slug) continue;
          if (decision.restSeconds !== undefined && move.restSeconds !== decision.restSeconds) return false;
          if (!group(part.kind === "circuit" ? 1 : Number(move.sets), move.reps, loadKg(move.load), !!move.load)) return false;
        }
      }
    }
  }
  return index !== plan.length ? false : unknown ? null : true;
}

export function hasMovement(session: MovementWork, decision: Commitment): boolean | null {
  if (decision.setPlan) return matchesSetPlan(session, decision, decision.setPlan);
  if (session.logged) {
    // A missing rest measurement cannot erase a known set or load shortfall.
    if (!session.exercises?.length || decision.then) return null;
    const exercise = session.exercises.find((entry) => entry.slug === decision.slug);
    const unverified = decision.slug && session.unverifiedStations?.includes(decision.slug);
    if (!exercise) return unverified ? null : false;
    const matches = exercise.sets.filter((set) => !decision.reps || matchesReps(set.reps, decision.reps, true));
    const required = decision.sets ?? 1;
    const count = matches.reduce((n, set) => n + (decision.loadKg !== undefined && set.kg !== decision.loadKg ? 0 : set.n ?? 1), 0);
    if (count >= required) return decision.restSeconds !== undefined ? null : true;
    const unknown = matches.reduce((n, set) => n + (decision.loadKg !== undefined && set.kg == null ? set.n ?? 1 : 0), 0);
    return unverified || count + unknown >= required ? null : false;
  }
  if (!session.parts?.length) return null;
  const parts = session.parts.flatMap<PartMovement>((part) => part.kind === "circuit" ?
    part.movements.map((move) => ({ ...move, sets: part.rounds })) : [part]);
  let matched = 0;
  let unknown = 0;
  for (const [i, part] of parts.entries()) {
    if (part.slug !== decision.slug || part.role === "warmup") continue;
    if (decision.then && (parts[i + 1]?.slug !== decision.then || parts[i + 1]?.role === "warmup")) continue;
    if (decision.reps && !matchesReps(part.reps, decision.reps, false)) continue;
    if (decision.restSeconds !== undefined && part.restSeconds !== decision.restSeconds) continue;
    const count = decision.sets ? lower(part.sets) ?? 0 : 1;
    const kg = loadKg(part.load);
    if (decision.loadKg === undefined || kg === decision.loadKg) matched += count;
    else if (kg === null && part.load) unknown += count;
  }
  const required = decision.sets ?? 1;
  return matched >= required ? true : matched + unknown >= required ? null : false;
}

function fullBody(session: DecisionSession, catalog: readonly CatalogMovement[], minimumSets?: number) {
  const work = session.logged ? session.exercises?.filter((exercise) => exercise.sets.length).map((exercise) => ({
    slug: exercise.slug, count: exercise.sets.reduce((n, set) => n + (set.n ?? 1), 0),
  })) : session.parts?.flatMap<PartMovement>((part) => part.kind === "circuit"
    ? part.movements.map((move) => ({ ...move, sets: part.rounds })) : part.kind === "movement" ? [part] : [])
    .filter((part) => part.role !== "warmup").map((part) => ({ slug: part.slug, count: lower(part.sets) }));
  if (!work?.length) return null;
  const patterns = work.map(({ slug }) => catalog.find((entry) => entry.slug === slug)?.pattern);
  if (minimumSets && work.reduce((sum, item) => sum + (item.count ?? 0), 0) < minimumSets) {
    return work.some((item) => item.count === undefined) ? null : false;
  }
  if (strengthCoverage.every(([, wanted]) => wanted.some((pattern) => patterns.includes(pattern)))) return true;
  return patterns.includes(undefined) ? null : false;
}

export function decisionSessions<T extends DecisionSession>(decision: Commitment, sessions: readonly T[]) {
  const sport = sessions.filter((session) => session.modality === decision.modality);
  if (decision.trainingDay) {
    const day = DAYS.filter((day) => sport.some((session) => session.day === day))[decision.trainingDay - 1];
    return sport.filter((session) => session.day === day);
  }
  return sport.filter((session) => !decision.day || session.day === decision.day);
}

export function sessionCheck(decision: Commitment, weekStart: string, sessions: readonly DecisionSession[], basis: "scheduled" | "logged" | "mixed", catalog: readonly CatalogMovement[] = []) {
  const matching = decisionSessions(decision, sessions);
  if ((decision.metric === "minutes" || decision.slotMinutes) && matching.some((session) => session.swimTimeUnknown)) {
    return result(decision, weekStart, null, basis);
  }
  const mine = matching.filter((session) =>
    !decision.slotMinutes || session.logged || session.minutes >= decision.slotMinutes);
  const total = mine.reduce((sum, session) => sum + session.minutes, 0);
  let value: number | null;
  switch (decision.metric) {
    case "pause": value = basis === "mixed" ? mine.filter((session) => !session.logged).length : mine.length; break;
    case "optional": value = null; break;
    case "longRide": value = Math.max(0, ...mine.map((session) => session.minutes)); break;
    case "minutes": value = total; break;
    case "sessions": value = mine.length; break;
    case "trainingDays": value = new Set(mine.map((entry) => entry.day)).size; break;
    case "supportMinutes": value = total - Math.max(0, ...mine.map((session) => session.minutes)); break;
    case "longestMetres": {
      value = Math.max(0, ...mine.map((session) => session.metres ?? 0));
      if (value < decision.minimum && mine.some((session) => session.metres === undefined)) value = null;
      break;
    }
    case "fullBodyDays":
    case "fullBodySessions":
    case "sequence":
    case "movement": {
      const matches = mine.map((session) => isFullBody(decision.metric) ? fullBody(session, catalog, decision.sets) : hasMovement(session, decision));
      if (decision.metric === "fullBodyDays") {
        const days = (possible: boolean) => new Set(mine.filter((_, i) => matches[i] || (possible && matches[i] === null)).map((item) => item.day)).size;
        value = days(false);
        if (value < decision.minimum && days(true) > value) value = null;
      } else {
        value = matches.filter(Boolean).length;
        if (value < decision.minimum && matches.includes(null)) value = null;
      }
      break;
    }
  }
  if (basis === "logged" && !mine.length) value = null;
  return result(decision, weekStart, value, basis);
}

export function loggedSession(day: Day, { modality, minutes, detail }: DoneSession): DecisionSession {
  return { day, modality, minutes, logged: true, metres: detail?.cardio?.distanceM, exercises: detail?.exercises,
    unverifiedStations: detail?.unverifiedStations };
}

export function loggedSessions(days: readonly { day: Day; sessions: DoneSession[] }[]): DecisionSession[] {
  return days.flatMap(({ day, sessions }) => sessions.map((session) => loggedSession(day, session)));
}

export function scheduledSessions(days: Record<Day, LayoutSession[]>, swims: readonly { day: Day; metres?: number }[] = []): DecisionSession[] {
  return DAYS.flatMap((day) => {
    const pool = swims.filter((swim) => swim.day === day);
    return days[day].map((session) => ({
      day, modality: session.modality, minutes: session.minutes, parts: session.parts,
      ...(session.swimTimeUnknown && { swimTimeUnknown: true as const }),
      metres: session.setBy === "swim_plan" ? pool.shift()?.metres ?? session.metres : undefined,
    }));
  });
}

export function shortfall(check: DecisionCheck) {
  return check.status === "partial" || check.status === "compromised";
}

function decisionUnit(decision: Commitment) {
  const sessions = decision.minimum === 1 ? "session" : "sessions";
  return { pause: "pause", optional: "optional", minutes: "min", sessions, trainingDays: decision.minimum === 1 ? "day" : "days", fullBodySessions: `full-body ${sessions}`,
    fullBodyDays: decision.minimum === 1 ? "full-body day" : "full-body days",
    longestMetres: "m", longRide: "min on the longest ride", supportMinutes: "min outside the longest ride", movement: `matching ${sessions}`, sequence: `matching ${sessions}` }[decision.metric];
}

export function decisionTarget(decision: Commitment) {
  if (decision.metric === "pause") return "No further sessions";
  if (decision.metric === "optional") return "Optional";
  const slot = decision.slotMinutes ? ` (about ${decision.slotMinutes} min${decision.minimum > 1 ? " each" : ""})` : "";
  const unit = decision.metric === "longestMetres" ? "m total in one swim workout" : decisionUnit(decision);
  return `At least ${decision.minimum} ${unit}${slot}${decision.day ? ` on ${decision.day}` : ""}`;
}

export function decisionWarning({ decision, value, basis }: DecisionCheck) {
  if (decision.metric === "pause" || decision.metric === "optional") {
    return `${sportLabel(decision.modality)}: ${decision.why} ${decision.metric === "pause" && value ? "Work conflicts with the pause. " : ""}${decision.review}`;
  }
  const unit = decisionUnit(decision);
  const source = { calculated: "Planned", mixed: "Completed and scheduled", scheduled: "Scheduled", logged: "Logged" }[basis];
  const amount = value === null ? "Not enough workout detail to verify this." : decision.slotMinutes && basis === "calculated"
    ? `The week fits at most ${value} of ${decision.minimum} ${unit} at an estimated ${decision.slotMinutes} min each.`
    : `${source}: ${value} of ${decision.minimum} ${unit}.`;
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
