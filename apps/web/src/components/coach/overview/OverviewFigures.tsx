"use client";

import { useState, type ReactElement } from "react";
import type { RibbonView } from "@/lib/coach/overview-model";
import type { DayTile, MatrixRow, Pill, TrendBar, TrendView, UsualTile } from "@/lib/coach/overview";
import { Dot, canHover, PillView, sportColor, style, useTip } from "./OverviewMarks";
import s from "./overview.module.css";

/* ───────── the ribbon: a bar for each week, the events above, the months below ───────── */

export function Ribbon({ view, height, names = false, phases = false, endAt = 0.82, picked, onPick }: {
  view: RibbonView; height: number; names?: boolean; phases?: boolean;
  /** Where along the ribbon an event's label turns to read leftwards from its day, so that it stays inside. */
  endAt?: number;
  /** The week that is picked, and what picks one: given, the bars can be pointed at. */
  picked?: number; onPick?: (index: number) => void;
}): ReactElement {
  const runs: { kind: string; n: number }[] = [];
  for (const week of view.weeks) {
    const last = runs.at(-1);
    if (last && last.kind === week.kind) last.n++;
    else runs.push({ kind: week.kind, n: 1 });
  }
  return (
    <span className={s.ribbon} data-names={names} style={style({ "--bh": `${height}px` })}>
      <span className={s.evRow}>
        {view.events.map((event) => {
          const end = event.at > endAt;
          return (
            <span key={event.key} className={s.ev} data-end={end} style={end ? { right: `${(1 - event.at) * 100}%` } : { left: `${event.at * 100}%` }}>
              <i />
              {end ? <><em>{event.dateLabel}</em><b>{event.name}</b></> : <><b>{event.name}</b><em>{event.dateLabel}</em></>}
            </span>
          );
        })}
      </span>
      <span className={s.bars}>
        {view.months.map((month) => <i key={`${month.label}${month.at}`} className={s.monthLine} style={{ left: `${month.at * 100}%` }} />)}
        {view.events.map((event) => <i key={event.key} className={s.eventLine} style={{ left: `${event.at * 100}%` }} />)}
        {view.weeks.map((week, index) => {
          const props = { className: s.week, "data-state": week.state, "data-picked": picked === index, style: style({ "--h": `${week.height * 100}%`, "--c": `var(--k-${week.kind})` }) };
          return onPick
            ? <button key={week.weekStart} type="button" {...props} aria-label={`${week.head}${week.body ? `. ${week.body}` : ""}`} onClick={() => onPick(index)} onMouseEnter={() => onPick(index)} onFocus={() => onPick(index)} />
            : <span key={week.weekStart} {...props} />;
        })}
        <i className={s.nowLine} style={{ left: `${view.nowAt * 100}%` }} />
      </span>
      {phases && (
        <span className={s.phaseRow} aria-hidden>
          {runs.map((run, index) => <i key={index} style={style({ "--w": run.n, "--c": `var(--k-${run.kind})` })}>{run.n > 1 ? run.kind[0]!.toUpperCase() + run.kind.slice(1) : ""}</i>)}
        </span>
      )}
      <span className={s.months} aria-hidden>
        {view.months.map((month) => <span key={`${month.label}${month.at}`} style={{ left: `${month.at * 100}%` }}>{month.label}{month.year && <small>{month.year}</small>}</span>)}
      </span>
    </span>
  );
}

/* ───────── seven days ───────── */

/** A day as the grid draws it: its weekday, the mark under it, what a touch names it, and what it holds. */
export type DayCell = { weekday: string; mark: string; label: string; today: boolean; past: boolean; pills: Pill[]; note: string | null };
export const cellsOfWeek = (days: readonly DayTile[]): DayCell[] => days.map((day) => ({ weekday: day.weekday, mark: String(day.number), label: day.label, today: day.today, past: day.past, pills: day.pills, note: day.note }));
export const cellsOfUsual = (days: readonly UsualTile[]): DayCell[] => days.map((day) => ({ weekday: day.weekday, mark: "", label: day.weekday, today: false, past: false, pills: day.pills, note: "Rest" }));

/** What a day holds: its sessions, or the one line that says why it holds none. */
function Held({ day }: { day: DayCell }): ReactElement | null {
  if (day.pills.length > 0) return <>{day.pills.map((pill, at) => <PillView key={at} pill={pill} />)}</>;
  return day.note ? <span className={s.rest} data-unknown={day.note === "Not in the record"}>{day.note}</span> : null;
}

/**
 * The days of a week. Where it is wide each day lists its sessions; where it is narrow each is a column of dots, and the day that is touched says what it holds below.
 */
export function Days({ days, wide }: { days: readonly DayCell[]; wide: boolean }): ReactElement {
  const [picked, setPicked] = useState(Math.max(0, days.findIndex((day) => day.today)));
  const chosen = days[picked] ?? days[0]!;
  return (
    <>
      <div className={s.days}>
        {days.map((day, index) => {
          const inner = (
            <>
              <span className={s.dn}><span>{day.today ? "Today" : day.weekday}</span><b>{day.mark}</b></span>
              <span className={s.sessions}><Held day={day} /></span>
              <span className={s.dd}>{day.pills.length > 0 ? day.pills.map((pill, at) => <Dot key={at} sport={pill.sport} state={pill.state} />) : day.note === "Not in the record" ? <Dot sport="class" state="unknown" /> : null}</span>
            </>
          );
          const props = { className: s.day, "data-today": day.today, "data-past": day.past };
          return wide
            ? <div key={day.weekday} {...props}>{inner}</div>
            : <button key={day.weekday} type="button" {...props} aria-pressed={picked === index} aria-label={day.label} onClick={() => setPicked(index)}>{inner}</button>;
        })}
      </div>
      {!wide && (
        <div className={s.picked} aria-live="polite">
          <b>{chosen.label}</b>
          <div className={s.sessions}><Held day={chosen} /></div>
        </div>
      )}
    </>
  );
}

/* ───────── the matrix ───────── */

export function Matrix({ weeks, rows }: { weeks: { weekStart: string; label: string; current: boolean }[]; rows: readonly MatrixRow[] }): ReactElement {
  return (
    <div className={s.mx} role="table" aria-label="Sessions done of planned, by week">
      <div className={`${s.mxRow} ${s.mxHead}`} role="row"><span role="columnheader" />{weeks.map((week) => <span role="columnheader" key={week.weekStart}>{week.current ? "Now" : week.label}</span>)}</div>
      {rows.map((row) => (
        <div key={row.sport} className={s.mxRow} role="row" style={style({ "--c": sportColor(row.sport) })}>
          <span className={s.mxName} role="rowheader"><i>{row.label}</i>{row.behind && <small>Behind</small>}</span>
          {row.cells.map((cell) => (
            <span key={cell.weekStart} className={s.mxCell} data-current={cell.current} role="cell" aria-label={cell.label}>
              {cell.dots.length === 0 ? <i className={s.none}>–</i> : cell.dots.map((state, index) => <Dot key={index} sport={row.sport} state={state} />)}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

/* ───────── a trend, with real axes ───────── */

const W = 240;
const H = 112;
const L = 26;
const R = 6;
const T = 16;
const B = 18;

const figure = (trend: TrendView, value: number): string => (trend.unit === "km" ? `${value} km` : String(value));
const tipLine = (trend: TrendView, bar: TrendBar): string => {
  if (bar.value === null) return bar.missing === "not in the record" ? "Not in the record" : bar.missing === "no sets logged" ? "No sets logged" : "No distance recorded";
  const amount = trend.unit === "sessions" ? `${bar.value} ${bar.value === 1 ? "session" : "sessions"}` : trend.unit === "sets" ? `${bar.value} ${bar.value === 1 ? "set" : "sets"}` : `${bar.value} km`;
  return bar.partial ? `${amount} so far` : amount;
};

export function TrendChart({ trend }: { trend: TrendView }): ReactElement {
  const tip = useTip();
  const [tapped, setTapped] = useState<number | null>(null);
  const plotW = W - L - R;
  const plotH = H - T - B;
  const step = plotW / trend.bars.length;
  const y = (value: number) => T + plotH - (value / trend.max) * plotH;
  const latest = trend.bars.length - 1;
  const color = sportColor(trend.sport);

  const open = (target: Element, bar: TrendBar, index: number) => {
    tip.show(target, { title: bar.current ? `${bar.range} (this week)` : bar.range, line: tipLine(trend, bar), plan: bar.planned !== null && bar.value !== null ? `Plan: ${bar.planned} ${bar.planned === 1 ? "session" : "sessions"}` : null, color });
    setTapped(index);
  };

  return (
    <div className={s.chart} style={style({ "--c": color })}>
      <h4>{trend.label}</h4>
      <p>{trend.caption}</p>
      <svg viewBox={`0 0 ${W} ${H}`} role="group" aria-label={`${trend.label}: ${trend.caption.toLowerCase()}`}>
        {trend.ticks.map((tick) => (
          <g key={tick}>
            <line className={s.gl} x1={L} x2={W - R} y1={y(tick)} y2={y(tick)} />
            <text className={s.ax} x={L - 5} y={y(tick) + 3.5} textAnchor="end">{tick}</text>
          </g>
        ))}
        {trend.bars.map((bar, index) => {
          const x = L + index * step + step * 0.2;
          const w = step * 0.6;
          const hh = bar.value === null ? 0 : Math.max(2, (bar.value / trend.max) * plotH);
          const label = `${bar.range}${bar.current ? " (this week)" : ""}: ${tipLine(trend, bar)}`;
          return (
            <g
              key={bar.weekStart}
              className={s.col}
              tabIndex={0}
              role="img"
              aria-label={label}
              onMouseEnter={(event) => { if (canHover()) open(event.currentTarget, bar, index); }}
              onMouseLeave={() => { if (canHover()) tip.hide(); }}
              onFocus={(event) => { if (canHover() || event.currentTarget.matches(":focus-visible")) open(event.currentTarget, bar, index); }}
              onBlur={() => { tip.hide(); setTapped(null); }}
              onClick={(event) => {
                if (canHover()) { open(event.currentTarget, bar, index); return; }
                if (tapped === index) { tip.hide(); setTapped(null); } else open(event.currentTarget, bar, index);
              }}
            >
              <rect className={s.hit} x={L + index * step} y={T - 6} width={step} height={y(0) - T + 6} />
              {bar.value === null
                ? <rect className={s.unknownBar} x={x} y={y(0) - 8} width={w} height={8} rx={2} />
                : <rect className={s.barRect} data-lite={index !== latest && !bar.partial} data-part={bar.partial} x={x} y={y(0) - hh} width={w} height={hh} rx={3} fill={color} stroke={color} />}
              {bar.value !== null && index === latest && <text className={s.val} x={x + w} y={y(0) - hh - 5} textAnchor="end">{figure(trend, bar.value)}</text>}
              {bar.planned !== null && bar.value !== null && <line className={s.planMark} x1={x - 2} x2={x + w + 2} y1={y(bar.planned)} y2={y(bar.planned)} />}
            </g>
          );
        })}
        <text className={s.ax} x={L + step / 2} y={H - 3} textAnchor="start" dx={-step / 2 + 2}>{trend.bars[0]!.label}</text>
        <text className={s.ax} x={L + (trend.bars.length - 1) * step + step / 2} y={H - 3} textAnchor="end" dx={step / 2 - 2}>{trend.bars.at(-1)!.current ? "This week" : trend.bars.at(-1)!.label}</text>
      </svg>
    </div>
  );
}
