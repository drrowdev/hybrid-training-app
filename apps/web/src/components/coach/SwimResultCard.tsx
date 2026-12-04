"use client";

import { useState, type ReactElement } from "react";
import type { SwimResultView } from "./coach-view";
import thread from "./CoachThread.module.css";
import styles from "./SwimResultCard.module.css";

const EFFORTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

/** Tapping the effort that is chosen clears it: an effort is not required. */
export const toggleEffort = (current: number | null, tapped: number): number | null => (current === tapped ? null : tapped);

/**
 * A swim of the watch that can be recorded as a swim of the athlete's plan: what the watch recorded and the swim it is recorded as, the effort they give it, and the buttons to record it or to put it aside. Without a way to
 * record there are no buttons.
 */
export function SwimResultCard({ result, onRecord, onNotThis }: {
  result: SwimResultView;
  onRecord?: (rpe: number | null) => void | Promise<void>;
  onNotThis?: () => void | Promise<void>;
}): ReactElement {
  const [rpe, setRpe] = useState<number | null>(null);
  const [pending, setPending] = useState<"record" | "skip" | null>(null);

  const run = async (which: "record" | "skip", action: () => void | Promise<void>) => {
    setPending(which);
    try {
      await action();
    } finally {
      setPending(null);
    }
  };

  return (
    <article className={`cp-card cp-card--bracket ${styles.card}`} data-testid="coach-swim-result">
      <div className={thread.caption}>
        <span className={thread.eyebrow}>Swim</span>
        <span className={thread.captionSub}>{result.dayLabel}</span>
      </div>
      <p className={styles.done} data-testid="coach-swim-result-done">{result.done}</p>
      <p className={styles.planned} data-testid="coach-swim-result-planned">{result.planned}</p>
      {onRecord && (
        <>
          <div className={styles.effort} data-testid="coach-swim-effort" data-value={rpe ?? ""}>
            <span className={thread.eyebrow} id={`effort-${result.activityId}`}>Effort</span>
            <div className={styles.efforts} role="group" aria-labelledby={`effort-${result.activityId}`}>
              {EFFORTS.map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={rpe === value}
                  className={styles.chip}
                  data-testid={`coach-swim-effort-${value}`}
                  onClick={() => setRpe((current) => toggleEffort(current, value))}
                  disabled={pending !== null}
                >
                  {value}
                </button>
              ))}
            </div>
          </div>
          <div className={thread.actions}>
            <button type="button" className={`cp-btn primary ${thread.apply}`} data-testid="coach-swim-result-record" onClick={() => void run("record", () => onRecord(rpe))} disabled={pending !== null}>
              {pending === "record" ? <span className={thread.spin} role="status" aria-label="Recording" /> : "Record swim"}
            </button>
            {onNotThis && (
              <button type="button" className="cp-btn ghost" data-testid="coach-swim-result-skip" onClick={() => void run("skip", onNotThis)} disabled={pending !== null}>Not this swim</button>
            )}
          </div>
        </>
      )}
    </article>
  );
}
