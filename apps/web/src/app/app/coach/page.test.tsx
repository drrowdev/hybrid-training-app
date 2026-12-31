import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import Link from "next/link";
import { CopyWorkout } from "@/components/ui/CopyWorkout";
import { App } from "../../../../../coach/src/App";
import { CoachText } from "../../../../../coach/src/CoachText";
import { recordedFigures } from "../../../../../coach/src/proposal-evidence";
import { liftDecisions } from "../../../../../coach/src/lift-decision";
import { prescribeLifts } from "../../../../../coach/src/strength";
import { liftProgress } from "../../../../../coach/src/training";
import { example, walkthrough } from "../../../../../coach/src/sample";
import { CoachRecord } from "./coach-record";
import { goalChange, type EditableGoal } from "./goal-editor";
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
        commit: vi.fn(), navigate: vi.fn(), Link, CopyWorkout, Header: CoachHeader, page, renderProfile: vi.fn(),
      }} />);
      expect(html).not.toContain("<main");
      expect(html.match(/<nav\b/g)).toHaveLength(1);
      expect(html.match(/<h1\b/g)).toHaveLength(1);
      expect(html.match(/<a [^>]*aria-current="page"[^>]*>/g)).toEqual([expect.stringContaining(`href="${href}"`)]);
      expect(html.match(/aria-haspopup="dialog"/g)).toHaveLength(1);
      if (page === "Training") {
        expect(html).toContain("<span>01</span>Warm up with light practice sets");
        expect(html).toContain("<span>0:00–10:00</span>Warm up");
      }
    },
  );

  it("returns from a Coach workout to Results even when the workout has gone", async () => {
    const page = await WorkoutPage({ params: Promise.resolve({ id: "gone" }), searchParams: Promise.resolve({ from: "coach" }) });
    expect(renderToStaticMarkup(page)).toContain('href="/app/coach?view=results"');
  });

  describe("Coach reading and profile", () => {
    it("DC-K4: separates the recorded workouts and exact rounded loads without losing a warning", () => {
      const figures = recordedFigures([
        { sport: "bike", date: "2027-02-03", minutes: 69, metres: 24356, effort: 6 },
        { sport: "run", date: "2027-02-04", minutes: 45, mayBeSetSpan: true, metres: 7163 },
      ]);
      const maxes = ["Pin press", "Split squat"].map((exercise, i) => ({ exercise, kg: 100 + 5 * i, loadable: true as const }));
      const group = liftDecisions();
      for (const lift of prescribeLifts(maxes, maxes.map(m => m.exercise), { week: 1, recovery: true })) {
        group.add(lift, liftProgress(example, walkthrough(), lift.exercise), "lighter");
      }
      const text = `${figures.work0.phrase} and ${figures.work1.phrase} were longer. Stop for pain.\n${group.lines()[0]}`;
      const html = renderToStaticMarkup(<CoachText text={text} />);
      expect(html).toContain("Your recorded ride");
      expect(html).toContain("Stop for pain.");
      expect(html).toContain("24.356 km");
      expect(html).toContain("effort 6/10");
      expect(html).toContain("about 45 min");
      expect(html).toContain("7.163 km");
      expect(html.match(/<dt>/g)).toHaveLength(4);
      expect(html).toMatch(/Pin press.*65 kg.*100 kg.*Split squat.*67.5 kg.*105 kg/);
      expect(html).toContain("65%");
      expect(html).toContain("rounded");
    });

    it("keeps unfamiliar wording and safety qualifications verbatim instead of interpreting them as measurements", () => {
      const text = "Pace — Swim: 1750 m; cut the last set if needed. Stop if your shoulder hurts.";
      const html = renderToStaticMarkup(<CoachText text={text} />);
      expect(html).toContain(text);
      expect(html).not.toContain("<dl");
    });

    it("sends no edit for unchanged fields and only clears values the athlete removed", () => {
      const row: EditableGoal = {
        id: "goal", goal: example.goals[0], source: "coach",
        fields: { type: "target", kind: "ride", date: "2027-05-09", name: "May ride", distanceKm: 101.25,
          target: "Steady", from: "2027-02-08" },
      };
      expect(goalChange({ ...row.fields }, row)).toBeUndefined();
      expect(goalChange({ ...row.fields, target: undefined, distanceKm: 102 }, row)).toEqual({
        action: "edit", id: row.id, patch: { target: null, distanceKm: 102 },
      });
      expect(goalChange({ ...row.fields, name: "Hill challenge" }, row)).toEqual({
        action: "edit", id: row.id, patch: { name: "Hill challenge", kind: "ride" },
      });
      expect(goalChange({ type: "block", kind: "swim", date: row.fields.date, name: "Endurance" }))
        .toEqual({ action: "create", fields: { type: "block", kind: "swim", date: row.fields.date, name: "Endurance" } });
    });

    it("browses real maxes and session evidence, but not withdrawn messages, opaque references or superseded decisions", () => {
      const state = walkthrough();
      const html = renderToStaticMarkup(<CoachRecord edit={vi.fn()} record={{
        scope: "test", version: null, revision: "test", sync: false, reviewing: false, canConsult: true,
        athlete: { ...example, live: true, weeklyLimit: 600, history: [{ sport: "swim", minutes: 20, date: "2027-02-01",
          refs: ["unpublished-reference"], metres: 750 }], maxes: [{ exercise: "Press", kg: 85 }] },
        state: { ...state, messages: [{ role: "athlete", text: "withdrawn note", withdrawn: true }, { role: "athlete", text: "Use trails" }],
          decisions: [{ week: state.week, outcome: "superseded", proposal: { ...state.accepted!, block: "discarded block" } }] },
      }} />);
      expect(html).toContain("10 h");
      expect(html).toContain("85 kg");
      expect(html).toContain("750 m");
      expect(html).toContain("Use trails");
      expect(html).not.toMatch(/unpublished-reference|withdrawn note|discarded block/);
    });
  });
});
