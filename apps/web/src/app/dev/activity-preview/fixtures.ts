import type { DetailProfile } from "@/lib/today/activity-detail";

/** The athlete the preview is for: where they live, how they read time, and their units. */
export const previewProfile: DetailProfile = { timezone: "Europe/Helsinki", time_format: "24h", date_format: "dmy_short", units: "metric" };

export type PreviewSport = "run" | "ride" | "swim" | "strength";

const base = { garmin_activity_id: 22334455667 };

/** `garmin_activities` rows as the sync stores them, with made-up figures. */
export const previewRows: Record<PreviewSport, Record<string, unknown>> = {
  run: {
    ...base, started_at: "2026-12-11T14:05:00Z", sport: "running", duration_s: 3012, distance_m: 8420.4,
    summary: {
      movingDuration: 2960, averageSpeed: 2.795, maxSpeed: 4.1, averageHR: 154, maxHR: 176, elevationGain: 62, calories: 640, activityTrainingLoad: 112.3,
      aerobicTrainingEffect: 3.6, anaerobicTrainingEffect: 1.2, avgPower: 318, normPower: 326, maxPower: 512, averageRunningCadenceInStepsPerMinute: 168.5, avgStrideLength: 106.4,
      directWorkoutRpe: 60,
      hrTimeInZone_1: 140, hrTimeInZone_2: 760, hrTimeInZone_3: 1480, hrTimeInZone_4: 540, hrTimeInZone_5: 92,
      fastestSplit_1000: 326, fastestSplit_1609: 541, fastestSplit_5000: 1738,
      laps: [
        { lapIndex: 1, duration: 360, distance: 1000, averageSpeed: 2.78, averageHR: 141, averagePower: 301 },
        { lapIndex: 2, duration: 351, distance: 1000, averageSpeed: 2.85, averageHR: 149, averagePower: 312 },
        { lapIndex: 3, duration: 357, distance: 1000, averageSpeed: 2.8, averageHR: 154, averagePower: 316 },
        { lapIndex: 4, duration: 349, distance: 1000, averageSpeed: 2.87, averageHR: 158, averagePower: 322 },
        { lapIndex: 5, duration: 355, distance: 1000, averageSpeed: 2.82, averageHR: 161, averagePower: 325 },
        { lapIndex: 6, duration: 352, distance: 1000, averageSpeed: 2.84, averageHR: 163, averagePower: 329 },
        { lapIndex: 7, duration: 348, distance: 1000, averageSpeed: 2.87, averageHR: 166, averagePower: 333 },
        { lapIndex: 8, duration: 340, distance: 1000, averageSpeed: 2.94, averageHR: 170, averagePower: 341 },
        { lapIndex: 9, duration: 163, distance: 420.4, averageSpeed: 2.58, averageHR: 168, averagePower: 330 },
      ],
    },
  },
  ride: {
    ...base, garmin_activity_id: 22334455668, started_at: "2026-12-10T05:40:00Z", sport: "virtual_ride", duration_s: 5430, distance_m: 38250,
    summary: {
      movingDuration: 5390, averageSpeed: 7.05, maxSpeed: 12.4, averageHR: 138, maxHR: 168, elevationGain: 214, calories: 880, activityTrainingLoad: 134.8,
      aerobicTrainingEffect: 3.9, anaerobicTrainingEffect: 0.4, avgPower: 196, normPower: 205, maxPower: 642, max20MinPower: 209.3, averageBikingCadenceInRevPerMinute: 86, maxBikingCadenceInRevPerMinute: 121,
      trainingStressScore: 88, intensityFactor: 0.82,
      hrTimeInZone_1: 480, hrTimeInZone_2: 2700, hrTimeInZone_3: 1500, hrTimeInZone_4: 650, hrTimeInZone_5: 100,
    },
  },
  swim: {
    ...base, garmin_activity_id: 22334455669, started_at: "2026-12-09T15:10:00Z", sport: "lap_swimming", duration_s: 2924, distance_m: 1625,
    summary: {
      movingDuration: 2790, averageSpeed: 0.582, maxSpeed: 0.94, averageHR: 121, maxHR: 148, calories: 410, activityTrainingLoad: 58.2, aerobicTrainingEffect: 2.9, anaerobicTrainingEffect: 0,
      strokes: 767, avgStrokes: 11.8, averageSwolf: 42, activeLengths: 65, poolLength: 2500, averageSwimCadenceInStrokesPerMinute: 24,
      hrTimeInZone_1: 620, hrTimeInZone_2: 1500, hrTimeInZone_3: 640, hrTimeInZone_4: 120, hrTimeInZone_5: 0,
      fastestSplit_100: 104,
    },
  },
  strength: {
    ...base, garmin_activity_id: 22334455670, started_at: "2026-12-11T13:20:00Z", sport: "strength_training", duration_s: 3480, distance_m: 0,
    summary: {
      movingDuration: 3480, averageHR: 112, maxHR: 158, calories: 412, activityTrainingLoad: 41.6, aerobicTrainingEffect: 1.8, anaerobicTrainingEffect: 0.9, totalSets: 22, activeSets: 20, totalReps: 188,
      hrTimeInZone_1: 900, hrTimeInZone_2: 1500, hrTimeInZone_3: 800, hrTimeInZone_4: 220, hrTimeInZone_5: 60,
    },
  },
};
