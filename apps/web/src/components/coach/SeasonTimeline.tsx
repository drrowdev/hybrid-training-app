"use client";

import { useEffect, useId, useRef, useState, type CSSProperties, type ReactElement } from "react";
import Link from "next/link";
import { PHASE_LABEL, seasonPath, type SeasonView } from "./coach-view";
import { useInView, useReducedMotion } from "./coach-motion";
import styles from "./SeasonTimeline.module.css";

const style = (vars: Record<string, string | number>): CSSProperties => vars as CSSProperties;
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
/** Where an event's label sits along the chart: from the start, from the end, or centred on the event. */
const place = (event: SeasonView["events"][number]): Record<string, string | number> =>
  event.align === "start" ? { left: `${Math.max(0, event.at * 100 - 4)}%` }
  : event.align === "end" ? { right: 0, textAlign: "right" }
  : { left: `${event.at * 100}%`, transform: "translateX(-50%)" };

/** The weekly total as an area over the phases as bands, with the events along it. Tap a phase to read what it is for. The area follows the weeks when they change. */
export function SeasonTimeline({ view }: { view: SeasonView }): ReactElement {
  const gradient = `season-${useId().replace(/:/g, "")}`;
  const reduced = useReducedMotion();
  const [ref, seen] = useInView<HTMLDivElement>(true, 0.3);
  const [picked, setPicked] = useState<number | null>(null);
  const selected = view.bands[picked ?? view.firstBand] ?? view.bands[0];

  const key = view.totals.join(",");
  const [animated, setAnimated] = useState(view.totals);
  const settled = useRef(view.totals);
  useEffect(() => {
    const from = settled.current;
    const to = view.totals;
    if (reduced || from.length !== to.length || from.join(",") === to.join(",")) {
      settled.current = to;
      return;
    }
    const began = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - began) / 450);
      const eased = 1 - Math.pow(1 - progress, 3);
      setAnimated(to.map((total, i) => (from[i] ?? total) + (total - (from[i] ?? total)) * eased));
      if (progress < 1) frame = requestAnimationFrame(tick);
      else settled.current = to;
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // The totals are compared by value through `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, reduced]);

  const { line, fill } = seasonPath(!reduced && animated.length === view.totals.length ? animated : view.totals);
  const lanes = Math.max(1, ...view.events.map((event) => event.lane + 1));

  return (
    <section className={`cp-card cp-card--bracket ${styles.season}`} aria-label="Season" data-testid="coach-season">
      <div className={styles.head}>
        <h2 className={styles.title}>Season</h2>
        <span className={styles.count}>{plural(view.weekCount, "week")}{view.events.length > 0 && ` · ${plural(view.events.length, "event")}`}</span>
      </div>

      <div ref={ref} className={styles.chart} data-active={seen} style={style({ "--lanes": lanes })}>
        <div className={styles.area}>
          <svg viewBox="0 0 320 92" preserveAspectRatio="none" aria-hidden>
            <defs>
              <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" style={{ stopColor: "var(--cp-accent)", stopOpacity: 0.34 }} />
                <stop offset="1" style={{ stopColor: "var(--cp-accent)", stopOpacity: 0 }} />
              </linearGradient>
            </defs>
            <path className={styles.fill} d={fill} fill={`url(#${gradient})`} />
            <path className={styles.line} d={line} />
          </svg>
        </div>

        <div className={styles.bands} role="group" aria-label="Phases of the season">
          {view.bands.map((band, i) =>
            band.kind === null ? (
              <span key={band.key} className={styles.gap} style={style({ "--w": band.weeks })} />
            ) : (
              <button
                key={band.key}
                type="button"
                className={styles.band}
                style={style({ "--w": band.weeks, "--c": `var(--k-${band.kind})`, "--i": i })}
                aria-pressed={i === (picked ?? view.firstBand)}
                aria-label={`${band.kindLabel}, ${band.fromLabel} to ${band.untilLabel}`}
                onClick={() => setPicked(i)}
                onMouseEnter={() => setPicked(i)}
              />
            ),
          )}
        </div>

        {view.events.map((event) => (
          <div key={event.key}>
            <div className={styles.event} style={{ left: `${event.at * 100}%` }}><i /></div>
            <div
              className={styles.eventLabel}
              style={style({ "--lane": event.lane, ...place(event) })}
            >
              {event.name}<small>{event.dateLabel}</small>
            </div>
          </div>
        ))}
        <div className={styles.now} style={view.nowAt > 0.9 ? { right: 0 } : { left: `${view.nowAt * 100}%` }}>NOW</div>
      </div>

      {selected && selected.kind !== null && (
        <div className={styles.info} aria-live="polite">
          <b>{selected.lead ? `${selected.lead} · ` : ""}{selected.kindLabel}</b> · {selected.fromLabel} – {selected.untilLabel}
          {selected.objective && <><br />{selected.objective}</>}
        </div>
      )}
      <div className={styles.legend}>
        {view.legend.map((kind) => (
          <span key={kind} style={style({ "--c": `var(--k-${kind})` })}><i />{PHASE_LABEL[kind]}</span>
        ))}
      </div>
      <Link href="/app/coach/season" className={`cp-link ${styles.more}`} data-testid="coach-season-link">Season plan</Link>
    </section>
  );
}
