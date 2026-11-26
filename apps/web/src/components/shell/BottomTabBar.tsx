"use client";

/**
 * BottomTabBar — mobile-only fixed bottom navigation.
 *
 * Four equal-width tabs (Today / Plan / Stats / More), five with Coach
 * between Programs and Stats when there is a coach. The "More" tab
 * points at /app/settings, the card-grid hub that mirrors the desktop
 * avatar dropdown.
 *
 * Hidden ≥ 769 px via a CSS media query — the TopNav's centred tabs
 * handle desktop.
 */

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode } from "react";
import { CoachDot } from "@/components/coach/CoachDot";
import { IconCoach } from "@/components/coach/CoachIcons";
import type { CoachNav } from "@/components/shell/coach-nav";
import { hapticTick } from "@/lib/feedback";

type Tab = {
  href: string;
  label: string;
  testid: string;
  match: (p: string) => boolean;
  icon: ReactNode;
  /** A dot on the tab, for a note not yet read. */
  dot?: boolean;
};

const ICON_SIZE = 22;

function IconToday() {
  return (
    <svg
      width={ICON_SIZE}
      height={ICON_SIZE}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z" />
    </svg>
  );
}

function IconPlan() {
  return (
    <svg
      width={ICON_SIZE}
      height={ICON_SIZE}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <rect x="3" y="4" width="18" height="18" rx="2" />
      <path d="M16 2v4M8 2v4M3 10h18" />
    </svg>
  );
}

function IconStats() {
  return (
    <svg
      width={ICON_SIZE}
      height={ICON_SIZE}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M3 21V10M9 21V4M15 21v-9M21 21V7" />
    </svg>
  );
}

function IconMore() {
  return (
    <svg
      width={ICON_SIZE}
      height={ICON_SIZE}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden
    >
      <circle cx="5" cy="12" r="1.6" />
      <circle cx="12" cy="12" r="1.6" />
      <circle cx="19" cy="12" r="1.6" />
    </svg>
  );
}

const TABS: Tab[] = [
  {
    href: "/app",
    label: "Today",
    testid: "bottomtab-today",
    icon: <IconToday />,
    match: (p) => p === "/app" || p.startsWith("/app/sessions"),
  },
  {
    href: "/app/programs",
    label: "Programs",
    testid: "bottomtab-plan",
    icon: <IconPlan />,
    match: (p) =>
      p.startsWith("/app/plan") ||
      p.startsWith("/app/program") ||
      p.startsWith("/app/swim") ||
      p.startsWith("/app/sessions/start") ||
      p.startsWith("/app/log"),
  },
  {
    href: "/app/stats",
    label: "Stats",
    testid: "bottomtab-stats",
    icon: <IconStats />,
    match: (p) => p.startsWith("/app/stats") || p.startsWith("/app/freshness"),
  },
  {
    href: "/app/settings",
    label: "More",
    testid: "bottomtab-more",
    icon: <IconMore />,
    match: (p) =>
      p.startsWith("/app/settings") ||
      p.startsWith("/app/recovery"),
  },
];

export function BottomTabBar({
  hapticsEnabled = true,
  coach = null,
}: { hapticsEnabled?: boolean; coach?: CoachNav | null } = {}) {
  const pathname = usePathname() ?? "/app";
  const tabs: Tab[] = coach
    ? [
        ...TABS.slice(0, 2),
        {
          href: "/app/coach",
          label: "Coach",
          testid: "bottomtab-coach",
          icon: <IconCoach size={ICON_SIZE} />,
          match: (p) => p.startsWith("/app/coach"),
          dot: coach.unread,
        },
        ...TABS.slice(2),
      ]
    : TABS;

  return (
    <nav
      aria-label="Primary navigation"
      data-testid="bottom-tabbar"
      className="cp-bottom-tabbar"
      style={{
        position: "fixed",
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 40,
        display: "grid",
        gridTemplateColumns: `repeat(${tabs.length}, 1fr)`,
        background: "var(--cp-bg-elevated)",
        borderTop: "1px solid var(--cp-border)",
        paddingBottom: "env(safe-area-inset-bottom)",
        paddingLeft: "env(safe-area-inset-left)",
        paddingRight: "env(safe-area-inset-right)",
        backdropFilter: "blur(12px)",
      }}
    >
      {tabs.map((t) => {
        const active = t.match(pathname);
        return (
          <Link
            key={t.href}
            href={t.href}
            data-testid={t.testid}
            data-active={active ? "true" : "false"}
            aria-current={active ? "page" : undefined}
            onClick={() => hapticTick(hapticsEnabled, 8)}
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              gap: 3,
              height: 56,
              color: active ? "var(--cp-text)" : "var(--cp-program-muted)",
              textDecoration: "none",
              WebkitTapHighlightColor: "transparent",
            }}
          >
            <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 56, height: 30,
              borderRadius: 15, background: active ? "var(--cp-accent-soft)" : "transparent",
              color: active ? "var(--cp-accent)" : undefined, lineHeight: 0, position: "relative" }}>
              {t.icon}
              {t.dot && !active && <CoachDot />}
            </span>
            <span
              style={{
                fontSize: 10,
                fontWeight: 600,
                textTransform: "none",
                letterSpacing: "0.06em",
              }}
            >
              {t.label}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
