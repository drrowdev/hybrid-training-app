"use client";

import { useId, useState, type CSSProperties, type ReactElement } from "react";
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
  const [proposed, setProposed] = useState<Planner>();
  const names = { head: "Head Coach", sxc: "S×C" };
  const pct = spentUsd === null ? null : spendPct(spentUsd, capUsd);
  return (
    <section className={`cp-card ${styles.card}`} aria-label="Coach" data-testid="coach-settings">
      {!standalone && <h2 className={styles.title}>Coach</h2>}
      {choice && <div className={styles.choice}>
        <div className={styles.row}>
          <strong>Training planner</strong>
          <div className={styles.options} role="group" aria-label="Training planner">
            {(["sxc", "head"] as const).map(key => <button type="button" key={key}
              aria-pressed={choice.planner === key} disabled={pending}
              onClick={() => setProposed(key === choice.planner ? undefined : key)}>{names[key]}</button>)}
          </div>
        </div>
        {proposed && proposed !== choice.planner && <div className={styles.confirm}>
          <p>Switch to {names[proposed]}? Your {names[choice.planner]} plan will be hidden.</p>
          <div>
            <button type="button" disabled={pending} onClick={() => setProposed(undefined)}>Cancel</button>
            <button type="button" className="cp-btn primary" disabled={pending}
              onClick={() => { choice.select(proposed); setProposed(undefined); }}>Switch to {names[proposed]}</button>
          </div>
        </div>}
      </div>}
      <div className={styles.row}>
        <strong id={label}>Share training data</strong>
        <button type="button" role="switch" aria-checked={shared} aria-labelledby={label} className={styles.switch} disabled={pending} onClick={() => onToggle(!shared)} />
      </div>
      <p className={styles.privacy}>When sharing is on, Coach sends your training history, goals, limitations and messages to Azure for coaching.</p>
      {choice?.planner === "head" && !shared && <p className={styles.off}>Turn on sharing to open Head Coach.</p>}
      {pending && <p role="status">Saving…</p>}
      {error && <p className={styles.error} role="alert" data-testid="coach-settings-error">{error}</p>}
      <div className={styles.spend}>
        <div className={styles.spendTop}><span>Spent this month</span><b>{spentUsd === null ? "Unavailable" : formatSpend(spentUsd, capUsd)}</b></div>
        {pct !== null && <div className={styles.meter} data-full={pct >= 100} style={{ "--p": pct } as CSSProperties}><i /></div>}
      </div>
    </section>
  );
}
