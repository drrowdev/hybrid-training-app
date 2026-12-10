"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from "react";
import type { DotState, Pill, PillState, SportKey } from "@/lib/coach/overview";
import s from "./overview.module.css";

export const style = (vars: Record<string, string | number>): CSSProperties => vars as CSSProperties;

/** The colour of a sport: the one Today gives it. A class the athlete named is drawn as the muted one. */
export const sportColor = (sport: SportKey | "class"): string => (sport === "class" ? "var(--m-mobility)" : `var(--m-${sport})`);

export function Dot({ sport, state = "done", size }: { sport: SportKey | "class"; state?: DotState | PillState; size?: number }): ReactElement {
  return <i className={s.dot} data-state={state} style={style({ "--c": sportColor(sport), ...(size ? { "--d": `${size}px` } : {}) })} aria-hidden />;
}

const icon = (paths: ReactNode, size = 16, width = 2) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden>{paths}</svg>
);
export const IconCheck = (): ReactElement => icon(<path d="M5 12.5 10 17.5 19 7" />, 12, 3);
export const IconOut = (): ReactElement => icon(<path d="M7 17 17 7M8 7h9v9" />, 15);
export const IconArrow = (): ReactElement => icon(<path d="M5 12h14M13 6l6 6-6 6" />, 14, 2.2);
export const IconClose = (): ReactElement => icon(<path d="M6 6l12 12M18 6 6 18" />, 18, 2.2);
export const IconSend = (): ReactElement => icon(<path d="M12 19V5M5 12l7-7 7 7" />, 18, 2.4);
export const IconPen = (): ReactElement => icon(<><path d="M4 20h4L19 9l-4-4L4 16v4Z" /><path d="m13.5 6.5 4 4" /></>);
export const IconWarn = (): ReactElement => icon(<><path d="M12 3 2 21h20L12 3Z" /><path d="M12 9v5m0 3v.5" /></>, 14);
export const IconIdea = (): ReactElement => icon(<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3Z" />);

/** One planned or done session of a day. */
export function PillView({ pill }: { pill: Pill }): ReactElement {
  const word = pill.state === "done" ? "done" : pill.state === "missed" ? "not done" : pill.state === "unknown" ? "not in the record" : "planned";
  return (
    <span className={s.pill} data-state={pill.state} style={style({ "--c": sportColor(pill.sport) })} title={`${pill.label}, ${word}${pill.tag ? `, ${pill.tag}` : ""}`}>
      {pill.state === "done" && <IconCheck />}
      {pill.label}
      {pill.state === "unknown" ? <small>?</small> : pill.tag ? <small>{pill.tag}</small> : null}
    </span>
  );
}

/* ───────── the tooltip: hover, focus or tap on a bar names its week ───────── */

export type TipContent = { title: string; line: string; plan: string | null; color: string };
type Tip = TipContent & { left: number; top: number };
type TipApi = { show: (target: Element, content: TipContent) => void; hide: () => void };
const TipContext = createContext<TipApi>({ show: () => undefined, hide: () => undefined });
export const useTip = (): TipApi => useContext(TipContext);

/** Wraps the scrolling body of the dialog: shows one tooltip over it and hides it when the body scrolls. */
export function TipLayer({ children, className, id }: { children: ReactNode; className: string; id?: string }): ReactElement {
  const body = useRef<HTMLDivElement | null>(null);
  const bubble = useRef<HTMLDivElement | null>(null);
  const [tip, setTip] = useState<Tip | null>(null);
  const [placed, setPlaced] = useState<{ left: number; top: number } | null>(null);

  const show = useCallback((target: Element, content: TipContent) => {
    const host = body.current;
    if (!host) return;
    const base = host.getBoundingClientRect();
    const at = target.getBoundingClientRect();
    setPlaced(null);
    setTip({ ...content, left: at.left - base.left + at.width / 2, top: at.top - base.top + host.scrollTop });
  }, []);
  const hide = useCallback(() => { setTip(null); setPlaced(null); }, []);

  // The bubble is measured once it is drawn, so that it can be centred on the bar and kept inside the body.
  useEffect(() => {
    const host = body.current;
    const box = bubble.current;
    if (!tip || !host || !box) return;
    const width = box.offsetWidth;
    const height = box.offsetHeight;
    const left = Math.max(8, Math.min(tip.left - width / 2, host.clientWidth - width - 8));
    const above = tip.top - height - 10;
    setPlaced({ left, top: above < host.scrollTop + 8 ? tip.top + 28 : above });
  }, [tip]);

  return (
    <TipContext.Provider value={{ show, hide }}>
      <div ref={body} id={id} className={className} onScroll={hide}>
        {children}
        {tip && (
          <div ref={bubble} className={s.tip} role="tooltip" style={style({ "--c": tip.color, left: placed?.left ?? 0, top: placed?.top ?? 0, visibility: placed ? "visible" : "hidden" })}>
            <b>{tip.title}</b>
            <span><i />{tip.line}</span>
            {tip.plan && <span data-plan="true">{tip.plan}</span>}
          </div>
        )}
      </div>
    </TipContext.Provider>
  );
}

/** Whether the screen can hover: a tap names the week there, and a hover does on a screen that can. */
export const canHover = (): boolean => typeof window !== "undefined" && window.matchMedia("(hover: hover)").matches;
