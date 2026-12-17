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
  it("dates an activity, and the summary's last day, by the athlete's own day: after local midnight is the day it was, in the week it began", () => {
    // Monday 18 January 00:30 in Helsinki is Sunday 17 January 22:30 in UTC, and the export is made ten minutes later.
    const at = { exported_at: "2027-01-17T22:40:00Z", garmin_activities: [activity(1, "2027-01-17T22:30:00Z", { duration_s: 2700 })] };
    const helsinki = garminSummaryFromExport({ ...at, profile: { timezone: "Europe/Helsinki" } })!;
    expect(helsinki.asOf).toBe("2027-01-18");
    expect(helsinki.activities.map((item) => item.date)).toEqual(["2027-01-18"]);
    expect(helsinki.weeks.at(-1)).toMatchObject({ weekStart: "2027-01-18", sessions: 1, minutes: { run: 45 } });
    // Varying one input: with no time zone it is Sunday's, in the week before.
    const utc = garminSummaryFromExport(at)!;
    expect(utc.asOf).toBe("2027-01-17");
    expect(utc.activities.map((item) => item.date)).toEqual(["2027-01-17"]);
    expect(utc.weeks.at(-1)).toMatchObject({ weekStart: "2027-01-11", sessions: 1, minutes: { run: 45 } });
  });
  it("has nothing to say when the export holds no Garmin data", () => {
    expect(garminSummaryFromExport(exportOf({}))).toBeNull();
    expect(garminSummaryFromExport(exportOf({ garmin_activities: [] }))).toBeNull();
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

  it("says what a run or a ride was, and the workout it was made from by name, and nothing of either for a swim or a session that could not be read", () => {
    const zones = (minutes: number, shares: number[]) => Object.fromEntries(shares.map((share, i) => [`hrTimeInZone_${i + 1}`, Math.round(minutes * 60 * share)]));
    const workout = { name: "Tempo 5 km", steps: [{ stepIndex: 0, intensity: "WARMUP", durationType: "TIME", durationValue: 600 }, { stepIndex: 1, intensity: "ACTIVE", durationType: "TIME", durationValue: 1500 }, { stepIndex: 2, intensity: "COOLDOWN", durationType: "TIME", durationValue: 600 }] };
    const summary = garminSummaryFromExport(exportOf({ garmin_activities: [
      activity(1, "2026-11-20T06:30:00Z", { duration_s: 2700, summary: { averageHR: 160, workout, ...zones(45, [0.05, 0.15, 0.2, 0.55, 0.05]) } }),
      activity(2, "2026-11-19T06:30:00Z", { duration_s: 2400, summary: zones(40, [0.05, 0.85, 0.1, 0, 0]) }),
      activity(3, "2026-11-18T06:30:00Z", { summary: { averageHR: 150 } }),
      activity(4, "2026-11-17T06:30:00Z", { sport: "lap_swimming", duration_s: 2400, summary: { ...zones(40, [0, 0, 0, 1, 0]), workout: { name: "Swim set" } } }),
      activity(5, "2026-11-16T06:30:00Z", { sport: "cycling", duration_s: 10800, summary: zones(180, [0.2, 0.7, 0.1, 0, 0]) }),
      ...[1, 2, 3, 4].map((i) => activity(10 + i, `2026-11-${String(9 + i).padStart(2, "0")}T06:30:00Z`, { sport: "cycling", duration_s: 3600, summary: zones(60, [0.2, 0.7, 0.1, 0, 0]) })),
    ] }))!;
    const byId = (date: string) => summary.activities.find((item) => item.date === date)!;
    expect(byId("2026-11-20")).toMatchObject({ kind: { kind: "tempo", hard: true, source: "workout" }, workout: "Tempo 5 km" });
    expect(byId("2026-11-19")).toMatchObject({ kind: { kind: "easy", hard: false, source: "heart" } });
    expect(byId("2026-11-19")).not.toHaveProperty("workout");
    expect(byId("2026-11-18")).not.toHaveProperty("kind");
    expect(byId("2026-11-17")).not.toHaveProperty("kind");
    expect(byId("2026-11-17")).not.toHaveProperty("workout");
    expect(byId("2026-11-16")).toMatchObject({ modality: "bike", kind: { kind: "long", hard: false } });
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

  it("reads nothing of sleep, variability, resting heart rate or stress, even from an export that still holds them", () => {
    const days = [{ day: "2026-11-21", summary: { sleep: { sleepTimeSeconds: 20000 }, hrv: { lastNightAvg: 40, status: "LOW" }, stress: { values_overallStressLevel: 90 }, daily: { heartRate_restingValue: 70 } } }];
    expect(garminSummaryFromExport(exportOf({ garmin_daily_health: days }))).toBeNull();
    const summary = garminSummaryFromExport(exportOf({ garmin_activities: [activity(1, "2026-11-20T06:30:00Z")], garmin_daily_health: days }))!;
    expect(summary).not.toHaveProperty("health");
    expect(JSON.stringify(summary)).not.toMatch(/sleep|hrv|stress|resting|LOW/i);
  });

  it("tolerates Garmin sending less than expected", () => {
    const summary = garminSummaryFromExport(exportOf({
      garmin_activities: [{ started_at: "2026-11-20T06:30:00Z", sport: "yoga", duration_s: 1800, summary: "x" }, { sport: "running" }, null],
    }))!;
    expect(summary.activities).toEqual([{ date: "2026-11-20", modality: "other", minutes: 30, km: null, paceSecPerKm: null, swimPaceSecPer100m: null, laps: [], inApp: false, heart: null }]);
  });

  it.each([
    ["running", "run"], ["trail_running", "run"], ["treadmill_running", "run"], ["indoor_cycling", "bike"], ["road_biking", "bike"],
    ["lap_swimming", "swim"], ["open_water_swimming", "swim"], ["indoor_rowing", "row"], ["strength_training", "strength"],
    ["walking", "walk"], ["hiking", "walk"], ["hyrox", "hyrox"], ["hiit", "other"], ["unknown", "other"],
  ])("maps %s to %s", (sport, modality) => expect(garminModality(sport)).toBe(modality));
});
