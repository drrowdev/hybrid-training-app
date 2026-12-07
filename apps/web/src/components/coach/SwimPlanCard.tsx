"use client";

import { useState, type ReactElement } from "react";
import { IconCheck } from "./CoachIcons";
import { SwimPlanBody } from "./SwimPlanBody";
import { UndoButton } from "./UndoButton";
import type { SwimPlanView } from "./coach-view";
import thread from "./CoachThread.module.css";
import styles from "./SwimPlanCard.module.css";

/**
 * The coach's swimming plan accepted on its own: what it is in a line and what it holds (`SwimPlanBody`). A plan the coach makes with a week is shown in the week's card, and is not a card of its own.
 * An open plan is accepted or left here, and an accepted one can be taken back out of the calendar.
 */
export function SwimPlanCard({ swim, onAccept, onNotNow, onUndo, defaultOpen = false }: {
  swim: SwimPlanView;
  onAccept: () => void | Promise<void>;
  onNotNow: () => void;
  /** Takes the accepted plan back out of the calendar; absent where nothing can be taken back. */
  onUndo?: () => void | Promise<void>;
  defaultOpen?: boolean;
}): ReactElement {
  const [pending, setPending] = useState(false);

  const accept = async () => {
    setPending(true);
    try {
      await onAccept();
    } finally {
      setPending(false);
    }
  };

  return (
    <article className={`cp-card cp-card--bracket ${styles.card}`} data-status={swim.status} data-testid="coach-swim">
      <header className={styles.head}>
        <h3 className={styles.heading}>Swim plan</h3>
        <p className={styles.summary} data-testid="coach-swim-summary">{swim.summary}</p>
      </header>

      <SwimPlanBody swim={swim} defaultOpen={defaultOpen} />

      {swim.status === "open" && (
        <div className={thread.actions}>
          <button type="button" className={`cp-btn primary ${thread.apply}`} data-testid="coach-swim-accept" onClick={accept} disabled={pending}>
            {pending ? <span className={thread.spin} role="status" aria-label="Accepting" /> : "Accept"}
          </button>
          <button type="button" className="cp-btn ghost" data-testid="coach-swim-not-now" onClick={onNotNow} disabled={pending}>Not now</button>
        </div>
      )}
      {swim.status === "accepted" && (
        <div className={thread.done}>
          <span className={thread.tick}><IconCheck /></span>
          Accepted
          {swim.undoable && onUndo && <UndoButton onUndo={onUndo} testId="coach-swim-undo" label="Remove plan" busyLabel="Removing" />}
        </div>
      )}
    </article>
  );
}
