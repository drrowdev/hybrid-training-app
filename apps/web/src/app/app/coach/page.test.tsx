import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import Link from "next/link";
import type { TodayWorkout } from "@/components/today/TodayDashboard";
import { CopyWorkout } from "@/components/ui/CopyWorkout";
import { App } from "../../../../../coach/src/App";
import { CoachText } from "../../../../../coach/src/CoachText";
import { moveLine } from "../../../../../coach/src/proposal-edit";
import { recordedFigures } from "../../../../../coach/src/proposal-evidence";
import { liftDecisions } from "../../../../../coach/src/lift-decision";
import { prescribeLifts } from "../../../../../coach/src/strength";
import { decide, liftProgress, type Journal, type Session } from "../../../../../coach/src/training";
import { canRetryWorkout, clarifiedWorkoutText, liveSnapshot, sameWorkoutContext, workoutTargets, type Command, type Live } from "../../../../../coach/src/live";
import { example, walkthrough } from "../../../../../coach/src/sample";
import { CoachRecord } from "./coach-record";
import { sameGoalSource } from "./coach-profile";
import { LimitForm, WorkoutTimes, sameLimitSource } from "./limits";
import { GoalEditor, goalChange, type EditableGoal } from "./goal-editor";
import HeadCoachPage from "../../head-coach/page";
import CoachRoute from "./page";
import { coachPage, CoachHeader, LiveCoach, refreshedRecord, sendChange } from "./live-coach";
import { changedSessions, needsExpandedReview, PhaseChanges, PlanChanges, RevisedWorkout, Season, WeekReview } from "../../../../../coach/src/PlanReview";
import { weeklyView, stamp } from "../../../../../coach/src/record";
import { addDaysISO } from "../../../../../../packages/domain/src/swimming";
import { editorBack, type ProfileSection } from "@/lib/coach/profile-navigation";
import WorkoutPage from "./workout/[id]/page";

const mock = vi.hoisted(() => ({
  owner: "00000000-0000-4000-8000-000000000001",
  selected: true, shared: true, available: true,
  workout: undefined as TodayWorkout | undefined, booking: false,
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
vi.mock("@/lib/coach/head-coach-workouts", () => ({ headWorkouts: async () => mock.workout ? [mock.workout] : [] }));
vi.mock("@/lib/coach/head-coach-journal", () => ({ journalStore: () => ({ read: async () => null }) }));
vi.mock("@/lib/coach/coach-store", () => ({ coachStore: () => ({ state: async () => ({ shared: true, intake: {} }) }) }));
vi.mock("@/lib/coach/head-coach-record", () => ({ readHeadCoachRecord: async () => ({
  athlete: { bookings: mock.booking ? [{ date: mock.workout?.date, sport: mock.workout?.headCoach?.sport }] : [] },
}) }));

const open = () => CoachRoute({ searchParams: Promise.resolve({}) });
beforeEach(() => {
  mock.selected = mock.shared = mock.available = true;
  mock.workout = undefined;
  mock.booking = false;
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
    ["chat", true, "/app/coach?view=chat"],
    ["results&before=other", true, "/app/coach"],
    ["training", false, "/app/coach"],
  ] as const)("redirects old view %s (selected: %s) only to a known section", async (view, selected, path) => {
    mock.selected = selected;
    await expect(HeadCoachPage({ searchParams: Promise.resolve({ view }) })).rejects.toThrow(Error(`redirect ${path}`));
  });

  it("opens the plan by default without taking over explicit conversation or progress links", () => {
    const state = walkthrough();
    expect(coachPage(null, state)).toBe("Training");
    const proposal = { ...state, pending: state.accepted, accepted: null };
    expect(coachPage(null, proposal)).toBe("Training");
    expect(coachPage("chat", proposal)).toBe("Coach");
    expect(coachPage("results", proposal)).toBe("Today");
    expect(coachPage(null, { ...state, accepted: null })).toBe("Coach");
  });

  it.each([["Coach", "/app/coach?view=chat"], ["Training", "/app/coach?view=training"], ["Today", "/app/coach?view=results"]] as const)(
    "keeps %s inside one page with only section navigation", (page, href) => {
      const html = renderToStaticMarkup(<App live={{
        athlete: { ...example, live: true }, state: walkthrough(), scope: "test", revision: "test", version: null,
        sync: false, reviewing: false, canConsult: true, disconnected: false,
        commit: vi.fn(), navigate: vi.fn(), Link, CopyWorkout, Header: CoachHeader, page, openProfile: vi.fn(),
      }} />);
      expect(html).not.toContain("<main");
      expect(html.match(/<nav\b/g)).toHaveLength(1);
      expect(html.match(/<h1\b/g)).toHaveLength(1);
      expect(html.match(/<a [^>]*aria-current="page"[^>]*>/g)).toEqual([expect.stringContaining(`href="${href}"`)]);
      expect(html).not.toContain('aria-haspopup="dialog"');
      if (page === "Training") {
        expect(html).toContain("<span>01</span>Warm up with light practice sets");
        expect(html).toContain("<span>0:00–10:00</span>Warm up");
      }
    },
  );

  it.each([["coach", "results"], ["training", "training"]])("returns to %s even when the workout has gone", async (from, view) => {
    const page = await WorkoutPage({ params: Promise.resolve({ id: "gone" }), searchParams: Promise.resolve({ from }) });
    expect(renderToStaticMarkup(page)).toContain(`href="/app/coach?view=${view}"`);
  });

  it("limits shared editor returns to known profile and Coach sections", async () => {
    expect((await editorBack({ searchParams: Promise.resolve({}) })).href).toBe("/app/settings");
    const back = (profile: string, view: string) => editorBack({ searchParams: Promise.resolve({ profile, view }) });
    expect((await back("details", "chat")).href).toBe("/app/coach?view=chat&profile=details");
    expect((await back("details", "training&other")).href).toBe("/app/settings");
    expect((await back("not-a-section", "results")).href).toBe("/app/settings");
  });

  describe("Coach reading and profile", () => {
    it("DC-K4: the workout page blocks a new booked start but keeps an existing log reachable", async () => {
      const headCoach = { ...walkthrough().accepted!.sessions[0]!, id: mock.owner };
      mock.workout = { id: mock.owner, date: new Date().toISOString().slice(0, 10), title: headCoach.title,
        program: "Head Coach", programId: null, kind: "strength", done: false, href: "", minutes: headCoach.minutes,
        state: "not_started", action: "Start workout", headCoach };
      const page = async () => renderToStaticMarkup(await WorkoutPage({ params: Promise.resolve({ id: mock.owner }),
        searchParams: Promise.resolve({}) }));
      mock.booking = true;
      expect(await page()).toMatch(/button[^>]*disabled[^>]*>Start workout/);
      mock.workout.sessionId = mock.owner;
      mock.workout.action = "Continue workout";
      expect(await page()).toMatch(/button[^>]*>Continue workout/);
      expect(await page()).not.toContain("disabled");
      mock.workout.sessionId = null;
      mock.workout.action = "Start workout";
      mock.booking = false;
      expect(await page()).not.toContain("disabled");
    });

    it("DC-K4: prioritizes untimed and stated commitments, names twins and collapses estimates", () => {
      const snapshot = { version: "a".repeat(64), asOf: "2027-01-01", weeklyLimit: null, allowsDoubles: null,
        absences: [], reserved: [], limits: [], workouts: [
          { key: "c".repeat(64), date: "2027-01-06", sport: "bike", minutes: 50, timeBasis: "estimated" as const },
          { key: "a".repeat(64), date: "2027-01-05", sport: "run", minutes: null, slot: "am" as const },
          { key: "b".repeat(64), date: "2027-01-05", sport: "run", minutes: 35, slot: "pm" as const, timeBasis: "stated" as const },
        ] };
      const html = renderToStaticMarkup(<WorkoutTimes snapshot={snapshot} edit={vi.fn()} />);
      expect(html).toContain('aria-label="Edit Run · 5 Jan 2027 · Morning"');
      expect(html).toContain('aria-label="Edit Run · 5 Jan 2027 · Evening"');
      expect(html.indexOf("Morning")).toBeLessThan(html.indexOf("Evening"));
      expect(html.indexOf("Evening")).toBeLessThan(html.indexOf("<details>"));
      expect(html).toContain("Evening · 35 min");
      expect(html).not.toContain("~35");
      expect(html).toContain("<summary>Estimated workouts (1)</summary>");
      expect(html).not.toContain("2027-01-05");
      expect(html).not.toContain(snapshot.workouts[0]!.key);
      const fallback = { ...snapshot, workouts: snapshot.workouts.map(({ slot: _, ...w }) => w) };
      const twins = renderToStaticMarkup(<WorkoutTimes snapshot={fallback} edit={vi.fn()} />);
      expect(twins).toContain("Run · 5 Jan 2027 · Workout 1");
      expect(twins).toContain("Run · 5 Jan 2027 · Workout 2");
    });

    it("DC-K4: bounds the scoped workout-time editor and disables stale submissions", () => {
      const snapshot = { version: "a".repeat(64), asOf: "2027-01-01", weeklyLimit: null, allowsDoubles: null,
        absences: [], reserved: [], limits: [], workouts: [{ key: "b".repeat(64), date: "2027-01-05", sport: "run", minutes: 35 }] };
      const form = (stale: boolean) => renderToStaticMarkup(<LimitForm edit={{ snapshot, action: "workouts", index: 0 }}
        stale={stale} cancel={vi.fn()} save={vi.fn()} />);
      const input = form(false).match(/<input[^>]*name="minutes"[^>]*>/)![0];
      expect(input).toContain('min="1"');
      expect(input).toContain('max="1440"');
      expect(input).toContain('value="35"');
      expect(form(true)).toMatch(/button[^>]*class="cp-btn primary"[^>]*disabled/);
      expect(form(false)).not.toContain(snapshot.workouts[0]!.key);
    });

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

    it("DC-K4: rechecks the original goal or ordered schedule before reusing an edit on reload", () => {
      const row: EditableGoal = { source: "coach", id: "first", goal: example.goals[0],
        fields: { name: "Lake", date: "2027-09-18", type: "target", kind: "swim", distanceKm: 1.5 } };
      const goals = { version: "old", asOf: example.asOf, pending: false, goals: [row] };
      const updated = { ...goals, version: "new", goals: [{ ...row, id: "other" }, row] };
      expect(sameGoalSource(goals, updated, row)).toBe(true);
      expect(sameGoalSource(goals, updated)).toBe(false);
      expect(sameGoalSource(goals, { ...updated, goals: [{ ...row, fields: { ...row.fields, distanceKm: 2 } }] }, row)).toBe(false);
      const snapshot = { version: "old", asOf: example.asOf, weeklyLimit: 400, allowsDoubles: null, reserved: [], absences: [],
        limits: [{ modality: "swim" as const, maxMinutes: 40 }, { modality: "run" as const, maxMinutes: 35 }] };
      const edit = { snapshot, action: "limits" as const, index: 0 };
      expect(sameLimitSource(edit, { ...snapshot, version: "new", weeklyLimit: 350 })).toBe(true);
      expect(sameLimitSource(edit, { ...snapshot, version: "new", limits: snapshot.limits.toReversed() })).toBe(false);
      expect(sameLimitSource({ snapshot, action: "weeklyLimit" }, { ...snapshot, weeklyLimit: 350 })).toBe(false);
    });

    function fixture(): Live {
      return {
        scope: "test", version: null, revision: "test", sync: false, reviewing: false, canConsult: true,
        athlete: { ...example, live: true, weeklyLimit: 600, fixedMinutes: { bike: 90 },
          external: [{ sport: "run", minutes: 118, days: ["Thu"] }], maxes: [{ exercise: "Press", kg: 85 }],
          bookings: [{ sport: "swim", minutes: 37, date: "2027-02-10", title: "Pool swim", id: mock.owner }] },
        state: { ...walkthrough(), delegated: ["run"], reminders: ["Keep Friday free"],
          messages: [{ role: "athlete", text: "withdrawn note", withdrawn: true }, { role: "athlete", text: "Use trails" }] },
      };
    }
    function section(record: Live, page: "Today" | "Training" | "Coach") {
      return renderToStaticMarkup(<App live={{ ...record, page, disconnected: false, commit: vi.fn(),
        navigate: vi.fn(), Link, CopyWorkout, Header: CoachHeader, openProfile: vi.fn() }} />);
    }

    it("DC-K4: stated independent time is not labelled a guess in the weekly total or booking row", () => {
      const record = fixture();
      record.athlete.history = [];
      record.athlete.external = [];
      record.athlete.fixedMinutes = {};
      record.athlete.bookings = [{ sport: "run", date: record.state.week, minutes: 35,
        title: "Independent workout", timeBasis: "stated" }];
      expect(weeklyView(record.athlete, record.state, record.state.week, [])).toMatchObject({ estimated: false, time: "35 min" });
      expect(section(record, "Training")).toContain("Independent workout");
      expect(section(record, "Training")).not.toContain("~35 min");
      record.athlete.bookings[0]!.timeBasis = "estimated";
      expect(weeklyView(record.athlete, record.state, record.state.week, [])).toMatchObject({ estimated: true, time: "~35 min" });
      expect(section(record, "Training")).toContain("~35 min");
    });

    it("DC-K4: a chat suggestion opens an editable create form, never an update or an automatic save", () => {
      const record = fixture();
      record.state.messages.push({ role: "coach", text: "Review the target.", action: "discuss" });
      const goal = { type: "target", name: "Pier swim", date: "2027-08-12", kind: "swim", target: "One mile" } as const;
      record.suggestedGoal = goal;
      expect(section(record, "Coach")).toMatch(/Pier swim.*Review goal/);
      const save = vi.fn();
      const html = renderToStaticMarkup(<GoalEditor suggestion={goal} today={example.asOf} busy={false}
        query="?view=chat&profile=goals" instruction={vi.fn()} save={save} />);
      expect(html).toContain('value="Pier swim"');
      expect(html).toContain('value="2027-08-12"');
      expect(html).toContain("One mile");
      expect(html).not.toContain("Remove goal");
      expect(save).not.toHaveBeenCalled();
      expect(goalChange({ ...goal, name: "Edited" })).toEqual({ action: "create", fields: { ...goal, name: "Edited" } });
    });

    it("DC-K4: retains a goal offer on focus only for the same idle record", () => {
      const next = fixture();
      const offered = { ...next, suggestedGoal: { type: "target", name: "Lake", kind: "swim", date: "2027-06-01" } as const };
      expect(refreshedRecord(offered, next).suggestedGoal).toEqual(offered.suggestedGoal);
      for (const changed of [{ scope: "other" }, { version: "edited" }, { revision: "different" }, { sync: true }, { reviewing: true }])
        expect(refreshedRecord(offered, { ...next, ...changed }).suggestedGoal).toBeUndefined();
    });

    describe("DC-K4: an interrupted change", () => {
      const unconfirmed = "Couldn’t confirm the change. Check your training record.";
      const [v1, v2] = ["1", "2"].map(n => `00000000-0000-4000-8000-00000000000${n}`);
      const proposed = (): Live => {
        const record = fixture();
        const state = walkthrough();
        // Parsed, as a record read from the server is.
        return liveSnapshot.parse({ ...record, scope: "a".repeat(64), revision: "b".repeat(64), version: v1,
          state: { ...state, pending: state.accepted, accepted: null } });
      };
      const decided = (before: Live, accept: boolean): Live =>
        ({ ...before, version: v2, state: decide(before.state, accept) });
      const dropped = () => Promise.reject(new TypeError("Failed to fetch"));
      const unreadable = () => Promise.resolve(new Response("<html>", { status: 502 }));
      function send(before: Live, post: () => Promise<Response>, readback: Live | "lost",
        command: Command = { kind: "decide", accept: true }) {
        const fetch = vi.fn((_: string, init?: RequestInit) => init?.method === "POST" ? post()
          : readback === "lost" ? dropped() : Promise.resolve(Response.json(readback)));
        vi.stubGlobal("fetch", fetch);
        const read = vi.fn(), readFailed = vi.fn();
        return { fetch, read, readFailed, result: sendChange(before, command, read, readFailed) };
      }
      const posts = (fetch: ReturnType<typeof send>["fetch"]) => fetch.mock.calls.filter(([, init]) => init?.method === "POST");
      afterEach(() => { vi.unstubAllGlobals(); });

      it.each([[true, dropped], [false, dropped], [true, unreadable]] as const)(
        "returns the saved record when it shows that decision (accept: %s)", async (accept, post) => {
          const before = proposed();
          const { fetch, result } = send(before, post, decided(before, accept), { kind: "decide", accept });
          await expect(result).resolves.toMatchObject({ version: v2, state: { pending: null } });
          expect(fetch).toHaveBeenCalledTimes(2);
          expect(posts(fetch)).toHaveLength(1);
          for (const [, init] of fetch.mock.calls) expect(new Headers(init?.headers).get("X-Head-Coach")).toBe("6");
        });

      it("does not take another record for the requested decision", async () => {
        const before = proposed();
        const saved = decided(before, true);
        const [closed] = saved.state.decisions.slice(-1);
        const closing = (change: Partial<typeof closed>) => ({ ...saved,
          state: { ...saved.state, decisions: [...saved.state.decisions.slice(0, -1), { ...closed, ...change }] } });
        for (const readback of [
          before,
          { ...before, version: v2 },
          { ...before, version: v2, state: { ...before.state, pending: null } },
          closing({ week: "2027-03-01" }),
          closing({ proposal: { ...closed.proposal, sessions: closed.proposal.sessions.slice(1) } }),
          decided(before, false),
          { ...saved, scope: "c".repeat(64) },
        ]) {
          const { fetch, read, result } = send(before, dropped, readback);
          await expect(result).rejects.toThrow(new Error(unconfirmed));
          expect(read).toHaveBeenCalledTimes(1);
          expect(posts(fetch)).toHaveLength(1);
        }
      });

      it("asks for a refresh when the record can't be read either", async () => {
        const { fetch, readFailed, result } = send(proposed(), dropped, "lost");
        await expect(result).rejects.toThrow(new Error(unconfirmed));
        expect(readFailed).toHaveBeenCalledWith(expect.any(TypeError),
          "Couldn’t confirm the change. Refresh to check your training record.");
        expect(posts(fetch)).toHaveLength(1);
      });

      it("keeps a refused decision refused, and words other lost changes plainly", async () => {
        const before = proposed();
        const refused = send(before, async () => Response.json({ error: "stale" }, { status: 409 }), decided(before, true));
        await expect(refused.result).rejects.toThrow("Your plan changed. Review the latest schedule before deciding.");
        const failed = send(before, async () => Response.json({ error: "Not saved." }, { status: 500 }), decided(before, true));
        await expect(failed.result).rejects.toThrow("Not saved.");
        const other = send(before, dropped, before, { kind: "remember", index: 0, keep: true });
        await expect(other.result).rejects.toThrow(new Error(unconfirmed));
        expect(posts(other.fetch)).toHaveLength(1);
      });
    });

    it("DC-D5: links a planning blocker to the relevant profile section and keeps discussion open", () => {
      const record = fixture();
      record.state.accepted = null;
      record.state.delegated = [];
      record.athlete.external[0].minutes = null;
      const availability = section(record, "Coach");
      expect(availability).toContain(">Training schedule</button>");
      expect(availability).toContain('aria-label="Message"');
      record.athlete.limitations = ["Restricted movement"];
      const health = section(record, "Training");
      expect(health).toContain('href="/app/recovery/injuries?view=training&amp;profile=details"');
      expect(health).toContain("Discuss with Coach");
      expect(health).not.toContain(">Training schedule</button>");
      record.state.pending = walkthrough().accepted;
      record.state.draft = { week: record.state.week, reason: "A change", available: ["Thu"], stale: true };
      expect(section(record, "Training")).not.toMatch(/>Accept |Request changes|Ask for update/);
      expect(section(record, "Coach")).toContain('aria-label="Message"');
      record.profileDetails = { limitationStatus: "unknown", limitations: [], background: [], equipment: [], swimming: [], preferences: [] };
      expect(section(record, "Training")).toContain("Confirm training limitations");
    });

    it("keeps instructions and reservations separate from notes, workouts and delegated sports", () => {
      const record = fixture();
      const profile = (section: ProfileSection) => renderToStaticMarkup(<CoachRecord section={section} show={vi.fn()}
        query={`?view=chat&profile=${section}`} edit={vi.fn()} record={record} />);
      const html = profile("home") + profile("preferences") + profile("memory") + profile("details");
      expect(html).toContain("10 h");
      expect(html).toMatch(/Run workouts.*Thu/);
      expect(html).toContain("Keep Friday free");
      expect(html).toContain('href="/app/settings/training-maxes?view=chat&amp;profile=details"');
      expect(html).not.toContain("1 h 30 min");
      expect(html).not.toMatch(/1 h 58 min|85 kg|withdrawn note|Use trails|Pool swim|Planned elsewhere/);
      record.state.delegated = [];
      expect(profile("preferences")).toContain("1 h 58 min");
    });

    it("keeps a stale proposal reviewable and declinable, but not approvable", () => {
      const record = fixture();
      record.state.pending = record.state.accepted;
      record.state.accepted = null;
      record.state.draft = { week: record.state.week, available: ["Thu"], reason: "A revised season." };
      const first = section(record, "Training");
      expect(first).toMatch(/Proposed season.*Run consistently.*Review season and first week/);
      expect(first).not.toContain(">Accept ");
      record.state.draft.stale = true;
      const stale = section(record, "Training");
      expect(stale).not.toMatch(/>Accept /);
      expect(stale).toContain("Decline");
      expect(stale).toContain("Ask for update");
      expect(stale).toContain(record.state.pending!.sessions[0].title);
      record.canConsult = false;
      expect(section(record, "Training")).toMatch(/<button [^>]*disabled=""[^>]*>Ask for update/);
    });

    it("keeps the approved day and its workout above a proposal", () => {
      const record = fixture();
      record.athlete.asOf = record.state.week;
      record.state.accepted!.sessions[0].id = mock.owner;
      record.state.pending = structuredClone(record.state.accepted!);
      record.state.pending.sessions[0].minutes = 20;
      record.state.draft = { week: record.state.week, reason: "Shorter Monday.", available: ["Mon"] };
      const html = section(record, "Training");
      expect(html).toMatch(/id="today-heading".*class="proposal"/);
      expect(html).toContain(`/workout/${mock.owner}?from=training`);
    });

    it("names the week it plans once next week is already approved", () => {
      const record = fixture();
      const { state } = record;
      state.archive = [{ week: state.week, plan: state.accepted!, results: [] }];
      record.athlete.asOf = state.week;
      state.week = "2027-02-15";
      const html = section(record, "Training");
      expect(html).toContain("Plan week of 22 Feb");
      expect(html).toContain("Ask about next week");
      expect(html).not.toContain(">Plan next week<");
    });

    it("DC-K4: names each week from the athlete's calendar before, beyond and across a rollover", () => {
      const record = fixture();
      const { state } = record;
      const first = state.week;
      state.accepted!.sessions[0].id = mock.owner;
      const view = (asOf: string) => {
        record.athlete.asOf = asOf;
        const html = section(record, "Training");
        return {
          html,
          next: html.match(/>Next week<\/h2>/g)?.length ?? 0,
          ask: html.match(/>Ask about next week</g)?.length ?? 0,
          other: html.match(/class="other-week"/g)?.length ?? 0,
        };
      };
      // First approval, the day before it starts: no archive, and only one week is next.
      const before = view(addDaysISO(first, -1));
      expect(before).toMatchObject({ next: 1, ask: 1, other: 0 });
      expect(before.html).toContain(`Plan week of ${stamp(addDaysISO(first, 7))}`);
      // Approved two ahead: the nearer weeks stay reachable and the farthest is named by date.
      state.archive = [{ week: first, plan: state.accepted!, results: [] }];
      state.accepted = structuredClone(state.accepted!);
      state.accepted.sessions.forEach(item => { delete item.id; });
      state.week = addDaysISO(first, 14);
      state.archive.push({ week: addDaysISO(first, 7), plan: structuredClone(state.accepted), results: [] });
      const further = view(addDaysISO(first, -1));
      expect(further).toMatchObject({ next: 0, ask: 1, other: 2 });
      expect(further.html).toContain(`Week of ${stamp(state.week)}</h2>`);
      expect(further.html).toContain(`Plan week of ${stamp(addDaysISO(first, 21))}`);
      expect(further.html).toContain(`/workout/${mock.owner}?from=training`);
      // The same record once the calendar moves on: this week stays listed beside the one being shown.
      expect(view(addDaysISO(first, 7))).toMatchObject({ next: 1, ask: 1, other: 1 });
      const arrived = view(state.week);
      expect(arrived).toMatchObject({ next: 1, ask: 1, other: 0 });
      expect(arrived.html).toMatch(/>This week<\/h2>/);
    });

    it("passes the originating Coach tab into an available workout", () => {
      const record = fixture();
      record.athlete.asOf = record.state.week;
      record.state.accepted!.sessions[0].id = mock.owner;
      expect(section(record, "Training")).toContain(`/workout/${mock.owner}?from=training`);
      expect(section(record, "Today")).toContain(`/workout/${mock.owner}?from=coach`);
    });

    it("DC-K4: shows a dated native swim once even before approval, without adding outside running minutes", () => {
      const record = fixture();
      record.state.pending = record.state.accepted;
      record.state.accepted = null;
      const html = section(record, "Training");
      expect(html.match(/Pool swim/g)).toHaveLength(1);
      expect(html).toContain(`href="/app/swim/${mock.owner}?from=coach"`);
      expect(html).toContain("~37 min");
      expect(html).toContain("3 h 57 min"); // 195 prescribed + 37 swim + 5 remaining ride reservation.
      expect(html).not.toMatch(/Booked|elsewhere|1 h 58 min/);
      expect(section(record, "Today")).not.toContain('class="outcome"');
      record.state.accepted = { ...record.state.pending!, sessions: [
        ...record.state.pending!.sessions,
        { ...record.state.pending!.sessions[0], day: "Wed", sport: "swim", title: "Replaced swim", minutes: 25 },
      ] };
      record.state.pending = null;
      const approved = section(record, "Training");
      expect(approved).not.toContain("Replaced swim");
      expect(approved).toContain("3 h 57 min");
      record.state.accepted = null;
      expect(section(record, "Training").match(/Pool swim/g)).toHaveLength(1);
    });

    it("DC-K4: the same weekly projection counts an issued swim and a separate log in all three views", () => {
      const record = fixture();
      const { athlete, state } = record;
      const date = "2027-02-09";
      athlete.asOf = "2027-02-10";
      athlete.external = [];
      delete athlete.fixedMinutes;
      athlete.history = [{ sport: "swim", date, minutes: 32, metres: 1300, refs: ["pool"] },
        { sport: "swim", date, minutes: 20, metres: 800, refs: ["extra"] }];
      athlete.bookings = [{ sport: "swim", date: "2027-02-12", minutes: 40, title: "Friday swim" }];
      record.nativeSwims = [{ sport: "swim", date, title: "Tuesday swim", minutes: 40, id: mock.owner, status: "completed", ref: "pool" }];
      state.accepted!.sessions = state.accepted!.sessions.filter(s => s.day === "Thu");
      state.pending = structuredClone(state.accepted!);
      for (const page of ["Coach", "Training", "Today"] as const) expect(section(record, page)).toContain("~2 h 2 min");
      const progress = section(record, "Today");
      expect(progress).toMatch(/1 of 3 planned workouts completed.*800 m.*Tuesday swim.*32 min logged/);
      expect(progress).toContain("1300 m");
      expect(progress).toContain(`href="/app/swim/${mock.owner}?from=progress"`);
      expect(section(record, "Coach")).toContain("3 planned + 1 other logged");
    });

    it("shows the logged result, not the planned size, on today's card", () => {
      const record = fixture();
      const date = record.state.week;
      record.athlete.asOf = date;
      record.athlete.bookings = [];
      record.athlete.history = [];
      const session = record.state.accepted!.sessions[0];
      Object.assign(session, { id: mock.owner, day: "Mon", minutes: 45, sport: "run" });
      delete session.lifts;
      record.state.accepted!.sessions = [session];
      const size = () => section(record, "Training").match(/<p class="today-size">(.*?)<\/p>/)![1];
      expect(size()).toBe("45 min");
      record.state.links = [{ sessionId: mock.owner, refs: ["source"] }];
      const log: Live["athlete"]["history"][number] = { date, sport: "run", minutes: 28, refs: ["source"] };
      record.athlete.history = [log];
      expect(size()).toBe("Logged · 28 min");
      log.mayBeSetSpan = true;
      expect(size()).toBe("Logged · ~28 min");
      log.minutes = null;
      expect(size()).toBe("Logged · untimed");
      record.state.links = [];
      record.athlete.history = [];
      record.state.skips = [{ sessionId: mock.owner, reason: "Travel" }];
      expect(size()).toBe("Skipped");

      record.state.skips = [];
      record.state.accepted!.sessions = [];
      record.athlete.history = [{ date, sport: "swim", minutes: 32, refs: ["pool"] }];
      record.nativeSwims = [{ sport: "swim", date, title: "Pool swim", minutes: 40, id: mock.owner, status: "completed", ref: "pool" }];
      expect(size()).toBe("Logged · 32 min");
      record.nativeSwims[0].status = "skipped";
      record.athlete.history = [];
      expect(size()).toBe("Skipped");
      record.nativeSwims[0].status = "scheduled";
      expect(size()).toBe("~40 min");
    });

    it("uses only confirmed results for approved workouts, including an earlier approval and a stale match", () => {
      const record = fixture();
      const plan = record.state.accepted!;
      const past: Journal["archive"][number] = { week: "2027-02-01", plan: structuredClone(plan), results: [] };
      past.plan.sessions[0].id = mock.owner;
      past.plan.sessions[1].id = "skip";
      record.state.archive.push(past);
      record.state.skips = [{ sessionId: "skip", reason: "Travel" }];
      record.state.links = [{ sessionId: mock.owner, refs: ["source"], feedback: "Felt easy" }];
      record.athlete.history = [{ date: past.week, sport: "run", minutes: 32, refs: ["source"] },
        { date: past.week, sport: "bike", minutes: 120 }];
      const html = section(record, "Today");
      expect(html).toContain("1 of 4 planned workouts completed");
      expect(html).toContain("32 min logged");
      expect(html).toContain("1 skipped");
      expect(html).toContain("2 not logged");
      expect(html).toMatch(/class="other-logs".*· 1<\/summary>.*Ride.*2 h/);
      expect(html).toContain("Felt easy");
      expect(html).toContain(`id="workout-${mock.owner}"`);
      expect(html).not.toContain("152 min logged");
      record.athlete.history[1].refs = ["source"];
      const stale = section(record, "Today");
      expect(stale).toContain("0 of 4 planned workouts completed");
      expect(stale).not.toContain("<b>32 min logged</b>");
      expect(stale).toContain("2 h 32 min logged");
      expect(stale).toMatch(/Check the linked workout.*Felt easy/);
    });

    it("shows a shared comparison once and keeps the goal-specific pace gap with its goal", () => {
      const record = fixture();
      record.athlete.goals = [
        { title: "Coastal", sport: "triathlon", date: "2027-05-02" },
        { title: "Hills", sport: "run", date: "2027-05-09", eventRecord: { targetDistanceKm: 5, paceSecPerKm: 300 } },
      ];
      record.athlete.history = [
        { sport: "run", date: "2027-01-20", minutes: 27, metres: 5000, effort: 5 },
        { sport: "run", date: "2027-02-05", minutes: 26, metres: 5000, effort: 5 },
      ];
      const html = section(record, "Today");
      expect(html.match(/27:00/g)).toHaveLength(1);
      expect(html).toMatch(/Coastal.*Event 2 May 2027.*<dt>Swim.*<dt>Ride.*id="practice-0-run".*<dt>Run.*<details>.*27:00.*<\/article>/);
      expect(html).toMatch(/Hills.*Event 9 May 2027.*href="#practice-0-run".*5:12\/km.*12 s\/km/);
    });

    it("DC-K4: a proposal that removes the open workout can be declined, not accepted", () => {
      const record = fixture();
      const open = record.state.accepted!.sessions[3]!;
      for (const session of record.state.accepted!.sessions) session.id = crypto.randomUUID();
      record.state.pending = structuredClone(record.state.accepted);
      record.state.pending!.sessions.splice(3, 1);
      record.state.draft = { week: record.state.week, reason: "Less work", available: record.state.available };
      record.activeWorkouts = record.startedWorkouts = [open.id!];
      const html = section(record, "Training");
      expect(html).toContain(`${open.title} is in progress.`);
      expect(html).toContain(`href="/app/coach/workout/${open.id}?from=training"`);
      expect(html).toContain(">Decline</button>");
      expect(html).not.toMatch(/>Accept[^<]*<\/button>/);
      expect(html).not.toContain(`aria-label="Change workout: ${open.title}`);
    });

    it("DC-K4: Progress resumes an open workout where an unstarted one can be skipped", () => {
      const record = fixture();
      for (const session of record.state.accepted!.sessions) session.id = crypto.randomUUID();
      const [unstarted, open] = record.state.accepted!.sessions;
      record.athlete.asOf = "2027-02-14";
      record.activeWorkouts = record.startedWorkouts = [open!.id!];
      const html = section(record, "Today");
      const row = (id: string) => html.slice(html.indexOf(`id="workout-${id}"`)).split('<details class="outcome"')[0]!;
      expect(row(open!.id!)).toContain(`href="/app/sessions/${open!.id}?from=coach">Resume workout</a>`);
      expect(row(open!.id!)).not.toContain("Mark as skipped");
      expect(row(unstarted!.id!)).toContain("Mark as skipped");
      expect(row(unstarted!.id!)).not.toContain("Resume workout");
    });

    it("DC-K4: offers a change only for editable work in the displayed week, including a next-week proposal", () => {
      const record = fixture();
      record.version = crypto.randomUUID();
      const sessions = record.state.accepted!.sessions;
      for (const session of sessions) session.id = crypto.randomUUID();
      const changes = () => section(record, "Training").match(/aria-label="Change workout: [^"]+"/g) ?? [];
      expect(changes()).toHaveLength(4);
      expect(changes()[2]).toContain("Easy run · Thu 11 Feb 2027");
      record.athlete.asOf = "2027-02-09";
      record.state.skips = [{ sessionId: sessions[1]!.id!, reason: "Away" }];
      record.state.links = [{ sessionId: sessions[2]!.id!, refs: ["a".repeat(64)] }];
      expect(workoutTargets(record).map(w => w.date)).toEqual(["2027-02-13"]);
      expect(changes()).toHaveLength(1);
      record.startedWorkouts = [sessions[3]!.id!];
      expect(changes()).toHaveLength(0);
      record.startedWorkouts = [];
      record.state.pending = structuredClone(record.state.accepted);
      for (const session of record.state.pending!.sessions) session.id = crypto.randomUUID();
      record.state.draft = { week: "2027-02-15", reason: "New week", available: record.state.available };
      record.state.delegated = [];
      // This week's remaining ride stays editable beside next week's proposal.
      expect(workoutTargets(record).map(w => w.date)).toEqual(["2027-02-16", "2027-02-20", "2027-02-13"]);
      expect(changes()).toHaveLength(3);
      record.athlete.limitations = ["Pause training"];
      expect(changes()).toHaveLength(0);
      record.athlete.limitations = [];
      record.state.draft.stale = true;
      expect(changes()).toHaveLength(1);
    });

    it("DC-K4: only a lease rotation allows retry after refusal; an answer may change the conversation, not the plan", () => {
      const before = fixture();
      before.version = crypto.randomUUID();
      const selected = before.state.accepted!.sessions[2]!;
      selected.id = crypto.randomUUID();
      const target = workoutTargets(before)[0]!;
      const after = { ...structuredClone(before), version: crypto.randomUUID() };
      expect(canRetryWorkout(before, before, target)).toBe(false);
      expect(canRetryWorkout(before, after, target)).toBe(true);
      expect(canRetryWorkout(before, after, { ...target, date: "2027-02-18" })).toBe(false);
      after.state.messages.push({ role: "coach", text: "Which day?" });
      expect(canRetryWorkout(before, after, target)).toBe(false);
      expect(sameWorkoutContext(before, after)).toBe(true);
      const replaced = structuredClone(after);
      replaced.state.messages[0]!.text = "Edited history";
      expect(sameWorkoutContext(before, replaced)).toBe(false);
      for (const patch of [{ scope: "other" }, { revision: "changed" }, { startedWorkouts: [selected.id] },
        { reviewing: true }, { sync: true }, { canConsult: false }, { athlete: { ...before.athlete, weeklyLimit: 15 } }]) {
        expect(sameWorkoutContext(before, { ...after, ...patch })).toBe(false);
      }
      after.state.accepted!.sessions[2]!.steps[0] = "New instruction";
      expect(sameWorkoutContext(before, after)).toBe(false);
    });

    it("DC-K4: carries the entire request and answer into an editable draft only for the same clarification", () => {
      const before = fixture();
      before.version = crypto.randomUUID();
      before.state.question = { text: "How long?", action: "discuss", week: before.state.week };
      const after = { ...structuredClone(before), version: crypto.randomUUID() };
      delete after.state.question;
      const original = "Make it shorter.";
      const answer = "Fifteen minutes. ".repeat(94).trim();
      after.state.answers.push({ ...before.state.question, answer });
      expect(clarifiedWorkoutText(before, after, original)).toBe(`${original}\n${answer}`);
      expect(clarifiedWorkoutText(before, { ...after, revision: "other" }, original)).toBeUndefined();
      after.state.answers[0]!.text = "Which day?";
      expect(clarifiedWorkoutText(before, after, original)).toBeUndefined();
    });

    it("shows the selected proposal’s duration and timed step changes separately from the approved week", () => {
      const { state } = fixture();
      const old = state.accepted!.sessions[2]!;
      const replacement = { ...old, minutes: 15, stepMinutes: [5, 5, 5] };
      const html = renderToStaticMarkup(<RevisedWorkout revision={{ old, replacement, week: state.week }} />);
      expect(html).toMatch(/Easy run · Thu 11 Feb · 30 → 15 min.*Step 2.*5:00–25:00.*5:00–10:00/);
      expect(html.match(/Thu 11 Feb/g)).toHaveLength(1);
    });

    it("puts a moved workout and its proposed time beside the reply, not inside the composer", () => {
      const record = fixture();
      const next = structuredClone(record.state.accepted!);
      Object.assign(next.sessions[2], { day: "Fri", minutes: 20 });
      record.state.pending = next;
      record.state.draft = { week: record.state.week, reason: "Keep the ride easy.", available: ["Fri"] };
      record.state.messages.push({ role: "coach", week: record.state.week, action: "adjust", text: record.state.draft.reason });
      const html = section(record, "Coach");
      expect(html).toMatch(/Keep the ride easy.*Easy run · Thu 11 Feb → Fri 12 Feb · 30 → 20 min.*Week total .*→.*Review changes.*class="composer/);
      expect(html.slice(html.indexOf('class="composer'))).not.toMatch(/Request changes|Available days/);
      // The editor's own move line is not repeated beside the dated card.
      const line = moveLine(record.state.week, next.sessions[2].title, "Thu", "Fri");
      record.state.draft.reason += `\n${line}`;
      record.state.messages.at(-1)!.text = record.state.draft.reason;
      const moved = section(record, "Coach");
      expect(moved).toContain("Keep the ride easy.");
      expect(moved).not.toContain(line);
      record.state.messages.push({ role: "coach", action: "discuss", text: "Anything else?" });
      expect(section(record, "Coach")).toContain(line);
    });

    it("offers the due review for a dated schedule conflict, alone or with a goal conflict, once on My plan", () => {
      const record = fixture();
      record.athlete.asOf = "2027-02-08";
      record.state.approvedGoals = record.athlete.goals;
      record.athlete.absences = [{ from: "2027-02-11", until: "2027-02-11" }];
      const simple = section(record, "Training");
      expect(simple).toMatch(/Thu 11 Feb conflicts with your schedule\.<\/span><button[^>]*>Review training<\/button>/);
      expect(simple.match(/conflicts with your schedule/g)).toHaveLength(1);
      expect(simple).not.toContain(">Request changes<");
      record.athlete.goals = [...record.athlete.goals, { ...record.athlete.goals[0]!, title: "Lake swim", sport: "swim" }];
      const both = section(record, "Training");
      expect(both).toMatch(/Your goals have changed[^<]*11 Feb conflicts with your schedule\.<\/span><button/);
      expect(both.match(/>Review training</g)).toHaveLength(1);
      record.canConsult = false;
      expect(section(record, "Training")).toContain("11 Feb conflicts with your schedule");
      expect(section(record, "Training")).not.toContain(">Review training<");
      // A week that has passed isn't repaired by reviewing a later one.
      record.canConsult = true;
      record.athlete.goals = record.state.approvedGoals!;
      record.athlete.asOf = "2027-02-15";
      expect(section(record, "Training")).not.toContain("conflicts with your schedule");
    });

    it("offers the due review with a goal conflict on My plan instead of asking for the change again", () => {
      const record = fixture();
      record.athlete.asOf = record.state.week;
      record.state.approvedGoals = record.athlete.goals;
      expect(section(record, "Training")).toContain(">Request changes<");
      record.athlete.goals = [...record.athlete.goals, { ...record.athlete.goals[0]!, title: "Lake swim", sport: "swim" }];
      const html = section(record, "Training");
      expect(html).toMatch(/Your goals have changed.*>Review training<\/button>/);
      expect(html).not.toContain(">Request changes<");
      record.canConsult = false;
      expect(section(record, "Training")).toContain("Your goals have changed");
      expect(section(record, "Training")).not.toContain(">Review training<");
    });

    it("shows dated practice per triathlon leg without counting a scheduled swim or guessing durations", () => {
      const record = fixture();
      record.athlete.goals = [{ title: "Coastal triathlon", sport: "triathlon", date: "2027-05-02" }];
      record.athlete.history = [
        { sport: "run", date: "2027-02-04", minutes: 37, metres: 7500, effort: 5 },
        { sport: "run", date: "2027-02-05", minutes: 45, metres: 6800, effort: 7 },
        { sport: "bike", date: "2027-02-06", minutes: 120, mayBeSetSpan: true },
        { sport: "bike", date: "2027-02-07", minutes: 67, unverifiedLogRpe: 9 },
        { sport: "bike", date: "2027-01-31", minutes: 50 },
        { sport: "swim", date: "2026-08-01", minutes: 20, metres: 600 },
        { sport: "swim", date: "2027-02-09", minutes: 30, metres: 1000 },
      ];
      const html = section(record, "Today");
      const goal = html.slice(html.indexOf("goal-trends"), html.indexOf("</section>"));
      expect(goal).toMatch(/<dt>Swim.*<dt>Ride.*1 h 7 min.*7 Feb 2027.*<dt>Run.*6\.8 km.*Effort 7\/10.*5 Feb 2027/);
      expect(goal).not.toMatch(/Effort 9|600 m|1000 m|1 km|7\.5 km|Skipped/);
      expect(html).not.toContain("<table>");
      record.athlete.goals = [];
      expect(section(record, "Today")).toMatch(/<details open=""><summary>[^<]*<\/summary><table>/);
    });

    it("exposes old and proposed phase dates before accepting a season revision", () => {
      const record = fixture();
      const before = record.state.accepted!;
      const after = structuredClone(before);
      after.phases[0].through = "2027-02-28";
      after.phases[1].focus = "Build speed";
      record.state.pending = after;
      expect(section(record, "Training")).toMatch(/Proposed season.*Review season/);
      const diff = renderToStaticMarkup(<PhaseChanges before={before} after={after} />);
      expect(diff).toMatch(/7 Mar 2027.*→.*28 Feb 2027.*Prepare for the 10 km.*→.*Build speed/);
      expect(diff).not.toContain(before.phases[2].focus);
    });

    it("DC-K4: season review includes the dated week and visible workout diff, opening new schedules in full", () => {
      const { athlete, state } = fixture();
      const before = state.accepted!.sessions;
      const after = structuredClone(before);
      after[2].day = "Fri";
      const summary = weeklyView(athlete, state, state.week, after);
      const render = (changes?: ReturnType<typeof changedSessions>) => renderToStaticMarkup(
        <WeekReview week={state.week} changes={changes} summary={summary} reason="Leave time before the ride.">Schedule</WeekReview>);
      const moved = render(changedSessions(before, after));
      expect(moved).toMatch(/8–14 Feb 2027.*5 planned.*Leave time before the ride.*Thu 11 Feb.*→.*Fri 12 Feb.*<details>/);
      after[2].steps[0] = "Start with a walk.";
      const revised = render(changedSessions(before, after));
      expect(revised.indexOf("Start with a walk.")).toBeGreaterThan(0);
      expect(revised.indexOf("Start with a walk.")).toBeLessThan(revised.indexOf("<details>"));
      expect(render(changedSessions(before, before))).not.toContain("<table");
      expect(render()).toContain("Schedule</section>");
      expect(render()).not.toContain("<details");
    });

    it("keeps new phase dates, sport doses and rationale together before the decision", () => {
      const { athlete, state } = fixture();
      const plan = state.accepted!;
      const timeline = <Season plan={plan} athlete={athlete} preview={state} review />;
      const first = renderToStaticMarkup(timeline);
      const added = renderToStaticMarkup(<PhaseChanges before={{ ...plan, phases: plan.phases.slice(1) }} after={plan} timeline={timeline} />);
      expect(added).toMatch(/New phase.*→.*Run consistently/);
      for (const html of [first, added]) {
        expect(html).toMatch(/Run consistently.*7 Mar 2027.*Run 2× · 1 h 10 min.*Strength 1× · 40 min.*<\/summary>/);
        expect(html.match(/Keep the two running days/g)).toHaveLength(1);
        expect(html).not.toContain('class="review-timeline"');
      }
      for (const phase of plan.phases) phase.outlook = structuredClone(plan.phases[0].outlook);
      expect(renderToStaticMarkup(timeline).match(/class="phase-volume"/g)).toHaveLength(1);
      plan.phases[1].outlook!.sports[0].minutes = 85;
      expect(renderToStaticMarkup(timeline)).toMatch(/1 h 10 min.*Prepare for the 10 km.*Run 2× · 1 h 25 min.*Build riding endurance.*1 h 10 min/);
    });

    it("states an identical change to every phase once, and each one when they differ", () => {
      const before = walkthrough().accepted!;
      const after = structuredClone(before);
      for (const phase of [...before.phases, ...after.phases]) phase.outlook = structuredClone(before.phases[0].outlook);
      const shorten = () => {
        for (const phase of after.phases) phase.outlook!.sports[0].minutes = 65;
        return renderToStaticMarkup(<PhaseChanges before={before} after={after} />);
      };
      const once = shorten();
      expect(once).toContain(`All ${after.phases.length} phases`);
      expect(once.match(/1 h 5 min/g)).toHaveLength(1);
      after.phases[1].outlook!.checkpoint = "Only this phase.";
      const each = renderToStaticMarkup(<PhaseChanges before={before} after={after} />);
      expect(each).not.toMatch(/All \d+ phases/);
      expect(each.match(/1 h 5 min/g)).toHaveLength(after.phases.length);
      after.phases[1].outlook!.checkpoint = before.phases[1].outlook!.checkpoint;
      after.phases[0].through = "2027-02-28";
      expect(shorten()).not.toMatch(/All \d+ phases/);
    });

    it("shows the actual weekly change even when phase dates and names stay the same", () => {
      const before = walkthrough().accepted!;
      const after = structuredClone(before);
      const run = after.phases[0].outlook!.sports[0];
      run.minutes = 85;
      run.longestMinutes = 50;
      const diff = renderToStaticMarkup(<PhaseChanges before={before} after={after} />);
      expect(diff.match(/Run consistently/g)).toHaveLength(1);
      expect(diff).toMatch(/1 h 10 min.*→.*1 h 25 min.*40 min.*→.*50 min/);
      expect(diff).not.toContain("<details");
    });

    it("compares the proposal with its approval, not a declined alternative or the previous log", () => {
      const record = fixture();
      const before = record.state.accepted!;
      record.state.pending = { ...before, sessions: before.sessions.slice(1) };
      record.state.draft = { week: record.state.week, reason: "Leave Monday open.", available: ["Thu"] };
      record.state.decisions.push({ week: record.state.week, outcome: "declined", proposal: { ...before, sessions: [] } });
      const html = section(record, "Training");
      // The approved week and the proposal are totalled the way the week heading is, swims included.
      expect(html).toContain("Week total ~3 h 57 min → ~3 h 17 min");
      expect(html).toContain("Remove Steady intervals · Mon 8 Feb");
      expect(html).toContain("Mon 8 Feb · Steady intervals · 40 min");
      expect(html).toMatch(/class="focus".*Leave Monday open.*class="row"/);
    });

    it("exposes an unchanged-length workout's old and revised loads, cues and caveats in the comparison", () => {
      const record = fixture();
      const before = record.state.accepted!;
      const lift = before.sessions[1];
      const maxes = [{ exercise: "Front squat", kg: 100, loadable: true as const }];
      lift.lifts = prescribeLifts(maxes, ["Front squat"], { week: 1, recovery: false });
      lift.purpose = "Hold form.";
      lift.steps = ["Stop if it hurts."];
      const next = structuredClone(before);
      next.sessions[1].lifts = prescribeLifts(maxes, ["Front squat"], { week: 1, recovery: true });
      next.sessions[1].purpose = "Leave more in reserve.";
      next.sessions[1].steps = ["Keep full control."];
      record.state.pending = next;
      const html = section(record, "Training");
      const changes = html.slice(html.indexOf('class="changes"'), html.indexOf('class="review-summary"'));
      expect(changes.slice(0, changes.indexOf("<details"))).toMatch(/Front squat.*75 kg.*→.*65 kg.*Stop if it hurts.*→.*Keep full control/);
      expect(changes).toMatch(/Hold form.*75 kg.*Stop if it hurts.*Leave more in reserve.*65 kg.*Keep full control/);
      expect(changes.match(/<details open=""/g)).toHaveLength(2);
    });

    it.each(["timing", "intensity", "purpose", "mixed", "lift"] as const)("DC-K4: moving a workout does not hide %s changes", kind => {
      const record = fixture();
      const { state, athlete } = record;
      const before = state.accepted!;
      const plan = structuredClone(before);
      state.pending = plan;
      const run = plan.sessions[2];
      run.day = "Fri";
      if (kind === "timing" || kind === "mixed") {
        run.minutes = 20;
        run.stepMinutes = [5, 10, 5];
      }
      if (kind === "intensity" || kind === "mixed") run.steps[1] = "Run at threshold effort.";
      if (kind === "purpose" || kind === "mixed") run.purpose = "Practise sustained effort.";
      if (kind === "lift") {
        const maxes = [{ exercise: "Front squat", kg: 100, loadable: true as const }];
        before.sessions[1].lifts = prescribeLifts(maxes, ["Front squat"], { week: 1, recovery: false });
        plan.sessions[1].lifts = prescribeLifts(maxes, ["Front squat"], { week: 1, recovery: true });
        plan.sessions[1].day = "Wed";
        plan.sessions[1].steps[1] = "Keep three reps in reserve.";
      }
      const changes = changedSessions(before.sessions, plan.sessions);
      const initial = section(record, "Training");
      expect(initial).toContain('aria-expanded="false" aria-controls="prescription-details"');
      expect(initial).not.toContain(">Accept changes");
      const weekly = renderToStaticMarkup(<PlanChanges state={state} plan={plan} week={state.week} changes={changes}
        review={{ expanded: true, toggle: vi.fn() }} />);
      const combined = renderToStaticMarkup(<WeekReview week={state.week} changes={changes}
        summary={weeklyView(athlete, state, state.week, plan.sessions)}>Full schedule</WeekReview>);
      const table = (html: string) => html.slice(html.indexOf("<table"), html.indexOf("</table>"));
      const diff = table(weekly);
      expect(diff).toBe(table(combined));
      expect(diff).toMatch(/Thu 11 Feb.*→.*Fri 12 Feb/);
      if (kind === "timing" || kind === "mixed") expect(diff).toMatch(/30 → 20 min.*5:00–25:00.*→.*5:00–15:00/);
      if (kind === "intensity" || kind === "mixed") expect(diff).toMatch(/Conversational pace.*→.*threshold effort/);
      if (kind === "purpose" || kind === "mixed") expect(diff).toMatch(/Check how your legs feel.*→.*sustained effort/);
      if (kind === "lift") expect(diff).toMatch(/Tue 9 Feb.*→.*Wed 10 Feb.*75 kg.*→.*65 kg.*→.*three reps in reserve/);
    });

    it("DC-K4: every changed workout is covered by a pair or a fully visible addition or removal in both reviews", () => {
      const record = fixture();
      const { state, athlete } = record;
      const plan = state.accepted!;
      const run = (day: Session["day"], title = "Easy run"): Session => ({
        day, title, sport: "run", purpose: `Purpose ${day}`, steps: [`Warm-up ${day}`, `Main ${day}`], stepMinutes: [5, 20], minutes: 25,
      });
      const lift = (day: Session["day"]): Session => ({
        day, title: "Lifting", sport: "strength", purpose: `Purpose ${day}`, steps: [`Cues ${day}`], minutes: 40,
        lifts: prescribeLifts([{ exercise: "Back squat", kg: 100, loadable: true }], ["Back squat"], { week: 1, recovery: false }),
      });
      const original = [run("Mon"), run("Thu")];
      const proposed = [run("Tue"), run("Fri")];
      const held = { ...plan.sessions[3], purpose: "Unchanged ride" };
      const cases: [Session[], Session[], number][] = [
        [original, proposed, 0],
        [original, [run("Tue", "Hill run"), run("Fri", "Speed work")], 0],
        [[], [...proposed, lift("Sun")], 0],
        [[...original, lift("Sat")], [], 0],
        [[...original, lift("Wed")], [...proposed, lift("Sun")], 1],
        [[run("Mon")], [run("Tue", "Easy intervals")], 1],
      ];
      for (const [removed, added, pairCount] of cases) for (const reverse of [false, true]) {
        const before = [held, ...removed];
        const after = [...added, held];
        if (reverse) { before.reverse(); after.reverse(); }
        plan.sessions = before;
        state.pending = { ...plan, sessions: after };
        const changes = changedSessions(before, after);
        expect(changes.pairs.size).toBe(pairCount);
        expect(needsExpandedReview(changes)).toBe(true);
        expect(section(record, "Training")).not.toContain(">Accept changes");
        const weekly = renderToStaticMarkup(<PlanChanges state={state} plan={state.pending} week={state.week} changes={changes}
          review={{ expanded: true, toggle: vi.fn() }} />);
        const combined = renderToStaticMarkup(<WeekReview week={state.week} changes={changes}
          summary={weeklyView(athlete, state, state.week, after)}>Full schedule</WeekReview>);
        if (!pairCount) expect(weekly).not.toContain("Compare workouts");
        if (pairCount && changes.hasUnpaired) {
          for (const html of [weekly, combined])
            expect(html).toMatch(/<tbody><tr><th scope="rowgroup"[^>]*>Lifting · Wed 10 Feb → Sun 14 Feb.*Cues Wed.*Cues Sun.*<\/tbody>/);
        }
        for (const html of [weekly, combined]) {
          // A removed workout is named, dated and timed in view; what it held is one tap away.
          const shown = html.replace(/<details><summary>([^<]*)<\/summary>.*?<\/details>/g, "$1");
          const visible = shown.split("<details", 1)[0];
          expect(visible).not.toContain(held.purpose);
          if (!pairCount) expect(visible).not.toContain("→");
          const gone = new Set<Session>(changes.unpaired.removed);
          for (const work of [...removed, ...added].filter(work => !gone.has(work))) {
            expect(visible.split(work.purpose)).toHaveLength(2);
            for (const step of work.steps) expect(visible.split(step)).toHaveLength(2);
          }
          for (const [label, list] of [["Removed", changes.unpaired.removed], ["Added", changes.unpaired.added]] as const) {
            if (!list.length) continue;
            const from = (text: string) => text.slice(text.indexOf(`>${label}</strong>`)).split("</section>")[0];
            for (const work of list) {
              expect(from(visible)).toMatch(new RegExp(`${work.day} \\d+ Feb · ${work.title} · \\d+ min`));
              const behind = from(label === "Removed" ? html : visible);
              for (const text of [work.purpose, ...work.steps]) expect(behind.split(text)).toHaveLength(2);
              if (work.lifts) expect(behind).toMatch(/Back squat.*75 kg.*75% of 100 kg/);
              else expect(behind).toContain(`5:00–25:00 · Main ${work.day}`);
            }
          }
        }
      }
      expect(needsExpandedReview(changedSessions([original[0]], [{ ...original[0], day: "Tue" }]))).toBe(false);
    });

    it("associates each changed step with its proposed workout in both reviews", () => {
      const { state, athlete } = fixture();
      const before = state.accepted!;
      const plan = structuredClone(before);
      state.pending = plan;
      plan.sessions[0].steps[1] = "Shorter repeats";
      plan.sessions[2].steps[1] = "Longer rests";
      plan.sessions[2].day = "Fri";
      const changes = changedSessions(before.sessions, plan.sessions);
      const weekly = renderToStaticMarkup(<PlanChanges state={state} plan={plan} week={state.week} changes={changes}
        review={{ expanded: true, toggle: vi.fn() }} />);
      const combined = renderToStaticMarkup(<WeekReview week={state.week} changes={changes}
        summary={weeklyView(athlete, state, state.week, plan.sessions)}>Full schedule</WeekReview>);
      for (const html of [weekly, combined]) {
        const groups = html.match(/<tbody>.*?<\/tbody>/g);
        expect(groups).toHaveLength(2);
        expect(groups?.[0]).toMatch(/scope="rowgroup"[^>]*>Steady intervals · Mon 8 Feb.*Step 2.*Shorter repeats/);
        expect(groups?.[1]).toMatch(/scope="rowgroup"[^>]*>Easy run · Thu 11 Feb → Fri 12 Feb.*Step 2.*Longer rests/);
      }
    });

    it("shows instruction-only interval edits before weekly approval without expanding the workout", () => {
      const record = fixture();
      record.state.pending = structuredClone(record.state.accepted!);
      record.state.pending.sessions[0].steps[1] = "Two easy intervals with a walk between them.";
      const html = section(record, "Training");
      const comparison = html.slice(html.indexOf('class="changes"'), html.indexOf("<details"));
      expect(comparison).toMatch(/3 rounds.*→.*Two easy intervals/);
      expect(html.indexOf("Two easy intervals")).toBeLessThan(html.indexOf("Accept changes"));
    });
  });
});
