import { describe, expect, it } from "vitest";
import { assembleCoachContext } from "./context";
import { contextInputFromExport, twoADaysSetting } from "./export-input";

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


  it("takes the two-a-days setting from the active program and only then from the older profile setting", () => {
    const block = (value: unknown, status = "active") => ({ id: "b", status, deleted_at: null, started_on: "2026-10-19", weeks: 6, allows_two_a_days: value });
    expect(twoADaysSetting(exportFixture({ training_blocks: [block(true)] }))).toBe(true);
    expect(twoADaysSetting(exportFixture({ profile: { allows_two_a_days: true }, training_blocks: [block(false)] }))).toBe(false);
    expect(twoADaysSetting(exportFixture({ profile: { allows_two_a_days: true }, training_blocks: [block(null)] }))).toBe(true);
    expect(twoADaysSetting(exportFixture({ profile: { allows_two_a_days: true }, training_blocks: [block(false, "archived")] }))).toBe(true);
    expect(twoADaysSetting(exportFixture({ profile: {}, training_blocks: [] }))).toBeNull();
    expect(contextInputFromExport(exportFixture({ training_blocks: [block(true)] })).profile.allowsTwoADays).toBe(true);
  });

  it("does not take the two-a-days setting from the coach's own program, which holds what its weeks came to and not a choice", () => {
    const coach = { id: "b", status: "active", deleted_at: null, program_id: "coach", started_on: "2026-10-19", weeks: 2, allows_two_a_days: false };
    expect(twoADaysSetting(exportFixture({ profile: { allows_two_a_days: true }, training_blocks: [coach] }))).toBe(true);
    expect(twoADaysSetting(exportFixture({ profile: {}, training_blocks: [coach] }))).toBeNull();
    // Varying one input: the same program under another id is a choice made on it.
    expect(twoADaysSetting(exportFixture({ profile: { allows_two_a_days: true }, training_blocks: [{ ...coach, program_id: "wendler-531" }] }))).toBe(false);
  });

  it("reads a program-builder program as two-a-days only when it holds a day with two sessions", () => {
    const authored = { id: "b", status: "active", deleted_at: null, program_id: "authored", started_on: "2026-10-19", weeks: 6, allows_two_a_days: false };
    const session = (slot: string, day = 0) => ({ block_id: "b", week_index: 0, day_index: day, slot });
    const single = [session("single"), session("single", 2)];
    expect(twoADaysSetting(exportFixture({ profile: { allows_two_a_days: true }, training_blocks: [authored], planned_sessions: single }))).toBe(true);
    expect(twoADaysSetting(exportFixture({ profile: {}, training_blocks: [authored], planned_sessions: single }))).toBeNull();
    expect(twoADaysSetting(exportFixture({ profile: { allows_two_a_days: false }, training_blocks: [authored], planned_sessions: [session("am"), session("pm")] }))).toBe(true);
  });

  it("rejects an export without a timestamp instead of guessing a date", () => {
    expect(() => contextInputFromExport({ ...exportFixture(), exported_at: undefined })).toThrow();
  });
});
