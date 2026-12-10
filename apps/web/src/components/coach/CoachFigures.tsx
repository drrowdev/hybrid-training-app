"use client";

import type { CSSProperties, ReactElement } from "react";
import { useCountUp } from "./coach-motion";
import type { AheadView, LastWeekView } from "./coach-view";
import styles from "./CoachFigures.module.css";

const style = (vars: Record<string, string | number>): CSSProperties => vars as CSSProperties;
const modalityColour = (modality: string) => `var(--m-${modality})`;

/** What they did against what was planned, a bar per modality with a tick where the plan was. */
export function LastWeekBars({ view, active }: { view: LastWeekView; active: boolean }): ReactElement {
  return (
    <>
      <div className={styles.lw} data-active={active}>
        {view.rows.map((row, k) => (
          <div key={row.modality} className={styles.lwRow} data-testid="coach-last-row" style={style({ "--c": modalityColour(row.modality), "--k": k })}>
            <span className={styles.lwLabel}>{row.label}</span>
            <div className={styles.lwTrack}>
              <i className={styles.lwDid} style={style({ "--did": row.didPct })} />
              <i className={styles.lwPlan} style={style({ "--plan": row.plannedPct })} />
            </div>
            <span className={styles.lwNum}><b>{row.did}</b> / {row.planned}</span>
          </div>
        ))}
      </div>
      <div className={styles.lwKey}>
        <span className={styles.keyDid}>What you did</span>
        <span className={styles.keyPlan}>What was planned</span>
      </div>
    </>
  );
}

function WeekTotal({ value, active, delay }: { value: number; active: boolean; delay: number }): ReactElement {
  return <span className={styles.wkTotal}>{useCountUp(value, active, delay)}</span>;
}

/** How often a date is written under a strip of weeks: every fourth week, and every eighth in a long one, so that the dates do not run into each other. */
const axisStep = (weeks: number): number => (weeks > 28 ? 8 : 4);

/** The weeks ahead as stacked bars by modality, each with its change from the week before and that week as a dashed outline. A stretch of many weeks is a strip of bars: the kind of each week under it, a date every few weeks, and the figures in what is said when a bar is pressed or hovered. */
export function AheadBars({ view, active, showWas = true }: { view: AheadView; active: boolean; showWas?: boolean }): ReactElement {
  const step = axisStep(view.weeks.length);
  return (
    <>
      <div className={styles.wks} data-active={active} data-range={view.range} style={style({ "--n": view.weeks.length })}>
        {view.weeks.map((week, k) => (
          <div key={week.key} className={styles.wk} data-testid="coach-week" style={style({ "--k": k, "--c": `var(--k-${week.kind})` })}>
            {!view.range && <span className={styles.wkKind}>{week.kindLabel}</span>}
            <div className={styles.wkArea} {...(view.range ? { role: "img", title: `${week.kindLabel}, ${week.total} min, week of ${week.dateLabel}`, "aria-label": `${week.kindLabel}, ${week.total} min, week of ${week.dateLabel}` } : {})}>
              {showWas && week.wasPct !== null && <div className={styles.was} data-testid="coach-was" style={style({ "--was": week.wasPct })} />}
              <div className={styles.stack} style={style({ "--h": week.heightPct })}>
                {week.segments.map((segment) => (
                  <i key={segment.modality} className={styles.seg} style={style({ "--v": segment.sharePct, "--c": modalityColour(segment.modality) })} />
                ))}
              </div>
            </div>
            {view.range ? (
              <>
                <i className={styles.wkTick} aria-hidden />
                <span className={styles.wkAxis} aria-hidden>{k % step === 0 ? week.dateLabel : ""}</span>
              </>
            ) : (
              <>
                <WeekTotal value={week.total} active={active} delay={200 + k * 110} />
                <span className={styles.delta} data-tone={week.delta?.tone}>{week.delta?.label}</span>
                <span className={styles.wkDate}>{week.dateLabel}</span>
              </>
            )}
          </div>
        ))}
      </div>
      <div className={styles.mods}>
        {view.legend.map((entry) => (
          <span key={entry.modality} style={style({ "--c": modalityColour(entry.modality) })}><i />{entry.label}</span>
        ))}
      </div>
      {view.range && (
        <div className={`${styles.mods} ${styles.kinds}`}>
          {view.kinds.map((entry) => (
            <span key={entry.kind} style={style({ "--c": `var(--k-${entry.kind})` })}><i />{entry.label}</span>
          ))}
        </div>
      )}
    </>
  );
}
