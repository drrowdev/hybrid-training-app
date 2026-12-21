"use client";

import { useEffect, useRef, useState, type ReactElement } from "react";
import Link from "next/link";
import type { OverviewModel } from "@/lib/coach/overview-model";
import { CoachComposer } from "./CoachComposer";
import { CoachOrb } from "./CoachOrb";
import { CoachThread, type ThreadHandlers } from "./CoachThread";
import { OverviewCard, OverviewDialog, type OverviewSection } from "./overview/OverviewDialog";
import type { OverviewHandlers } from "./overview/OverviewSections";
import { useReducedMotion } from "./coach-motion";
import type { ImageOutcome, StatusTone, ThreadItem } from "./coach-view";
import styles from "./CoachPage.module.css";

export type CoachPageHandlers = {
  onAnswers?: ThreadHandlers["onAnswers"];
  onWrite: () => void;
  onResumeReview?: () => void;
  /** Absent where the week cannot be laid out: there is then no button for it. */
  onPlan?: () => void;
  /** The athlete sent a message; `questionId` is the question it answers, if it answers one the coach kept with the note. `quote` is the text of a question that has no id of its own, the swimming plan's. Without it there is no field to write in and no Answer button. */
  onSend?: (message: { text: string; questionId: string | null; quote?: string }) => void | Promise<boolean>;
  /** The changes a form in the Coach view made, applied, with what came of them. Absent where nothing can be changed. */
  onChange?: OverviewHandlers["onChange"];
  /** Puts back the last change a form made. */
  onUndoChange?: OverviewHandlers["onUndoChange"];
  /** Absent where an image cannot be read: there is then no way to add one. */
  onReadImage?: (image: Blob) => Promise<ImageOutcome>;
  onDismissSuggestion: ThreadHandlers["onDismissSuggestion"];
  onApply?: ThreadHandlers["onApply"];
  onBuild?: ThreadHandlers["onBuild"];
  onRetry?: ThreadHandlers["onRetry"];
  onNotNow?: ThreadHandlers["onNotNow"];
  onUndo?: ThreadHandlers["onUndo"];
  onEdit?: ThreadHandlers["onEdit"];
  onRecordSwim?: ThreadHandlers["onRecordSwim"];
  onDeclineSwim?: ThreadHandlers["onDeclineSwim"];
  onSwimEffort?: ThreadHandlers["onSwimEffort"];
  onSwimEffortSkip?: ThreadHandlers["onSwimEffortSkip"];
  onSwimDecide?: ThreadHandlers["onSwimDecide"];
  onRateEffort?: ThreadHandlers["onRateEffort"];
  onSkipEffort?: ThreadHandlers["onSkipEffort"];
  onSwimAnswer?: ThreadHandlers["onSwimAnswer"];
  onPlanSwim?: ThreadHandlers["onPlanSwim"];
};

export type CoachPageProps = {
  status: { tone: StatusTone; text: string };
  /** A note is being written. */
  writing: boolean;
  /** The week is being planned: its swimming plan is asked for first when it needs one. */
  planning?: boolean;
  thread: ThreadItem[];
  overview: OverviewModel | null;
  /** The coach is on, so the athlete can write to it. */
  enabled: boolean;
  /** The week can be laid out: the button for it is shown. */
  canPlan?: boolean;
  planWeekLabel?: string;
  /** The athlete accepted a layout of the week already: laying it out is asking again. */
  planAgain?: boolean;
  history?: { earlier: string | null; older: boolean; failed: boolean };
  handlers: CoachPageHandlers;
};

/** The coach page: who it is and what it is doing, the conversation, the Coach view, and the field to write in. It shows what it is given and holds only what the athlete is typing and the section of the Coach view that is open. */
export function CoachPage({ status, writing, planning = false, thread, overview, enabled, canPlan = false, planWeekLabel, planAgain = false, history, handlers }: CoachPageProps): ReactElement {
  const reduced = useReducedMotion();
  const [quote, setQuote] = useState<{ questionId: string | null; text: string } | null>(null);
  const [focusKey, setFocusKey] = useState(0);
  const [section, setSection] = useState<OverviewSection | null>(null);
  const list = useRef<HTMLDivElement | null>(null);

  const newestId = thread[0]?.id;
  const scrolledTo = useRef(newestId);
  useEffect(() => {
    if (scrolledTo.current === newestId) return;
    scrolledTo.current = newestId;
    // The newest is at the top of the conversation.
    list.current?.firstElementChild?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  }, [newestId, reduced]);

  const onAnswer = (itemId: string, questionId: string) => {
    const item = thread.find((entry) => (entry.kind === "note" || entry.kind === "swim-ask") && entry.id === itemId);
    const questions = item?.kind === "note" ? item.note.questions : item?.kind === "swim-ask" ? item.ask.questions : [];
    const text = questions.find((question) => question.id === questionId)?.text;
    if (!text) return;
    // The swimming plan's questions have no id the server knows: the reply to one is an ordinary reply that quotes it.
    setQuote({ questionId: item?.kind === "note" ? questionId : null, text });
    setFocusKey((key) => key + 1);
  };

  const onAnswerLine = (text: string) => {
    setQuote({ questionId: null, text });
    setFocusKey((key) => key + 1);
  };

  const planWeek = canPlan && handlers.onPlan !== undefined;

  return (
    <div className={styles.shell} data-testid="coach-page">
      <div className={styles.page}>
        <header className={styles.head}>
          <CoachOrb size={56} state={writing ? "thinking" : "idle"} />
          <div className={styles.heading}>
            <h1 className={styles.title}>Coach</h1>
            <div className={styles.status} data-tone={status.tone} data-testid="coach-status"><i /><span>{status.text}</span></div>
          </div>
          <div className={styles.actions} data-count={1 + (planWeek ? 1 : 0)}>
            {planWeek && (
              <button type="button" className={`cp-btn ${styles.plan}`} data-testid="coach-plan" onClick={handlers.onPlan} disabled={planning || writing}>
                {planning ? (
                  <><span className={styles.spinSoft} aria-hidden />Planning</>
                ) : planWeekLabel ? (
                  planAgain ? `Replan week of ${planWeekLabel}` : `Plan week of ${planWeekLabel}`
                ) : planAgain ? "Plan week again" : "Plan weekly workouts"}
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
            handlers={{ retryJobs: { note: handlers.onWrite, week: handlers.onPlan, review: handlers.onResumeReview, busy: writing || planning }, onAnswer: handlers.onSend ? onAnswer : undefined, onAnswers: handlers.onAnswers, onAnswerLine: handlers.onSend ? onAnswerLine : undefined, onDismissSuggestion: handlers.onDismissSuggestion, onApply: handlers.onApply, onBuild: handlers.onBuild, onRetry: handlers.onRetry, onNotNow: handlers.onNotNow, onUndo: handlers.onUndo, onEdit: handlers.onEdit, onRecordSwim: handlers.onRecordSwim, onDeclineSwim: handlers.onDeclineSwim, onSwimEffort: handlers.onSwimEffort, onSwimEffortSkip: handlers.onSwimEffortSkip, onSwimDecide: handlers.onSwimDecide, onRateEffort: handlers.onRateEffort, onSkipEffort: handlers.onSkipEffort, onSwimAnswer: handlers.onSwimAnswer, onPlanSwim: handlers.onPlanSwim }}
          />
          {history && <nav aria-label="Conversation history">
            {history.failed && <p role="alert">Couldn&apos;t load your messages. Reload to try again.</p>}
            {history.earlier && <Link className="cp-btn ghost" href={`/app/coach?before=${encodeURIComponent(history.earlier)}`}>Earlier messages</Link>}
            {history.older && <Link className="cp-btn ghost" href="/app/coach">Latest messages</Link>}
          </nav>}
        </div>

        {overview && <aside className={styles.rail}><OverviewCard model={overview} onOpen={setSection} /></aside>}
      </div>

      {overview && section && (
        <OverviewDialog
          model={overview}
          section={section}
          onSection={setSection}
          onClose={() => setSection(null)}
          handlers={{
            ...(handlers.onSend ? { onAnswer: async (text: string, questionId: string) => (await handlers.onSend!({ text, questionId })) !== false } : {}),
            ...(handlers.onChange ? { onChange: handlers.onChange } : {}),
            ...(handlers.onUndoChange ? { onUndoChange: handlers.onUndoChange } : {}),
          }}
        />
      )}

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
                const sent = await handlers.onSend?.({ text, questionId: asked?.questionId ?? null, ...(asked && asked.questionId === null ? { quote: asked.text } : {}) });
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
