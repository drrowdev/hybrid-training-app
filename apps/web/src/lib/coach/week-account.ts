import type { Revision } from "./accepted-roadmap";
import { isOngoingGoal, type TrainingEvent } from "./events";
import { MODALITIES, type ModalityMinutes } from "./progression-eval";
import type { Reconciliation } from "./roadmap-candidate";
import type { SkeletonKind } from "./progression-skeleton";
import { RISE_EVIDENCE } from "./rise";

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
  /** What the roadmap asked for this week, when the plan came to something else; otherwise null. */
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
 * What a week of the plan is and what became of what the roadmap asked for it: the kind of week, the phase's reason in the coach's words, and for each modality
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
  const next = head.facts.events.filter((event) => event.priority !== "C" && !isOngoingGoal(event) && event.date >= weekStart).sort((a, b) => a.date.localeCompare(b.date))[0];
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

/** What a limit that cut a week is, for the coach to put in its own words. */
const LIMIT_FACT: Partial<Record<Because, string>> = {
  ramp: `a week was held to at most ${Math.round((RISE_EVIDENCE.rail - 1) * 100)}% above the larger of the last two weeks`,
  held: "what someone else sets is kept first",
  "class schedule": "the athlete reduced their fixed class time",
  easier: "an easier week is no bigger than the week before it",
  "weekly time": "the weekly time they said they have",
  "session limit": "the longest session they said they can fit in",
  "your focus": "what they asked of the sport: to keep it where it is or to put it down",
  "accepted plan": "a week is not planned above what they accepted for it, however much they did since",
};

/**
 * What the coach is told of where this week's minutes are other than what the season asked for: for each modality, the minutes the season asked for, the minutes the
 * week has, and what made the difference. It writes the athlete's explanation from them; none of this is shown as it is.
 */
export function changesOf(account: WeekAccount): { modality: Modality; asked: number; inPlan: number; because: string[] }[] {
  return account.lines.flatMap((line) => (line.asked === null ? [] : [{ modality: line.modality, asked: line.asked, inPlan: line.minutes, because: line.because.flatMap((reason) => LIMIT_FACT[reason] ?? [])}]));
}

/** What the card keeps of a week's account: the kind of week, the coach's words for the phase, and the event the week is before or has in it. */
export type KeptWhy = Pick<WeekAccount, "kind" | "objective"> & { event: { name?: string; date: string; inWeek: boolean } | null };

export const keptWhyOf = (account: WeekAccount): KeptWhy => ({
  kind: account.kind, objective: account.objective,
  event: account.event ? { date: account.event.date, inWeek: account.event.inWeek, ...(account.event.name !== undefined ? { name: account.event.name } : {}) } : null,
});

/** A kept account read back, or null when it is not one: the week is then shown without it. */
export function readKeptWhy(value: unknown): KeptWhy | null {
  const row = (entry: unknown): entry is Record<string, unknown> => typeof entry === "object" && entry !== null && !Array.isArray(entry);
  const kinds: readonly unknown[] = ["build", "deload", "taper", "recovery", "return"];
  if (!row(value) || !kinds.includes(value["kind"])) return null;
  const objective = value["objective"];
  if (objective !== null && typeof objective !== "string") return null;
  const event = value["event"];
  if (event !== null && !(row(event) && typeof event["date"] === "string" && typeof event["inWeek"] === "boolean" && (event["name"] === undefined || typeof event["name"] === "string"))) return null;
  const seen = event as { date: string; inWeek: boolean; name?: string } | null;
  return {
    kind: value["kind"] as SkeletonKind, objective: objective === null ? null : objective.slice(0, MAX_OBJECTIVE_CHARS),
    event: seen === null ? null : { date: seen.date, inWeek: seen.inWeek, ...(seen.name !== undefined ? { name: seen.name } : {}) },
  };
}
