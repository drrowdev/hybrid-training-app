"use client";

import { useId, type CSSProperties, type ReactElement } from "react";
import { formatSpend, spendPct } from "./coach-view";
import styles from "./CoachSettingsCard.module.css";
import type { Planner } from "@/lib/coach/head-coach-journal";

/** The one place the coach is turned on and off, with what it has cost this month against the monthly limit. */
export function CoachSettingsCard({ shared, pending = false, error = null, spentUsd, capUsd, onToggle, choice, standalone }: {
  standalone?: boolean;
  choice?: { planner: Planner; select: (value: Planner) => void } | null | undefined;
  shared: boolean;
  /** A change is being saved. */
  pending?: boolean;
  /** Why the last change was not kept. */
  error?: string | null;
  spentUsd: number | null;
  capUsd: number;
  onToggle: (next: boolean) => void;
}): ReactElement {
  const label = useId();
  const pct = spentUsd === null ? null : spendPct(spentUsd, capUsd);
  return (
    <section className={`cp-card ${styles.card}`} aria-label="Coach" data-testid="coach-settings">
      {!standalone && <h2 className={styles.title}>Coach</h2>}
      {choice && <label className={`${styles.row} ${styles.choice}`}>Training planner
        <select value={choice.planner} disabled={pending}
          onChange={e => choice.select(e.target.value === "head" ? "head" : "sxc")}>
          <option value="sxc">S×C</option>
          <option value="head">Head Coach</option>
        </select>
      </label>}
      <div className={styles.row}>
        <span id={label}>Share training data with the coach</span>
        <button type="button" role="switch" aria-checked={shared} aria-labelledby={label} className={styles.switch} disabled={pending} onClick={() => onToggle(!shared)} />
      </div>
      <details className={styles.privacy}><summary>Data sharing</summary>
        Coach sends your training history, goals and messages to Azure for coaching.
      </details>
      {error && <p className={styles.error} role="alert" data-testid="coach-settings-error">{error}</p>}
      <div className={styles.spend}>
        <div className={styles.spendTop}><span>Spent this month</span><b>{spentUsd === null ? "Unavailable" : formatSpend(spentUsd, capUsd)}</b></div>
        {pct !== null && <div className={styles.meter} data-full={pct >= 100} style={{ "--p": pct } as CSSProperties}><i /></div>}
      </div>
    </section>
  );
}
