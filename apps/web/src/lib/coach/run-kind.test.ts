import { describe, expect, it } from "vitest";
import { HARD_MINUTES, kindOfSession, observedRunsByDay, runsUsuallyHard, usualMinutes, workoutNameOf, type ObservedDay } from "./run-kind";

/** A summary with the time the watch put in each zone, as shares of the session. */
const zoned = (minutes: number, shares: [number, number, number, number, number], extra: Record<string, unknown> = {}) => ({
  ...Object.fromEntries(shares.map((share, i) => [`hrTimeInZone_${i + 1}`, Math.round(minutes * 60 * share)])), ...extra,
});
const step = (stepIndex: number, intensity: string, durationType: string, durationValue: number, extra: Record<string, unknown> = {}) => ({ stepIndex, intensity, durationType, durationValue, ...extra });
const warmUp = step(0, "WARMUP", "TIME", 600);
const coolDown = (index: number) => step(index, "COOLDOWN", "TIME", 600);

describe("what a session was, from the steps of the workout it was made from", () => {
  it("is intervals when a work step of a length that is more than a stride is repeated with recovery between", () => {
    const repeated = { steps: [warmUp, step(1, "ACTIVE", "DISTANCE", 800), step(2, "RECOVERY", "TIME", 90), step(3, "ACTIVE", "TIME", 0, { durationType: "REPEAT_UNTIL_STEPS_CMPLT", durationValue: 1, targetValue: 6 }), coolDown(4)] };
    expect(kindOfSession({ minutes: 50, summary: { workout: repeated } })).toMatchObject({ kind: "intervals", hard: true, source: "workout", why: "6 work steps with recovery between them" });
    const unrolled = { steps: [warmUp, ...[1, 3, 5].flatMap((i) => [step(i, "ACTIVE", "TIME", 240), step(i + 1, "REST", "TIME", 120)]), coolDown(7)] };
    expect(kindOfSession({ minutes: 45, summary: { workout: unrolled } })).toMatchObject({ kind: "intervals", hard: true, source: "workout" });
  });

  it("is not intervals for strides, for two repeats, or for repeats with no recovery, and the steps are then read by the heart", () => {
    const stride = (count: number, rest = true) => ({ steps: [step(0, "ACTIVE", "TIME", 2400), step(1, "ACTIVE", "TIME", 20), ...(rest ? [step(2, "RECOVERY", "TIME", 40)] : []), step(rest ? 3 : 2, "ACTIVE", "TIME", 0, { durationType: "REPEAT_UNTIL_STEPS_CMPLT", durationValue: 1, targetValue: count })] });
    const easy = zoned(50, [0.1, 0.7, 0.2, 0, 0]);
    for (const workout of [stride(6), { steps: [step(0, "ACTIVE", "DISTANCE", 800), step(1, "REST", "TIME", 90), step(2, "ACTIVE", "DISTANCE", 800)] }, { steps: [step(0, "ACTIVE", "DISTANCE", 800), step(1, "ACTIVE", "TIME", 0, { durationType: "REPEAT_UNTIL_STEPS_CMPLT", durationValue: 0, targetValue: 6 })] }]) {
      expect(kindOfSession({ minutes: 50, summary: { workout, ...easy } })).toMatchObject({ kind: "easy", source: "heart" });
    }
  });

  it("is a tempo for one sustained work step between a warm-up or a cool-down only when the heart also shows hard work, and not for steps with neither, which is a steady run with a target", () => {
    const block = (extra: object[]) => ({ steps: [...extra, step(1, "ACTIVE", "TIME", 1500, { targetType: "SPEED" })] });
    const tempo = { steps: [warmUp, step(1, "ACTIVE", "TIME", 1500, { targetType: "SPEED" }), coolDown(2)] };
    expect(kindOfSession({ minutes: 50, summary: { workout: tempo, ...zoned(50, [0.1, 0.15, 0.2, 0.5, 0.05]) } })).toMatchObject({ kind: "tempo", hard: true, source: "workout", why: "one sustained work step of 25 min between a warm-up and a cool-down, and 55% of 50 min in zones 4 and 5 (28 min)" });
    expect(kindOfSession({ minutes: 40, summary: { workout: block([warmUp]), ...zoned(40, [0.1, 0.1, 0.2, 0.55, 0.05]) } })).toMatchObject({ kind: "tempo", source: "workout" });
    expect(kindOfSession({ minutes: 40, summary: { workout: { steps: [step(0, "ACTIVE", "DISTANCE", 8000, { targetType: "SPEED" })] }, ...zoned(40, [0, 0.2, 0.8, 0, 0]) } })).toMatchObject({ kind: "steady", source: "heart" });
    expect(kindOfSession({ minutes: 40, summary: { workout: { steps: [warmUp, step(1, "ACTIVE", "TIME", 300)] }, ...zoned(40, [0, 0.2, 0.8, 0, 0]) } })).toMatchObject({ kind: "steady", source: "heart" });
  });

  it("reads the same steps by the heart when it does not show hard work, and says nothing without a heart to read", () => {
    const workout = { steps: [warmUp, step(1, "ACTIVE", "TIME", 1500, { targetType: "SPEED" }), coolDown(2)] };
    // Only the heart differs between these four sessions of the same workout.
    expect(kindOfSession({ minutes: 50, summary: { workout, ...zoned(50, [0.1, 0.8, 0.1, 0, 0]) } })).toMatchObject({ kind: "easy", hard: false, source: "heart" });
    expect(kindOfSession({ minutes: 50, summary: { workout, ...zoned(50, [0.02, 0.18, 0.78, 0.02, 0]) } })).toMatchObject({ kind: "steady", hard: false, source: "heart" });
    expect(kindOfSession({ minutes: 50, summary: { workout, ...zoned(50, [0.1, 0.15, 0.2, 0.5, 0.05]) } })).toMatchObject({ kind: "tempo", hard: true });
    expect(kindOfSession({ minutes: 50, summary: { workout, averageHR: 150 } })).toMatchObject({ kind: "unknown", hard: null, source: null, why: "one sustained work step of 25 min between a warm-up and a cool-down, and no heart rate to tell a tempo from a steady run" });
    expect(kindOfSession({ minutes: 50, summary: { workout, ...zoned(50, [0.1, 0.1, 0.1, 0, 0]) } })).toMatchObject({ kind: "unknown", hard: null });
  });

  it("holds against the heart: intervals whose heart rate lagged the repeats are still intervals", () => {
    const workout = { steps: [warmUp, step(1, "ACTIVE", "TIME", 180), step(2, "RECOVERY", "TIME", 120), step(3, "ACTIVE", "TIME", 0, { durationType: "REPEAT_UNTIL_STEPS_CMPLT", durationValue: 1, targetValue: 5 }), coolDown(4)] };
    expect(kindOfSession({ minutes: 45, summary: { workout, ...zoned(45, [0.1, 0.5, 0.35, 0.05, 0]) } })).toMatchObject({ kind: "intervals", hard: true, source: "workout" });
  });
});

describe("what a session was, from the kinds of split the watch summarised", () => {
  const split = (splitType: string, duration: number, noOfSplits: number, distance = 0) => ({ splitType, duration, noOfSplits, distance });

  it("is intervals for several work splits with rest or recovery, and a tempo for one long one between a warm-up and a cool-down when the heart shows hard work", () => {
    const laps = [split("INTERVAL_WARMUP", 600, 1, 1800), split("INTERVAL_ACTIVE", 1500, 5, 5000), split("INTERVAL_RECOVERY", 450, 5, 500), split("INTERVAL_COOLDOWN", 500, 1, 1500)];
    expect(kindOfSession({ minutes: 50, summary: { laps } })).toMatchObject({ kind: "intervals", hard: true, source: "splits" });
    const block = [split("INTERVAL_WARMUP", 600, 1), split("INTERVAL_ACTIVE", 1500, 1, 6000), split("INTERVAL_COOLDOWN", 500, 1)];
    expect(kindOfSession({ minutes: 45, summary: { laps: block, ...zoned(45, [0.1, 0.15, 0.2, 0.5, 0.05]) } })).toMatchObject({ kind: "tempo", hard: true, source: "splits" });
    expect(kindOfSession({ minutes: 45, summary: { laps: block, ...zoned(45, [0.1, 0.8, 0.1, 0, 0]) } })).toMatchObject({ kind: "easy", hard: false, source: "heart" });
    expect(kindOfSession({ minutes: 45, summary: { laps: block } })).toMatchObject({ kind: "unknown", hard: null });
  });

  it("reads a ride's long block with the same rule: a threshold block is a tempo and the same block ridden steadily is not", () => {
    const laps = [split("INTERVAL_WARMUP", 900, 1), split("INTERVAL_ACTIVE", 1800, 1, 15000), split("INTERVAL_COOLDOWN", 600, 1)];
    expect(kindOfSession({ minutes: 75, summary: { laps, ...zoned(75, [0.1, 0.2, 0.15, 0.5, 0.05]) } })).toMatchObject({ kind: "tempo", hard: true, source: "splits" });
    expect(kindOfSession({ minutes: 75, summary: { laps, ...zoned(75, [0.1, 0.2, 0.68, 0.02, 0]) } })).toMatchObject({ kind: "steady", hard: false, source: "heart" });
  });

  it("is neither for strides, for work splits with no recovery, for one short block, or for run and walk summaries, which carry no structure", () => {
    const heart = zoned(40, [0.2, 0.6, 0.2, 0, 0]);
    for (const laps of [
      [split("INTERVAL_ACTIVE", 120, 6, 200), split("INTERVAL_RECOVERY", 240, 6)],
      [split("INTERVAL_ACTIVE", 1500, 5, 5000)],
      [split("INTERVAL_WARMUP", 600, 1), split("INTERVAL_ACTIVE", 420, 1, 1500), split("INTERVAL_COOLDOWN", 500, 1)],
      [split("RWD_RUN", 2400, 1, 6500), split("RWD_WALK", 60, 3, 100)],
      [{ duration: 2400, distance: 6500 }, { duration: 2398, distance: 6500 }],
    ]) expect(kindOfSession({ minutes: 40, summary: { laps, ...heart } }), JSON.stringify(laps)).toMatchObject({ kind: "easy", source: "heart" });
  });

  it("is read from the workout before the splits", () => {
    const laps = [split("INTERVAL_WARMUP", 600, 1), split("INTERVAL_ACTIVE", 1500, 1, 6000), split("INTERVAL_COOLDOWN", 500, 1)];
    const workout = { steps: [step(0, "ACTIVE", "DISTANCE", 800), step(1, "REST", "TIME", 90), step(2, "ACTIVE", "DISTANCE", 800), step(3, "REST", "TIME", 90), step(4, "ACTIVE", "DISTANCE", 800)] };
    expect(kindOfSession({ minutes: 45, summary: { laps, workout } })).toMatchObject({ kind: "intervals", source: "workout" });
  });
});

describe("what a session was, from the heart alone", () => {
  const read = (minutes: number, shares: [number, number, number, number, number], usualMinutes: number | null = null) => kindOfSession({ minutes, summary: zoned(minutes, shares), usualMinutes });

  it("is hard with at least eight minutes and 15% of the session in zones 4 and 5, and not hard with less of either", () => {
    expect(read(38, [0.01, 0.26, 0.45, 0.28, 0.01])).toMatchObject({ kind: "hard", hard: true, source: "heart" });
    expect(read(30, [0.01, 0.01, 0.21, 0.65, 0.12])).toMatchObject({ kind: "hard", hard: true });
    expect(read(60, [0, 0.3, 0.5, 0.2, 0])).toMatchObject({ hard: true });
    // Seven minutes of 40 is 17% of it but not eight minutes; eight and a half of 60 is eight minutes but 14% of it.
    expect(read(40, [0, 0.2, 0.625, 0.175, 0])).toMatchObject({ kind: "steady", hard: false });
    expect(read(60, [0, 0.3, 0.56, 0.14, 0])).toMatchObject({ kind: "steady", hard: false });
    expect(read(60, [0, 0.6, 0.26, 0.14, 0])).toMatchObject({ kind: "easy", hard: false });
    expect(HARD_MINUTES).toBe(8);
  });

  it("is easy with half the session or more in zones 1 and 2, and steady with less", () => {
    expect(read(45, [0.04, 0.94, 0.02, 0, 0])).toMatchObject({ kind: "easy", hard: false, source: "heart" });
    expect(read(38, [0.05, 0.53, 0.41, 0.01, 0])).toMatchObject({ kind: "easy" });
    expect(read(52, [0.01, 0.09, 0.88, 0.02, 0])).toMatchObject({ kind: "steady", hard: false });
    expect(read(32, [0.02, 0.17, 0.78, 0.03, 0])).toMatchObject({ kind: "steady" });
  });

  it("is long for a session of at least one and a half times the usual and 45 minutes that is not hard, never without a usual length, and hard before it is long", () => {
    expect(read(63, [0.01, 0.56, 0.43, 0, 0], 38)).toMatchObject({ kind: "long", hard: false });
    expect(read(63, [0.01, 0.56, 0.43, 0, 0], null)).toMatchObject({ kind: "easy" });
    expect(read(52, [0.01, 0.09, 0.88, 0.02, 0], 38)).toMatchObject({ kind: "steady" });
    expect(read(40, [0.5, 0.5, 0, 0, 0], 20)).toMatchObject({ kind: "easy" });
    expect(read(90, [0, 0.4, 0.3, 0.3, 0], 40)).toMatchObject({ kind: "hard" });
  });

  it("is unknown, and says no more, without the watch's zones, with zones that account for little of the session, or with no length", () => {
    expect(kindOfSession({ minutes: 40, summary: { averageHR: 150 } })).toMatchObject({ kind: "unknown", hard: null, source: null });
    expect(kindOfSession({ minutes: 40, summary: { hrTimeInZone_1: 600, hrTimeInZone_2: 300 } })).toMatchObject({ kind: "unknown" });
    expect(kindOfSession({ minutes: 40, summary: zoned(40, [0.1, 0.2, 0.1, 0, 0]) })).toMatchObject({ kind: "unknown" });
    expect(kindOfSession({ minutes: 0, summary: zoned(40, [0, 1, 0, 0, 0]) })).toMatchObject({ kind: "unknown", hard: null });
  });

  it("reads a ride and a run of another athlete the same way: a long easy ride, a threshold session and a race", () => {
    expect(read(180, [0.2, 0.7, 0.1, 0, 0], 75)).toMatchObject({ kind: "long", hard: false });
    expect(read(75, [0.05, 0.25, 0.1, 0.55, 0.05])).toMatchObject({ kind: "hard", hard: true });
    expect(read(25, [0, 0.02, 0.1, 0.18, 0.7])).toMatchObject({ kind: "hard", hard: true });
    expect(read(30, [0.7, 0.3, 0, 0, 0])).toMatchObject({ kind: "easy" });
  });
});

describe("the name of the workout", () => {
  it("is the workout's own, when there is one, and is not what a session is read from", () => {
    expect(workoutNameOf({ workout: { name: "Tempo 5 km" } })).toBe("Tempo 5 km");
    for (const none of [{}, { workout: {} }, { workout: { name: "" } }, { workout: "x" }, { activityName: "Intervals" }]) expect(workoutNameOf(none as Record<string, unknown>)).toBeNull();
    expect(kindOfSession({ minutes: 40, summary: { workout: { name: "Intervals 6 x 800 m" }, activityName: "Intervals", ...zoned(40, [0.2, 0.7, 0.1, 0, 0]) } })).toMatchObject({ kind: "easy", source: "heart" });
  });
});

describe("how many sessions say what is usual", () => {
  it("is the middle of the lengths once there are four", () => {
    expect(usualMinutes([30, 40, 50])).toBeNull();
    expect(usualMinutes([30, 40, 50, 100])).toBe(45);
    expect(usualMinutes([])).toBeNull();
  });
});

describe("what the runs on a weekday were over the last weeks", () => {
  const AS_OF = "2026-12-15";
  const run = (startedAt: string, minutes: number, summary: Record<string, unknown>, sport = "running") => ({ started_at: startedAt, sport, duration_s: minutes * 60, distance_m: minutes * 160, summary });
  const hardRun = (startedAt: string, extra: Record<string, unknown> = {}) => run(startedAt, 38, zoned(38, [0.02, 0.2, 0.3, 0.45, 0.03], extra));
  const easyRun = (startedAt: string) => run(startedAt, 40, zoned(40, [0.05, 0.85, 0.1, 0, 0]));
  const export_ = (rows: unknown[], timezone = "UTC") => ({ profile: { timezone }, garmin_activities: rows });

  it("says how many of the runs on a day could be read and were hard, newest first, with the name of the workout", () => {
    const raw = export_([
      hardRun("2026-12-09T10:00:00Z", { workout: { name: "Intervals 6 x 800 m" } }), hardRun("2026-12-02T10:00:00Z"), hardRun("2026-11-25T10:00:00Z"), easyRun("2026-11-18T10:00:00Z"),
      easyRun("2026-12-08T10:00:00Z"), easyRun("2026-12-01T10:00:00Z"), easyRun("2026-11-24T10:00:00Z"),
    ]);
    const observed = observedRunsByDay(raw, { asOf: AS_OF });
    expect(observed.Wed).toMatchObject({ hard: 3, of: 4 });
    expect(observed.Wed!.runs.map((entry) => [entry.date, entry.kind])).toEqual([["2026-12-09", "hard"], ["2026-12-02", "hard"], ["2026-11-25", "hard"], ["2026-11-18", "easy"]]);
    expect(observed.Wed!.runs[0]).toMatchObject({ workout: "Intervals 6 x 800 m" });
    expect(observed.Tue).toMatchObject({ hard: 0, of: 3 });
    expect(observed.Mon).toBeUndefined();
    expect(runsUsuallyHard(observed.Wed)).toBe(true);
    expect(runsUsuallyHard(observed.Tue)).toBeNull();
    expect(runsUsuallyHard(observed.Mon)).toBeNull();
  });

  it("says a day's runs were usually hard from three, usually not hard only from four of which at most a quarter were hard, and otherwise nothing", () => {
    const of = (hard: number, total: number): ObservedDay => ({ runs: [], hard, of: total });
    expect(runsUsuallyHard(of(2, 3))).toBe(true);
    expect(runsUsuallyHard(of(1, 2))).toBeNull();
    expect(runsUsuallyHard(of(2, 4))).toBe(true);
    expect(runsUsuallyHard(of(0, 3))).toBeNull();
    expect(runsUsuallyHard(of(0, 4))).toBe(false);
    expect(runsUsuallyHard(of(1, 4))).toBe(false);
    expect(runsUsuallyHard(of(1, 3))).toBeNull();
    expect(runsUsuallyHard(of(2, 5))).toBeNull();
    expect(runsUsuallyHard(of(2, 8))).toBe(false);
    expect(runsUsuallyHard(undefined)).toBeNull();
  });

  it("says nothing of a day until its runs could be read, and counts only those that could", () => {
    const raw = export_([hardRun("2026-12-09T10:00:00Z"), hardRun("2026-12-02T10:00:00Z"), run("2026-11-25T10:00:00Z", 40, { averageHR: 150 })]);
    const observed = observedRunsByDay(raw, { asOf: AS_OF });
    expect(observed.Wed).toMatchObject({ hard: 2, of: 2 });
    expect(observed.Wed!.runs).toHaveLength(3);
    expect(runsUsuallyHard(observed.Wed)).toBeNull();
  });

  it("reads the weeks it is asked for, runs and no other sport, the day by the athlete's own clock, and the last six runs of a day", () => {
    const raw = export_([
      easyRun("2026-12-09T10:00:00Z"), run("2026-12-09T08:00:00Z", 60, zoned(60, [0, 0.5, 0.5, 0, 0]), "cycling"), run("2026-12-09T09:00:00Z", 30, zoned(30, [0, 1, 0, 0, 0]), "lap_swimming"),
      easyRun("2026-10-14T10:00:00Z"), easyRun("2026-12-16T10:00:00Z"),
      easyRun("2026-12-08T22:30:00Z"),
      ...Array.from({ length: 8 }, (_, i) => easyRun(`2026-11-${String(25 - i * 0).padStart(2, "0")}T10:00:00Z`)),
    ]);
    const utc = observedRunsByDay(raw, { asOf: AS_OF });
    expect(utc.Wed!.runs.map((entry) => entry.date)).toEqual(["2026-12-09", ...Array(5).fill("2026-11-25")]);
    expect(utc.Tue!.runs.map((entry) => entry.date)).toEqual(["2026-12-08"]);
    expect(Object.values(utc).flatMap((entry) => entry!.runs).some((entry) => entry.date === "2026-10-14" || entry.date === "2026-12-16")).toBe(false);
    const helsinki = observedRunsByDay(export_((raw as { garmin_activities: unknown[] }).garmin_activities, "Europe/Helsinki"), { asOf: AS_OF });
    expect(helsinki.Tue).toBeUndefined();
    expect(helsinki.Wed!.runs.map((entry) => entry.date)).toContain("2026-12-09");
  });
});
