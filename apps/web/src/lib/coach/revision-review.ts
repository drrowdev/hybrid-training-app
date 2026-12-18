import { prepareModelPayload, type ModelInput } from "./outbound";
import type { CoachResult } from "./provider";
import { parseRevisionReading, readingOutcome, REVISION_READER_SYSTEM, REVISION_READER_TASK, revisionReaderBrief, type RevisionReaderInput } from "./revision-reader";
import { numbersNotGiven } from "./weekly-note";
import { noRecordOf } from "./week-words";
import type { Ask } from "./week-run";

/** The most lines the second reader adds to what the athlete is shown of a change. */
export const MAX_REVIEW_LINES = 3;

/** The longest a line of the reader's is kept, so that one that runs on is not shown whole. */
const MAX_LINE_CHARS = 280;

/** The time a request has to have left for the second reader to be asked at all: less would end in a timeout that is paid for. */
export const MIN_REVIEW_MS = 45_000;

export type Review = {
  /** What the athlete is shown beside the change, each as a line of its own; empty when the reader found nothing or could not be read. */
  lines: string[];
  costUsd: number;
};

const cut = (text: string): string => (text.length > MAX_LINE_CHARS ? `${text.slice(0, MAX_LINE_CHARS - 1).trimEnd()}…` : text);

/**
 * A change to the season, read by a second model that did not write it: what in it neither the athlete's words nor what they did argues for, and what the coach's account of it says that the weeks do not show.
 * It is shown and nothing more (DC-K4): the change stands as the checks accepted it, the athlete decides, and a reader that fails, says nothing or cannot be read leaves the change as it was. A figure in
 * a line that nothing the reader was given holds is said so beside it, as in the coach's answers.
 */
export async function reviewRevision(input: { ask: Ask; today: string; base: Omit<ModelInput, "brief">; reading: RevisionReaderInput; weeksChanged: number; consent: { granted: boolean; garmin?: boolean } }): Promise<Review> {
  let result: CoachResult;
  let given: string;
  try {
    const prepared = prepareModelPayload({ ...input.base, brief: revisionReaderBrief(input.reading) }, input.consent);
    given = prepared.body;
    result = await input.ask({ system: REVISION_READER_SYSTEM, task: REVISION_READER_TASK, prepared, day: input.today });
  } catch {
    return { lines: [], costUsd: 0 };
  }
  const read = parseRevisionReading(result.text);
  if (!("reading" in read)) return { lines: [], costUsd: result.costUsd };
  const outcome = readingOutcome(read.reading, input.weeksChanged);
  // A reader that listed no change for weeks that differ has not checked anything, and says nothing.
  if (outcome.unread) return { lines: [], costUsd: result.costUsd };
  const said = [
    ...outcome.unargued.map((change) => `${change.what.trim().replace(/[.\s]+$/, "")}: nothing you said or did argues for it.`),
    ...(outcome.accountHolds ? [] : read.reading.account.mismatches.map((mismatch) => mismatch.trim())),
  ];
  const lines = said.slice(0, MAX_REVIEW_LINES).map((line) => {
    const figures = numbersNotGiven({ summary: line, questions: [], suggestion: null }, given);
    return figures.length > 0 ? `${cut(line)} ${noRecordOf(figures)}` : cut(line);
  });
  return { lines, costUsd: result.costUsd };
}
