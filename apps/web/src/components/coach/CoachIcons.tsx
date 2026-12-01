import type { ReactElement } from "react";

const base = { fill: "none", stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

export function IconCheck({ size = 16 }: { size?: number }): ReactElement {
  return <svg width={size} height={size} viewBox="0 0 24 24" strokeWidth="2.6" {...base}><path d="M5 12.5 10 17.5 19 7" /></svg>;
}

export function IconAsk({ size = 16 }: { size?: number }): ReactElement {
  return <svg width={size} height={size} viewBox="0 0 24 24" strokeWidth="2.2" {...base}><circle cx="12" cy="12" r="9" /><path d="M9.5 9.3a2.6 2.6 0 1 1 3.6 2.4c-.7.4-1.1.8-1.1 1.6M12 16.8v.1" /></svg>;
}

export function IconWarn({ size = 18 }: { size?: number }): ReactElement {
  return <svg width={size} height={size} viewBox="0 0 24 24" strokeWidth="1.8" {...base}><path d="M12 3 2 21h20L12 3Z" /><path d="M12 9v5m0 3v1" /></svg>;
}

export function IconChevron({ size = 16 }: { size?: number }): ReactElement {
  return <svg width={size} height={size} viewBox="0 0 24 24" strokeWidth="2.2" {...base}><path d="m9 6 6 6-6 6" /></svg>;
}

export function IconBulb({ size = 16 }: { size?: number }): ReactElement {
  return <svg width={size} height={size} viewBox="0 0 24 24" strokeWidth="2" {...base}><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3Z" /></svg>;
}

export function IconSend({ size = 18 }: { size?: number }): ReactElement {
  return <svg width={size} height={size} viewBox="0 0 24 24" strokeWidth="2.4" {...base}><path d="M12 19V5M5 12l7-7 7 7" /></svg>;
}

export function IconClose({ size = 14 }: { size?: number }): ReactElement {
  return <svg width={size} height={size} viewBox="0 0 24 24" strokeWidth="2.4" {...base}><path d="M6 6l12 12M18 6 6 18" /></svg>;
}

export function IconImage({ size = 20 }: { size?: number }): ReactElement {
  return <svg width={size} height={size} viewBox="0 0 24 24" strokeWidth="1.9" {...base}><rect x="3" y="4.5" width="18" height="15" rx="2.5" /><circle cx="9" cy="10" r="1.6" /><path d="m4 17 5-4.5 3.5 3L16 12l4 4.5" /></svg>;
}

/** The Coach tab: a diamond with the × in it, like the orb. */
export function IconCoach({ size = 22 }: { size?: number }): ReactElement {
  return <svg width={size} height={size} viewBox="0 0 24 24" strokeWidth="2" {...base}><path d="M12 2.5 21.5 12 12 21.5 2.5 12Z" /><path d="M9 9l6 6M15 9l-6 6" /></svg>;
}
