"use client";

import { useState, type CSSProperties, type ReactElement } from "react";
import { IconCheck, IconWarn } from "./CoachIcons";
import { type WeekLayoutView } from "./coach-view";
import thread from "./CoachThread.module.css";
import styles from "./WeekLayoutCard.module.css";

const style = (vars: Record<string, string | number>): CSSProperties => vars as CSSProperties;

/** The coach's layout of a week: the seven days with their sessions, the reasons the coach gave, and what the conventions said of it, to accept or to leave. */
export function WeekLayoutCard({ week, onAccept, onNotNow }: {
  week: WeekLayoutView;
  onAccept: () => void | Promise<void>;
  onNotNow: () => void;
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
    <article className={`cp-card cp-card--bracket ${styles.card}`} data-status={week.status} data-testid="coach-layout">
      <header className={styles.head}>
        <h3 className={styles.heading}>{week.title}</h3>
        <span className={styles.total}><b>{week.total}</b> min</span>
      </header>

      <ol className={styles.days}>
        {week.days.map((entry, k) => (
          <li key={entry.day} className={styles.day} data-testid="coach-layout-day" data-empty={entry.sessions.length === 0} style={style({ "--k": k })}>
            <div className={styles.name}>
              <span>{entry.day}</span>
              <span>{entry.dateLabel}</span>
            </div>
            {entry.sessions.length === 0 ? (
              <div className={styles.rest}>Rest</div>
            ) : (
              <ul className={styles.sessions}>
                {entry.sessions.map((session, i) => (
                  <li
                    key={i}
                    className={styles.session}
                    data-testid="coach-layout-session"
                    data-modality={session.modality}
                    data-intensity={session.intensity}
                    data-held={session.held}
                    style={style({ "--c": `var(--m-${session.modality})` })}
                  >
                    <span className={styles.what}><span className={styles.sr}>{session.label}: </span>{session.title}</span>
                    <span className={styles.meta}>
                      <span className={styles.min}>{session.minutes} min</span>
                      <span className={styles.tag}>{session.held ? "Set elsewhere" : session.intensity}</span>
                    </span>
                    {session.note && <span className={styles.note}>{session.note}</span>}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ol>

      {week.reasons.length > 0 && (
        <div className={styles.reasons}>
          {week.reasons.map((reason, i) => <p key={i} data-testid="coach-layout-reason">{reason}</p>)}
        </div>
      )}
      {week.warnings.length > 0 && (
        <ul className={`${thread.lines} ${styles.warnings}`}>
          {week.warnings.map((warning, i) => (
            <li key={i} className={thread.line} data-tone="warn" data-testid="coach-layout-warning">
              <IconWarn />
              <span>{warning}</span>
            </li>
          ))}
        </ul>
      )}
      {week.unmatched.length > 0 && <p className={thread.unmatched} data-testid="coach-layout-unmatched">Not matched to your record: {week.unmatched.join(", ")}</p>}

      {week.status === "open" && (
        <div className={thread.actions}>
          <button type="button" className={`cp-btn primary ${thread.apply}`} data-testid="coach-layout-accept" onClick={accept} disabled={pending}>
            {pending ? <span className={thread.spin} role="status" aria-label="Accepting" /> : "Accept"}
          </button>
          <button type="button" className="cp-btn ghost" data-testid="coach-layout-not-now" onClick={onNotNow} disabled={pending}>Not now</button>
        </div>
      )}
      {week.status === "accepted" && (
        <div className={thread.done}>
          <span className={thread.tick}><IconCheck /></span>
          Accepted
        </div>
      )}
    </article>
  );
}
