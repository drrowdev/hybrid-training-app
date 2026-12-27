"use client";

import { useState, type CSSProperties, type ReactElement } from "react";
import { PHASE_LABEL } from "@/components/coach/coach-view";
import { SEASON_LABEL, type SeasonBlockView, type SeasonModality, type SeasonPageModel, type SeasonWeekView } from "@/lib/coach/season-view";
import styles from "./season.module.css";

const MODALITIES: readonly SeasonModality[] = ["strength", "run", "hyrox", "swim", "bike", "mobility"];
type Level = "season" | "block" | "week";
const LEVELS: { value: Level; label: string }[] = [{ value: "season", label: "Season" }, { value: "block", label: "Block" }, { value: "week", label: "Week" }];
const style = (vars: Record<string, string | number>): CSSProperties => vars as CSSProperties;
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
const hours = (minutes: number): string => (minutes % 60 === 0 ? `${minutes / 60} h` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`);
const swimDistance = (metres: number): string => `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(Math.round(metres))} m`;
const place = (event: { at: number; align: "start" | "center" | "end" }): CSSProperties =>
  event.align === "start" ? { left: `${Math.max(0, event.at * 100 - 1.5)}%` } : event.align === "end" ? { right: 0, textAlign: "right" } : { left: `${event.at * 100}%`, transform: "translateX(-50%)" };

export function blockOfWeek(blocks: readonly SeasonBlockView[], index: number): number {
  return Math.max(0, blocks.findIndex((block) => index >= block.from && index <= block.to));
}

/** The season at three distances: all its weeks grouped in blocks, one block's weeks by sport, and one week's days. What is picked at one distance is what the next shows. */
export function SeasonCycles({ model }: { model: SeasonPageModel }): ReactElement {
  const { weeks, blocks, now } = model;
  const [level, setLevel] = useState<Level>("season");
  const [weekIx, setWeekIx] = useState(now);
  const blockIx = blockOfWeek(blocks, weekIx);
  const block = blocks[blockIx]!;
  const week = weeks[weekIx]!;
  const scaleMax = Math.max(1, ...weeks.map((entry) => entry.total)) * 1.05;
  const lanes = Math.max(1, ...model.events.map((event) => event.lane + 1));
  const blockOffset = `${(block.from / weeks.length) * 100}%`;
  const blockScale = (block.to - block.from + 1) / weeks.length;
  const pick = (index: number, to?: Level) => {
    setWeekIx(index);
    if (to) setLevel(to);
  };

  return (
    <section className={`cp-card cp-card--bracket ${styles.card}`} aria-label="Season" data-testid="season-cycles">
      <div className={styles.head}>
        <h2 className={styles.title}>{level === "season" ? model.rangeLabel : level === "block" ? block.title : `Week of ${week.startLabel}`}</h2>
        <span className={styles.count}>
          {level === "season" ? `${plural(weeks.length, "week")}${model.events.length > 0 ? ` · ${plural(model.events.length, "race")}` : ""}` : level === "block" ? `Block ${blockIx + 1} of ${blocks.length}` : PHASE_LABEL[week.kind]}
        </span>
      </div>

      <div className={styles.zoom} role="tablist" aria-label="Zoom">
        {LEVELS.map((entry) => (
          <button key={entry.value} type="button" role="tab" aria-selected={level === entry.value} data-testid={`zoom-${entry.value}`} onClick={() => setLevel(entry.value)}>{entry.label}</button>
        ))}
      </div>

      {level === "season" && (
        <>
          <div className={styles.chart} style={style({ "--n": weeks.length, "--lanes": lanes })} data-testid="season-chart">
            <div className={styles.picked} style={{ transform: `translateX(${blockOffset}) scaleX(${blockScale})` }} />
            <div className={styles.cols}>
              {weeks.map((entry, i) => (
                <button
                  key={entry.start}
                  type="button"
                  className={styles.col}
                  data-edge={blocks.some((b) => b.from === i && i > 0)}
                  aria-label={`Week of ${entry.startLabel}, ${entry.outline ? PHASE_LABEL[entry.kind] : hours(entry.total)}`}
                  aria-pressed={blockOfWeek(blocks, i) === blockIx}
                  onClick={() => pick(i)}
                >
                  <span className={styles.plot}>
                    <span className={styles.stack} style={{ height: `${(entry.total / scaleMax) * 100}%`, opacity: entry.outline ? 0.5 : 1 }}>
                      {MODALITIES.map((modality) => <i key={modality} style={style({ flexGrow: entry.minutes[modality], "--c": `var(--m-${modality})` })} />)}
                    </span>
                  </span>
                  <b style={style({ "--c": `var(--k-${entry.kind})` })} />
                </button>
              ))}
            </div>
            <div className={styles.nowMark} style={model.nowAt > 0.9 ? { right: 0 } : { left: `${model.nowAt * 100}%` }}>NOW</div>
            <div className={styles.events}>
              {model.events.map((event) => (
                <div key={event.key}>
                  <div className={styles.event} style={{ left: `${event.at * 100}%` }}><i /></div>
                  <div className={styles.eventLabel} style={{ top: `${14 + event.lane * 30}px`, ...place(event) }}>{event.name}<small>{event.dateLabel}</small></div>
                </div>
              ))}
            </div>
          </div>
          <div className={styles.legend}>
            {MODALITIES.filter((modality) => weeks.some((entry) => entry.minutes[modality] > 0)).map((modality) => <span key={modality} style={style({ "--c": `var(--m-${modality})` })}><i />{SEASON_LABEL[modality]}</span>)}
          </div>
          {model.swimMilestones.length > 0 && (
            <section className={styles.swimMilestones} aria-label="Longest swim workout by phase">
              <h3>Longest swim workout by phase</h3>
              <ol>
                {model.swimMilestones.map((milestone) => <li key={milestone.id}><span>{milestone.label} · {milestone.dateLabel}</span><b>{swimDistance(milestone.metres)}</b></li>)}
              </ol>
            </section>
          )}
          <BlockSummary block={block} weeks={weeks} showTitle onOpen={() => setLevel("block")} />
        </>
      )}

      {level === "block" && (
        <>
          <div className={styles.stepper}>
            <button type="button" className="cp-btn ghost" aria-label="Earlier block" disabled={blockIx === 0} onClick={() => pick(blocks[blockIx - 1]!.from)}>{blockIx > 0 ? `‹ ${blocks[blockIx - 1]!.title}` : ""}</button>
            <button type="button" className="cp-btn ghost" aria-label="Later block" disabled={blockIx === blocks.length - 1} onClick={() => pick(blocks[blockIx + 1]!.from)}>{blockIx < blocks.length - 1 ? `${blocks[blockIx + 1]!.title} ›` : ""}</button>
          </div>
          <BlockSummary block={block} weeks={weeks} />
          <BlockGrid block={block} weeks={weeks} now={now} picked={weekIx} onPick={(i) => pick(i, "week")} />
        </>
      )}

      {level === "week" && (
        <>
          <div className={styles.stepper}>
            <button type="button" className="cp-btn ghost" aria-label="Earlier week" disabled={weekIx === 0} onClick={() => pick(weekIx - 1)}>{weekIx > 0 ? `‹ ${weeks[weekIx - 1]!.startLabel}` : ""}</button>
            <span>{block.title}</span>
            <button type="button" className="cp-btn ghost" aria-label="Later week" disabled={weekIx === weeks.length - 1} onClick={() => pick(weekIx + 1)}>{weekIx < weeks.length - 1 ? `${weeks[weekIx + 1]!.startLabel} ›` : ""}</button>
          </div>
          <WeekDays model={model} week={week} index={weekIx} />
        </>
      )}
    </section>
  );
}

function BlockSummary({ block, weeks, onOpen, showTitle = false }: { block: SeasonBlockView; weeks: readonly SeasonWeekView[]; onOpen?: () => void; showTitle?: boolean }): ReactElement {
  return (
    <div className={styles.summary} data-testid="block-summary">
      <div className={styles.summaryHead}>
        {showTitle && <b>{block.title}</b>}
        <span>{block.rangeLabel} · {plural(block.to - block.from + 1, "week")}</span>
      </div>
      {block.purpose && <p>{block.purpose}</p>}
      {block.outlook && <p>{block.outlook}</p>}
      <Chips label="Building" modalities={block.building} />
      <Chips label="Protecting" modalities={block.protects} />
      {onOpen && weeks.length > 0 && <button type="button" className={`cp-btn ${styles.open}`} data-testid="open-block" onClick={onOpen}>Open block</button>}
    </div>
  );
}

export function Chips({ label, modalities }: { label: string; modalities: readonly SeasonModality[] }): ReactElement | null {
  if (modalities.length === 0) return null;
  return (
    <div className={styles.chipRow}>
      <span>{label}</span>
      {modalities.map((modality) => <em key={modality} className={styles.chip} style={style({ "--c": `var(--m-${modality})` })}><i />{SEASON_LABEL[modality]}</em>)}
    </div>
  );
}

/** A block's weeks by sport, as the plan holds them, shaded by how much each week holds against the most that sport holds in any week of the season. */
export function BlockGrid({ block, weeks, now, picked, onPick }: { block: SeasonBlockView; weeks: readonly SeasonWeekView[]; now: number; picked: number; onPick: (index: number) => void }): ReactElement | null {
  const held = weeks.slice(block.from, block.to + 1).filter((week) => !week.outline);
  if (!held.length) return null;
  const most = Object.fromEntries(MODALITIES.map((modality) => [modality, Math.max(1, ...weeks.map((week) => week.minutes[modality]))])) as Record<SeasonModality, number>;
  const shown = MODALITIES.filter((modality) => weeks.some((week) => week.minutes[modality] > 0));
  const hasSwimTargets = held.some((week) => week.longestSwimMetres !== null);
  return (
    <div className={styles.gridWrap}>
      <p className={styles.caption}>Planned minutes a week</p>
      <table className={styles.grid} data-testid="block-grid">
        <thead>
          <tr>
            <th />
            {held.map((week, i) => (
              <th key={week.start} data-now={block.from + i === now} data-picked={block.from + i === picked}>
                <button type="button" onClick={() => onPick(block.from + i)} aria-label={`Open week of ${week.startLabel}`}>
                  {week.startLabel}
                  <small>{week.kind === "build" ? "" : PHASE_LABEL[week.kind]}</small>
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.map((modality) => (
            <tr key={modality} data-raised={block.building.includes(modality)} style={style({ "--c": `var(--m-${modality})` })}>
              <th scope="row"><i />{SEASON_LABEL[modality]}</th>
              {held.map((week) => (
                <td key={week.start} style={style({ "--shade": `${Math.round((week.minutes[modality] / most[modality]) * 70)}%` })}>{week.minutes[modality] > 0 ? week.minutes[modality] : "–"}</td>
              ))}
            </tr>
          ))}
          <tr className={styles.sum}>
            <th scope="row">Total</th>
            {held.map((week) => <td key={week.start}>{hours(week.total)}</td>)}
          </tr>
          {hasSwimTargets && (
            <tr className={styles.swimTarget} data-testid="swim-distance-target-row">
              <th scope="row">Longest swim workout</th>
              {held.map((week) => <td key={week.start}>{week.longestSwimMetres === null ? "–" : swimDistance(week.longestSwimMetres)}</td>)}
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function WeekDays({ model, week, index }: { model: SeasonPageModel; week: SeasonWeekView; index: number }): ReactElement {
  if (index === model.now && model.thisWeek) {
    return (
      <ol className={styles.days} data-testid="week-days">
        {model.thisWeek.days.map((entry) => (
          <li key={entry.date} className={styles.dayCell} data-today={entry.today}>
            <div className={styles.dayName}><b>{entry.weekday}</b><span>{entry.dateLabel}</span></div>
            <div className={styles.sessions}>
              {entry.sessions.length === 0 && <div className={styles.dayEmpty}>Rest</div>}
              {entry.sessions.map((session, i) => (
                <div key={`${session.title}-${i}`} className={styles.session} style={style({ "--c": `var(--m-${session.modality})` })}>
                  <span>{session.title}</span>
                  <small>{session.minutes === null ? "Time unknown" : `${session.minutes} min`}{session.held ? ` · ${session.held}` : ""}</small>
                </div>
              ))}
            </div>
          </li>
        ))}
      </ol>
    );
  }
  if (week.outline) return <BlockSummary block={model.blocks[blockOfWeek(model.blocks, index)]!} weeks={model.weeks} />;
  const says = index > model.now ? "The days are set when the week starts." : index === model.now ? "No days are planned for this week yet." : "This week is over.";
  return (
    <div className={styles.weekPlain} data-testid="week-plain">
      <p>{says}</p>
      <ul className={styles.minutes}>
        {MODALITIES.filter((modality) => week.minutes[modality] > 0).map((modality) => (
          <li key={modality} style={style({ "--c": `var(--m-${modality})` })}><i />{SEASON_LABEL[modality]}<b>{week.minutes[modality]} min</b></li>
        ))}
      </ul>
    </div>
  );
}
