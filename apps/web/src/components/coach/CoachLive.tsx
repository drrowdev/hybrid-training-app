"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ReactElement } from "react";
import { dismissCoachReply, dismissCoachSuggestion, markCoachSeen } from "@/lib/coach/actions";
import type { CoachPageModel } from "@/lib/coach/page-model";
import { CoachPage } from "./CoachPage";
import { useReducedMotion } from "./coach-motion";
import { applyOutcomeOf, outcomeOf, replyOutcomeOf, weekOutcomeOf, type ThreadItem } from "./coach-view";

/** How often the page asks for what the coach has kept while a note is being written and this device did not ask for it. */
const POLL_MS = 6000;

type Notice = { id: number; tone: "plain" | "warn"; text: string };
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
  const [planning, setPlanning] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<Sent | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const [closed, setClosed] = useState<ReadonlyMap<string, "applied" | "dismissed">>(new Map());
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

  // Laying out the week is asked for with the same care as a note: one request at a time, and one line to say how it went.
  const plan = async () => {
    if (busy || planning || model.writing) return;
    setPlanning(true);
    setNotice(null);
    const answer = await post("/api/coach/week");
    const outcome = weekOutcomeOf(answer.status, answer.body, model.resumes);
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
  const send = async ({ text, questionId }: { text: string; questionId: string | null }): Promise<boolean> => {
    setNotice(null);
    setSent({ text, quote: questionText(questionId) });
    setSending(true);
    const answer = await post("/api/coach/tell", { text, noteId: model.latestNoteId, questionId });
    const outcome = replyOutcomeOf(answer.status, answer.body, model.resumes);
    setSending(false);
    if (outcome.notice) say(outcome.notice.tone, outcome.notice.text);
    if (outcome.sent) refresh();
    else setSent(null);
    return outcome.sent;
  };

  const apply = async (proposalId: string): Promise<void> => {
    setNotice(null);
    const answer = await post("/api/coach/apply", { proposalId });
    const outcome = applyOutcomeOf(answer.status, answer.body);
    if (outcome.notice) say(outcome.notice.tone, outcome.notice.text);
    if (outcome.applied) setClosed((current) => new Map(current).set(proposalId, "applied"));
    refresh();
  };

  const notNow = (proposalId: string): void => {
    setClosed((current) => new Map(current).set(proposalId, "dismissed"));
    dismissCoachReply(proposalId).then(refresh, () => {
      setClosed((current) => { const next = new Map(current); next.delete(proposalId); return next; });
      say("warn", "Couldn't save that. Try again.");
    });
  };

  const thread: ThreadItem[] = model.thread.map((item) => {
    if (item.kind === "note" && item.note.suggestion && dismissed.has(item.id)) return { ...item, note: { ...item.note, suggestion: { ...item.note.suggestion, dismissed: true } } };
    const decided = item.kind === "preview" || item.kind === "week" || item.kind === "log" ? closed.get(item.id) : undefined;
    if (item.kind === "week" && decided && item.week.status === "open") return { ...item, week: { ...item.week, status: decided === "applied" ? "accepted" : "dismissed" } };
    if (item.kind === "log" && decided && item.log.status === "open") return { ...item, log: { ...item.log, status: decided === "applied" ? "saved" : "dismissed" } };
    return item.kind === "preview" && decided && item.preview.status === "open" ? { ...item, preview: { ...item.preview, status: decided } } : item;
  });
  // What was just sent is shown at once, and until the server shows it back.
  if (sent && (sending || refreshing)) thread.push({ kind: "athlete", id: "sending", text: sent.text, quote: sent.quote });
  if ((busy || sending || planning) && !thread.some((item) => item.kind === "typing")) thread.push({ kind: "typing", id: "typing" });
  if (notice && !thread.some((item) => item.kind === "notice" && item.text === notice.text)) thread.push({ kind: "notice", id: `notice-${notice.id}`, tone: notice.tone, text: notice.text });

  const writing = busy || model.writing;
  return (
    <CoachPage
      status={busy ? { tone: "busy", text: "Writing note" } : model.status}
      writing={writing}
      planning={planning}
      thread={thread}
      season={model.season}
      enabled={model.enabled}
      canPlan={model.canPlan}
      handlers={{
        onWrite: () => void write(),
        onPlan: () => void plan(),
        onSend: send,
        onApply: apply,
        onNotNow: notNow,
        onDismissSuggestion: (noteId) => {
          setDismissed((current) => new Set(current).add(noteId));
          void dismissCoachSuggestion(noteId);
        },
      }}
    />
  );
}
