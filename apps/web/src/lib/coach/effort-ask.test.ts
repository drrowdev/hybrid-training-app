import { describe, expect, it } from "vitest";
import { activityIdOf, EFFORT_ASK_DAYS, EFFORT_ASK_LIMIT, EFFORT_ASK_MIN_MINUTES, effortAsks, watchRpeOf } from "./effort-ask";
import type { WatchRule } from "./garmin-modality";

// 10 December 2026 is a Thursday.
const TODAY = "2026-12-10";
const activity = (over: Record<string, unknown> = {}) => ({ garmin_activity_id: 20_111_222_333, started_at: "2026-12-09T07:00:00Z", sport: "running", duration_s: 2880, summary: {}, ...over });
const session = (over: Record<string, unknown> = {}) => ({ id: "s1", performed_at: "2026-12-09T07:10:00Z", completed_at: "2026-12-09T08:00:00Z", deleted_at: null, duration_min: 48, session_rpe: 6, ...over });
const asked = (activities: Record<string, unknown>[], over: Partial<Parameters<typeof effortAsks>[0]> = {}) =>
  effortAsks({ activities, sessions: [], cardio: [], sets: [], marked: new Set(), timeZone: "UTC", today: TODAY, ...over });
const one = (over: Record<string, unknown> = {}, input: Partial<Parameters<typeof effortAsks>[0]> = {}) => asked([activity(over)], input);

describe("the runs and rides the athlete is asked to rate", () => {
  it("is a run or ride of the watch with its id, the day it was on where they live, its sport and its length in minutes", () => {
    expect(one()).toEqual([{ activityId: "20111222333", date: "2026-12-09", modality: "run", minutes: 48, startedAt: "2026-12-09T07:00:00Z" }]);
    expect(one({ sport: "cycling", duration_s: 5700 })[0]).toMatchObject({ modality: "bike", minutes: 95 });
    expect(one({ garmin_activity_id: "20111222333" })).toHaveLength(1);
  });

  it("is the last days up to today and no others: each at its own edge", () => {
    expect(EFFORT_ASK_DAYS).toBe(7);
    expect(one({ started_at: "2026-12-10T20:00:00Z" })).toHaveLength(1);
    expect(one({ started_at: "2026-12-03T00:30:00Z" })).toHaveLength(1);
    expect(one({ started_at: "2026-12-02T23:30:00Z" })).toEqual([]);
    expect(one({ started_at: "2026-12-11T00:30:00Z" })).toEqual([]);
    expect(one({ started_at: "not a time" })).toEqual([]);
  });

  it("takes the day where the athlete lives: an activity after midnight there is on the next day, at either edge", () => {
    expect(one({ started_at: "2026-12-02T22:30:00Z" })).toEqual([]);
    expect(one({ started_at: "2026-12-02T22:30:00Z" }, { timeZone: "Europe/Helsinki" })[0]).toMatchObject({ date: "2026-12-03" });
    expect(one({ started_at: "2026-12-10T23:30:00Z" })[0]).toMatchObject({ date: "2026-12-10" });
    expect(one({ started_at: "2026-12-10T23:30:00Z" }, { timeZone: "Europe/Helsinki" })).toEqual([]);
    const late = "2026-12-11T04:00:00Z";
    expect(one({ started_at: late }, { timeZone: "America/Los_Angeles", sessions: [session({ performed_at: late, completed_at: "2026-12-11T05:00:00Z" })] })).toEqual([]);
  });

  it("is of at least the shortest length: varying only that", () => {
    expect(EFFORT_ASK_MIN_MINUTES).toBe(15);
    expect(one({ duration_s: 900 })).toHaveLength(1);
    expect(one({ duration_s: 899 })).toEqual([]);
    expect(one({ duration_s: null })).toEqual([]);
  });

  it("is a run or a ride and no other sport: varying only that", () => {
    for (const sport of ["running", "trail_running", "treadmill_running"]) expect(one({ sport })[0]?.modality, sport).toBe("run");
    for (const sport of ["cycling", "indoor_cycling", "mountain_biking"]) expect(one({ sport })[0]?.modality, sport).toBe("bike");
    for (const sport of ["lap_swimming", "strength_training", "walking", "rowing", "hyrox", "yoga"]) expect(one({ sport }), sport).toEqual([]);
  });

  it("takes a run for what the athlete's watch rules say it is: a run in the slot of a class is the class", () => {
    const rules: WatchRule[] = [{ sport: "running", classes: [{ name: "Class", weekday: "Wed", from: "18:00", to: "20:00" }], otherwise: "run" }];
    expect(one({ started_at: "2026-12-09T18:30:00Z" }, { rules })).toEqual([]);
    expect(one({ started_at: "2026-12-09T17:00:00Z" }, { rules })).toHaveLength(1);
    expect(one({ started_at: "2026-12-09T18:30:00Z" })).toHaveLength(1);
  });

  it("is one the watch holds no rating for: a figure the watch could not have written is not a rating", () => {
    expect(one({ summary: { directWorkoutRpe: 50 } })).toEqual([]);
    expect(one({ summary: { directWorkoutRpe: 0 } })).toEqual([]);
    expect(one({ summary: { directWorkoutRpe: 55 } })).toHaveLength(1);
    expect(one({ summary: { directWorkoutRpe: 110 } })).toHaveLength(1);
    expect(one({ summary: { directWorkoutRpe: "50" } })).toHaveLength(1);
    expect(one({ summary: { directWorkoutRpe: null } })).toHaveLength(1);
    expect(one({ summary: null })).toHaveLength(1);
    // The feel is another question, and is not read.
    expect(one({ summary: { directWorkoutFeel: 50 } })).toHaveLength(1);
  });

  it("is not one the athlete has an app session with an effort of its own for, whether the session starts at the watch's start or is of the same day and about the same length: varying only that", () => {
    expect(one({}, { sessions: [session()] })).toEqual([]);
    expect(one({}, { sessions: [session({ session_rpe: null })] })).toHaveLength(1);
    expect(one({}, { sessions: [session({ session_rpe: "6.5" })] })).toEqual([]);
    expect(one({}, { sessions: [session({ performed_at: "2026-12-09T11:00:00Z" })] })).toHaveLength(1);
    expect(one({}, { sessions: [session({ completed_at: null })] })).toHaveLength(1);
    expect(one({}, { sessions: [session({ deleted_at: "2026-12-09T09:00:00Z" })] })).toHaveLength(1);
    // A cardio-only session of the same sport and day, logged by hand when the watch had not synced, is the activity.
    const byHand = { sessions: [session({ performed_at: "2026-12-09T20:00:00Z" })], cardio: [{ session_id: "s1", modality: "run", duration_sec: 2700 }] };
    expect(one({}, byHand)).toEqual([]);
    expect(one({}, { ...byHand, sets: [{ session_id: "s1" }] })).toHaveLength(1);
    expect(one({}, { ...byHand, cardio: [{ session_id: "s1", modality: "run", duration_sec: 600 }] })).toHaveLength(1);
  });

  it("is not one the athlete rated or put aside: varying only that", () => {
    expect(one({}, { marked: new Set(["20111222333"]) })).toEqual([]);
    expect(one({}, { marked: new Set(["20111222334"]) })).toHaveLength(1);
  });

  it("is the newest first and at most three, or as many as asked for", () => {
    expect(EFFORT_ASK_LIMIT).toBe(3);
    const days = ["2026-12-04", "2026-12-08", "2026-12-06", "2026-12-09", "2026-12-05"];
    const rows = days.map((day, index) => activity({ garmin_activity_id: 100 + index, started_at: `${day}T07:00:00Z` }));
    expect(asked(rows).map((ask) => ask.date)).toEqual(["2026-12-09", "2026-12-08", "2026-12-06"]);
    expect(asked(rows, { limit: 1 }).map((ask) => ask.date)).toEqual(["2026-12-09"]);
    expect(asked(rows, { limit: Infinity })).toHaveLength(5);
    expect(asked(rows.slice(0, 2))).toHaveLength(2);
  });

  it("leaves out an activity with no id or one that is not whole digits, and rows that are not rows", () => {
    expect(one({ garmin_activity_id: null })).toEqual([]);
    expect(one({ garmin_activity_id: "x1" })).toEqual([]);
    expect(asked(["nothing", null, 4] as unknown as Record<string, unknown>[])).toEqual([]);
  });
});

describe("the rating the watch holds", () => {
  it("is out of 10 from the tens the watch keeps, and none for a figure that is not a whole ten from 0 to 100", () => {
    expect(watchRpeOf({ directWorkoutRpe: 50 })).toBe(5);
    expect(watchRpeOf({ directWorkoutRpe: 70 })).toBe(7);
    expect(watchRpeOf({ directWorkoutRpe: 100 })).toBe(10);
    expect(watchRpeOf({ directWorkoutRpe: 0 })).toBe(0);
    for (const bad of [55, 5, 105, 110, -10, 7.5, "50", null, Number.NaN]) expect(watchRpeOf({ directWorkoutRpe: bad }), String(bad)).toBeNull();
    expect(watchRpeOf({ directWorkoutFeel: 50 })).toBeNull();
    expect(watchRpeOf(null)).toBeNull();
    expect(watchRpeOf("50")).toBeNull();
  });

  it("names an activity by its digits", () => {
    expect(activityIdOf({ garmin_activity_id: 17_880_974_696 })).toBe("17880974696");
    expect(activityIdOf({ garmin_activity_id: 1.5 })).toBeNull();
    expect(activityIdOf({})).toBeNull();
  });
});
