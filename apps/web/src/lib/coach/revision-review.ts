import { prepareModelPayload, type ModelInput } from "./outbound";
import type { CoachResult } from "./provider";
import { parseRevisionReading, readingOutcome, REVISION_READER_SYSTEM, REVISION_READER_TASK, revisionReaderBrief, type RevisionReaderInput } from "./revision-reader";
import type { Ask } from "./week-run";

/** The longest a line of the reader's is kept, so that one that runs on is not shown whole. */
const MAX_LINE_CHARS = 280;

/** The time a request has to have left for the second reader to be asked at all: less would end in a timeout that is paid for. */
export const MIN_REVIEW_MS = 45_000;

export type Review = {
  /** Empty only when the reader found nothing. */
  lines: string[];
  costUsd: number;
};

const cut = (text: string): string => (text.length > MAX_LINE_CHARS ? `${text.slice(0, MAX_LINE_CHARS - 1).trimEnd()}…` : text);

function unavailable(reason: string, costUsd: number): Review {
  console.warn(JSON.stringify({ event: "coach_revision_review_unavailable", reason }));
  return { lines: ["The second review couldn't be completed."], costUsd };
}

/**
 * A change to the season, read by a second model that did not write it: what in it neither the athlete's words nor what they did argues for, and what the coach's account of it says that the weeks do not show.
 * It is advisory (DC-K4). A failed check or a claim with an unsupported figure cannot stand in for a finding.
 */
export async function reviewRevision(input: { ask: Ask; today: string; base: Omit<ModelInput, "brief">; reading: RevisionReaderInput; weeksChanged: number; consent: { granted: boolean; garmin?: boolean } }): Promise<Review> {
  let result: CoachResult;
  let prepared;
  try {
    prepared = prepareModelPayload({ ...input.base, brief: revisionReaderBrief(input.reading) }, input.consent);
    result = await input.ask({ system: REVISION_READER_SYSTEM, task: REVISION_READER_TASK, prepared, day: input.today });
  } catch {
    return unavailable("request", 0);
  }
  const read = parseRevisionReading(result.text, prepared.payload.brief);
  if (!("reading" in read)) return unavailable("invalid", result.costUsd);
  const outcome = readingOutcome(read.reading, input.weeksChanged + (input.reading.direction?.length ?? 0));
  const lines = [
    ...outcome.unargued.map((change) => `Check the reason for this change: ${change.what.trim()}`),
    ...(outcome.accountHolds ? [] : read.reading.account.mismatches.map((mismatch) => `Check the plan against the explanation: ${mismatch.trim()}`)),
  ].map(cut);
  if (outcome.unread) lines.push(...unavailable("incomplete", result.costUsd).lines);
  return { lines, costUsd: result.costUsd };
}
