import type { ReactElement } from "react";
import type { WeekWhyView } from "./coach-view";
import styles from "./WeekWhy.module.css";

/** What kind of week this is and why, in the coach's words: the phase it is in, the event, what the phase is for, and what is different about this week. */
export function WeekWhy({ why, reasons }: { why: WeekWhyView; reasons: readonly string[] }): ReactElement {
  return (
    <section className={styles.why} aria-label="Why this week" data-testid="coach-week-why">
      <h4 className={styles.title} data-testid="coach-week-why-title">{why.title}</h4>
      {why.event && <p className={styles.event} data-testid="coach-week-why-event">{why.event}</p>}
      {why.objective && <p className={styles.words} data-testid="coach-week-why-objective">{why.objective}</p>}
      {reasons.map((reason, i) => <p key={i} className={styles.words} data-testid="coach-layout-reason">{reason}</p>)}
    </section>
  );
}
