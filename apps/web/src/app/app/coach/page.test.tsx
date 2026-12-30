import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import Link from "next/link";
import { CopyWorkout } from "@/components/ui/CopyWorkout";
import { App } from "../../../../../coach/src/App";
import { example, walkthrough } from "../../../../../coach/src/sample";
import HeadCoachPage from "../../head-coach/page";
import CoachRoute from "./page";
import { CoachHeader, LiveCoach } from "./live-coach";
import WorkoutPage from "./workout/[id]/page";

const mock = vi.hoisted(() => ({
  owner: "00000000-0000-4000-8000-000000000001",
  selected: true, shared: true, available: true,
}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => { throw Error(`redirect ${path}`); },
  notFound: () => { throw Error("not found"); },
}));
vi.mock("@/lib/supabase/server", () => ({
  getAuthUser: async () => ({ data: { user: { id: mock.owner } } }),
  createClient: async () => ({
    from() { return this; }, select() { return this; }, eq() { return this; },
    single: async () => ({ data: { timezone: "UTC" } }),
  }),
}));
vi.mock("@/lib/coach/coach-server", () => ({ coachSummary: async () => mock.available ? { shared: mock.shared } : null }));
vi.mock("@/lib/coach/planner-gate", () => ({ headSelected: async () => mock.selected }));
vi.mock("@/lib/coach/head-coach-workouts", () => ({ headWorkouts: async () => [] }));

const open = () => CoachRoute({ searchParams: Promise.resolve({}) });
beforeEach(() => {
  mock.selected = mock.shared = mock.available = true;
  vi.stubEnv("GARMIN_PERSONAL_USER_ID", mock.owner);
  vi.stubEnv("HEAD_COACH_ENABLED", "1");
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("Head Coach in the app shell", () => {
  it("renders the selected planner at the Coach tab without redirecting out of the app", async () => {
    expect((await open()).type).toBe(LiveCoach);
  });

  it("still requires an available coach, the owner, sharing and enablement", async () => {
    mock.available = false;
    await expect(open()).rejects.toThrow("not found");
    mock.available = true;
    vi.stubEnv("GARMIN_PERSONAL_USER_ID", "");
    await expect(open()).rejects.toThrow("not found");
    vi.stubEnv("GARMIN_PERSONAL_USER_ID", mock.owner);
    mock.shared = false;
    await expect(open()).rejects.toThrow("redirect /app/settings");
    mock.shared = true;
    vi.stubEnv("HEAD_COACH_ENABLED", "0");
    await expect(open()).rejects.toThrow("redirect /app/settings");
  });

  it.each([
    ["training", true, "/app/coach?view=training"],
    ["results", true, "/app/coach?view=results"],
    ["results&before=other", true, "/app/coach"],
    ["training", false, "/app/coach"],
  ] as const)("redirects old view %s (selected: %s) only to a known section", async (view, selected, path) => {
    mock.selected = selected;
    await expect(HeadCoachPage({ searchParams: Promise.resolve({ view }) })).rejects.toThrow(Error(`redirect ${path}`));
  });

  it.each([["Coach", "/app/coach"], ["Training", "/app/coach?view=training"], ["Today", "/app/coach?view=results"]] as const)(
    "keeps %s inside one page with only section navigation", (page, href) => {
      const html = renderToStaticMarkup(<App live={{
        athlete: { ...example, live: true }, state: walkthrough(), scope: "test", revision: "test", version: null,
        sync: false, reviewing: false, canConsult: true, disconnected: false,
        commit: vi.fn(), navigate: vi.fn(), Link, CopyWorkout, Header: CoachHeader, page,
      }} />);
      expect(html).not.toContain("<main");
      expect(html.match(/<nav\b/g)).toHaveLength(1);
      expect(html.match(/<h1\b/g)).toHaveLength(1);
      expect(html.match(/<a [^>]*aria-current="page"[^>]*>/g)).toEqual([expect.stringContaining(`href="${href}"`)]);
      expect(html).toContain('aria-haspopup="dialog"');
    },
  );

  it("returns from a Coach workout to Results even when the workout has gone", async () => {
    const page = await WorkoutPage({ params: Promise.resolve({ id: "gone" }), searchParams: Promise.resolve({ from: "coach" }) });
    expect(renderToStaticMarkup(page)).toContain('href="/app/coach?view=results"');
  });
});
