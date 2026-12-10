"use client";

import { useEffect, useId, useRef, useSyncExternalStore, type KeyboardEvent, type ReactElement } from "react";
import type { OverviewModel } from "@/lib/coach/overview-model";
import type { Submit } from "../season/SeasonForms";
import { Dot, IconArrow, IconClose, IconOut, IconWarn, TipLayer } from "./OverviewMarks";
import { Ribbon } from "./OverviewFigures";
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

/** The card that replaces the season on the Coach page: where the plan is, what is next and how the weeks have gone against it. Opens the dialog. */
export function OverviewCard({ model, onOpen }: { model: OverviewModel; onOpen: (section: OverviewSection) => void }): ReactElement {
  const { card } = model;
  return (
    <button
      type="button"
      className={`cp-card cp-card--bracket ${s.card} ${s.view}`}
      aria-haspopup="dialog"
      data-testid="coach-overview"
      onClick={(event) => onOpen(event.target instanceof Element && event.target.closest("[data-go-next]") ? "next" : "now")}
    >
      <span className={s.cardHead}>
        <span className={s.cardTitle}>Coach view</span>
        <span className={s.cardAsOf}>{model.asOf}<IconOut /></span>
      </span>
      {card.lead && <span className={s.cardLead}>{card.lead}</span>}
      {card.sub && <span className={s.cardSub}>{card.sub}</span>}
      <span className={s.cardRibbon}><Ribbon view={card.ribbon} height={52} names endAt={0.4} /></span>
      <span className={s.mini} aria-label="This week">
        {card.week.map((day) => (
          <span key={day.weekday} data-today={day.today}>
            <span>{day.letter}</span>
            <span className={s.miniDots}>{day.dots.map((dot, index) => <Dot key={index} sport={dot.sport} state={dot.state} />)}</span>
          </span>
        ))}
      </span>
      {card.questions > 0 && (
        <span className={s.cardQuestions}>
          <span>{card.questions} {card.questions === 1 ? "question" : "questions"} waiting</span>
          <span data-go-next>Answer<IconArrow /></span>
        </span>
      )}
    </button>
  );
}

/** The Coach view in full: four sections, each a different way into the same plan. A change made in it is sent to the coach and the dialog closes, so that the change is where the athlete applies it. */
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

  const submit: Submit | undefined = handlers.onChange
    ? async (tells) => {
        const sent = await handlers.onChange!(tells);
        if (sent) onClose();
        return sent;
      }
    : undefined;
  const open = model.next.questions.filter((question) => question.answer === null).length;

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
          <h2 id={titleId}>Coach view</h2>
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
        <div className={s.section} role="tabpanel" id="overview-panel-now" aria-labelledby="overview-tab-now" hidden={section !== "now"}><NowSection model={model} wide={wide} /></div>
        <div className={s.section} role="tabpanel" id="overview-panel-next" aria-labelledby="overview-tab-next" hidden={section !== "next"}><NextSection model={model} handlers={handlers} /></div>
        <div className={s.section} role="tabpanel" id="overview-panel-season" aria-labelledby="overview-tab-season" hidden={section !== "season"}><SeasonSection model={model} {...(submit ? { submit } : {})} /></div>
        <div className={s.section} role="tabpanel" id="overview-panel-you" aria-labelledby="overview-tab-you" hidden={section !== "you"}><YouSection model={model} wide={wide} {...(submit ? { submit } : {})} /></div>
      </TipLayer>
    </dialog>
  );
}
