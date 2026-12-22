"use client";

import Link from "next/link";
import { useEffect, useState, type ReactElement, type ReactNode, type Ref } from "react";
import { ChangePreview } from "./ChangePreview";
import { CoachNote } from "./CoachNote";
import { CoachOrb, type OrbState } from "./CoachOrb";
import { IconChevron, IconWarn } from "./CoachIcons";
import { useReducedMotion } from "./coach-motion";
import { revealMs, splitWords, type EditOutcome, type ThreadItem } from "./coach-view";
import type { WorkoutEdit } from "@/lib/coach/workout-edit";
import type { SwimAnswer } from "@/lib/coach/swim-questions";
import type { WeekWriteConfirm } from "@/lib/coach/week-write";
import type { NoteAnswer } from "@/lib/coach/reply-store";
import { shortDay } from "@/lib/coach/labels";
import styles from "./CoachThread.module.css";
import { SwimAskCard } from "./SwimAskCard";
import { SwimOfferCard } from "./SwimOfferCard";
import { SwimPlanCard } from "./SwimPlanCard";
import { SwimProgressionCard } from "./SwimProgressionCard";
import { SwimResultCard } from "./SwimResultCard";
import { EffortCard } from "./EffortCard";
import { WeekLayoutCard } from "./WeekLayoutCard";
import { WorkoutLogCard } from "./WorkoutLogCard";

export type ThreadHandlers = {
  onDiscuss?: (id: string, label: string) => void;
  retryJobs?: { note: () => void; week: (() => void) | undefined; review?: () => void; busy: boolean };
  /** Absent where the athlete cannot reply. `itemId` is the note, or the swimming proposal, the question is in. */
  onAnswer?: (itemId: string, questionId: string) => void;
  onAnswers?: (noteId: string, answers: NoteAnswer[]) => Promise<boolean>;
  /** Absent where the athlete cannot reply. A question a change still needs answered, which is written in the field below. */
  onAnswerLine?: (question: string) => void;
  /** Absent where the athlete cannot answer the questions about how they swim. */
  onSwimAnswer?: (answer: SwimAnswer) => void | Promise<void>;
  onDismissSuggestion: (noteId: string) => void;
  /** Absent where there are no changes to apply. */
  onApply?: (previewId: string, confirm?: WeekWriteConfirm) => void | Promise<void>;
  onBuild?: (previewId: string, hours: number | null, weeks?: number) => Promise<void>;
  onRetry?: (previewId: string, revision?: string) => Promise<boolean | void>;
  onNotNow?: (previewId: string) => void;
  /** Absent where nothing can be put back. */
  onUndo?: (previewId: string) => void | Promise<void>;
  /** Absent where a workout cannot be changed before it is saved. */
  onEdit?: (previewId: string, edit: WorkoutEdit) => Promise<EditOutcome["result"]>;
  /** Absent where a watch swim cannot be recorded as a swim of the plan. */
  onRecordSwim?: (activityId: string, workoutId: string, rpe: number | null) => void | Promise<void>;
  onDeclineSwim?: (activityId: string) => void | Promise<void>;
  /** Absent where the effort of a week of swims cannot be given, and a recommendation for the week ahead cannot be decided. */
  onSwimEffort?: (planId: string, week: number, rpe: number) => void | Promise<void>;
  onSwimEffortSkip?: (planId: string, week: number) => void | Promise<void>;
  onSwimDecide?: (planId: string, proposalId: string, choice: "apply" | "keep") => void | Promise<void>;
  /** Absent where the effort of a run or ride cannot be given. Resolves to false when it was not saved. */
  onRateEffort?: (activityId: string, rpe: number) => boolean | void | Promise<boolean | void>;
  onSkipEffort?: (activityIds: string[]) => void | Promise<void>;
  /** Absent where the swims cannot be written again for another pool. */
  onPlanSwim?: () => void | Promise<void>;
};

const sentences = new Intl.Segmenter("en", { granularity: "sentence" });

function assessmentBlocks(text: string) {
  const blocks: ReactElement[] = [];
  let bullets: string[] = [];
  const flush = () => {
    if (bullets.length) blocks.push(<ul key={blocks.length}>{bullets.map((line, i) => <li key={i}>{line}</li>)}</ul>);
    bullets = [];
  };
  for (const line of text.split(/\r?\n/).map((line) => line.trim())) {
    if (/^[-*•]\s+/.test(line)) {
      if (bullets.length && !blocks.length && text.length > 480) flush();
      bullets.push(line.slice(1).trim());
      continue;
    }
    flush();
    if (!line) continue;
    let paragraph = "";
    for (const { segment } of sentences.segment(line)) {
      if (paragraph && paragraph.length + segment.length > 320) {
        blocks.push(<p key={blocks.length}>{paragraph.trim()}</p>);
        paragraph = "";
      }
      paragraph += segment;
    }
    if (paragraph) blocks.push(<p key={blocks.length}>{paragraph.trim()}</p>);
  }
  flush();
  return blocks;
}

function AssessmentSections({ sections }: { sections: { label: string; text: string }[] }) {
  if (sections.some(({ label }) => label === "Why")) {
    const advice = sections.filter(({ label }) => ["Recommendation", "Why", "When to reassess", "Question"].includes(label));
    return <>{advice.map(({ label, text }) => <p key={label}>
      {label === "When to reassess" && <strong>Next check: </strong>}
      {label === "Recommendation" ? <strong>{text}</strong> : text}
    </p>)}</>;
  }
  const priority = (label: string) => label === "Recommendation" ? 0 : label === "Question" ? 1 : 2;
  return [...sections].sort((a, b) => priority(a.label) - priority(b.label)).map(({ label, text }) => {
    const blocks = assessmentBlocks(text);
    const expandable = label !== "Question" && text.length > 480 && blocks.length > 1;
    return (
      <section className={styles.assessment} key={label}>
        <h3>{label}</h3>
        {expandable ? <>
          {blocks[0]}
          <details>
            <summary>
              <span>Read more</span><span>Show less</span>
              <span className="sr-only">: {label}</span>
            </summary>
            {blocks.slice(1)}
          </details>
        </> : blocks}
      </section>
    );
  });
}

function Row({ orb, children }: { orb: { state: OrbState; attention?: boolean } | null; children: ReactNode }): ReactElement {
  return (
    <div className={styles.row}>
      <div className={`${styles.avatar} ${orb ? "" : styles.avatarEmpty}`}>{orb && <CoachOrb size={32} state={orb.state} attention={orb.attention} />}</div>
      {children}
    </div>
  );
}

/**
 * The note's row: its orb pulses while the text appears, and rings once while the note has not been read. Whether the note is new is taken when it first appears and kept: the page is refreshed
 * once the note is marked as read, and that must not cut the text short.
 */
function NoteRow({ item, handlers }: { item: Extract<ThreadItem, { kind: "note" }>; handlers: ThreadHandlers }): ReactElement {
  const reduced = useReducedMotion();
  const [done, setDone] = useState(false);
  const [{ reveal, unread }] = useState({ reveal: item.reveal, unread: item.unread });
  const words = item.note.paragraphs.reduce((count, paragraph) => count + splitWords(paragraph).length, 0);
  const revealing = reveal && !reduced && !done;
  useEffect(() => {
    if (!revealing) return;
    const timer = setTimeout(() => setDone(true), revealMs(words));
    return () => clearTimeout(timer);
  }, [revealing, words]);

  return (
    <Row orb={{ state: revealing ? "speaking" : "idle", attention: unread }}>
      <CoachNote
        note={item.note}
        onAnswer={handlers.onAnswer ? (id) => handlers.onAnswer!(item.id, id) : undefined}
        revealing={revealing}
        onSkip={() => setDone(true)}
        onAnswers={handlers.onAnswers ? (answers) => handlers.onAnswers!(item.id, answers) : undefined}
        onDismissSuggestion={() => handlers.onDismissSuggestion(item.id)}
      />
    </Row>
  );
}

function Entry({ item, handlers }: { item: ThreadItem; handlers: ThreadHandlers }): ReactElement {
  switch (item.kind) {
    case "divider":
      return <div className={styles.divider} data-tone={item.tone}>{item.label}</div>;
    case "earlier":
      return (
        <Row orb={null}>
          <details className={`cp-card ${styles.earlier}`}>
            <summary className={styles.earlierSummary}>
              <span className={styles.eyebrow}>{item.eyebrow}</span>
              {item.answered > 0 && <span>{item.answered} answered</span>}
              <span className={styles.chev}><IconChevron /></span>
            </summary>
            <div className={styles.earlierBody}>{item.text}</div>
          </details>
        </Row>
      );
    case "note":
      return <NoteRow item={item} handlers={handlers} />;
    case "athlete":
      return (
        <div className={`${styles.row} ${styles.rowMe}`}>
          <div className={styles.bubble}>
            {item.quote && <span className={styles.quote}>{item.quote}</span>}
            {item.text}
          </div>
        </div>
      );
    case "typing":
      return (
        <Row orb={{ state: "thinking" }}>
          <div className={`cp-card ${styles.typing}`} role="status" aria-label="Writing">
            <span className={styles.dots}><i /><i /><i /></span>
          </div>
        </Row>
      );
    case "preview":
      return (
        <Row orb={{ state: "idle" }}>
          <ChangePreview preview={item.preview} onApply={() => handlers.onApply?.(item.id)} onNotNow={() => handlers.onNotNow?.(item.id)}
            {...(handlers.onDiscuss ? { onDiscuss: () => handlers.onDiscuss!(item.id, item.preview.review?.lead ?? item.preview.title) } : {})}
            {...(handlers.onBuild ? { onBuild: (hours: number | null, weeks?: number) => handlers.onBuild!(item.id, hours, weeks) } : {})}
            {...(handlers.onRetry ? { onRetry: (revision?: string) => handlers.onRetry!(item.id, revision) } : {})}
            {...(handlers.onUndo ? { onUndo: () => handlers.onUndo?.(item.id) } : {})}
            {...(handlers.onAnswerLine ? { onAnswer: handlers.onAnswerLine } : {})} />
        </Row>
      );
    case "week":
      return (
        <Row orb={{ state: "idle" }}>
          <WeekLayoutCard week={item.week} onAccept={(confirm) => handlers.onApply?.(item.id, confirm)} onNotNow={() => handlers.onNotNow?.(item.id)} {...(handlers.onUndo ? { onUndo: () => handlers.onUndo?.(item.id) } : {})} />
        </Row>
      );
    case "swim":
      return (
        <Row orb={{ state: "idle" }}>
          <SwimPlanCard swim={item.swim} onAccept={() => handlers.onApply?.(item.id)} onNotNow={() => handlers.onNotNow?.(item.id)} {...(handlers.onUndo ? { onUndo: () => handlers.onUndo?.(item.id) } : {})} />
        </Row>
      );
    case "swim-ask":
      return (
        <Row orb={{ state: "idle" }}>
          <SwimAskCard ask={item.ask} onAnswer={handlers.onAnswer ? (questionId) => handlers.onAnswer?.(item.id, questionId) : undefined} {...(handlers.onSwimAnswer ? { onSend: handlers.onSwimAnswer } : {})} />
        </Row>
      );
    case "swim-offer":
      return (
        <Row orb={{ state: "idle" }}>
          <SwimOfferCard offer={item.offer} {...(handlers.onPlanSwim ? { onWrite: handlers.onPlanSwim } : {})} onNotNow={() => handlers.onNotNow?.(item.id)} />
        </Row>
      );
    case "swim-result":
      return (
        <Row orb={{ state: "idle" }}>
          <SwimResultCard
            result={item.result}
            {...(handlers.onRecordSwim ? { onRecord: (rpe: number | null) => handlers.onRecordSwim!(item.result.activityId, item.result.workoutId, rpe) } : {})}
            {...(handlers.onRecordSwim && handlers.onDeclineSwim ? { onNotThis: () => handlers.onDeclineSwim!(item.result.activityId) } : {})}
          />
        </Row>
      );
    case "swim-progression": {
      const { progression } = item;
      return (
        <Row orb={{ state: "idle" }}>
          <SwimProgressionCard
            progression={progression}
            {...(progression.kind === "effort" && handlers.onSwimEffort ? { onEffort: (rpe: number) => handlers.onSwimEffort!(progression.planId, progression.week, rpe) } : {})}
            {...(progression.kind === "effort" && handlers.onSwimEffort && handlers.onSwimEffortSkip ? { onSkip: () => handlers.onSwimEffortSkip!(progression.planId, progression.week) } : {})}
            {...(progression.kind === "proposal" && handlers.onSwimDecide ? { onApply: () => handlers.onSwimDecide!(progression.planId, progression.proposalId, "apply"), onKeep: () => handlers.onSwimDecide!(progression.planId, progression.proposalId, "keep") } : {})}
          />
        </Row>
      );
    }
    case "effort":
      return (
        <Row orb={{ state: "idle" }}>
          <EffortCard
            effort={item.effort}
            {...(handlers.onRateEffort ? { onRate: handlers.onRateEffort } : {})}
            {...(handlers.onRateEffort && handlers.onSkipEffort ? { onSkip: handlers.onSkipEffort } : {})}
          />
        </Row>
      );
    case "log":
      return (
        <Row orb={{ state: "idle" }}>
          <WorkoutLogCard log={item.log} onSave={() => handlers.onApply?.(item.id)} onNotNow={() => handlers.onNotNow?.(item.id)} {...(handlers.onUndo ? { onUndo: () => handlers.onUndo?.(item.id) } : {})} {...(handlers.onEdit ? { onEdit: (edit: WorkoutEdit) => handlers.onEdit!(item.id, edit) } : {})} />
        </Row>
      );
    case "notice":
      return (
        <Row orb={item.coach ? { state: "idle" } : null}>
          <div className={`cp-card ${styles.plain}`} data-tone={item.tone}>
            {item.tone === "warn" && <IconWarn />}
            <div>
              {item.sections ? <AssessmentSections sections={item.sections} /> : item.text}
              {item.retryJob && handlers.retryJobs?.[item.retryJob] && (
                <div className={styles.retry}>
                  <button type="button" className="cp-btn" onClick={handlers.retryJobs[item.retryJob]} disabled={handlers.retryJobs.busy}>
                    {item.retryJob === "review" ? "Resume review" : item.retryJob === "note" ? "Retry note" : "Plan week"}
                  </button>
                </div>
              )}
            </div>
          </div>
        </Row>
      );
    case "off":
      return (
        <Row orb={null}>
          <article className={`cp-card cp-card--bracket ${styles.off}`} data-testid="coach-off">
            <div className={styles.offHead}>
              <CoachOrb size={44} />
              <h3 className={styles.offTitle}>The coach is off</h3>
            </div>
            <Link href="/app/settings" className="cp-btn primary">Open Settings</Link>
          </article>
        </Row>
      );
  }
}

/** The server pages newest first. Render oldest first, including in the accessibility tree. */
export function CoachThread({ items, handlers, listRef }: { items: ThreadItem[]; handlers: ThreadHandlers; listRef?: Ref<HTMLDivElement> }): ReactElement {
  return (
    <div ref={listRef} className={styles.thread} role="log" aria-live="polite" aria-label="Conversation with your coach" data-testid="coach-thread">
      {chronological(items).map((item) => <Entry key={item.id} item={item} handlers={handlers} />)}
    </div>
  );
}

function chronological(items: ThreadItem[]) {
  const ordered: ThreadItem[] = [];
  let previousDay: string | undefined;
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i]!;
    if (item.kind === "athlete" && item.day) {
      if (previousDay && previousDay !== item.day) ordered.push({ kind: "divider", id: `date-${item.id}`, label: shortDay(item.day) });
      previousDay = item.day;
    }
    if (item.kind === "note" && items[i - 1]?.kind === "divider") ordered.push(items[--i]!);
    if (item.kind === "divider" && item.id === "earlier") ordered.unshift(item);
    else ordered.push(item);
  }
  return ordered;
}
