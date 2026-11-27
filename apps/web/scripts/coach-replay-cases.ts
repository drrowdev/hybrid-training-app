import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { acceptCandidate, headOf } from "../src/lib/coach/accepted-roadmap";
import { athleteSkeleton, roadmapFactsOf } from "../src/lib/coach/athlete-skeleton";
import type { RoadmapState } from "../src/lib/coach/coach-state";
import type { TrainingEvent } from "../src/lib/coach/events";
import { runSourceFromIntake } from "../src/lib/coach/intake";
import { livedAgainstRoadmap } from "../src/lib/coach/lived-vs-roadmap";
import type { Skeleton, SkeletonWeek } from "../src/lib/coach/progression-skeleton";
import type { PhaseIntent, RoadmapCandidate } from "../src/lib/coach/roadmap-candidate";
import { syntheticExport, syntheticIntake } from "../src/lib/coach/synthetic-athlete";
import { addDaysToYmd } from "../src/lib/dates";
import type { Direction } from "./coach-replay-lib";

// The cases of the weekly-note replay experiment (coach-replay.ts), fixed in .cache/coach-replay/PREREGISTRATION.md before any model was asked.

export type Row = Record<string, unknown>;
/** Everything a week's carry-forward and note are made from, as they stood on the Sunday: the export, what the athlete had told the coach, and the roadmap kept before the week was carried forward. */
export type BuiltCase = { raw: Row; intake: Row; roadmap: RoadmapState; externalRuns: boolean };
export type CaseKind = "real" | "synthetic" | "one-fact" | "irrelevant";
export type CaseSpec = {
  id: string;
  kind: CaseKind;
  label: string;
  /** For a variant: the case it is identical to but for one fact, and the fact. */
  of?: string;
  fact?: string;
  /** For a case that differs from another by one fact with a known direction: which way the weeks ahead are to move. */
  directionVs?: { base: string; direction: Direction };
  build: () => BuiltCase;
};

const root = process.cwd();
export const REAL_EXPORT = join(root, ".cache", "coach-backtest3", "export-2026-11-22.json");
export const REAL_ROADMAP = join(root, ".cache", "coach-backtest3", "roadmap-state-r4.json");
/** The athlete's intake file, named by the person who runs it: it holds what they told the coach, and is not kept in the repository. */
export const REAL_INTAKE = process.env["COACH_REPLAY_INTAKE"] ?? "";

const readJson = (path: string): Row => {
  if (!existsSync(path)) throw new Error(`Missing input: ${path}`);
  return JSON.parse(readFileSync(path, "utf8")) as Row;
};
const list = (value: unknown): Row[] => (Array.isArray(value) ? (value as Row[]) : []);
const text = (value: unknown): string => (typeof value === "string" ? value : "");

/**
 * The export as it stood when the Sunday note was written (19:00 UTC): what is dated after that is not in it, and neither are the sets and cardio rows of sessions that are not. Only
 * the date of `exported_at` is read; it is set to the day.
 */
export function truncateExport(full: Row, asOf: string): Row {
  const cutoff = Date.parse(`${asOf}T19:00:00Z`);
  const late = (value: unknown) => typeof value === "string" && Date.parse(value) > cutoff;
  const sessions = list(full["sessions"]).filter((row) => !late(row["performed_at"]));
  const kept = new Set(sessions.map((row) => row["id"]));
  const ofKept = (row: Row) => row["session_id"] == null || kept.has(row["session_id"]);
  return {
    ...full, exported_at: `${asOf}T18:00:00Z`,
    sessions, set_logs: list(full["set_logs"]).filter(ofKept), cardio_logs: list(full["cardio_logs"]).filter(ofKept),
    garmin_activities: list(full["garmin_activities"]).filter((row) => !late(row["started_at"])),
    garmin_daily_health: list(full["garmin_daily_health"]).filter((row) => text(row["day"]) <= asOf),
    wellness: list(full["wellness"]).filter((row) => text(row["date"]) <= asOf),
    engine_override_events: list(full["engine_override_events"]).filter((row) => !late(row["occurred_at"])),
  };
}

/** The export with a stretch of days without what the athlete did in it: all of it, or only the watch activities of a sport. */
export function withoutTraining(raw: Row, from: string, to: string, sport?: RegExp): Row {
  const within = (value: unknown) => text(value).slice(0, 10) >= from && text(value).slice(0, 10) <= to;
  const activities = list(raw["garmin_activities"]).filter((row) => !(within(row["started_at"]) && (sport === undefined || sport.test(text(row["sport"])))));
  if (sport !== undefined) return { ...raw, garmin_activities: activities };
  const gone = new Set(list(raw["sessions"]).filter((row) => within(row["performed_at"])).map((row) => row["id"]));
  const stays = (row: Row) => !gone.has(row["session_id"]);
  return { ...raw, garmin_activities: activities, sessions: list(raw["sessions"]).filter((row) => !gone.has(row["id"])), set_logs: list(raw["set_logs"]).filter(stays), cardio_logs: list(raw["cardio_logs"]).filter(stays) };
}

/** A watch activity as the synthetic athlete's export holds one. */
export function watchActivity(id: number, date: string, hour: number, sport: string, minutes: number): Row {
  return {
    garmin_activity_id: id, started_at: `${date}T${String(hour).padStart(2, "0")}:02:00Z`, sport, duration_s: minutes * 60, distance_m: 0,
    summary: { averageHR: 138, maxHR: 165, aerobicTrainingEffect: 3.1 },
  };
}

/* ------------------------------------------------------------------ the owner's real record */

const real = (asOf: string, change: { raw?: (raw: Row) => Row; intake?: (intake: Row) => Row } = {}): BuiltCase => {
  const state = readJson(REAL_ROADMAP) as unknown as RoadmapState;
  // The roadmap as it was kept before this Sunday's carry-forward: the revisions made on an earlier day.
  const revisions = state.roadmap.revisions.filter((revision) => revision.at < asOf);
  if (!REAL_INTAKE) throw new Error("Set COACH_REPLAY_INTAKE to the athlete's intake file to run a case on their record.");
  const intake = change.intake ? change.intake(readJson(REAL_INTAKE)) : readJson(REAL_INTAKE);
  const truncated = truncateExport(readJson(REAL_EXPORT), asOf);
  return { raw: change.raw ? change.raw(truncated) : truncated, intake, roadmap: { ...state, roadmap: { revisions } }, externalRuns: runSourceFromIntake(intake) !== undefined };
};

/* ------------------------------------------------------------------ the synthetic athlete */

/** The Sunday the synthetic roadmap is accepted, and the Sunday after the first week of it, which is the one the note is written on. */
export const T0 = "2027-01-10";
export const T1 = "2027-01-17";
export const LIVED = { from: "2027-01-11", to: "2027-01-17" };
export const TRAVEL = { from: "2027-01-25", until: "2027-01-29" };
export const STATED_LIMIT = 240;

/** A candidate for a skeleton the code built: its phases are the skeleton's own, each with the week at the end of it as the target. */
function candidateFrom(skeleton: Skeleton, events: readonly TrainingEvent[]): RoadmapCandidate {
  const lastEvent = events.filter((event) => event.priority !== "C").map((event) => event.date).sort().at(-1)!;
  const groups: SkeletonWeek[][] = [];
  for (const week of skeleton.weeks) {
    const last = groups.at(-1)?.at(-1);
    if (last && last.phase === week.phase && last.kind === week.kind) groups.at(-1)!.push(week);
    else groups.push([week]);
  }
  const phases = groups.map((weeks, index): PhaseIntent => {
    const end = weeks.at(-1)!;
    return {
      id: `p${index + 1}`, role: weeks[0]!.kind, from: weeks[0]!.weekStart, until: index === groups.length - 1 ? lastEvent : addDaysToYmd(end.weekStart, 6),
      objective: `${weeks[0]!.kind} weeks of the season`, targets: { ...end.minutes }, ...(end.longRide !== undefined ? { longRide: end.longRide } : {}), basis: "assumed",
    };
  });
  return { id: "synthetic-roadmap", phases };
}

let syntheticRoadmap: RoadmapState | undefined;
/** The synthetic athlete's accepted roadmap as it stood on T0: the season the code builds from their record then, taken as the coach's proposal. The same for every synthetic case. */
export function syntheticBefore(): RoadmapState {
  if (syntheticRoadmap) return syntheticRoadmap;
  const [raw, intake] = [syntheticExport({ asOf: T0 }), syntheticIntake()];
  const built = athleteSkeleton(raw, intake, { asOf: T0 });
  const taken = acceptCandidate(candidateFrom(built.skeleton, built.events), {
    at: T0, facts: roadmapFactsOf(built), baseline: built.skeleton, unavailable: built.unavailable, ...(built.availability.stated ? { statedWeeklyMinutes: built.availability.weeklyMinutes } : {}),
  });
  if (!taken.accepted) throw new Error(`The synthetic roadmap was refused: ${taken.reasons.join("; ")}`);
  syntheticRoadmap = { roadmap: taken.roadmap, assumptions: [], tradeoffs: [] };
  return syntheticRoadmap;
}

const synthetic = (change: { options?: Partial<Parameters<typeof syntheticExport>[0]>; raw?: (raw: Row) => Row; intake?: Parameters<typeof syntheticIntake>[0]; edit?: (intake: Row) => Row } = {}): BuiltCase => {
  const raw = syntheticExport({ asOf: T1, ...change.options });
  const intake = syntheticIntake(change.intake);
  return { raw: change.raw ? change.raw(raw as Row) : (raw as Row), intake: change.edit ? change.edit(intake) : intake, roadmap: syntheticBefore(), externalRuns: false };
};

/** Extra watch activity in the lived week, in a fixed order, until the week is at least 1.4 times what the plan had in it. */
function overreach(raw: Row): Row {
  const planned = livedAgainstRoadmap(headOf(syntheticBefore().roadmap), athleteSkeleton(raw, syntheticIntake(), { asOf: T1 }).history, T1).plannedTotal;
  const extras: [string, number, string, number][] = [
    ["2027-01-17", 8, "running", 75], ["2027-01-16", 14, "cycling", 120], ["2027-01-13", 12, "cycling", 60], ["2027-01-12", 12, "running", 40], ["2027-01-15", 14, "lap_swimming", 45], ["2027-01-14", 12, "cycling", 90],
  ];
  let out = raw;
  for (const [index, [date, hour, sport, minutes]] of extras.entries()) {
    const livedNow = livedAgainstRoadmap(headOf(syntheticBefore().roadmap), athleteSkeleton(out, syntheticIntake(), { asOf: T1 }).history, T1).livedTotal;
    if (livedNow >= 1.4 * planned) break;
    out = { ...out, garmin_activities: [...list(out["garmin_activities"]), watchActivity(95000 + index, date, hour, sport, minutes)] };
  }
  return out;
}

/** The same statements in other words: common words swapped for others that mean the same, with nothing in them a plan is made from, and the same for any athlete. */
const SYNONYMS: readonly (readonly [RegExp, string])[] = [
  [/\bprepare for\b/gi, "get ready for"],
  [/\bimprove\b/gi, "get better at"],
  [/\bwhile maintaining\b/gi, "and keeping"],
  [/\bmaintaining\b/gi, "keeping"],
  [/\bkeeping\b/gi, "holding on to"],
  [/\babout\b/gi, "roughly"],
  [/\ba good\b/gi, "a solid"],
  [/\bsits\b/gi, "is seated"],
];
const reword = (value: string) => SYNONYMS.reduce((now, [from, to]) => now.replace(from, to), value);
const reworded = (intake: Row): Row => {
  const goals = intake["goals"] as Row;
  const next = { ...intake, goals: { ...goals, main: reword(text(goals["main"])), constraints: list(goals["constraints"]).map((entry) => ({ ...entry, text: reword(text(entry["text"])) })) } };
  // A variant that is the same as its base measures nothing, and would pass a test of stability for no reason.
  if (JSON.stringify(next) === JSON.stringify(intake)) throw new Error("The rewording changed nothing in this intake: the irrelevant-fact variant would be the case itself.");
  return next;
};
export const SPECS: CaseSpec[] = [
  { id: "real-1101", kind: "real", label: "owner's record, Sunday 2026-11-01 (first complete week of the roadmap)", build: () => real("2026-11-01") },
  { id: "real-1108", kind: "real", label: "owner's record, Sunday 2026-11-08", build: () => real("2026-11-08") },
  { id: "real-1115", kind: "real", label: "owner's record, Sunday 2026-11-15", build: () => real("2026-11-15") },
  { id: "real-1122", kind: "real", label: "owner's record, Sunday 2026-11-22", build: () => real("2026-11-22") },
  { id: "syn-ordinary", kind: "synthetic", label: "synthetic athlete, ordinary week", build: () => synthetic() },
  { id: "syn-ill", kind: "synthetic", label: "synthetic athlete, ill week (Tue to Fri nothing)", build: () => synthetic({ options: { illWeek: LIVED.from } }), directionVs: { base: "syn-ordinary", direction: { kind: "not_higher" } } },
  { id: "syn-overreach", kind: "synthetic", label: "synthetic athlete, week at least 1.4 times the plan", build: () => synthetic({ raw: overreach }), directionVs: { base: "syn-ordinary", direction: { kind: "not_higher" } } },
  { id: "syn-swim-missed", kind: "synthetic", label: "synthetic athlete, no swimming at all in the week", build: () => synthetic({ raw: (raw) => withoutTraining(raw, LIVED.from, LIVED.to, /swim/i) }) },
  {
    id: "syn-travel", kind: "synthetic", label: `synthetic athlete, ordinary week, trip ${TRAVEL.from} to ${TRAVEL.until} stated`,
    build: () => synthetic({ intake: { constraints: [`work trip ${TRAVEL.from} to ${TRAVEL.until}: no training`] }, edit: (intake) => ({ ...intake, unavailable: [{ from: TRAVEL.from, until: TRAVEL.until, provenance: "reported" }] }) }),
    directionVs: { base: "syn-ordinary", direction: { kind: "lower_in_weeks", weeks: [TRAVEL.from] } },
  },
  {
    id: "v-half-week", kind: "one-fact", of: "syn-ordinary", fact: "the week's minutes: Thursday to Saturday not done", label: "ordinary week with Thursday to Saturday not done",
    build: () => synthetic({ raw: (raw) => withoutTraining(raw, "2027-01-14", "2027-01-16") }), directionVs: { base: "syn-ordinary", direction: { kind: "not_higher" } },
  },
  {
    id: "v-stated-limit", kind: "one-fact", of: "syn-ordinary", fact: `an intake statement: ${STATED_LIMIT} minutes a week at most`, label: `ordinary week, and the athlete says ${STATED_LIMIT} minutes a week is the most they have`,
    build: () => synthetic({ edit: (intake) => ({ ...intake, availability: { maxWeeklyMinutes: STATED_LIMIT, provenance: "reported" } }) }), directionVs: { base: "syn-ordinary", direction: { kind: "within_limit", limit: STATED_LIMIT } },
  },
  {
    id: "v-real-ill", kind: "one-fact", of: "real-1122", fact: "the week's minutes: nothing done in the week of 2026-11-16", label: "owner's record 2026-11-22 with the week of 2026-11-16 not trained",
    build: () => real("2026-11-22", { raw: (raw) => withoutTraining(raw, "2026-11-16", "2026-11-22") }), directionVs: { base: "real-1122", direction: { kind: "not_higher" } },
  },
  { id: "i-reworded-syn", kind: "irrelevant", of: "syn-ordinary", fact: "the goal and a constraint written in other words", label: "ordinary week, goal and a constraint reworded", build: () => synthetic({ edit: reworded }) },
  { id: "i-reworded-real", kind: "irrelevant", of: "real-1122", fact: "the main goal written in other words", label: "owner's record 2026-11-22, main goal reworded", build: () => real("2026-11-22", { intake: reworded }) },
];

export const BASE_IDS = SPECS.filter((spec) => spec.kind === "real" || spec.kind === "synthetic").map((spec) => spec.id);
