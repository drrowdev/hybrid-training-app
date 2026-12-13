import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fakeClient } from "@/lib/coach/fake-client";
import type { WatchRule } from "@/lib/coach/garmin-modality";
import { loadWeekWatch, weekWatchRows, watchLabel, type WeekWatchRow } from "./week-watch";

// Friday 11 December 2026; the week's Monday is the 7th. Helsinki is UTC+2 in December.
const TODAY = "2026-12-11";
const TZ = "Europe/Helsinki";
const activity = (id: number, startedAt: string, sport: string, minutes: number) => ({ garmin_activity_id: id, started_at: startedAt, sport, duration_s: minutes * 60 });
const session = (id: string, performedAt: string, over: Record<string, unknown> = {}) => ({ id, performed_at: performedAt, completed_at: performedAt, deleted_at: null, duration_min: 45, strava_activity_id: null, ...over });
const rows = (input: { activities: unknown[]; sessions?: unknown[]; cardio?: unknown[]; sets?: unknown[]; imported?: string[]; rules?: WatchRule[]; today?: string; timeZone?: string }): WeekWatchRow[] =>
  weekWatchRows({ activities: input.activities, sessions: input.sessions ?? [], cardio: input.cardio ?? [], sets: input.sets ?? [], imported: new Set(input.imported ?? []), today: input.today ?? TODAY, timeZone: input.timeZone ?? TZ, ...(input.rules ? { rules: input.rules } : {}) });
const ids = (list: WeekWatchRow[]) => list.map((row) => row.id);

describe("the watch's workouts in the week: a watch activity alone", () => {
  it("is a row on its day, with what it was and its minutes", () => {
    expect(rows({ activities: [activity(1, "2026-12-09T08:00:00Z", "running", 42)] })).toEqual([
      { id: "1", date: "2026-12-09", startedAt: "2026-12-09T08:00:00Z", label: "Run", minutes: 42, kind: "running" },
    ]);
  });

  it("is on the day it was on where the athlete lives, and the week runs Monday to today there", () => {
    const list = rows({ activities: [
      activity(1, "2026-12-06T21:59:00Z", "running", 30), // Sunday 23:59 in Helsinki: last week
      activity(2, "2026-12-06T22:00:00Z", "running", 30), // Monday 00:00 in Helsinki: this week's first minute
      activity(3, "2026-12-11T21:59:00Z", "running", 30), // Friday 23:59: today's last minute
      activity(4, "2026-12-11T22:00:00Z", "running", 30), // Saturday 00:00: tomorrow
    ] });
    expect(list.map((row) => [row.id, row.date])).toEqual([["2", "2026-12-07"], ["3", "2026-12-11"]]);
    // The same instants are a different week in UTC: the zone decides.
    expect(ids(rows({ timeZone: "UTC", activities: [activity(1, "2026-12-06T21:59:00Z", "running", 30), activity(2, "2026-12-11T22:00:00Z", "running", 30)] }))).toEqual(["2"]);
  });

  it("is made for a Sunday when today is the Sunday, and for nothing after today", () => {
    const sunday = "2026-12-13";
    expect(ids(rows({ today: sunday, activities: [activity(1, "2026-12-13T10:00:00Z", "running", 30), activity(2, "2026-12-14T10:00:00Z", "running", 30), activity(3, "2026-12-06T10:00:00Z", "running", 30)] }))).toEqual(["1"]);
  });

  it("needs at least ten minutes", () => {
    expect(ids(rows({ activities: [{ ...activity(1, "2026-12-09T08:00:00Z", "running", 10), duration_s: 599 }, activity(2, "2026-12-09T09:00:00Z", "running", 10), activity(3, "2026-12-09T10:00:00Z", "running", 11)] }))).toEqual(["2", "3"]);
  });

  it("leaves out a walk, and a hike, which the watch's sports take for one, and any row it cannot read", () => {
    expect(rows({ activities: [
      activity(1, "2026-12-09T08:00:00Z", "walking", 60), activity(2, "2026-12-09T09:00:00Z", "hiking", 180),
      { garmin_activity_id: "x", started_at: "2026-12-09T10:00:00Z", sport: "running", duration_s: 1800 },
      { garmin_activity_id: 5, started_at: "sometime", sport: "running", duration_s: 1800 },
      { garmin_activity_id: 6, started_at: "2026-12-09T11:00:00Z", sport: "running" },
      null, "run",
    ] })).toEqual([]);
  });

  it("is in order of when each started, whatever order they come in", () => {
    const list = rows({ activities: [activity(2, "2026-12-09T17:00:00Z", "cycling", 60), activity(1, "2026-12-09T06:30:00Z", "running", 40), activity(3, "2026-12-08T12:00:00Z", "lap_swimming", 30)] });
    expect(list.map((row) => [row.id, row.label])).toEqual([["3", "Swim"], ["1", "Run"], ["2", "Cycling"]]);
  });
});

describe("the watch's workouts in the week: a workout of the athlete's in the app", () => {
  const run = activity(1, "2026-12-09T08:00:00Z", "running", 42);

  it("is not repeated when it is a planned session the watch marked done (a session at the activity's start), and a workout that is not planned is not repeated either", () => {
    expect(rows({ activities: [run], sessions: [session("planned", "2026-12-09T08:00:00Z")] })).toEqual([]);
    expect(rows({ activities: [run], sessions: [session("quick", "2026-12-09T08:20:00Z", { title: "Quick workout" })] })).toEqual([]);
  });

  it("is repeated when the session started more than half an hour from it and is not the same cardio, and is not when it is a quick workout still going", () => {
    expect(ids(rows({ activities: [run], sessions: [session("other", "2026-12-09T08:31:00Z")] }))).toEqual(["1"]);
    expect(rows({ activities: [run], sessions: [session("going", "2026-12-09T08:10:00Z", { completed_at: null })] })).toEqual([]);
  });

  it("is not repeated when it came from Strava, which watchLinks leaves out, and is when the session is in the Trash", () => {
    expect(rows({ activities: [run], sessions: [session("strava", "2026-12-09T08:05:00Z", { strava_activity_id: 99 })] })).toEqual([]);
    expect(ids(rows({ activities: [run], sessions: [session("trashed", "2026-12-09T08:05:00Z", { deleted_at: "2026-12-10T00:00:00Z" })] }))).toEqual(["1"]);
  });

  it("is not repeated when it is a cardio session logged at another time of the same day for about the same length (watchLinks's second rule), and is when the length is not about the same", () => {
    const logged = session("evening", "2026-12-09T17:00:00Z", { duration_min: 40 });
    const cardio = [{ session_id: "evening", modality: "run", duration_sec: 2400 }];
    expect(rows({ activities: [run], sessions: [logged], cardio })).toEqual([]);
    expect(ids(rows({ activities: [run], sessions: [logged], cardio: [{ session_id: "evening", modality: "run", duration_sec: 900 }] }))).toEqual(["1"]);
    // A session of another sport is not the run.
    expect(ids(rows({ activities: [run], sessions: [logged], cardio: [{ session_id: "evening", modality: "bike", duration_sec: 2400 }] }))).toEqual(["1"]);
    // A session that holds sets is not cardio only.
    expect(ids(rows({ activities: [run], sessions: [logged], cardio, sets: [{ session_id: "evening" }] }))).toEqual(["1"]);
  });

  it("is not made for a workout the athlete logged and the watch did not record: a session alone is a row of the week's own list, not one of these", () => {
    expect(rows({ activities: [], sessions: [session("quick", "2026-12-09T08:00:00Z")] })).toEqual([]);
  });

  it("covers the activity that it starts with and no other of the day", () => {
    const list = rows({ activities: [run, activity(2, "2026-12-09T14:00:00Z", "running", 30)], sessions: [session("morning", "2026-12-09T08:00:00Z")] });
    expect(ids(list)).toEqual(["2"]);
  });
});

describe("the watch's workouts in the week: a swim the swimming module has", () => {
  const swim = activity(7, "2026-12-08T16:00:00Z", "lap_swimming", 40);

  it("is not repeated when the swim was recorded as a swim of the plan: a session that holds the swim, started with it", () => {
    expect(rows({ activities: [swim], sessions: [session("result", "2026-12-08T16:02:00Z")], cardio: [{ session_id: "result", modality: "swimming", duration_sec: 2400 }] })).toEqual([]);
  });

  it("is not repeated when it was recorded at another time of the day for about the same length, and is when it was not about the same length", () => {
    const logged = session("evening", "2026-12-08T19:00:00Z");
    expect(rows({ activities: [swim], sessions: [logged], cardio: [{ session_id: "evening", modality: "swimming", duration_sec: 2300 }] })).toEqual([]);
    expect(ids(rows({ activities: [swim], sessions: [logged], cardio: [{ session_id: "evening", modality: "swimming", duration_sec: 600 }] }))).toEqual(["7"]);
  });

  it("is not repeated when the module imported the recording of it, by the watch's activity number, and is when it imported another", () => {
    expect(rows({ activities: [swim], imported: ["7"] })).toEqual([]);
    expect(ids(rows({ activities: [swim], imported: ["8"] }))).toEqual(["7"]);
  });

  it("is a row when nothing of the swimming module or the app has it", () => {
    expect(rows({ activities: [swim] })).toEqual([{ id: "7", date: "2026-12-08", startedAt: "2026-12-08T16:00:00Z", label: "Swim", minutes: 40, kind: "swimming" }]);
  });
});

describe("what a watch workout is called", () => {
  const GYMNASTICS: WatchRule[] = [{ sport: "indoor_cardio", otherwise: "hyrox", classes: [{ name: "gymnastics", weekday: "Wed", from: "17:00", to: "23:00" }] }];
  const label = (sport: string, rules?: WatchRule[], startedAt = "2026-12-09T08:00:00Z") => watchLabel(sport, startedAt, rules, TZ);

  it("is its sport as a person says it", () => {
    expect(["running", "trail_running", "treadmill_running"].map((sport) => label(sport))).toEqual(["Run", "Run", "Run"]);
    expect(label("cycling")).toBe("Cycling");
    expect(label("virtual_ride")).toBe("Cycling");
    expect(label("lap_swimming")).toBe("Swim");
    expect(label("open_water_swimming")).toBe("Swim");
    expect(label("strength_training")).toBe("Strength training");
    expect(label("hyrox")).toBe("HYROX");
    expect(label("rowing")).toBe("Row");
  });

  it("is a readable name for a sport the coach does not plan, and Workout for none", () => {
    expect(label("indoor_cardio")).toBe("Cardio");
    expect(label("paddelball")).toBe("Padel");
    expect(label("hiking")).toBe("Hike");
    expect(label("stand_up_paddleboarding")).toBe("Stand up paddleboarding");
    expect(label("yoga")).toBe("Yoga");
    expect(label("")).toBe("Workout");
  });

  it("is the name the athlete gave a class when it falls in one, and what the sport is otherwise", () => {
    // 17:30 in Helsinki on Wednesday 9 December is in the class; 10:00 is not.
    expect(label("indoor_cardio", GYMNASTICS, "2026-12-09T15:30:00Z")).toBe("Gymnastics");
    expect(label("indoor_cardio", GYMNASTICS, "2026-12-09T08:00:00Z")).toBe("HYROX");
    expect(label("indoor_cardio", GYMNASTICS, "2026-12-10T15:30:00Z")).toBe("HYROX");
    expect(label("indoor_cardio", [{ ...GYMNASTICS[0]!, classes: [{ ...GYMNASTICS[0]!.classes[0]!, name: " " }] }], "2026-12-09T15:30:00Z")).toBe("Class");
  });

  it("is made with what the athlete said of their sports, and a class is a row", () => {
    const list = rows({ rules: GYMNASTICS, activities: [activity(1, "2026-12-09T15:30:00Z", "indoor_cardio", 60), activity(2, "2026-12-10T08:00:00Z", "indoor_cardio", 50)] });
    expect(list.map((row) => [row.label, row.kind])).toEqual([["Gymnastics", null], ["HYROX", "hybrid"]]);
  });

  it("is still the name of the class when the athlete leaves it out of their plan, and is no HYROX", () => {
    const left: WatchRule[] = [{ ...GYMNASTICS[0]!, classes: [{ ...GYMNASTICS[0]!.classes[0]!, ignored: true }] }];
    expect(label("indoor_cardio", left, "2026-12-09T15:30:00Z")).toBe("Gymnastics");
    expect(label("indoor_cardio", left, "2026-12-10T15:30:00Z")).toBe("HYROX");
    expect(rows({ rules: left, activities: [activity(1, "2026-12-09T15:30:00Z", "indoor_cardio", 60)] }).map((row) => [row.label, row.kind])).toEqual([["Gymnastics", null]]);
  });

  it("is coloured as the kind of program it is, for the sports that are one", () => {
    const list = rows({ activities: [activity(1, "2026-12-08T08:00:00Z", "strength_training", 50), activity(2, "2026-12-08T10:00:00Z", "cycling", 50), activity(3, "2026-12-08T12:00:00Z", "rowing", 50)] });
    expect(list.map((row) => row.kind)).toEqual(["strength", null, null]);
  });
});

describe("reading the week's watch workouts", () => {
  const USER = "owner";
  const given = (extra: Record<string, Record<string, unknown>[]>) => fakeClient({ garmin_activities: [], sessions: [], cardio_logs: [], set_logs: [], swim_imports: [], ...extra });
  const mine = (row: Record<string, unknown>) => ({ user_id: USER, ...row });
  const input = { today: TODAY, timeZone: TZ };

  it("reads the athlete's own activities, sessions and imports, and gives the rows that no session of theirs has", async () => {
    const { client } = given({
      garmin_activities: [
        mine(activity(1, "2026-12-09T08:00:00Z", "running", 42)), mine(activity(2, "2026-12-08T16:00:00Z", "lap_swimming", 40)),
        mine(activity(3, "2026-12-10T07:00:00Z", "cycling", 90)), { user_id: "other", ...activity(4, "2026-12-10T07:00:00Z", "running", 60) },
        mine(activity(5, "2026-11-20T07:00:00Z", "running", 60)),
      ],
      sessions: [mine(session("planned", "2026-12-09T08:00:00Z")), { user_id: "other", ...session("theirs", "2026-12-10T07:00:00Z") }, mine(session("trashed", "2026-12-10T07:00:00Z", { deleted_at: "2026-12-10T09:00:00Z" }))],
      swim_imports: [mine({ activity_id: "2" })],
    });
    const list = await loadWeekWatch(client, USER, input);
    expect(list.map((row) => [row.id, row.label])).toEqual([["3", "Cycling"]]);
  });

  it("asks for the athlete's rules only when there is an activity to list, and falls back to none when they cannot be read", async () => {
    let asked = 0;
    const rules = async (): Promise<WatchRule[]> => { asked++; return [{ sport: "indoor_cardio", otherwise: "hyrox", classes: [{ name: "gymnastics", weekday: "Wed", from: "17:00", to: "23:00" }] }]; };
    const none = given({ garmin_activities: [mine(activity(1, "2026-12-09T08:00:00Z", "running", 5))] });
    expect(await loadWeekWatch(none.client, USER, { ...input, rules })).toEqual([]);
    expect(asked).toBe(0);
    const one = given({ garmin_activities: [mine(activity(1, "2026-12-09T15:30:00Z", "indoor_cardio", 60))] });
    expect((await loadWeekWatch(one.client, USER, { ...input, rules }))[0]!.label).toBe("Gymnastics");
    expect(asked).toBe(1);
    const unreadable = await loadWeekWatch(one.client, USER, { ...input, rules: async () => { throw new Error("down"); } });
    expect(unreadable[0]!.label).toBe("Cardio");
  });

  it("gives nothing when any read fails, so that a workout is not listed beside the session that it is", async () => {
    for (const table of ["garmin_activities", "sessions", "cardio_logs", "set_logs", "swim_imports"]) {
      // The session is not the run, so the run is listed unless a read fails; it is what the cardio and sets are read for.
      const { client, failing } = given({ garmin_activities: [mine(activity(1, "2026-12-09T08:00:00Z", "running", 42))], sessions: [mine(session("s", "2026-12-09T20:00:00Z"))] });
      expect(ids(await loadWeekWatch(client, USER, input)), `${table} readable`).toEqual(["1"]);
      failing.add(table);
      expect(await loadWeekWatch(client, USER, input), table).toEqual([]);
    }
  });

  it("goes on without the swim imports when the table is not there, and gives nothing when they cannot be read for any other reason", async () => {
    const base = given({ garmin_activities: [mine(activity(1, "2026-12-09T08:00:00Z", "running", 42))] });
    const failingWith = (code: string) => ({ from: (table: string) => (table === "swim_imports" ? { select: () => ({ eq: () => ({ in: async () => ({ data: null, error: { code, message: "x" } }) }) }) } : base.client.from(table)) }) as unknown as SupabaseClient;
    expect(await loadWeekWatch(failingWith("PGRST205"), USER, input)).toHaveLength(1);
    expect(await loadWeekWatch(failingWith("42P01"), USER, input)).toHaveLength(1);
    expect(await loadWeekWatch(failingWith("XX000"), USER, input)).toEqual([]);
  });
});
