"use client";

import { useEffect, useRef, useState, type ReactElement } from "react";
import { CoachComposer } from "./CoachComposer";
import { CoachOrb } from "./CoachOrb";
import { CoachThread, type ThreadHandlers } from "./CoachThread";
import { SeasonTimeline } from "./SeasonTimeline";
import { useReducedMotion } from "./coach-motion";
import type { ImageOutcome, SeasonView, StatusTone, ThreadItem } from "./coach-view";
import styles from "./CoachPage.module.css";

export type CoachPageHandlers = {
  onWrite: () => void;
  /** Absent where the week cannot be laid out: there is then no button for it. */
  onPlan?: () => void;
  /** The athlete sent a message; `questionId` is the question it answers, if it answers one. Without it there is no field to write in and no Answer button. */
  onSend?: (message: { text: string; questionId: string | null }) => void | Promise<boolean>;
  /** Absent where an image cannot be read: there is then no way to add one. */
  onReadImage?: (image: Blob) => Promise<ImageOutcome>;
  onDismissSuggestion: ThreadHandlers["onDismissSuggestion"];
  onApply?: ThreadHandlers["onApply"];
  onNotNow?: ThreadHandlers["onNotNow"];
  onUndo?: ThreadHandlers["onUndo"];
  onEdit?: ThreadHandlers["onEdit"];
};

export type CoachPageProps = {
  status: { tone: StatusTone; text: string };
  /** A note is being written. */
  writing: boolean;
  /** The week is being laid out. */
  planning?: boolean;
  thread: ThreadItem[];
  season: SeasonView | null;
  /** The coach is on, so the athlete can write to it. */
  enabled: boolean;
  /** The week can be laid out: the button for it is shown. */
  canPlan?: boolean;
  /** The athlete accepted a layout of the week already: laying it out is asking again. */
  planAgain?: boolean;
  handlers: CoachPageHandlers;
};

/** The coach page: who it is and what it is doing, the conversation, the season, and the field to write in. It shows what it is given and holds only what the athlete is typing. */
export function CoachPage({ status, writing, planning = false, thread, season, enabled, canPlan = false, planAgain = false, handlers }: CoachPageProps): ReactElement {
  const reduced = useReducedMotion();
  const [quote, setQuote] = useState<{ questionId: string; text: string } | null>(null);
  const [focusKey, setFocusKey] = useState(0);
  const list = useRef<HTMLDivElement | null>(null);

  const newestId = thread[0]?.id;
  const scrolledTo = useRef(newestId);
  useEffect(() => {
    if (scrolledTo.current === newestId) return;
    scrolledTo.current = newestId;
    // The newest is at the top of the conversation.
    list.current?.firstElementChild?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  }, [newestId, reduced]);

  const onAnswer = (noteId: string, questionId: string) => {
    const note = thread.find((item) => item.kind === "note" && item.id === noteId);
    const text = note?.kind === "note" ? note.note.questions.find((question) => question.id === questionId)?.text : undefined;
    if (!text) return;
    setQuote({ questionId, text });
    setFocusKey((key) => key + 1);
  };

  return (
    <div className={styles.shell} data-testid="coach-page">
      <div className={styles.page}>
        <header className={styles.head}>
          <CoachOrb size={56} state={writing ? "thinking" : "idle"} />
          <div className={styles.heading}>
            <h1 className={styles.title}>Coach</h1>
            <div className={styles.status} data-tone={status.tone} data-testid="coach-status"><i /><span>{status.text}</span></div>
          </div>
          <div className={styles.actions} data-count={canPlan && handlers.onPlan ? 2 : 1}>
            {canPlan && handlers.onPlan && (
              <button type="button" className={`cp-btn ${styles.plan}`} data-testid="coach-plan" onClick={handlers.onPlan} disabled={planning || writing}>
                {planning ? (
                  <><span className={styles.spinSoft} aria-hidden />Planning</>
                ) : planAgain ? (
                  <><span className={styles.long}>Plan this week again</span><span className={styles.short}>Plan again</span></>
                ) : (
                  <><span className={styles.long}>Plan this week</span><span className={styles.short}>Plan week</span></>
                )}
              </button>
            )}
            <button type="button" className={`cp-btn primary ${styles.write}`} data-testid="coach-write" onClick={handlers.onWrite} disabled={writing || planning}>
              {writing ? (
                <><span className={styles.spin} aria-hidden />Writing</>
              ) : (
                <><span className={styles.long}>Write this week&apos;s note</span><span className={styles.short}>Write note</span></>
              )}
            </button>
          </div>
        </header>

        <div className={styles.threadArea}>
          <CoachThread
            listRef={list}
            items={thread}
            handlers={{ onAnswer: handlers.onSend ? onAnswer : undefined, onDismissSuggestion: handlers.onDismissSuggestion, onApply: handlers.onApply, onNotNow: handlers.onNotNow, onUndo: handlers.onUndo, onEdit: handlers.onEdit }}
          />
        </div>

        {season && <aside className={styles.rail}><SeasonTimeline view={season} /></aside>}
      </div>

      {handlers.onSend && (
        <div className={styles.dock}>
          <div className={styles.dockInner}>
            <CoachComposer
              enabled={enabled}
              quote={quote?.text ?? null}
              focusKey={focusKey}
              onClearQuote={() => setQuote(null)}
              {...(handlers.onReadImage ? { onReadImage: handlers.onReadImage } : {})}
              onSend={async (text) => {
                const asked = quote;
                setQuote(null);
                const sent = await handlers.onSend?.({ text, questionId: asked?.questionId ?? null });
                if (sent === false) setQuote(asked);
                return sent !== false;
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
