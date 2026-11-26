import type { AcceptedRoadmap } from "./accepted-roadmap";

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * The accepted roadmap as the coach keeps it between runs: the whole list of revisions, so that a change told later is the next revision of the same roadmap, and what the coach
 * said of it (assumptions, tradeoffs) with it. The scripts keep the same thing in a file; the application keeps it in `coach_state.roadmap`.
 */
export type RoadmapState = { roadmap: AcceptedRoadmap; assumptions: string[]; tradeoffs: string[] };

/** What the coach works from: what the athlete has told it, the roadmap it keeps, and whether the athlete has chosen to share their training data with the model provider. */
export type CoachState = { intake: Row; roadmap: RoadmapState | null; shared: boolean };

/**
 * A roadmap read back from the database, or null when what is stored is not one: a row that is not a roadmap with at least one revision is treated as having no roadmap and
 * not as one to carry forward.
 */
export function parseRoadmapState(value: unknown): RoadmapState | null {
  if (!isRow(value) || !isRow(value["roadmap"]) || !Array.isArray(value["roadmap"]["revisions"]) || value["roadmap"]["revisions"].length === 0) return null;
  const strings = (list: unknown): string[] => (Array.isArray(list) ? list.filter((entry): entry is string => typeof entry === "string") : []);
  return { roadmap: value["roadmap"] as unknown as AcceptedRoadmap, assumptions: strings(value["assumptions"]), tradeoffs: strings(value["tradeoffs"]) };
}

/** One of the next weeks as the note shows it: what the weeks ahead now are, and what the same week held before this one. */
export type NoteWeek = { weekStart: string; kind: string; total: number; was: number | null; minutes: Record<string, number> };

/** What a finished run keeps: the note, what it was written against, and the numbers in it that the coach was not given, which are for the athlete to look at and not a verdict. */
export type StoredNote = {
  /** The athlete's own day the note is as of. */
  asOf: string;
  /** The revision the roadmap was at before this week was carried forward, and the one it is now. */
  roadmap: { from: string; to: string };
  /** What they did against the weeks the roadmap had, in words. */
  lived: string[];
  ahead: NoteWeek[];
  summary: string;
  questions: string[];
  suggestion: string | null;
  numbersNotGiven: string[];
};

export type RunStatus = "running" | "done" | "failed";
/** A run as the page reads it. */
export type CoachRunView = { id: string; forDay: string; status: RunStatus; note: StoredNote | null; costUsd: number; error: string | null; createdAt: string };

/** A stored note read back, or null when it is not one. */
export function parseStoredNote(value: unknown): StoredNote | null {
  if (!isRow(value) || typeof value["summary"] !== "string" || typeof value["asOf"] !== "string" || !Array.isArray(value["questions"]) || !Array.isArray(value["ahead"]) || !Array.isArray(value["lived"])) return null;
  return value as unknown as StoredNote;
}
