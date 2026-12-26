import { describe, expect, it } from "vitest";
import { weekToRows } from "./coach-program";
import { seedCatalog } from "./seed-catalog";
import type { CoachPart } from "./session-parts";
import type { LayoutSession, WeekLayout } from "./week-layout";
import { MIN_MATCH_MINUTES, matchWatch, plannedCardioOf, type PlannedCardio, type PlannedRow } from "./watch-match";

const catalog = seedCatalog();
const rideParts = (minutes: number): CoachPart[] => [{ kind: "cardio", slug: "bike-outdoor-easy", intensity: "z2", intervals: [{ label: "Ride", effort: "easy", seconds: minutes * 60 }] }];
const lift: CoachPart[] = [{ kind: "movement", slug: "bench-press-flat", role: "main", sets: 3, reps: "5", load: "RIR 2" }];

const plan = (over: Partial<PlannedCardio> = {}): PlannedCardio => ({ id: "p1", title: "Easy ride", date: "2026-12-01", minutes: 60, kind: "bike", modality: "bike", movementId: "m-bike", partIndex: 0, ...over });
const ride = (id: number, startedAt: string, minutes: number, extra: Record<string, unknown> = {}) =>
  ({ garmin_activity_id: id, started_at: startedAt, sport: "cycling", duration_s: minutes * 60, distance_m: 20_000, summary: { averageHR: 131, maxHR: 158 }, ...extra });
const session = (id: string, performedAt: string, minutes: number) => ({ id, performed_at: performedAt, completed_at: performedAt, deleted_at: null, duration_min: minutes });
const exportOf = (parts: Record<string, unknown>) => ({ exported_at: "2026-12-02T10:00:00Z", profile: { timezone: "UTC" }, ...parts });
const match = (planned: PlannedCardio[], raw: Record<string, unknown>, over: Partial<Parameters<typeof matchWatch>[0]> = {}) =>
  matchWatch({ planned, raw, linked: new Set(), rejected: new Set(), ...over });

describe("a planned session of the coach's that a watch activity can be", () => {
  const stored = (parts: CoachPart[], modality: LayoutSession["modality"] = "bike"): PlannedRow => {
    const layout: WeekLayout = { weekStart: "2026-11-30", days: { Mon: [], Tue: [{ modality, title: "Easy ride", minutes: 90, intensity: "easy", parts }], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [] }, reasons: [] };
    const [row] = weekToRows(layout, { today: "2026-11-30", catalog, weekIndex: 0 }).rows;
    return { id: "row-1", week_index: row!.week_index, day_index: row!.day_index, planned_at: null, prescription: row!.prescription, title: row!.title };
  };

  it("is a ride the coach wrote as one cardio part, on the day it is for", () => {
    expect(plannedCardioOf(stored(rideParts(90)), { startedOn: "2026-11-30" }, "UTC")).toEqual({
      id: "row-1", title: "Easy ride", date: "2026-12-01", minutes: 90, kind: "bike", modality: "bike", movementId: expect.any(String), partIndex: 0,
    });
  });

  it("is not one when it also holds strength, or is not the coach's", () => {
    expect(plannedCardioOf(stored([...rideParts(60), ...lift]), { startedOn: "2026-11-30" }, "UTC")).toBeNull();
    expect(plannedCardioOf(stored(lift, "strength"), { startedOn: "2026-11-30" }, "UTC")).toBeNull();
    const row = stored(rideParts(60));
    const own: PlannedRow = { ...row, prescription: { ...row.prescription, meta: {} } };
    expect(plannedCardioOf(own, { startedOn: "2026-11-30" }, "UTC")).toBeNull();
  });

  it("is not one whose single part is not cardio, and keeps to the minutes the coach planned", () => {
    const row = (kind: string): PlannedRow => ({
      id: "r1", title: "Spin", week_index: 0, day_index: 1, planned_at: null,
      prescription: { items: [{ movementId: "m1", kind, durationMin: 60, meta: { modality: "bike", authoredPartId: "p1" } }], meta: { coachSession: { minutes: 75 } } } as never,
    });
    expect(plannedCardioOf(row("main"), { startedOn: "2026-11-30" }, "UTC")).toBeNull();
    expect(plannedCardioOf(row("cardio_z2"), { startedOn: "2026-11-30" }, "UTC")?.minutes).toBe(75);
  });

  it("is not one whose cardio is a sport the watch has no activity for", () => {
    const ski: CoachPart[] = [{ kind: "cardio", slug: "ski-erg-intervals", intensity: "vo2", intervals: [{ label: "Ski", effort: "hard", seconds: 1800 }] }];
    expect(plannedCardioOf(stored(ski, "hyrox"), { startedOn: "2026-11-30" }, "UTC")).toBeNull();
  });

  it("is on the day the athlete moved it to, in their own time zone", () => {
    const moved = { ...stored(rideParts(60)), planned_at: "2026-12-04T22:30:00Z" };
    expect(plannedCardioOf(moved, { startedOn: "2026-11-30" }, "UTC")?.date).toBe("2026-12-04");
    expect(plannedCardioOf(moved, { startedOn: "2026-11-30" }, "Europe/Helsinki")?.date).toBe("2026-12-05");
  });
});

describe("pairing a planned session with what did it", () => {
  it("is the ride the watch recorded that day, with the figures of it", () => {
    const [found] = match([plan()], exportOf({ garmin_activities: [ride(11, "2026-12-01T16:00:00Z", 64)] }));
    expect(found).toMatchObject({ planned: { id: "p1" }, by: { source: "activity", activityId: 11, startedAt: "2026-12-01T16:00:00.000Z", seconds: 3840, distanceM: 20_000, avgHrBpm: 131, maxHrBpm: 158 } });
  });

  it("is nothing when the ride was another day, or was another sport", () => {
    expect(match([plan()], exportOf({ garmin_activities: [ride(11, "2026-12-02T08:00:00Z", 60)] }))).toEqual([]);
    expect(match([plan()], exportOf({ garmin_activities: [ride(12, "2026-12-01T16:00:00Z", 60, { sport: "running" })] }))).toEqual([]);
  });

  it("holds the day to the athlete's own, and not to the day in UTC", () => {
    const raw = (timezone: string) => exportOf({ profile: { timezone }, garmin_activities: [ride(11, "2026-12-01T22:30:00Z", 60)] });
    expect(match([plan({ date: "2026-12-02" })], raw("Europe/Helsinki"))).toHaveLength(1);
    expect(match([plan({ date: "2026-12-01" })], raw("Europe/Helsinki"))).toEqual([]);
    expect(match([plan({ date: "2026-12-01" })], raw("UTC"))).toHaveLength(1);
    const logged = (timezone: string) => exportOf({
      profile: { timezone }, sessions: [session("s1", "2026-12-01T22:30:00Z", 60)], cardio_logs: [{ session_id: "s1", modality: "bike", duration_sec: 3600 }],
    });
    expect(match([plan({ date: "2026-12-02" })], logged("Europe/Helsinki"))).toHaveLength(1);
    expect(match([plan({ date: "2026-12-01" })], logged("Europe/Helsinki"))).toEqual([]);
    expect(match([plan({ date: "2026-12-01" })], logged("UTC"))).toHaveLength(1);
  });

  it("is a whole number of seconds, whatever the watch gave", () => {
    const [found] = match([plan()], exportOf({ garmin_activities: [ride(11, "2026-12-01T16:00:00Z", 60, { duration_s: 3858.4 })] }));
    expect(found!.by).toMatchObject({ seconds: 3858 });
  });

  it("leaves out an activity shorter than the minimum and takes one at it, however much shorter than planned", () => {
    const at = (minutes: number) => match([plan({ minutes: 90 })], exportOf({ garmin_activities: [ride(11, "2026-12-01T16:00:00Z", minutes)] }));
    expect(MIN_MATCH_MINUTES).toBe(10);
    expect(at(9)).toEqual([]);
    expect(at(10)).toHaveLength(1);
  });

  it("pairs two rides on a day by length, and an activity does only one session", () => {
    const raw = exportOf({ garmin_activities: [ride(1, "2026-12-01T07:00:00Z", 110), ride(2, "2026-12-01T17:00:00Z", 50)] });
    const found = match([plan({ id: "short", minutes: 45 }), plan({ id: "long", minutes: 120 })], raw);
    expect(found.map((entry) => [entry.planned.id, entry.by.source === "activity" ? entry.by.activityId : null]).sort()).toEqual([["long", 1], ["short", 2]]);
    expect(match([plan({ id: "a" }), plan({ id: "b" })], exportOf({ garmin_activities: [ride(1, "2026-12-01T07:00:00Z", 60)] }))).toHaveLength(1);
  });

  it("is a session the athlete logged in the app, and the activity it covers is not another one", () => {
    const raw = exportOf({
      sessions: [session("s1", "2026-12-01T16:05:00Z", 60)], cardio_logs: [{ session_id: "s1", modality: "bike", duration_sec: 3600 }],
      garmin_activities: [ride(11, "2026-12-01T16:00:00Z", 62)],
    });
    expect(match([plan()], raw)).toEqual([{ planned: plan(), by: { source: "session", sessionId: "s1" } }]);
    expect(match([plan()], raw, { linked: new Set(["s1"]) })).toEqual([]);
  });

  it("is not a session that holds sets, whatever else it holds", () => {
    const raw = exportOf({ sessions: [session("s1", "2026-12-01T16:05:00Z", 60)], cardio_logs: [{ session_id: "s1", modality: "bike", duration_sec: 3600 }], set_logs: [{ session_id: "s1" }] });
    expect(match([plan()], raw)).toEqual([]);
  });

  it("does not take an activity again once the athlete has taken it out of the plan", () => {
    const raw = exportOf({ garmin_activities: [ride(11, "2026-12-01T16:00:00Z", 60), ride(12, "2026-12-01T07:00:00Z", 35)] });
    expect(match([plan()], raw)).toMatchObject([{ by: { activityId: 11 } }]);
    expect(match([plan()], raw, { rejected: new Set([11]) })).toMatchObject([{ by: { activityId: 12 } }]);
    expect(match([plan()], raw, { rejected: new Set([11, 12]) })).toEqual([]);
  });

  it("reads a watch sport the athlete has said what it is", () => {
    const rules = [{ sport: "indoor_cardio", otherwise: "bike" as const, classes: [] }];
    const raw = exportOf({ garmin_activities: [ride(11, "2026-12-01T16:00:00Z", 60, { sport: "indoor_cardio" })] });
    expect(match([plan()], raw)).toEqual([]);
    expect(match([plan()], raw, { rules })).toHaveLength(1);
  });

  it("takes the closest in length first, and between two as close, the session the athlete has and then the earlier", () => {
    const equal = exportOf({ garmin_activities: [ride(2, "2026-12-01T17:00:00Z", 120), ride(1, "2026-12-01T07:00:00Z", 30)] });
    expect(match([plan({ minutes: 60 })], equal)).toMatchObject([{ by: { activityId: 1 } }]);
    const logged = exportOf({
      sessions: [session("s1", "2026-12-01T12:00:00Z", 30)], cardio_logs: [{ session_id: "s1", modality: "bike", duration_sec: 1800 }],
      garmin_activities: [ride(2, "2026-12-01T07:00:00Z", 120)],
    });
    expect(match([plan({ minutes: 60 })], logged)).toMatchObject([{ by: { source: "session", sessionId: "s1" } }]);
  });

  it("takes the heart rate of an activity only when it is one a heart can have, and no distance when it has none", () => {
    const at = (summary: Record<string, unknown>, distance = 20_000) => match([plan()], exportOf({ garmin_activities: [ride(11, "2026-12-01T16:00:00Z", 60, { summary, distance_m: distance })] }))[0]!.by;
    expect(at({ averageHR: 131, maxHR: 158 })).toMatchObject({ avgHrBpm: 131, maxHrBpm: 158 });
    expect(at({ averageHR: 29, maxHR: 241 })).toMatchObject({ avgHrBpm: null, maxHrBpm: null });
    expect(at({ averageHR: 30, maxHR: 240 })).toMatchObject({ avgHrBpm: 30, maxHrBpm: 240 });
    expect(at({ maxHR: 150 })).toMatchObject({ avgHrBpm: null, maxHrBpm: 150 });
    expect(at({}, 0)).toMatchObject({ distanceM: null });
  });

  it("matches a run the coach planned as it does a ride, and a day with no plan matches nothing", () => {
    const run = plan({ kind: "run", modality: "run" });
    expect(match([run], exportOf({ garmin_activities: [ride(11, "2026-12-01T06:30:00Z", 40, { sport: "trail_running" })] }))).toHaveLength(1);
    expect(match([], exportOf({ garmin_activities: [ride(11, "2026-12-01T16:00:00Z", 60)] }))).toEqual([]);
  });

  it("DC-K4: a future-dated watch record cannot complete today's run before it starts", () => {
    const run = plan({ kind: "run", modality: "run", matchAfter: Date.parse("2026-12-01T13:00:00Z") });
    const raw = exportOf({ garmin_activities: [ride(21, "2026-12-01T17:00:00Z", 30, { sport: "running" })] });
    expect(match([run], { ...raw, exported_at: "2026-12-01T16:00:00Z" })).toEqual([]);
    expect(match([run], { ...raw, exported_at: "2026-12-01T18:00:00Z" })).toHaveLength(1);
  });

  it("holds for a ride laid out the way a week is, on a plan and a watch that were not the ones written for it", () => {
    const row = (() => {
      const layout: WeekLayout = { weekStart: "2026-11-30", days: { Mon: [], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [{ modality: "bike", title: "Long ride", minutes: 150, intensity: "easy", parts: rideParts(150) }], Sun: [] }, reasons: [] };
      const [written] = weekToRows(layout, { today: "2026-11-30", catalog, weekIndex: 0 }).rows;
      return { id: "row-9", week_index: written!.week_index, day_index: written!.day_index, planned_at: null, prescription: written!.prescription, title: written!.title };
    })();
    const planned = plannedCardioOf(row, { startedOn: "2026-11-30" }, "America/Chicago")!;
    expect(planned).toMatchObject({ date: "2026-12-05", kind: "bike", minutes: 150 });
    const found = match([planned], exportOf({ exported_at: "2026-12-05T18:00:00Z", profile: { timezone: "America/Chicago" }, garmin_activities: [ride(77, "2026-12-05T15:00:00Z", 140, { sport: "road_biking" })] }));
    expect(found).toMatchObject([{ planned: { id: "row-9" }, by: { activityId: 77 } }]);
  });
});
