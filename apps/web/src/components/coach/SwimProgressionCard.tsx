"use client";

import { useState, type ReactElement } from "react";
import type { SwimProgressionFactView, SwimProgressionView } from "./coach-view";
import { toggleEffort } from "./SwimResultCard";
import thread from "./CoachThread.module.css";
import styles from "./SwimProgressionCard.module.css";

const EFFORTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

const BASIS_LABEL: Record<SwimProgressionFactView["basis"], string> = { record: "Record", stated: "Your rating", default: "Default" };

type Pending = "primary" | "secondary" | null;

/**
 * The week of swims just ended. Without effort the swimming module holds the plan as it is, so the card asks once for one effort for the week and applies it to the swims that have none. With it, the card says what the module
 * recommends for the week ahead and what that rests on, to apply or to keep the week as planned. Without a way to answer there are no buttons.
 */
export function SwimProgressionCard({ progression, onEffort, onSkip, onApply, onKeep }: {
  progression: SwimProgressionView;
  onEffort?: (rpe: number) => void | Promise<void>;
  onSkip?: () => void | Promise<void>;
  onApply?: () => void | Promise<void>;
  onKeep?: () => void | Promise<void>;
}): ReactElement {
  const [rpe, setRpe] = useState<number | null>(null);
  const [pending, setPending] = useState<Pending>(null);

  const run = async (which: Exclude<Pending, null>, action: () => void | Promise<void>) => {
    setPending(which);
    try {
      await action();
    } finally {
      setPending(null);
    }
  };

  if (progression.kind === "effort") {
    const labelId = `swim-effort-${progression.planId}-${progression.week}`;
    return (
      <article className={`cp-card cp-card--bracket ${styles.card}`} data-testid="coach-swim-progression" data-kind="effort">
        <div className={thread.caption}>
          <span className={thread.eyebrow}>Swim</span>
          <span className={thread.captionSub}>{progression.weekLabel}</span>
        </div>
        <ul className={styles.swims} data-testid="coach-swim-progression-swims">
          {progression.swims.map((swim) => <li key={swim}>{swim}</li>)}
        </ul>
        {onEffort && (
          <>
            <div className={styles.effort} data-testid="coach-swim-progression-effort" data-value={rpe ?? ""}>
              <span className={thread.eyebrow} id={labelId}>Effort for the week</span>
              <div className={styles.efforts} role="group" aria-labelledby={labelId}>
                {EFFORTS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={rpe === value}
                    className={styles.chip}
                    data-testid={`coach-swim-progression-effort-${value}`}
                    onClick={() => setRpe((current) => toggleEffort(current, value))}
                    disabled={pending !== null}
                  >
                    {value}
                  </button>
                ))}
              </div>
            </div>
            <div className={thread.actions}>
              <button type="button" className={`cp-btn primary ${thread.apply}`} data-testid="coach-swim-progression-save" onClick={() => void run("primary", () => onEffort(rpe!))} disabled={pending !== null || rpe === null}>
                {pending === "primary" ? <span className={thread.spin} role="status" aria-label="Saving" /> : "Save effort"}
              </button>
              {onSkip && (
                <button type="button" className="cp-btn ghost" data-testid="coach-swim-progression-skip" onClick={() => void run("secondary", onSkip)} disabled={pending !== null}>Not now</button>
              )}
            </div>
          </>
        )}
      </article>
    );
  }

  return (
    <article className={`cp-card cp-card--bracket ${styles.card}`} data-testid="coach-swim-progression" data-kind="proposal">
      <div className={thread.caption}>
        <span className={thread.eyebrow}>Swim</span>
        <span className={thread.captionSub}>{progression.weekLabel}</span>
      </div>
      <h3 className={styles.verdict} data-testid="coach-swim-progression-verdict">{progression.verdict}</h3>
      <ul className={styles.facts} data-testid="coach-swim-progression-facts">
        {progression.facts.map((fact) => (
          <li key={fact.label} className={styles.fact} data-basis={fact.basis} data-testid="coach-swim-progression-fact">
            <span className={styles.factLabel}>{fact.label}</span>
            <span className={styles.factValue}>{fact.value}</span>
            <span className={styles.basis}>{BASIS_LABEL[fact.basis]}</span>
          </li>
        ))}
      </ul>
      {progression.changes.length > 0 && (
        <ul className={styles.changes} data-testid="coach-swim-progression-changes">
          {progression.changes.map((change) => (
            <li key={change.dayLabel} className={styles.change}>
              <span className={styles.when}>{change.dayLabel}</span>
              <span className={styles.total}>{change.before} → {change.after}</span>
            </li>
          ))}
        </ul>
      )}
      {onApply && (
        <div className={thread.actions}>
          <button type="button" className={`cp-btn primary ${thread.apply}`} data-testid="coach-swim-progression-apply" onClick={() => void run("primary", onApply)} disabled={pending !== null}>
            {pending === "primary" ? <span className={thread.spin} role="status" aria-label="Saving" /> : progression.apply}
          </button>
          {progression.keep && onKeep && (
            <button type="button" className="cp-btn ghost" data-testid="coach-swim-progression-keep" onClick={() => void run("secondary", onKeep)} disabled={pending !== null}>{progression.keep}</button>
          )}
        </div>
      )}
    </article>
  );
}
