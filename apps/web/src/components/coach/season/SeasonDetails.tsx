"use client";

import type { ReactElement } from "react";
import type { SeasonPageModel } from "@/lib/coach/season-view";
import styles from "./season.module.css";

/** What the coach works from: the races, and what the athlete told it or their plans and record show, each with what it rests on. What was never told says so. */
export function SeasonDetails({ model }: { model: SeasonPageModel }): ReactElement {
  return (
    <section className={`cp-card cp-card--bracket ${styles.card}`} aria-label="Your details" data-testid="season-details">
      <div className={styles.head}>
        <h2 className={styles.title}>Your details</h2>
      </div>
      {model.races.length > 0 && (
        <div className={styles.group}>
          <h3>Races</h3>
          <ul className={styles.facts}>
            {model.races.map((race) => (
              <li key={race.id}>
                <b>{race.name}</b>
                <small>{race.dateLabel} · Priority {race.priority}</small>
              </li>
            ))}
          </ul>
        </div>
      )}
      {model.details.map((group) => (
        <div key={group.title} className={styles.group}>
          <h3>{group.title}</h3>
          <ul className={styles.facts}>
            {group.rows.map((row) => (
              <li key={row.id} data-testid={`detail-${row.id}`}>
                <small>{row.label}</small>
                {row.value === null ? <b className={styles.unknown}>Not told</b> : <b>{row.value}</b>}
                {row.basis && <small className={styles.basis}>{row.basis}</small>}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
