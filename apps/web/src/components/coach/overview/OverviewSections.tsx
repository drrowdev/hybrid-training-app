"use client";

import { useState, type FormEvent, type ReactElement } from "react";
import Link from "next/link";
import { aheadCaption, PHASE_LABEL, type ChangeResult } from "../coach-view";
import { SeasonDetails } from "../season/SeasonDetails";
import { RaceForm, type Submit } from "../season/SeasonForms";
import type { EventCard, OverviewModel, QuestionView } from "@/lib/coach/overview-model";
import { SPORTS, SPORT_LABEL } from "@/lib/coach/overview-sports";
import { EVENT_NAME_MAX, type Tell } from "@/lib/coach/tell";
import { cellsOfUsual, cellsOfWeek, Days, Matrix, Ribbon, TrendChart } from "./OverviewFigures";
import { Dot, IconIdea, IconPen, IconSend, style } from "./OverviewMarks";
import s from "./overview.module.css";

export type OverviewHandlers = {
  /** Absent where the athlete cannot write to the coach: the questions are then only read. `questionId` is the question the answer is for. */
  onAnswer?: (text: string, questionId: string) => Promise<boolean>;
  /** Absent where nothing can be changed: what a form made, applied, with what came of it. */
  onChange?: (tells: Tell[]) => Promise<ChangeResult>;
  /** Puts back the last change, by the id `onChange` gave. */
  onUndoChange?: (id: string) => Promise<ChangeResult>;
};

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/* ───────── now ───────── */

export function NowSection({ model, wide }: { model: OverviewModel; wide: boolean }): ReactElement {
  const { now } = model;
  const notInRecord = now.trends.some((trend) => trend.bars.some((bar) => bar.missing === "not in the record"));
  return (
    <>
      <div className={s.block}>
        <p className={s.lead}>{now.verdict.lead}</p>
        {now.verdict.basis && <p className={s.lede}>{now.verdict.basis}</p>}
        <h3>This week</h3>
        <Days days={cellsOfWeek(now.week)} wide={wide} />
      </div>
      <div className={s.panel}>
        <h3>Sessions, last eight weeks<span className={s.meta}>One dot a session</span></h3>
        <Matrix weeks={now.matrix.weeks} rows={now.matrix.rows} />
        <div className={s.key}>
          <span><Dot sport="class" size={9} />Done</span>
          <span><Dot sport="class" state="plan" size={9} />Planned, not done</span>
          <span><Dot sport="class" state="extra" size={9} />Beyond the plan</span>
          {notInRecord && <span><Dot sport="class" state="unknown" size={9} />Not in the record</span>}
        </div>
      </div>
      <div className={s.block}>
        <h3>Trends<span className={s.meta}>Last eight weeks{notInRecord ? ", dashed: not in the record" : ""}</span></h3>
        <div className={s.grid}>{now.trends.map((trend) => <TrendChart key={trend.sport} trend={trend} />)}</div>
      </div>
      {(now.stands.length > 0 || now.suggestion) && (
        <div className={s.panel}>
          <h3>What stands out</h3>
          {now.stands.length > 0 && (
            <ul className={s.say}>
              {now.stands.map((stand, index) => (
                <li key={index}>
                  {stand.sport ? <Dot sport={stand.sport} size={10} /> : <Dot sport="class" size={10} />}
                  <span><b>{stand.head}</b>{stand.detail ? ` ${stand.detail}` : ""}</span>
                </li>
              ))}
            </ul>
          )}
          {now.suggestion && (
            <div className={s.suggestion}>
              <IconIdea />
              <span><b>Suggestion, {now.suggestion.on}</b>{now.suggestion.text}</span>
            </div>
          )}
        </div>
      )}
    </>
  );
}

/* ───────── next ───────── */

function QuestionItem({ question, onAnswer }: { question: QuestionView; onAnswer?: OverviewHandlers["onAnswer"] }): ReactElement {
  const [text, setText] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [changing, setChanging] = useState(false);
  const answer = sent ?? question.answer;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const value = text.trim();
    if (value === "" || busy || !onAnswer) return;
    setBusy(true);
    setFailed(false);
    const ok = await onAnswer(value, question.id);
    setBusy(false);
    if (ok) { setSent(value); setChanging(false); setText(""); } else setFailed(true);
  };

  return (
    <li className={s.q} data-testid="overview-question">
      <p className={s.qText}>{question.text}</p>
      {answer !== null && !changing ? (
        <div className={s.said}>
          <div className={s.mine}>{answer}</div>
          {onAnswer && <button type="button" className={s.link} onClick={() => { setChanging(true); setText(answer); }}>Change answer</button>}
        </div>
      ) : onAnswer ? (
        <>
          <form className={s.qForm} autoComplete="off" onSubmit={submit}>
            <input aria-label="Your answer" placeholder="Your answer" value={text} onChange={(event) => setText(event.target.value)} disabled={busy} />
            <button type="submit" aria-label="Send answer" disabled={text.trim() === "" || busy}><IconSend /></button>
          </form>
          {failed && <p className={s.problem} role="alert">Couldn&apos;t send. Try again.</p>}
        </>
      ) : null}
    </li>
  );
}

export function NextSection({ model, handlers }: { model: OverviewModel; handlers: OverviewHandlers }): ReactElement {
  const { next } = model;
  const open = next.questions.filter((question) => question.answer === null).length;
  return (
    <div className={s.order}>
      <div className={s.block}>
        <h3>{aheadCaption(next.weeks.length)}<span className={s.meta}>One dot a session, from the plan&apos;s time</span></h3>
        <div className={s.weeks}>
          {next.weeks.map((week) => (
            <div key={week.weekStart} className={s.wcol} data-current={week.current} style={style({ "--c": `var(--k-${week.kind})` })}>
              <div className={s.wcolHead}><b>{week.label}</b><span>{week.kindLabel}</span>{week.current && <small>This week</small>}</div>
              <div className={s.wcolRows}>
                {SPORTS.map((sport) => {
                  const count = week.counts[sport];
                  return (
                    <div key={sport} data-zero={count === 0 || count === null}>
                      <span>{SPORT_LABEL[sport]}</span>
                      <i aria-label={count === null ? "not known" : plural(count, "session")}>{count === null || count === 0 ? "–" : Array.from({ length: count }, (_, at) => <Dot key={at} sport={sport} state="plan" size={8} />)}</i>
                    </div>
                  );
                })}
              </div>
              {week.flag && <span className={s.flag}>{week.flag}</span>}
            </div>
          ))}
        </div>
      </div>
      {next.questions.length > 0 && (
        <div className={`${s.block} ${s.questions}`}>
          <h3>{open > 0 ? `${plural(open, "question")} for you` : "Questions"}</h3>
          {open === 0 && <p className={s.empty}>Nothing waiting on you.</p>}
          <ul className={s.qs}>{next.questions.map((question) => <QuestionItem key={question.id} question={question} {...(handlers.onAnswer ? { onAnswer: handlers.onAnswer } : {})} />)}</ul>
        </div>
      )}
    </div>
  );
}

/* ───────── season ───────── */

function EventItem({ event, today, submit }: { event: EventCard; today: string; submit?: Submit }): ReactElement {
  const [editing, setEditing] = useState(false);
  const [date, setDate] = useState(event.date);
  const [priority, setPriority] = useState<"A" | "B" | "C">(event.priority);
  const [busy, setBusy] = useState(false);
  const changed = date !== event.date || priority !== event.priority;

  const send = async (tells: Tell[]) => {
    setBusy(true);
    const ok = await submit!(tells);
    setBusy(false);
    if (ok) setEditing(false);
  };
  const save = (form: FormEvent) => {
    form.preventDefault();
    if (!changed || date === "" || date < today || busy) return;
    const { buildTo, ...kept } = event.keeps;
    void send([
      ...(date !== event.date ? [{ kind: "remove-event", date: event.date } as const] : []),
      { kind: "add-event", name: event.name.slice(0, EVENT_NAME_MAX), date, priority, ...kept },
      ...(buildTo ? [{ kind: "build-to", date, level: buildTo } as const] : []),
    ]);
  };

  const calendar = (
    <div className={s.cal}><small>{event.month}</small><b>{event.dayOfMonth}</b>{event.away !== null && <em>{event.away} d</em>}</div>
  );
  if (editing && submit) {
    return (
      <div className={s.event} data-testid="overview-event">
        {calendar}
        <form className={s.eventForm} autoComplete="off" onSubmit={save}>
          <h4>{event.name}</h4>
          <div className={s.row2}>
            <input type="date" aria-label={`Date of ${event.name}`} value={date} min={today} onChange={(input) => setDate(input.target.value)} />
            <div className={s.seg} role="group" aria-label="Priority">
              {(event.goal ? (["A", "B"] as const) : (["A", "B", "C"] as const)).map((level) => <button key={level} type="button" aria-pressed={priority === level} onClick={() => setPriority(level)}>{level}</button>)}
            </div>
          </div>
          <div className={s.actions}>
            <button type="submit" className="cp-btn primary" disabled={!changed || date === "" || date < today || busy}>Save</button>
            <button type="button" className="cp-btn ghost" onClick={() => { setEditing(false); setDate(event.date); setPriority(event.priority); }} disabled={busy}>Cancel</button>
            <button type="button" className={`${s.link} ${s.spread}`} data-tone="danger" disabled={busy} onClick={() => void send([{ kind: "remove-event", date: event.date }])}>Remove</button>
          </div>
        </form>
      </div>
    );
  }
  return (
    <div className={s.event} data-testid="overview-event">
      {calendar}
      <div className={s.eventBody}>
        <h4>
          {event.name}
          <span className={s.chip}>{event.goal ? "Goal" : `Priority ${event.priority}`}</span>
          {submit && <button type="button" className={s.pen} aria-label={`Edit ${event.name}`} onClick={() => setEditing(true)}><IconPen /></button>}
        </h4>
        {event.lines.map((line) => <div key={line.label} className={s.eventLine2}><span>{line.label}</span><span>{line.value}</span></div>)}
      </div>
    </div>
  );
}

export function SeasonSection({ model, submit }: { model: OverviewModel; submit?: Submit }): ReactElement {
  const { ribbon, phases, events } = model.season;
  const [picked, setPicked] = useState(Math.max(0, ribbon.current));
  const [adding, setAdding] = useState(false);
  const week = ribbon.weeks[picked] ?? ribbon.weeks[0]!;
  const canEdit = model.season.canEdit && submit !== undefined;
  const added: Submit | undefined = submit ? async (tells) => { const ok = await submit(tells); if (ok) setAdding(false); return ok; } : undefined;
  const shortSeen = ribbon.weeks.some((entry) => entry.state === "short");
  const onSeen = ribbon.weeks.some((entry) => entry.state === "on");
  const unknownSeen = ribbon.weeks.some((entry) => entry.state === "unknown");
  return (
    <>
      <div className={s.panel}>
        <h3>Season<Link href="/app/coach/season" className={`cp-link ${s.seasonLink}`} data-testid="coach-season-link">Season plan</Link></h3>
        <Ribbon view={ribbon} height={160} phases picked={picked} onPick={setPicked} />
        <div className={s.weekInfo} aria-live="polite"><b>{week.head}</b>{week.body && <><br />{week.body}</>}</div>
        <div className={s.key}>
          {onSeen && <span style={style({ "--c": "var(--cp-accent)" })}><i />Sessions on plan</span>}
          {shortSeen && <span style={style({ "--c": "var(--cp-warning)" })}><i />Sessions short</span>}
          {unknownSeen && <span><i data-kind="unknown" />Not in the record</span>}
          {ribbon.kinds.map((kind) => <span key={kind} style={style({ "--c": `var(--k-${kind})` })}><i />{PHASE_LABEL[kind]}</span>)}
          {ribbon.events.map((event) => <span key={event.key} className={s.eventKey}><i data-kind="event" />{event.name}</span>)}
        </div>
      </div>
      <div className={s.cols} data-wide="true">
        <div className={s.panel}>
          <h3>Phases</h3>
          <ul className={s.timeline}>
            {phases.map((phase) => (
              <li key={phase.id} data-current={phase.current} style={style({ "--c": `var(--k-${phase.kind})` })}>
                <div className={s.timelineHead}><b>{phase.title}</b><span>{phase.rangeLabel}</span></div>
                {phase.purpose && <p>{phase.purpose}</p>}
              </li>
            ))}
          </ul>
        </div>
        <div className={s.panel}>
          <h3>Events</h3>
          <div className={s.events}>
            {events.map((event) => <EventItem key={event.id} event={event} today={model.today} {...(canEdit ? { submit } : {})} />)}
          </div>
          {events.length === 0 && <p className={s.empty}>No events.</p>}
          {canEdit && (adding
            ? <div className={s.addRace}><RaceForm submit={added!} onCancel={() => setAdding(false)} /></div>
            : <button type="button" className={`${s.link} ${s.addRace}`} onClick={() => setAdding(true)}>Add a race</button>)}
        </div>
      </div>
    </>
  );
}

/* ───────── about you ───────── */

export function YouSection({ model, wide, submit }: { model: OverviewModel; wide: boolean; submit?: Submit }): ReactElement {
  const { usual } = model.you;
  return (
    <>
      {usual && usual.some((day) => day.pills.length > 0) && (
        <div className={s.block}>
          <h3>Your usual week<span className={s.meta}>From the last eight weeks</span></h3>
          <Days days={cellsOfUsual(usual)} wide={wide} />
        </div>
      )}
      <div className={s.panel}>
        <h3>Your details</h3>
        <SeasonDetails model={model.page} races={false} bare {...(submit ? { submit } : {})} />
      </div>
    </>
  );
}
