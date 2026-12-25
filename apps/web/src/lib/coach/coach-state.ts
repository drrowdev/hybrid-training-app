import type { AcceptedRoadmap } from "./accepted-roadmap";
import { isRecordDay } from "./note-record";
import { decisionReviews, weeklyAdjustment, type WeeklyAdjustment, type DecisionReview } from "./coach-decisions";
import { racePlan, raceReview, type RacePlan, type RaceReview } from "./competition-review";

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * The accepted roadmap as the coach keeps it between runs: the whole list of revisions, so that a change told later is the next revision of the same roadmap, and what the coach
 * said of it (assumptions, tradeoffs) with it. Scripts keep this in a file; coachStore joins the archived prefix and active roadmap (ADR 0124).
 */
export type RoadmapState = { roadmap: AcceptedRoadmap; assumptions: string[]; tradeoffs: string[]; raceReviews?: RaceReview[]; racePlans?: RacePlan[] };

/** What the coach works from: what the athlete has told it, the roadmap it keeps, and whether the athlete has chosen to share their training data with the model provider. */
/** `updatedAt` is when it was last changed, as the database gave it: a change is kept only if it is still what it was read at. */
export type CoachState = { intake: Row; roadmap: RoadmapState | null; shared: boolean; updatedAt?: string; storagePending?: true };

/**
 * A roadmap read back from the database, or null when what is stored is not one: a row that is not a roadmap with at least one revision is treated as having no roadmap and
 * not as one to carry forward.
 */
export function parseRoadmapState(value: unknown): RoadmapState | null {
  if (!isRow(value) || !isRow(value["roadmap"]) || !Array.isArray(value["roadmap"]["revisions"]) || value["roadmap"]["revisions"].length === 0) return null;
  const strings = (list: unknown): string[] => (Array.isArray(list) ? list.filter((entry): entry is string => typeof entry === "string") : []);
  const reviews = raceReview.array().safeParse(value.raceReviews);
  const plans = racePlan.array().safeParse(value.racePlans);
  return { roadmap: value["roadmap"] as unknown as AcceptedRoadmap, assumptions: strings(value["assumptions"]), tradeoffs: strings(value["tradeoffs"]),
    ...(reviews.success ? { raceReviews: reviews.data } : {}), ...(plans.success ? { racePlans: plans.data } : {}) };
}

/** One of the next weeks as the note shows it: what the weeks ahead now are, and what the same week held before this one. */
export type NoteWeek = { weekStart: string; kind: string; total: number; was: number | null; minutes: Record<string, number> };

/** The latest complete week as the note shows it: what the athlete did against what the roadmap had in it, by modality. */
export type NoteLastWeek = { weekStart: string; rows: { modality: string; did: number; planned: number }[] };

/** What a finished run keeps: the note, what it was written against, and the numbers in it that the coach was not given, which are for the athlete to look at and not a verdict. */
export type StoredNote = {
  adjustmentFailed?: true;
  adjustment?: WeeklyAdjustment;
  decisionReviews?: DecisionReview[];
  blockReview?: import("./block-review").BlockReview;
  evidence?: import("./weekly-note").NoteEvidence[];
  /** The athlete's own day the note is as of. */
  asOf: string;
  /** The revision the roadmap was at before this week was carried forward, and the one it is now. */
  roadmap: { from: string; to: string };
  /** What they did against the weeks the roadmap had, in words. */
  lived: string[];
  /** The day the watch's record ended, when Garmin could not be reached for it as the note was written. Notes kept before it was added say it only in `lived`. */
  recordEnds?: string;
  /** The latest complete week, for the page to draw. Notes kept before it was added have none. */
  last?: NoteLastWeek;
  ahead: NoteWeek[];
  warnings?: string[];
  summary: string;
  questions: string[];
  suggestion: string | null;
  /** A change to the weeks ahead the coach proposed in the note, which the athlete accepts or declines from a proposal kept with it. Notes kept before it was added have none. */
  change?: string | null;
  numbersNotGiven: string[];
};

export type RunStatus = "running" | "done" | "failed";
/** A run as the page reads it. */
export type CoachRunView = { id: string; forDay: string; status: RunStatus; note: StoredNote | null; costUsd: number; error: string | null; createdAt: string };

/** A stored note read back, or null when it is not one. Parts the page draws from are checked here, so that a note written by an earlier version, or damaged, loses the part and not the page. */
export function parseStoredNote(value: unknown): StoredNote | null {
  if (!isRow(value) || typeof value["summary"] !== "string" || typeof value["asOf"] !== "string" || !Array.isArray(value["questions"]) || !Array.isArray(value["ahead"]) || !Array.isArray(value["lived"])) return null;
  const number = (entry: unknown): entry is number => typeof entry === "number" && Number.isFinite(entry);
  const last = value["last"];
  const rows = isRow(last) && Array.isArray(last["rows"]) ? last["rows"].filter((row): row is { modality: string; did: number; planned: number } => isRow(row) && typeof row["modality"] === "string" && number(row["did"]) && number(row["planned"])) : [];
  const ahead = value["ahead"].filter((week): week is NoteWeek => isRow(week) && typeof week["weekStart"] === "string" && typeof week["kind"] === "string" && number(week["total"]) && isRow(week["minutes"]));
  const questions = value["questions"].filter((question): question is string => typeof question === "string" && question.trim() !== "");
  const { last: _dropped, recordEnds, warnings, decisionReviews: reviews, adjustment, ...rest } = value;
  const proposed = weeklyAdjustment.safeParse(adjustment);
  if (proposed.success && proposed.data.summary === rest.change) rest.adjustment = proposed.data;
  const checked = decisionReviews.safeParse(reviews);
  if (checked.success) rest.decisionReviews = checked.data;
  if (Array.isArray(warnings)) rest["warnings"] = warnings.filter((line) => typeof line === "string");
  void _dropped;
  return { ...(rest as unknown as StoredNote), ahead, questions, ...(isRecordDay(recordEnds) ? { recordEnds } : {}), ...(isRow(last) && typeof last["weekStart"] === "string" && rows.length > 0 ? { last: { weekStart: last["weekStart"], rows } } : {}) };
}
