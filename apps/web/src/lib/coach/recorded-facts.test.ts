import { describe, expect, it } from "vitest";
import type { DoneExercise } from "./done-before";
import { partOfExercise, recordedOf } from "./recorded-facts";
import { fakeClient } from "./fake-client";
import { readRecord } from "./record-reader";
import { matchWriter } from "./watch-match-writer";
import { fakeWorkoutWriter } from "./workout-fake";
import { matchWatch } from "./watch-match";

type Row = Record<string, unknown>;
const raw = (over: Row = {}): Row => ({ exported_at: "2027-01-21T10:00:00Z", profile: { timezone: "UTC" }, sessions: [], set_logs: [], cardio_logs: [], garmin_activities: [], ...over });
const session = (id: string, at: string, over: Row = {}): Row => ({ id, performed_at: at, completed_at: at, deleted_at: null, duration_min: 60, title: null, ...over });
const set = (sessionId: string, slug: string, over: Row = {}): Row => ({ session_id: sessionId, movement: { slug }, weight_kg: 90, reps: 5, set_kind: "main", skipped: false, ...over });
const activity = (id: number, at: string, over: Row = {}): Row => ({ garmin_activity_id: id, started_at: at, sport: "running", duration_s: 1900, distance_m: 5000, summary: { movingDuration: 1880 }, ...over });
const none = { linked: new Set<string>(), rejected: new Set<number>() };
const MON = "2027-01-18T10:00:00Z";
const TUE = "2027-01-19T10:00:00Z";
const WEEK = "2027-01-18";
const TODAY = "2027-01-20";
const recorded = (export_: Row, skip: Partial<typeof none> = {}, today = TODAY) => recordedOf(export_, undefined, WEEK, today, { ...none, ...skip });

describe("what the athlete did on the days of the week that have gone", () => {
  it.each(["Europe/Helsinki", "UTC", "America/Los_Angeles"])("DC-K4: the writer and full export agree at the start of Monday in %s", async (timezone) => {
    const user_id = "owner";
    const at = "2027-01-17T23:05:00Z";
    const data = {
      garmin_activities: [{ ...activity(1, at), user_id }],
      sessions: [{ ...session("ride", "2027-01-17T22:15:00Z", { duration_min: 25 }), user_id }],
      cardio_logs: [{ session_id: "ride", modality: "bike", duration_sec: 1500 }],
    };
    const { client } = fakeClient({ ...data, profiles: [{ id: user_id, timezone }], set_logs: [], planned_sessions: [] });
    const read = await readRecord(client, user_id, WEEK, new Date(`${TODAY}T12:00:00Z`));
    if (!read) throw new Error("Record unavailable");
    const expected = recorded(raw({ ...data, profile: { timezone } }));
    expect(expected).toHaveLength(timezone === "Europe/Helsinki" ? 2 : 0);
    expect(recordedOf(read.raw, undefined, WEEK, TODAY, read)).toEqual(expected);
  });

  it("is each run, ride and row the watch recorded, by the day it was on, with its length in whole minutes", () => {
    const export_ = raw({ garmin_activities: [activity(1, TUE), activity(2, MON, { sport: "cycling", duration_s: 3600 })] });
    expect(recorded(export_)).toEqual([
      { kind: "cardio", date: "2027-01-18", modality: "bike", minutes: 60, title: "Cycling" },
      { kind: "cardio", date: "2027-01-19", modality: "run", minutes: 32, title: "Running" },
    ]);
  });

  it("DC-K4: both calendar readers keep the morning activity after a separate evening run was linked", async () => {
    const user_id = "owner";
    const now = new Date(`${TODAY}T12:00:00Z`);
    const { client } = fakeClient({
      profiles: [{ id: user_id, timezone: "UTC" }], set_logs: [],
      sessions: [{ ...session("evening", `${WEEK}T18:30:00Z`, { duration_min: 30 }), user_id }],
      cardio_logs: [{ session_id: "evening", modality: "run", duration_sec: 1800 }],
      garmin_activities: [{ ...activity(95, MON), user_id }],
      planned_sessions: [{ user_id, completed_session_id: "evening", prescription: {
        meta: { coachSession: { modality: "run", matchAfter: `${WEEK}T14:00:00Z` } },
      } }],
    });
    const record = await readRecord(client, user_id, WEEK, now);
    const facts = await matchWriter(client, user_id, fakeWorkoutWriter().writer).facts(WEEK, now);
    if (!record || !facts) throw new Error("Record unavailable");
    expect(recordedOf(record.raw, undefined, WEEK, TODAY, record)).toMatchObject([{ date: WEEK, modality: "run", minutes: 32 }]);
    expect(matchWatch({ ...facts, planned: [{ id: "morning", title: "Run", date: WEEK, kind: "run", modality: "run",
      minutes: 30, movementId: null, partIndex: 0 }] })).toMatchObject([{ by: { source: "activity", activityId: 95 } }]);
  });

  it("lists two runs of one day as two", () => {
    const export_ = raw({ garmin_activities: [activity(1, "2027-01-19T07:00:00Z", { duration_s: 1500 }), activity(2, "2027-01-19T17:00:00Z", { duration_s: 2580 })] });
    expect(recorded(export_).map((entry) => [entry.date, entry.kind === "cardio" ? entry.minutes : 0])).toEqual([["2027-01-19", 25], ["2027-01-19", 43]]);
  });

  it("leaves out today and later days, days before the week, a session too short to be matched to a planned one, and a watch activity they put in Trash", () => {
    const export_ = raw({
      garmin_activities: [activity(1, TUE), activity(2, "2027-01-20T07:00:00Z"), activity(3, "2027-01-17T07:00:00Z"), activity(4, "2027-01-19T12:00:00Z", { duration_s: 540 }), activity(5, "2027-01-19T15:00:00Z")],
    });
    expect(recorded(export_, { rejected: new Set([5]) }).map((entry) => entry.date)).toEqual(["2027-01-19"]);
    expect(recorded(export_, {}, "2027-01-21").map((entry) => entry.date)).toEqual(["2027-01-19", "2027-01-19", "2027-01-20"]);
  });

  it("records a run they logged in the app as cardio and nothing else, and not one with sets", () => {
    const export_ = raw({
      sessions: [session("c1", TUE, { duration_min: 30 }), session("m1", MON)],
      cardio_logs: [{ session_id: "c1", modality: "run", duration_sec: 1800 }],
    });
    expect(recorded(export_)).toEqual([{ kind: "cardio", date: "2027-01-19", modality: "run", minutes: 30, title: "Running" }]);
  });

  it("leaves out a session that is a session of theirs in a planned session already", () => {
    const export_ = raw({ sessions: [session("c1", TUE, { duration_min: 30 }), session("s1", MON, { title: "Upper" })], cardio_logs: [{ session_id: "c1", modality: "run", duration_sec: 1800 }], set_logs: [set("s1", "bench-press-flat")] });
    expect(recorded(export_).map((entry) => entry.kind)).toEqual(["strength", "cardio"]);
    expect(recorded(export_, { linked: new Set(["c1", "s1"]) })).toEqual([]);
  });

  it("is a strength session they logged with the exercises they did and the session it is, named as they named it", () => {
    const export_ = raw({
      sessions: [session("s1", MON, { title: "Upper body" })],
      set_logs: [set("s1", "bench-press-flat"), set("s1", "bench-press-flat"), set("s1", "bench-press-flat"), set("s1", "pull-up-weighted", { weight_kg: 15, reps: 4 })],
    });
    expect(recorded(export_)).toEqual([{
      kind: "strength", date: "2027-01-18", modality: "strength", minutes: 60, title: "Upper body", sessionId: "s1",
      parts: [{ kind: "movement", slug: "bench-press-flat", sets: 3, reps: 5, load: "90 kg" }, { kind: "movement", slug: "pull-up-weighted", sets: 1, reps: 4, load: "15 kg" }],
    }]);
  });

  it("names a strength session they did not name by its kind, and leaves out one with no sets and a strength activity of no session of theirs", () => {
    const sets = raw({ sessions: [session("s1", MON)], set_logs: [set("s1", "bench-press-flat")] });
    expect(recorded(sets).map((entry) => entry.kind === "strength" && entry.title)).toEqual(["Strength"]);
    expect(recorded(raw({ sessions: [session("s1", MON)] }))).toEqual([]);
    expect(recorded(raw({ garmin_activities: [activity(1, MON, { sport: "strength_training", distance_m: 0, summary: {} })] }))).toEqual([]);
  });

  it("records neither a run that is a strength session's watch activity, nor a strength activity whose session has no sets", () => {
    const withSets = raw({ sessions: [session("s1", MON)], set_logs: [set("s1", "bench-press-flat")], garmin_activities: [activity(1, "2027-01-18T10:05:00Z")] });
    expect(recorded(withSets)).toEqual([]);
    const noSets = raw({ sessions: [session("s1", MON)], garmin_activities: [activity(1, "2027-01-18T10:05:00Z", { sport: "strength_training", distance_m: 0, summary: {} })] });
    expect(recorded(noSets)).toEqual([]);
  });

  it("puts the strength session before the run of the same day, and no more exercises than a session holds", () => {
    const many = Array.from({ length: 20 }, (_, index) => set("s1", `movement-${index}`));
    const export_ = raw({ sessions: [session("s1", MON)], set_logs: many, garmin_activities: [activity(1, "2027-01-18T07:00:00Z")] });
    const out = recorded(export_);
    expect(out.map((entry) => entry.kind)).toEqual(["strength", "cardio"]);
    expect(out[0]!.kind === "strength" && out[0]!.parts).toHaveLength(14);
  });
});

describe("what an exercise they did comes to as a part of a session", () => {
  const exercise = (sets: DoneExercise["sets"]): DoneExercise => ({ slug: "bench-press-flat", sets });

  it("is the sets they did, the reps most of them had and the heaviest load, and not what was asked of them", () => {
    expect(partOfExercise(exercise([{ reps: 5, kg: 90, n: 3 }, { reps: 4, kg: 92.5 }]))).toEqual({ kind: "movement", slug: "bench-press-flat", sets: 4, reps: 5, load: "92.5 kg" });
    expect(partOfExercise(exercise([{ reps: 8 }, { reps: 10 }, { reps: 10 }]))).toEqual({ kind: "movement", slug: "bench-press-flat", sets: 3, reps: 10 });
  });

  it("is the seconds of a set by time, and no more sets than a part holds", () => {
    expect(partOfExercise(exercise([{ seconds: 45, n: 3 }]))).toEqual({ kind: "movement", slug: "bench-press-flat", sets: 3, seconds: 45 });
    expect(partOfExercise(exercise([{ reps: 3, n: 40 }]))).toMatchObject({ sets: 20 });
  });
});
