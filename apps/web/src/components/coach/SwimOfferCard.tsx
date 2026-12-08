"use client";

import { useState, type ReactElement } from "react";
import type { SwimOfferView } from "./coach-view";
import styles from "./CoachThread.module.css";

/** The offer to write the swims again for what the athlete holds true of their swimming now: the swim plan they have is written for something else. */
export function SwimOfferCard({ offer, onWrite, onNotNow }: { offer: SwimOfferView; onWrite?: () => void | Promise<void>; onNotNow?: () => void }): ReactElement {
  const [pending, setPending] = useState(false);
  const write = async () => {
    if (!onWrite) return;
    setPending(true);
    try {
      await onWrite();
    } finally {
      setPending(false);
    }
  };
  return (
    <article className={`cp-card cp-card--bracket ${styles.preview}`} data-testid="coach-swim-offer">
      <h3 className={styles.previewTitle}>Swim plan</h3>
      <p className={styles.offerText}>{`It's written for ${offer.was}.`}</p>
      <div className={`${styles.actions} ${styles.offerActions}`}>
        {onWrite && (
          <button type="button" className="cp-btn primary" data-testid="coach-swim-offer-write" onClick={write} disabled={pending}>
            {pending ? <span className={styles.spin} role="status" aria-label="Writing" /> : `Write the swims for ${offer.now}`}
          </button>
        )}
        {onNotNow && <button type="button" className="cp-btn ghost" data-testid="coach-swim-offer-not-now" onClick={onNotNow} disabled={pending}>Not now</button>}
      </div>
    </article>
  );
}
