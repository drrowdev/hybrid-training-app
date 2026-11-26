"use client";

import { useId, type CSSProperties, type ReactElement } from "react";
import { formatSpend, spendPct } from "./coach-view";
import styles from "./CoachSettingsCard.module.css";

/** The one place the coach is turned on and off, with what it has cost this month against the monthly limit. */
export function CoachSettingsCard({ shared, pending = false, error = null, spentUsd, capUsd, onToggle }: {
  shared: boolean;
  /** A change is being saved. */
  pending?: boolean;
  /** Why the last change was not kept. */
  error?: string | null;
  spentUsd: number;
  capUsd: number;
  onToggle: (next: boolean) => void;
}): ReactElement {
  const label = useId();
  const pct = spendPct(spentUsd, capUsd);
  return (
    <section className={`cp-card ${styles.card}`} aria-label="Coach" data-testid="coach-settings">
      <h2 className={styles.title}>Coach</h2>
      <div className={styles.row}>
        <span id={label}>Share training data with the coach</span>
        <button type="button" role="switch" aria-checked={shared} aria-labelledby={label} className={styles.switch} disabled={pending} onClick={() => onToggle(!shared)} />
      </div>
      {error && <p className={styles.error} role="alert" data-testid="coach-settings-error">{error}</p>}
      <div className={styles.spend}>
        <div className={styles.spendTop}><span>Spent this month</span><b>{formatSpend(spentUsd, capUsd)}</b></div>
        <div className={styles.meter} data-full={pct >= 100} style={{ "--p": pct } as CSSProperties}><i /></div>
      </div>
    </section>
  );
}
