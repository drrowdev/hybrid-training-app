"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactElement } from "react";
import Link from "next/link";
import type { OverviewModel } from "@/lib/coach/overview-model";
import { CoachComposer } from "./CoachComposer";
import { CoachOrb } from "./CoachOrb";
import { CoachThread, type ThreadHandlers } from "./CoachThread";
import { OverviewCard, OverviewDialog, type OverviewSection } from "./overview/OverviewDialog";
import type { OverviewHandlers } from "./overview/OverviewSections";
import { IconChevron } from "./CoachIcons";
import type { ImageOutcome, StatusTone, ThreadItem } from "./coach-view";
import styles from "./CoachPage.module.css";

export type CoachPageHandlers = {
  onAnswers?: ThreadHandlers["onAnswers"];
  onWrite: () => void;
  onResumeReview?: () => void;
  /** Absent where the week cannot be laid out: there is then no button for it. */
  onPlan?: () => void;
  /** The athlete sent a message; `questionId` is the question it answers, if it answers one the coach kept with the note. `quote` is the text of a question that has no id of its own, the swimming plan's. Without it there is no field to write in and no Answer button. */
  onSend?: (message: { text: string; questionId: string | null; quote?: string; proposalId?: string }) => void | Promise<boolean>;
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

const wide = () => window.matchMedia("(min-width: 900px)");
function subscribeWide(notify: () => void) {
  const query = wide();
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
}

type Quote = { questionId: string | null; text: string; proposalId?: string; revise?: boolean };

function useConversation(newestId: string | undefined, earlier: boolean) {
  const viewport = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const [away, setAway] = useState(false);

  const track = useCallback(() => {
    const node = viewport.current;
    if (!node) return;
    following.current = node.scrollHeight - node.scrollTop - node.clientHeight <= 48;
    const last = list.current?.lastElementChild;
    setAway(!following.current && last instanceof HTMLElement && last.offsetTop >= node.scrollTop + node.clientHeight);
  }, []);

  const latest = useCallback(() => {
    const node = viewport.current;
    if (!node) return;
    node.scrollTop = node.scrollHeight;
    track();
  }, [track]);

  useLayoutEffect(() => {
    following.current = true;
  }, [earlier]);

  useLayoutEffect(() => {
    const node = viewport.current;
    const content = list.current;
    if (!node || !content) return;
    const align = () => {
      // Stop at the beginning of a long reply, even if its contents grow after paint.
      const last = content.lastElementChild;
      if (following.current && last instanceof HTMLElement) {
        node.scrollTop = last.offsetTop - 8;
      }
      track();
    };
    align();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(align);
    observer.observe(node);
    observer.observe(content);
    return () => observer.disconnect();
  }, [newestId, earlier, track]);

  return { viewport, list, track, latest, away };
}

export function CoachPage({ status, writing, planning = false, thread, overview, enabled, canPlan = false, planWeekLabel, planAgain = false, history, handlers }: CoachPageProps): ReactElement {
  const [quote, setQuote] = useState<Quote | null>(null);
  const [focusKey, setFocusKey] = useState(0);
  const [section, setSection] = useState<OverviewSection | null>(null);
  const desktop = useSyncExternalStore(subscribeWide, () => wide().matches, () => true);
  const actionsId = useId();
  const shell = useRef<HTMLDivElement>(null);
  const { viewport, list, track, latest, away } = useConversation(thread[0]?.id, !!history?.older);

  useEffect(() => {
    const visual = window.visualViewport;
    if (!visual) return;
    const resize = () => {
      const inset = visual.scale === 1 ? window.innerHeight - visual.height - visual.offsetTop : 0;
      shell.current?.style.setProperty("--keyboard", `${Math.max(0, inset)}px`);
    };
    resize();
    visual.addEventListener("resize", resize);
    visual.addEventListener("scroll", resize);
    return () => {
      visual.removeEventListener("resize", resize);
      visual.removeEventListener("scroll", resize);
    };
  }, []);

  const compose = (context: Quote) => {
    setSection(null);
    setQuote(context);
    setFocusKey((key) => key + 1);
  };

  const onAnswer = (itemId: string, questionId: string) => {
    const item = thread.find((entry) => (entry.kind === "note" || entry.kind === "swim-ask") && entry.id === itemId);
    const questions = item?.kind === "note" ? item.note.questions : item?.kind === "swim-ask" ? item.ask.questions : [];
    const text = questions.find((question) => question.id === questionId)?.text;
    if (!text) return;
    // The swimming plan's questions have no id the server knows: the reply to one is an ordinary reply that quotes it.
    compose({ questionId: item?.kind === "note" ? questionId : null, text });
  };

  const onAnswerLine = (text: string) => {
    compose({ questionId: null, text });
  };

  const planWeek = canPlan && handlers.onPlan !== undefined;

  const send = async (text: string) => {
    const asked = quote;
    latest();
    setQuote(null);
    let sent = false;
    try {
      if (asked?.proposalId && asked.revise) {
        sent = !!handlers.onRetry && (await handlers.onRetry(asked.proposalId, text)) !== false;
      } else {
        sent = (await handlers.onSend?.({
          text,
          questionId: asked?.questionId ?? null,
          ...(asked?.proposalId ? { proposalId: asked.proposalId } : asked?.questionId === null ? { quote: asked.text } : {}),
        })) !== false;
      }
    } finally {
      if (!sent) setQuote((current) => current ?? asked);
    }
    return sent;
  };

  return (
    <div ref={shell} className={styles.shell} data-testid="coach-page">
      <div className={styles.page}>
        <header className={styles.head}>
          <CoachOrb size={40} state={writing || planning ? "thinking" : "idle"} />
          <div className={styles.heading}>
            <h1 className={styles.title}>Coach</h1>
            <div className={styles.status} data-tone={status.tone} data-testid="coach-status"><i /><span>{status.text}</span></div>
          </div>
          {overview && !desktop && (
            <button type="button" className={`cp-btn ${styles.overview}`} data-testid="coach-overview" aria-haspopup="dialog" onClick={() => setSection("now")}>Overview</button>
          )}
          <button type="button" className={`cp-btn ghost ${styles.more}`} data-testid="coach-actions" popoverTarget={actionsId} aria-label="Coach actions">
            <svg aria-hidden width="20" height="20" viewBox="0 0 20 20" fill="currentColor">
              <circle cx="4" cy="10" r="1.6" /><circle cx="10" cy="10" r="1.6" /><circle cx="16" cy="10" r="1.6" />
            </svg>
          </button>
          <div className={styles.actions} id={actionsId} popover="auto">
            {planWeek && (
              <button type="button" className={`cp-btn ${styles.plan}`} data-testid="coach-plan" popoverTarget={actionsId} popoverTargetAction="hide" onClick={handlers.onPlan} disabled={planning || writing}>
                {planning ? (
                  <><span className={styles.spinSoft} aria-hidden />Planning</>
                ) : planWeekLabel ? (
                  planAgain ? `Replan week of ${planWeekLabel}` : `Plan week of ${planWeekLabel}`
                ) : planAgain ? "Plan week again" : "Plan weekly workouts"}
              </button>
            )}
            <button type="button" className={`cp-btn ${styles.write}`} data-testid="coach-write" popoverTarget={actionsId} popoverTargetAction="hide" onClick={handlers.onWrite} disabled={writing || planning}>
              {writing ? (
                <><span className={styles.spinSoft} aria-hidden />Writing</>
              ) : (
                <>Write this week&apos;s note</>
              )}
            </button>
          </div>
        </header>

        <div className={styles.threadArea}>
          <div ref={viewport} className={styles.viewport} onScroll={track} tabIndex={0} role="region" aria-label="Conversation" data-testid="coach-viewport">
            {history && (history.failed || history.earlier || history.older) && <nav className={styles.history} aria-label="Conversation history">
              {history.failed && <p role="alert">Couldn&apos;t load your messages. Reload to try again.</p>}
              {history.earlier && <Link className="cp-btn ghost" href={`/app/coach?before=${encodeURIComponent(history.earlier)}`}>Earlier messages</Link>}
              {history.older && <Link className="cp-btn ghost" href="/app/coach">Latest messages</Link>}
            </nav>}
            <CoachThread
              listRef={list}
              items={thread}
              handlers={{
                ...handlers,
                ...(handlers.onAnswers && {
                  onAnswers: (noteId, answers) => {
                    latest();
                    return handlers.onAnswers!(noteId, answers);
                  },
                }),
                retryJobs: { note: handlers.onWrite, week: handlers.onPlan, review: handlers.onResumeReview, busy: writing || planning },
                ...(handlers.onSend ? {
                  onAnswer,
                  onAnswerLine,
                  onDiscuss: (proposalId: string, text: string) => compose({ proposalId, text, questionId: null }),
                } : {}),
              }}
            />
          </div>
          {away && <button className={`cp-btn ${styles.jump}`} type="button" data-testid="coach-jump-latest" onClick={() => { latest(); viewport.current?.focus({ preventScroll: true }); }}>
            Jump to latest <IconChevron />
          </button>}
        </div>

        {overview && desktop && <aside className={styles.rail}><OverviewCard model={overview} onOpen={setSection} /></aside>}

        {handlers.onSend && (
          <div className={styles.dock}>
            {quote?.proposalId && handlers.onRetry && (
              <div className={styles.intent} role="group" aria-label="Reply to proposal">
                <button type="button" data-testid="coach-ask" aria-pressed={!quote.revise} onClick={() => compose({ ...quote, revise: false })}>Ask</button>
                <button type="button" data-testid="coach-request-changes" aria-pressed={!!quote.revise} onClick={() => compose({ ...quote, revise: true })}>Request changes</button>
              </div>
            )}
            <CoachComposer
              enabled={enabled}
              quote={quote?.text ?? null}
              focusKey={focusKey}
              placeholder={quote?.proposalId ? (quote.revise ? "What should change?" : "Ask about this proposal") : undefined}
              onClearQuote={() => setQuote(null)}
              {...(handlers.onReadImage ? { onReadImage: handlers.onReadImage } : {})}
              onSend={send}
            />
          </div>
        )}
      </div>

      {overview && section && (
        <OverviewDialog
          model={overview}
          section={section}
          onSection={setSection}
          onClose={() => setSection(null)}
          handlers={{
            ...(handlers.onSend ? { onAnswer: (text: string, questionId: string) => compose({ text, questionId }) } : {}),
            ...(handlers.onChange ? { onChange: handlers.onChange } : {}),
            ...(handlers.onUndoChange ? { onUndoChange: handlers.onUndoChange } : {}),
          }}
        />
      )}
    </div>
  );
}
