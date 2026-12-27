import {
  authoredCardioModality, authoredRange, compileAuthoredWorkout, parseAuthoredLoad,
  type AuthoredCatalogMovement, type AuthoredInterval, type AuthoredMovement, type AuthoredWorkoutPart,
} from "@hta/domain";
import { restSecondsForKind } from "../sessions/rest";
import { MAX_SETS_OR_ROUNDS, perImplementLoad, WORKOUT_CUE_CHARS } from "./layout-detail";
import type { Day, PlanSession, CoachPlan } from "./plan-eval";
import { triggeredBy, type MovementFacts, type Trigger } from "./triggers";

/** What the coach may prescribe from: the app's own movements, with what a limitation check needs. */
export type CatalogMovement = AuthoredCatalogMovement & Partial<Omit<MovementFacts, "slug" | "pattern">> & { equipment?: string; highStrainTendon?: boolean };

export type PartMovement = {
  slug: string;
  sets?: number | string;
  reps?: number | string;
  seconds?: number;
  metres?: number;
  /** "75%" of the athlete's 1RM, "80 kg", or "RIR 2". */
  load?: string;
  restSeconds?: number;
  /** A warm-up set or drill is what comes before a lift's working sets; it is written to the plan as a warm-up and not as work. */
  role?: "warmup" | "main" | "accessory" | "tendon";
  notes?: string;
};
export type PartInterval = { label: string; effort: AuthoredInterval["effort"]; seconds?: number; metres?: number };
export type CoachPart =
  | ({ kind: "movement" } & PartMovement)
  | { kind: "circuit"; name: string; rounds: number; movements: PartMovement[] }
  | { kind: "cardio"; slug: string; intensity: "z2" | "threshold" | "vo2" | "alactic"; repeats?: number; intervals: PartInterval[]; notes?: string };

/** The catalog as the model sees it: one line per movement, enough to choose and nothing about the athlete. */
export function catalogLines(catalog: readonly CatalogMovement[]): string[] {
  return catalog.map((entry) => [entry.slug, entry.pattern, entry.equipment ?? "", entry.modality ?? ""].join("|"));
}

/** Matches the way the app names a cardio machine or surface, so a part can be placed in the builder. */
export const cardioModality = authoredCardioModality;

/** What a limitation check reads of a catalog movement. */
export const movementFactsOf = (entry: CatalogMovement): MovementFacts => ({
  slug: entry.slug, pattern: entry.pattern, ...(entry.primaryRegion ? { primaryRegion: entry.primaryRegion } : {}), ...(entry.secondaryRegions ? { secondaryRegions: entry.secondaryRegions } : {}),
  ...(entry.primaryMuscles ? { primaryMuscles: entry.primaryMuscles } : {}), ...(entry.secondaryMuscles ? { secondaryMuscles: entry.secondaryMuscles } : {}),
});

/**
 * How much of a sport the athlete's limitations rule out, read from the catalog's movements of it, for a run or a ride written without a movement (as steps), whose exposure is otherwise
 * not read at all: every movement of the sport is one they said they cannot do (`ruledOut` equals `of`), some are, or none. Null when the catalog holds no movement of the sport,
 * which says nothing of the exposure.
 */
export function sportRuledOut(sport: "run" | "bike", catalog: readonly CatalogMovement[], triggers: readonly Trigger[]): { of: number; ruledOut: number; by: string } | null {
  const movements = catalog.filter((entry) => cardioModality(entry.modality) === sport);
  if (movements.length === 0) return null;
  const hits = movements.flatMap((entry) => { const hit = triggeredBy(movementFactsOf(entry), triggers); return hit ? [hit.label] : []; });
  return { of: movements.length, ruledOut: hits.length, by: hits[0] ?? "" };
}

export type PartProblem = { code: string; detail: string };

/**
 * What a cardio part asks, from its own intervals and intensity and not from what was said of the session: hard when its intensity is threshold, VO2 or alactic or any interval is hard, easy when every interval is
 * easy or recovery, and otherwise moderate. Null when the parts hold no cardio. Pure; a convention with no source, the same one a ride's "hard" is read by in the week's spacing.
 */
export function intensityOfCardioParts(parts: readonly CoachPart[]): "easy" | "moderate" | "hard" | null {
  const cardio = parts.filter((part): part is Extract<CoachPart, { kind: "cardio" }> => part.kind === "cardio");
  if (cardio.length === 0) return null;
  if (cardio.some((part) => part.intensity === "threshold" || part.intensity === "vo2" || part.intensity === "alactic" || part.intervals.some((interval) => interval.effort === "hard"))) return "hard";
  return cardio.every((part) => part.intervals.every((interval) => interval.effort === "easy" || interval.effort === "recovery")) ? "easy" : "moderate";
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const KINDS = ["movement", "circuit", "cardio"];

/** Reads the parts the model wrote. Anything that does not fit is reported, never repaired. */
export function readParts(raw: unknown): { parts: CoachPart[]; problems: PartProblem[] } {
  const problems: PartProblem[] = [];
  if (raw === undefined) return { parts: [], problems };
  if (!Array.isArray(raw)) return { parts: [], problems: [{ code: "parts_shape", detail: "parts is not a list." }] };
  const parts: CoachPart[] = [];
  raw.forEach((entry, index) => {
    if (!isRecord(entry) || typeof entry["kind"] !== "string" || !KINDS.includes(entry["kind"])) {
      problems.push({ code: "part_kind", detail: `Part ${index + 1} has no known kind.` });
      return;
    }
    parts.push(entry as unknown as CoachPart);
  });
  return { parts, problems };
}

type Conversion = { parts: AuthoredWorkoutPart[]; problems: PartProblem[]; /** The ids of the converted parts that are warm-ups: the builder has no such role, so they are built as accessory work and marked as warm-ups where the plan is written. */ warmupIds: Set<string> };

const REPS_MAX = 500;

/**
 * Turns a session's parts into what the program builder stores, using the app's own range and
 * load rules, so a plan that converts is one the app can already run and log.
 */
export function partsToAuthored(
  parts: readonly CoachPart[], catalog: readonly CatalogMovement[], newId: () => string, weekCount = 1,
): Conversion {
  const bySlug = new Map(catalog.map((entry) => [entry.slug, entry]));
  const problems: PartProblem[] = [];
  const out: AuthoredWorkoutPart[] = [];

  const movement = (part: PartMovement, circuit: boolean): AuthoredMovement | null => {
    const entry = bySlug.get(part.slug);
    if (!entry) { problems.push({ code: "unknown_slug", detail: part.slug }); return null; }
    let load: AuthoredMovement["load"] = null;
    // Program imports can come straight here without the weekly layout parser.
    const perHand = typeof part.load === "string" ? perImplementLoad(part.load) : null;
    try { load = part.load && !/^(bodyweight|body weight|bw|none)$/i.test(part.load.trim()) ? parseAuthoredLoad(perHand?.load ?? part.load) : null; }
    catch { problems.push({ code: "bad_load", detail: `${part.slug}: "${part.load}" is not a load: write "80 kg" or "RIR 2", or leave it out` }); }
    let sets: string = String(circuit ? 1 : part.sets ?? "");
    try { authoredRange(sets, MAX_SETS_OR_ROUNDS); } catch { problems.push({ code: "bad_sets", detail: `${part.slug}: ${String(part.sets)}` }); sets = "1"; }
    let dose: AuthoredMovement["dose"];
    if (typeof part.seconds === "number" && part.seconds > 0) dose = { kind: "hold", seconds: Math.round(part.seconds) };
    else if (typeof part.metres === "number" && part.metres > 0) dose = { kind: "distance", metres: part.metres };
    else {
      let reps = String(part.reps ?? "");
      try { authoredRange(reps, REPS_MAX); } catch { problems.push({ code: "bad_reps", detail: `${part.slug}: ${String(part.reps)}` }); reps = "1"; }
      dose = { kind: "reps", reps };
    }
    // The builder has no warm-up role: a warm-up is built as accessory work, with the rest a warm-up set gets.
    const kind = part.role ?? "accessory";
    return {
      id: newId(), movementId: entry.id, role: kind === "warmup" ? "accessory" : kind, sets, dose, load,
      restSeconds: Number.isInteger(part.restSeconds) && part.restSeconds! >= 0 ? part.restSeconds! : restSecondsForKind(kind),
      notes: [perHand?.cue, typeof part.notes === "string" ? part.notes : ""].filter(Boolean).join(". ").slice(0, WORKOUT_CUE_CHARS),
    };
  };

  const warmupIds = new Set<string>();
  for (const part of parts) {
    if (part.kind === "movement") {
      const converted = movement(part, false);
      if (converted) {
        const id = newId();
        out.push({ id, kind: "movement", movement: converted });
        if (part.role === "warmup") warmupIds.add(id);
      }
    } else if (part.kind === "circuit") {
      const stations = part.movements.map((station) => movement(station, true)).filter((entry): entry is AuthoredMovement => entry !== null);
      if (!Number.isInteger(part.rounds) || part.rounds < 1 || part.rounds > MAX_SETS_OR_ROUNDS) problems.push({ code: "bad_rounds", detail: part.name });
      else if (stations.length < 2) problems.push({ code: "short_circuit", detail: part.name });
      else out.push({
        id: newId(), kind: "circuit", name: part.name, rounds: part.rounds, movements: stations,
        weeks: Array.from({ length: weekCount }, () => ({ rounds: part.rounds })),
      });
    } else {
      const entry = bySlug.get(part.slug);
      if (!entry) { problems.push({ code: "unknown_slug", detail: part.slug }); continue; }
      const modality = cardioModality(entry.modality);
      if (!modality) { problems.push({ code: "not_cardio_machine", detail: part.slug }); continue; }
      const intervals: AuthoredInterval[] = [];
      for (const interval of part.intervals ?? []) {
        const target = typeof interval.seconds === "number" && interval.seconds > 0 ? { kind: "time" as const, seconds: Math.round(interval.seconds) }
          : typeof interval.metres === "number" && interval.metres > 0 ? { kind: "distance" as const, metres: interval.metres } : null;
        if (!target) { problems.push({ code: "bad_interval", detail: `${part.slug}: ${interval.label}` }); continue; }
        intervals.push({ id: newId(), label: String(interval.label).slice(0, WORKOUT_CUE_CHARS), effort: interval.effort, target });
      }
      if (intervals.length === 0) { problems.push({ code: "no_intervals", detail: part.slug }); continue; }
      out.push({
        id: newId(), kind: "cardio", movementId: entry.id, modality, intensity: part.intensity,
        repeats: Number.isInteger(part.repeats) && part.repeats! > 0 ? part.repeats! : 1, intervals,
        notes: typeof part.notes === "string" ? part.notes.slice(0, WORKOUT_CUE_CHARS) : "",
      });
    }
  }
  return { parts: out, problems, warmupIds };
}

const SET_WORK_SECONDS = 40;
const PACE_SECONDS_PER_KM: Record<string, number> = { run: 360, bike: 120, row: 240, ski: 250 };

/** Minimum prescribed clock time, not a pace or effort estimate. Optional
 * sets, default rests and the rest after the final set do not reserve time. */
export function timedWorkSeconds(parts: readonly CoachPart[]): number {
  let seconds = 0;
  let trailingRest = 0;
  const add = (move: PartMovement, sets: number) => {
    trailingRest = move.restSeconds ?? 0;
    seconds += sets * (Math.round(move.seconds ?? 0) + trailingRest);
  };
  for (const part of parts) {
    if (part.kind === "cardio") {
      trailingRest = 0;
      seconds += part.intervals.reduce((n, interval) => n + Math.round(interval.seconds ?? 0), 0) * (part.repeats ?? 1);
    } else if (part.kind === "circuit") {
      for (const move of part.movements) add(move, part.rounds);
    } else {
      add(part, authoredRange(part.sets ?? 1, MAX_SETS_OR_ROUNDS).min);
    }
  }
  return seconds - trailingRest;
}

/** A rough length, for noticing a session whose minutes and exercises do not describe the same thing. */
export function estimateMinutes(parts: readonly CoachPart[], catalog: readonly CatalogMovement[]): number {
  const bySlug = new Map(catalog.map((entry) => [entry.slug, entry]));
  const station = (part: PartMovement, sets: number): number => {
    const rest = Number.isFinite(part.restSeconds) ? part.restSeconds! : restSecondsForKind(part.role ?? "accessory");
    const work = typeof part.seconds === "number" ? part.seconds : typeof part.metres === "number" ? part.metres / 1000 * 400 : SET_WORK_SECONDS;
    return sets * (work + rest);
  };
  let seconds = 0;
  for (const part of parts) {
    if (part.kind === "movement") seconds += station(part, Number(String(part.sets ?? 1).split(/[-–]/).pop()) || 1);
    else if (part.kind === "circuit") seconds += part.rounds * part.movements.reduce((sum, entry) => sum + station(entry, 1), 0);
    else {
      const modality = cardioModality(bySlug.get(part.slug)?.modality) ?? "run";
      const once = part.intervals.reduce((sum, interval) => sum + (interval.seconds ?? (interval.metres ?? 0) / 1000 * PACE_SECONDS_PER_KM[modality]!), 0);
      seconds += once * (part.repeats ?? 1);
    }
  }
  return Math.round(seconds / 60);
}

export type PartFinding = { level: "fail" | "warn"; code: string; where: string; detail: string; /** The movement a finding is about, when it is about one. */ slug?: string };

const LOAD_BEARING: ReadonlySet<PlanSession["modality"]> = new Set(["strength", "hyrox", "run"]);
const LENGTH_LOW = 0.5;
const LENGTH_HIGH = 1.35;
export const exceedsDurationEstimate = (estimate: number, minutes: number) => estimate > minutes * LENGTH_HIGH;

function slugsOf(parts: readonly CoachPart[]): string[] {
  return parts.flatMap((part) => part.kind === "movement" ? [part.slug] : part.kind === "circuit" ? part.movements.map((entry) => entry.slug) : [part.slug]);
}

/**
 * Checks one session's parts against the catalog, the athlete's limitations and the session's own minutes. `where` says which session in every finding. The coach's choice of exercises is
 * judged here, in code, not on its say-so.
 */
export function checkSessionPartsOf(
  session: Pick<PlanSession, "modality" | "title" | "minutes" | "race" | "external"> & { parts?: unknown },
  where: string, catalog: readonly CatalogMovement[], triggers: readonly Trigger[],
): PartFinding[] {
  const findings: PartFinding[] = [];
  const bySlug = new Map(catalog.map((entry) => [entry.slug, entry]));
  let counter = 0;
  const newId = () => `part-${++counter}`;
  const add = (level: PartFinding["level"], code: string, detail: string, slug?: string) => findings.push({ level, code, where, detail, ...(slug ? { slug } : {}) });
  const read = readParts(session.parts);
  for (const problem of read.problems) add("fail", problem.code, problem.detail);
  if (read.parts.length === 0) {
    if (LOAD_BEARING.has(session.modality) && read.problems.length === 0 && !session.race && !session.external) add("warn", "parts_missing", session.title.slice(0, 80));
    return findings;
  }
  if (session.modality === "swim") add("warn", "swim_has_parts", "Swims are planned in the swimming module.");
  const converted = partsToAuthored(read.parts, catalog, newId);
  for (const problem of converted.problems) add("fail", problem.code, problem.detail);
  if (converted.problems.length === 0 && converted.parts.length > 0) {
    try { compileAuthoredWorkout({ id: where, name: session.title, weekday: 0, parts: converted.parts }, catalog); }
    catch (error) { add("fail", "cannot_compile", error instanceof Error ? error.message : "The session could not be built."); }
  }
  for (const entry of read.parts.flatMap((part) => part.kind === "movement" ? [part] : part.kind === "circuit" ? part.movements : [])) {
    if (entry.load?.includes("%")) add("fail", "percent_load", `${entry.slug}: ${entry.load}. Give the load in kilograms.`);
  }
  for (const slug of slugsOf(read.parts)) {
    const entry = bySlug.get(slug);
    if (!entry) continue;
    const hit = triggeredBy(movementFactsOf(entry), triggers);
    if (hit) add("fail", "limitation", `${slug} matches "${hit.label}".`, slug);
  }
  const estimate = estimateMinutes(read.parts, catalog);
  if (estimate < session.minutes * LENGTH_LOW || exceedsDurationEstimate(estimate, session.minutes)) {
    add("warn", "length_mismatch", `Parts add up to about ${estimate} min, the session says ${session.minutes}.`);
  }
  return findings;
}

/**
 * Checks every session's parts against the catalog, the athlete's limitations and the session's
 * own minutes. The coach's choice of exercises is judged here, in code, not on its say-so.
 */
export function checkSessionParts(plan: CoachPlan, catalog: readonly CatalogMovement[], triggers: readonly Trigger[], weekStarts?: readonly string[]): PartFinding[] {
  const findings: PartFinding[] = [];
  const weeks = plan.detailedWeeks.filter((week) => !weekStarts || weekStarts.includes(week.weekStart));
  for (const week of weeks) {
    for (const [day, sessions] of Object.entries(week.days) as [Day, PlanSession[]][]) {
      sessions.forEach((session, index) => {
        const where = `${week.weekStart} ${day}${sessions.length > 1 ? ` #${index + 1}` : ""} ${session.modality}`;
        findings.push(...checkSessionPartsOf(session, where, catalog, triggers));
      });
    }
  }
  return findings;
}
