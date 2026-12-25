import type { CoachRunView, StoredNote } from "./coach-state";
import type { StoredReply } from "./reply-store";
import type { OpenReport } from "./follow-up";
import type { PerformanceContext } from "./performance";
import type { Commitment } from "./coach-decisions";

/** What the coach said and asked before, and what the athlete answered and wrote since, as the next note is given it. */
export type Conversation = {
  priorChoices?: { proposedOn: string; change: string; answer: "declined" | "accepted"; coachReason?: string }[];
  performance?: PerformanceContext[];
  blockReview?: StoredNote["blockReview"];
  openReports?: OpenReport[];
  rejectedProposals?: { on: string; request: string }[];
  yourEarlierNotes: {
    writtenOn: string;
    decisionReviews?: StoredNote["decisionReviews"];
    asked: { question: string; theyAnswered: { on: string; text: string }[] }[];
    suggested: string | null;
    proposed: string | null;
  }[];
  /** What they wrote that answers none of the questions asked, in the order it was written. */
  theyWrote: { on: string; text: string }[];
};

/** How many earlier notes, and how many of the athlete's words, the next note is given, and how much of each. The words are a count and run out before the notes' time does: a burst of messages pushes the week's earlier ones out, so the count is high enough for a note, written once a week, to see the weeks it reads. */
export const EARLIER_NOTES = 3;
export const ATHLETE_WORDS = 60;
const ANSWERS_PER_QUESTION = 2;

/** A single prescription may occur in every forecast, prior note and
 * observation. Share exact matches only; never share the outcome rows. */
export function decisionReferences(history: readonly { decision: Commitment }[] = [], conversation?: Conversation | null) {
  const key = (item: Commitment) => JSON.stringify(Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))));
  const sources = new Map<string, string>();
  history.forEach(({ decision }, i) => sources.set(key(decision), `decisionHistory[${i}].decision`));
  const reference = (decision: Commitment, path?: string) => {
    const id = key(decision);
    const source = sources.get(id);
    if (source) return { sameDecisionAs: source };
    if (path) sources.set(id, path);
    return decision;
  };
  return { reference, conversation: conversation && { ...conversation,
    yourEarlierNotes: conversation.yourEarlierNotes.map((note) => !note.decisionReviews ? note : { ...note,
      decisionReviews: note.decisionReviews.map((row) => ({ ...row, decision: reference(row.decision) })) }) } };
}

/** A message is given whole up to this many characters: enough for a report of an injury in the athlete's own words, with where it is, what brings it on and how long, which a shorter cut would lose the end of. */
export const WORDS_CHARS = 1000;

const clip = (text: string) => (text.length > WORDS_CHARS ? `${text.slice(0, WORDS_CHARS - 1).trimEnd()}…` : text);
/** The day a stamp falls on, as the athlete lives it when they say which: the notes and the day of the brief are theirs, and a reply written after midnight their time is not the day before. */
export type DayOf = (stamp: string) => string;
const utcDay: DayOf = (stamp) => stamp.slice(0, 10);

/**
 * The conversation since the notes the coach is given, oldest first, or null when there is none. Of a note it is given what was asked, suggested and proposed, and not what the note said: that is the coach's own account of the week, and a week is read again from the record each time. A question is answered by what the athlete wrote to it; what they wrote to a note and not to a question, or to a note that is not
 * given, is what they wrote. The words are theirs and dated, so that a later one can be read over an earlier one; the notes are the coach's own, and are given as that.
 */
export function conversationOf(notes: readonly (CoachRunView & { note: StoredNote })[], replies: readonly StoredReply[], day: DayOf = utcDay): Conversation | null {
  const shown = [...notes].sort((a, b) => a.note.asOf.localeCompare(b.note.asOf)).slice(-EARLIER_NOTES);
  const answering = new Set<string>();
  const earlier = shown.map((run) => {
    const asked = run.note.questions.map((question, index) => {
      const mine = replies.filter((reply) => reply.noteId === run.id && (reply.questionId === `q${index}` || reply.answers?.some((answer) => answer.questionId === `q${index}`)));
      for (const reply of mine) answering.add(reply.id);
      return { question, theyAnswered: mine.slice(-ANSWERS_PER_QUESTION).map((reply) => ({ on: day(reply.recordedAt), text: clip(reply.answers?.find((answer) => answer.questionId === `q${index}`)?.text ?? reply.text) })) };
    });
    return { writtenOn: run.note.asOf, asked, suggested: run.note.suggestion, proposed: run.note.change ?? null,
      ...(run.note.decisionReviews?.length ? { decisionReviews: run.note.decisionReviews } : {}) };
  }).filter((entry) => entry.asked.length > 0 || entry.suggested !== null || entry.proposed !== null || entry.decisionReviews?.length);
  const wrote = replies.filter((reply) => !answering.has(reply.id)).slice(-ATHLETE_WORDS).map((reply) => ({ on: day(reply.recordedAt), text: clip(reply.text) }));
  return earlier.length === 0 && wrote.length === 0 ? null : { yourEarlierNotes: earlier, theyWrote: wrote };
}

/**
 * The same payload with what the coach wrote before taken out of the conversation, for finding the figures in a note that are not in what the athlete's record gave it. What the athlete wrote stays: it is theirs. The
 * coach's own questions, advice and proposals are its words and not a source, so a figure it repeats from them is still one the record did not give.
 */
export function withoutCoachsWords(body: string): string {
  try {
    type Given = { raceReviews?: { comparisons?: { differenceSeconds: number; earlierMeanSeconds: number }[] }[];
      performance?: { question?: unknown; ref?: string }[]; blockReview?: unknown; races?: { prior?: unknown }[]; racePreparation?: { previous?: unknown; learning?: unknown }[];
      openReports?: { coachAsked?: unknown; ref?: string }[]; yourEarlierNotes?: { asked?: { question?: unknown }[]; suggested?: unknown; proposed?: unknown }[] };
    const payload = JSON.parse(body) as { brief?: { training?: Record<string, Given & { conversation?: Given; revising?: { conversation?: Given; yourEarlierTradeoffs?: unknown }; block?: { intent?: unknown; levers?: unknown } }> } };
    const training = payload.brief?.training;
    if (training) delete training.firstDraft;
    for (const part of [training?.weekly, training?.week, training?.roadmap]) {
      if (!part || !("raceReviews" in part)) continue;
      // Only the computed split values survive. Prior advice and labels cannot verify a claim.
      const reviews = Array.isArray(part.raceReviews) ? part.raceReviews : [];
      const comparisons = reviews.flatMap((review) => Array.isArray(review?.comparisons) ? review.comparisons : []);
      delete part.raceReviews;
      if (comparisons.length) Object.assign(part, { splitEvidence: comparisons.map(({ differenceSeconds, earlierMeanSeconds }) =>
        ({ differenceSeconds, earlierMeanSeconds })) });
    }
    for (const race of training?.weekly?.races ?? []) delete race.prior;
    for (const event of training?.weekly?.racePreparation ?? []) {
      delete event.previous;
      delete event.learning;
    }
    for (const block of [training?.weekly?.block, training?.week?.block]) {
      if (!block) continue;
      delete block.intent;
      delete block.levers;
    }
    const revising = training?.roadmap?.revising;
    if (revising) delete revising.yourEarlierTradeoffs;
    const conversations = [training?.pastConversation, revising?.conversation, ...Object.values(training ?? {}).map((part) => part?.conversation)];
    for (const conversation of conversations) {
      if (conversation) delete conversation.blockReview;
      for (const finding of conversation?.performance ?? []) {
        delete finding.question;
        delete finding.ref;
      }
      for (const report of conversation?.openReports ?? []) {
        delete report.coachAsked;
        delete report.ref;
      }
      for (const note of conversation?.yourEarlierNotes ?? []) {
        delete note.suggested;
        delete note.proposed;
        for (const asked of note.asked ?? []) delete asked.question;
      }
    }
    // Only the measured/scheduled comparison is evidence, not the Coach's
    // own explanation or the minimum it hoped to reach.
    return JSON.stringify(payload, (key, value: unknown) => {
      if (key === "priorChoices" || key === "answeredChanges" || key === "decisionReviews" || key === "followUps" || key === "sameDecisionAs" || key === "weeklyAdjustment") return undefined;
      if (key === "decisions" && Array.isArray(value) && value.some((entry) => entry?.metric && entry?.expected)) return undefined;
      if (key === "commitments" && Array.isArray(value) && value.some((entry) =>
        entry?.expected || entry?.decision?.metric || entry?.decision?.sameDecisionAs || entry?.sameDecisionAs)) return undefined;
      if (key === "decision" && value && typeof value === "object" && "metric" in value) return undefined;
      return value;
    });
  } catch {
    return body;
  }
}

/** The oldest day the replies given with the notes are from: the day the oldest of the notes was written, so that what was written before them is not a part of this. */
export function conversationSince(notes: readonly CoachRunView[]): string | null {
  const oldest = [...notes].sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
  return oldest ? oldest.createdAt : null;
}
