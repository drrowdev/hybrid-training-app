import { addDaysToYmd } from "../dates";
import type { AcceptedRoadmap, Revision } from "./accepted-roadmap";
import type { RoadmapState } from "./coach-state";
import { weekChanges } from "./revision-reader";
import type { PhaseIntent, RoadmapCandidate, RoadmapFacts } from "./roadmap-candidate";
import { isCalendarDay } from "./tell";

/** How many of what the coach said it changed, and what it assumed, the season keeps: the latest, so that what it said before is still in front of it without the list growing for ever. */
const KEPT_SAYINGS = 30;
const latest = (earlier: readonly string[], added: readonly string[] | undefined): string[] => [...new Set([...earlier, ...(added ?? [])])].slice(-KEPT_SAYINGS);

/** The season state once a change is in: the revised roadmap, with what the coach said it changed and assumed added to what it said before. */
export const stateWith = (state: RoadmapState, roadmap: AcceptedRoadmap, candidate: RoadmapCandidate): RoadmapState => ({
  roadmap, assumptions: latest(state.assumptions, candidate.assumptions), tradeoffs: latest(state.tradeoffs, candidate.tradeoffs),
});

/** How many weeks a change moves and through which day, which is more than the weeks drawn: working the weeks out again moves the ones after them too. */
export function scopeLine(head: Revision, now: Revision): string | null {
  const moved = weekChanges(head.skeleton, now.skeleton, head.facts.start);
  const last = moved.at(-1);
  if (!last) return null;
  return `${moved.length} ${moved.length === 1 ? "week changes" : "weeks change"}, through ${addDaysToYmd(last.weekStart, 6)}.`;
}

/** What a check of the weeks says begins with its name, as `progression/acute: `; what is said of phases that are not whole does not, and is addressed to the coach. */
export const CHECK_REASON = /^[a-z_]+\/[a-z_]+: /;

/**
 * The facts a season drawn again is held to: the events and limits as the athlete has them now, and the weeks the season was worked out from, with where the athlete started from when it carries on from weeks
 * gone by. What the athlete did lately is not read again from the day's export, which differs by a week between one day and the next, so that the weeks shown are the weeks applied.
 */
export const redrawFacts = (now: RoadmapFacts, head: RoadmapFacts): RoadmapFacts => ({
  ...now,
  // The weeks the season was worked out from, with no more classes in them than the athlete has now.
  recent: now.classes === undefined ? head.recent : head.recent.map((week) => ((week.mobility ?? 0) > now.classes! ? { ...week, mobility: now.classes } : week)),
  ...(head.level ? { level: head.level } : {}),
});

/** The most of what the coach says of a change that is kept with it, and the most of each: it is short, and what is kept is what the athlete was shown. */
const MAX_SAYINGS = 6;
const MAX_SAYING_CHARS = 500;
const MAX_ID_CHARS = 80;
const MAX_OBJECTIVE_CHARS = 300;

/** What the coach said of a change as a short list of sentences: whatever is not text is left out. */
export const sayingsOf = (value: unknown): string[] =>
  (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "").slice(0, MAX_SAYINGS).map((entry) => entry.slice(0, MAX_SAYING_CHARS)) : []);

const isRow = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * The phases of a season the model wrote or that were kept, when every one of them is a phase in shape: text for what is text, days that are on the calendar, and minutes that are numbers. Whether they are a
 * season is for the checks of a revision; this is only whether they can be read at all, so that what cannot is refused before anything works on it. The id and the objective are cut to the length they are shown
 * at. Null when any is not.
 */
export function phasesOf(value: unknown): PhaseIntent[] | null {
  if (!Array.isArray(value)) return null;
  const phases: PhaseIntent[] = [];
  for (const phase of value) {
    if (!isRow(phase) || typeof phase["id"] !== "string" || typeof phase["role"] !== "string" || typeof phase["objective"] !== "string") return null;
    if (typeof phase["from"] !== "string" || !isCalendarDay(phase["from"]) || typeof phase["until"] !== "string" || !isCalendarDay(phase["until"])) return null;
    if (!isRow(phase["targets"]) || !Object.values(phase["targets"]).every((minutes) => typeof minutes === "number" && Number.isFinite(minutes))) return null;
    phases.push({ ...phase, id: phase["id"].slice(0, MAX_ID_CHARS), objective: phase["objective"].slice(0, MAX_OBJECTIVE_CHARS) } as unknown as PhaseIntent);
  }
  return phases;
}
