import { describe, expect, it } from "vitest";
import { baselineWeekMinutes, fusedWeeklyLoad, watchLinks } from "./load-fusion";
import { watchSessionIdOf } from "./watch-match-run";
import { athleteSkeleton } from "./athlete-skeleton";
import { longHistory } from "./history-brief";
import { sessionsInCoachSummary } from "./training-summary";
import { addDaysToYmd } from "../dates";
import { garminSummaryFromExport } from "./garmin-summary";

const watch = (startedAt: string, sport: string, minutes: number) => ({ started_at: startedAt, sport, duration_s: minutes * 60, distance_m: 0, summary: {} });
const session = (id: string, performedAt: string, minutes: number, extra: Record<string, unknown> = {}) =>
  ({ id, performed_at: performedAt, completed_at: performedAt, deleted_at: null, duration_min: minutes, ...extra });
const exportOf = (parts: Record<string, unknown>) => ({ exported_at: "2026-11-22T10:00:00Z", ...parts });
const week = (load: ReturnType<typeof fusedWeeklyLoad>, weekStart: string) => load.find((entry) => entry.weekStart === weekStart)!;

describe("fused weekly load", () => {
  it.each([["run", 14], ["strength", 19]] as const)("reads an app-only %s return after %i weeks without padding the record before it began", (sport, gap) => {
    const sessions = Array.from({ length: 12 }, (_, i) => session(String(i), `${addDaysToYmd("2026-11-16", (i - 11 - gap) * 7)}T08:00:00Z`, 120));
    const raw = exportOf({
      sessions,
      ...(sport === "run" ? { cardio_logs: sessions.map(({ id }) => ({ session_id: id, modality: sport, duration_sec: 7200 })) } : { set_logs: sessions.map(({ id }) => ({ session_id: id })) }),
    });
    expect(sessionsInCoachSummary(raw)).toEqual([]);
    const built = athleteSkeleton(raw, { goals: { events: [{ kind: "general", date: "2027-04-04", provenance: "reported" }] } }, { asOf: "2026-11-22" });
    expect(built.returning).toMatchObject({ weeks: gap, typical: { [sport]: 120 } });
    expect(longHistory(built.history, "2026-11-22")?.modalities[sport].weeklyMinutes).toEqual([...Array(12).fill(120), ...Array(gap).fill(0)]);
    expect(longHistory(fusedWeeklyLoad(exportOf({})), "2026-11-22")).toBeNull();
  });

  it("keeps both nearby runs when only the second has a recording, regardless of export order", () => {
    const runs = [session("early", "2026-11-19T08:00:00Z", 15), session("late", "2026-11-19T08:25:00Z", 20)];
    const activity = watch("2026-11-19T08:25:00Z", "running", 20);
    for (const sessions of [runs, [...runs].reverse()]) {
      const raw = exportOf({ sessions, cardio_logs: runs.map((run) => ({ session_id: run.id, modality: "run", duration_sec: run.duration_min * 60 })), garmin_activities: [activity] });
      expect(watchLinks(raw).sessionOf.get(activity)?.["id"]).toBe("late");
      expect(fusedWeeklyLoad(raw).at(-1)).toMatchObject({ sessions: 2, byModality: { run: 35 } });
    }
  });

  it("does not turn a failed sync into weeks off, or a short record into a three-week baseline", () => {
    const raw = exportOf({ garmin_activities: [{ ...watch("2026-11-05T08:00:00Z", "cycling", 60), fetched_at: "2026-11-09T10:00:00Z" }] });
    const stale = fusedWeeklyLoad({ ...raw, garmin_sync_state: [{ last_status: "unavailable" }] });
    expect(longHistory(stale, "2026-11-22")?.modalities.bike.weeklyMinutes).toEqual([60]);
    expect(longHistory(fusedWeeklyLoad(raw), "2026-11-22")?.modalities.bike.weeklyMinutes).toEqual([60, 0, 0]);
    expect(baselineWeekMinutes(fusedWeeklyLoad(raw), "2026-11-15")).toBeNull();
  });

  it("reserves explicit matches before proximity, and never gives one session to two recordings", () => {
    const first = { ...watch("2026-11-19T08:00:00Z", "lap_swimming", 20), garmin_activity_id: 811 };
    const second = { ...first, started_at: "2026-11-19T08:10:00Z", garmin_activity_id: 812 };
    for (const id of ["manual", watchSessionIdOf(812)]) {
      const raw = exportOf({ sessions: [session(id, first.started_at, 20)], garmin_activities: [first, second],
        coach_memory: id === "manual" ? [{ kind: "observation", topic: "swim-recorded", data: { activityId: "812", sessionId: id } }] : [] });
      expect([...watchLinks(raw).activities]).toEqual([second]);
    }
    const saved = exportOf({ sessions: [session("saved", first.started_at, 20)], garmin_activities: [first, second],
      coach_memory: [{ kind: "observation", topic: "workout-saved", data: { sessionId: "saved", watch: { modality: "swim", startedAt: second.started_at, minutes: 20 } } }] });
    expect([...watchLinks(saved).activities]).toEqual([second]);
  });

  it("counts a watch activity and the app session it matches once, at the watch's duration", () => {
    const load = fusedWeeklyLoad(exportOf({
      sessions: [session("s1", "2026-11-19T18:27:00Z", 40)],
      set_logs: [{ session_id: "s1" }],
      garmin_activities: [watch("2026-11-19T18:32:00Z", "strength_training", 67)],
    }));
    expect(week(load, "2026-11-16")).toMatchObject({ sessions: 1, minutes: 67, byModality: { strength: 67 } });
  });

  it("counts an app session with no watch activity at its logged duration, and a watch-only activity on its own", () => {
    const load = fusedWeeklyLoad(exportOf({
      sessions: [session("s1", "2026-11-18T08:00:00Z", 50), session("s2", "2026-11-17T08:00:00Z", 30)],
      set_logs: [{ session_id: "s1" }],
      garmin_activities: [watch("2026-11-20T06:30:00Z", "running", 41), watch("2026-11-17T18:20:00Z", "lap_swimming", 37)],
    }));
    expect(week(load, "2026-11-16")).toMatchObject({ sessions: 4, minutes: 158, byModality: { strength: 50, run: 41, swim: 37, other: 30 } });
  });

  it("leaves out Strava-linked sessions, deleted sessions and anything after the export", () => {
    const load = fusedWeeklyLoad(exportOf({
      sessions: [
        session("a", "2026-11-18T08:00:00Z", 60, { strava_activity_id: 5 }),
        session("b", "2026-11-19T08:00:00Z", 60, { deleted_at: "2026-11-20T00:00:00Z" }),
      ],
      garmin_activities: [watch("2026-11-23T08:00:00Z", "running", 60)],
    }));
    expect(load.reduce((sum, entry) => sum + entry.minutes, 0)).toBe(0);
  });

  it("covers twelve Monday-aligned weeks and has nothing without an export date", () => {
    const load = fusedWeeklyLoad(exportOf({}));
    expect(load).toHaveLength(12);
    expect(load.at(-1)!.weekStart).toBe("2026-11-16");
    expect(fusedWeeklyLoad({})).toEqual([]);
  });

  it("counts the minutes of an activity whether or not the watch gave it a load: the plan is by minutes", () => {
    const withLoad = (startedAt: string, sport: string, minutes: number, points: number) => ({ ...watch(startedAt, sport, minutes), summary: { activityTrainingLoad: points } });
    const load = fusedWeeklyLoad(exportOf({ garmin_activities: [withLoad("2026-11-17T15:00:00Z", "running", 20, 91), withLoad("2026-11-19T15:00:00Z", "running", 40, 40), watch("2026-11-20T15:00:00Z", "running", 30)] }));
    expect(week(load, "2026-11-16").byModality).toEqual({ run: 90 });
    expect(week(load, "2026-11-16")).not.toHaveProperty("load");
  });

  it("counts indoor cardio as a class only in the slot the athlete named, in their own time zone, and as HYROX-style work otherwise", () => {
    const rules = [{ sport: "indoor_cardio", otherwise: "hyrox" as const, classes: [{ name: "gymnastics", weekday: "Wed" as const, from: "17:00", to: "23:00" }] }];
    const profile = { timezone: "Europe/Helsinki" };
    const load = fusedWeeklyLoad(exportOf({
      profile,
      garmin_activities: [
        watch("2026-11-18T17:05:00Z", "indoor_cardio", 76), // Wednesday 19:05 in Helsinki
        watch("2026-11-17T12:36:00Z", "indoor_cardio", 20), // Tuesday afternoon
        watch("2026-11-18T08:00:00Z", "indoor_cardio", 30), // Wednesday 10:00: before the class
      ],
    }), 12, rules);
    expect(week(load, "2026-11-16").byModality).toEqual({ class: 76, hyrox: 50 });
    expect(week(fusedWeeklyLoad(exportOf({ garmin_activities: [watch("2026-11-17T12:36:00Z", "indoor_cardio", 20)] })), "2026-11-16").byModality).toEqual({ other: 20 });
  });

  it("leaves a class the athlete left out of their plan out of the load and of the activities the coach reads, and keeps the rest of that sport", () => {
    const slot = { name: "gymnastics", weekday: "Wed" as const, from: "17:00", to: "23:00" };
    const rules = (ignored: boolean) => [{ sport: "indoor_cardio", otherwise: "hyrox" as const, classes: [ignored ? { ...slot, ignored: true as const } : slot] }];
    const raw = exportOf({
      profile: { timezone: "Europe/Helsinki" },
      garmin_activities: [watch("2026-11-18T17:05:00Z", "indoor_cardio", 76), watch("2026-11-17T12:36:00Z", "indoor_cardio", 20), watch("2026-11-19T06:30:00Z", "running", 40)],
    });
    expect(week(fusedWeeklyLoad(raw, 12, rules(false)), "2026-11-16")).toMatchObject({ sessions: 3, minutes: 136, byModality: { class: 76, hyrox: 20, run: 40 } });
    expect(week(fusedWeeklyLoad(raw, 12, rules(true)), "2026-11-16")).toMatchObject({ sessions: 2, minutes: 60, byModality: { hyrox: 20, run: 40 } });
    expect(garminSummaryFromExport(raw, rules(false))!.activities.map((entry) => entry.modality).sort()).toEqual(["class", "hyrox", "run"]);
    expect(garminSummaryFromExport(raw, rules(true))!.activities.map((entry) => entry.modality).sort()).toEqual(["hyrox", "run"]);
  });

  it("takes the baseline from the last complete weeks only", () => {
    const load = fusedWeeklyLoad(exportOf({
      garmin_activities: [
        watch("2026-10-27T08:00:00Z", "running", 300), watch("2026-11-04T08:00:00Z", "running", 360),
        watch("2026-11-11T08:00:00Z", "running", 420), watch("2026-11-17T08:00:00Z", "running", 480),
      ],
    }));
    expect(baselineWeekMinutes(load, "2026-11-22")).toBe(420);
    expect(baselineWeekMinutes(load, "2026-11-21")).toBe(360);
    expect(baselineWeekMinutes(load.slice(-2), "2026-11-22")).toBeNull();
  });
});

describe("a cardio session logged after the fact and the watch's activity of it", () => {
  const cardio = (sessionId: string, modality: string, minutes: number) => ({ session_id: sessionId, modality, duration_sec: minutes * 60 });
  // A run told to the coach at 20:00 that the watch recorded at 17:00 the same day, which syncs the morning after.
  const told = (over: { sport?: string; watchMinutes?: number; watchAt?: string; toldMinutes?: number } = {}) => exportOf({
    sessions: [session("s1", "2026-11-19T20:00:00Z", over.toldMinutes ?? 20)],
    cardio_logs: [cardio("s1", "run", over.toldMinutes ?? 20)],
    garmin_activities: [watch(over.watchAt ?? "2026-11-19T17:00:00Z", over.sport ?? "running", over.watchMinutes ?? 22)],
  });
  const total = (raw: Record<string, unknown>) => week(fusedWeeklyLoad(raw), "2026-11-16");

  it("counts a run told after it and the watch's run of the same day once, at the watch's length", () => {
    expect(total(told())).toMatchObject({ sessions: 1, minutes: 22, byModality: { run: 22 } });
  });

  it("DC-K4: a later recording cannot replace an already completed app run of similar length", () => {
    const earlier = told({ watchAt: "2026-11-19T21:30:00Z" });
    const raw = { ...earlier, planned_sessions: [{ prescription: {
      meta: { coachSession: { modality: "run", matchAfter: "2026-11-19T21:00:00Z" } },
    } }] };
    expect(total(raw)).toMatchObject({ sessions: 2, byModality: { run: 42 } });
    expect(total(earlier)).toMatchObject({ sessions: 1, byModality: { run: 22 } });
    // When backfilled after both, the app's time alone does not establish a separate workout.
    expect(total({ ...raw, sessions: [session("s1", "2026-11-19T20:00:00Z", 20, { completed_at: "2026-11-20T08:00:00Z" })] }))
      .toMatchObject({ sessions: 1, byModality: { run: 22 } });
  });

  it("DC-K4: an app session completing an additional run stays separate from the earlier watch run", () => {
    const raw = { ...told(), planned_sessions: [{ completed_session_id: "s1", prescription: {
      meta: { coachSession: { modality: "run", matchAfter: "2026-11-19T18:00:00Z" } },
    } }] };
    expect(total(raw)).toMatchObject({ sessions: 2, byModality: { run: 42 } });
    expect(total({ ...raw, garmin_activities: [watch("2026-11-19T19:00:00Z", "running", 22)] }))
      .toMatchObject({ sessions: 1, byModality: { run: 22 } });
  });

  it("counts them twice when only the sport differs, each under its own sport: the run the athlete told is a run", () => {
    expect(total(told({ sport: "cycling" }))).toMatchObject({ sessions: 2, minutes: 42, byModality: { bike: 22, run: 20 } });
  });

  it("counts a lift and a watch run that started within half an hour of it as two sessions when the lift was over before the run began, and as one recorded under the wrong sport when they went on together", () => {
    const lift = (minutes: number, extra: Record<string, unknown> = {}) => exportOf({
      sessions: [session("s1", "2026-11-19T18:00:00Z", minutes)],
      set_logs: [{ session_id: "s1" }],
      ...extra,
    });
    for (const sport of ["running", "cycling", "lap_swimming", "walking"]) {
      const raw = lift(20, { garmin_activities: [watch("2026-11-19T18:25:00Z", sport, 40)] });
      expect(total(raw), sport).toMatchObject({ sessions: 2, minutes: 60 });
      expect(Object.keys(total(raw).byModality).sort(), sport).toHaveLength(2);
      // Varying only the length of the lift: one that was still going on when the run began is the run's session.
      expect(total(lift(45, { garmin_activities: [watch("2026-11-19T18:05:00Z", sport, 40)] })), sport).toMatchObject({ sessions: 1, minutes: 40 });
    }
    // A lift whose length is not known could have been going on, as it always was.
    const unknown = exportOf({ sessions: [{ ...session("s1", "2026-11-19T18:00:00Z", 0), duration_min: null }], set_logs: [{ session_id: "s1" }], garmin_activities: [watch("2026-11-19T18:25:00Z", "running", 40)] });
    expect(total(unknown)).toMatchObject({ sessions: 1 });
    // The watch's strength activity, one it could not name and a HYROX one at the same time are the lift.
    for (const sport of ["strength_training", "fitness_equipment_x", "hyrox"]) expect(total(lift(20, { garmin_activities: [watch("2026-11-19T18:25:00Z", sport, 50)] })), sport).toMatchObject({ sessions: 1, minutes: 50 });
  });

  it("counts a cardio session of one sport and a watch activity of another as two sessions when one was over before the other began, and as one when they went on together", () => {
    const run = (sport: string, at: string) => exportOf({
      sessions: [session("s1", "2026-11-19T18:00:00Z", 20)],
      cardio_logs: [cardio("s1", "run", 20)],
      garmin_activities: [watch(at, sport, 30)],
    });
    expect(total(run("cycling", "2026-11-19T18:25:00Z"))).toMatchObject({ sessions: 2, minutes: 50 });
    expect(total(run("cycling", "2026-11-19T18:05:00Z"))).toMatchObject({ sessions: 1, minutes: 30 });
    expect(total(run("running", "2026-11-19T18:25:00Z"))).toMatchObject({ sessions: 1, minutes: 30 });
    expect(total(run("fitness_equipment_x", "2026-11-19T18:25:00Z"))).toMatchObject({ sessions: 1 });
  });

  it("counts an app session with no watch activity under the one sport it holds, and as other when it holds two or none", () => {
    const only = (modalities: string[]) => exportOf({
      sessions: [session("s1", "2026-11-19T20:00:00Z", 60)],
      cardio_logs: modalities.map((modality) => ({ session_id: "s1", modality, duration_sec: 1800 })),
    });
    expect(total(only(["bike"])).byModality).toEqual({ bike: 60 });
    expect(total(only(["swimming"])).byModality).toEqual({ swim: 60 });
    expect(total(only(["run", "run"])).byModality).toEqual({ run: 60 });
    expect(total(only(["bike", "run"])).byModality).toEqual({ other: 60 });
    expect(total(only([])).byModality).toEqual({ other: 60 });
    // With sets in it, it is strength whatever cardio it holds.
    expect(total({ ...only(["run"]), set_logs: [{ session_id: "s1" }] }).byModality).toEqual({ strength: 60 });
  });

  it("counts them twice when only the day differs, in the athlete's own time zone", () => {
    expect(total(told({ watchAt: "2026-11-18T17:00:00Z" }))).toMatchObject({ sessions: 2 });
    const night = { ...told({ watchAt: "2026-11-19T22:30:00Z" }), profile: { timezone: "Europe/Helsinki" }, sessions: [session("s1", "2026-11-20T06:00:00Z", 20)] };
    expect(total(night)).toMatchObject({ sessions: 1, minutes: 22 });
    expect(total({ ...night, profile: { timezone: "UTC" } })).toMatchObject({ sessions: 2 });
  });

  it("counts them twice when only the lengths differ by more than the same-session factor", () => {
    expect(total(told({ watchMinutes: 30 }))).toMatchObject({ sessions: 1 });
    expect(total(told({ watchMinutes: 31 }))).toMatchObject({ sessions: 2 });
    expect(total(told({ watchMinutes: 45 }))).toMatchObject({ sessions: 2, minutes: 65 });
    expect(total(told({ toldMinutes: 33, watchMinutes: 22 }))).toMatchObject({ sessions: 1 });
    expect(total(told({ toldMinutes: 34, watchMinutes: 22 }))).toMatchObject({ sessions: 2 });
  });

  it("pairs one session with one activity: two told runs and one watch run is two sessions, the closest in length is the one linked", () => {
    const raw = exportOf({
      sessions: [session("s1", "2026-11-19T19:00:00Z", 20), session("s2", "2026-11-19T20:00:00Z", 24)],
      cardio_logs: [cardio("s1", "run", 20), cardio("s2", "run", 24)],
      garmin_activities: [watch("2026-11-19T17:00:00Z", "running", 25)],
    });
    expect(total(raw)).toMatchObject({ sessions: 2, minutes: 45 });
  });

  it("does not link a session of lifting, or of more than one sport", () => {
    const withSets = { ...told(), set_logs: [{ session_id: "s1" }] };
    expect(total(withSets)).toMatchObject({ sessions: 2 });
    const mixed = { ...told(), cardio_logs: [cardio("s1", "run", 10), cardio("s1", "bike", 10)] };
    expect(total(mixed)).toMatchObject({ sessions: 2 });
  });

  it("links a swim the athlete logged to the watch's pool swim, and not an activity another session already is", () => {
    const swim = exportOf({
      sessions: [session("s1", "2026-11-19T20:00:00Z", 32)],
      cardio_logs: [cardio("s1", "swim", 32)],
      garmin_activities: [watch("2026-11-19T16:00:00Z", "lap_swimming", 35)],
    });
    expect(total(swim)).toMatchObject({ sessions: 1, minutes: 35, byModality: { swim: 35 } });
    const taken = { ...swim, sessions: [session("s1", "2026-11-19T20:00:00Z", 32), session("s2", "2026-11-19T16:10:00Z", 30)], cardio_logs: [cardio("s1", "swim", 32), cardio("s2", "swim", 30)] };
    expect(total(taken)).toMatchObject({ sessions: 2 });
  });

  it("links a swim of the swimming module, whichever way it was logged, to the watch's pool swim: one swim recorded from the watch on the watch's start, and one logged by hand the evening after", () => {
    const fromWatch = exportOf({
      sessions: [session("s1", "2026-11-19T16:00:00Z", 24)],
      cardio_logs: [cardio("s1", "swimming", 24)],
      garmin_activities: [watch("2026-11-19T16:00:00Z", "lap_swimming", 35)],
    });
    expect(total(fromWatch)).toMatchObject({ sessions: 1, minutes: 35, byModality: { swim: 35 } });
    const byHand = { ...fromWatch, sessions: [session("s1", "2026-11-19T20:00:00Z", 32)], cardio_logs: [cardio("s1", "swimming", 32)] };
    expect(total(byHand)).toMatchObject({ sessions: 1, minutes: 35, byModality: { swim: 35 } });
    const another = { ...byHand, garmin_activities: [watch("2026-11-19T16:00:00Z", "lap_swimming", 80)] };
    expect(total(another)).toMatchObject({ sessions: 2 });
  });

  it("marks the watch activity as in the app for the coach summary, by the same rule", () => {
    const raw = told();
    expect(garminSummaryFromExport(raw)!.activities[0]).toMatchObject({ modality: "run", inApp: true });
    expect(garminSummaryFromExport(told({ watchMinutes: 45 }))!.activities[0]).toMatchObject({ inApp: false });
  });

  it("reads the day of the session where the athlete lives, as it does for the watch", () => {
    const raw = {
      ...told({ watchAt: "2026-11-20T05:00:00Z" }), profile: { timezone: "Europe/Helsinki" },
      sessions: [session("s1", "2026-11-19T23:30:00Z", 20)], // 01:30 on the 20th in Helsinki
    };
    expect(total(raw)).toMatchObject({ sessions: 1, minutes: 22 });
    expect(total({ ...raw, profile: { timezone: "UTC" } })).toMatchObject({ sessions: 2 });
  });

  it("links each sport the app logs to the watch's name for it, and nothing the app calls other", () => {
    const sports: [string, string][] = [["run", "running"], ["bike", "cycling"], ["row", "rowing"], ["swim", "lap_swimming"], ["walk", "walking"]];
    for (const [app, watched] of sports) {
      expect(total(exportOf({ sessions: [session("s1", "2026-11-19T20:00:00Z", 20)], cardio_logs: [cardio("s1", app, 20)], garmin_activities: [watch("2026-11-19T17:00:00Z", watched, 22)] }))).toMatchObject({ sessions: 1, minutes: 22 });
    }
    expect(total(exportOf({ sessions: [session("s1", "2026-11-19T20:00:00Z", 20)], cardio_logs: [cardio("s1", "other_cardio", 20)], garmin_activities: [watch("2026-11-19T17:00:00Z", "fitness_equipment", 22)] }))).toMatchObject({ sessions: 2 });
  });

  it("adds the blocks of one sport, and leaves a session that is already a watch activity with that one", () => {
    const blocks = { ...told({ watchMinutes: 22 }), cardio_logs: [cardio("s1", "run", 10), cardio("s1", "run", 10)] };
    expect(total(blocks)).toMatchObject({ sessions: 1, minutes: 22 });
    const already = exportOf({
      sessions: [session("s1", "2026-11-19T17:10:00Z", 20)], cardio_logs: [cardio("s1", "run", 20)],
      garmin_activities: [watch("2026-11-19T17:00:00Z", "running", 22), watch("2026-11-19T08:00:00Z", "running", 21)],
    });
    expect(total(already)).toMatchObject({ sessions: 2, minutes: 43 });
    expect(garminSummaryFromExport(already)!.activities.map((activity) => activity.inApp)).toEqual([true, false]);
  });
});
