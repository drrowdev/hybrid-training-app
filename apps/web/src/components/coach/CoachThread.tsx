"use client";

import Link from "next/link";
import { useEffect, useState, type ReactElement, type ReactNode, type Ref } from "react";
import { ChangePreview } from "./ChangePreview";
import { CoachNote } from "./CoachNote";
import { CoachOrb, type OrbState } from "./CoachOrb";
import { IconChevron, IconWarn } from "./CoachIcons";
import { useReducedMotion } from "./coach-motion";
import { revealMs, splitWords, type ThreadItem } from "./coach-view";
import styles from "./CoachThread.module.css";

export type ThreadHandlers = {
  onAnswer: (noteId: string, questionId: string) => void;
  onDismissSuggestion: (noteId: string) => void;
  onApply: (previewId: string) => void | Promise<void>;
  onNotNow: (previewId: string) => void;
};

function Row({ orb, children }: { orb: { state: OrbState; attention?: boolean } | null; children: ReactNode }): ReactElement {
  return (
    <div className={styles.row}>
      <div className={`${styles.avatar} ${orb ? "" : styles.avatarEmpty}`}>{orb && <CoachOrb size={32} state={orb.state} attention={orb.attention} />}</div>
      {children}
    </div>
  );
}

/** The note's row: its orb pulses while the text appears, and rings once when the note has not been read. */
function NoteRow({ item, handlers }: { item: Extract<ThreadItem, { kind: "note" }>; handlers: ThreadHandlers }): ReactElement {
  const reduced = useReducedMotion();
  const [done, setDone] = useState(false);
  const words = item.note.paragraphs.reduce((count, paragraph) => count + splitWords(paragraph).length, 0);
  const revealing = item.reveal && !reduced && !done;
  useEffect(() => {
    if (!revealing) return;
    const timer = setTimeout(() => setDone(true), revealMs(words));
    return () => clearTimeout(timer);
  }, [revealing, words]);

  return (
    <Row orb={{ state: revealing ? "speaking" : "idle", attention: item.unread }}>
      <CoachNote
        note={item.note}
        revealing={revealing}
        onSkip={() => setDone(true)}
        onAnswer={(questionId) => handlers.onAnswer(item.id, questionId)}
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
          <ChangePreview preview={item.preview} onApply={() => handlers.onApply(item.id)} onNotNow={() => handlers.onNotNow(item.id)} />
        </Row>
      );
    case "notice":
      return (
        <Row orb={null}>
          <div className={`cp-card ${styles.plain}`} data-tone={item.tone}>
            {item.tone === "warn" && <IconWarn />}
            <div>{item.text}</div>
          </div>
        </Row>
      );
    case "off":
      return (
        <Row orb={null}>
          <article className={`cp-card cp-card--bracket ${styles.off}`}>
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

/** The conversation, oldest first: notes, what the athlete said, and the changes the coach proposes. */
export function CoachThread({ items, handlers, listRef }: { items: ThreadItem[]; handlers: ThreadHandlers; listRef?: Ref<HTMLDivElement> }): ReactElement {
  return (
    <div ref={listRef} className={styles.thread} role="log" aria-live="polite" aria-label="Conversation with your coach" data-testid="coach-thread">
      {items.map((item) => <Entry key={item.id} item={item} handlers={handlers} />)}
    </div>
  );
}
