import { describe, expect, it } from "vitest";
import { baselineWeekMinutes, fusedWeeklyLoad } from "./load-fusion";

const watch = (startedAt: string, sport: string, minutes: number) => ({ started_at: startedAt, sport, duration_s: minutes * 60, distance_m: 0, summary: {} });
const session = (id: string, performedAt: string, minutes: number, extra: Record<string, unknown> = {}) =>
  ({ id, performed_at: performedAt, completed_at: performedAt, deleted_at: null, duration_min: minutes, ...extra });
const exportOf = (parts: Record<string, unknown>) => ({ exported_at: "2026-11-22T10:00:00Z", ...parts });
const week = (load: ReturnType<typeof fusedWeeklyLoad>, weekStart: string) => load.find((entry) => entry.weekStart === weekStart)!;

describe("fused weekly load", () => {
  it("counts a watch activity and the app session it matches once, at the watch's duration", () => {
    const load = fusedWeeklyLoad(exportOf({
      sessions: [session("s1", "2026-11-19T18:27:00Z", 40)],
      set_logs: [{ session_id: "s1" }],
      garmin_activities: [watch("2026-11-19T18:32:00Z", "strength_training", 67)],
    }));
    expect(week(load, "2026-11-16")).toMatchObject({ sessions: 1, minutes: 67, byModality: { strength: 67 } });
  });

  it("counts an app session with no watch activity at its logged duration, and a watch-only activity on its own", () => {
    const load = fusedWeeklyLoad(exportOf({
      sessions: [session("s1", "2026-11-18T08:00:00Z", 50), session("s2", "2026-11-17T08:00:00Z", 30)],
      set_logs: [{ session_id: "s1" }],
      garmin_activities: [watch("2026-11-20T06:30:00Z", "running", 41), watch("2026-11-17T18:20:00Z", "lap_swimming", 37)],
    }));
    expect(week(load, "2026-11-16")).toMatchObject({ sessions: 4, minutes: 158, byModality: { strength: 50, run: 41, swim: 37, other: 30 } });
  });

  it("leaves out Strava-linked sessions, deleted sessions and anything after the export", () => {
    const load = fusedWeeklyLoad(exportOf({
      sessions: [
        session("a", "2026-11-18T08:00:00Z", 60, { strava_activity_id: 5 }),
        session("b", "2026-11-19T08:00:00Z", 60, { deleted_at: "2026-11-20T00:00:00Z" }),
      ],
      garmin_activities: [watch("2026-11-23T08:00:00Z", "running", 60)],
    }));
    expect(load.reduce((sum, entry) => sum + entry.minutes, 0)).toBe(0);
  });

  it("covers twelve Monday-aligned weeks and has nothing without an export date", () => {
    const load = fusedWeeklyLoad(exportOf({}));
    expect(load).toHaveLength(12);
    expect(load.at(-1)!.weekStart).toBe("2026-11-16");
    expect(fusedWeeklyLoad({})).toEqual([]);
  });

  it("takes the baseline from the last complete weeks only", () => {
    const load = fusedWeeklyLoad(exportOf({
      garmin_activities: [
        watch("2026-10-27T08:00:00Z", "running", 300), watch("2026-11-04T08:00:00Z", "running", 360),
        watch("2026-11-11T08:00:00Z", "running", 420), watch("2026-11-17T08:00:00Z", "running", 480),
      ],
    }));
    expect(baselineWeekMinutes(load, "2026-11-22")).toBe(420);
    expect(baselineWeekMinutes(load, "2026-11-21")).toBe(360);
    expect(baselineWeekMinutes(load.slice(-2), "2026-11-22")).toBeNull();
  });
});
