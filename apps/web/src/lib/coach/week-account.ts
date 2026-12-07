import type { Revision } from "./accepted-roadmap";
import type { TrainingEvent } from "./events";
import { MODALITIES, type ModalityMinutes } from "./progression-eval";
import type { Reconciliation } from "./roadmap-candidate";
import type { SkeletonKind } from "./progression-skeleton";

type Modality = keyof ModalityMinutes;
type Because = Reconciliation["because"];

/** A change of at least this many minutes is one the plan made to what the coach asked for: `reconcileCandidate` records no smaller one. */
export const ACCOUNT_MIN_CHANGE = 10;
/** The coach's words for a phase as far as they are kept with a week. */
const MAX_OBJECTIVE_CHARS = 600;

export type AccountLine = {
  modality: Modality;
  /** Minutes in the plan for the week. */
  minutes: number;
  /** The athlete's typical week in this modality, measured over their recent weeks. */
  usual: number;
  /** Minutes in every week that someone else sets: a class, the runs of another coach. */
  setElsewhere: number;
  /** What the coach asked for this week, when the plan came to something else; otherwise null. */
  asked: number | null;
  /** Why the plan came to something else, in the order the changes were made. */
  because: Because[];
};

export type WeekAccount = {
  kind: SkeletonKind;
  race: boolean;
  /** Minutes in the plan for the week, and in the athlete's typical week. */
  total: number;
  usual: number;
  /** What the coach said the phase is for, as it said it; null when the plan is not the coach's proposal. */
  objective: string | null;
  /** What the coach kept in the phase before anything else. */
  protect: Modality[];
  /** The first event on or after the week that is not of priority C. */
  event: Pick<TrainingEvent, "date" | "priority"> & { name?: string; inWeek: boolean } | null;
  lines: AccountLine[];
};

/**
 * A kept account read back, or null when it is not one: the week is then shown without it. Stored with the proposal, so it is checked as anything read from the
 * database is.
 */
export function readWeekAccount(value: unknown): WeekAccount | null {
  const row = (entry: unknown): entry is Record<string, unknown> => typeof entry === "object" && entry !== null && !Array.isArray(entry);
  const minutes = (entry: unknown): entry is number => typeof entry === "number" && Number.isFinite(entry) && entry >= 0 && entry <= 100_000;
  const kinds: readonly unknown[] = ["build", "deload", "taper", "recovery", "return"];
  const becauses: readonly unknown[] = ["ramp", "weekly time", "held", "session limit", "riding share", "easier"];
  const modality = (entry: unknown): entry is Modality => (MODALITIES as readonly unknown[]).includes(entry);
  if (!row(value) || !kinds.includes(value["kind"]) || typeof value["race"] !== "boolean" || !minutes(value["total"]) || !minutes(value["usual"]) || !Array.isArray(value["lines"]) || !Array.isArray(value["protect"])) return null;
  const lines: AccountLine[] = [];
  for (const entry of value["lines"]) {
    if (!row(entry) || !modality(entry["modality"]) || !minutes(entry["minutes"]) || !minutes(entry["usual"]) || !minutes(entry["setElsewhere"]) || !(entry["asked"] === null || minutes(entry["asked"])) || !Array.isArray(entry["because"]) || !entry["because"].every((reason) => becauses.includes(reason))) return null;
    lines.push({ modality: entry["modality"], minutes: entry["minutes"], usual: entry["usual"], setElsewhere: entry["setElsewhere"], asked: entry["asked"] as number | null, because: entry["because"] as Because[] });
  }
  const event = value["event"];
  if (event !== null && !(row(event) && typeof event["date"] === "string" && ["A", "B", "C"].includes(String(event["priority"])) && typeof event["inWeek"] === "boolean" && (event["name"] === undefined || typeof event["name"] === "string"))) return null;
  const objective = value["objective"];
  if (objective !== null && typeof objective !== "string") return null;
  const seen = event as { date: string; priority: "A" | "B" | "C"; inWeek: boolean; name?: string } | null;
  return {
    kind: value["kind"] as SkeletonKind, race: value["race"], total: value["total"], usual: value["usual"], objective: objective === null ? null : objective.slice(0, MAX_OBJECTIVE_CHARS),
    protect: value["protect"].filter(modality), lines,
    event: seen === null ? null : { date: seen.date, priority: seen.priority, inWeek: seen.inWeek, ...(seen.name !== undefined ? { name: seen.name } : {}) },
  };
}

/**
 * What a week of the plan is and what became of what the coach asked for it: the kind of week, the phase's reason in the coach's words, and for each modality
 * the minutes, the athlete's usual, what is held, and where the plan came to something other than the proposal and why. Read from the revision as it stands;
 * nothing is worked out again. Null when the plan has no such week.
 */
export function weekAccountOf(head: Pick<Revision, "skeleton" | "intents" | "reconciled" | "facts">, weekStart: string): WeekAccount | null {
  const week = head.skeleton.weeks.find((entry) => entry.weekStart === weekStart);
  if (!week) return null;
  const held = head.facts.held ?? {};
  const intent = head.intents.find((entry) => entry.from <= weekStart && weekStart <= entry.until);
  const notes = head.reconciled.filter((entry) => entry.weekStart === weekStart && entry.of === undefined);
  const lines = MODALITIES.flatMap((modality): AccountLine[] => {
    const own = notes.filter((entry) => entry.modality === modality);
    const minutes = week.minutes[modality];
    const asked = own.length > 0 && Math.abs(own[0]!.proposed - minutes) >= ACCOUNT_MIN_CHANGE ? own[0]!.proposed : null;
    if (minutes <= 0 && asked === null && (held[modality] ?? 0) <= 0) return [];
    return [{ modality, minutes, usual: head.skeleton.baseline[modality], setElsewhere: held[modality] ?? 0, asked, because: asked === null ? [] : [...new Set(own.map((entry) => entry.because))] }];
  });
  const end = new Date(`${weekStart}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 6);
  const last = end.toISOString().slice(0, 10);
  const next = [...head.facts.events].filter((event) => event.priority !== "C" && event.date >= weekStart).sort((a, b) => a.date.localeCompare(b.date))[0];
  return {
    kind: week.kind,
    race: week.race,
    total: week.total,
    usual: head.skeleton.baseline.total,
    objective: intent?.objective === undefined ? null : intent.objective.slice(0, MAX_OBJECTIVE_CHARS),
    protect: intent?.protect ? [...intent.protect] : [],
    event: next ? { date: next.date, priority: next.priority, ...(next.name !== undefined ? { name: next.name } : {}), inWeek: next.date <= last } : null,
    lines,
  };
}
