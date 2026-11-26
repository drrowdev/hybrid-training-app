/**
 * BottomTabBar — mobile primary navigation. Verifies the MORE tab routes
 * to the settings hub, and that the Coach tab appears only where there is a coach.
 *
 * SSR-friendly: usePathname() is mocked, renderToStaticMarkup runs no effects.
 */
import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const route = vi.hoisted(() => ({ path: "/app" }));
vi.mock("next/navigation", () => ({
  usePathname: () => route.path,
}));

import { BottomTabBar } from "./BottomTabBar";

const tabsOf = (html: string) => [...html.matchAll(/data-testid="(bottomtab-[a-z]+)"/g)].map((m) => m[1]);

describe("BottomTabBar", () => {
  it("MORE tab links to the /app/settings card-grid hub", () => {
    const html = renderToStaticMarkup(<BottomTabBar />);
    // Render attribute order isn't stable, so locate the MORE tab's
    // surrounding anchor and extract whichever href it carries.
    const moreBlock = html.match(/<a[^>]*data-testid="bottomtab-more"[^>]*>/);
    expect(moreBlock).not.toBeNull();
    const href = moreBlock?.[0].match(/href="([^"]+)"/)?.[1];
    expect(href).toBe("/app/settings");
  });

  it("has four tabs without a coach", () => {
    const html = renderToStaticMarkup(<BottomTabBar />);
    expect(tabsOf(html)).toEqual(["bottomtab-today", "bottomtab-plan", "bottomtab-stats", "bottomtab-more"]);
    expect(html).toContain("repeat(4, 1fr)");
  });

  it("puts Coach between Programs and Stats where there is a coach", () => {
    route.path = "/app";
    const html = renderToStaticMarkup(<BottomTabBar coach={{ unread: false }} />);
    expect(tabsOf(html)).toEqual(["bottomtab-today", "bottomtab-plan", "bottomtab-coach", "bottomtab-stats", "bottomtab-more"]);
    expect(html).toContain("repeat(5, 1fr)");
    expect(html.match(/<a[^>]*data-testid="bottomtab-coach"[^>]*>/)?.[0]).toContain('href="/app/coach"');
    expect(html).not.toContain("coach-unread-dot");
  });

  it("shows a dot on the Coach tab for an unread note, and not while on the Coach page", () => {
    route.path = "/app";
    expect(renderToStaticMarkup(<BottomTabBar coach={{ unread: true }} />)).toContain("coach-unread-dot");
    route.path = "/app/coach";
    const onCoach = renderToStaticMarkup(<BottomTabBar coach={{ unread: true }} />);
    expect(onCoach).not.toContain("coach-unread-dot");
    expect(onCoach.match(/<a[^>]*data-testid="bottomtab-coach"[^>]*>/)?.[0]).toContain('data-active="true"');
    route.path = "/app";
  });
});
