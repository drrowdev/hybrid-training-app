import { describe, expect, it } from "vitest";
import {
  ACTIVITY_SUMMARY_BYTES, DAILY_SUMMARY_BYTES, mergeDaily, parseActivity, parseDailyEntries, parseLaps, SLEEP_KEYS, withLaps,
} from "./parse";

const run = {
  activityId: 20250101001,
  activityName: "Morning run with Anna",
  startTimeGMT: "2026-11-20 06:30:00",
  startTimeLocal: "2026-11-20 07:30:00",
  activityType: { typeId: 1, typeKey: "Running" },
  duration: 3000.4,
  distance: 10000.04,
  averageHR: 148,
  maxHR: 171,
  averageSpeed: 3.333333333,
  startLatitude: 59.33,
  startLongitude: 18.06,
  locationName: "Djurgården",
  ownerId: 123456,
  deviceId: 99,
  description: "felt heavy",
  summaryDTO: { aerobicTrainingEffect: 3.2, userProfilePK: 5 },
  nested: { a: 1 },
};

describe("parseActivity", () => {
  it("keeps what the app filters on and the numbers, and nothing that names a person or a place", () => {
    const row = parseActivity(run)!;
    expect(row).toMatchObject({
      garminActivityId: 20250101001, startedAt: "2026-11-20T06:30:00.000Z", sport: "running",
      durationS: 3000, distanceM: 10000,
    });
    expect(row.summary).toMatchObject({ averageHR: 148, maxHR: 171, aerobicTrainingEffect: 3.2 });
    expect(row.summary.averageSpeed).toBe(3.3333);
    const keys = Object.keys(row.summary);
    for (const key of ["activityName", "startLatitude", "startLongitude", "locationName", "ownerId", "deviceId", "description", "userProfilePK", "activityId", "nested"]) {
      expect(keys, key).not.toContain(key);
    }
    expect(JSON.stringify(row)).not.toMatch(/Anna|Djurg|felt heavy/);
  });

  it("keeps only numbers from an activity: no flags, text or identifiers", () => {
    const { summary } = parseActivity({
      ...run, manufacturer: "GARMIN", hasImages: false, isFavorite: true, pr: false, steps: "12",
      sportTypeId: 1, parentPK: 7, userProfileId: 5, totalReps: 120, totalSets: 12,
    })!;
    expect(summary).toMatchObject({ totalReps: 120, totalSets: 12, averageHR: 148 });
    for (const key of ["manufacturer", "hasImages", "isFavorite", "pr", "steps", "sportTypeId", "parentPK", "userProfileId"]) {
      expect(summary, key).not.toHaveProperty(key);
    }
    expect(Object.values(summary).every((value) => typeof value === "number")).toBe(true);
  });

  it("refuses an activity it cannot place or identify", () => {
    expect(parseActivity({ ...run, activityId: "abc" })).toBeNull();
    expect(parseActivity({ ...run, activityId: 0 })).toBeNull();
    expect(parseActivity({ ...run, activityId: 1.5 })).toBeNull();
    expect(parseActivity({ ...run, startTimeGMT: "nope", beginTimestamp: undefined })).toBeNull();
    expect(parseActivity(null)).toBeNull();
    expect(parseActivity([])).toBeNull();
  });

  it("falls back to the start timestamp and to an unknown sport", () => {
    const row = parseActivity({ activityId: "77", beginTimestamp: Date.parse("2026-11-20T06:30:00Z"), duration: -5, distance: "far" })!;
    expect(row).toMatchObject({ garminActivityId: 77, startedAt: "2026-11-20T06:30:00.000Z", sport: "unknown", durationS: null, distanceM: null });
  });

  it("caps how many fields one activity keeps", () => {
    const wide = Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`metric${i}`, i]));
    const { summary } = parseActivity({ ...run, ...wide })!;
    expect(Object.keys(summary).length).toBeLessThanOrEqual(160);
  });
});

describe("laps", () => {
  const laps = { lapDTOs: [
    { lapIndex: 1, duration: 300.123, distance: 1000, averageHR: 150, intensityType: "ACTIVE", startLatitude: 1, wktPolygon: "x" },
    { lapIndex: 2, duration: 60, distance: 0, intensityType: "REST", note: "n" },
    "junk",
    {},
  ] };

  it("keeps a fixed set of numeric lap fields", () => {
    expect(parseLaps(laps)).toEqual([
      { lapIndex: 1, duration: 300.12, distance: 1000, averageHR: 150, intensityType: "ACTIVE" },
      { lapIndex: 2, duration: 60, distance: 0, intensityType: "REST" },
    ]);
    expect(parseLaps(null)).toEqual([]);
    expect(parseLaps({ lapDTOs: "x" })).toEqual([]);
  });

  it("adds laps only while the summary stays inside the table's bound", () => {
    const row = parseActivity(run)!;
    expect(withLaps(row, parseLaps(laps)).summary.laps).toHaveLength(2);
    const huge = Array.from({ length: 200 }, () => ({ lapIndex: 1, duration: 1.5 }));
    const crowded = { ...row, summary: { ...row.summary, filler: "x".repeat(ACTIVITY_SUMMARY_BYTES) } };
    expect(withLaps(crowded as typeof row, huge as never)).toBe(crowded);
    expect(withLaps(row, [])).toBe(row);
  });
});

describe("daily health", () => {
  it("reads the days out of a response whatever array holds them", () => {
    const hrv = { hrvSummaries: [{ calendarDate: "2026-11-20", weeklyAvg: 62, lastNightAvg: 58, status: "BALANCED", baseline: { balancedLow: 50, markerValue: 0.5 }, userProfilePk: 9 }] };
    expect(parseDailyEntries(hrv)).toEqual([{ day: "2026-11-20", values: {
      weeklyAvg: 62, lastNightAvg: 58, status: "BALANCED", baseline_balancedLow: 50, baseline_markerValue: 0.5,
    } }]);
    expect(parseDailyEntries([{ calendarDate: "2026-11-20", values: { overallStressLevel: 31 } }])[0]!.values)
      .toEqual({ values_overallStressLevel: 31 });
  });

  it("merges a sleep summary's inner record with the entry around it", () => {
    const sleep = { dailySleepSummaries: [{ dailySleepDTO: { calendarDate: "2026-11-20", sleepTimeSeconds: 27000, deepSleepSeconds: 5400, sleepNotes: "bad" }, restingHeartRate: 47 }] };
    expect(parseDailyEntries(sleep)[0]).toEqual({ day: "2026-11-20", values: { restingHeartRate: 47, sleepTimeSeconds: 27000, deepSleepSeconds: 5400 } });
  });

  it("keeps status words short and upper-case and drops other text", () => {
    const [entry] = parseDailyEntries([{ calendarDate: "2026-11-20", status: "LOW", feedback: "Slept badly after the party", mood: "tired" }]);
    expect(entry!.values).toEqual({ status: "LOW" });
  });

  it("keeps only the sleep figures the coach reads, so Garmin's account and advice fields never reach the table", () => {
    const sleep = { dailySleepSummaries: [{ dailySleepDTO: {
      calendarDate: "2026-11-20", sleepTimeSeconds: 27000, deepSleepSeconds: 5400, avgHeartRate: 52.4, sleepScoreFeedback: "POSITIVE_LONGER",
      sleepVersion: 2, sleepAlignment_userId: 99, nextSleepNeed_actual: 480, sleepNeed_baseline: 480, retro: false,
    } }] };
    const [entry] = parseDailyEntries(sleep, SLEEP_KEYS);
    expect(entry!.values).toEqual({ sleepTimeSeconds: 27000, deepSleepSeconds: 5400, avgHeartRate: 52.4, sleepScoreFeedback: "POSITIVE_LONGER" });
    expect(JSON.stringify(parseDailyEntries({ x: [{ calendarDate: "2026-11-20", userId: 5, sleepAlignment: { userId: 9, status: "OK" } }] }))).not.toMatch(/userId|9\b/);
  });

  it("skips entries without a calendar day or any numbers", () => {
    expect(parseDailyEntries([{ weeklyAvg: 1 }, { calendarDate: "2026-11-20" }, { calendarDate: "20-11-2026", a: 1 }, null])).toEqual([]);
    expect(parseDailyEntries("x")).toEqual([]);
    expect(parseDailyEntries({ a: 1 })).toEqual([]);
  });

  it("joins the sources by day in date order and leaves out a source that would overflow the day", () => {
    const rows = mergeDaily([
      { kind: "sleep", entries: [{ day: "2026-11-21", values: { a: 1 } }, { day: "2026-11-20", values: { a: 2 } }] },
      { kind: "hrv", entries: [{ day: "2026-11-20", values: { b: 3 } }] },
    ]);
    expect(rows).toEqual([
      { day: "2026-11-20", summary: { sleep: { a: 2 }, hrv: { b: 3 } } },
      { day: "2026-11-21", summary: { sleep: { a: 1 } } },
    ]);
    const big = Object.fromEntries(Array.from({ length: 2000 }, (_, i) => [`k${i}`, 1.2345]));
    const capped = mergeDaily([
      { kind: "sleep", entries: [{ day: "2026-11-20", values: { a: 1 } }] },
      { kind: "stress", entries: [{ day: "2026-11-20", values: big }] },
    ]);
    expect(capped).toEqual([{ day: "2026-11-20", summary: { sleep: { a: 1 } } }]);
    expect(JSON.stringify(capped[0]!.summary).length).toBeLessThanOrEqual(DAILY_SUMMARY_BYTES);
  });
});
