"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ReactElement } from "react";
import { dismissCoachReply, dismissCoachSuggestion, markCoachSeen } from "@/lib/coach/actions";
import type { CoachPageModel } from "@/lib/coach/page-model";
import type { WeekWriteConfirm } from "@/lib/coach/week-write";
import type { WorkoutEdit } from "@/lib/coach/workout-edit";
import { CoachPage } from "./CoachPage";
import { readImage } from "./coach-image";
import { useReducedMotion } from "./coach-motion";
import { applyOutcomeOf, editOutcomeOf, outcomeOf, replyOutcomeOf, swimOutcomeOf, swimProgressionOutcomeOf, swimProgressionRequestOf, swimResultOutcomeOf, swimResultRequestOf, undoOutcomeOf, weekOutcomeOf, type EditOutcome, type WeekReviewView, type WeekWrittenView } from "./coach-view";
import { liveThread, type LiveNotice } from "./live-thread";

/** How often the page asks for what the coach has kept while a note is being written and this device did not ask for it. */
const POLL_MS = 6000;

type Notice = LiveNotice;
type Sent = { text: string; quote: string | null };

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
export function CoachLive({ model }: { model: CoachPageModel }): ReactElement {
  const router = useRouter();
  const reduced = useReducedMotion();
  const [refreshing, startTransition] = useTransition();
  const [busy, setBusy] = useState(false);
  const [planning, setPlanning] = useState<"week" | "swims" | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<Sent | null>(null);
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

  // Laying out the week, or planning the swims, is asked for with the same care as a note: one request at a time, and one line to say how it went.
  const plan = async (what: "week" | "swims") => {
    if (busy || planning || model.writing) return;
    setPlanning(what);
    setNotice(null);
    const answer = await post(what === "week" ? "/api/coach/week" : "/api/coach/swim");
    const outcome = what === "week" ? weekOutcomeOf(answer.status, answer.body, model.resumes) : swimOutcomeOf(answer.status, answer.body, model.resumes);
    setPlanning(null);
    if (outcome.notice) say(outcome.notice.tone, outcome.notice.text);
    if (outcome.refresh) refresh();
  };

  // The newest note's questions are the ones that can be answered, and the question quoted is the one the server kept.
  const questionText = (questionId: string | null): string | null => {
    const latest = model.thread.find((item) => item.kind === "note");
    return questionId && latest?.kind === "note" ? latest.note.questions.find((question) => question.id === questionId)?.text ?? null : null;
  };

  /** Resolves to whether the words were sent, so that when they were not they go back in the field. */
  const send = async ({ text, questionId, quote }: { text: string; questionId: string | null; quote?: string }): Promise<boolean> => {
    setNotice(null);
    setSent({ text, quote: quote ?? questionText(questionId) });
    setSending(true);
    const answer = await post("/api/coach/tell", { text, noteId: model.latestNoteId, questionId });
    const outcome = replyOutcomeOf(answer.status, answer.body, model.resumes);
    setSending(false);
    if (outcome.notice) say(outcome.notice.tone, outcome.notice.text);
    if (outcome.sent) refresh();
    else setSent(null);
    return outcome.sent;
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

  const notNow = (proposalId: string): void => {
    setClosed((current) => new Map(current).set(proposalId, "dismissed"));
    dismissCoachReply(proposalId).then(refresh, () => {
      setClosed((current) => { const next = new Map(current); next.delete(proposalId); return next; });
      say("warn", "Couldn't save that. Try again.");
    });
  };

  const thread = liveThread(model.thread, { sent, sending, refreshing, working: busy || planning !== null, notice, dismissed, closed, undoable, reviews, written });
  const writing = busy || model.writing;
  return (
    <CoachPage
      status={busy ? { tone: "busy", text: "Writing note" } : model.status}
      writing={writing}
      planning={planning !== null}
      planningSwim={planning === "swims"}
      thread={thread}
      season={model.season}
      enabled={model.enabled}
      canPlan={model.canPlan}
      planAgain={model.planAgain}
      canPlanSwim={model.canPlanSwim}
      handlers={{
        onWrite: () => void write(),
        onPlan: () => void plan("week"),
        onPlanSwim: () => void plan("swims"),
        onSend: send,
        onReadImage: (image) => readImage(image, model.resumes),
        onApply: apply,
        onNotNow: notNow,
        onUndo: undo,
        onEdit: edit,
        onRecordSwim: (activityId, workoutId, rpe) => swimResult(swimResultRequestOf({ action: "record", activityId, workoutId, rpe })),
        onDeclineSwim: (activityId) => swimResult(swimResultRequestOf({ action: "decline", activityId })),
        onSwimEffort: (planId, week, rpe) => swimProgression(swimProgressionRequestOf({ action: "effort", planId, week, rpe })),
        onSwimEffortSkip: (planId, week) => swimProgression(swimProgressionRequestOf({ action: "skip", planId, week })),
        onSwimDecide: (planId, proposalId, choice) => swimProgression(swimProgressionRequestOf({ action: choice, planId, proposalId })),
        onDismissSuggestion: (noteId) => {
          setDismissed((current) => new Set(current).add(noteId));
          void dismissCoachSuggestion(noteId);
        },
      }}
    />
  );
}
