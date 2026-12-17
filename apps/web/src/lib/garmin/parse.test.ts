import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ACTIVITY_FIELDS, ACTIVITY_SUMMARY_BYTES, DETAIL_KEYS, parseActivity, parseActivityDetail, parseActivityWorkouts, withDetail, withWorkout } from "./parse";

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
  it("keeps what the app filters on and the numbers, and the title, and nothing of the place, the notes or the owner", () => {
    const row = parseActivity(run)!;
    expect(row).toMatchObject({
      garminActivityId: 20250101001, startedAt: "2026-11-20T06:30:00.000Z", sport: "running",
      durationS: 3000, distanceM: 10000,
    });
    expect(row.summary).toMatchObject({ averageHR: 148, maxHR: 171, aerobicTrainingEffect: 3.2, activityName: "Morning run with Anna" });
    expect(row.summary.averageSpeed).toBe(3.3333);
    const keys = Object.keys(row.summary);
    for (const key of ["startLatitude", "startLongitude", "locationName", "ownerId", "deviceId", "description", "userProfilePK", "activityId", "nested"]) {
      expect(keys, key).not.toContain(key);
    }
    expect(JSON.stringify(row)).not.toMatch(/Djurg|felt heavy/);
  });

  it("keeps a title as plain text of a bounded length, and none that is empty or not text", () => {
    expect(parseActivity({ ...run, activityName: "  Tempo\n 5 km\u0007  " })!.summary["activityName"]).toBe("Tempo 5 km");
    expect(parseActivity({ ...run, activityName: "x".repeat(200) })!.summary["activityName"]).toBe("x".repeat(80));
    expect(parseActivity({ ...run, activityName: "🏃".repeat(100) })!.summary["activityName"]).toBe("🏃".repeat(80));
    for (const bad of ["", "   ", "\n\t", 5, null, { name: "x" }]) expect(parseActivity({ ...run, activityName: bad })!.summary, JSON.stringify(bad)).not.toHaveProperty("activityName");
  });

  it("keeps only numbers from an activity besides its title: no flags, text or identifiers", () => {
    const { summary } = parseActivity({
      ...run, manufacturer: "GARMIN", hasImages: false, isFavorite: true, pr: false, steps: "12",
      sportTypeId: 1, parentPK: 7, userProfileId: 5, totalReps: 120, totalSets: 12,
    })!;
    expect(summary).toMatchObject({ totalReps: 120, totalSets: 12, averageHR: 148 });
    for (const key of ["manufacturer", "hasImages", "isFavorite", "pr", "steps", "sportTypeId", "parentPK", "userProfileId"]) {
      expect(summary, key).not.toHaveProperty(key);
    }
    expect(Object.entries(summary).filter(([key, value]) => key !== "activityName" && typeof value !== "number")).toEqual([]);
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

  it("keeps the figures of effort by name, and none of the athlete's recovery or a figure Garmin adds later", () => {
    const effort = { activityTrainingLoad: 88, aerobicTrainingEffect: 3.1, anaerobicTrainingEffect: 0.4, hrTimeInZone_3: 1200, powerTimeInZone_2: 300, maxAvgPower_20: 250, fastestSplit_5000: 1500, normPower: 210, totalSets: 12, strokes: 900, minHR: 90 };
    const recovery = { differenceBodyBattery: -18, beginPotentialStamina: 90, endPotentialStamina: 70, minAvailableStamina: 40, avgRespirationRate: 15, maxRespirationRate: 28, recoveryHeartRate: 30, restingHeartRate: 48, waterEstimated: 700, bmrCalories: 90, maxTemperature: 21, hrvStatus: 5, trainingStatus: 7, readiness: 80, unknownMetric: 9 };
    const { summary } = parseActivity({ ...run, ...effort, ...recovery, summaryDTO: { ...recovery, trainingEffect: 2.9 } })!;
    expect(summary).toMatchObject(effort);
    expect(summary.trainingEffect).toBe(2.9);
    for (const key of Object.keys(recovery)) expect(summary, key).not.toHaveProperty(key);
  });

  it("caps how many fields one activity keeps", () => {
    const wide = Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`fastestSplit_${i}`, i]));
    const { summary } = parseActivity({ ...run, ...wide })!;
    expect(Object.keys(summary).length).toBeLessThanOrEqual(160);
  });
});

describe("activity detail", () => {
  const detail = {
    activityName: "Morning run with Anna", locationName: "Djurgården",
    summaryDTO: { directWorkoutRpe: 70, directWorkoutFeel: 50, minHR: 98, startLatitude: 59.3, userProfilePK: 5, aerobicTrainingEffectMessage: "IMPROVING_TEMPO", unknownMetric: 9, recoveryHeartRate: 30, beginPotentialStamina: 90, endPotentialStamina: 70, minAvailableStamina: 40 },
    splitSummaries: [
      { startLatitude: 59.3, distance: 1000.4, duration: 300.123, averageHR: 150, minHR: 140, calories: 60, intensityType: "ACTIVE", splitType: "INTERVAL_ACTIVE", noOfSplits: 4, wktPolygon: "x" },
      { duration: 60, distance: 0, intensityType: "REST", splitType: "not a word", note: "n" },
      "junk",
      {},
    ],
  };

  it("keeps the splits' numeric fields, the kind of split and how many it covers, a short list of figures from the summary, and the title", () => {
    expect(parseActivityDetail(detail)).toEqual({
      laps: [
        { duration: 300.12, distance: 1000.4, averageHR: 150, minHR: 140, calories: 60, noOfSplits: 4, intensityType: "ACTIVE", splitType: "INTERVAL_ACTIVE" },
        { duration: 60, distance: 0, intensityType: "REST" },
      ],
      extra: { directWorkoutRpe: 70, directWorkoutFeel: 50, minHR: 98 },
      name: "Morning run with Anna",
    });
    expect(JSON.stringify(parseActivityDetail(detail))).not.toMatch(/Djurg|59\.3|Polygon/);
  });

  it("reads laps from the older field names and returns nothing for a response without any", () => {
    expect(parseActivityDetail({ lapDTOs: [{ duration: 60 }] }).laps).toEqual([{ duration: 60 }]);
    expect(parseActivityDetail({ laps: [{ duration: 30 }] }).laps).toEqual([{ duration: 30 }]);
    expect(parseActivityDetail(null)).toEqual({ laps: [], extra: {} });
    expect(parseActivityDetail({ splitSummaries: "x" })).toEqual({ laps: [], extra: {} });
  });

  it("adds the detail only while the summary stays inside the table's bound, and takes its title only for a row that has none", () => {
    const row = parseActivity(run)!;
    const added = withDetail(row, parseActivityDetail(detail));
    expect(added.summary.laps).toHaveLength(2);
    expect(added.summary.directWorkoutRpe).toBe(70);
    expect(withDetail(row, { laps: [], extra: {}, name: "Another" }).summary["activityName"]).toBe("Morning run with Anna");
    const bare = { ...row, summary: { averageHR: 148 } };
    expect(withDetail(bare, { laps: [], extra: {}, name: "Intervals 6 x 800" }).summary["activityName"]).toBe("Intervals 6 x 800");
    const huge = Array.from({ length: 200 }, () => ({ lapIndex: 1, duration: 1.5 }));
    const crowded = { ...row, summary: { ...row.summary, filler: "x".repeat(ACTIVITY_SUMMARY_BYTES) } };
    expect(withDetail(crowded as typeof row, { laps: huge as never, extra: {} })).toBe(crowded);
    expect(withDetail(row, { laps: [], extra: {} }).summary).toEqual(row.summary);
  });
});

describe("the workout an activity was made from", () => {
  const workouts = [{
    index: 0, workoutName: "Intervals 6 x 800 m", timeCreated: "2026-12-01T05:00:00", sport: "RUNNING", manufacturer: "OTHER", workoutPhrase: "x",
    steps: [
      { stepIndex: 0, name: "Warm up", intensity: "WARMUP", durationType: "TIME", durationValue: 600, targetType: "OPEN", notes: "easy, with Anna" },
      { stepIndex: 1, intensity: "ACTIVE", durationType: "DISTANCE", durationValue: 800, targetType: "SPEED", targetValue: 0, targetValueLow: 3.9, targetValueHigh: 4.1 },
      { stepIndex: 2, intensity: "RECOVERY", durationType: "TIME", durationValue: 90, targetType: "OPEN" },
      { stepIndex: 3, durationType: "REPEAT_UNTIL_STEPS_CMPLT", durationValue: 1, targetValue: 6 },
      { stepIndex: 4, intensity: "COOLDOWN", durationType: "TIME", durationValue: 600, targetType: "OPEN" },
      "junk",
    ],
  }];

  it("keeps its name, its sport and each step's role, end and target, and neither the names nor the notes of the steps", () => {
    expect(parseActivityWorkouts(workouts)).toEqual({
      name: "Intervals 6 x 800 m", sport: "RUNNING",
      steps: [
        { stepIndex: 0, intensity: "WARMUP", durationType: "TIME", durationValue: 600, targetType: "OPEN" },
        { stepIndex: 1, intensity: "ACTIVE", durationType: "DISTANCE", durationValue: 800, targetType: "SPEED", targetValue: 0, targetValueLow: 3.9, targetValueHigh: 4.1 },
        { stepIndex: 2, intensity: "RECOVERY", durationType: "TIME", durationValue: 90, targetType: "OPEN" },
        { stepIndex: 3, durationType: "REPEAT_UNTIL_STEPS_CMPLT", durationValue: 1, targetValue: 6 },
        { stepIndex: 4, intensity: "COOLDOWN", durationType: "TIME", durationValue: 600, targetType: "OPEN" },
      ],
    });
    expect(JSON.stringify(parseActivityWorkouts(workouts))).not.toMatch(/Warm up|Anna|easy, with/);
  });

  it("is the first workout that has a name or steps, and nothing when Garmin gives none", () => {
    expect(parseActivityWorkouts([{}, { workoutName: "Long run" }, { workoutName: "Other" }])).toEqual({ name: "Long run" });
    expect(parseActivityWorkouts({ workouts: [{ steps: [{ intensity: "ACTIVE" }] }] })).toEqual({ steps: [{ intensity: "ACTIVE" }] });
    for (const none of [[], null, undefined, "x", {}, [null, 5, "x"], [{ workoutName: "  " }]]) expect(parseActivityWorkouts(none), JSON.stringify(none)).toBeNull();
    expect(parseActivityWorkouts([{ workoutName: "x", sport: "not a word", steps: Array.from({ length: 200 }, (_, i) => ({ stepIndex: i })) }])!.steps).toHaveLength(60);
  });

  it("marks a row as asked, with the workout when there is one, and only inside the table's bound", () => {
    const row = parseActivity(run)!;
    expect(withWorkout(row, null).summary).toEqual({ ...row.summary, workoutRead: 1 });
    expect(withWorkout(row, { name: "Long run" }).summary).toEqual({ ...row.summary, workoutRead: 1, workout: { name: "Long run" } });
    const nearly = { ...row, summary: { ...row.summary, filler: "x".repeat(ACTIVITY_SUMMARY_BYTES - 200) } };
    expect(withWorkout(nearly as typeof row, { name: "x".repeat(10), steps: Array.from({ length: 60 }, () => ({ stepIndex: 1, intensity: "ACTIVE", durationType: "TIME", durationValue: 600 })) }).summary).toEqual({ ...nearly.summary, workoutRead: 1 });
    const full = { ...row, summary: { ...row.summary, filler: "x".repeat(ACTIVITY_SUMMARY_BYTES) } };
    expect(withWorkout(full as typeof row, { name: "Long run" })).toBe(full);
  });
});

describe("what is not kept", () => {
  it("has no reader for sleep, variability, stress or a daily summary: the health of the athlete is not parsed or stored", async () => {
    const parse = await import("./parse");
    expect(Object.keys(parse).filter((name) => /daily|sleep|hrv|stress|health/i.test(name))).toEqual([]);
  });
});

describe("what migration 0174 strips", () => {
  it("is nothing the sync still keeps", () => {
    const sql = readFileSync(new URL("../../../../../packages/db/drizzle/0174_strip_garmin_recovery_from_activities.sql", import.meta.url), "utf8");
    const pattern = new RegExp(/!~\* '([^']+)'/.exec(sql)![1]!, "i");
    expect([...ACTIVITY_FIELDS, ...DETAIL_KEYS].filter((key) => pattern.test(key))).toEqual([]);
  });
});