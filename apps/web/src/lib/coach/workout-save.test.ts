import { describe, expect, it } from "vitest";
import { seedCatalog } from "./seed-catalog";
import { cardioClientIdOf, choosePerformedAt, idFrom, kindOfLog, localInstant, saveWorkout, sessionIdOf, setClientIdOf, setRowsOf, type SaveResult } from "./workout-save";
import { fakeWorkoutWriter, type Step } from "./workout-fake";
import type { WorkoutLog } from "./workout-log";

const catalog = seedCatalog();
const PROPOSAL = "11111111-1111-4111-8111-111111111111";
const NOW = new Date("2026-11-24T16:00:00.000Z");
const squats = (reps = 5) => Array.from({ length: 3 }, () => ({ reps, kg: 100, seconds: null, metres: null, rpe: null }));
const log = (over: Partial<WorkoutLog> = {}): WorkoutLog => ({
  date: "2026-11-24", time: null, title: "Lower body", exercises: [{ slug: "back-squat-high-bar", sets: squats() }], cardio: [], notes: null, ...over,
});
const ride: WorkoutLog["cardio"][number] = { slug: "bike-outdoor-easy", modality: "bike", minutes: 20, km: 7.4 };
const swim: WorkoutLog["cardio"][number] = { slug: null, modality: "swim", minutes: 32, km: 1.5 };

const watch = (startedAt: string, sport = "strength_training", minutes = 58) => ({ garmin_activity_id: startedAt, started_at: startedAt, sport, duration_s: minutes * 60 });
const appSession = (performedAt: string, id = "s-app") => ({ id, performed_at: performedAt, completed_at: performedAt, deleted_at: null });
const raw = (activities: unknown[] = [], sessions: unknown[] = [], timezone = "Europe/Helsinki") => ({ exported_at: "2026-11-24T20:00:00Z", profile: { timezone }, garmin_activities: activities, sessions });

describe("when a workout the athlete told was done", () => {
  it("is the time they gave, on their own clock, and now when the time is still to come", () => {
    expect(choosePerformedAt({ log: log({ time: "17:30" }), raw: raw(), now: NOW }).performedAt).toBe("2026-11-24T15:30:00.000Z");
    expect(choosePerformedAt({ log: log({ time: "19:30" }), raw: raw(), now: NOW }).performedAt).toBe(NOW.toISOString());
    expect(choosePerformedAt({ log: log({ time: "09:15", date: "2026-11-20" }), raw: raw(), now: NOW }).performedAt).toBe("2026-11-20T07:15:00.000Z");
    // Helsinki is two hours ahead of UTC in winter and three in summer.
    expect(localInstant("2026-07-01", "12:00", "Europe/Helsinki").toISOString()).toBe("2026-07-01T09:00:00.000Z");
    expect(localInstant("2026-11-24", "12:00", "America/New_York").toISOString()).toBe("2026-11-24T17:00:00.000Z");
    expect(localInstant("2026-11-24", "12:00", "Not/AZone").toISOString()).toBe("2026-11-24T12:00:00.000Z");
  });

  it("is the start and the length of the watch activity of its kind when there is exactly one that day, so that the coach counts it once, and says so", () => {
    const placed = choosePerformedAt({ log: log(), raw: raw([watch("2026-11-24T15:32:00Z")]), now: NOW });
    expect(placed).toEqual({ performedAt: "2026-11-24T15:32:00.000Z", durationMin: 58, watch: { modality: "strength", startedAt: "2026-11-24T15:32:00.000Z", minutes: 58 } });
  });

  it("is not that activity when there is more than one of its kind, none of its kind, or one the app already holds a session for", () => {
    const now = { performedAt: NOW.toISOString(), durationMin: null, watch: null };
    expect(choosePerformedAt({ log: log(), raw: raw([watch("2026-11-24T08:00:00Z"), watch("2026-11-24T15:32:00Z")]), now: NOW })).toEqual(now);
    expect(choosePerformedAt({ log: log(), raw: raw([watch("2026-11-24T15:32:00Z", "running")]), now: NOW })).toEqual(now);
    expect(choosePerformedAt({ log: log(), raw: raw([watch("2026-11-24T15:32:00Z")], [appSession("2026-11-24T15:55:00Z")]), now: NOW })).toEqual(now);
    // 31 minutes away is not the same session, and 30 is.
    expect(choosePerformedAt({ log: log(), raw: raw([watch("2026-11-24T15:32:00Z")], [appSession("2026-11-24T16:03:00Z")]), now: NOW }).watch).not.toBeNull();
    expect(choosePerformedAt({ log: log(), raw: raw([watch("2026-11-24T15:32:00Z")], [appSession("2026-11-24T16:02:00Z")]), now: NOW }).watch).toBeNull();
  });

  it("is changed by one input: the same workout is that activity when it starts on the day, and not when it starts on the next", () => {
    expect(choosePerformedAt({ log: log(), raw: raw([watch("2026-11-24T15:32:00Z")]), now: NOW }).watch).not.toBeNull();
    expect(choosePerformedAt({ log: log(), raw: raw([watch("2026-11-25T15:32:00Z")]), now: NOW }).watch).toBeNull();
    // The day is the athlete's: 23:30 UTC is already the next day where they live.
    expect(choosePerformedAt({ log: log({ date: "2026-11-24" }), raw: raw([watch("2026-11-23T23:30:00Z")]), now: NOW }).watch).not.toBeNull();
    expect(choosePerformedAt({ log: log({ date: "2026-11-24" }), raw: raw([watch("2026-11-24T23:30:00Z")]), now: NOW }).watch).toBeNull();
  });

  it("does not count the session a first attempt made as one the app already holds, so that a second attempt places the workout where the first did", () => {
    const first = choosePerformedAt({ log: log(), raw: raw([watch("2026-11-24T15:32:00Z")]), now: NOW, ownSessionId: "mine" });
    const second = choosePerformedAt({ log: log(), raw: raw([watch("2026-11-24T15:32:00Z")], [appSession("2026-11-24T15:32:00Z", "mine")]), now: new Date("2026-11-24T16:30:00Z"), ownSessionId: "mine" });
    expect(second).toEqual(first);
  });

  it("follows what the athlete said of a watch sport, and a cardio workout is the one kind its cardio is", () => {
    const rules = [{ sport: "indoor_cardio", classes: [], otherwise: "strength" as const }];
    expect(choosePerformedAt({ log: log(), raw: raw([watch("2026-11-24T15:32:00Z", "indoor_cardio")]), now: NOW }).watch).toBeNull();
    expect(choosePerformedAt({ log: log(), raw: raw([watch("2026-11-24T15:32:00Z", "indoor_cardio")]), rules, now: NOW }).watch).not.toBeNull();
    expect(kindOfLog(log())).toBe("strength");
    expect(kindOfLog(log({ exercises: [], cardio: [ride] }))).toBe("bike");
    expect(kindOfLog(log({ exercises: [], cardio: [ride, { ...ride, slug: "run-easy-z2", modality: "run" }] }))).toBeNull();
    expect(kindOfLog(log({ exercises: [], cardio: [{ ...ride, slug: "ski-erg", modality: "ski" }] }))).toBeNull();
    const cardio = choosePerformedAt({ log: log({ exercises: [], cardio: [ride] }), raw: raw([watch("2026-11-24T15:10:00Z", "cycling", 25)]), now: NOW });
    expect(cardio).toMatchObject({ performedAt: "2026-11-24T15:10:00.000Z", durationMin: 25, watch: { modality: "bike", minutes: 25 } });
  });

  it("is the time the first attempt put it at on a retry whatever the time is now, with or without a link, so that it is never moved", () => {
    const first = NOW.toISOString();
    expect(choosePerformedAt({ log: log({ time: "19:30" }), raw: raw(), now: new Date("2026-11-24T16:20:00Z"), at: first }).performedAt).toBe(first);
    expect(choosePerformedAt({ log: log(), raw: raw(), now: new Date("2026-11-24T17:00:00Z"), at: first })).toEqual({ performedAt: first, durationMin: null, watch: null });
  });

  it("does not take a watch activity of no length for the workout, and counts a very short one as a minute", () => {
    expect(choosePerformedAt({ log: log(), raw: raw([{ ...watch("2026-11-24T15:32:00Z"), duration_s: 0 }]), now: NOW }).watch).toBeNull();
    expect(choosePerformedAt({ log: log(), raw: raw([{ ...watch("2026-11-24T15:32:00Z"), duration_s: 20 }]), now: NOW })).toMatchObject({ durationMin: 1, watch: { minutes: 1 } });
  });

  it("is the watch swim of that day for a swim, as it is the run or the ride for those, and one of another kind is not it", () => {
    const lap = watch("2026-11-24T07:30:00Z", "lap_swimming", 40);
    expect(kindOfLog(log({ exercises: [], cardio: [swim] }))).toBe("swim");
    expect(kindOfLog(log({ exercises: [], cardio: [swim, { ...ride, slug: "run-easy-z2", modality: "run" }] }))).toBeNull();
    expect(choosePerformedAt({ log: log({ exercises: [], cardio: [swim] }), raw: raw([lap]), now: NOW })).toEqual({ performedAt: "2026-11-24T07:30:00.000Z", durationMin: 40, watch: { modality: "swim", startedAt: "2026-11-24T07:30:00.000Z", minutes: 40 } });
    expect(choosePerformedAt({ log: log({ exercises: [], cardio: [{ ...ride, slug: "run-easy-z2", modality: "run" }] }), raw: raw([lap]), now: NOW }).watch).toBeNull();
    expect(choosePerformedAt({ log: log({ exercises: [], cardio: [swim] }), raw: raw([lap, watch("2026-11-24T12:00:00Z", "open_water_swimming", 20)]), now: NOW }).watch).toBeNull();
  });

  it("does not take a watch activity that a session of the app already is by the day and the length, though they start hours apart", () => {
    const cardio = (sessionId: string, seconds: number) => ({ session_id: sessionId, modality: "bike", duration_sec: seconds });
    const activity = watch("2026-11-24T15:10:00Z", "cycling", 25);
    const asked = (logged: number) => choosePerformedAt({ log: log({ exercises: [], cardio: [ride] }), raw: { ...raw([activity], [appSession("2026-11-24T08:00:00Z", "s-early")]), cardio_logs: [cardio("s-early", logged)] }, now: NOW });
    expect(asked(1200).watch).toBeNull();
    // A session of the app whose length is not near the activity's is another session, and the activity is free.
    expect(asked(300).watch).not.toBeNull();
    // What the athlete said of a watch sport decides which sport the activity is, in the session's link as in the workout's.
    const rules = [{ sport: "indoor_cardio", classes: [], otherwise: "bike" as const }];
    const indoor = { ...raw([watch("2026-11-24T15:10:00Z", "indoor_cardio", 25)], [appSession("2026-11-24T08:00:00Z", "s-early")]), cardio_logs: [cardio("s-early", 1200)] };
    expect(choosePerformedAt({ log: log({ exercises: [], cardio: [ride] }), raw: indoor, rules, now: NOW }).watch).toBeNull();
    expect(choosePerformedAt({ log: log({ exercises: [], cardio: [ride] }), raw: { ...indoor, sessions: [] }, rules, now: NOW }).watch).not.toBeNull();
    // The session a first attempt made is the workout and holds nothing.
    const own = { ...raw([activity], [appSession("2026-11-24T08:00:00Z", "mine")]), cardio_logs: [cardio("mine", 1200)] };
    expect(choosePerformedAt({ log: log({ exercises: [], cardio: [ride] }), raw: own, now: NOW, ownSessionId: "mine" }).watch).not.toBeNull();
    expect(choosePerformedAt({ log: log({ exercises: [], cardio: [ride] }), raw: own, now: NOW }).watch).toBeNull();
  });

  it("is now when the day is today and midday where they live on an earlier day, with the minutes of the cardio only when it is all there was", () => {
    expect(choosePerformedAt({ log: log({ date: "2026-11-20" }), raw: raw(), now: NOW })).toEqual({ performedAt: "2026-11-20T10:00:00.000Z", durationMin: null, watch: null });
    expect(choosePerformedAt({ log: log({ exercises: [], cardio: [ride, { ...ride, minutes: 10.4 }] }), raw: raw(), now: NOW })).toEqual({ performedAt: NOW.toISOString(), durationMin: 30, watch: null });
    expect(choosePerformedAt({ log: log({ cardio: [ride] }), raw: raw(), now: NOW }).durationMin).toBeNull();
    // Today is the athlete's day: 22:30 UTC is already tomorrow in Helsinki.
    const late = new Date("2026-11-24T22:30:00.000Z");
    expect(choosePerformedAt({ log: log(), raw: raw(), now: late }).performedAt).toBe("2026-11-24T10:00:00.000Z");
  });
});

describe("the ids of a saved workout", () => {
  it("are derived from the proposal's, are the same each time, and differ for each set, each cardio block and each proposal", () => {
    expect(sessionIdOf(PROPOSAL)).toBe(sessionIdOf(PROPOSAL));
    expect(sessionIdOf(PROPOSAL)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
    const ids = [sessionIdOf(PROPOSAL), setClientIdOf(PROPOSAL, 0, 0), setClientIdOf(PROPOSAL, 0, 1), setClientIdOf(PROPOSAL, 1, 0), cardioClientIdOf(PROPOSAL, 0), cardioClientIdOf(PROPOSAL, 1), idFrom("other"), sessionIdOf("another"), setClientIdOf("another", 0, 0), cardioClientIdOf("another", 0)];
    expect(new Set(ids).size).toBe(ids.length);
    expect(setClientIdOf(PROPOSAL, 2, 3)).toBe(setClientIdOf(PROPOSAL, 2, 3));
  });

  it("make the sets of a workout the same rows each time, each with the load the athlete stated as its weight, whether or not the movement is one they can do with their own weight", () => {
    const withPullUps = log({ exercises: [...log().exercises, { slug: "pull-up-overhand", sets: [{ reps: 5, kg: 10, seconds: null, metres: null, rpe: 8 }] }] });
    const movements = { "back-squat-high-bar": { id: "m1", bodyweight: false }, "pull-up-overhand": { id: "m2", bodyweight: true } };
    const rows = setRowsOf(PROPOSAL, withPullUps, movements);
    expect(rows).toEqual(setRowsOf(PROPOSAL, withPullUps, movements));
    expect(rows).toHaveLength(4);
    expect(new Set(rows.map((row) => row.clientLogId)).size).toBe(4);
    expect(rows[0]).toMatchObject({ movementId: "m1", weightKg: 100, reps: 5 });
    expect(rows[3]).toMatchObject({ movementId: "m2", weightKg: 10, reps: 5, rpe: 8 });
    expect(rows.some((row) => "externalLoadKg" in row)).toBe(false);
  });

  it("make a hold and a carry the time and the distance the athlete gave, with no reps", () => {
    const rows = setRowsOf(PROPOSAL, log({ exercises: [{ slug: "plank", sets: [{ reps: null, kg: null, seconds: 45, metres: null, rpe: null }] }, { slug: "sled-push-heavy", sets: [{ reps: null, kg: 60, seconds: null, metres: 20, rpe: null }] }] }), { plank: { id: "m1", bodyweight: true }, "sled-push-heavy": { id: "m2", bodyweight: false } });
    expect(rows.map((row) => [row.reps, row.durationSec, row.distanceM, row.weightKg])).toEqual([[null, 45, null, 0], [null, null, 20, 60]]);
  });

  it("make a set with no load stated 0 kg for a movement they can do with their own weight, and no weight at all for any other: nothing is filled in", () => {
    const none = { reps: 8, kg: null, seconds: null, metres: null, rpe: null };
    const rows = setRowsOf(PROPOSAL, log({ exercises: [{ slug: "pull-up-overhand", sets: [none] }, { slug: "back-squat-high-bar", sets: [none] }] }), { "back-squat-high-bar": { id: "m1", bodyweight: false }, "pull-up-overhand": { id: "m2", bodyweight: true } });
    expect(rows.map((row) => row.weightKg)).toEqual([0, null]);
    // A load they stated is theirs for either kind.
    const stated = setRowsOf(PROPOSAL, log({ exercises: [{ slug: "pull-up-overhand", sets: [{ ...none, kg: 0 }] }] }), { "pull-up-overhand": { id: "m2", bodyweight: false } });
    expect(stated[0]!.weightKg).toBe(0);
  });
});

describe("saving a workout the athlete was shown", () => {
  const save = (writer = fakeWorkoutWriter().writer, workout = log(), extra: Partial<Parameters<typeof saveWorkout>[0]> = {}) =>
    saveWorkout({ proposalId: PROPOSAL, log: workout, catalog, writer, raw: raw(), now: NOW, ...extra });

  it("writes a free session with its movements and sets, completes it with the proposal as the receipt, and names the session", async () => {
    const { writer, db } = fakeWorkoutWriter();
    const withRide = log({ cardio: [ride], notes: "Felt strong" });
    expect(await save(writer, withRide)).toEqual({ status: "saved", sessionId: sessionIdOf(PROPOSAL), watch: null });
    expect([...db.sessions]).toEqual([[sessionIdOf(PROPOSAL), { title: "Lower body", performedAt: NOW.toISOString(), deleted: false, completed: true, notes: "Felt strong", entryId: PROPOSAL, durationMin: null }]]);
    expect([...db.movements]).toEqual([`${sessionIdOf(PROPOSAL)}:m-back-squat-high-bar`]);
    expect([...db.sets.values()]).toEqual(setRowsOf(PROPOSAL, withRide, { "back-squat-high-bar": { id: "m-back-squat-high-bar", bodyweight: false } }).map((row) => ({ ...row, sessionId: sessionIdOf(PROPOSAL) })));
    expect([...db.cardio.values()]).toEqual([{ sessionId: sessionIdOf(PROPOSAL), clientLogId: cardioClientIdOf(PROPOSAL, 0), movementId: "m-bike-outdoor-easy", modality: "bike", durationSec: 1200, distanceKm: 7.4 }]);
    expect(db.calls).toEqual(["movements", "startSession", "addMovement", "addSets", "addCardio", "complete"]);
  });

  it("sets the minutes of the session when they are known: the watch activity's, or the cardio's when it was cardio only", async () => {
    const linked = fakeWorkoutWriter();
    expect(await save(linked.writer, log(), { raw: raw([watch("2026-11-24T15:32:00Z")]) })).toMatchObject({ status: "saved", watch: { modality: "strength", minutes: 58 } });
    expect(linked.db.sessions.get(sessionIdOf(PROPOSAL))).toMatchObject({ performedAt: "2026-11-24T15:32:00.000Z", durationMin: 58, completed: true });
    const cardio = fakeWorkoutWriter();
    await save(cardio.writer, log({ exercises: [], cardio: [ride] }));
    expect(cardio.db.sessions.get(sessionIdOf(PROPOSAL))?.durationMin).toBe(20);
    expect(cardio.db.sets.size).toBe(0);
    expect(cardio.db.calls).not.toContain("addSets");
  });

  it("writes a swim as one cardio block with no movement, its minutes and its distance, and completes it with the minutes of the swim", async () => {
    const { writer, db } = fakeWorkoutWriter();
    expect(await save(writer, log({ exercises: [], cardio: [swim] }))).toEqual({ status: "saved", sessionId: sessionIdOf(PROPOSAL), watch: null });
    expect([...db.cardio.values()]).toEqual([{ sessionId: sessionIdOf(PROPOSAL), clientLogId: cardioClientIdOf(PROPOSAL, 0), movementId: null, modality: "swim", durationSec: 1920, distanceKm: 1.5 }]);
    expect(db.sets.size).toBe(0);
    expect(db.movements.size).toBe(0);
    expect(db.sessions.get(sessionIdOf(PROPOSAL))).toMatchObject({ completed: true, durationMin: 32 });
    expect(db.calls).toEqual(["movements", "startSession", "addCardio", "complete", "setDuration"]);
    // The app is asked for no movement at all: a swim has none to look up.
    const asked: (readonly string[])[] = [];
    const spy = fakeWorkoutWriter();
    await save({ ...spy.writer, movements: async (slugs) => { asked.push(slugs); return spy.writer.movements(slugs); } }, log({ exercises: [], cardio: [swim] }));
    expect(asked).toEqual([[]]);
  });

  it("is changed by one input: the same entry as a swim writes no movement and as a run writes the run movement", async () => {
    const runLog = log({ exercises: [], cardio: [{ ...ride, slug: "run-easy-z2", modality: "run" }] });
    const run = fakeWorkoutWriter();
    await save(run.writer, runLog);
    const swum = fakeWorkoutWriter();
    await save(swum.writer, log({ exercises: [], cardio: [{ ...swim, minutes: 20, km: 7.4 }] }));
    const [ran] = [...run.db.cardio.values()];
    const [swam] = [...swum.db.cardio.values()];
    expect(ran).toMatchObject({ movementId: "m-run-easy-z2", modality: "run" });
    expect(swam).toEqual({ ...ran, movementId: null, modality: "swim" });
  });

  it("finishes a swim a first attempt left, with the swim written once, and links it to the watch swim of the day on a retry", async () => {
    const { writer, db, fail } = fakeWorkoutWriter();
    const options = { raw: raw([watch("2026-11-24T07:30:00Z", "lap_swimming", 40)]) };
    fail("addCardio");
    expect(await save(writer, log({ exercises: [], cardio: [swim] }), options)).toEqual({ status: "failed", step: "cardio" });
    expect(await save(writer, log({ exercises: [], cardio: [swim] }), { ...options, now: new Date("2026-11-24T18:00:00Z") })).toMatchObject({ status: "saved", watch: { modality: "swim", minutes: 40 } });
    expect(db.cardio.size).toBe(1);
    expect(db.sessions.get(sessionIdOf(PROPOSAL))).toMatchObject({ performedAt: "2026-11-24T07:30:00.000Z", durationMin: 40, completed: true });
  });

  it("writes each cardio block under a key of its own, and once", async () => {
    const { writer, db } = fakeWorkoutWriter();
    const two = log({ exercises: [], cardio: [ride, { ...ride, slug: "run-easy-z2", modality: "run", minutes: 10, km: null }] });
    await save(writer, two);
    await save(writer, two);
    expect([...db.cardio.keys()]).toEqual([0, 1].map((entry) => cardioClientIdOf(PROPOSAL, entry)));
  });

  it("writes nothing twice when it is saved again", async () => {
    const { writer, db } = fakeWorkoutWriter();
    const first = await save(writer, log({ cardio: [ride] }));
    const snapshot = JSON.stringify([[...db.sessions], [...db.movements], [...db.sets], [...db.cardio]]);
    expect(await save(writer, log({ cardio: [ride] }), { now: new Date("2026-11-24T17:00:00Z") })).toEqual(first);
    expect(JSON.stringify([[...db.sessions], [...db.movements], [...db.sets], [...db.cardio]])).toBe(snapshot);
  });

  it.each<[Step, Extract<SaveResult, { status: "failed" }>["step"]]>([
    ["movements", "movements"], ["startSession", "session"], ["addMovement", "sets"], ["addSets", "sets"], ["addCardio", "cardio"], ["complete", "complete"], ["setDuration", "duration"],
  ])("is left for the next attempt to finish when %s fails, and the next attempt writes the session once", async (step, named) => {
    const { writer, db, fail } = fakeWorkoutWriter();
    const workout = log({ exercises: step === "setDuration" ? [] : log().exercises, cardio: [ride] });
    fail(step);
    expect(await save(writer, workout)).toEqual({ status: "failed", step: named });
    if (step === "complete" || step === "setDuration") expect(db.sessions.get(sessionIdOf(PROPOSAL))?.completed).toBe(step === "setDuration");
    expect(await save(writer, workout)).toMatchObject({ status: "saved", sessionId: sessionIdOf(PROPOSAL) });
    expect(db.sessions.size).toBe(1);
    expect(db.sessions.get(sessionIdOf(PROPOSAL))).toMatchObject({ completed: true });
    expect(db.sets.size).toBe(workout.exercises.length > 0 ? 3 : 0);
    expect(db.cardio.size).toBe(1);
    expect(db.movements.size).toBe(workout.exercises.length);
  });

  it("is finished, with the sets it had written before it failed counted once, when a set call fails after the session and its movements were written", async () => {
    const { writer, db, fail } = fakeWorkoutWriter();
    fail("addSets");
    await save(writer);
    expect(db.sets.size).toBe(0);
    expect(db.sessions.get(sessionIdOf(PROPOSAL))?.completed).toBe(false);
    await save(writer);
    expect([...db.sets.keys()]).toEqual([0, 1, 2].map((set) => setClientIdOf(PROPOSAL, 0, set)));
  });

  it("writes nothing when the log no longer holds to the bounds or the catalog, or a movement of it is not in the app", async () => {
    const outOfBounds = fakeWorkoutWriter();
    expect(await save(outOfBounds.writer, log({ exercises: [{ slug: "back-squat-high-bar", sets: [{ reps: 5, kg: 5000, seconds: null, metres: null, rpe: null }] }] }))).toEqual({ status: "invalid", problems: ["exercises[0].sets[0] is out of bounds"] });
    expect(outOfBounds.db.calls).toEqual([]);
    const notInCatalog = fakeWorkoutWriter();
    expect(await save(notInCatalog.writer, log(), { catalog: catalog.filter((entry) => entry.slug !== "back-squat-high-bar") })).toMatchObject({ status: "invalid" });
    expect(notInCatalog.db.calls).toEqual([]);
    const notInApp = fakeWorkoutWriter({ missing: ["back-squat-high-bar"] });
    expect(await save(notInApp.writer)).toEqual({ status: "invalid", problems: ["a movement is not in the app"] });
    expect(notInApp.db.sessions.size).toBe(0);
  });

  it("does not claim the watch activity on a retry when the session a first attempt made is at another time than its start, and takes no length from it", async () => {
    const { writer, db, fail } = fakeWorkoutWriter();
    fail("addSets");
    // The first attempt was made before the watch had synced: the workout was put at now.
    expect(await save(writer)).toEqual({ status: "failed", step: "sets" });
    expect(db.sessions.get(sessionIdOf(PROPOSAL))?.performedAt).toBe(NOW.toISOString());
    // The retry finds the activity, and the session is not at its start.
    expect(await save(writer, log(), { raw: raw([watch("2026-11-24T15:32:00Z")]), now: new Date("2026-11-24T17:00:00Z") })).toEqual({ status: "saved", sessionId: sessionIdOf(PROPOSAL), watch: null });
    expect(db.sessions.get(sessionIdOf(PROPOSAL))).toMatchObject({ performedAt: NOW.toISOString(), durationMin: null, completed: true });
  });

  it("keeps the watch activity on a retry when the session a first attempt made is at its start, with its length, and sets the length a first attempt did not get to", async () => {
    const { writer, db, fail } = fakeWorkoutWriter();
    fail("setDuration");
    const options = { raw: raw([watch("2026-11-24T15:32:00Z")]) };
    expect(await save(writer, log(), options)).toEqual({ status: "failed", step: "duration" });
    expect(db.sessions.get(sessionIdOf(PROPOSAL))).toMatchObject({ performedAt: "2026-11-24T15:32:00.000Z", durationMin: null });
    // The retry is later, and the session it made is now one of the app's own, within the window of the activity: it is still that activity.
    expect(await save(writer, log(), { ...options, now: new Date("2026-11-24T18:00:00Z") })).toMatchObject({ status: "saved", watch: { modality: "strength", startedAt: "2026-11-24T15:32:00.000Z", minutes: 58 } });
    expect(db.sessions.get(sessionIdOf(PROPOSAL))?.durationMin).toBe(58);
  });

  it("is put where the first attempt put it on a retry whatever the time is now: a time they gave, and a cardio workout's own minutes", async () => {
    const stated = fakeWorkoutWriter();
    stated.fail("addSets");
    const told = log({ time: "19:30" });
    await save(stated.writer, told);
    expect(stated.db.sessions.get(sessionIdOf(PROPOSAL))?.performedAt).toBe(NOW.toISOString());
    await save(stated.writer, told, { now: new Date("2026-11-24T19:00:00Z") });
    // The session holds the time it was made at, and the retry does not move it.
    expect(stated.db.sessions.get(sessionIdOf(PROPOSAL))?.performedAt).toBe(NOW.toISOString());
    const cardio = fakeWorkoutWriter();
    cardio.fail("complete");
    await save(cardio.writer, log({ exercises: [], cardio: [ride] }));
    await save(cardio.writer, log({ exercises: [], cardio: [ride] }), { now: new Date("2026-11-24T21:00:00Z") });
    expect(cardio.db.sessions.get(sessionIdOf(PROPOSAL))).toMatchObject({ performedAt: NOW.toISOString(), durationMin: 20, completed: true });
  });

  it("is not saved when a movement of it is one of the app's cardio movements filed as sets, and nothing is written", async () => {
    const { writer, db } = fakeWorkoutWriter();
    expect(await save(writer, log({ exercises: [{ slug: "bike-outdoor-easy", sets: [{ reps: null, kg: null, seconds: null, metres: 7400, rpe: null }] }] }))).toEqual({ status: "invalid", problems: ["exercises[0] is a cardio movement"] });
    expect(db.calls).toEqual([]);
  });

  it("is not saved into a session that was deleted since a first attempt made it", async () => {
    const { writer, db, fail } = fakeWorkoutWriter();
    fail("addSets");
    await save(writer);
    db.sessions.get(sessionIdOf(PROPOSAL))!.deleted = true;
    expect(await save(writer)).toEqual({ status: "gone" });
    expect(db.sets.size).toBe(0);
  });
});
