import type { ReactElement } from "react";
import type { WeekWhyView } from "./coach-view";
import styles from "./WeekWhy.module.css";

/** What the week is for, in the coach's words, with the event it is before or has in it. */
export function WeekWhy({ why, reasons }: { why: WeekWhyView; reasons: readonly string[] }): ReactElement | null {
  if (!why.event && reasons.length === 0) return null;
  return (
    <section className={styles.why} aria-label="About this week" data-testid="coach-week-why">
      {why.event && <p className={styles.event} data-testid="coach-week-why-event">{why.event}</p>}
      {reasons.map((reason, i) => <p key={i} className={styles.words} data-testid="coach-layout-reason">{reason}</p>)}
    </section>
  );
}
