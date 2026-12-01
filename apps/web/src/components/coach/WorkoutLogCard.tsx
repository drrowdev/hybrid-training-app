"use client";

import { useState, type CSSProperties, type ReactElement } from "react";
import { IconCheck, IconWarn } from "./CoachIcons";
import type { WorkoutLogView } from "./coach-view";
import { UndoButton } from "./UndoButton";
import thread from "./CoachThread.module.css";
import styles from "./WorkoutLogCard.module.css";

/** A workout the athlete told the coach, to save or to leave: the exercises as the app names them, their sets, and what the checks said. Saving writes it as a session of their own. */
export function WorkoutLogCard({ log, onSave, onNotNow, onUndo }: {
  log: WorkoutLogView;
  onSave: () => void | Promise<void>;
  onNotNow: () => void;
  onUndo?: () => void | Promise<void>;
}): ReactElement {
  const [pending, setPending] = useState(false);

  const save = async () => {
    setPending(true);
    try {
      await onSave();
    } finally {
      setPending(false);
    }
  };

  return (
    <article className={`cp-card cp-card--bracket ${styles.card}`} data-status={log.status} data-testid="coach-log" aria-busy={pending}>
      <header className={styles.head}>
        <h3 className={styles.heading}>{log.title}</h3>
        <span className={styles.date} data-testid="coach-log-date">{log.dateLabel}</span>
      </header>

      <ul className={styles.rows}>
        {log.rows.map((row, i) => (
          <li key={i} className={styles.row} data-kind={row.kind} data-testid="coach-log-row" style={{ "--k": i } as CSSProperties}>
            <span className={styles.name}>{row.name}</span>
            <span className={styles.figures}>{row.kind === "exercise" ? row.sets : row.text}</span>
            {row.kind === "exercise" && row.rpe && <span className={styles.effort}>{row.rpe}</span>}
          </li>
        ))}
      </ul>

      {log.notInLibrary.length > 0 && <p className={thread.unmatched} data-testid="coach-log-unmatched">Not in the library, added to the notes: {log.notInLibrary.join(", ")}</p>}
      {log.incomplete.length > 0 && <p className={thread.unmatched} data-testid="coach-log-incomplete">No sets or minutes, added to the notes: {log.incomplete.join(", ")}</p>}
      {log.warnings.length > 0 && (
        <ul className={`${thread.lines} ${styles.warnings}`}>
          {log.warnings.map((warning, i) => (
            <li key={i} className={thread.line} data-tone="warn" data-testid="coach-log-warning">
              <IconWarn />
              <span>{warning}</span>
            </li>
          ))}
        </ul>
      )}
      {log.watch && <p className={styles.watch} data-testid="coach-log-watch">Watch: {log.watch}</p>}

      {log.status === "open" && (
        <div className={thread.actions}>
          <button type="button" className={`cp-btn primary ${thread.apply}`} data-testid="coach-log-save" onClick={save} disabled={pending}>
            {pending ? <span className={thread.spin} role="status" aria-label="Saving" /> : "Save"}
          </button>
          <button type="button" className="cp-btn ghost" data-testid="coach-log-not-now" onClick={onNotNow} disabled={pending}>Not now</button>
        </div>
      )}
      {log.status === "saved" && (
        <div className={thread.done}>
          <span className={thread.tick}><IconCheck /></span>
          <span>Saved</span>
          {log.undoable && onUndo && <UndoButton onUndo={onUndo} testId="coach-log-undo" />}
        </div>
      )}
      {log.status === "removed" && <div className={thread.undone} data-testid="coach-log-removed">Removed</div>}
    </article>
  );
}
