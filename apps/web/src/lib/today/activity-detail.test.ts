import { describe, expect, it } from "vitest";
import type { WatchRule } from "@/lib/coach/garmin-modality";
import { watchLabel } from "./week-watch";
import { activityDetailOf, clock, type ActivityDetailView, type DetailProfile } from "./activity-detail";

const HELSINKI: DetailProfile = { timezone: "Europe/Helsinki", time_format: null, date_format: null, units: "metric" };

const row = (over: Record<string, unknown> = {}, summary: Record<string, unknown> = {}) => ({
  garmin_activity_id: 12345678901, started_at: "2026-12-11T14:05:00Z", sport: "running", duration_s: 2482, distance_m: 6664.1,
  summary, ...over,
});
const view = (input: unknown, profile: DetailProfile = HELSINKI, rules?: WatchRule[]): ActivityDetailView => {
  const made = activityDetailOf(input, profile, rules);
  if (!made) throw new Error("no view");
  return made;
};
const figure = (made: ActivityDetailView, label: string) => made.figures.find((entry) => entry.label === label)?.value;

const RUN = {
  movingDuration: 2477, averageSpeed: 2.7778, averageHR: 152, maxHR: 171, elevationGain: 33, calories: 543, activityTrainingLoad: 87.4,
  aerobicTrainingEffect: 3.46, anaerobicTrainingEffect: 0.6, avgPower: 331, normPower: 340, maxPower: 480, averageRunningCadenceInStepsPerMinute: 167.4,
  avgStrideLength: 108.9, directWorkoutRpe: 50,
  hrTimeInZone_1: 120, hrTimeInZone_2: 600, hrTimeInZone_3: 1200, hrTimeInZone_4: 500, hrTimeInZone_5: 62,
  fastestSplit_5000: 1700, fastestSplit_1000: 322, fastestSplit_1609: 540,
  laps: [
    { lapIndex: 1, duration: 600, distance: 1666.7, averageSpeed: 2.7778, averageHR: 140, averagePower: 300 },
    { lapIndex: 2, duration: 590.4, distance: 1700, averageSpeed: 2.8814, averageHR: 150, averagePower: 320 },
    { lapIndex: 3, duration: 612, distance: 1600, averageSpeed: 2.6, averageHR: 160 },
  ],
};

describe("a run's details", () => {
  const made = view(row({}, RUN));

  it("is named as its row in the week is, and says when it started in the athlete's zone", () => {
    expect(made.title).toBe(watchLabel("running", "2026-12-11T14:05:00Z", undefined, "Europe/Helsinki"));
    expect(made.title).toBe("Run");
    expect(made.id).toBe("12345678901");
    expect(made.when).toBe("Fri 11 Dec · 16:05");
    expect(made.startedAt).toBe("2026-12-11T14:05:00Z");
  });

  it("words the key figures in the units the watch stores them in", () => {
    expect(Object.fromEntries(made.figures.map((entry) => [entry.label, entry.value]))).toEqual({
      Duration: "41:22", Distance: "6.66 km", Pace: "6:00 /km", "Avg heart rate": "152 bpm", "Max heart rate": "171 bpm", "Elevation gain": "33 m", Calories: "543 kcal",
      "Training load": "87", "Aerobic effect": "3.5", "Anaerobic effect": "0.6", "Avg power": "331 W", "Normalised power": "340 W", "Max power": "480 W",
      Cadence: "167 spm", "Stride length": "1.09 m", Effort: "5",
    });
  });

  it("gives the time in each heart-rate zone, as text with each zone's share", () => {
    expect(made.zones!.items.map((zone) => [zone.label, zone.minutes])).toEqual([["Zone 1", "2 min"], ["Zone 2", "10 min"], ["Zone 3", "20 min"], ["Zone 4", "8 min"], ["Zone 5", "1 min"]]);
    expect(made.zones!.items.map((zone) => zone.share)).toEqual([4.8, 24.2, 48.3, 20.1, 2.5]);
    expect(made.zones!.total).toBe(2482);
  });

  it("lists the best efforts nearest first", () => {
    expect(made.bests).toEqual([{ label: "Fastest 1 km", value: "5:22" }, { label: "Fastest 1 mile", value: "9:00" }, { label: "Fastest 5 km", value: "28:20" }]);
  });

  it("tabulates the laps, leaving a cell empty where a lap has no figure", () => {
    expect(made.laps).toEqual({
      heads: ["Lap", "Time", "Distance", "Pace", "Heart rate", "Power"],
      rows: [["1", "10:00", "1.67 km", "6:00 /km", "140", "300"], ["2", "9:50", "1.70 km", "5:47 /km", "150", "320"], ["3", "10:12", "1.60 km", "6:25 /km", "160", ""]],
    });
  });

  it("shows moving time only when it differs notably from the duration", () => {
    expect(figure(made, "Moving time")).toBeUndefined();
    expect(figure(view(row({}, { ...RUN, movingDuration: 2200 })), "Moving time")).toBe("36:40");
    expect(figure(view(row({}, { ...RUN, movingDuration: 2430 })), "Moving time")).toBeUndefined();
  });
});

describe("a ride with power", () => {
  const ride = row({ sport: "virtual_ride", duration_s: 5430, distance_m: 38250 }, {
    movingDuration: 5000, averageSpeed: 7.05, averageHR: 131, avgPower: 196, normPower: 205, maxPower: 640, max20MinPower: 209.26, averageBikingCadenceInRevPerMinute: 86, trainingStressScore: 88, elevationGain: 0,
  });
  const made = view(ride);

  it("gives speed and not pace, the power figures with the best 20 minutes, and the moving time", () => {
    expect(made.title).toBe("Cycling");
    expect(Object.fromEntries(made.figures.map((entry) => [entry.label, entry.value]))).toEqual({
      Duration: "1:30:30", "Moving time": "1:23:20", Distance: "38.25 km", Speed: "25.4 km/h", "Avg heart rate": "131 bpm",
      "Avg power": "196 W", "Normalised power": "205 W", "Max power": "640 W", "Best 20 min power": "209 W", Cadence: "86 rpm",
    });
  });

  it("falls back to the 20-minute figure of the power curve", () => {
    expect(figure(view(row({ sport: "cycling" }, { maxAvgPower_1200: 188.4 })), "Best 20 min power")).toBe("188 W");
  });

  it("is in miles and mph for an athlete who uses them", () => {
    const imperial = view(ride, { ...HELSINKI, units: "imperial" });
    expect(figure(imperial, "Distance")).toBe("23.77 mi");
    expect(figure(imperial, "Speed")).toBe("15.8 mph");
  });
});

describe("a swim", () => {
  const swim = row({ sport: "lap_swimming", duration_s: 2924, distance_m: 1625 }, {
    averageSpeed: 0.556, averageHR: 118, strokes: 767, avgStrokes: 11.8, averageSwolf: 40, activeLengths: 65, poolLength: 2500, avgStrokeDistance: 0, averageSwimCadenceInStrokesPerMinute: 24,
    fastestSplit_100: 102, hrTimeInZone_2: 1800,
  });
  const made = view(swim);

  it("gives distance in metres, pace per 100 m and the pool figures, and leaves out a stroke distance of zero", () => {
    expect(made.title).toBe("Swim");
    expect(Object.fromEntries(made.figures.map((entry) => [entry.label, entry.value]))).toEqual({
      Duration: "48:44", Distance: "1625 m", Pace: "3:00 /100 m", "Avg heart rate": "118 bpm", Cadence: "24 strokes/min",
      "Pool length": "25 m", Lengths: "65", SWOLF: "40", Strokes: "767", "Strokes per length": "11.8",
    });
    expect(made.bests).toEqual([{ label: "Fastest 100 m", value: "1:42" }]);
  });

  it("keeps metres for a swim whatever the units are", () => {
    expect(figure(view(swim, { ...HELSINKI, units: "imperial" }), "Distance")).toBe("1625 m");
  });
});

describe("a strength workout", () => {
  const made = view(row({ sport: "strength_training", duration_s: 3000, distance_m: 0 }, { averageHR: 110, totalSets: 9, activeSets: 8, totalReps: 96, lapCount: 1, directWorkoutRpe: 0, averageSpeed: 0, calories: 0 }));

  it("gives sets and reps and no distance, pace, zero figure or rating of zero", () => {
    expect(made.title).toBe("Strength training");
    expect(Object.fromEntries(made.figures.map((entry) => [entry.label, entry.value]))).toEqual({ Duration: "50:00", "Avg heart rate": "110 bpm", Sets: "8", Reps: "96" });
    expect(made.zones).toBeNull();
    expect(made.bests).toEqual([]);
    expect(made.laps).toBeNull();
  });
});

describe("what is left out", () => {
  it("shows no figure the watch did not record, never a placeholder", () => {
    const made = view(row({ duration_s: null, distance_m: null }, {}));
    expect(made.figures).toEqual([]);
    expect(made.zones).toBeNull();
    expect(made.laps).toBeNull();
  });

  it("shows a rating only when the watch holds one: a whole ten, as the coach reads it", () => {
    expect(figure(view(row({}, { directWorkoutRpe: 70 })), "Effort")).toBe("7");
    expect(figure(view(row({}, { directWorkoutRpe: 55 })), "Effort")).toBeUndefined();
    expect(figure(view(row({}, {})), "Effort")).toBeUndefined();
  });

  it("shows laps only when there are at least two, and only the columns that have a figure", () => {
    expect(view(row({}, { laps: [{ lapIndex: 1, duration: 300 }] })).laps).toBeNull();
    expect(view(row({}, { laps: [{ lapIndex: 1, duration: 300 }, { lapIndex: 2, duration: 310 }] })).laps).toEqual({ heads: ["Lap", "Time"], rows: [["1", "5:00"], ["2", "5:10"]] });
  });

  it("gives a zone of under half a minute as under a minute and a zone with no time as none, in a bar of the zones that have time", () => {
    const made = view(row({}, { hrTimeInZone_1: 20, hrTimeInZone_2: 0, hrTimeInZone_3: 600 }));
    expect(made.zones!.items.map((zone) => zone.minutes)).toEqual(["<1 min", "0 min", "10 min", "0 min", "0 min"]);
    expect(made.zones!.items.map((zone) => zone.share)).toEqual([3.2, 0, 96.8, 0, 0]);
  });

  it("has no page for something that is not an activity, or has no start", () => {
    expect(activityDetailOf(null, HELSINKI)).toBeNull();
    expect(activityDetailOf([], HELSINKI)).toBeNull();
    expect(activityDetailOf(row({ garmin_activity_id: "abc" }), HELSINKI)).toBeNull();
    expect(activityDetailOf(row({ started_at: "never" }), HELSINKI)).toBeNull();
    expect(activityDetailOf(row({ garmin_activity_id: "12345678901" }), HELSINKI)!.id).toBe("12345678901");
  });

  it("reads a summary that is not an object as an empty one", () => {
    expect(view(row({ summary: null })).figures.map((entry) => entry.label)).toEqual(["Duration", "Distance", "Pace"]);
  });
});

describe("the day and the time", () => {
  const at = (profile: DetailProfile, startedAt = "2026-12-11T14:05:00Z") => view(row({ started_at: startedAt }), profile).when;

  it("are in the athlete's zone, so that the same instant is another time of day in another zone", () => {
    expect(at({ timezone: "UTC" })).toBe("Fri 11 Dec · 14:05");
    expect(at(HELSINKI)).toBe("Fri 11 Dec · 16:05");
    // Past midnight where the athlete lives, it is the next day.
    expect(at(HELSINKI, "2026-12-11T22:30:00Z")).toBe("Sat 12 Dec · 00:30");
  });

  it("follow the athlete's time format and date format", () => {
    expect(at({ timezone: "America/Chicago" })).toBe("Fri Dec 11 · 8:05 AM");
    expect(at({ ...HELSINKI, time_format: "12h", date_format: "mdy_short" })).toBe("Fri Dec 11 · 4:05 PM");
  });
});

describe("the name of a class", () => {
  it("is the name the athlete gave it, as in the week", () => {
    const rules: WatchRule[] = [{ sport: "indoor_cardio", otherwise: "hyrox", classes: [{ name: "gymnastics", weekday: "Wed", from: "17:00", to: "23:00" }] }];
    const started = "2026-12-09T15:30:00Z";
    expect(view(row({ sport: "indoor_cardio", started_at: started }), HELSINKI, rules).title).toBe("Gymnastics");
    expect(view(row({ sport: "indoor_cardio", started_at: started }), HELSINKI).title).toBe("Cardio");
  });
});

describe("a clock", () => {
  it("is minutes and seconds, and hours from an hour", () => {
    expect([clock(0), clock(59.6), clock(600), clock(3599), clock(3600), clock(5430)]).toEqual(["0:00", "1:00", "10:00", "59:59", "1:00:00", "1:30:30"]);
  });
});
