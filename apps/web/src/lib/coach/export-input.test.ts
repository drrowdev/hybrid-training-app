import { describe, expect, it } from "vitest";
import { assembleCoachContext } from "./context";
import { contextInputFromExport } from "./export-input";

function exportFixture(overrides: Record<string, unknown> = {}) {
  return {
    exported_at: "2026-11-21T10:00:00Z",
    profile: { training_days_per_week: 5, allows_two_a_days: false, intake: {} },
    training_blocks: [{ id: "b1", status: "active", deleted_at: null, started_on: "2026-10-19", weeks: 6 }],
    planned_sessions: [
      { block_id: "b1", week_index: 5, day_index: 0, role: "strength", completed_session_id: null, skipped_at: null },
      { block_id: "b1", week_index: 5, day_index: 6, role: "rest", completed_session_id: null, skipped_at: null },
    ],
    sessions: [{ id: "s1", performed_at: "2026-11-18T08:00:00Z", completed_at: "2026-11-18T09:00:00Z", deleted_at: null }],
    set_logs: [{ session_id: "s1" }],
    cardio_logs: [],
    wellness: [{ date: "2026-11-20" }],
    limitations: [], priority_events: [], training_seasons: [], swim_plans: [],
    ...overrides,
  };
}

describe("context input from an export", () => {
  it("derives the program end, upcoming work and history from the export", () => {
    const input = contextInputFromExport(exportFixture());
    expect(input.today).toBe("2026-11-21");
    expect(input.programs).toEqual([{ endsOn: "2026-11-29" }]);
    expect(input.upcoming).toEqual([{ date: "2026-11-23", completed: false, skipped: false }]);
    expect(input.sessions).toEqual([{ id: "s1", date: "2026-11-18", completed: true }]);
    expect(input.loggedRows).toBe(1);
    expect(assembleCoachContext(input).history.status).toBe("known");
  });

  it("counts only unresolved limitations as active", () => {
    const input = contextInputFromExport(exportFixture({
      limitations: [{ resolved_at: "2026-10-01" }, { resolved_at: null }, { resolved_at: null }],
    }));
    expect(input.limitations).toEqual({ read: "ok", active: 2 });
    const resolvedOnly = contextInputFromExport(exportFixture({ limitations: [{ resolved_at: "2026-10-01" }] }));
    expect(assembleCoachContext(resolvedOnly).limitations.status).toBe("unverified");
  });

  it("treats a completed session with no logged rows as unverified history, and an export that stopped at the row cap as possibly truncated", () => {
    const unlinked = contextInputFromExport(exportFixture({ set_logs: [] }));
    expect(assembleCoachContext(unlinked).history.status).toBe("unverified");
    const capped = contextInputFromExport(exportFixture({
      set_logs: Array.from({ length: 1000 }, () => ({ session_id: "s1" })),
    }));
    expect(assembleCoachContext(capped).history).toMatchObject({ status: "unverified", why: "row_cap_reached" });
    const paged = contextInputFromExport(exportFixture({
      set_logs: Array.from({ length: 1219 }, () => ({ session_id: "s1" })),
    }));
    expect(assembleCoachContext(paged).history.status).toBe("known");
  });

  it("reads nothing about sleep, variability or resting heart rate, and asks no question about how recent it is", () => {
    const input = contextInputFromExport(exportFixture({ wellness: [], garmin_daily_health: [{ day: "2026-11-20" }] }));
    expect(input).not.toHaveProperty("readiness");
    expect(assembleCoachContext(input).questions.map((question) => question.code)).not.toContain("readiness_stale");
  });


  it("reads no setting of the app: days a week, a two-a-days flag on the profile or a program, and a program with two sessions in a day change nothing the coach is given", () => {
    const block = (over: Record<string, unknown>) => ({ id: "b1", status: "active", deleted_at: null, started_on: "2026-10-19", weeks: 6, ...over });
    const base = contextInputFromExport(exportFixture({ profile: { intake: {} } }));
    expect(base).not.toHaveProperty("profile");
    expect(contextInputFromExport(exportFixture({ profile: { training_days_per_week: 2, allows_two_a_days: true, am_window_start: "06:00", intake: {} } }))).toEqual(base);
    expect(contextInputFromExport(exportFixture({ training_blocks: [block({ allows_two_a_days: true })] }))).toEqual(base);
    expect(assembleCoachContext(contextInputFromExport(exportFixture({ training_blocks: [block({ allows_two_a_days: true })] }))).schedule)
      .toEqual(assembleCoachContext(base).schedule);
    expect((assembleCoachContext(base).schedule as { value: { twoADays: boolean | null } }).value.twoADays).toBeNull();
  });

  it("rejects an export without a timestamp instead of guessing a date", () => {
    expect(() => contextInputFromExport({ ...exportFixture(), exported_at: undefined })).toThrow();
  });
});
