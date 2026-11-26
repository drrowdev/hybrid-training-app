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

/** The weeks ahead as stacked bars by modality, each with its change from the week before and that week as a dashed outline. */
export function AheadBars({ view, active, showWas = true }: { view: AheadView; active: boolean; showWas?: boolean }): ReactElement {
  return (
    <>
      <div className={styles.wks} data-active={active} style={style({ "--n": view.weeks.length })}>
        {view.weeks.map((week, k) => (
          <div key={week.key} className={styles.wk} data-testid="coach-week" style={style({ "--k": k, "--c": `var(--k-${week.kind})` })}>
            <span className={styles.wkKind}>{week.kindLabel}</span>
            <div className={styles.wkArea}>
              {showWas && week.wasPct !== null && <div className={styles.was} data-testid="coach-was" style={style({ "--was": week.wasPct })} />}
              <div className={styles.stack} style={style({ "--h": week.heightPct })}>
                {week.segments.map((segment) => (
                  <i key={segment.modality} className={styles.seg} style={style({ "--v": segment.sharePct, "--c": modalityColour(segment.modality) })} />
                ))}
              </div>
            </div>
            <WeekTotal value={week.total} active={active} delay={200 + k * 110} />
            <span className={styles.delta} data-tone={week.delta?.tone}>{week.delta?.label}</span>
            <span className={styles.wkDate}>{week.dateLabel}</span>
          </div>
        ))}
      </div>
      <div className={styles.mods}>
        {view.legend.map((entry) => (
          <span key={entry.modality} style={style({ "--c": modalityColour(entry.modality) })}><i />{entry.label}</span>
        ))}
      </div>
    </>
  );
}
