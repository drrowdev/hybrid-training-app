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

  it("keeps what the watch says each activity cost, with the minutes it covers, and leaves out an activity with no load", () => {
    const withLoad = (startedAt: string, sport: string, minutes: number, points: number) => ({ ...watch(startedAt, sport, minutes), summary: { activityTrainingLoad: points } });
    const load = fusedWeeklyLoad(exportOf({ garmin_activities: [withLoad("2026-11-17T15:00:00Z", "running", 20, 91), withLoad("2026-11-19T15:00:00Z", "running", 40, 40), watch("2026-11-20T15:00:00Z", "running", 30)] }));
    expect(week(load, "2026-11-16").load).toEqual({ run: { points: 131, minutes: 60 } });
    expect(week(load, "2026-11-16").byModality).toEqual({ run: 90 });
  });

  it("counts indoor cardio as a class only in the slot the athlete named, in their own time zone, and as HYROX-style work otherwise", () => {
    const rules = [{ sport: "indoor_cardio", otherwise: "hyrox" as const, classes: [{ name: "gymnastics", weekday: "Wed" as const, from: "17:00", to: "23:00" }] }];
    const profile = { timezone: "Europe/Helsinki" };
    const load = fusedWeeklyLoad(exportOf({
      profile,
      garmin_activities: [
        watch("2026-11-18T17:05:00Z", "indoor_cardio", 76), // Wednesday 19:05 in Helsinki
        watch("2026-11-17T12:36:00Z", "indoor_cardio", 20), // Tuesday afternoon
        watch("2026-11-18T08:00:00Z", "indoor_cardio", 30), // Wednesday 10:00: before the class
      ],
    }), 12, rules);
    expect(week(load, "2026-11-16").byModality).toEqual({ other: 76, hyrox: 50 });
    expect(week(fusedWeeklyLoad(exportOf({ garmin_activities: [watch("2026-11-17T12:36:00Z", "indoor_cardio", 20)] })), "2026-11-16").byModality).toEqual({ other: 20 });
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
