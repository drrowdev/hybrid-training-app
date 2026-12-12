import { describe, expect, it } from "vitest";
import { biometricsFromExport, SUMMARY_WEEKS, trainingSummaryFromExport } from "./training-summary";

const session = (id: string, date: string, extra: Record<string, unknown> = {}) => ({
  id, performed_at: `${date}T07:00:00Z`, title: "SECRETTITLE", notes: "SECRETNOTE", duration_min: 60, session_rpe: null,
  completed_at: `${date}T08:00:00Z`, deleted_at: null, ...extra,
});
const set = (sessionId: string, slug: string, weightKg: number, reps: number, kind = "main", extra: Record<string, unknown> = {}) => ({
  session_id: sessionId, movement: { slug, display_name: "SECRETNAME" }, weight_kg: weightKg, reps, set_kind: kind, skipped: false, ...extra,
});

const exported = (): Record<string, unknown> => ({
  exported_at: "2026-11-21T10:00:00Z",
  profile: {
    display_name: "Sam Example", gender: "x", bodyweight_kg: 84, training_days_per_week: 5, allows_two_a_days: true,
    am_window_start: "06:00:00", am_window_end: "08:00:00", pm_window_start: null, pm_window_end: null,
  },
  wellness: [{ date: "2026-11-10", bodyweight_kg: 84.2 }, { date: "2026-11-20", bodyweight_kg: 83.5 }],
  training_maxes: [{ movement: { slug: "squat" }, one_rm_kg: 130 }],
  sessions: [
    session("s1", "2026-11-18", { session_rpe: 7 }),
    session("s2", "2026-11-17", { duration_min: 50 }),
    session("s3", "2026-10-01"),
    session("deleted", "2026-11-19", { deleted_at: "2026-11-20T00:00:00Z" }),
    session("open", "2026-11-19", { completed_at: null }),
    session("old", "2026-06-01"),
  ],
  set_logs: [
    set("s1", "squat", 100, 5), set("s1", "squat", 60, 5, "warmup"), set("s1", "bench", 80, 5, "main", { skipped: true }),
    set("s3", "squat", 90, 5), set("old", "squat", 140, 3), set("deleted", "squat", 200, 1), set("s1", "bench", 80, 20),
  ],
  cardio_logs: [
    { session_id: "s2", modality: "run", duration_sec: 2400, distance_km: 8, avg_hr_bpm: 150 },
    { session_id: "s3", modality: "run", duration_sec: 600, distance_km: 2, avg_hr_bpm: 160 },
    { session_id: "old", modality: "run", duration_sec: 3000, distance_km: 10, avg_hr_bpm: 140 },
  ],
  training_blocks: [{ id: "b1", status: "active", deleted_at: null, started_on: "2026-11-16", weeks: 6 }],
  planned_sessions: [
    { block_id: "b1", week_index: 0, day_index: 5, role: "train", session_modality: "mixed_modal", completed_session_id: null, skipped_at: null },
    { block_id: "b1", week_index: 0, day_index: 6, role: "rest", session_modality: "restorative", completed_session_id: null, skipped_at: null },
    { block_id: "b1", week_index: 1, day_index: 1, role: "train", session_modality: "pure_strength", completed_session_id: null, skipped_at: null },
    { block_id: "b1", week_index: 3, day_index: 0, role: "train", session_modality: "pure_strength", completed_session_id: null, skipped_at: null },
  ],
});

describe("training summary", () => {
  it("totals each week by modality from completed sessions in the last twelve weeks, oldest first", () => {
    const { weeks } = trainingSummaryFromExport(exported());
    expect(weeks).toHaveLength(SUMMARY_WEEKS);
    expect(weeks.at(-1)).toEqual({
      weekStart: "2026-11-16", sessions: 2, avgSessionRpe: 7,
      minutes: { strength: 60, run: 40, bike: 0, row: 0, other: 0 },
    });
    expect(weeks.find((week) => week.weekStart === "2026-09-28")).toMatchObject({ sessions: 1, minutes: { strength: 50, run: 10 } });
    expect(weeks.reduce((sum, week) => sum + week.sessions, 0)).toBe(3);
    expect(weeks[0]!.weekStart < weeks.at(-1)!.weekStart).toBe(true);
  });

  it("estimates each lift's best max and its trend, ignoring warm-ups, skipped sets, deleted sessions and old history", () => {
    const { lifts } = trainingSummaryFromExport(exported());
    expect(lifts.map((lift) => lift.movement)).toEqual(["squat"]);
    const squat = lifts.find((lift) => lift.movement === "squat")!;
    expect(squat).toMatchObject({ sets: 2, bestSet: { weightKg: 100, reps: 5 }, bestE1rmKg: 116.7, trendPct: 11.1, trainingMaxKg: 130 });
  });

  it("summarises cardio by modality with distance-weighted pace and ignores sessions outside the window", () => {
    const { cardio } = trainingSummaryFromExport(exported());
    expect(cardio).toEqual([{
      modality: "run", sessions: 2, sessionsLast28Days: 1, totalKm: 10, kmLast28Days: 8,
      avgPaceSecPerKm: 300, fastestPaceSecPerKm: 300, longestKm: 8,
    }]);
  });

  it("lists the next two weeks of planned work, without rest days, and takes nothing of the app's settings for how they train", () => {
    const summary = trainingSummaryFromExport(exported());
    expect(summary.upcoming).toEqual([
      { date: "2026-11-21", kind: "mixed_modal" }, { date: "2026-11-24", kind: "pure_strength" },
    ]);
    // `exported()` holds days a week, a two-a-days flag and a morning window on the profile: none of them is read.
    expect(summary.schedule).toEqual({ twoADays: null });
  });

  it("carries no names, titles or notes, and keeps body measurements apart", () => {
    const summary = trainingSummaryFromExport(exported());
    expect(JSON.stringify(summary)).not.toMatch(/SECRETTITLE|SECRETNOTE|SECRETNAME|Sam Example|bodyweight|heartRate|bpm/i);
    expect(biometricsFromExport(exported())).toEqual({ bodyweightKg: 83.5, avgHeartRateBpm: [{ modality: "run", bpm: 150 }] });
  });

  it("reads sex and declared experience from the profile when they are set", () => {
    const raw = exported();
    const profile = { ...(raw["profile"] as Record<string, unknown>), gender: "female", training_experience: "advanced_5y_10y" };
    expect(biometricsFromExport({ ...raw, profile })).toMatchObject({ sex: "female", declaredExperience: "advanced_5y_10y" });
    expect(biometricsFromExport({ ...raw, profile: { ...profile, gender: "x" } })).not.toHaveProperty("sex");
  });

  it("DC-K4 leaves out everything that came from Strava, because its policy bars feeding that data to an AI", () => {
    const base = exported();
    const withStrava = {
      ...base,
      sessions: [
        ...(base["sessions"] as Record<string, unknown>[]),
        session("strava-run", "2026-11-19", { strava_activity_id: 123, session_rpe: 9, duration_min: 90 }),
        session("strava-lift", "2026-11-20", { strava_activity_id: 456 }),
      ],
      set_logs: [...(base["set_logs"] as Record<string, unknown>[]), set("strava-lift", "deadlift", 150, 3)],
      cardio_logs: [
        ...(base["cardio_logs"] as Record<string, unknown>[]),
        { session_id: "strava-run", modality: "run", duration_sec: 5400, distance_km: 20, avg_hr_bpm: 140, strava_activity_id: "1", external_source: "strava" },
        { session_id: "s2", modality: "bike", duration_sec: 1800, distance_km: 15, avg_hr_bpm: 120, external_source: "strava" },
      ],
    };
    const summary = trainingSummaryFromExport(withStrava);
    const without = trainingSummaryFromExport(base);
    expect(summary.weeks).toEqual(without.weeks);
    expect(summary.cardio).toEqual(without.cardio);
    expect(summary.weeks.reduce((sum, week) => sum + week.sessions, 0)).toBe(3);
    expect(summary.weeks.at(-1)!.minutes).toEqual({ strength: 60, run: 40, bike: 0, row: 0, other: 0 });
    expect(summary.cardio.map((entry) => entry.modality)).toEqual(["run"]);
    expect(summary.cardio[0]!.totalKm).toBe(10);
    expect(summary.lifts.find((lift) => lift.movement === "deadlift")).toMatchObject({ sets: 1, bestSet: { weightKg: 150, reps: 3 } });
    expect(biometricsFromExport(withStrava).avgHeartRateBpm).toEqual([{ modality: "run", bpm: 150 }]);
  });

  it("returns empty history rather than inventing any for an account with no sessions", () => {
    const summary = trainingSummaryFromExport({ exported_at: "2026-11-21T10:00:00Z", profile: {} });
    expect(summary.weeks.every((week) => week.sessions === 0)).toBe(true);
    expect(summary.lifts).toEqual([]);
    expect(summary.cardio).toEqual([]);
    expect(summary.schedule).toEqual({ twoADays: null });
  });
});
