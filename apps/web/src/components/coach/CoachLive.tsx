"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ReactElement } from "react";
import { dismissCoachReply, dismissCoachSuggestion, markCoachSeen } from "@/lib/coach/actions";
import type { CoachPageModel } from "@/lib/coach/page-model";
import type { Tell } from "@/lib/coach/tell";
import type { WeekWriteConfirm } from "@/lib/coach/week-write";
import type { WorkoutEdit } from "@/lib/coach/workout-edit";
import { CoachPage, type CoachPageProps } from "./CoachPage";
import type { NoteAnswer } from "@/lib/coach/reply-store";
import type { ReviewStatus } from "@/lib/coach/review-jobs";
import { readImage } from "./coach-image";
import { useReducedMotion } from "./coach-motion";
import { applyOutcomeOf, changeOutcomeOf, editOutcomeOf, effortOutcomeOf, effortRequestOf, outcomeOf, planTheWeek, replyOutcomeOf, sendCoachCommand, SWIM_OFFER_ID, swimAnswerOutcomeOf, swimProgressionOutcomeOf, swimProgressionRequestOf, swimResultOutcomeOf, swimResultRequestOf, undoOutcomeOf, type ChangeResult, type EditOutcome, type WeekReviewView, type WeekWrittenView } from "./coach-view";
import type { SwimAnswer } from "@/lib/coach/swim-questions";
import { liveThread, type LiveNotice } from "./live-thread";

/** How often the page asks for what the coach has kept while a note is being written and this device did not ask for it. */
const POLL_MS = 6000;

type Notice = LiveNotice;
type Sent = { text: string; quote: string | null };
const isQueued = (body: unknown) => typeof body === "object" && body !== null && "kind" in body && body.kind === "review_queued";

const post = async (url: string, body?: unknown): Promise<{ status: number; body: unknown }> => {
  try {
    const response = await fetch(url, { method: "POST", ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json().catch(() => null) };
  } catch {
    // The request never reached the server; no answer is read as one that failed.
    return { status: 0, body: null };
  }
};

/**
 * The coach page on real data. The server works out what is shown; this holds only what is in flight: a request for a note or a reply, the one line that says how it went, and what the athlete has
 * just decided that the server has not yet shown back.
 */
export function CoachLive({ model, history, review }: { model: CoachPageModel; history?: CoachPageProps["history"]; review?: ReviewStatus | null }): ReactElement {
  const router = useRouter();
  const reduced = useReducedMotion();
  const [refreshing, startTransition] = useTransition();
  const [busy, setBusy] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<Sent | null>(null);
  const [reviewMessage, setReviewMessage] = useState<Sent | null>(null);
  if (!review?.active && !sending && !refreshing && reviewMessage) setReviewMessage(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const [closed, setClosed] = useState<ReadonlyMap<string, "applied" | "dismissed" | "undone" | "returned">>(new Map());
  const [undoable, setUndoable] = useState<ReadonlySet<string>>(new Set());
  const [reviews, setReviews] = useState<ReadonlyMap<string, WeekReviewView>>(new Map());
  const [written, setWritten] = useState<ReadonlyMap<string, WeekWrittenView>>(new Map());
  const notices = useRef(0);

  // A note that arrives ends the wait and answers any line about the last attempt.
  const [seenNote, setSeenNote] = useState(model.latestNoteId);
  if (seenNote !== model.latestNoteId) {
    setSeenNote(model.latestNoteId);
    setBusy(false);
    setNotice(null);
  }

  const { unreadNoteId } = model;
  useEffect(() => {
    if (unreadNoteId) void markCoachSeen(unreadNoteId);
  }, [unreadNoteId]);

  const waiting = model.writing && !busy;
  useEffect(() => {
    if (!review?.active) return;
    const controller = new AbortController();
    let timer: number;
    const check = async () => {
      try {
        const response = await fetch("/api/coach/tell", { cache: "no-store", signal: controller.signal });
        const status = response.ok ? await response.json() : null;
        if (response.status === 401 || status?.active === false || (status?.active && !!status.checking !== !!review?.checking)) {
          startTransition(() => router.refresh());
          return;
        }
      } catch {
        if (controller.signal.aborted) return;
      }
      timer = window.setTimeout(check, POLL_MS);
    };
    timer = window.setTimeout(check, POLL_MS);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [review?.active, review?.checking, router]);
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => startTransition(() => router.refresh()), POLL_MS);
    return () => window.clearInterval(timer);
  }, [waiting, router]);

  const say = (tone: Notice["tone"], text: string) => setNotice({ id: ++notices.current, tone, text });
  const refresh = () => startTransition(() => router.refresh());

  // What was just sent is shown until the page has been read back with it, and not again on a later refresh.
  const wasRefreshing = useRef(false);
  useEffect(() => {
    if (wasRefreshing.current && !refreshing && !sending) setSent(null);
    wasRefreshing.current = refreshing;
  }, [refreshing, sending]);

  const write = async () => {
    if (busy || planning || model.writing) return;
    // With the coach off there is nothing to ask: show the card that says so and where to turn it on.
    if (!model.enabled) {
      document.querySelector('[data-testid="coach-off"]')?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "center" });
      return;
    }
    setBusy(true);
    setNotice(null);
    const answer = await post("/api/coach/note");
    const outcome = outcomeOf(answer.status, answer.body, model.resumes);
    setBusy(false);
    if (outcome.notice) say(outcome.notice.tone, outcome.notice.text);
    if (outcome.refresh) refresh();
  };

  // Planning the week is asked for with the same care as a note: one request at a time, and one line to say how it went. A week with swimming in it and no swimming plan asks for the plan first, since the plan sets the week's swims: it is
  // made with the week and shown in it, and the coach's questions, when it has any, come before the week.
  const plan = async () => {
    if (busy || planning || model.writing) return;
    setPlanning(true);
    setNotice(null);
    const outcome = await planTheWeek({ swimFirst: model.canPlanSwim, reviewDue: model.reviewDue, resumes: model.resumes, post });
    setPlanning(false);
    if (outcome.notice) say(outcome.notice.tone, outcome.notice.text);
    if (outcome.refresh) refresh();
  };

  // The swims are written again for the pool the athlete has said they swim in now. They are the week's swims, so they are asked for first and the week is laid out around them, as when the week is planned with no swimming plan: the athlete accepts them in the week's card.
  const planSwim = async (): Promise<void> => {
    if (busy || planning || model.writing) return;
    setPlanning(true);
    setNotice(null);
    const outcome = await planTheWeek({ swimFirst: true, reviewDue: model.reviewDue, resumes: model.resumes, post });
    setPlanning(false);
    if (outcome.notice) say(outcome.notice.tone, outcome.notice.text);
    if (outcome.refresh) refresh();
  };

  // The newest note's questions are the ones that can be answered, and the question quoted is the one the server kept.
  const questionText = (questionId: string | null): string | null => {
    const latest = model.thread.find((item) => item.kind === "note");
    return questionId && latest?.kind === "note" ? latest.note.questions.find((question) => question.id === questionId)?.text ?? null : null;
  };

  /** Resolves to whether the words were sent, so that when they were not they go back in the field. */
  const send = async ({ text, questionId, quote, answers, noteId, proposalId }: { text: string; questionId: string | null; quote?: string; answers?: NoteAnswer[]; noteId?: string; proposalId?: string }): Promise<boolean> => {
    setNotice(null);
    const message = { text, quote: quote ?? questionText(questionId) };
    setSent(message);
    setSending(true);
    const answer = await sendCoachCommand(post, "/api/coach/tell", proposalId ? { text, discussId: proposalId } :
      { text, noteId: noteId ?? model.latestNoteId, ...(answers ? { answers } : { questionId }) }, model.resumes);
    const outcome = replyOutcomeOf(answer.status, answer.body, model.resumes);
    if (outcome.sent && isQueued(answer.body)) setReviewMessage(message);
    setSending(false);
    if (outcome.notice) say(outcome.notice.tone, outcome.notice.text);
    if (outcome.sent) refresh();
    else setSent(null);
    return outcome.sent;
  };

  /** The changes a form in the Coach view made, applied, with what came of them. Resolves to what the athlete is told. */
  const change = async (tells: Tell[]): Promise<ChangeResult> => {
    setNotice(null);
    const answer = await sendCoachCommand(post, "/api/coach/change", { tells }, model.resumes);
    const outcome = changeOutcomeOf(answer.status, answer.body, model.resumes);
    if (outcome.done) refresh();
    return outcome;
  };

  /** Puts back the last change a form made, while nothing has changed since. */
  const undoChange = async (proposalId: string): Promise<ChangeResult> => {
    const answer = await post("/api/coach/undo", { proposalId });
    const outcome = undoOutcomeOf(answer.status, answer.body);
    if (outcome.undone) refresh();
    return outcome.undone ? { done: true, lines: [{ tone: "ok", text: "Undone" }], undoId: null } : { done: false, lines: [{ tone: "warn", text: outcome.notice?.text ?? "Couldn't undo that. Try again." }], undoId: null };
  };

  const build = async (buildId: string, weeklyHours: number | null, weeks?: number): Promise<void> => {
    setNotice(null);
    const answer = await sendCoachCommand(post, "/api/coach/tell", { buildId, weeklyHours, weeks }, model.resumes);
    const outcome = replyOutcomeOf(answer.status, answer.body, model.resumes);
    if (outcome.notice) say(outcome.notice.tone, outcome.notice.text);
    if (outcome.sent) refresh();
  };

  const retry = async (retryId: string, revision?: string): Promise<boolean> => {
    setNotice(null);
    if (revision) setSent({ text: revision, quote: null });
    setSending(true);
    const answer = await sendCoachCommand(post, "/api/coach/tell", { retryId, ...(revision ? { revision } : {}) }, model.resumes);
    setSending(false);
    if (revision && isQueued(answer.body)) setReviewMessage({ text: revision, quote: null });
    const outcome = replyOutcomeOf(answer.status, answer.body, model.resumes);
    if (outcome.notice) say(outcome.notice.tone, outcome.notice.text);
    if (outcome.sent) refresh();
    else setSent(null);
    return outcome.sent && !outcome.notice;
  };

  const apply = async (proposalId: string, confirm?: WeekWriteConfirm): Promise<void> => {
    setNotice(null);
    const answer = await post("/api/coach/apply", { proposalId, ...(confirm ? { confirm } : {}) });
    const outcome = applyOutcomeOf(answer.status, answer.body);
    if (outcome.notice) say(outcome.notice.tone, outcome.notice.text);
    if (outcome.review) {
      setReviews((current) => new Map(current).set(proposalId, outcome.review!));
      return;
    }
    if (outcome.applied) {
      setClosed((current) => new Map(current).set(proposalId, "applied"));
      if (outcome.undoable) setUndoable((current) => new Set(current).add(proposalId));
      if (outcome.written) setWritten((current) => new Map(current).set(proposalId, outcome.written!));
    }
    refresh();
  };

  const undo = async (proposalId: string): Promise<void> => {
    setNotice(null);
    const answer = await post("/api/coach/undo", { proposalId });
    const outcome = undoOutcomeOf(answer.status, answer.body);
    if (outcome.notice) say(outcome.notice.tone, outcome.notice.text);
    // A workout that came back as a card is drawn as that card when the page is read back, and the one put back is out of the way until then.
    if (outcome.undone) setClosed((current) => new Map(current).set(proposalId, outcome.returned ? "returned" : "undone"));
    refresh();
  };

  const edit = async (proposalId: string, change: WorkoutEdit): Promise<EditOutcome["result"]> => {
    setNotice(null);
    const answer = await post("/api/coach/edit", { proposalId, edit: change });
    const outcome = editOutcomeOf(answer.status, answer.body);
    if (outcome.notice) say(outcome.notice.tone, outcome.notice.text);
    if (outcome.result !== "failed") refresh();
    return outcome.result;
  };

  // A watch swim is recorded as a swim of the plan with the effort they gave it, or put aside: the thread is read again, and the swim is no longer in it.
  const swimResult = async (body: Record<string, unknown>): Promise<void> => {
    setNotice(null);
    const answer = await post("/api/coach/swim/result", body);
    const outcome = swimResultOutcomeOf(answer.status, answer.body);
    if (outcome.notice) say(outcome.notice.tone, outcome.notice.text);
    if (outcome.refresh) refresh();
  };

  // The week of swims just ended is given an effort, the question is put aside, or the module's recommendation for the week ahead is decided: the thread is read again, and the card is no longer in it.
  const swimProgression = async (body: Record<string, unknown>): Promise<void> => {
    setNotice(null);
    const answer = await post("/api/coach/swim/progression", body);
    const outcome = swimProgressionOutcomeOf(answer.status, answer.body);
    if (outcome.notice) say(outcome.notice.tone, outcome.notice.text);
    if (outcome.refresh) refresh();
  };

  // A run or ride is given an effort, which its row then shows without the thread being read again, or the ones shown are put aside, which takes the card away. Resolves to whether it was saved.
  const effort = async (body: Record<string, unknown>): Promise<boolean> => {
    setNotice(null);
    const answer = await post("/api/coach/effort", body);
    const outcome = effortOutcomeOf(answer.status, answer.body);
    if (outcome.notice) say(outcome.notice.tone, outcome.notice.text);
    if (outcome.refresh) refresh();
    return outcome.saved;
  };

  // The coach's questions about how they swim are answered in one form: the answers are kept as their words, and the week they were asked for goes on being planned, with the swimming plan first.
  const swimAnswer = async (answer: SwimAnswer): Promise<void> => {
    setNotice(null);
    const kept = await post("/api/coach/swim/answer", answer);
    const outcome = swimAnswerOutcomeOf(kept.status, kept.body);
    if (!outcome.kept) {
      if (outcome.notice) say(outcome.notice.tone, outcome.notice.text);
      return;
    }
    setPlanning(true);
    const planned = await planTheWeek({ swimFirst: true, resumes: model.resumes, post });
    setPlanning(false);
    if (planned.notice) say(planned.notice.tone, planned.notice.text);
    refresh();
  };

  const notNow = (proposalId: string): void => {
    setClosed((current) => new Map(current).set(proposalId, "dismissed"));
    // The offer to write the swims again was never kept, so there is nothing to save: it is put away until the page is opened again.
    if (proposalId === SWIM_OFFER_ID) return;
    dismissCoachReply(proposalId).then(refresh, () => {
      setClosed((current) => { const next = new Map(current); next.delete(proposalId); return next; });
      say("warn", "Couldn't save that. Try again.");
    });
  };

  const thread = liveThread(model.thread, { sent: sent ?? (review?.active ? reviewMessage : null), sending, refreshing, working: busy || planning, notice, dismissed, closed, undoable, reviews, written,
    ...(review?.active ? { reviewing: review.checking ? "checking" : "reviewing" } : {}) });
  if (review?.outcome && !sending) {
    const failure = replyOutcomeOf(200, review.outcome, model.resumes).notice;
    if (failure && notice?.text !== failure.text) thread.splice(notice ? 1 : 0, 0, { kind: "notice", id: review.id, ...failure, ...(review.resumable ? { retryJob: "review" } : {}) });
  }
  const resumeReview = async () => {
    if (!review?.resumable || sending || refreshing) return;
    setNotice(null);
    setSending(true);
    const answer = await post("/api/coach/tell", { resumeReviewId: review.id });
    setSending(false);
    const outcome = replyOutcomeOf(answer.status, answer.body, model.resumes);
    if (outcome.notice) say(outcome.notice.tone, outcome.notice.text);
    refresh();
  };
  const writing = busy || model.writing;
  return (
    <CoachPage
      status={review?.active ? { tone: "busy", text: "Reviewing plan" } : busy ? { tone: "busy", text: "Reviewing training" } : model.status}
      writing={writing}
      planning={planning}
      thread={thread}
      overview={model.overview}
      enabled={model.enabled}
      canPlan={model.canPlan}
      planWeekLabel={model.planWeekLabel}
      planAgain={model.planAgain}
      history={history}
      handlers={{
        onWrite: () => void write(),
        onResumeReview: resumeReview,
        onPlan: () => void plan(),
        onSend: send,
        onAnswers: async (noteId, answers) => {
          const note = model.thread.find((item) => item.kind === "note" && item.id === noteId);
          const text = answers.map((answer) => `${note?.kind === "note" ? note.note.questions.find((question) => question.id === answer.questionId)?.text ?? "" : ""}\n${answer.text}`).join("\n\n");
          return send({ text, questionId: null, answers, noteId });
        },
        onChange: change,
        onUndoChange: undoChange,
        onReadImage: (image) => readImage(image, model.resumes),
        onApply: apply,
        onBuild: build,
        onRetry: model.enabled ? retry : undefined,
        onNotNow: notNow,
        onUndo: undo,
        onEdit: edit,
        onRecordSwim: (activityId, workoutId, rpe) => swimResult(swimResultRequestOf({ action: "record", activityId, workoutId, rpe })),
        onDeclineSwim: (activityId) => swimResult(swimResultRequestOf({ action: "decline", activityId })),
        onSwimEffort: (planId, week, rpe) => swimProgression(swimProgressionRequestOf({ action: "effort", planId, week, rpe })),
        onSwimEffortSkip: (planId, week) => swimProgression(swimProgressionRequestOf({ action: "skip", planId, week })),
        onSwimDecide: (planId, proposalId, choice) => swimProgression(swimProgressionRequestOf({ action: choice, planId, proposalId })),
        onRateEffort: (activityId, rpe) => effort(effortRequestOf({ action: "rate", activityId, rpe })),
        onSkipEffort: async (activityIds) => { await effort(effortRequestOf({ action: "skip", activityIds })); },
        onSwimAnswer: swimAnswer,
        onPlanSwim: planSwim,
        onDismissSuggestion: (noteId) => {
          setDismissed((current) => new Set(current).add(noteId));
          void dismissCoachSuggestion(noteId);
        },
      }}
    />
  );
}
