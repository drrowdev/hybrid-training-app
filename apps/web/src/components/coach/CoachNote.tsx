"use client";

import { useMemo, useRef, type CSSProperties, type ReactElement, type ReactNode } from "react";
import { AheadBars, LastWeekBars } from "./CoachFigures";
import { IconBulb, IconCheck } from "./CoachIcons";
import { useInView, useReducedMotion } from "./coach-motion";
import { aheadCaption, splitWords, wordDelayMs, type NoteView } from "./coach-view";
import styles from "./CoachThread.module.css";

const style = (vars: Record<string, string | number>): CSSProperties => vars as CSSProperties;

/** A part of a note that appears once the text above it has, as it scrolls into view. */
export function Figure({ active, delay, caption, sub, gone = false, children }: {
  active: boolean;
  delay: number;
  caption?: string;
  sub?: ReactNode;
  /** The part has been dismissed: it collapses, and can no longer be reached by keyboard or screen reader. */
  gone?: boolean;
  children: (shown: boolean) => ReactNode;
}): ReactElement {
  const reduced = useReducedMotion();
  const [ref, seen] = useInView<HTMLElement>(active, 0.2);
  const shown = seen || reduced;
  return (
    <section ref={ref} className={styles.figure} data-in={shown} data-gone={gone} inert={gone} aria-hidden={gone || undefined} style={style({ "--d": `${delay}s` })}>
      {caption && (
        <div className={styles.caption}>
          <span className={styles.eyebrow}>{caption}</span>
          {sub && <span className={styles.captionSub}>{sub}</span>}
        </div>
      )}
      {children(shown)}
    </section>
  );
}

/** The weekly note: the text appears word by word the first time it is read; tapping skips that. Then what they did last week, the weeks ahead, the questions and one suggestion. */
export function CoachNote({ note, revealing, onSkip, onAnswer, onDismissSuggestion }: {
  note: NoteView;
  revealing: boolean;
  onSkip: () => void;
  /** Absent where the athlete cannot reply: a question is then shown without a button. */
  onAnswer?: (questionId: string) => void;
  onDismissSuggestion: () => void;
}): ReactElement {
  const paragraphs = useMemo(() => note.paragraphs.map(splitWords), [note.paragraphs]);
  const starts = paragraphs.map((_, i) => paragraphs.slice(0, i).reduce((count, words) => count + words.length, 0));
  const total = paragraphs.reduce((count, words) => count + words.length, 0);
  const settled = !revealing;
  const article = useRef<HTMLElement | null>(null);
  // The button that was pressed is about to become unreachable: keep keyboard focus in the note.
  const dismiss = () => {
    article.current?.focus({ preventScroll: true });
    onDismissSuggestion();
  };

  return (
    <article ref={article} tabIndex={-1} className={`cp-card cp-card--bracket ${styles.note}`} data-testid="coach-note" onClick={revealing ? onSkip : undefined}>
      <div className={styles.noteMeta}>
        <span className={styles.eyebrow}>{note.eyebrow}</span>
        {note.planUpdated && <span className={styles.chip}>Plan updated</span>}
      </div>
      <div className={styles.noteBody} data-state={revealing ? "go" : "done"} style={style({ "--wd": `${wordDelayMs(total)}ms` })}>
        {paragraphs.map((words, p) => (
          <p key={p}>
            {words.map((word, w) => (
              <span key={w}>
                <span className={styles.word} style={style({ "--i": (starts[p] ?? 0) + w })}>{word}</span>{" "}
              </span>
            ))}
          </p>
        ))}
      </div>

      {note.last && (
        <Figure active={settled} delay={0.05} caption="Last week" sub={<><b>{note.last.did}</b> of {note.last.planned} planned minutes</>}>
          {(shown) => <LastWeekBars view={note.last!} active={shown} />}
        </Figure>
      )}
      {note.ahead && (
        <Figure active={settled} delay={0.1} caption={aheadCaption(note.ahead.weeks.length)} sub="minutes · dashed = before">
          {(shown) => <AheadBars view={note.ahead!} active={shown} />}
        </Figure>
      )}
      {note.questions.length > 0 && (
        <Figure active={settled} delay={0.1} caption="Questions" sub={note.questions.length}>
          {() => (
            <div className={styles.questions}>
              {note.questions.map((question) => (
                <div key={question.id} className={styles.question} data-answered={question.answered}>
                  <div>{question.text}</div>
                  {question.answered ? (
                    <span className={styles.answered}><IconCheck />Answered</span>
                  ) : onAnswer ? (
                    <button type="button" className={`cp-btn ${styles.small}`} data-testid="coach-answer" onClick={() => onAnswer(question.id)} aria-label={`Answer: ${question.text}`}>Answer</button>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </Figure>
      )}
      {note.suggestion && (
        <Figure active={settled} delay={0.1} gone={note.suggestion.dismissed}>
          {() => (
            <div className={styles.suggestion}>
              <span className={styles.suggestionIcon}><IconBulb /></span>
              <div>
                <span className={styles.eyebrow}>Suggestion</span>
                <p>{note.suggestion!.text}</p>
                <button type="button" className={`cp-btn ghost ${styles.small}`} data-testid="coach-dismiss-suggestion" onClick={dismiss}>Dismiss</button>
              </div>
            </div>
          )}
        </Figure>
      )}
      {note.unmatched.length > 0 && <p className={styles.unmatched} data-testid="coach-unmatched">Not matched to your record: {note.unmatched.join(", ")}</p>}
    </article>
  );
}
