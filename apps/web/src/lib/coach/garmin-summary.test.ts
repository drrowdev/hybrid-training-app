import { describe, expect, it } from "vitest";
import { garminModality, garminSummaryFromExport } from "./garmin-summary";

const NOW = "2026-11-21T10:00:00Z";

const activity = (id: number, startedAt: string, overrides: Record<string, unknown> = {}) => ({
  garmin_activity_id: id, started_at: startedAt, sport: "running", duration_s: 3000, distance_m: 10000,
  summary: { averageHR: 148, maxHR: 171, aerobicTrainingEffect: 3.2 }, ...overrides,
});
const session = (id: string, performedAt: string, overrides: Record<string, unknown> = {}) =>
  ({ id, performed_at: performedAt, completed_at: performedAt, deleted_at: null, ...overrides });
const exportOf = (parts: Record<string, unknown>) => ({ exported_at: NOW, ...parts });

describe("Garmin summary for the coach", () => {
  it("has nothing to say when the export holds no Garmin data", () => {
    expect(garminSummaryFromExport(exportOf({}))).toBeNull();
    expect(garminSummaryFromExport(exportOf({ garmin_activities: [], garmin_daily_health: [] }))).toBeNull();
    expect(garminSummaryFromExport({ garmin_activities: [activity(1, "2026-11-20T06:30:00Z")] })).toBeNull();
  });

  it("turns an activity into minutes, distance, pace and laps, with heart figures kept apart", () => {
    const summary = garminSummaryFromExport(exportOf({ garmin_activities: [
      activity(1, "2026-11-20T06:30:00Z", { summary: { averageHR: 148, maxHR: 171, aerobicTrainingEffect: 3.2, laps: [{ duration: 600.4, distance: 2000.2 }, { duration: 30 }] } }),
      activity(2, "2026-11-19T06:30:00Z", { sport: "lap_swimming", duration_s: 2400, distance_m: 1500, summary: {} }),
    ] }))!;
    expect(summary.asOf).toBe("2026-11-21");
    expect(summary.activities.map((item) => item.date)).toEqual(["2026-11-20", "2026-11-19"]);
    expect(summary.activities[0]).toEqual({
      date: "2026-11-20", modality: "run", minutes: 50, km: 10, paceSecPerKm: 300, swimPaceSecPer100m: null,
      laps: [{ durationS: 600, distanceM: 2000 }], inApp: false,
      heart: { avgBpm: 148, maxBpm: 171, aerobicEffect: 3.2, anaerobicEffect: null },
    });
    expect(summary.activities[1]).toMatchObject({ modality: "swim", minutes: 40, km: 1.5, paceSecPerKm: null, swimPaceSecPer100m: 160, heart: null });
  });

  it("counts a watch activity and the in-app session it matches once, in one weekly load", () => {
    const summary = garminSummaryFromExport(exportOf({
      sessions: [session("s1", "2026-11-20T06:50:00Z"), session("s2", "2026-11-18T06:00:00Z")],
      garmin_activities: [
        activity(1, "2026-11-20T06:30:00Z"),
        activity(2, "2026-11-19T06:30:00Z"),
        activity(3, "2026-11-18T06:30:00Z"),
        activity(4, "2026-11-18T05:29:00Z"),
      ],
    }))!;
    const byDate = Object.fromEntries(summary.activities.map((item) => [`${item.date}-${item.inApp}`, item]));
    expect(summary.activities.map((item) => item.inApp)).toEqual([true, false, true, false]);
    expect(Object.keys(byDate)).toEqual(["2026-11-20-true", "2026-11-19-false", "2026-11-18-true", "2026-11-18-false"]);
    const week = summary.weeks.find((entry) => entry.weekStart === "2026-11-16")!;
    expect(week).toMatchObject({ sessions: 4 });
    expect(week.minutes.run).toBe(200);
  });

  it("reports one weekly load with the watch's duration for a matched session, and a baseline from the last complete weeks", () => {
    const watch = (startedAt: string, minutes: number) => activity(Math.round(Date.parse(startedAt) / 1000), startedAt, { sport: "strength_training", duration_s: minutes * 60 });
    const summary = garminSummaryFromExport(exportOf({
      sessions: [session("s1", "2026-11-18T18:27:00Z", { duration_min: 40 })],
      set_logs: [{ session_id: "s1" }],
      garmin_activities: [watch("2026-10-28T18:00:00Z", 300), watch("2026-11-04T18:00:00Z", 360), watch("2026-11-11T18:00:00Z", 420), watch("2026-11-18T18:32:00Z", 67)],
    }))!;
    expect(summary.weeks.find((entry) => entry.weekStart === "2026-11-16")).toMatchObject({ sessions: 1, minutes: { strength: 67 } });
    // The export is dated Saturday 21 Nov, so the week of 16 Nov is not complete and stays out of the baseline.
    expect(summary.baselineWeeklyMinutes).toBe(Math.round((300 + 360 + 420) / 3));
    expect(garminSummaryFromExport(exportOf({ garmin_activities: [activity(1, "2026-11-20T06:30:00Z")] }))!.baselineWeeklyMinutes).toBeNull();
  });

  it("matches against sessions the coach counts only, so a legacy Strava session does not absorb a watch activity", () => {
    const summary = garminSummaryFromExport(exportOf({
      sessions: [session("s1", "2026-11-20T06:30:00Z", { strava_activity_id: "123" })],
      garmin_activities: [activity(1, "2026-11-20T06:30:00Z")],
    }))!;
    expect(summary.activities[0]!.inApp).toBe(false);
  });

  it("covers twelve weeks and keeps the last four weeks of activities, newest first, within a cap", () => {
    const many = Array.from({ length: 80 }, (_, index) => activity(100 + index, new Date(Date.parse("2026-11-20T06:00:00Z") - index * 3_600_000).toISOString()));
    const old = activity(1, "2026-08-31T06:00:00Z");
    const outside = activity(2, "2026-06-01T06:00:00Z");
    const summary = garminSummaryFromExport(exportOf({ garmin_activities: [...many, old, outside] }))!;
    expect(summary.weeks).toHaveLength(12);
    expect(summary.weeks[0]!.weekStart).toBe("2026-08-31");
    expect(summary.activities).toHaveLength(50);
    expect(summary.activities.every((item, index, list) => index === 0 || list[index - 1]!.date >= item.date)).toBe(true);
    expect(summary.weeks.reduce((sum, week) => sum + week.sessions, 0)).toBe(81);
  });

  it("reads sleep, resting heart rate, HRV and stress by day, with seven- and twenty-eight-day averages", () => {
    const days = Array.from({ length: 30 }, (_, index) => {
      const day = new Date(Date.parse("2026-11-21T00:00:00Z") - index * 86_400_000).toISOString().slice(0, 10);
      return { day, summary: {
        sleep: { sleepTimeSeconds: 7 * 3600 + (index < 7 ? 1800 : 0), avgHeartRate: 52 },
        hrv: { lastNightAvg: index < 7 ? 70 : 50, status: "BALANCED" },
        stress: { values_overallStressLevel: 30 },
        daily: { heartRate_restingValue: 48 },
      } };
    });
    const { health } = garminSummaryFromExport(exportOf({ garmin_daily_health: days }))!;
    expect(health!.days).toHaveLength(14);
    expect(health!.days.at(-1)).toEqual({ date: "2026-11-21", sleepHours: 7.5, sleepBpm: 52, restingBpm: 48, hrvMs: 70, hrvStatus: "BALANCED", stress: 30 });
    expect(health!.avg7).toEqual({ sleepHours: 7.5, sleepBpm: 52, restingBpm: 48, hrvMs: 70, stress: 30 });
    expect(health!.avg28.hrvMs).toBeCloseTo((70 * 7 + 50 * 21) / 28, 1);
  });

  it("tolerates Garmin sending less than expected", () => {
    const summary = garminSummaryFromExport(exportOf({
      garmin_activities: [{ started_at: "2026-11-20T06:30:00Z", sport: "yoga", duration_s: 1800, summary: "x" }, { sport: "running" }, null],
      garmin_daily_health: [{ day: "2026-11-20", summary: { sleep: {} } }, { summary: {} }, { day: "2026-11-19", summary: { hrv: { status: 5 } } }],
    }))!;
    expect(summary.activities).toEqual([{ date: "2026-11-20", modality: "other", minutes: 30, km: null, paceSecPerKm: null, swimPaceSecPer100m: null, laps: [], inApp: false, heart: null }]);
    expect(summary.health!.days).toEqual([
      { date: "2026-11-19", sleepHours: null, sleepBpm: null, restingBpm: null, hrvMs: null, hrvStatus: null, stress: null },
      { date: "2026-11-20", sleepHours: null, sleepBpm: null, restingBpm: null, hrvMs: null, hrvStatus: null, stress: null },
    ]);
    expect(summary.health!.avg7).toEqual({ sleepHours: null, sleepBpm: null, restingBpm: null, hrvMs: null, stress: null });
  });

  it.each([
    ["running", "run"], ["trail_running", "run"], ["treadmill_running", "run"], ["indoor_cycling", "bike"], ["road_biking", "bike"],
    ["lap_swimming", "swim"], ["open_water_swimming", "swim"], ["indoor_rowing", "row"], ["strength_training", "strength"],
    ["walking", "walk"], ["hiking", "walk"], ["hyrox", "hyrox"], ["hiit", "other"], ["unknown", "other"],
  ])("maps %s to %s", (sport, modality) => expect(garminModality(sport)).toBe(modality));
});
