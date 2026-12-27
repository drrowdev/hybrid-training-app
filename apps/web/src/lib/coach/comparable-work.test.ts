import { expect, it } from "vitest";
import { blockRecord, reviewForWeek } from "./block-review";
import { comparableWork, requestedWork } from "./comparable-work";
import { withoutCoachsWords } from "./conversation";
import { earlierPractice } from "./layout-lived";
import { fusedSessionsWithSources, type FusedSource } from "./load-fusion";
import type { KeptLayout } from "./week-layout";

const last = "2027-01-18";
const old = "2026-06-01";
const ride = (date: string, minutes: number, id: number) => ({ started_at: `${date}T11:00:00Z`,
  sport: "cycling", garmin_activity_id: id, duration_s: minutes * 60, distance_m: minutes * 400,
  summary: { averageHR: 148, directWorkoutRpe: 70, notes: "PRIVATE" } });
const layout = (status: string, title: string): KeptLayout => ({
  weekStart: old, status, layout: { weekStart: old, reasons: ["PRIVATE"],
    days: { Mon: [{ modality: "bike", minutes: 90, intensity: "easy", title, note: "Aim for 987" }],
      Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [] } },
});

it("DC-K4: brings back the older comparable effort, not the latest ride or the Coach's prescription as fact", () => {
  const raw = { exported_at: "2027-01-24T18:00:00Z", garmin_activities: [
    ride(last, 75, 1), ride("2026-12-15", 20, 2), ride("2026-06-03", 75, 3), ride("2027-03-01", 75, 4),
  ] };
  const sessions = fusedSessionsWithSources(raw);
  const review = earlierPractice([layout("approved", "Earlier draft"), layout("approved", "Accepted"),
    layout("superseded", "Withdrawn"), layout("pending", "Not approved")], last, sessions, raw, "2027-01-24");
  expect(review).toMatchObject([{ weekStart: old, coverage: "sample", prescribed: [{ date: old, title: "Accepted", minutes: 90 }],
    logged: [{ date: "2026-06-03", minutes: 75, cardio: { distanceM: 30000 }, effort: { source: "watch", basis: "stated", rpe: 7 } }] }]);
  expect(JSON.stringify(review)).not.toMatch(/PRIVATE|148|avgHr|activity_id|Withdrawn|Not approved|Earlier draft/);
  const evidence = withoutCoachsWords(JSON.stringify({ brief: { training: { week: { earlierPractice: review } } } }));
  expect(evidence).not.toContain("987");
  expect(evidence).toContain("30000");
  expect(earlierPractice([], last, sessions, raw, old)).toEqual([]);
});

it("held out: changes the older comparison with the lift, without assuming work from equal durations", () => {
  const source = (day: string, id: string): FusedSource => ({ day, date: day, modality: "strength", minutes: 50, session: { id, session_rpe: 6 } });
  const sessions = [source(old, "a"), source("2026-10-12", "b"), source(last, "c")];
  const match = (slug: string) => comparableWork(sessions, { set_logs: [
    { session_id: "a", movement: { slug: "press" }, reps: 8, weight_kg: 55, rpe: 8 },
    { session_id: "b", movement: { slug: "squat" }, reps: 4, weight_kg: 70 },
    { session_id: "c", movement: { slug }, reps: 5, weight_kg: 65 },
  ] }, "2026-12-28", last);
  expect(match("press")).toMatchObject([{ date: old, exercises: [{ slug: "press", sets: [{ reps: 8, kg: 55, rpe: 8 }] }],
    effort: { source: "session", rpe: 6 } }]);
  expect(match("squat")).toMatchObject([{ date: "2026-10-12" }]);
  expect(match("pull")).toEqual([]);
});

it("held out: restricts a requested lift to recorded working sets within coverage and leaves a missing result unknown", () => {
  const sessions: FusedSource[] = [old, last].map((day) => ({
    date: day, day, modality: "strength", minutes: 50, session: { id: day, session_rpe: 6 },
  }));
  const raw = { set_logs: [old, last].flatMap((session_id) => [
    { session_id, movement: { slug: "press" }, reps: 5, weight_kg: 50 },
    { session_id, movement: { slug: "squat" }, reps: 6, weight_kg: 85 },
    { session_id, movement: { slug: "pull" }, reps: 3, skipped: true },
  ]) };
  const read = (slug: string) => requestedWork(sessions, raw, { modality: "strength", slug, until: last }, old);
  expect(read("press")).toMatchObject({ coverage: "sample", through: old, movementOnly: true,
    logged: [{ date: old, exercises: [{ slug: "press", sets: [{ reps: 5, kg: 50 }] }], effort: { source: "session", rpe: 6 } }] });
  expect(read("pull").logged).toEqual([]);
});

it("DC-R3: targeted recall follows the logged mobility category and excludes ignored classes", () => {
  const sessions: FusedSource[] = [
    { date: old, day: old, modality: "class", minutes: 20, session: { id: "logged" } },
    { date: last, day: last, modality: "other", minutes: 30, session: { id: "ignored" } },
  ];
  const raw = { set_logs: [{ session_id: "logged", movement: { slug: "press" }, reps: 8 }] };
  expect(requestedWork(sessions, raw, { modality: "mobility" }, last).logged).toMatchObject([
    { date: old, modality: "mobility", minutes: 20, exercises: [{ slug: "press" }] },
  ]);
});

it("DC-K4: a long block keeps dated endpoints, distinguishes unobserved weeks, and bounds its sample", () => {
  const intent = { purpose: "Aerobic", stimulus: "Steady", expectedResponse: "Consistent pace", criteria: "Compare pace" };
  const weeks = [old, "2026-06-08", "2026-06-15"].map((weekStart) => ({ weekStart, kind: "build" as const }));
  const raw = { exported_at: "2026-06-21T23:00:00Z", garmin_activities: [
    ...Array.from({ length: 110 }, (_, i) => ride(old, 10 + i, i)), ride("2026-06-08", 60, 115), ride("2026-06-15", 80, 116),
  ] };
  const record = blockRecord({ layouts: [{ ...layout("approved", "Accepted"), block: { intent, weeks, levers: [], lifts: [] } }],
    season: weeks, elapsed: weeks, raw, sessions: fusedSessionsWithSources(raw), covered: "2026-06-21", efforts: null,
    history: weeks.map(({ weekStart }, i) => ({ weekStart, sessions: 1, minutes: 80, byModality: { bike: 80 }, ...(i === 1 && { unavailable: true as const }) })) })!;
  expect(record.observationsSampled).toBe(true);
  expect(record.weeks[1]?.did).toBeNull();
  const data = Object.values(record.observations);
  expect(data.length).toBeLessThan(100);
  expect(new Set(data.map(({ date }) => date))).toEqual(new Set([old, "2026-06-15"]));
  const review = { from: old, through: record.through, complete: true, intent, assessment: "Compare.", next: "Repeat.",
    action: "unknown", evidence: [data[0]] };
  expect(reviewForWeek(review, "2026-06-22")).toMatchObject({ action: "unknown" });
  expect(reviewForWeek(review, "2026-06-29")).toBeNull();
  expect(reviewForWeek({ ...review, evidence: [{ ...data[0], date: "2026-06-22" }] }, "2026-06-22")).toBeNull();
});
