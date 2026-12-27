import { addDaysToYmd } from "../dates";
import type { AcceptedRoadmap } from "./accepted-roadmap";
import type { EvidenceRequest } from "./assessment";
import { decisionFamily, type Commitment } from "./coach-decisions";
import type { CoachStore, ReviewFilter } from "./coach-store";
import { EARLIER_NOTES, matchingReviews, reviewNotes, type DayOf, type NoteRun } from "./conversation";
import type { ReplyStore } from "./reply-store";

/** Select at most three missing decision families, independent of their dose or wording. */
export function missingFamilies(decisions: readonly Commitment[], known: readonly Commitment[]) {
  const seen = new Set(known.map(decisionFamily));
  const missing: Partial<Commitment>[] = [];
  for (const decision of decisions) {
    const key = decisionFamily(decision);
    if (seen.has(key)) continue;
    seen.add(key);
    const { modality, metric, timing, slug, day, then, trainingDay } = decision;
    missing.push({ modality, metric, timing, ...(slug && { slug }), ...(day && { day }),
      ...(then && { then }), ...(trainingDay && { trainingDay }) });
    if (missing.length === 3) break;
  }
  return missing;
}

/** Query the stored decision before applying the row limit. Neither the
 * number of unrelated notes nor the wording of the check-in affects recall. */
async function archived(store: CoachStore, roadmap: AcceptedRoadmap, filter: ReviewFilter, until?: string) {
  const rows = await store.notes(4, filter, until && addDaysToYmd(until, 7));
  return rows.filter(({ note }) => roadmap.revisions.some(({ id }) => id === note.roadmap?.to));
}

export async function reviewHistory(store: CoachStore, replies: ReplyStore, roadmap: AcceptedRoadmap,
  notes: NoteRun[], weekStart: string, decisions: readonly Commitment[], searchArchive: boolean) {
  const recall = { weekStart, decisions };
  try {
    const recent = notes.slice(0, EARLIER_NOTES).filter(({ note }) => note.questions.length);
    if (searchArchive) {
      const known = notes.flatMap(({ note }) => note.decisionReviews?.map(({ decision }) => decision) ?? []);
      const filters: ReviewFilter[] = [{ nextCheck: { weekStart } }, ...missingFamilies(decisions, known).map((decision) => ({ decision }))];
      const extra = await Promise.all(filters.map((filter) => archived(store, roadmap, filter)));
      const byId = new Map([...extra.flat(), ...notes].map((run) => [run.id, run]));
      notes = [...byId.values()];
    }
    const matches = matchingReviews(notes, recall);
    const feedback = await replies.feedback([...new Set([...recent.map(({ id }) => id), ...matches.map(({ run }) => run.id)])]);
    return { notes, feedback };
  } catch {
    console.warn(JSON.stringify({ event: "coach_review_history_unread" }));
    return { notes, feedback: [] };
  }
}

export async function requestedReviews(store: CoachStore, replies: ReplyStore, roadmap: AcceptedRoadmap,
  target: EvidenceRequest, day: DayOf, today: string) {
  const { modality, slug, until } = target;
  try {
    const notes = await archived(store, roadmap, { decision: { modality, ...(slug && { slug }) } }, until);
    const matches = matchingReviews(notes.filter(({ note }) => note.asOf <= today), { decisions: [] }, target);
    const feedback = await replies.feedback([...new Set(matches.map(({ run }) => run.id))]);
    return reviewNotes(matches, feedback.filter((row) => day(row.recordedAt) <= today), day);
  } catch {
    console.warn(JSON.stringify({ event: "coach_requested_reviews_unread" }));
    return [];
  }
}
