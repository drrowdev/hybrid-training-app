"use client";

import { useState, type ReactElement } from "react";
import styles from "./CoachThread.module.css";

/** Puts back what the athlete just applied or saved. It is busy until the server has answered, and the card is drawn again from what the server then shows. `label` is what it does when that is not "Undo". */
export function UndoButton({ onUndo, testId, label = "Undo", busyLabel = "Undoing" }: { onUndo: () => void | Promise<void>; testId: string; label?: string; busyLabel?: string }): ReactElement {
  const [pending, setPending] = useState(false);

  const undo = async () => {
    setPending(true);
    try {
      await onUndo();
    } finally {
      setPending(false);
    }
  };

  return (
    <button type="button" className={`cp-btn ghost ${styles.undo}`} data-testid={testId} onClick={undo} disabled={pending}>
      {pending ? <span className={styles.undoSpin} role="status" aria-label={busyLabel} /> : label}
    </button>
  );
}
