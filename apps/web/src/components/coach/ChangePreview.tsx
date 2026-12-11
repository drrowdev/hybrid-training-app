"use client";

import { useState, type ReactElement } from "react";
import { AheadBars, OutlineBands } from "./CoachFigures";
import { IconAsk, IconCheck, IconWarn } from "./CoachIcons";
import { useInView, useReducedMotion } from "./coach-motion";
import { changeCaption, outlineCaption, type PreviewView } from "./coach-view";
import { UndoButton } from "./UndoButton";
import styles from "./CoachThread.module.css";

/** A change the coach would make: what it understood, what it still needs to know, the weeks before and after, and the choice to apply it. Without `onAnswer`, a question it needs answered has no button. */
export function ChangePreview({ preview, onApply, onNotNow, onUndo, onAnswer }: {
  preview: PreviewView;
  onApply: () => void | Promise<void>;
  onNotNow: () => void;
  onUndo?: () => void | Promise<void>;
  onAnswer?: (question: string) => void;
}): ReactElement {
  const [pending, setPending] = useState(false);
  const reduced = useReducedMotion();
  const [ref, seen] = useInView<HTMLDivElement>(true, 0.2);

  const apply = async () => {
    setPending(true);
    try {
      await onApply();
    } finally {
      setPending(false);
    }
  };

  return (
    <article className={`cp-card cp-card--bracket ${styles.preview}`} data-status={preview.status} data-testid="coach-preview">
      <h3 className={styles.previewTitle}>{preview.title}</h3>
      <ul className={styles.lines}>
        {preview.lines.map((line, i) => (
          <li key={i} className={styles.line} data-tone={line.tone}>
            {line.tone === "ask" ? <IconAsk /> : line.tone === "warn" ? <IconWarn /> : <IconCheck />}
            {line.tone === "ask" && onAnswer && preview.status === "open" ? (
              <div className={styles.asked}>
                <span>{line.text}</span>
                <button type="button" className={`cp-btn ${styles.small}`} data-testid="coach-preview-answer" aria-label={`Answer: ${line.text}`} onClick={() => onAnswer(line.text)}>Answer</button>
              </div>
            ) : (
              <span>{line.text}</span>
            )}
          </li>
        ))}
      </ul>
      {preview.blocked && (
        <div className={styles.blocked}>
          <IconWarn />
          <div>{preview.blocked}</div>
        </div>
      )}
      {preview.ahead && (
        <div ref={ref} className={styles.previewFigure}>
          {preview.ahead.weeks.length > 0 && (
            <>
              <div className={styles.caption}><span className={styles.eyebrow}>{changeCaption(preview.ahead)}</span></div>
              <AheadBars view={preview.ahead} active={seen || reduced} showWas={preview.status !== "applied"} />
            </>
          )}
          {preview.ahead.outline && (
            <div className={preview.ahead.weeks.length > 0 ? styles.outlineAfter : undefined}>
              <div className={styles.caption}><span className={styles.eyebrow}>{outlineCaption(preview.ahead.outline)}</span></div>
              <OutlineBands outline={preview.ahead.outline} />
            </div>
          )}
        </div>
      )}
      {preview.fact && <div className={styles.fact}>{preview.fact.label} <b>{preview.fact.value}</b></div>}
      {preview.status === "open" && (
        <div className={styles.actions}>
          {!preview.blocked && (
            <button type="button" className={`cp-btn primary ${styles.apply}`} data-testid="coach-apply" onClick={apply} disabled={pending}>
              {pending ? <span className={styles.spin} role="status" aria-label="Applying" /> : "Apply"}
            </button>
          )}
          <button type="button" className="cp-btn ghost" data-testid="coach-not-now" onClick={onNotNow} disabled={pending}>{preview.blocked ? "Dismiss" : "Not now"}</button>
        </div>
      )}
      {preview.status === "applied" && (
        <div className={styles.done}>
          <span className={styles.tick}><IconCheck /></span>
          <span>Applied</span>
          {preview.undoable && onUndo && <UndoButton onUndo={onUndo} testId="coach-undo" />}
        </div>
      )}
      {preview.status === "undone" && <div className={styles.undone} data-testid="coach-undone">Undone</div>}
    </article>
  );
}
