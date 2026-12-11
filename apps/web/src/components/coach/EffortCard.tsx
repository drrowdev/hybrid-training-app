"use client";

import { useState, type ReactElement } from "react";
import type { EffortRowView, EffortView } from "./coach-view";
import thread from "./CoachThread.module.css";
import styles from "./EffortCard.module.css";

const EFFORTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

type Pending = { activityId: string; rpe: number } | "skip" | null;

/** The rows of the card: a run or ride each, with its chips for an effort, or the effort it was given in their place. Without `onRate` there are no chips. */
export function EffortRows({ rows, saved, pending = null, onRate }: {
  rows: readonly EffortRowView[];
  saved: ReadonlyMap<string, number>;
  pending?: Pending;
  onRate?: (activityId: string, rpe: number) => void;
}): ReactElement {
  return (
    <ul className={styles.rows}>
      {rows.map((row) => {
        const value = saved.get(row.activityId);
        const labelId = `effort-${row.activityId}`;
        return (
          <li key={row.activityId} className={styles.row} data-testid="coach-effort-row" data-activity={row.activityId} data-saved={value ?? ""}>
            <div className={styles.head}>
              <span className={styles.label} id={labelId}>{row.label}</span>
              {value !== undefined && <span className={styles.value} role="img" aria-label={`Effort ${value} for ${row.name}`} data-testid="coach-effort-saved">{value}</span>}
            </div>
            {value === undefined && onRate && (
              <div className={styles.chips} role="group" aria-labelledby={labelId}>
                {EFFORTS.map((rpe) => (
                  <button
                    key={rpe}
                    type="button"
                    aria-label={`Effort ${rpe} for ${row.name}`}
                    aria-pressed={typeof pending === "object" && pending !== null && pending.activityId === row.activityId && pending.rpe === rpe}
                    className={styles.chip}
                    data-testid={`coach-effort-${row.activityId}-${rpe}`}
                    onClick={() => onRate(row.activityId, rpe)}
                    disabled={pending !== null}
                  >
                    {rpe}
                  </button>
                ))}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The runs and rides of the last days the athlete can rate, one row each: tapping an effort saves it at once and the row then shows it in place of the chips. The one button puts the rows that are still to be rated aside. `onRate`
 * resolves to false when the effort was not saved, and the row keeps its chips. Without a way to answer there are no buttons.
 */
export function EffortCard({ effort, onRate, onSkip }: {
  effort: EffortView;
  onRate?: (activityId: string, rpe: number) => boolean | void | Promise<boolean | void>;
  onSkip?: (activityIds: string[]) => void | Promise<void>;
}): ReactElement {
  const [saved, setSaved] = useState<ReadonlyMap<string, number>>(new Map());
  const [pending, setPending] = useState<Pending>(null);
  const open = effort.rows.filter((row) => !saved.has(row.activityId));

  const rate = async (activityId: string, rpe: number) => {
    setPending({ activityId, rpe });
    try {
      if ((await onRate!(activityId, rpe)) !== false) setSaved((current) => new Map(current).set(activityId, rpe));
    } finally {
      setPending(null);
    }
  };

  const skip = async () => {
    setPending("skip");
    try {
      await onSkip!(open.map((row) => row.activityId));
    } finally {
      setPending(null);
    }
  };

  return (
    <article className={`cp-card cp-card--bracket ${styles.card}`} data-testid="coach-effort">
      <div className={thread.caption}>
        <span className={thread.eyebrow}>Effort</span>
      </div>
      <EffortRows rows={effort.rows} saved={saved} pending={pending} {...(onRate ? { onRate: (activityId: string, rpe: number) => void rate(activityId, rpe) } : {})} />
      {onRate && onSkip && open.length > 0 && (
        <div className={`${thread.actions} ${styles.actions}`}>
          <button type="button" className="cp-btn ghost" data-testid="coach-effort-skip" onClick={() => void skip()} disabled={pending !== null}>Not now</button>
        </div>
      )}
    </article>
  );
}
