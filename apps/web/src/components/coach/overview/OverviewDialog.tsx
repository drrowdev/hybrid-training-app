"use client";

import { useEffect, useId, useRef, useSyncExternalStore, type KeyboardEvent, type ReactElement } from "react";
import type { OverviewModel } from "@/lib/coach/overview-model";
import type { PillState } from "@/lib/coach/overview";
import { useChanges } from "../ChangeReport";
import { IconArrow, IconClose, IconOut, IconWarn, TipLayer } from "./OverviewMarks";
import { NextSection, NowSection, SeasonSection, YouSection, type OverviewHandlers } from "./OverviewSections";
import s from "./overview.module.css";

export type OverviewSection = "now" | "next" | "season" | "you";
const SECTIONS: readonly { id: OverviewSection; label: string }[] = [{ id: "now", label: "Now" }, { id: "next", label: "Next" }, { id: "season", label: "Season" }, { id: "you", label: "About you" }];

const WIDE = "(min-width: 820px)";
/** Whether the screen is wide enough for the dialog to sit in the middle of the page and for each day to list its sessions. */
function useWide(): boolean {
  return useSyncExternalStore(
    (notify) => { const query = window.matchMedia(WIDE); query.addEventListener("change", notify); return () => query.removeEventListener("change", notify); },
    () => window.matchMedia(WIDE).matches,
    () => false,
  );
}

const SESSION_LABEL: Record<PillState, string> = { done: "completed", plan: "upcoming", missed: "missed", unknown: "unknown" };

function Focus({ card }: { card: OverviewModel["card"] }): ReactElement | null {
  const { phase } = card;
  return phase && (
    <span className={s.focus}>
      <span className={s.summaryLine}><strong>{phase.title}</strong><span>{phase.rangeLabel}</span></span>
      {phase.purpose && <span>{phase.purpose}</span>}
    </span>
  );
}

function NextEvent({ card }: { card: OverviewModel["card"] }): ReactElement | null {
  const { event } = card;
  return event && (
    <span className={s.eventSummary}>
      <span className={s.summaryLine}>Next event<span>{event.dateLabel}</span></span>
      <span className={s.summaryLine}>
        <strong>{event.name}</strong>
        <span>{event.away === 0 ? "Today" : event.away === 1 ? "Tomorrow" : `In ${event.away} days`}</span>
      </span>
    </span>
  );
}

function WeekKey({ card }: { card: OverviewModel["card"] }): ReactElement | null {
  if (!card.sessions.length) return null;
  return (
    <span className={s.weekKey}>
      {card.sessions.map(({ state, count }) => (
        <span key={state}><span className={s.mark} data-state={state} aria-hidden="true" />{count} {SESSION_LABEL[state]}</span>
      ))}
    </span>
  );
}

export function OverviewCard({ model, onOpen }: { model: OverviewModel; onOpen: (section: OverviewSection) => void }): ReactElement {
  const { card } = model;
  return (
    <div className={`cp-card cp-card--bracket ${s.card} ${s.view}`}>
      <button type="button" className={s.cardOpen} aria-haspopup="dialog" data-testid="coach-overview" onClick={() => onOpen("now")}>
        <span className={s.cardHead}>Training overview<IconOut /></span>
        <Focus card={card} />
        <span className={s.weekSummary}>
          <span className={s.summaryLine}>This week<span>{model.asOf}</span></span>
          <span className={s.mini}>
            {model.now.week.map((day) => (
              <span key={day.date} data-today={day.today} aria-current={day.today ? "date" : undefined}>
                <span>{day.weekday}</span>
                {day.pills.map((pill, index) => (
                  <span key={index} className={s.mark} data-state={pill.state} role="img" aria-label={`${pill.label}, ${SESSION_LABEL[pill.state]}`} />
                ))}
                {day.note && <span className={s.mark} data-state={day.note === "Rest" ? "rest" : "unknown"} role="img" aria-label={day.note} />}
              </span>
            ))}
          </span>
          <WeekKey card={card} />
        </span>
        <NextEvent card={card} />
      </button>
      {card.questions > 0 && (
        <button type="button" aria-haspopup="dialog" className={s.cardQuestions} onClick={() => onOpen("next")}>
          <span>{card.questions} {card.questions === 1 ? "question" : "questions"} waiting</span>
          <span data-go-next>Answer<IconArrow /></span>
        </button>
      )}
    </div>
  );
}

/** The Coach view in full: four sections, each a different way into the same plan. A change made in it is applied where it is made, and what came of it is said at the foot of the dialog. */
export function OverviewDialog({ model, section, onSection, onClose, handlers }: {
  model: OverviewModel; section: OverviewSection; onSection: (section: OverviewSection) => void; onClose: () => void; handlers: OverviewHandlers;
}): ReactElement {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const wide = useWide();

  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement;
    const overflow = document.body.style.overflow;
    if (dialog && !dialog.open) dialog.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      dialog?.close();
      document.body.style.overflow = overflow;
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);
  useEffect(() => { document.getElementById("overview-body")?.scrollTo({ top: 0 }); }, [section]);

  const { submit, report } = useChanges(handlers.onChange, handlers.onUndoChange);
  const open = model.card.questions;

  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = SECTIONS.findIndex((entry) => entry.id === section);
    const to = event.key === "ArrowRight" ? at + 1 : event.key === "ArrowLeft" ? at - 1 : event.key === "Home" ? 0 : event.key === "End" ? SECTIONS.length - 1 : null;
    if (to === null) return;
    event.preventDefault();
    const next = SECTIONS[(to + SECTIONS.length) % SECTIONS.length]!;
    onSection(next.id);
    document.getElementById(`overview-tab-${next.id}`)?.focus();
  };

  return (
    <dialog
      ref={ref}
      className={`${s.dialog} ${s.view}`}
      aria-labelledby={titleId}
      data-testid="coach-overview-dialog"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
      }}
    >
      <header className={s.top}>
        <div className={s.topText}>
          <h2 id={titleId}>Training overview</h2>
          <div className={s.asof}>
            {model.asOf}
            {model.garmin && <div className={s.warn}><IconWarn /><span>{model.garmin}</span></div>}
          </div>
        </div>
        <button type="button" className={s.iconBtn} onClick={onClose} aria-label="Close"><IconClose /></button>
      </header>
      <div className={s.nav} role="tablist" aria-label="Sections" onKeyDown={move}>
        {SECTIONS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            role="tab"
            id={`overview-tab-${entry.id}`}
            className={s.navTab}
            aria-selected={entry.id === section}
            aria-controls={`overview-panel-${entry.id}`}
            tabIndex={entry.id === section ? 0 : -1}
            onClick={() => onSection(entry.id)}
          >
            {entry.label}
            {entry.id === "next" && open > 0 && <span className={s.badge} aria-label={`${open} ${open === 1 ? "question" : "questions"}`}>{open}</span>}
          </button>
        ))}
      </div>
      <TipLayer id="overview-body" className={s.body}>
        <div className={`${s.section} ${s.now}`} role="tabpanel" id="overview-panel-now" aria-labelledby="overview-tab-now" hidden={section !== "now"}>
          <Focus card={model.card} />
          <NextEvent card={model.card} />
          <WeekKey card={model.card} />
          <NowSection model={model} wide={wide} />
        </div>
        <div className={s.section} role="tabpanel" id="overview-panel-next" aria-labelledby="overview-tab-next" hidden={section !== "next"}><NextSection model={model} handlers={handlers} /></div>
        <div className={s.section} role="tabpanel" id="overview-panel-season" aria-labelledby="overview-tab-season" hidden={section !== "season"}><SeasonSection model={model} {...(submit ? { submit } : {})} /></div>
        <div className={s.section} role="tabpanel" id="overview-panel-you" aria-labelledby="overview-tab-you" hidden={section !== "you"}><YouSection model={model} wide={wide} {...(submit ? { submit } : {})} /></div>
      </TipLayer>
      {report}
    </dialog>
  );
}
