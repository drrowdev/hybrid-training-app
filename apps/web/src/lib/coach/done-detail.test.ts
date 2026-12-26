import { describe, expect, it } from "vitest";
import { coachSessionOf, doneDetailOf } from "./done-detail";
import type { DoneExercise } from "./done-before";
import { fusedSessionsWithSources, type FusedSource } from "./load-fusion";

type Row = Record<string, unknown>;
const NOON = "2027-01-18T10:00:00Z";
const raw = (over: Row = {}): Row => ({ exported_at: "2027-01-20T10:00:00Z", profile: { timezone: "UTC" }, sessions: [], set_logs: [], cardio_logs: [], garmin_activities: [], ...over });
const session = (id: string, over: Row = {}): Row => ({ id, performed_at: NOON, completed_at: "2027-01-18T11:00:00Z", deleted_at: null, duration_min: 60, ...over });
const set = (sessionId: string, slug: string, over: Row = {}): Row => ({ session_id: sessionId, movement: { slug }, weight_kg: 90, reps: 5, set_kind: "main", skipped: false, ...over });
const activity = (id: number, over: Row = {}): Row => ({ garmin_activity_id: id, started_at: NOON, sport: "running", duration_s: 1900, distance_m: 5080.3, summary: { averageHR: 146.4, movingDuration: 1880 }, ...over });
const sourcesOf = (export_: Row): FusedSource[] => fusedSessionsWithSources(export_);
const only = (export_: Row): FusedSource => { const found = sourcesOf(export_); if (found.length !== 1) throw new Error(`expected one session, got ${found.length}`); return found[0]!; };

describe("what the record holds of a strength session they did", () => {
  const lifted = (sets: Row[]) => raw({ sessions: [session("s1")], set_logs: sets });

  it("DC-K4: the weight logged on a sled is evidence, the distance copied from its prescription is not", () => {
    const read = (distance_km?: number) => {
      const slug = "sled-pull";
      const data = raw({ sessions: [session("s1", { prescription: { meta: { coachSession: { modality: "hyrox" } } } })],
        set_logs: [set("s1", slug, { prescription_item_index: 1, reps: null, distance_m: 25 })],
        cardio_logs: [{ session_id: "s1", movement: { slug }, block_index: 2, duration_sec: 1, distance_km }],
      });
      return doneDetailOf(data, only(data))!;
    };
    expect(read().exercises).toEqual([{ slug: "sled-pull", sets: [{ kg: 90 }] }]);
    expect(read().unverifiedStations).toBeUndefined();
    expect(read().cardio).toBeUndefined();
    expect(read(0.018).exercises).toEqual([{ slug: "sled-pull", sets: [{ kg: 90, metres: 18 }] }]);
  });

  it("is the exercises in the order they were done, with sets that were the same counted together", () => {
    const sets = [set("s1", "bench-press-flat"), set("s1", "bench-press-flat"), set("s1", "bench-press-flat"), set("s1", "bench-press-flat", { reps: 4, weight_kg: 92.5 }), set("s1", "pull-up-weighted", { weight_kg: 15, reps: 4 })];
    const export_ = lifted(sets);
    expect(doneDetailOf(export_, only(export_))).toEqual({ exercises: [
      { slug: "bench-press-flat", sets: [{ reps: 5, kg: 90, n: 3 }, { reps: 4, kg: 92.5 }] },
      { slug: "pull-up-weighted", sets: [{ reps: 4, kg: 15 }] },
    ] });
  });

  it("leaves out warm-up sets and skipped sets, and sets of another session, and a set with no reps or time, and a set of no movement", () => {
    const export_ = lifted([set("s1", "bench-press-flat", { set_kind: "warmup", weight_kg: 40 }), set("s1", "bench-press-flat", { skipped: true }), set("other", "bench-press-flat"), set("s1", "bench-press-flat", { reps: null }), { ...set("s1", "x"), movement: null }, set("s1", "front-squat", { weight_kg: 80 })]);
    expect(doneDetailOf(export_, only(export_))).toEqual({ exercises: [{ slug: "front-squat", sets: [{ reps: 5, kg: 80 }] }] });
  });

  it("reads a bodyweight set as reps and the added load of a weighted one, and a set by time as seconds", () => {
    const export_ = lifted([set("s1", "pull-up-overhand", { weight_kg: null, reps: 8 }), set("s1", "pull-up-weighted", { weight_kg: 90, external_load_kg: 15, reps: 5 }), set("s1", "plank", { weight_kg: null, reps: null, duration_sec: 45 })]);
    expect(doneDetailOf(export_, only(export_))).toEqual({ exercises: [
      { slug: "pull-up-overhand", sets: [{ reps: 8 }] }, { slug: "pull-up-weighted", sets: [{ reps: 5, kg: 15 }] }, { slug: "plank", sets: [{ seconds: 45 }] },
    ] });
  });

  it("is nothing for a session with no sets logged, and the sets of the app session a watch activity is", () => {
    const none = raw({ sessions: [session("s1")] });
    expect(sourcesOf(none)).toEqual([expect.objectContaining({ modality: "other" })]);
    const watched = raw({ sessions: [session("s1", { performed_at: "2027-01-18T10:05:00Z" })], set_logs: [set("s1", "bench-press-flat")], garmin_activities: [activity(1, { sport: "strength_training", distance_m: 0, summary: { averageHR: 118 } })] });
    const [source] = sourcesOf(watched);
    expect(source).toMatchObject({ modality: "strength", activity: expect.anything(), session: expect.objectContaining({ id: "s1" }) });
    expect(doneDetailOf(watched, source!)).toEqual({ exercises: [{ slug: "bench-press-flat", sets: [{ reps: 5, kg: 90 }] }] });
    // A strength activity that no app session is has nothing in the record to open.
    const alone = raw({ garmin_activities: [activity(1, { sport: "strength_training", distance_m: 0, summary: {} })] });
    expect(doneDetailOf(alone, only(alone))).toBeUndefined();
  });
});

describe("what the record holds of a run, a ride or a swim they did", () => {
  it("is the watch's distance, the seconds it moved for and the heart rate it averaged, in whole figures", () => {
    const export_ = raw({ garmin_activities: [activity(1)] });
    expect(doneDetailOf(export_, only(export_))).toEqual({ cardio: { distanceM: 5080, seconds: 1880, timeBasis: "moving", avgHr: 146 } });
  });

  it("is the time the watch ran when it gave no moving time, and leaves out what it gave none of", () => {
    const export_ = raw({ garmin_activities: [activity(1, { summary: {}, distance_m: 0 })] });
    expect(doneDetailOf(export_, only(export_))).toEqual({ cardio: { seconds: 1900, timeBasis: "recorded" } });
  });

  it("reads each activity of a day on its own: two runs are two details", () => {
    const export_ = raw({ garmin_activities: [activity(1, { duration_s: 1500, distance_m: 4200, summary: {} }), activity(2, { started_at: "2027-01-18T16:00:00Z", duration_s: 2580, distance_m: 7300, summary: {} })] });
    const details = sourcesOf(export_).map((source) => doneDetailOf(export_, source));
    expect(details).toEqual([{ cardio: { distanceM: 4200, seconds: 1500, timeBasis: "recorded" } }, { cardio: { distanceM: 7300, seconds: 2580, timeBasis: "recorded" } }]);
  });

  it.each(["run", "swim"] as const)("DC-K4: incomplete %s distances cannot support a whole-session pace", (modality) => {
    const data = raw({ sessions: [session("s1", { duration_min: 35 })], cardio_logs: [
      { session_id: "s1", modality, duration_sec: 1500, distance_km: "1.250" },
      { session_id: "s1", modality, duration_sec: 600, distance_km: null },
    ] });
    const detail = doneDetailOf(data, only(data));
    const seen = coachSessionOf({ modality, minutes: 35, detail });
    expect(seen.cardio).toEqual({ seconds: 2100, timeBasis: "recorded" });
  });

  it("is what the app's cardio log holds for a cardio session the watch did not record", () => {
    const export_ = raw({ sessions: [session("s1", { duration_min: 40 })], cardio_logs: [{ session_id: "s1", modality: "run", duration_sec: 2400, distance_km: 6.5, avg_hr_bpm: 152 }] });
    const source = only(export_);
    // Held on its own, an app session of one sport's cardio is that sport.
    expect(source.modality).toBe("run");
    expect(doneDetailOf(export_, source)).toEqual({ cardio: { distanceM: 6500, seconds: 2400, timeBasis: "recorded", avgHr: 152 } });
    const two = raw({ sessions: [session("s1")], cardio_logs: [{ session_id: "s1", modality: "run", duration_sec: 600, distance_km: 1, avg_hr_bpm: 140 }, { session_id: "s1", modality: "run", duration_sec: 1200, distance_km: 3, avg_hr_bpm: 150 }] });
    expect(doneDetailOf(two, { ...only(two), modality: "run" })).toEqual({ cardio: { distanceM: 4000, seconds: 1800, timeBasis: "recorded" } });
  });

  it("is a swim's distance in metres and the time it moved for, and a ride's distance and heart rate", () => {
    const swum = raw({ garmin_activities: [activity(1, { sport: "lap_swimming", distance_m: 1500, duration_s: 2000, summary: { movingDuration: 1800 } })] });
    expect(doneDetailOf(swum, only(swum))).toEqual({ cardio: { distanceM: 1500, seconds: 1800, timeBasis: "moving" } });
    const rode = raw({ garmin_activities: [activity(1, { sport: "cycling", distance_m: 20000, duration_s: 3600, summary: { averageHR: 130 } })] });
    expect(doneDetailOf(rode, only(rode))).toEqual({ cardio: { distanceM: 20000, seconds: 3600, timeBasis: "recorded", avgHr: 130 } });
  });

  it("is nothing for a kind of session that has no figures to show", () => {
    const export_ = raw({ garmin_activities: [activity(1, { sport: "yoga" })] });
    expect(doneDetailOf(export_, only(export_))).toBeUndefined();
  });
});

describe("what the coach is given of a session", () => {
  const lift = (sets: DoneExercise["sets"], slug = "bench-press-flat"): DoneExercise => ({ slug, sets });

  it("is its kind and minutes, and the exercises of a strength session with their sets, cut to what a session holds", () => {
    expect(coachSessionOf({ modality: "strength", minutes: 63 })).toEqual({ modality: "strength", minutes: 63 });
    const detail = { exercises: [lift([{ reps: 8, kg: 30, n: 2 }], "single-leg-rdl-bb")] };
    expect(coachSessionOf({ modality: "strength", minutes: 63, detail })).toEqual({ modality: "strength", minutes: 63, exercises: detail.exercises });
    const many = coachSessionOf({ modality: "strength", minutes: 63, detail: { exercises: Array.from({ length: 20 }, (_, index) => lift(Array.from({ length: 15 }, (_, at) => ({ reps: at + 1 })), `movement-${index}`)) } });
    expect(many.exercises).toHaveLength(14);
    expect(many.exercises![0]!.sets).toHaveLength(12);
  });

  it("is a run's distance, time, heart rate and pace per kilometre, and a swim's time per 100 metres, and a ride's figures with no pace", () => {
    const cardio = { distanceM: 8000, seconds: 2580, avgHr: 146 };
    expect(coachSessionOf({ modality: "run", minutes: 43, detail: { cardio } }).cardio).toEqual({ ...cardio, paceSecPerKm: 323 });
    expect(coachSessionOf({ modality: "swim", minutes: 40, detail: { cardio: { distanceM: 1500, seconds: 1800 } } }).cardio).toEqual({ distanceM: 1500, seconds: 1800, secPer100m: 120 });
    expect(coachSessionOf({ modality: "bike", minutes: 60, detail: { cardio: { distanceM: 20000, seconds: 3600, avgHr: 130 } } }).cardio).toEqual({ distanceM: 20000, seconds: 3600, avgHr: 130 });
  });

  it("has no pace for a run with no distance or no time, and is not given the card's own detail", () => {
    expect(coachSessionOf({ modality: "run", minutes: 30, detail: { cardio: { seconds: 1800 } } }).cardio).toEqual({ seconds: 1800 });
    expect(coachSessionOf({ modality: "run", minutes: 30, detail: { cardio: { distanceM: 5000 } } }).cardio).toEqual({ distanceM: 5000 });
    expect(coachSessionOf({ modality: "run", minutes: 30, detail: { cardio: { distanceM: 0, seconds: 1800 } } }).cardio).toEqual({ distanceM: 0, seconds: 1800 });
    expect(coachSessionOf({ modality: "run", minutes: 30, detail: { cardio: { distanceM: 5000, seconds: 1800 } } })).not.toHaveProperty("detail");
  });
});

describe("the records a session of the record was made from", () => {
  it("are the activity and the app session of a watch session that is one, and the app session alone of one the watch did not record", () => {
    const linked = raw({ sessions: [session("s1", { performed_at: "2027-01-18T10:05:00Z" })], set_logs: [set("s1", "bench-press-flat")], garmin_activities: [activity(1, { sport: "strength_training" })] });
    expect(sourcesOf(linked)).toEqual([expect.objectContaining({ activity: expect.objectContaining({ garmin_activity_id: 1 }), session: expect.objectContaining({ id: "s1" }) })]);
    const free = raw({ sessions: [session("s1")], set_logs: [set("s1", "bench-press-flat")] });
    const [alone] = sourcesOf(free);
    expect(alone).toMatchObject({ modality: "strength", session: { id: "s1" } });
    expect(alone).not.toHaveProperty("activity");
    // The same session with the watch's activity hours away is two sessions.
    const apart = raw({ sessions: [session("s1")], set_logs: [set("s1", "bench-press-flat")], garmin_activities: [activity(1, { started_at: "2027-01-18T18:00:00Z" })] });
    expect(sourcesOf(apart)).toHaveLength(2);
  });

  it("pair a watch activity with the app session closest to it in time, and a cardio session logged in the app with the activity of its day by length", () => {
    const two = raw({ sessions: [session("far", { performed_at: "2027-01-18T10:25:00Z" }), session("near", { performed_at: "2027-01-18T10:03:00Z" })], set_logs: [set("far", "front-squat"), set("near", "bench-press-flat")], garmin_activities: [activity(1, { sport: "strength_training" })] });
    const found = sourcesOf(two).filter((source) => source.activity);
    expect(found[0]!.session).toMatchObject({ id: "near" });
    const cardio = raw({ sessions: [session("s1", { performed_at: "2027-01-18T23:00:00Z", duration_min: 32 })], cardio_logs: [{ session_id: "s1", modality: "run", duration_sec: 1900 }], garmin_activities: [activity(1, { started_at: "2027-01-18T07:00:00Z" })] });
    expect(sourcesOf(cardio)).toEqual([expect.objectContaining({ activity: expect.objectContaining({ garmin_activity_id: 1 }), session: expect.objectContaining({ id: "s1" }) })]);
  });
});
