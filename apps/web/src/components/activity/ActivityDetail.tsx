import type { ReactElement } from "react";
import { PageHeader } from "@/components/ui/PageHeader";
import type { ActivityDetailView } from "@/lib/today/activity-detail";
import styles from "./ActivityDetail.module.css";

/** A workout the watch recorded, as the app stores it: figures, time in heart-rate zones, best efforts and laps, each only when the watch has it. */
export function ActivityDetail({ view }: { view: ActivityDetailView }): ReactElement {
  return (
    <div className={styles.page} data-testid="activity-detail">
      <PageHeader title={view.title} eyebrow={<time dateTime={view.startedAt}>{view.when}</time>} back={{ href: "/app", label: "Today" }} />
      {view.figures.length > 0 && (
        <section className="cp-card" aria-label="Figures" data-testid="activity-figures">
          <dl className={styles.figures}>
            {view.figures.map((figure) => (
              <div key={figure.label} className={styles.figure}>
                <dt>{figure.label}</dt>
                <dd>{figure.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {view.zones && (
        <section className={`cp-card ${styles.card}`} aria-labelledby="activity-zones" data-testid="activity-zones">
          <h2 id="activity-zones">Heart rate zones</h2>
          <div className={styles.bar} aria-hidden="true">
            {view.zones.items.filter((zone) => zone.seconds > 0).map((zone) => (
              <span key={zone.zone} className={styles[`z${zone.zone}`]} style={{ flexGrow: zone.seconds }} />
            ))}
          </div>
          <ul className={styles.legend}>
            {view.zones.items.map((zone) => (
              <li key={zone.zone}>
                <span className={`${styles.swatch} ${styles[`z${zone.zone}`]}`} aria-hidden="true" />
                <span>{zone.label}</span>
                <b>{zone.minutes}</b>
              </li>
            ))}
          </ul>
        </section>
      )}
      {view.bests.length > 0 && (
        <section className={`cp-card ${styles.card}`} aria-labelledby="activity-bests" data-testid="activity-bests">
          <h2 id="activity-bests">Best efforts</h2>
          <dl className={styles.bests}>
            {view.bests.map((best) => (
              <div key={best.label}>
                <dt>{best.label}</dt>
                <dd>{best.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {view.laps && (
        <section className={`cp-card ${styles.card}`} aria-labelledby="activity-laps" data-testid="activity-laps">
          <h2 id="activity-laps">Laps</h2>
          <div className={styles.scroll} role="region" aria-labelledby="activity-laps" tabIndex={0}>
            <table className={styles.laps}>
              <thead>
                <tr>{view.laps.heads.map((head) => <th key={head} scope="col">{head}</th>)}</tr>
              </thead>
              <tbody>
                {view.laps.rows.map((cells, index) => (
                  <tr key={index}>{cells.map((cell, column) => <td key={view.laps!.heads[column]}>{cell}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
