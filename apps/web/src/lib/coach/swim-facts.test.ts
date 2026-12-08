import { describe, expect, it } from "vitest";
import { EFFORT_RECENT_WEEKS, EFFORT_WEEKS } from "./effort-facts";
import { currentPoolFromExport, planPoolM, poolsDiffer, poolToPlanFor, recentSwimsFromExport, statedPoolFromIntake, swimFromExport } from "./swim-facts";

// A Tuesday: the week of Monday 2026-11-23 has begun and is not a week yet.
const EXPORTED_AT = "2026-11-24T10:00:00Z";
type Swim = { day: string; sport?: string; minutes: number; metres?: number; movingMinutes?: number; pool?: number; at?: string; summary?: Record<string, unknown> };
const exportOf = (swims: Swim[], timezone = "UTC") => ({
  exported_at: EXPORTED_AT, profile: { timezone },
  garmin_activities: swims.map((swim) => ({
    started_at: swim.at ?? `${swim.day}T07:00:00Z`, sport: swim.sport ?? "lap_swimming", duration_s: swim.minutes * 60, distance_m: swim.metres ?? 1000,
    summary: { ...(swim.movingMinutes !== undefined ? { movingDuration: swim.movingMinutes * 60 } : {}), ...(swim.pool !== undefined ? { poolLength: swim.pool } : {}), ...swim.summary },
  })),
});
const week = (raw: ReturnType<typeof exportOf>, weekStart: string) => swimFromExport(raw)!.weeks.find((entry) => entry.weekStart === weekStart)!;

describe("the pool the athlete swims in now, from the watch", () => {
  it("is the pool of the latest pool swim that recorded its length, in metres, whatever order the swims come in", () => {
    const swims: Swim[] = [{ day: "2026-11-10", minutes: 40, pool: 5000 }, { day: "2026-11-20", minutes: 40, pool: 2500 }];
    expect(currentPoolFromExport(exportOf(swims))).toBe(25);
    expect(currentPoolFromExport(exportOf([...swims].reverse()))).toBe(25);
    expect(currentPoolFromExport(exportOf([{ day: "2026-11-10", minutes: 40, pool: 2500 }, { day: "2026-11-20", minutes: 40, pool: 5000 }]))).toBe(50);
  });

  it("is read as the watch gives it: centimetres, a figure already in metres, and a 25-yard pool; and not a length no pool has", () => {
    expect(currentPoolFromExport(exportOf([{ day: "2026-11-10", minutes: 40, pool: 25 }]))).toBe(25);
    expect(currentPoolFromExport(exportOf([{ day: "2026-11-10", minutes: 40, pool: 2286 }]))).toBe(22.9);
    expect(currentPoolFromExport(exportOf([{ day: "2026-11-10", minutes: 40, pool: 100 }]))).toBeNull();
    expect(currentPoolFromExport(exportOf([{ day: "2026-11-10", minutes: 40, pool: 0 }]))).toBeNull();
  });

  it("leaves out open water and a swim that did not record its pool, and takes the latest that did", () => {
    const swims: Swim[] = [{ day: "2026-11-10", minutes: 40, pool: 2500 }, { day: "2026-11-20", minutes: 40, sport: "open_water_swimming", pool: 5000 }, { day: "2026-11-22", minutes: 40 }];
    expect(currentPoolFromExport(exportOf(swims))).toBe(25);
    expect(currentPoolFromExport(exportOf(swims.slice(1)))).toBeNull();
  });

  it("is from the last 12 weeks only: a swim before them is no record of the pool, and one on their first day is", () => {
    expect(currentPoolFromExport(exportOf([{ day: "2026-08-30", minutes: 40, pool: 2500 }]))).toBeNull();
    expect(currentPoolFromExport(exportOf([{ day: "2026-08-31", minutes: 40, pool: 2500 }]))).toBe(25);
    expect(currentPoolFromExport({ ...exportOf([{ day: "2026-11-10", minutes: 40, pool: 2500 }]), exported_at: null })).toBeNull();
    expect(currentPoolFromExport(exportOf([]))).toBeNull();
  });
});

describe("the pool swims are written for", () => {
  const swim = (day: string, pool: number) => ({ day, minutes: 40, pool });
  const stated = (poolM: number, reportedOn: string, over: Record<string, unknown> = {}) => ({ swimming: { pool: { value: `${poolM} m`, lengthM: poolM, provenance: "reported", reportedOn, ...over } } });

  it("is the pool they said they swim in from the day they said it, and the watch's when it has recorded a swim after they said it in another length: one input, the day", () => {
    const watch = exportOf([swim("2026-11-10", 5000)]);
    expect(poolToPlanFor(watch, stated(25, "2026-11-20"))).toEqual({ poolM: 25, basis: "stated" });
    expect(poolToPlanFor(watch, stated(25, "2026-11-10"))).toEqual({ poolM: 25, basis: "stated" });
    expect(poolToPlanFor(watch, stated(25, "2026-11-09"))).toEqual({ poolM: 50, basis: "record" });
    expect(poolToPlanFor(watch, stated(50, "2026-11-05"))).toEqual({ poolM: 50, basis: "stated" });
    // A day they gave is the first day of the pool: a swim on it in another length is after what they said.
    expect(poolToPlanFor(watch, stated(25, "2026-11-01", { from: "2026-11-10" }))).toEqual({ poolM: 50, basis: "record" });
  });

  it("is held for the day they gave when it has not come, and is the pool when the watch has none", () => {
    expect(poolToPlanFor(exportOf([swim("2026-11-10", 5000)]), stated(25, "2026-11-20", { from: "2026-12-01" }))).toEqual({ poolM: 50, basis: "record" });
    expect(poolToPlanFor(exportOf([]), stated(25, "2026-11-20", { from: "2026-12-01" }))).toBeNull();
    expect(poolToPlanFor(exportOf([]), stated(25, "2026-11-20"))).toEqual({ poolM: 25, basis: "stated" });
    expect(poolToPlanFor(exportOf([]), {})).toBeNull();
  });

  it("is only a pool they reported, as a length: an inferred one or a text with no length is not what they said", () => {
    expect(statedPoolFromIntake({ swimming: { pool: { value: "25 m", provenance: "inferred" } } })).toBeNull();
    expect(statedPoolFromIntake({ swimming: { pool: { value: "25 m", provenance: "reported", reportedOn: "2026-11-20" } } })).toBeNull();
    expect(statedPoolFromIntake(stated(25, "2026-11-20"))).toEqual({ poolM: 25, from: "2026-11-20", laterFrom: "2026-11-21" });
    expect(statedPoolFromIntake(stated(25, "2026-11-20", { from: "2026-12-01" }))).toEqual({ poolM: 25, from: "2026-12-01", laterFrom: "2026-12-01" });
  });

  it("is the pool a swimming plan was written for, from its course, in metres: a plan in yards is 22.86 m, and a course that is no pool length is none", () => {
    const course = (numerator: number, denominator: number, unit: string) => ({ definition: { setup: { course: { numerator, denominator, unit } } } });
    expect(planPoolM(course(25, 1, "m"))).toBe(25);
    expect(planPoolM(course(50, 1, "m"))).toBe(50);
    expect(planPoolM(course(25, 1, "yd"))).toBe(22.86);
    expect(planPoolM(course(100, 3, "m"))).toBe(33.33);
    expect(planPoolM(course(3, 1, "m"))).toBeNull();
    expect(planPoolM(course(25, 0, "m"))).toBeNull();
    expect(planPoolM(course(25, 1, "lengths"))).toBeNull();
    expect(planPoolM({ definition: {} })).toBeNull();
    expect(poolsDiffer(25, 25.1)).toBe(false);
    expect(poolsDiffer(22.86, 25)).toBe(true);
  });
});

describe("what the athlete's recent swims were like, from the watch", () => {
  const recent = (swims: Swim[]) => recentSwimsFromExport(exportOf(swims));

  it("is the median of the swims of the last four weeks, with the shortest and longest, and the weekdays they were on", () => {
    expect(recent([
      { day: "2026-11-02", minutes: 30, metres: 1000, pool: 2500 }, { day: "2026-11-10", minutes: 40, metres: 1500, pool: 2500 }, { day: "2026-11-20", minutes: 50, metres: 2000, pool: 2500 },
    ])).toEqual({ swims: 3, weeks: EFFORT_RECENT_WEEKS, medianMetres: 1500, medianMinutes: 40, shortestMetres: 1000, longestMetres: 2000, weekdays: [1, 2, 5] });
    // The weekdays are in the order of the week and not of the swims: Friday came before Monday.
    expect(recent([{ day: "2026-11-06", minutes: 30, metres: 1000 }, { day: "2026-11-09", minutes: 30, metres: 1000 }])).toMatchObject({ weekdays: [1, 5] });
    // An even number of swims has the median between the two in the middle.
    expect(recent([{ day: "2026-11-10", minutes: 30, metres: 1000, pool: 2500 }, { day: "2026-11-12", minutes: 50, metres: 1500, pool: 2500 }])).toMatchObject({ swims: 2, medianMetres: 1250, medianMinutes: 40, weekdays: [2, 4] });
  });

  it("is of pool swims in the last four weeks only: open water and the swims before them are left out, and none at all is no record", () => {
    expect(recent([{ day: "2026-11-10", minutes: 30, metres: 1000 }, { day: "2026-11-12", minutes: 90, metres: 4000, sport: "open_water_swimming" }, { day: "2026-10-20", minutes: 90, metres: 5000 }])).toMatchObject({ swims: 1, medianMetres: 1000, longestMetres: 1000 });
    expect(recent([{ day: "2026-10-20", minutes: 90, metres: 5000 }])).toBeNull();
    expect(recent([{ day: "2026-10-26", minutes: 30, metres: 1000 }])).toMatchObject({ swims: 1 });
    expect(recent([])).toBeNull();
    expect(recentSwimsFromExport({ ...exportOf([{ day: "2026-11-10", minutes: 30, metres: 1000 }]), exported_at: null })).toBeNull();
  });

  it("counts a swim that recorded no distance as a swim and leaves it out of the metres, which are unknown when none recorded any", () => {
    expect(recent([{ day: "2026-11-10", minutes: 30, metres: 1000 }, { day: "2026-11-12", minutes: 40, metres: 0 }])).toMatchObject({ swims: 2, medianMetres: 1000, shortestMetres: 1000, longestMetres: 1000, medianMinutes: 35 });
    expect(recent([{ day: "2026-11-12", minutes: 40, metres: 0 }])).toMatchObject({ swims: 1, medianMetres: null, shortestMetres: null, longestMetres: null });
  });
});

describe("how much was swum and how fast, from the watch", () => {
  it("gives the complete weeks only, oldest first, with the weeks nobody swam in, and metres, recorded time and the time spent swimming for each", () => {
    const raw = exportOf([
      { day: "2026-11-10", minutes: 40, metres: 1500, movingMinutes: 30, pool: 2500 },
      { day: "2026-11-12", minutes: 35, metres: 1000, movingMinutes: 20, pool: 2500 },
      { day: "2026-11-23", minutes: 50, metres: 2000, movingMinutes: 40, pool: 2500 },
    ]);
    const swim = swimFromExport(raw)!;
    expect(swim.weeks).toHaveLength(EFFORT_WEEKS);
    expect(swim.weeks.at(-1)!.weekStart).toBe("2026-11-16");
    expect(week(raw, "2026-11-09")).toEqual({ weekStart: "2026-11-09", swims: 2, openWaterSwims: 0, metres: 2500, minutes: 75, movingMinutes: 50, restPct: 33, pacePer100m: 120, poolLengthsM: [25] });
    expect(week(raw, "2026-11-16")).toMatchObject({ swims: 0, metres: 0, minutes: 0, movingMinutes: null, restPct: null, pacePer100m: null, poolLengthsM: [] });
    // The Monday of the week in progress is in no week given, and is not in the pace either.
    expect(swim.weeks.reduce((sum, entry) => sum + entry.metres, 0)).toBe(2500);
    expect(swim.pace).toMatchObject({ recentSwims: 2 });
  });

  it("takes pace from the time spent swimming and not the time recorded: the same swim with more rest is not a slower one", () => {
    const tight = week(exportOf([{ day: "2026-11-10", minutes: 25, metres: 1000, movingMinutes: 20, pool: 2500 }]), "2026-11-09");
    const rested = week(exportOf([{ day: "2026-11-10", minutes: 40, metres: 1000, movingMinutes: 20, pool: 2500 }]), "2026-11-09");
    expect(tight.pacePer100m).toBe(120);
    expect(rested.pacePer100m).toBe(120);
    expect([tight.restPct, rested.restPct]).toEqual([20, 50]);
  });

  it("gives no pace for a swim that did not record the time spent swimming, and does not fall back to the recorded time; a moving time above the recorded one is not taken either", () => {
    const missing = week(exportOf([{ day: "2026-11-10", minutes: 40, metres: 1000, pool: 2500 }]), "2026-11-09");
    expect(missing).toMatchObject({ swims: 1, metres: 1000, minutes: 40, movingMinutes: null, restPct: null, pacePer100m: null });
    const over = week(exportOf([{ day: "2026-11-10", minutes: 40, metres: 1000, movingMinutes: 55, pool: 2500 }]), "2026-11-09");
    expect(over).toMatchObject({ metres: 1000, movingMinutes: null, pacePer100m: null });
    const nothing = week(exportOf([{ day: "2026-11-10", minutes: 40, metres: 0, movingMinutes: 30, pool: 2500 }]), "2026-11-09");
    expect(nothing).toMatchObject({ swims: 1, metres: 0, pacePer100m: null, movingMinutes: 30 });
    expect(week(exportOf([{ day: "2026-11-10", minutes: 40, metres: -50, movingMinutes: 30, pool: 2500 }]), "2026-11-09")).toMatchObject({ metres: 0, pacePer100m: null });
  });

  it("counts open water in the metres and gives it no pace and no rest", () => {
    const raw = exportOf([
      { day: "2026-11-10", sport: "open_water_swimming", minutes: 30, metres: 1000, movingMinutes: 30 },
      { day: "2026-11-11", minutes: 30, metres: 1000, movingMinutes: 20, pool: 2500 },
    ]);
    expect(week(raw, "2026-11-09")).toMatchObject({ swims: 2, openWaterSwims: 1, metres: 2000, minutes: 60, movingMinutes: 20, restPct: 33, pacePer100m: 120, poolLengthsM: [25] });
    const only = week(exportOf([{ day: "2026-11-10", sport: "open_water_swimming", minutes: 30, metres: 1000, movingMinutes: 30 }]), "2026-11-09");
    expect(only).toMatchObject({ openWaterSwims: 1, pacePer100m: null, restPct: null, poolLengthsM: [] });
    expect(swimFromExport(exportOf([{ day: "2026-11-10", sport: "open_water_swimming", minutes: 30, movingMinutes: 30 }]))!.pace).toBeNull();
    // An open-water swim is no pool swim even when the watch recorded a pool length for it, and does not stand in for the latest pool swim.
    const later = exportOf([{ day: "2026-11-10", minutes: 30, metres: 1000, movingMinutes: 20, pool: 2500 }, { day: "2026-11-12", sport: "open_water_swimming", minutes: 30, metres: 1000, movingMinutes: 30, pool: 5000 }]);
    expect(swimFromExport(later)!.pace).toMatchObject({ poolLengthM: 25, recentSwims: 1 });
  });

  it("reads the pool length in metres from centimetres and from metres, and drops a length no pool has", () => {
    const lengths = (pool: number) => week(exportOf([{ day: "2026-11-10", minutes: 30, movingMinutes: 20, pool }]), "2026-11-09").poolLengthsM;
    expect(lengths(2500)).toEqual([25]);
    expect(lengths(5000)).toEqual([50]);
    expect(lengths(25)).toEqual([25]);
    expect(lengths(3333)).toEqual([33.3]);
    expect(lengths(5)).toEqual([]);
    expect(lengths(900000)).toEqual([]);
    expect(week(exportOf([{ day: "2026-11-10", minutes: 30, movingMinutes: 20, pool: 2500 }, { day: "2026-11-11", minutes: 30, movingMinutes: 20, pool: 5000 }]), "2026-11-09").poolLengthsM).toEqual([25, 50]);
  });

  it("sets the recent weeks against the weeks before only in the pool length of the latest swim, and says how many swims each rests on and how far one swim differs from another", () => {
    const raw = exportOf([
      // Earlier, in a 50 m pool: not set against 25 m swims.
      { day: "2026-09-08", minutes: 30, metres: 1000, movingMinutes: 18, pool: 5000 },
      // Earlier, in the 25 m pool.
      { day: "2026-10-06", minutes: 30, metres: 1000, movingMinutes: 22, pool: 2500 },
      { day: "2026-10-13", minutes: 30, metres: 1000, movingMinutes: 24, pool: 2500 },
      // Recent: the last four complete weeks start on 2026-10-26.
      { day: "2026-10-26", minutes: 30, metres: 1000, movingMinutes: 20, pool: 2500 },
      { day: "2026-11-10", minutes: 30, metres: 1000, movingMinutes: 21, pool: 2500 },
      { day: "2026-11-17", minutes: 30, metres: 1000, movingMinutes: 19, pool: 2500 },
    ]);
    expect(EFFORT_RECENT_WEEKS).toBe(4);
    expect(swimFromExport(raw)!.pace).toEqual({ poolLengthM: 25, recent: 120, earlier: 138, recentSwims: 3, earlierSwims: 2, rangePer100m: { fastest: 114, slowest: 144 } });
  });

  it("takes the pool the athlete swims in now from the latest pool swim that recorded its length, even when that swim recorded no time spent swimming", () => {
    const raw = exportOf([
      { day: "2026-11-10", minutes: 30, metres: 1000, movingMinutes: 20, pool: 2500 },
      // A later swim in a 50 m pool with no moving time: the 25 m swims are no longer the pool he is in.
      { day: "2026-11-17", minutes: 30, metres: 1000, pool: 5000 },
    ]);
    expect(swimFromExport(raw)!.pace).toBeNull();
    // Two swims on one day: the later one by the time of day is the latest.
    const sameDay = exportOf([{ day: "2026-11-17", at: "2026-11-17T06:00:00Z", minutes: 30, movingMinutes: 20, pool: 2500 }, { day: "2026-11-17", at: "2026-11-17T18:00:00Z", minutes: 30, movingMinutes: 20, pool: 5000 }]);
    expect(swimFromExport(sameDay)!.pace).toMatchObject({ poolLengthM: 50 });
  });

  it("keeps a moving time that is a rounding above the recorded time to it, so that no week has less than no rest", () => {
    const raw = exportOf([{ day: "2026-11-10", minutes: 40, metres: 1000, movingMinutes: 40.5, pool: 2500 }]);
    expect(week(raw, "2026-11-09")).toMatchObject({ restPct: 0, movingMinutes: 40, pacePer100m: 240 });
  });

  it("counts the weeks on the athlete's calendar, so that the weekend the export falls on is the same weekend where they live", () => {
    // 22:30 UTC on Sunday 2026-11-22 is Monday 2026-11-23 in Helsinki: the week of the 16th is complete there, with both swims in it, and in UTC it is the week in progress.
    const raw = (timezone: string) => ({ ...exportOf([{ day: "2026-11-20", minutes: 30, movingMinutes: 20, pool: 2500 }, { day: "2026-11-22", at: "2026-11-22T21:30:00Z", minutes: 30, movingMinutes: 20, pool: 2500 }], timezone), exported_at: "2026-11-22T22:30:00Z" });
    const helsinki = swimFromExport(raw("Europe/Helsinki"))!;
    expect(helsinki.weeks.at(-1)).toMatchObject({ weekStart: "2026-11-16", swims: 2 });
    expect(swimFromExport(raw("UTC"))).toBeNull();
  });

  it("has no earlier pace when every earlier swim was in another pool, rather than setting 25 m against 50 m", () => {
    const raw = exportOf([{ day: "2026-09-08", minutes: 30, movingMinutes: 18, pool: 5000 }, { day: "2026-11-10", minutes: 30, movingMinutes: 21, pool: 2500 }]);
    expect(swimFromExport(raw)!.pace).toMatchObject({ poolLengthM: 25, recent: 126, earlier: null, recentSwims: 1, earlierSwims: 0 });
  });

  it("has no pace comparison when no pool swim recorded both the pool length and the time spent swimming", () => {
    expect(swimFromExport(exportOf([{ day: "2026-11-10", minutes: 30, movingMinutes: 20 }]))!.pace).toBeNull();
    expect(swimFromExport(exportOf([{ day: "2026-11-10", minutes: 30, pool: 2500 }]))!.pace).toBeNull();
  });

  it("is dated by the athlete's own calendar, and reads only swims: not running, riding or an activity the athlete has not said what it is", () => {
    // 23:30 UTC on Sunday 2026-11-15 is already Monday 2026-11-16 in Helsinki.
    const late = { at: "2026-11-15T23:30:00Z", day: "2026-11-15", minutes: 30, movingMinutes: 20, pool: 2500 };
    expect(week(exportOf([late]), "2026-11-09").swims).toBe(1);
    expect(week(exportOf([late], "Europe/Helsinki"), "2026-11-16").swims).toBe(1);
    const others = exportOf([{ day: "2026-11-10", sport: "running", minutes: 30, movingMinutes: 30 }, { day: "2026-11-11", sport: "cycling", minutes: 30, movingMinutes: 30 }, { day: "2026-11-12", sport: "indoor_cardio", minutes: 30, movingMinutes: 30 }]);
    expect(swimFromExport(others)).toBeNull();
  });

  it("has nothing for an export with no swim in the weeks, or with no date", () => {
    expect(swimFromExport(exportOf([]))).toBeNull();
    expect(swimFromExport(exportOf([{ day: "2025-01-10", minutes: 30, movingMinutes: 20 }]))).toBeNull();
    expect(swimFromExport({})).toBeNull();
  });
});
