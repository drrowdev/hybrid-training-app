import { createHash, randomUUID } from "node:crypto";
import { followUpOf, reportRef, type FollowUp } from "./follow-up";
import { assessmentRequest, type AssessmentRequest } from "./assessment";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Because } from "./accepted-roadmap";
import { blockOf, type Block } from "./block";
import { readKeptWhy, type KeptWhy } from "./week-account";
import { MODEL_CALL_TOPIC, roadmapColumns } from "./coach-store";
import type { RoadmapState } from "./coach-state";
import { readDoneBefore, type DoneBefore } from "./done-before";
import type { EffortModality } from "./effort-facts";
import { storedEfforts } from "./effort-ratings";
import { EFFORT_RATED_TOPIC, SAVED_TOPIC, SWIM_RECORDED_TOPIC } from "./observation-topics";
import { lastDoneOf, type LastDoneMap } from "./last-done";
import type { PreviewRecord } from "./reply-view";
import type { EventDose, RoadmapCandidate } from "./roadmap-candidate";
import type { Redraw } from "./season-redraw";
import type { SeasonProposal } from "./season-proposal";
import { weeklyAdjustment, type Commitment } from "./coach-decisions";
import { phasesOf, sayingsOf } from "./season-state";
import { restoreReasons, sharedReasons } from "./prescriptions";
import type { Tell } from "./tell";
import { parseTells } from "./tell-interpret";
import { storedEvidence, storedSeasonEvidence, type Evidence } from "./figure";
import { isSealed, readUndoPlan, sealOf, type UndoPlan } from "./undo";
import { swimAllocations, type SwimAllocation, type SwimForm, type SwimNotes, type SwimSetupFact, type StoredSwimPreview } from "./swim-choice";
import { acceptedLayoutOf, layoutOf, type WeekLayout, type WeekScheduling } from "./week-layout";
import type { WeekWritten } from "./week-write";
import { MODALITIES } from "./progression-eval";
import { readStoredLog, type WorkoutLog } from "./workout-log";
import { workoutHashOf } from "./workout-hash";

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);

/** What the athlete wrote to the coach, kept as what they said. */
export const REPLY_TOPIC = "reply";
/** What the coach made of it when it holds nothing to apply, kept as what the app recorded. */
export const READING_TOPIC = "reply-reading";
/** What the coach answered the athlete when they asked it something: the words, for the statement they answer. */
export const SAYS_TOPIC = "reply-says";
const PART_TOPIC = "reply-part";

// Migration 0171 limits each JSONB value to 16 KiB. Leave space for JSONB
// headers and keep continuation rows out of the paginated conversation.
const INLINE_BYTES = 8 * 1024;
const PART_BYTES = 12 * 1024;

type MemoryRow = { user_id: string; kind: string; source: string; topic: string; id: string; data: Row };
function memoryRows(userId: string, topic: typeof REPLY_TOPIC | typeof SAYS_TOPIC, id: string, data: Row): MemoryRow[] {
  const author = topic === REPLY_TOPIC ? { kind: "statement", source: "athlete" } : { kind: "observation", source: "app" };
  const row = { user_id: userId, ...author, topic, id, data };
  const serialized = JSON.stringify(data);
  if (Buffer.byteLength(serialized) <= INLINE_BYTES) return [row];

  const pieces: string[] = [];
  let start = 0;
  let bytes = 0;
  let offset = 0;
  for (const char of serialized) {
    const size = Buffer.byteLength(char);
    if (bytes + size > PART_BYTES) {
      pieces.push(serialized.slice(start, offset));
      start = offset;
      bytes = 0;
    }
    bytes += size;
    offset += char.length;
  }
  pieces.push(serialized.slice(start));
  const index = topic === SAYS_TOPIC ? { statementId: data.statementId } :
    { noteId: data.noteId, form: data.form, ...(data.followUp ? { followUp: true } : {}) };
  return [
    { ...row, data: { ...index, parts: pieces.length } },
    ...pieces.map((piece, part) => ({ ...row, id: randomUUID(), topic: PART_TOPIC, data: { parent: id, part, piece } })),
  ];
}

export type ProposalStatus = "pending" | "approved" | "rejected" | "stale" | "superseded";

/** A change to the season the coach proposed in a note, as it is kept: what it said, its reasons and weeks, and the proposal itself for applying. */
export type StoredSeasonProposal = {
  adjustment?: SeasonProposal["adjustment"];
  assessment?: AssessmentRequest;
  scheduleKey?: string;
  needsRefresh?: true;
  id: string; createdAt: string; status: ProposalStatus; basis: string; noteId: string; suggestion: string; because: Because; candidate: RoadmapCandidate; preview: PreviewRecord;
  replaces?: string;
};

/** The most a season proposal takes of the table's 64 KB for the items of one proposal, so that a long one is refused here and not by the database. */
const MAX_SEASON_BYTES = 60_000;

/** The coach's layout of a week as it is kept: the layout, what the conventions said of it, and the plan it was made against. */
export type StoredWeekProposal = {
  scheduling?: WeekScheduling;
  written?: WeekWritten;
  id: string; createdAt: string; status: ProposalStatus;
  /** The plan's head and the week it was laid out for: the layout holds only while the plan's first week is still this one, on this revision. */
  basis: string;
  weekStart: string;
  layout: WeekLayout;
  /** What the conventions said of the layout when it was made, each with its figures and a note that it has no source. */
  warnings: string[];
  /** Figures the layout's reasons state that were not in what the coach was given. */
  unmatched: string[];
  because: Because;
  /** What the athlete's record showed they last did of the movements the layout uses, as the coach was given it: what the page shows beside them. */
  lastDone: LastDoneMap;
  /** The layout says what each of its sessions is. A layout kept before it did is not shown to be accepted: the week is laid out again. */
  detail: boolean;
  /** What the athlete had done on the days of the week before the layout began, as the coach was given it: what the card draws on those days. */
  done?: DoneBefore;
  /** The block the week is one of: the one it begins, or the one under way that it was laid out as the next of. It is the athlete's once they accept the week. */
  block?: Block;
  /** The swimming plan this layout's swims are the plan's of, still to be accepted: accepting the week accepts it first, and it is shown with the week and not as a plan of its own. */
  swimProposalId?: string;
  /** What kind of week it is, in the coach's words for the phase, and the event it is before or has in it, as they were when the week was laid out. */
  why?: KeptWhy;
};

/** The swimming plan the coach proposes, as it is kept: what it chose, what it rests on, and the swimming module's own preview of it. The athlete's tap writes it through the module; nothing is written before. */
export type StoredSwimPlan = {
  allocationByWeek?: SwimAllocation[];
  /** The fields of the swimming module's own setup form: what the module is given again, to be previewed and saved. */
  form: SwimForm;
  start: string;
  weekdays: number[];
  sessionMinutes: number;
  weeks: number;
  goal: "technique" | "endurance";
  setup: SwimSetupFact[];
  preview: StoredSwimPreview;
  /** What the preview is, apart from the module's own ids: a plan that has become another is not the one they were shown. */
  digest: string;
  reasons: string[];
  evidence?: Evidence[];
  /** Figures in the reasons that were in neither what the coach was given nor the plan. */
  unmatched: string[];
  notes: SwimNotes;
  smaller: { plannedMetres: number; recentMetres: number } | null;
  /** The plan this one replaces: the athlete's active plan, which the module marks finished when this is accepted. It is over and was not finished, or it is still running and was written for another pool (`poolM`). `endedOn` is the day it ended or ends: it is the plan they were shown only while it still does. */
  replaces?: { endedOn: string; poolM?: number };
  /** The version of the module's course format the swims were written in: the coach's own swims, as the module keeps them. */
  generator: string;
};
/** A swimming proposal: a plan to accept, or the questions the coach asked instead because it cannot choose a plan without the answers. */
export type StoredSwimProposal = { id: string; createdAt: string; status: ProposalStatus; basis: string; ask: string[]; plan: StoredSwimPlan | null };

export type NoteAnswer = { questionId: string; text: string };
export type ReviewOrigin = { request: AssessmentRequest; words: string };
export type StoredReply = { id: string; recordedAt: string; text: string; noteId: string | null; questionId: string | null; quote: string | null; answers?: NoteAnswer[]; followUp?: FollowUp; reviewOrigin?: ReviewOrigin; /** Made with a form in the Coach view, which shows what came of it: the thread does not. */ form?: true };
export type StoredProposal = {
  id: string; statementId: string | null; createdAt: string; status: ProposalStatus; basis: string; tells: Tell[]; preview: PreviewRecord;
  priorRequest?: string;
  replaces?: string;
  /** The season the coach drew again for the events the reply changed, which applying it works out again against the season as it stands. */
  redraw?: Redraw;
};
/** What the coach kept of saving a workout, as what the app recorded. */
export { SAVED_TOPIC };
const WEEK_WRITE_TOPIC = "week-scheduling";

export type StoredNothing = { id: string; statementId: string; recordedAt: string; lines: PreviewRecord["lines"] };
/** What the coach said back to the athlete's words, in its own voice. */
export type StoredSays = { id: string; statementId: string; recordedAt: string; text: string; sections?: { label: string; text: string }[]; evidence?: Evidence[]; /** The numbers in it that are nowhere in what the coach was given. */ unmatched?: string[] };
/** What the athlete said a little while ago and what the coach asked them and answered after it. */
export type StoredEarlier = { said: string; at: string; asked: string[]; answered?: string };

/** A workout the athlete told the coach, as it is kept: what was read of it, what is not saved of it and what the checks said of it. Saved only when the athlete says so. */
export type StoredLogProposal = {
  id: string; statementId: string | null; createdAt: string; status: ProposalStatus;
  /** `log:` and the day it was done. */
  basis: string;
  /** What the workout is, apart from its title and notes: told twice, the same workout has the same hash. */
  hash: string;
  log: WorkoutLog;
  /** What they said of what is not a movement of the library, each with its figures, as it is written into the notes of the workout. */
  unmatched: string[];
  /** What is a movement of the library and has no sets, reps or minutes. */
  incomplete: string[];
  warnings: string[];
};

/** The watch activity a saved workout was taken to be, as the coach's load counts it. */
export type SavedWatch = { modality: string; startedAt: string; minutes: number };
/** What came of saving a workout: the session it is, and the watch activity it was linked to, when it was. */
export type StoredSaved = { proposalId: string; sessionId: string; watch: SavedWatch | null };

/** What the coach keeps of a watch swim the athlete recorded as a swim of the plan, or put aside. */
export { SWIM_RECORDED_TOPIC };
export const SWIM_DECLINED_TOPIC = "swim-declined";
/** How far back the swims that are settled are read: a swim is offered for no longer than that, and more besides. */
export const SWIM_MARK_DAYS = 45;
/** A watch swim that is settled: recorded as the swim of the plan it is (and the session that came of it), or put aside. */
export type StoredSwimMark = { activityId: string; outcome: "recorded" | "declined"; workoutId: string | null; sessionId: string | null; recordedAt: string };

/** What the coach keeps of the weekly effort it asked for a week of swims, so that a week is asked once. */
export const SWIM_EFFORT_ASKED_TOPIC = "swim-effort-asked";
/** How far back the weeks asked are read: a week is asked about for no longer than that, and more besides. */
export const SWIM_EFFORT_DAYS = 45;
/** The week of the swimming plan that was asked about, as the key `swimWeekKey` gives. */
export const swimWeekKey = (planId: string, week: number): string => `${planId}:${week}`;

/** A run or ride the athlete rated, or put aside (`rpe` null): the watch's activity, the day it was on where they live, and what it was. */
export type StoredEffort = { activityId: string; rpe: number | null; date: string; modality: EffortModality; minutes: number; recordedAt: string };
export { EFFORT_RATED_TOPIC };

/** What the coach keeps of a change the athlete applied, so that it can be put back, and of one they put back. */
export const UNDO_TOPIC = "coach-undo";
export const UNDONE_TOPIC = "coach-undone";
/** How to put a change back: the proposal it came of, the words it came of, and what it moved. */
export type StoredUndo = { proposalId: string; statementId: string | null; plan: UndoPlan };
/** A change the athlete put back: a workout is the session it was saved as, which is in the Trash. */
export type StoredUndone = { proposalId: string; statementId: string | null; sessionId: string | null; recordedAt: string };

/** What a reply is kept as: the words, and either what they come to or why they come to nothing. `words`: only the words, for a reply that is kept with a workout. */
export type KeptReply = {
  reviewOrigin?: ReviewOrigin;
  followUp?: FollowUp;
  text: string;
  noteId: string | null;
  questionId: string | null;
  answers?: NoteAnswer[];
  quote: string | null;
  costUsd: number;
  /** Made with a form in the Coach view and applied there. */
  form?: true;
  /** What the coach answered, when they asked it something. */
  says?: string;
  sections?: StoredSays["sections"];
  evidence?: Evidence[];
  /** The numbers in that answer that are nowhere in what the coach was given, as `numbersNotGiven` lists them. */
  saysUnmatched?: string[];
} & (
  | { reading: "proposal"; basis: string; tells: Tell[]; preview: PreviewRecord; redraw?: Redraw; priorRequest?: string; replaces?: string }
  | { reading: "nothing"; lines: PreviewRecord["lines"] }
  | { reading: "words" }
);

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value : null);

function statementOf(row: unknown): StoredReply | null {
  if (!isRow(row) || !isRow(row["data"]) || typeof row["id"] !== "string" || typeof row["recorded_at"] !== "string") return null;
  const kept = row["data"];
  const said = text(kept["text"]);
  const answers = Array.isArray(kept["answers"]) ? kept["answers"].flatMap((answer): NoteAnswer[] => isRow(answer) && typeof answer["questionId"] === "string" && typeof answer["text"] === "string" ? [{ questionId: answer["questionId"], text: answer["text"] }] : []) : [];
  const origin = isRow(kept.reviewOrigin) ? kept.reviewOrigin : null;
  const request = assessmentRequest.safeParse(origin?.request);
  const words = text(origin?.words);
  return said ? { id: row["id"], recordedAt: row["recorded_at"], text: said, noteId: text(kept["noteId"]), questionId: text(kept["questionId"]), quote: text(kept["quote"]),
    ...(words && request.success ? { reviewOrigin: { words, request: request.data } } : {}),
    ...(answers.length ? { answers } : {}), ...(kept["followUp"] ? { followUp: followUpOf(kept["followUp"], said) } : {}), ...(kept["form"] === true ? { form: true as const } : {}) } : null;
}

function lineOf(value: unknown): PreviewRecord["lines"][number] | null {
  if (!isRow(value) || typeof value.text !== "string") return null;
  if (value.tone === "warn") return { tone: "warn", text: value.text, ...(value.material === true ? { material: true as const } : {}) };
  return value.tone === "ok" || value.tone === "ask" ? { tone: value.tone, text: value.text } : null;
}
const linesOf = (value: unknown): PreviewRecord["lines"] => (Array.isArray(value) ? value.flatMap((entry) => { const line = lineOf(entry); return line ? [line] : []; }) : []);

function weekOf(value: unknown): NonNullable<PreviewRecord["ahead"]>[number] | null {
  if (!isRow(value) || typeof value["weekStart"] !== "string" || typeof value["kind"] !== "string" || typeof value["total"] !== "number" || !isRow(value["minutes"])) return null;
  const kinds = ["build", "deload", "taper", "recovery", "return"];
  if (!kinds.includes(value["kind"])) return null;
  const minutes = Object.fromEntries(Object.entries(value["minutes"]).filter(([, amount]) => typeof amount === "number" && Number.isFinite(amount)));
  return { weekStart: value["weekStart"], kind: value["kind"] as "build", total: value["total"], was: typeof value["was"] === "number" ? value["was"] : null, minutes, ...(value["outline"] === true ? { outline: true as const } : {}) };
}

/** A kept preview read back, or null when it is not one: a row that is damaged is left out of the conversation and never drawn. */
function previewOf(value: unknown): PreviewRecord | null {
  if (!isRow(value) || typeof value["title"] !== "string") return null;
  const ahead = Array.isArray(value["ahead"]) ? value["ahead"].flatMap((entry) => { const week = weekOf(entry); return week ? [week] : []; }) : [];
  const fact = isRow(value["fact"]) && typeof value["fact"]["label"] === "string" && typeof value["fact"]["value"] === "string" ? { label: value["fact"]["label"], value: value["fact"]["value"] } : null;
  const build = value["build"];
  const phases = Array.isArray(value["phases"]) ? value["phases"].flatMap((phase) => isRow(phase) && typeof phase["label"] === "string" && typeof phase["objective"] === "string" ? [{ label: phase["label"], objective: phase["objective"] }] : []) : [];
  const differences = Array.isArray(value.differences) ? value.differences.flatMap((entry) =>
    isRow(entry) && typeof entry.weekStart === "string" && Array.isArray(entry.lines) && entry.lines.every((line) => typeof line === "string")
      ? [{ weekStart: entry.weekStart, lines: entry.lines }] : []) : [];
  let completed: PreviewRecord["completed"];
  if (value.completed !== undefined) {
    if (!isRow(value.completed) || typeof value.completed.weekStart !== "string" || !isRow(value.completed.minutes)) return null;
    completed = { weekStart: value.completed.weekStart, minutes: {} };
    for (const key of MODALITIES) {
      const minutes = value.completed.minutes[key];
      if (typeof minutes !== "number" || !Number.isFinite(minutes) || minutes < 0) return null;
      completed.minutes[key] = minutes;
    }
  }
  return { title: value["title"], lines: linesOf(value["lines"]), blocked: text(value["blocked"]), ahead: ahead.length > 0 ? ahead : null, fact,
    ...(completed ? { completed } : {}),
    ...(differences.length ? { differences } : {}),
    ...(value["healthOnly"] === true ? { healthOnly: true } : {}),
    ...(isRow(build) && (build["weeklyHours"] === null || typeof build["weeklyHours"] === "number") ? { build: { weeklyHours: build["weeklyHours"], ...(typeof build["weeks"] === "number" ? { weeks: build["weeks"] } : {}) } } : {}),
    ...(phases.length > 0 ? { phases } : {}),
  };
}

const STATUSES: readonly string[] = ["pending", "approved", "rejected", "stale", "superseded"];

const becauseOf = (value: unknown): Because => (isRow(value) ? { ...(text(value["athleteSaid"]) ? { athleteSaid: text(value["athleteSaid"])! } : {}), ...(text(value["coachSuggested"]) ? { coachSuggested: text(value["coachSuggested"])! } : {}) } : {});

/** Read back the phases and complete explanations shown for approval. */
function redrawOf(value: unknown): Redraw | null {
  if (!isRow(value) || !isRow(value["candidate"])) return null;
  const kept = value["candidate"];
  const phases = phasesOf(kept["phases"]);
  if (!phases || phases.length === 0) return null;
  const evidence = storedEvidence.safeParse(kept.evidence);
  return {
    candidate: { id: text(kept["id"]) ?? "model", phases, ...(evidence.success ? { evidence: evidence.data } : {}), ...(Array.isArray(kept["doses"]) ? { doses: kept["doses"] as EventDose[] } : {}), assumptions: sayingsOf(kept["assumptions"]), tradeoffs: sayingsOf(kept["tradeoffs"]) },
    because: becauseOf(value["because"]),
    ...(text(value["digest"]) ? { digest: text(value["digest"])! } : {}),
  };
}

export function parseProposal(row: unknown): StoredProposal | null {
  if (!isRow(row) || typeof row["id"] !== "string" || typeof row["basis"] !== "string" || typeof row["created_at"] !== "string" || !STATUSES.includes(String(row["status"]))) return null;
  const item = Array.isArray(row["items"]) ? row["items"][0] : null;
  if (!isRow(item) || !Array.isArray(item["tells"])) return null;
  // The changes are read back through the interpreter's own reader, so that what is applied is always a change it would have taken.
  const read = parseTells(JSON.stringify({ changes: item["tells"] }));
  const preview = previewOf(item["preview"]);
  if ("errors" in read || read.unclear.length > 0 || read.tells.length === 0 || !preview) return null;
  const activity = read.tells[0];
  if (read.tells.length === 1 && activity?.kind === "activity-result") preview.activity = { details: activity.details, splits: activity.splits };
  const redraw = item["redraw"] === undefined ? undefined : redrawOf(item["redraw"]);
  if (redraw === null) return null;
  const priorRequest = text(item["priorRequest"]);
  const replaces = text(item["replaces"]);
  return { id: row["id"], statementId: text(item["statementId"]), createdAt: row["created_at"], status: row["status"] as ProposalStatus, basis: row["basis"], tells: read.tells, preview, ...(redraw ? { redraw } : {}), ...(priorRequest ? { priorRequest } : {}), ...(replaces ? { replaces } : {}) };
}

const digestOf = (basis: string, tells: readonly Tell[], statementId: string): string => createHash("sha256").update(JSON.stringify({ basis, tells, statementId })).digest("hex");

/** A kept season proposal read back, or null when the row is not one: it is left out and never offered. */
export function parseSeasonProposal(row: unknown): StoredSeasonProposal | null {
  if (!isRow(row) || typeof row["id"] !== "string" || typeof row["basis"] !== "string" || typeof row["created_at"] !== "string" || !STATUSES.includes(String(row["status"]))) return null;
  const item = Array.isArray(row["items"]) ? row["items"][0] : null;
  if (!isRow(item) || item["kind"] !== "season" || typeof item["noteId"] !== "string" || !isRow(item["candidate"]) || !Array.isArray(item["candidate"]["phases"]) || item["candidate"]["phases"].length === 0) return null;
  const suggestion = text(item["suggestion"]);
  const assessment = assessmentRequest.safeParse(item.assessment);
  if (item.assessment !== undefined && !assessment.success) return null;
  const adjustment = weeklyAdjustment.optional().safeParse(item.adjustment);
  if (!adjustment.success || (adjustment.data && adjustment.data.summary !== suggestion)) return null;
  const preview = previewOf(item["preview"]);
  if (!suggestion || !preview) return null;
  const candidate = item.candidate as unknown as RoadmapCandidate;
  const phases = item.reasons === undefined ? candidate.phases : phasesOf(restoreReasons(item.candidate.phases, item.reasons));
  if (!phases) return null;
  const replaces = text(item["replaces"]);
  return {
    id: row["id"], createdAt: row["created_at"], status: row["status"] as ProposalStatus, basis: row["basis"], noteId: item["noteId"], suggestion,
    ...(adjustment.data ? { adjustment: adjustment.data } : {}),
    ...(assessment.success ? { assessment: assessment.data } : {}),
    ...(typeof item.scheduleKey === "string" ? { scheduleKey: item.scheduleKey } :
      row.status === "pending" && !preview.blocked ? { needsRefresh: true as const } : {}),
    because: becauseOf(item["because"]), candidate: { ...candidate, phases }, preview, ...(replaces ? { replaces } : {}),
  };
}

// An unchanged redraw may replace a stale preview. Concurrent attempts
// to replace that same preview must still share one identity.
const seasonDigestOf = (basis: string, noteId: string, candidate: RoadmapCandidate, replaces?: string): string =>
  createHash("sha256").update(JSON.stringify({ basis, noteId, phases: candidate.phases, replaces })).digest("hex");

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "") : []);

/** A kept layout of a week read back, or null when the row is not one: it is left out and never offered. */
export function parseWeekProposal(row: unknown): StoredWeekProposal | null {
  if (!isRow(row) || typeof row["id"] !== "string" || typeof row["basis"] !== "string" || typeof row["created_at"] !== "string" || !STATUSES.includes(String(row["status"]))) return null;
  const item = Array.isArray(row["items"]) ? row["items"][0] : null;
  if (!isRow(item) || item["kind"] !== "week" || typeof item["weekStart"] !== "string") return null;
  const layout = layoutOf(item["layout"]);
  if (!layout || layout.weekStart !== item["weekStart"]) return null;
  const done = readDoneBefore(item["done"]);
  const block = blockOf(item["block"]);
  const why = readKeptWhy(item["why"]);
  return {
    id: row["id"], createdAt: row["created_at"], status: row["status"] as ProposalStatus, basis: row["basis"], weekStart: layout.weekStart, layout,
    warnings: strings(item["warnings"]), unmatched: strings(item["unmatched"]), because: becauseOf(item["because"]),
    lastDone: lastDoneOf(item["lastDone"]), detail: item["detail"] === true, ...(done ? { done } : {}), ...(block ? { block } : {}), ...(why ? { why } : {}),
    ...(typeof item["swimProposalId"] === "string" ? { swimProposalId: item["swimProposalId"] } : {}),
  };
}

/**
 * A layout's digest says what it is made for and what has become of the layouts before it, and not what it says: a second request for the same week on the same plan, made at the same time or a moment later, is the same proposal
 * and meets the table's one row to a digest, while a week laid out again after the athlete declined it, or after a layout went stale, has those rows among what has become of it and is a proposal of its own.
 */
const weekDigestOf = (basis: string, weekStart: string, finished: readonly string[]): string => createHash("sha256").update(JSON.stringify({ kind: "week", basis, weekStart, finished: [...finished].sort() })).digest("hex");

/**
 * An accepted week or swimming plan that the athlete put back is read as superseded: it no longer stands for what it was accepted for, so the next layout, the next note and the page do not take it as the athlete's, and the card made from it
 * in its place does. The proposal itself is final, as every decided proposal is, and is not changed.
 */
async function putBackOf<T extends { id: string; status: ProposalStatus }>(store: { undone(since: string, limit: number): Promise<StoredUndone[]> }, proposals: T[], only?: readonly ProposalStatus[]): Promise<T[]> {
  if (!proposals.some((proposal) => proposal.status === "approved")) return proposals;
  const gone = new Set((await store.undone("1970-01-01T00:00:00Z", 200)).map((entry) => entry.proposalId));
  const read = proposals.map((proposal): T => (proposal.status === "approved" && gone.has(proposal.id) ? { ...proposal, status: "superseded" } : proposal));
  return only ? read.filter((proposal) => only.includes(proposal.status)) : read;
}

/** A kept swimming proposal read back, or null when the row is not one: it is left out and never offered. */
export function parseSwimProposal(row: unknown): StoredSwimProposal | null {
  if (!isRow(row) || typeof row["id"] !== "string" || typeof row["basis"] !== "string" || typeof row["created_at"] !== "string" || !STATUSES.includes(String(row["status"]))) return null;
  const item = Array.isArray(row["items"]) ? row["items"][0] : null;
  if (!isRow(item) || item["kind"] !== "swim") return null;
  const base = { id: row["id"], createdAt: row["created_at"], status: row["status"] as ProposalStatus, basis: row["basis"] };
  const ask = strings(item["ask"]);
  if (ask.length > 0) return { ...base, ask, plan: null };
  const plan = item["plan"];
  if (!isRow(plan) || !isRow(plan["form"]) || typeof plan["start"] !== "string" || typeof plan["digest"] !== "string" || typeof plan["generator"] !== "string" || !isRow(plan["preview"]) || !Array.isArray(plan["preview"]["weeks"])) return null;
  const weekdays = Array.isArray(plan["weekdays"]) ? plan["weekdays"].filter((day): day is number => typeof day === "number") : [];
  if (weekdays.length === 0 || typeof plan["sessionMinutes"] !== "number" || typeof plan["weeks"] !== "number" || (plan["goal"] !== "technique" && plan["goal"] !== "endurance")) return null;
  const smaller = isRow(plan["smaller"]) && typeof plan["smaller"]["plannedMetres"] === "number" && typeof plan["smaller"]["recentMetres"] === "number" ? { plannedMetres: plan["smaller"]["plannedMetres"], recentMetres: plan["smaller"]["recentMetres"] } : null;
  const notes = isRow(plan["notes"]) ? plan["notes"] : {};
  const firstWeek = isRow(notes["firstWeek"]) && typeof notes["firstWeek"]["metres"] === "number" && typeof notes["firstWeek"]["recentMetres"] === "number" ? { metres: notes["firstWeek"]["metres"], recentMetres: notes["firstWeek"]["recentMetres"] } : null;
  const roadmapSwimTargetShortfalls = Array.isArray(notes["roadmapSwimTargetShortfalls"]) ? notes["roadmapSwimTargetShortfalls"].flatMap((entry) =>
    isRow(entry) && typeof entry["weekStart"] === "string" && typeof entry["targetMetres"] === "number" && typeof entry["proposedMetres"] === "number"
      ? [{ weekStart: entry["weekStart"], targetMetres: entry["targetMetres"], proposedMetres: entry["proposedMetres"] }]
      : [],
  ) : [];
  const evidence = storedEvidence.safeParse(plan.evidence);
  const allocation = swimAllocations.safeParse(plan.allocationByWeek);
  return {
    ...base, ask: [],
    plan: {
      ...(evidence.success ? { evidence: evidence.data } : {}),
      ...(allocation.success && allocation.data.length === plan.weeks && { allocationByWeek: allocation.data }),
      form: plan["form"] as SwimForm, start: plan["start"], weekdays, sessionMinutes: plan["sessionMinutes"], weeks: plan["weeks"], goal: plan["goal"],
      setup: Array.isArray(plan["setup"]) ? (plan["setup"] as SwimSetupFact[]) : [], preview: plan["preview"] as unknown as StoredSwimPreview, digest: plan["digest"],
      reasons: strings(plan["reasons"]), unmatched: strings(plan["unmatched"]), notes: { absentDates: strings(notes["absentDates"]), firstWeek, roadmapSwimTargetShortfalls, repeats: notes["repeats"] === true }, smaller, generator: plan["generator"],
      ...(isRow(plan["replaces"]) && typeof plan["replaces"]["endedOn"] === "string" ? { replaces: { endedOn: plan["replaces"]["endedOn"], ...(typeof plan["replaces"]["poolM"] === "number" ? { poolM: plan["replaces"]["poolM"] } : {}) } } : {}),
    },
  };
}

/** A swimming proposal's digest says what it is made for and what has become of the ones before it: the same request made twice meets the table's one row to a digest, and one made after the athlete answered or declined is a proposal of its own. */
const swimDigestOf = (basis: string, finished: readonly string[]): string => createHash("sha256").update(JSON.stringify({ kind: "swim", basis, finished: [...finished].sort() })).digest("hex");

/** A kept workout read back, or null when the row is not one: it is left out and never offered. */
export function parseLogProposal(row: unknown): StoredLogProposal | null {
  if (!isRow(row) || typeof row["id"] !== "string" || typeof row["basis"] !== "string" || typeof row["created_at"] !== "string" || !STATUSES.includes(String(row["status"]))) return null;
  const item = Array.isArray(row["items"]) ? row["items"][0] : null;
  if (!isRow(item) || item["kind"] !== "log" || typeof item["hash"] !== "string") return null;
  const log = readStoredLog(item["log"]);
  if (!log) return null;
  return {
    id: row["id"], statementId: text(item["statementId"]), createdAt: row["created_at"], status: row["status"] as ProposalStatus, basis: row["basis"], hash: item["hash"], log,
    unmatched: strings(item["unmatched"]), incomplete: strings(item["incomplete"]), warnings: strings(item["warnings"]),
  };
}

/** A workout's digest says what it is and what has become of the cards before it for the same workout, and not what it is called or when it was told: told twice, the same workout meets the table's one row to a digest, and told again after the athlete declined it, it is a proposal of its own. */
const logDigestOf = (hash: string, finished: readonly string[]): string => createHash("sha256").update(JSON.stringify({ kind: "log", hash, finished: [...finished].sort() })).digest("hex");

function savedOf(row: unknown): StoredSaved | null {
  if (!isRow(row) || !isRow(row["data"])) return null;
  const { proposalId, sessionId, watch } = row["data"];
  if (typeof proposalId !== "string" || typeof sessionId !== "string") return null;
  const found = isRow(watch) && typeof watch["modality"] === "string" && typeof watch["startedAt"] === "string" && typeof watch["minutes"] === "number" && Number.isFinite(watch["minutes"]) ? { modality: watch["modality"], startedAt: watch["startedAt"], minutes: watch["minutes"] } : null;
  return { proposalId, sessionId, watch: found };
}

/** Postgres's code for a unique index refusing a second row. */
const UNIQUE_VIOLATION = "23505";

export type ReplyStore = {
  /** The latest of what the athlete wrote since the day given, oldest first. */
  replies(since: string, limit: number, options?: { before?: Pick<StoredReply, "recordedAt" | "id">; chatOnly?: true; followUpsOnly?: true }): Promise<StoredReply[]>;
  statement(id: string): Promise<StoredReply | null>;
  answered(noteId: string): Promise<string[]>;
  /** Latest chat answers to selected notes, excluding changes and withdrawals regardless of age. */
  feedback(noteIds: readonly string[]): Promise<StoredReply[]>;
  /** The latest of the changes the coach was ready to make from what they wrote since then, oldest first. */
  proposals(since: string, limit: number, statementIds?: readonly string[]): Promise<StoredProposal[]>;
  /** The latest of what came of what they wrote when it came to nothing to apply, since then, oldest first. */
  nothings(since: string, limit: number, statementIds?: readonly string[]): Promise<StoredNothing[]>;
  /** What the coach answered when it was asked something, oldest first. */
  says(since: string, limit: number, statementIds?: readonly string[]): Promise<StoredSays[]>;
  /**
   * What the athlete said in the last `hours` hours up to `now`, the last `limit` statements, oldest first, each with what the coach asked after it: the questions among the lines kept of what came of it, whether it came to nothing or to a
   * change. The coach's own answer, when present, is separate from the athlete's words.
   */
  earlier(now: Date, hours?: number, limit?: number): Promise<StoredEarlier[]>;
  /**
   * What the athlete wrote more than `hours` hours before `now` and up to `days` days back that the coach asked about and has not been answered since, the last `limit`, oldest first: a report left incomplete, such as pain with no
   * place or no weight given to it, is kept in front of the coach until they answer or it is that old, whatever else was said in between. Only their words and the coach's questions, as for `earlier`.
   */
  unanswered(now: Date, hours?: number, days?: number, limit?: number): Promise<StoredEarlier[]>;
  proposal(id: string): Promise<StoredProposal | null>;
  /** The latest of the changes to the season the coach proposed in its notes since the day given, oldest first; only those with one of the statuses given, when some are. */
  seasonProposals(since: string, limit: number, only?: readonly ProposalStatus[], matching?: Partial<Commitment>): Promise<StoredSeasonProposal[]>;
  seasonProposal(id: string): Promise<StoredSeasonProposal | null>;
  /** The latest of the layouts the coach proposed for a week since the day given, oldest first; only those with one of the statuses given, when some are. */
  weekProposals(since: string, limit: number, only?: readonly ProposalStatus[]): Promise<StoredWeekProposal[]>;
  weekProposal(id: string): Promise<StoredWeekProposal | null>;
  /** The latest of the swimming plans, and of the questions asked in place of one, that the coach proposed since the day given, oldest first; only those with one of the statuses given, when some are. */
  swimProposals(since: string, limit: number, only?: readonly ProposalStatus[]): Promise<StoredSwimProposal[]>;
  swimProposal(id: string): Promise<StoredSwimProposal | null>;
  /**
   * Keeps a swimming plan, or the questions asked in place of one, and what asking for it cost, and marks the ones it replaces that are still open as superseded. What is kept for this basis is read again just before this is written: when one is open for it,
   * nothing is written and that one is returned with `already`, and what asking cost is counted all the same.
   */
  keepSwim(kept: { basis: string; ask?: readonly string[]; plan?: StoredSwimPlan; costUsd: number }): Promise<{ proposalId: string; already?: true; status?: ProposalStatus }>;
  /** The latest of the workouts the athlete told the coach since the day given, oldest first; only those with one of the statuses given, when some are. */
  logProposals(since: string, limit: number, only?: readonly ProposalStatus[]): Promise<StoredLogProposal[]>;
  logProposal(id: string): Promise<StoredLogProposal | null>;
  /**
   * Keeps a workout the athlete told the coach, and what reading it cost. What is kept for the same workout is read again just before this is written: when one is open or was saved, nothing is written and that one is returned with
   * `already`, and what reading it cost is counted all the same. A workout declined or found stale is a proposal of its own when it is told again.
   */
  keepLog(kept: { log: WorkoutLog; unmatched: readonly string[]; incomplete: readonly string[]; warnings: readonly string[]; statementId: string | null; costUsd: number }): Promise<{ proposalId: string; already?: true; status?: ProposalStatus }>;
  /** Keeps what came of saving a workout: the session it is and the watch activity it was taken to be. */
  keepSaved(saved: StoredSaved): Promise<void>;
  keepWeekWrite(proposalId: string, scheduling: WeekScheduling, written?: WeekWritten): Promise<void>;
  /** What came of saving workouts since the day given, newest first. */
  saved(since: string, limit: number): Promise<StoredSaved[]>;
  /** What came of saving the workout of this proposal, or null when it was not saved. */
  savedFor(proposalId: string): Promise<StoredSaved | null>;
  /** Keeps how to put a change the athlete applied back. */
  keepUndo(undo: StoredUndo): Promise<void>;
  /** How to put the change of this proposal back, or null when it was not kept. */
  undoFor(proposalId: string): Promise<StoredUndo | null>;
  /** The proposals since the day given whose change can be put back. */
  undoable(since: string, limit: number): Promise<string[]>;
  /** Keeps that the athlete put a change back. */
  keepUndone(undone: { proposalId: string; statementId: string | null; sessionId: string | null }): Promise<void>;
  /** The changes the athlete put back since the day given, newest first. */
  undone(since: string, limit: number, proposalIds?: readonly string[]): Promise<StoredUndone[]>;
  /** Whether the athlete put the change of this proposal back. */
  wasUndone(proposalId: string): Promise<boolean>;
  /** Keeps that a watch swim was recorded as the swim of the plan it is, and the session that came of it. */
  keepSwimRecorded(recorded: { activityId: string; workoutId: string; sessionId: string }): Promise<void>;
  /** Keeps that a watch swim is not to be offered as a swim of the plan. */
  keepSwimDeclined(declined: { activityId: string }): Promise<void>;
  /** The watch swims recorded or put aside since the day given, newest first. */
  swimMarks(since: string, limit: number): Promise<StoredSwimMark[]>;
  /** Keeps that the athlete was asked how hard a week of their swimming plan was. */
  keepSwimEffortAsked(asked: { planId: string; week: number }): Promise<void>;
  /** The weeks of swims the athlete was asked about since the day given, each as `swimWeekKey` gives it. */
  swimEffortsAsked(since: string, limit: number): Promise<string[]>;
  /** Keeps the effort the athlete gave a run or ride, or, with `rpe` null, that they put it aside. */
  keepEffort(effort: Omit<StoredEffort, "recordedAt">): Promise<void>;
  /** The runs and rides rated or put aside since the day given, newest first. */
  effortMarks(since: string, limit: number): Promise<StoredEffort[]>;
  /**
   * Keeps a layout the coach proposes for a week and what asking for it cost, and marks the layouts it replaces that are still open as superseded. What is kept for the week is read again just before this is written: when the
   * athlete has accepted one, or one is open for this plan, nothing is written and that one is returned with `already`, and what asking cost is counted all the same. `again` is the athlete asking for the week to be laid out
   * once more after they accepted a layout: the accepted one does not stand then, and one still open for this plan still does. The accepted layout is left as it is until the new one is accepted.
   */
  keepWeek(kept: { layout: WeekLayout; basis: string; warnings: readonly string[]; unmatched?: readonly string[]; because?: Because; lastDone?: LastDoneMap; detail?: boolean; done?: DoneBefore; block?: Block; swimProposalId?: string; why?: KeptWhy; again?: boolean; replacesPending?: string; costUsd: number }): Promise<{ proposalId: string; already?: true; status?: ProposalStatus }>;
  /** Keeps a change the coach proposes for the note given and what asking for it cost, and marks the ones it replaces that are still open as superseded. */
  keepSeason(kept: { noteId: string; proposal: SeasonProposal; costUsd: number; replaces?: string }): Promise<{ proposalId: string }>;
  /** Keeps the words, what the coach made of them and what it cost, and says which proposal was made, if one was. */
  keep(reply: KeptReply): Promise<{ statementId: string; proposalId: string | null }>;
  /** Keeps what a call cost when nothing else is kept of it. */
  keepCost(costUsd: number, purpose?: "reply" | "season" | "week" | "swim"): Promise<void>;
  /** Decides a proposal that is still open; false when it was decided already. */
  decide(id: string, status: "approved" | "rejected" | "stale" | "superseded"): Promise<boolean>;
  /** Keeps what the athlete told the coach, and the season with it, together: only if the state is still as it was read. */
  keepTold(change: { proposalId: string; intake: Row; roadmap: RoadmapState | null; expectedUpdatedAt: string; undo?: { statementId: string | null } }): Promise<boolean>;
};

function fail(what: string): never {
  throw new Error(`The coach's ${what} could not be read or kept.`);
}

/** How many of the athlete's words, and of what came of them, are read to find those the coach asked about and was not answered: a month of them, which is more than anyone writes to it. */
const UNANSWERED_READ = 200;

/** Only an explicit link from an athlete statement settles a question, never a coach response. */
async function spokenSince(store: Pick<ReplyStore, "replies" | "nothings" | "proposals" | "says">, since: string, limit: number): Promise<StoredEarlier[]> {
  const [said, nothings, proposals, answers] = await Promise.all([store.replies(since, limit, { chatOnly: true }), store.nothings(since, limit), store.proposals(since, limit), store.says(since, limit)]);
  const asked = new Map<string, string[]>();
  const add = (statementId: string | null, lines: PreviewRecord["lines"]) => {
    if (statementId) asked.set(statementId, [...(asked.get(statementId) ?? []), ...lines.filter((line) => line.tone === "ask").map((line) => line.text)]);
  };
  for (const entry of nothings) add(entry.statementId, entry.lines);
  for (const entry of proposals) add(entry.statementId, entry.preview.lines);
  const coachAnswered = new Map(answers.map((entry) => [entry.statementId, entry.text]));
  const answered = new Set(said.flatMap((entry) => entry.followUp?.updates?.map((update) => update.ref) ?? []));
  const rejected = new Set(proposals.filter((entry) => entry.status === "rejected").map((entry) => entry.statementId));
  return said.filter((entry) => !rejected.has(entry.id)).map((entry) => ({
    said: entry.text, at: entry.recordedAt, asked: answered.has(reportRef(entry.id)) ? [] : entry.followUp?.asked ?? asked.get(entry.id) ?? [],
    ...(coachAnswered.has(entry.id) ? { answered: coachAnswered.get(entry.id)! } : {}),
  }));
}

/**
 * The athlete's client writes the conversation (ADR 0088). A change to the server's state commits its approval or undo marker in the same transaction (ADR 0124).
 */
export function replyStore(own: SupabaseClient, admin: SupabaseClient, userId: string, sealKey?: string): ReplyStore {
  async function hydrate(rows: Row[], kind: "observation" | "statement") {
    const split = rows.filter((row) => isRow(row.data) && typeof row.data.parts === "number");
    for (let i = 0; i < split.length; i += 20) {
      const batch = split.slice(i, i + 20);
      const { data, error } = await own.from("coach_memory").select("data").eq("user_id", userId)
        .eq("kind", kind).eq("topic", PART_TOPIC).in("data->>parent", batch.map((row) => row.id));
      if (error) return fail("conversation");
      for (const row of batch) {
        const parts = (data ?? []).map((part) => part.data).filter((part) => part.parent === row.id)
          .sort((a, b) => a.part - b.part);
        if (!isRow(row.data) || parts.length !== row.data.parts ||
          parts.some((part, index) => part.part !== index || typeof part.piece !== "string")) return fail("conversation");
        let restored: unknown;
        try {
          restored = JSON.parse(parts.map((part) => part.piece).join(""));
        } catch {
          return fail("conversation");
        }
        if (!isRow(restored) || restored.statementId !== row.data.statementId) return fail("conversation");
        row.data = restored;
      }
    }
  }

  const entry = (kind: "statement" | "observation" | "action", topic: string, data: Row, id?: string) =>
    own.from("coach_memory").insert({ ...(id ? { id } : {}), user_id: userId, kind, topic, source: kind === "statement" ? "athlete" : "app", data });

  async function withScheduling(proposals: StoredWeekProposal[]): Promise<StoredWeekProposal[]> {
    if (!proposals.length) return proposals;
    const { data, error } = await own.from("coach_memory").select("data").eq("user_id", userId).eq("kind", "observation")
      .eq("topic", WEEK_WRITE_TOPIC).in("data->>proposalId", proposals.map((proposal) => proposal.id)).order("recorded_at", { ascending: false });
    if (error) return fail("conversation");
    for (const proposal of proposals) {
      const receipt: unknown = data?.find((row) => row.data?.proposalId === proposal.id)?.data;
      if (!isRow(receipt)) continue;
      const result = receipt["scheduling"];
      if (result === "accepted" || result === "scheduled" || result === "partial" || result === "off" || result === "not_scheduled" || result === "replayed") proposal.scheduling = result;
      if (!Array.isArray(receipt["notAdded"])) continue;
      const added = Array.isArray(receipt["added"]) ? receipt["added"].flatMap((row) =>
        isRow(row) && typeof row["date"] === "string" && typeof row["title"] === "string" ? [{ date: row["date"], title: row["title"] }] : []) : null;
      const notAdded = receipt["notAdded"].flatMap((row) => {
        if (!isRow(row) || typeof row["count"] !== "number") return [];
        const modality = MODALITIES.find((kind) => kind === row["modality"]);
        return modality ? [{ modality, count: row["count"] }] : [];
      });
      proposal.written = { added, notAdded };
    }
    return proposals;
  }

  /** The plan a ledger row holds and the proposal it is for, when the server sealed it: a row the athlete wrote with their own client is not one. */
  const sealedPlanOf = (data: Row): { proposalId: string; plan: UndoPlan } | null => {
    const proposalId = text(data["proposalId"]);
    const plan = readUndoPlan(data);
    return proposalId && plan && isSealed(sealKey, proposalId, plan, data["seal"]) ? { proposalId, plan } : null;
  };

  const keepCost = async (costUsd: number, purpose: "reply" | "season" | "week" | "swim" = "reply"): Promise<void> => {
    if (!(costUsd > 0)) return;
    const made = await entry("action", MODEL_CALL_TOPIC, { costUsd: Math.round(costUsd * 10_000) / 10_000, for: purpose });
    if (made.error) return fail("spend");
  };

  return {
    async replies(since, limit, options) {
      const query = own.from("coach_memory").select("id, recorded_at, data")
        .eq("user_id", userId).eq("kind", "statement").eq("topic", REPLY_TOPIC).gte("recorded_at", since);
      if (options?.chatOnly) query.is("data->>form", null);
      if (options?.followUpsOnly) query.not("data->followUp", "is", null);
      const before = options?.before;
      if (before) query.or(`recorded_at.lt.${before.recordedAt},and(recorded_at.eq.${before.recordedAt},id.lt.${before.id})`);
      const { data, error } = await query.order("recorded_at", { ascending: false }).order("id", { ascending: false }).limit(limit);
      if (error) return fail("conversation");
      await hydrate(data ?? [], "statement");
      return [...(data ?? [])].reverse().flatMap((row) => { const statement = statementOf(row); return statement ? [statement] : []; });
    },

    async statement(id) {
      const { data, error } = await own.from("coach_memory").select("id, recorded_at, data")
        .eq("user_id", userId).eq("kind", "statement").eq("topic", REPLY_TOPIC).eq("id", id).maybeSingle();
      if (error) return fail("conversation");
      if (data) await hydrate([data], "statement");
      return statementOf(data);
    },

    async feedback(noteIds) {
      if (!noteIds.length) return [];
      const { data, error } = await own.from("coach_memory").select("id, recorded_at, data")
        .eq("user_id", userId).eq("kind", "statement").eq("topic", REPLY_TOPIC).is("data->>form", null)
        .in("data->>noteId", [...noteIds]).order("recorded_at", { ascending: false }).order("id", { ascending: false }).limit(24);
      if (error) return fail("answers");
      if (!data?.length) return [];
      await hydrate(data, "statement");
      const ids = data.map((row) => row.id);
      const [changes, withdrawn] = await Promise.all([
        own.from("coach_proposals").select("statementId:items->0->>statementId").eq("user_id", userId).in("items->0->>statementId", ids),
        own.from("coach_memory").select("data").eq("user_id", userId).eq("kind", "observation")
          .eq("topic", UNDONE_TOPIC).in("data->>statementId", ids),
      ]);
      if (changes.error || withdrawn.error) return fail("answers");
      const exclude = new Set([...changes.data.map((row) => row.statementId), ...withdrawn.data.map((row) => row.data.statementId)]);
      const seen = new Set<string>();
      return data.flatMap((row): StoredReply[] => {
        const reply = statementOf(row);
        if (!reply?.noteId || reply.form) return [];
        const answers = reply.answers ?? (reply.questionId ? [{ questionId: reply.questionId, text: reply.text }] : []);
        const latest = answers.filter(({ questionId }) => {
          const key = `${reply.noteId}:${questionId}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        return !latest.length || exclude.has(reply.id) || reply.followUp ? [] : [{ ...reply, answers: latest, questionId: null }];
      });
    },

    async answered(noteId) {
      const { data, error } = await own.from("coach_memory").select("id, recorded_at, data")
        .eq("user_id", userId).eq("kind", "statement").eq("topic", REPLY_TOPIC).eq("data->>noteId", noteId);
      if (error) return fail("answers");
      await hydrate(data ?? [], "statement");
      return [...new Set((data ?? []).flatMap((row) => {
        const reply = statementOf(row);
        return reply ? [...(reply.questionId ? [reply.questionId] : []), ...(reply.answers ?? []).map((answer) => answer.questionId)] : [];
      }))];
    },

    async proposals(since, limit, statementIds) {
      if (statementIds?.length === 0) return [];
      const query = own.from("coach_proposals").select("id, basis, status, items, created_at")
        // The changes the athlete's words came to have no kind of their own: the coach's other proposals, which share the table, cannot crowd them out of the limit.
        .eq("user_id", userId).is("items->0->>kind", null).gte("created_at", since);
      const { data, error } = await (statementIds ? query.in("items->0->>statementId", [...statementIds]) : query.limit(limit)).order("created_at", { ascending: false });
      if (error) return fail("conversation");
      return [...(data ?? [])].reverse().flatMap((row) => { const proposal = parseProposal(row); return proposal ? [proposal] : []; });
    },

    async nothings(since, limit, statementIds) {
      if (statementIds?.length === 0) return [];
      const query = own.from("coach_memory").select("id, recorded_at, data")
        .eq("user_id", userId).eq("kind", "observation").eq("topic", READING_TOPIC).gte("recorded_at", since);
      const { data, error } = await (statementIds ? query.in("data->>statementId", [...statementIds]) : query.limit(limit)).order("recorded_at", { ascending: false });
      if (error) return fail("conversation");
      return [...(data ?? [])].reverse().flatMap((row): StoredNothing[] => {
        if (!isRow(row) || typeof row["id"] !== "string" || typeof row["recorded_at"] !== "string" || !isRow(row["data"])) return [];
        const statementId = text(row["data"]["statementId"]);
        return statementId ? [{ id: row["id"], statementId, recordedAt: row["recorded_at"], lines: linesOf(row["data"]["lines"]) }] : [];
      });
    },

    async says(since, limit, statementIds) {
      if (statementIds?.length === 0) return [];
      const query = own.from("coach_memory").select("id, recorded_at, data")
        .eq("user_id", userId).eq("kind", "observation").eq("topic", SAYS_TOPIC).gte("recorded_at", since);
      const { data, error } = await (statementIds ? query.in("data->>statementId", [...statementIds]) : query.limit(limit)).order("recorded_at", { ascending: false });
      if (error) return fail("conversation");
      await hydrate(data ?? [], "observation");
      return [...(data ?? [])].reverse().flatMap((row): StoredSays[] => {
        if (!isRow(row) || typeof row["id"] !== "string" || typeof row["recorded_at"] !== "string" || !isRow(row["data"])) return [];
        const statementId = text(row["data"]["statementId"]);
        const unmatched = Array.isArray(row["data"]["unmatched"]) ? row["data"]["unmatched"].filter((entry): entry is string => typeof entry === "string") : [];
        const evidence = (Array.isArray(row.data.sections) ? storedSeasonEvidence : storedEvidence).safeParse(row.data.evidence);
        const sections = Array.isArray(row.data.sections) ? row.data.sections.flatMap((entry) =>
          isRow(entry) && typeof entry.label === "string" && typeof entry.text === "string" ? [{ label: entry.label, text: entry.text }] : []) : [];
        const joined = sections.map((part) => part.text).join("\n\n");
        const said = text(row.data.text) ?? text(joined);
        return statementId && said ? [{ id: row["id"], statementId, recordedAt: row["recorded_at"], text: said,
          ...(joined === said ? { sections } : {}),
          ...(evidence.success ? { evidence: evidence.data } : {}), ...(unmatched.length > 0 ? { unmatched } : {}) }] : [];
      });
    },

    async earlier(now, hours = 12, limit = 3) {
      const since = new Date(now.getTime() - hours * 3_600_000).toISOString();
      return (await spokenSince(this, since, limit)).filter((entry) => Date.parse(entry.at) <= now.getTime());
    },

    async unanswered(now, hours = 12, days = 30, limit = 3) {
      const since = new Date(now.getTime() - days * 86_400_000).toISOString();
      const recent = now.getTime() - hours * 3_600_000;
      // What was written long enough ago to be out of `earlier`, that the coach asked about and was not answered: read over the whole of the period and not as its latest few, which a burst of other messages would push it out of.
      return (await spokenSince(this, since, UNANSWERED_READ))
        .filter((entry) => Date.parse(entry.at) < recent && entry.asked.length > 0)
        .slice(-limit);
    },

    async proposal(id) {
      const { data, error } = await own.from("coach_proposals").select("id, basis, status, items, created_at").eq("user_id", userId).eq("id", id).maybeSingle();
      if (error) return fail("conversation");
      return data ? parseProposal(data) : null;
    },

    async seasonProposals(since, limit, only, matching) {
      // Chosen in the query and not after it, so that the athlete's replies, which are kept in the same table, cannot crowd the changes out of the limit.
      const season = own.from("coach_proposals").select("id, basis, status, items, created_at").eq("user_id", userId).eq("items->0->>kind", "season").gte("created_at", since);
      // PostgREST encodes top-level arrays as SQL arrays, not JSON containment.
      if (matching) season.contains("items->0", { adjustment: { commitments: [matching] } });
      const { data, error } = await (only ? season.in("status", [...only]) : season).order("created_at", { ascending: false }).limit(limit);
      if (error) return fail("conversation");
      return [...(data ?? [])].reverse().flatMap((row) => { const proposal = parseSeasonProposal(row); return proposal ? [proposal] : []; });
    },

    async seasonProposal(id) {
      const { data, error } = await own.from("coach_proposals").select("id, basis, status, items, created_at").eq("user_id", userId).eq("id", id).maybeSingle();
      if (error) return fail("conversation");
      return data ? parseSeasonProposal(data) : null;
    },

    async keepSeason({ noteId, proposal, costUsd, replaces }) {
      const item = { kind: "season", noteId, suggestion: proposal.suggestion, because: proposal.because, candidate: proposal.candidate, preview: proposal.preview,
        ...(proposal.adjustment ? { adjustment: proposal.adjustment } : {}),
        ...(proposal.assessment ? { assessment: proposal.assessment } : {}), ...(proposal.scheduleKey ? { scheduleKey: proposal.scheduleKey } : {}), ...(replaces ? { replaces } : {}) };
      let items: Row[] = [item];
      if (Buffer.byteLength(JSON.stringify(items)) > MAX_SEASON_BYTES) {
        const { reasons, encode } = sharedReasons();
        const phases = item.candidate.phases.map((phase) => phase.commitments
          ? { ...phase, commitments: phase.commitments.map(encode) } : phase);
        items = [{ ...item, candidate: { ...item.candidate, phases }, reasons }];
        if (Buffer.byteLength(JSON.stringify(items)) > MAX_SEASON_BYTES) return fail("proposal");
      }
      // What the coach proposed before and the athlete has not answered is replaced by this.
      const open = await this.seasonProposals("1970-01-01T00:00:00Z", 50, ["pending"]);
      const made = await own.from("coach_proposals").insert({ user_id: userId, digest: seasonDigestOf(proposal.basis, noteId, proposal.candidate, replaces), basis: proposal.basis, items }).select("id").single();
      if (made.error || !isRow(made.data)) return fail("conversation");
      for (const earlier of open) await this.decide(earlier.id, "superseded").catch(() => false);
      await keepCost(costUsd, "season");
      return { proposalId: String(made.data["id"]) };
    },

    async weekProposals(since, limit, only) {
      // Chosen in the query by the kind of the first item, as for the season: the athlete's replies and the coach's other proposals share the table and cannot crowd the layouts out of the limit.
      const week = own.from("coach_proposals").select("id, basis, status, items, created_at").eq("user_id", userId).eq("items->0->>kind", "week").gte("created_at", since);
      const { data, error } = await (only ? week.in("status", [...only]) : week).order("created_at", { ascending: false }).limit(limit);
      if (error) return fail("conversation");
      return withScheduling(await putBackOf(this, [...(data ?? [])].reverse().flatMap((row) => { const proposal = parseWeekProposal(row); return proposal ? [proposal] : []; }), only));
    },

    async weekProposal(id) {
      const { data, error } = await own.from("coach_proposals").select("id, basis, status, items, created_at").eq("user_id", userId).eq("id", id).maybeSingle();
      if (error) return fail("conversation");
      const proposal = data ? parseWeekProposal(data) : null;
      return proposal ? (await withScheduling(await putBackOf(this, [proposal])))[0]! : null;
    },

    async swimProposals(since, limit, only) {
      // Chosen in the query by the kind of the first item, as for the layouts: the athlete's replies and the coach's other proposals share the table and cannot crowd the swimming ones out of the limit.
      const swim = own.from("coach_proposals").select("id, basis, status, items, created_at").eq("user_id", userId).eq("items->0->>kind", "swim").gte("created_at", since);
      const { data, error } = await (only ? swim.in("status", [...only]) : swim).order("created_at", { ascending: false }).limit(limit);
      if (error) return fail("conversation");
      return putBackOf(this, [...(data ?? [])].reverse().flatMap((row) => { const proposal = parseSwimProposal(row); return proposal ? [proposal] : []; }), only);
    },

    async swimProposal(id) {
      const { data, error } = await own.from("coach_proposals").select("id, basis, status, items, created_at").eq("user_id", userId).eq("id", id).maybeSingle();
      if (error) return fail("conversation");
      const proposal = data ? parseSwimProposal(data) : null;
      return proposal ? (await putBackOf(this, [proposal]))[0]! : null;
    },

    async keepSwim({ basis, ask = [], plan, costUsd }) {
      const items = [{ kind: "swim", basis, ask: [...ask], ...(plan ? { plan } : {}) }];
      if (JSON.stringify(items).length > MAX_SEASON_BYTES) return fail("proposal");
      const EVER = "1970-01-01T00:00:00Z";
      // What stands for this basis is the plan still open: it is not asked for twice. Questions still open are put to the athlete once and are replaced by the next request, since they are asked for again when the athlete has answered; a plan or a question the athlete answered, declined or that went stale is a proposal of its own when it is asked for again.
      const standing = (rows: readonly StoredSwimProposal[]) => rows.filter((entry) => entry.status === "pending" && entry.basis === basis && entry.plan !== null).at(-1);
      const found = async (entry: StoredSwimProposal) => { await keepCost(costUsd, "swim"); return { proposalId: entry.id, already: true as const, status: entry.status }; };
      const kept = await this.swimProposals(EVER, 50);
      const there = standing(kept);
      if (there) return found(there);
      const finished = kept.filter((entry) => entry.basis === basis && (["approved", "rejected", "stale", "superseded"].includes(entry.status) || (entry.status === "pending" && entry.plan === null))).map((entry) => entry.id);
      const open = kept.filter((entry) => entry.status === "pending");
      const made = await own.from("coach_proposals").insert({ user_id: userId, digest: swimDigestOf(basis, finished), basis, items }).select("id").single();
      if (made.error || !isRow(made.data)) {
        // A request on the same basis wrote it first: that one stands, whether it is a plan or questions.
        const first = made.error?.code === UNIQUE_VIOLATION ? (await this.swimProposals(EVER, 50)).filter((entry) => entry.status === "pending" && entry.basis === basis).at(-1) : undefined;
        return first ? found(first) : fail("conversation");
      }
      for (const earlier of open) await this.decide(earlier.id, "superseded").catch(() => false);
      await keepCost(costUsd, "swim");
      return { proposalId: String(made.data["id"]) };
    },

    async keepWeek({ layout, basis, warnings, unmatched = [], because = {}, lastDone = {}, detail = false, done, block, swimProposalId, why, again = false, replacesPending, costUsd }) {
      const items = [{ kind: "week", weekStart: layout.weekStart, basis, layout, warnings, unmatched, because, lastDone, detail, ...(done ? { done } : {}), ...(block ? { block } : {}), ...(swimProposalId ? { swimProposalId } : {}), ...(why ? { why } : {}) }];
      // Retain the draft and manual choice when the optional suggestions
      // would overflow the proposal. Never truncate exercise instructions.
      if (layout.movementReview && Buffer.byteLength(JSON.stringify(items)) > MAX_SEASON_BYTES) {
        items[0]!.layout = { ...layout, movementReview: layout.movementReview.map(({ slug }) => ({ slug })) };
      }
      if (Buffer.byteLength(JSON.stringify(items)) > MAX_SEASON_BYTES) return fail("proposal");
      const EVER = "1970-01-01T00:00:00Z";
      // What stands for the week: the layout the athlete accepted, else one still open for this plan; when they ask for it again, only the one still open.
      const standing = (rows: readonly StoredWeekProposal[]) => (again ? undefined : acceptedLayoutOf(rows, layout.weekStart)) ?? rows.filter((entry) => entry.weekStart === layout.weekStart && entry.status === "pending" && entry.basis === basis).at(-1);
      const found = async (entry: StoredWeekProposal) => { await keepCost(costUsd, "week"); return { proposalId: entry.id, already: true as const, status: entry.status }; };
      const kept = await this.weekProposals(EVER, 50);
      const there = standing(kept);
      if (replacesPending && (there?.id !== replacesPending || !there.layout.movementReview)) return fail("conversation");
      if (there && !replacesPending) return found(there);
      // What has become of the layouts for this week before it is what tells this one from the same one asked for again: one the athlete accepted is among them.
      const finished = kept.filter((entry) => entry.weekStart === layout.weekStart && ["approved", "rejected", "stale", "superseded"].includes(entry.status)).map((entry) => entry.id);
      if (replacesPending) finished.push(replacesPending);
      const open = kept.filter((entry) => entry.status === "pending");
      const made = await own.from("coach_proposals").insert({ user_id: userId, digest: weekDigestOf(basis, layout.weekStart, finished), basis, items }).select("id").single();
      if (made.error || !isRow(made.data)) {
        // A request for the same week on the same plan wrote it first: that one stands.
        const first = made.error?.code === UNIQUE_VIOLATION ? standing(await this.weekProposals(EVER, 50)) : undefined;
        if (first && first.id === replacesPending) return fail("conversation");
        return first ? found(first) : fail("conversation");
      }
      for (const earlier of open) await this.decide(earlier.id, "superseded").catch(() => false);
      await keepCost(costUsd, "week");
      return { proposalId: String(made.data["id"]) };
    },

    async logProposals(since, limit, only) {
      // Chosen in the query by the kind of the first item, as for the layouts: the athlete's replies and the coach's other proposals share the table and cannot crowd the workouts out of the limit.
      const logs = own.from("coach_proposals").select("id, basis, status, items, created_at").eq("user_id", userId).eq("items->0->>kind", "log").gte("created_at", since);
      const { data, error } = await (only ? logs.in("status", [...only]) : logs).order("created_at", { ascending: false }).limit(limit);
      if (error) return fail("conversation");
      return [...(data ?? [])].reverse().flatMap((row) => { const proposal = parseLogProposal(row); return proposal ? [proposal] : []; });
    },

    async logProposal(id) {
      const { data, error } = await own.from("coach_proposals").select("id, basis, status, items, created_at").eq("user_id", userId).eq("id", id).maybeSingle();
      if (error) return fail("conversation");
      return data ? parseLogProposal(data) : null;
    },

    async keepLog({ log, unmatched, incomplete, warnings, statementId, costUsd }) {
      const hash = workoutHashOf(log);
      const items = [{ kind: "log", statementId, hash, log, unmatched, incomplete, warnings }];
      if (JSON.stringify(items).length > MAX_SEASON_BYTES) return fail("proposal");
      const EVER = "1970-01-01T00:00:00Z";
      // A workout the athlete put back is not saved, and told again it is a card of its own.
      const putBack = new Set((await this.undone(EVER, 200)).map((entry) => entry.proposalId));
      // What stands for the workout: a card still open for it, or the one that was saved.
      const standing = (rows: readonly StoredLogProposal[]) => rows.filter((entry) => entry.hash === hash && (entry.status === "pending" || (entry.status === "approved" && !putBack.has(entry.id)))).at(-1);
      const found = async (entry: StoredLogProposal) => { await keepCost(costUsd); return { proposalId: entry.id, already: true as const, status: entry.status }; };
      const kept = await this.logProposals(EVER, 50);
      const there = standing(kept);
      if (there) return found(there);
      const finished = kept.filter((entry) => entry.hash === hash && (["rejected", "stale", "superseded"].includes(entry.status) || putBack.has(entry.id))).map((entry) => entry.id);
      const made = await own.from("coach_proposals").insert({ user_id: userId, digest: logDigestOf(hash, finished), basis: `log:${log.date}`, items }).select("id").single();
      if (made.error || !isRow(made.data)) {
        // A request for the same workout wrote it first: that one stands.
        const first = made.error?.code === UNIQUE_VIOLATION ? standing(await this.logProposals(EVER, 50)) : undefined;
        return first ? found(first) : fail("conversation");
      }
      await keepCost(costUsd);
      return { proposalId: String(made.data["id"]) };
    },

    async keepWeekWrite(proposalId, scheduling, written) {
      const made = await entry("observation", WEEK_WRITE_TOPIC, { proposalId, scheduling, ...written });
      if (made.error) return fail("conversation");
    },

    async keepSaved(saved) {
      const made = await entry("observation", SAVED_TOPIC, { proposalId: saved.proposalId, sessionId: saved.sessionId, watch: saved.watch });
      if (made.error) return fail("conversation");
    },

    async saved(since, limit) {
      const { data, error } = await own.from("coach_memory").select("id, recorded_at, data")
        .eq("user_id", userId).eq("kind", "observation").eq("topic", SAVED_TOPIC).gte("recorded_at", since).order("recorded_at", { ascending: false }).limit(limit);
      if (error) return fail("conversation");
      return (data ?? []).flatMap((row) => { const saved = savedOf(row); return saved ? [saved] : []; });
    },

    async savedFor(proposalId) {
      const { data, error } = await own.from("coach_memory").select("id, recorded_at, data")
        .eq("user_id", userId).eq("kind", "observation").eq("topic", SAVED_TOPIC).eq("data->>proposalId", proposalId).order("recorded_at", { ascending: false }).limit(1);
      if (error) return fail("conversation");
      return (data ?? []).flatMap((row) => { const saved = savedOf(row); return saved ? [saved] : []; })[0] ?? null;
    },

    async keepUndo(undo) {
      // Without the server's key the record could not be told from one the athlete wrote, so none is kept.
      if (!sealKey) return fail("conversation");
      const made = await entry("observation", UNDO_TOPIC, { proposalId: undo.proposalId, statementId: undo.statementId, ...undo.plan, seal: sealOf(sealKey, undo.proposalId, undo.plan) });
      if (made.error) return fail("conversation");
    },

    async undoFor(proposalId) {
      const { data, error } = await own.from("coach_memory").select("id, recorded_at, data")
        .eq("user_id", userId).eq("kind", "observation").eq("topic", UNDO_TOPIC).eq("data->>proposalId", proposalId).order("recorded_at", { ascending: false }).limit(5);
      if (error) return fail("conversation");
      for (const row of data ?? []) {
        const kept = isRow(row) && isRow(row["data"]) ? row["data"] : null;
        const sealed = kept ? sealedPlanOf(kept) : null;
        if (kept && sealed) return { proposalId, statementId: text(kept["statementId"]), plan: sealed.plan };
      }
      return null;
    },

    async undoable(since, limit) {
      const { data, error } = await own.from("coach_memory").select("id, data")
        .eq("user_id", userId).eq("kind", "observation").eq("topic", UNDO_TOPIC).gte("recorded_at", since).order("recorded_at", { ascending: false }).limit(limit);
      if (error) return fail("conversation");
      return (data ?? []).flatMap((row) => { const sealed = isRow(row) && isRow(row["data"]) ? sealedPlanOf(row["data"]) : null; return sealed ? [sealed.proposalId] : []; });
    },

    async keepUndone(undone) {
      const made = await entry("observation", UNDONE_TOPIC, { proposalId: undone.proposalId, statementId: undone.statementId, sessionId: undone.sessionId });
      if (made.error) return fail("conversation");
    },

    async wasUndone(proposalId) {
      const { data, error } = await own.from("coach_memory").select("id")
        .eq("user_id", userId).eq("kind", "observation").eq("topic", UNDONE_TOPIC).eq("data->>proposalId", proposalId).limit(1);
      if (error) return fail("conversation");
      return (data ?? []).length > 0;
    },

    async keepSwimRecorded(recorded) {
      const made = await entry("observation", SWIM_RECORDED_TOPIC, { activityId: recorded.activityId, workoutId: recorded.workoutId, sessionId: recorded.sessionId });
      if (made.error) return fail("conversation");
    },

    async keepSwimDeclined(declined) {
      const made = await entry("observation", SWIM_DECLINED_TOPIC, { activityId: declined.activityId });
      if (made.error) return fail("conversation");
    },

    async swimMarks(since, limit) {
      const { data, error } = await own.from("coach_memory").select("id, topic, recorded_at, data")
        .eq("user_id", userId).eq("kind", "observation").in("topic", [SWIM_RECORDED_TOPIC, SWIM_DECLINED_TOPIC]).gte("recorded_at", since).order("recorded_at", { ascending: false }).limit(limit);
      if (error) return fail("conversation");
      return (data ?? []).flatMap((row): StoredSwimMark[] => {
        if (!isRow(row) || !isRow(row["data"]) || typeof row["recorded_at"] !== "string" || typeof row["data"]["activityId"] !== "string") return [];
        const outcome = row["topic"] === SWIM_RECORDED_TOPIC ? "recorded" : row["topic"] === SWIM_DECLINED_TOPIC ? "declined" : null;
        return outcome ? [{ activityId: row["data"]["activityId"], outcome, workoutId: text(row["data"]["workoutId"]), sessionId: text(row["data"]["sessionId"]), recordedAt: row["recorded_at"] }] : [];
      });
    },

    async keepSwimEffortAsked(asked) {
      const made = await entry("observation", SWIM_EFFORT_ASKED_TOPIC, { planId: asked.planId, week: asked.week });
      if (made.error) return fail("conversation");
    },

    async swimEffortsAsked(since, limit) {
      const { data, error } = await own.from("coach_memory").select("id, data")
        .eq("user_id", userId).eq("kind", "observation").eq("topic", SWIM_EFFORT_ASKED_TOPIC).gte("recorded_at", since).order("recorded_at", { ascending: false }).limit(limit);
      if (error) return fail("conversation");
      return (data ?? []).flatMap((row): string[] => {
        const kept = isRow(row) && isRow(row["data"]) ? row["data"] : null;
        return kept && typeof kept["planId"] === "string" && typeof kept["week"] === "number" ? [swimWeekKey(kept["planId"], kept["week"])] : [];
      });
    },

    async keepEffort(effort) {
      const made = await entry("observation", EFFORT_RATED_TOPIC, { activityId: effort.activityId, rpe: effort.rpe, date: effort.date, modality: effort.modality, minutes: effort.minutes });
      if (made.error) return fail("conversation");
    },

    async effortMarks(since, limit) {
      const { data, error } = await own.from("coach_memory").select("id, recorded_at, data")
        .eq("user_id", userId).eq("kind", "observation").eq("topic", EFFORT_RATED_TOPIC).gte("recorded_at", since).order("recorded_at", { ascending: false }).limit(limit);
      if (error) return fail("conversation");
      return storedEfforts(data ?? []);
    },

    async undone(since, limit, proposalIds) {
      if (proposalIds?.length === 0) return [];
      const query = own.from("coach_memory").select("id, recorded_at, data")
        .eq("user_id", userId).eq("kind", "observation").eq("topic", UNDONE_TOPIC).gte("recorded_at", since);
      if (proposalIds) query.in("data->>proposalId", [...proposalIds]);
      const { data, error } = await query.order("recorded_at", { ascending: false }).limit(limit);
      if (error) return fail("conversation");
      return (data ?? []).flatMap((row): StoredUndone[] => {
        if (!isRow(row) || !isRow(row["data"]) || typeof row["recorded_at"] !== "string" || typeof row["data"]["proposalId"] !== "string") return [];
        return [{ proposalId: row["data"]["proposalId"], statementId: text(row["data"]["statementId"]), sessionId: text(row["data"]["sessionId"]), recordedAt: row["recorded_at"] }];
      });
    },

    async keep(reply) {
      const statementId = randomUUID();
      // A season drawn again is as large as a season proposal can be, and a long one is refused here before anything is written, and not by the database.
      const items = reply.reading === "proposal" ? [{ statementId, tells: reply.tells, preview: reply.preview, ...(reply.redraw ? { redraw: reply.redraw } : {}), ...(reply.priorRequest ? { priorRequest: reply.priorRequest } : {}), ...(reply.replaces ? { replaces: reply.replaces } : {}) }] : null;
      if (items && JSON.stringify(items).length > MAX_SEASON_BYTES) return fail("proposal");
      const lines = reply.reading === "proposal" ? reply.preview.lines : reply.reading === "nothing" ? reply.lines : [];
      const asked = lines.filter((line) => line.tone === "ask").map((line) => line.text);
      const followUp = { ...reply.followUp, ...(asked.length ? { asked } : {}) };
      const statement = { text: reply.text, ...(reply.noteId ? { noteId: reply.noteId } : {}), ...(reply.questionId ? { questionId: reply.questionId } : {}), ...(reply.answers ? { answers: reply.answers } : {}), ...(reply.quote ? { quote: reply.quote } : {}), ...(reply.form ? { form: true } : Object.keys(followUp).length ? { followUp } : {}) };
      const attribution = { statementId, ...(reply.evidence ? { evidence: reply.evidence } : {}), ...(reply.saysUnmatched?.length ? { unmatched: reply.saysUnmatched } : {}) };
      if (reply.sections && reply.says) {
        if (reply.sections.map((part) => part.text).join("\n\n") !== reply.says) return fail("assessment");
        // A single insert commits the entire assessment or none of it.
        const saved = await own.from("coach_memory").insert([
          ...memoryRows(userId, REPLY_TOPIC, statementId, { ...statement, ...(reply.reviewOrigin ? { reviewOrigin: reply.reviewOrigin } : {}) }),
          ...memoryRows(userId, SAYS_TOPIC, randomUUID(), { ...attribution, sections: reply.sections }),
        ]);
        if (saved.error) return fail("conversation");
      } else {
        const said = await entry("statement", REPLY_TOPIC, statement, statementId);
        if (said.error) return fail("conversation");
        if (reply.says) {
          const answered = await entry("observation", SAYS_TOPIC, { ...attribution, text: reply.says });
          if (answered.error) return fail("conversation");
        }
      }
      let proposalId: string | null = null;
      if (reply.reading === "proposal") {
        const made = await own.from("coach_proposals").insert({
          user_id: userId, digest: digestOf(reply.basis, reply.tells, statementId), basis: reply.basis, items,
        }).select("id").single();
        if (made.error || !isRow(made.data)) return fail("conversation");
        proposalId = String(made.data["id"]);
      } else if (reply.reading === "nothing") {
        const made = await entry("observation", READING_TOPIC, { statementId, lines: reply.lines });
        if (made.error) return fail("conversation");
      }
      await keepCost(reply.costUsd);
      return { statementId, proposalId };
    },

    keepCost,

    async decide(id, status) {
      const { data, error } = await own.from("coach_proposals").update({ status, decided_at: new Date().toISOString() }).eq("user_id", userId).eq("id", id).eq("status", "pending").select("id");
      if (error) return fail("conversation");
      return (data ?? []).length === 1;
    },

    async keepTold(change) {
      const columns = change.roadmap && roadmapColumns(change.roadmap);
      const { data, error } = await admin.rpc("coach_keep_change", {
        p_user: userId, p_expected: change.expectedUpdatedAt, p_intake: change.intake,
        p_roadmap: columns?.roadmap ?? null, p_archive: columns?.revision_archive ?? null,
        p_proposal: change.proposalId, p_undo: !!change.undo, p_statement: change.undo?.statementId ?? null,
      });
      if (error || typeof data !== "boolean") return fail("state");
      return data;
    },
  };
}
