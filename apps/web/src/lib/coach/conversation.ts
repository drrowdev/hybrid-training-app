import type { CoachRunView, StoredNote } from "./coach-state";
import type { StoredReply } from "./reply-store";
import type { OpenReport } from "./follow-up";
import type { PerformanceContext } from "./performance";
import { decisionFamily, decisionModalities, type Commitment } from "./coach-decisions";
import { MAX_REPLY_CHARS } from "./reply-limits";
import type { EvidenceRequest } from "./assessment";
import { addDaysToYmd } from "../dates";

export type ChangeStatus = "awaiting approval" | "accepted" | "declined" | "not applied" | "unknown";

/** What the coach said and asked before, and what the athlete answered and wrote since, as the next note is given it. */
export type Conversation = {
  priorChoices?: { proposedOn: string; change: string; answer: "declined" | "accepted"; coachReason?: string;
    scope?: { modality: string; from: string; until: string }[] }[];
  historicalStatements?: { on: string; text: string; coachAsked?: string }[];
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
    changeStatus?: ChangeStatus;
  }[];
  /** What they wrote that answers none of the questions asked, in the order it was written. */
  theyWrote: { on: string; text: string }[];
};

/** Recent conversation and targeted history have separate budgets. */
export const EARLIER_NOTES = 3;
export const ATHLETE_WORDS = 60;
const ANSWERS_PER_QUESTION = 2;
const RECENT_CHARS = 16_000;
const HISTORY_CHARS = 4_500;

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

export const WORDS_CHARS = MAX_REPLY_CHARS;

const clip = (text: string) => (text.length > WORDS_CHARS ? `${text.slice(0, WORDS_CHARS - 1).trimEnd()}…` : text);
/** The day a stamp falls on, as the athlete lives it when they say which: the notes and the day of the brief are theirs, and a reply written after midnight their time is not the day before. */
export type DayOf = (stamp: string) => string;
const utcDay: DayOf = (stamp) => stamp.slice(0, 10);

export type NoteRun = CoachRunView & { note: StoredNote };
type Recall = {
  changeStatus?: ReadonlyMap<string, ChangeStatus>;
  since: string;
  query: string;
  excludeOlder: ReadonlySet<string>;
  weekStart?: string;
  decisions: readonly Commitment[];
  feedback?: readonly StoredReply[];
};

/** Never clip an athlete's correction to fit the remaining space. */
function withinBudget<T>(rows: readonly T[], chars: number, count: number, contiguous = false) {
  const chosen: T[] = [];
  for (const row of rows) {
    const size = JSON.stringify(row).length + 1;
    if (size > chars) {
      if (contiguous) break;
      continue;
    }
    chosen.push(row);
    chars -= size;
    if (chosen.length === count) break;
  }
  return chosen;
}

/** Rank exact shared terms, discounting ones common to many messages. Never
 * revive a proposal, a closed follow-up, or an answer without its question. */
function olderWords(rows: readonly StoredReply[], notes: readonly NoteRun[], recall: Recall, day: DayOf) {
  const terms = (text: string) => new Set(text.toLowerCase().match(/\p{L}{3,}|\d{4}-\d{2}-\d{2}/gu));
  const wanted = terms(recall.query);
  if (!wanted.size) return [];
  const frequency = new Map<string, number>();
  const statements = rows.flatMap((row): NonNullable<Conversation["historicalStatements"]> => {
    if (row.form || row.followUp || recall.excludeOlder.has(row.id)) return [];
    const on = day(row.recordedAt);
    if (!row.questionId && !row.answers) return [{ on, text: clip(row.text) }];
    const questions = notes.find((run) => run.id === row.noteId)?.note.questions ?? [];
    return questions.flatMap((coachAsked, index) => {
      const question = `q${index}`;
      const text = row.answers?.find((answer) => answer.questionId === question)?.text ?? (row.questionId === question ? row.text : null);
      return text ? [{ on, coachAsked, text: clip(text) }] : [];
    });
  });
  const candidates = statements.toReversed().flatMap((row) => {
    const matches = [...terms(`${row.coachAsked ?? ""} ${row.text}`)].filter((term) => wanted.has(term));
    for (const term of matches) frequency.set(term, (frequency.get(term) ?? 0) + 1);
    if (matches.length < 2 && !matches.some((term) => term.length >= 5 || decisionModalities.some((sport) => sport === term))) return [];
    return [{ row, matches }];
  });
  const ranked = candidates.map(({ row, matches }) => ({
    row, score: matches.reduce((sum, term) => sum + 1 / frequency.get(term)!, 0),
  })).sort((a, b) => b.score - a.score);
  const selected = new Set(withinBudget(ranked.map(({ row }) => row), HISTORY_CHARS, 3));
  return statements.filter((row) => selected.has(row));
}

/** A check can fall due after the note that set it left the recent window.
 * Select the latest review for that decision, not the whole old note. */
export function matchingReviews(notes: readonly NoteRun[], recall: Pick<Recall, "decisions" | "weekStart">, target?: EvidenceRequest) {
  const active = new Set(recall.decisions.map(decisionFamily));
  const seen = new Set<string>();
  const matches = notes.toSorted((a, b) => b.note.asOf.localeCompare(a.note.asOf)).flatMap((run, index) => {
    const { note } = run;
    // Recording the exposure again is not a decision to cancel its check.
    // Older notes kept the review criterion verbatim for an unanswered row.
    const reviews = (note.decisionReviews ?? []).filter((review) => {
      if (review.unreviewed || (review.action === "unknown" && !review.nextCheck && !review.evidence?.length &&
        review.reason === review.decision.review)) return false;
      if (target && (review.decision.modality !== target.modality || (target.slug && target.slug !== review.decision.slug) ||
        (target.from && addDaysToYmd(review.weekStart, 6) < target.from) || (target.until && review.weekStart > target.until))) return false;
      return !seen.has(decisionFamily(review.decision));
    });
    for (const review of reviews) seen.add(decisionFamily(review.decision));
    if (!target && index < EARLIER_NOTES) return [];
    return reviews.flatMap((review) => {
      const due = review.nextCheck?.weekStart === recall.weekStart && !!recall.weekStart;
      if (!target && !due && !active.has(decisionFamily(review.decision))) return [];
      return [{ due, run, review }];
    });
  }).sort((a, b) => Number(b.due) - Number(a.due));
  return matches.slice(0, 3);
}

/** A check-in is attached to its note, not asserted to explain any specific outcome. */
export function reviewNotes(matches: ReturnType<typeof matchingReviews>, feedback: readonly StoredReply[], day: DayOf): Conversation["yourEarlierNotes"] {
  const runs = [...new Set(matches.map(({ run }) => run))];
  const rows = runs.map((run) => {
    const asked = run.note.questions.flatMap((question, index) => {
      const theyAnswered = feedback.flatMap((row) => {
        if (row.noteId !== run.id || row.form || row.followUp || Date.parse(row.recordedAt) < Date.parse(run.createdAt)) return [];
        const answer = row.answers?.find((entry) => entry.questionId === `q${index}`);
        return answer ? [{ on: day(row.recordedAt), text: clip(answer.text) }] : [];
      });
      return theyAnswered.length ? [{ question, theyAnswered }] : [];
    });
    const decisionReviews = matches.filter((item) => item.run === run).map((item) => item.review);
    const note = { writtenOn: run.note.asOf, asked, suggested: null, proposed: null, decisionReviews };
    while (asked.length && JSON.stringify(note).length >= HISTORY_CHARS) asked.pop();
    return note;
  });
  return withinBudget(rows, HISTORY_CHARS, 3).sort((a, b) => a.writtenOn.localeCompare(b.writtenOn));
}

/**
 * The conversation since the notes the coach is given, oldest first, or null when there is none. Of a note it is given what was asked, suggested and proposed, and not what the note said: that is the coach's own account of the week, and a week is read again from the record each time. A question is answered by what the athlete wrote to it; what they wrote to a note and not to a question, or to a note that is not
 * given, is what they wrote. The words are theirs and dated, so that a later one can be read over an earlier one; the notes are the coach's own, and are given as that.
 */
export function conversationOf(notes: readonly NoteRun[], replies: readonly StoredReply[], day: DayOf = utcDay, recall?: Recall): Conversation | null {
  const ordered = notes.toSorted((a, b) => a.note.asOf.localeCompare(b.note.asOf));
  const shown = ordered.slice(-EARLIER_NOTES);
  const matches = recall ? matchingReviews(ordered, recall) : [];
  const recalled = reviewNotes(matches, recall?.feedback ?? [], day);
  const linked = new Set(matches.filter(({ run }) => recalled.some((note) => note.writtenOn === run.note.asOf)).map(({ run }) => run.id));
  const remaining = replies.filter((row) => !(row.noteId && linked.has(row.noteId) && (row.answers || row.questionId)));
  const recent = remaining.filter((row) => !row.form && (!recall || row.recordedAt >= recall.since));
  const answering = new Set<string>();
  const earlier = shown.map((run) => {
    const asked = run.note.questions.map((question, index) => {
      const answers = (reply: StoredReply) => reply.noteId === run.id &&
        (reply.questionId === `q${index}` || reply.answers?.some((answer) => answer.questionId === `q${index}`));
      const mine = recent.filter(answers);
      if (!mine.length && recall?.feedback) mine.push(...recall.feedback.filter(answers));
      for (const reply of mine) answering.add(reply.id);
      return { question, theyAnswered: mine.slice(-ANSWERS_PER_QUESTION).map((reply) => ({ on: day(reply.recordedAt), text: clip(reply.answers?.find((answer) => answer.questionId === `q${index}`)?.text ?? reply.text) })) };
    });
    return { writtenOn: run.note.asOf, asked, suggested: run.note.suggestion, proposed: run.note.change ?? null,
      ...(run.note.change && { changeStatus: recall?.changeStatus?.get(run.id) ?? "unknown" as const }),
      ...(run.note.decisionReviews?.length ? { decisionReviews: run.note.decisionReviews } : {}) };
  }).filter((entry) => entry.asked.length > 0 || entry.suggested !== null || entry.proposed !== null || entry.decisionReviews?.length);
  const ordinary = recent.filter((reply) => !answering.has(reply.id)).slice(-ATHLETE_WORDS);
  const messages = ordinary.map((reply) => ({ on: day(reply.recordedAt), text: clip(reply.text) }));
  const wrote = withinBudget(messages.toReversed(), RECENT_CHARS, ATHLETE_WORDS, true).reverse();
  const visible = new Set(ordinary.slice(ordinary.length - wrote.length));
  const historical = recall ? olderWords(remaining.filter((row) => !answering.has(row.id) && !visible.has(row)), ordered, recall, day) : [];
  const yourEarlierNotes = [...recalled, ...earlier];
  return !yourEarlierNotes.length && !wrote.length && !historical.length ? null :
    { yourEarlierNotes, theyWrote: wrote, ...(historical.length ? { historicalStatements: historical } : {}) };
}

/**
 * The same payload with what the coach wrote before taken out of the conversation, for finding the figures in a note that are not in what the athlete's record gave it. What the athlete wrote stays: it is theirs. The
 * coach's own questions, advice and proposals are its words and not a source, so a figure it repeats from them is still one the record did not give.
 */
export function withoutCoachsWords(body: string): string {
  try {
    type Given = { evidence?: unknown; earlierPractice?: { prescribed?: unknown }[]; historicalStatements?: { coachAsked?: string }[];
      raceReviews?: { comparisons?: { differenceSeconds: number; earlierMeanSeconds: number }[] }[];
      performance?: { question?: unknown; ref?: string }[]; blockReview?: unknown; races?: { prior?: unknown }[]; racePreparation?: { previous?: unknown; learning?: unknown }[];
      openReports?: { coachAsked?: unknown; ref?: string }[]; yourEarlierNotes?: { asked?: { question?: unknown }[]; suggested?: unknown; proposed?: unknown }[] };
    const payload = JSON.parse(body) as { brief?: { training?: Record<string, Given & { conversation?: Given; revising?: { conversation?: Given; yourEarlierTradeoffs?: unknown }; block?: { intent?: unknown; levers?: unknown } }> } };
    const training = payload.brief?.training;
    if (training) delete training.firstDraft;
    if (training?.assessment) delete training.assessment.evidence;
    for (const part of [training?.weekly, training?.week, training?.roadmap]) {
      for (const row of part?.earlierPractice ?? []) delete row.prescribed;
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
      for (const statement of conversation?.historicalStatements ?? []) delete statement.coachAsked;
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
      if (key === "rejectedProposals" || key === "priorChoices" || key === "answeredChanges" || key === "decisionReviews" || key === "followUps" || key === "sameDecisionAs" || key === "weeklyAdjustment") return undefined;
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
