"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ReactElement } from "react";
import { dismissCoachSuggestion, markCoachSeen } from "@/lib/coach/actions";
import type { CoachPageModel } from "@/lib/coach/page-model";
import { CoachPage } from "./CoachPage";
import { useReducedMotion } from "./coach-motion";
import { outcomeOf, type ThreadItem } from "./coach-view";

/** How often the page asks for what the coach has kept while a note is being written and this device did not ask for it. */
const POLL_MS = 6000;

type Notice = { id: number; tone: "plain" | "warn"; text: string };

/**
 * The coach page on real data. The server works out what is shown; this holds only what is in flight: a request for a note, the one line that says how it went, and a dismissal not yet kept.
 */
export function CoachLive({ model }: { model: CoachPageModel }): ReactElement {
  const router = useRouter();
  const reduced = useReducedMotion();
  const [, startTransition] = useTransition();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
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

  const write = async () => {
    if (busy || model.writing) return;
    // With the coach off there is nothing to ask: show the card that says so and where to turn it on.
    if (!model.enabled) {
      document.querySelector('[data-testid="coach-off"]')?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "center" });
      return;
    }
    setBusy(true);
    setNotice(null);
    let outcome = outcomeOf(0, null, model.resumes);
    try {
      const response = await fetch("/api/coach/note", { method: "POST" });
      outcome = outcomeOf(response.status, await response.json().catch(() => null), model.resumes);
    } catch {
      // The request never reached the server; the default outcome stands.
    }
    setBusy(false);
    if (outcome.notice) say(outcome.notice.tone, outcome.notice.text);
    if (outcome.refresh) startTransition(() => router.refresh());
  };

  const thread: ThreadItem[] = model.thread.map((item) =>
    item.kind === "note" && item.note.suggestion && dismissed.has(item.id) ? { ...item, note: { ...item.note, suggestion: { ...item.note.suggestion, dismissed: true } } } : item,
  );
  if (busy && !thread.some((item) => item.kind === "typing")) thread.push({ kind: "typing", id: "typing" });
  if (notice && !thread.some((item) => item.kind === "notice" && item.text === notice.text)) thread.push({ kind: "notice", id: `notice-${notice.id}`, tone: notice.tone, text: notice.text });

  const writing = busy || model.writing;
  return (
    <CoachPage
      status={busy ? { tone: "busy", text: "Writing note" } : model.status}
      writing={writing}
      thread={thread}
      season={model.season}
      enabled={model.enabled}
      handlers={{
        onWrite: () => void write(),
        onDismissSuggestion: (noteId) => {
          setDismissed((current) => new Set(current).add(noteId));
          void dismissCoachSuggestion(noteId);
        },
      }}
    />
  );
}
