"use client";

import { useState, type CSSProperties, type ReactElement } from "react";
import { useCountUp } from "./coach-motion";
import { trainingTime, type AheadView, type LastWeekView, type OutlineView } from "./coach-view";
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

const axisDate = (label: string) => label.replace(/^(\d+\.\d+\.)\d{4}$/, "$1");

function WeekTotal({ value, active, delay }: { value: number; active: boolean; delay: number }): ReactElement {
  return <span className={styles.wkTotal}>{useCountUp(value, active, delay)}</span>;
}

/** The weeks ahead as stacked bars by modality, each with its change from the week before and that week as a dashed outline; beyond them, when there are any, the outline of the weeks after as bands of the same kind of week. */
export function AheadBars({ view, active, showWas = true, details = false }: { view: AheadView; active: boolean; showWas?: boolean; details?: boolean }): ReactElement {
  const [selected, setSelected] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const shown = view.weeks.find((week) => week.key === (hovered ?? selected)) ?? view.weeks[0];
  return (
    <>
      {view.weeks.length > 0 && (
        <>
          <div className={styles.wks} data-active={active} style={style({ "--n": view.weeks.length })}>
            {view.weeks.map((week, k) => (
              <div key={week.key} className={styles.wk} data-details={details || undefined} data-testid="coach-week" style={style({ "--k": k, "--c": `var(--k-${week.kind})` })}>
                <span className={styles.wkKind}>{week.kindLabel}</span>
                <div className={styles.wkArea}>
                  {showWas && week.wasPct !== null && <div className={styles.was} data-testid="coach-was" style={style({ "--was": week.wasPct })} />}
                  <div className={styles.stack} style={style({ "--h": week.heightPct })}>
                    {week.segments.map((segment) => (
                      <i key={segment.modality} className={styles.seg} style={style({ "--v": segment.sharePct, "--c": modalityColour(segment.modality) })} />
                    ))}
                  </div>
                </div>
                {details ? (
                  <button type="button" className={styles.weekChoice} aria-label={`Week of ${week.dateLabel}, ${trainingTime(week.total)}`} aria-pressed={shown?.key === week.key}
                    onClick={() => setSelected(week.key)} onPointerEnter={(event) => { if (event.pointerType === "mouse") setHovered(week.key); }} onPointerLeave={() => setHovered(null)}>
                    <span>{trainingTime(week.total)}</span><span>{axisDate(week.dateLabel)}</span>
                  </button>
                ) : <>
                  <WeekTotal value={week.total} active={active} delay={200 + k * 110} />
                  <span className={styles.delta} data-tone={week.delta?.tone}>{week.delta?.label}</span>
                  <span className={styles.wkDate} title={week.dateLabel}>{axisDate(week.dateLabel)}</span>
                </>}
              </div>
            ))}
          </div>
          {details && shown ? <div className={styles.weekDetail}>
            <strong>Week of {shown.dateLabel} · {trainingTime(shown.total)}</strong>
            {showWas && shown.was !== null && shown.was !== shown.total && <span>Same week in the prior plan: {trainingTime(shown.was)}</span>}
            <div className={styles.mods}>{shown.segments.map((segment) => (
              <span key={segment.modality} style={style({ "--c": modalityColour(segment.modality) })}><i />{segment.label} {trainingTime(segment.minutes)}</span>
            ))}</div>
          </div> : <div className={styles.mods}>
            {view.legend.map((entry) => (
              <span key={entry.modality} style={style({ "--c": modalityColour(entry.modality) })}><i />{entry.label}</span>
            ))}
          </div>}
        </>
      )}
    </>
  );
}

/** The weeks beyond the next block as bands, one for each run of the same kind of week and as long as the weeks it holds: what kind of week comes and for how long, and nothing of its minutes. The legend says what each colour is, and a band says what it is, and from when, when it is pressed or hovered. */
export function OutlineBands({ outline }: { outline: OutlineView }): ReactElement {
  return (
    <div className={styles.outline} data-testid="coach-outline">
      <div className={styles.bands} style={style({ "--n": outline.weeks })}>
        {outline.bands.map((band) => (
          <i key={band.key} className={styles.band} data-testid="coach-outline-band" style={style({ "--w": band.weeks, "--c": `var(--k-${band.kind})` })} title={`${band.kindLabel}, ${band.weeks} ${band.weeks === 1 ? "week" : "weeks"} from ${band.fromLabel}`} role="img" aria-label={`${band.kindLabel}, ${band.weeks} ${band.weeks === 1 ? "week" : "weeks"} from ${band.fromLabel}`} />
        ))}
      </div>
      <div className={styles.mods}>
        {outline.kinds.map((entry) => (
          <span key={entry.kind} style={style({ "--c": `var(--k-${entry.kind})` })}><i className={styles.kindSwatch} />{entry.label}</span>
        ))}
      </div>
    </div>
  );
}
