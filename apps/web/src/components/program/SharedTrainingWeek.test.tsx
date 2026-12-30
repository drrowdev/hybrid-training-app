import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ScheduleSnapshot } from "@/lib/schedule/storage";
import type { ThisWeekRailProps } from "@/components/plan/ThisWeekRail";
import { SharedTrainingWeek } from "./SharedTrainingWeek";
import { TrainingWeek } from "./TrainingWeek";
import type { StandaloneSwimState } from "@/lib/swim/standalone-state";

const mocks = vi.hoisted(() => ({
  journal: vi.fn(),
  workouts: vi.fn(),
  load: vi.fn<() => Promise<ScheduleSnapshot | null>>(),
  active: vi.fn(async () => [{ id: "block-a", programId: "authored", archetype: null, notes: "Strength" }]),
  swim: vi.fn<() => Promise<Map<string, StandaloneSwimState>>>(async () => new Map()),
  watch: vi.fn<(client: unknown, userId: string, input: { today: string; timeZone: string }) => Promise<unknown[]>>(async () => []),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({})), getAuthUser: vi.fn(async () => ({ data: { user: { id: "owner" } } })),
}));
vi.mock("@/lib/today/week-watch", () => ({ loadWeekWatch: mocks.watch }));
vi.mock("@/lib/coach/planner-gate", () => ({ selectedJournal: mocks.journal }));
vi.mock("@/lib/coach/head-coach-workouts", () => ({ headWorkouts: mocks.workouts }));
vi.mock("@/lib/swim/standalone-state", () => ({ loadStandaloneSwimStates: mocks.swim }));
vi.mock("@/lib/schedule/storage", () => ({ loadRequestTrainingSchedule: mocks.load }));
vi.mock("@/lib/planner/queries", () => ({
  getActiveBlocks: mocks.active,
  archetypeDisplayName: (_archetype: string | null, notes: string | null) => notes ?? "Program",
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const snapshot: ScheduleSnapshot = {
  revision: "a".repeat(32),
  entries: [
    { id: "primary-a", source: "primary", programId: "block-a", date: "2026-09-22", title: "Strength A", state: "scheduled" },
    { id: "swim-a", source: "swim", programId: "swim-plan", date: "2026-09-22", title: "Swim A", state: "scheduled" },
  ],
};

const primaryWeek: ThisWeekRailProps = {
  sessions: [{
    id: "primary-a", weekIndex: 0, dayIndex: 1, date: "2026-09-22", title: "Strength A",
    isCardio: false, isStrength: true, isRehab: false, done: false, inProgress: false,
    skipped: false, slot: "single", items: [], estDurationMin: 30, notes: null, completedSessionId: null,
  }],
  today: "2026-09-22", currentWeekIndex: 0, weeks: 4, logHrefBase: "/app/sessions/start",
  moveAction: () => undefined, skipAction: () => undefined, unskipAction: () => undefined,
  updateNotesAction: async () => ({ ok: true }), startSessionAction: () => undefined,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.load.mockResolvedValue(snapshot);
  mocks.journal.mockResolvedValue(null);
  mocks.watch.mockResolvedValue([]);
  mocks.active.mockResolvedValue([{ id: "block-a", programId: "authored", archetype: null, notes: "Strength" }]);
});

describe("the watch's workouts in the schedule's week", () => {
  const watch = [
    { id: "w1", date: "2026-09-23", startedAt: "2026-09-23T07:00:00Z", label: "Run", minutes: 42, kind: "running" },
    { id: "w2", date: "2026-09-22", startedAt: "2026-09-22T18:00:00Z", label: "Cycling", minutes: 95, kind: null },
  ];

  it("lists them on their days, as completed rows that open their details, with the planned and logged ones, and a day with only them is not an empty day", async () => {
    mocks.watch.mockResolvedValue(watch);
    const html = renderToStaticMarkup(await SharedTrainingWeek({ today: primaryWeek.today, athlete: { userId: "owner", timeZone: "Europe/Helsinki" } }));
    expect(mocks.watch).toHaveBeenCalledWith({}, "owner", { today: primaryWeek.today, timeZone: "Europe/Helsinki" });
    const day = (date: string) => html.split(`dateTime="${date}"`)[1]!.split("<time")[0]!.split("</section>")[0]!;
    // Tuesday holds a planned strength session and a swim and now the ride; Wednesday only the run.
    expect(day("2026-09-22")).toContain("Strength A");
    expect(day("2026-09-22")).toContain(">Cycling<");
    expect(day("2026-09-22")).toContain(">95 min<");
    const wednesday = day("2026-09-23");
    expect(wednesday).toContain(">Run<");
    expect(wednesday).not.toContain("No workout scheduled");
    expect(html.match(/data-testid="week-watch"/g)).toHaveLength(2);
    expect(html.match(/>Strength A</g)).toHaveLength(1);
    // Each is a link to its details, not text.
    for (const id of ["w1", "w2"]) expect(html.match(new RegExp(`<a [^>]*href="/app/activity/${id}"[^>]*>`))![0]).toContain('data-testid="week-watch"');
  });

  it("lists nothing, and reads nothing, for a caller that does not say whose week it is, and still shows the week when the watch cannot be read", async () => {
    mocks.watch.mockResolvedValue(watch);
    expect(renderToStaticMarkup(await SharedTrainingWeek({ today: primaryWeek.today }))).not.toContain("week-watch");
    expect(mocks.watch).not.toHaveBeenCalled();
    mocks.watch.mockRejectedValue(new Error("down"));
    const html = renderToStaticMarkup(await SharedTrainingWeek({ today: primaryWeek.today, athlete: { userId: "owner", timeZone: "UTC" } }));
    expect(html).toContain("Strength A");
    expect(html).not.toContain("week-watch");
  });
});

describe("SharedTrainingWeek", () => {
  it("shows the next approval in the schedule, replacing only the legacy coach's planned work", async () => {
    mocks.active.mockResolvedValue([{ id: "block-a", programId: "coach", archetype: null, notes: "Coach plan" }]);
    mocks.journal.mockResolvedValue({ definition: { planner: "head", state: { week: "2026-09-28", accepted: {} } } });
    mocks.workouts.mockResolvedValue([{ id: "new", date: "2026-09-29", title: "Run", minutes: 30, href: "/app/coach/workout/new" }]);
    const html = renderToStaticMarkup(await SharedTrainingWeek({ today: primaryWeek.today }));
    expect(html).not.toContain("/app/sessions/start/primary-a");
    expect(html).toContain("/app/coach/workout/new");
    expect(html.match(/href="\/app\/swim\/swim-a/g)).toHaveLength(1);
  });

  it("renders each program once in one Home week and keeps primary preview links", async () => {
    const html = renderToStaticMarkup(await SharedTrainingWeek({ today: primaryWeek.today, primaryWeek }));
    expect(html.match(/>This week</g)).toHaveLength(1);
    expect(html.match(/>Strength A</g)).toHaveLength(1);
    expect(html.match(/>Swim A</g)).toHaveLength(1);
    expect(html).toContain('href="#session=primary-a"');
    expect(html).toContain('href="/app/swim/swim-a?from=today"');
    expect(html).toContain('data-testid="today-week-strip"');
    expect(html).not.toContain('data-testid="plan-this-week"');
  });

  it("retains the existing week during the app-first migration gap", async () => {
    mocks.load.mockResolvedValue(null);
    const html = renderToStaticMarkup(await SharedTrainingWeek({ today: primaryWeek.today, primaryWeek }));
    expect(html.match(/>This week</g)).toHaveLength(1);
    expect(html).toContain('data-testid="plan-this-week"');
    expect(html).toContain("Strength A");
    expect(html).not.toContain("Swim A");
  });

  it("DC-R5 keeps all three authored programs and Swimming in the same week with owned edit links", async () => {
    mocks.active.mockResolvedValue([
      { id: "block-a", programId: "authored", archetype: null, notes: "Strength" },
      { id: "block-b", programId: "authored", archetype: null, notes: "Running" },
      { id: "block-c", programId: "authored", archetype: null, notes: "Hybrid" },
    ]);
    mocks.load.mockResolvedValue({ ...snapshot, entries: [...snapshot.entries,
      { ...snapshot.entries[0]!, id: "running-a", programId: "block-b", title: "Easy run" },
      { ...snapshot.entries[0]!, id: "hybrid-a", programId: "block-c", title: "Mixed session" },
    ] });
    const html = renderToStaticMarkup(await SharedTrainingWeek({ today: primaryWeek.today }));
    for (const [block, workout] of [["block-a", "primary-a"], ["block-b", "running-a"], ["block-c", "hybrid-a"]]) {
      expect(html).toContain(`href="/app/program/build?edit=${block}&amp;workout=${workout}"`);
      expect(html).toContain(`href="/app/sessions/start/${workout}"`);
    }
    expect(html).toContain('href="/app/swim/swim-a?from=today"');
  });

  it("leaves other callers' primary workout destinations unchanged", async () => {
    const html = renderToStaticMarkup(await SharedTrainingWeek({ today: primaryWeek.today }));
    expect(html).toContain('href="/app/sessions/start/primary-a"');
    expect(html).not.toContain('href="#session=');
    expect(html).not.toContain('data-testid="today-week-strip"');
  });

  it("keeps direct navigation for active, completed and unavailable-to-preview sessions", () => {
    const entries: ScheduleSnapshot["entries"] = [
      { ...snapshot.entries[0]!, id: "started", state: "started" },
      { ...snapshot.entries[0]!, id: "completed", state: "completed" },
      { ...snapshot.entries[0]!, id: "outside-active-block" },
    ];
    const html = renderToStaticMarkup(<TrainingWeek entries={entries} today={primaryWeek.today}
      sessionLinks={{ started: "live-session", completed: "finished-session" }}
      primaryPreviewIds={["started", "completed"]} />);
    expect(html).toContain('href="/app/sessions/live-session"');
    expect(html).toContain('href="/app/sessions/finished-session"');
    expect(html).toContain('href="/app/sessions/start/outside-active-block"');
    expect(html).not.toContain('href="#session=');
  });

  it("does not convert a failed schedule read into the legacy fallback", async () => {
    mocks.load.mockRejectedValue(new Error("schedule unavailable"));
    await expect(SharedTrainingWeek({ today: primaryWeek.today, primaryWeek })).rejects.toThrow();
  });

  it("retains the missing-snapshot behavior for callers without a primary rail", async () => {
    mocks.load.mockResolvedValue(null);
    expect(await SharedTrainingWeek({ today: primaryWeek.today })).toBeNull();
  });
  it.each(["completed", "stopped_early", "needs_review", "scheduled"] as const)(
    "DC-SW5 shares the %s label without changing schedule occupancy or primary actions", (status) => {
      const html = renderToStaticMarkup(<TrainingWeek entries={snapshot.entries} today={primaryWeek.today}
        swimStatuses={{ "swim-a": status }} />);
      expect(html).toContain(`>${({ completed: "Completed", stopped_early: "Stopped early", needs_review: "Review recording", scheduled: "Start workout" })[status]}</span>`);
      expect(html).toContain('href="/app/swim/swim-a?from=today"');
      expect(html).toContain('href="/app/sessions/start/primary-a"');
      expect(snapshot.entries[1]!.state).toBe("scheduled");
    },
  );
});
