import type { ReactElement } from "react";
import type { WeekWhyView } from "./coach-view";
import styles from "./WeekWhy.module.css";

/** Why the week is what it is: the kind of week and the coach's words for it, the week's minutes against the athlete's usual, and where the plan came to something other than what the coach asked, with the reason. */
export function WeekWhy({ why }: { why: WeekWhyView }): ReactElement {
  return (
    <section className={styles.why} aria-label="Why this week" data-testid="coach-week-why">
      <div className={styles.head}>
        <h4 className={styles.title} data-testid="coach-week-why-title">{why.title}</h4>
        <span className={styles.figures} data-testid="coach-week-why-figures">{why.figures}</span>
      </div>
      {why.event && <p className={styles.event} data-testid="coach-week-why-event">{why.event}</p>}
      {why.objective && <p className={styles.objective} data-testid="coach-week-why-objective">{why.objective}</p>}
      {why.keeps && <p className={styles.muted} data-testid="coach-week-why-keeps">{why.keeps}</p>}
      {why.evidence && <p className={styles.muted} data-testid="coach-week-why-evidence">{why.evidence}</p>}
      {why.rows.length > 0 && (
        <ul className={styles.rows} data-testid="coach-week-why-rows">
          {why.rows.map((row) => (
            <li key={row.modality} className={styles.row} data-testid="coach-week-why-row" data-modality={row.modality} data-changed={row.note !== null}>
              <span className={styles.label}>{row.label}</span>
              <span className={styles.minutes}><b>{row.minutes}</b> min</span>
              <span className={styles.usual}>usual {row.usual}{row.held > 0 ? ` · ${row.held} set elsewhere` : ""}</span>
              {row.note && <p className={styles.note} data-testid="coach-week-why-note">{row.note}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
