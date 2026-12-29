import { expect, it } from "vitest";
import { context } from "../../../../coach/src/head-coach";
import { evidence, start } from "../../../../coach/src/training";
import { addDaysToYmd } from "../dates";
import { headOf } from "./accepted-roadmap";
import { projectEvidence } from "./head-coach-projection";
import { fusedSessionsWithSources } from "./load-fusion";
import { recentFacts, WEEK_RISE_WEEKS } from "./plan-guidelines";
import { intake, roadmap } from "./reply-fixtures";
import { completedWork } from "./strength-work";
import { swimPlanWeek } from "./swim-plan";
import { swimPlanRows } from "./swim-plan-fixtures";
import { weekLayoutBrief } from "./week-layout";

// Two Monday snapshots of one invented record. This checks the inputs, not which coach writes a better plan.
const head = headOf(roadmap.roadmap);
const first = head.facts.start;
const second = addDaysToYmd(first, 7);
const pool = swimPlanRows({ start: first, weekdays: [2], weeks: 2 });
const goals = { ...intake, availability: { provenance: "reported", maxWeeklyMinutes: 360 },
  restrictions: { provenance: "reported", reportedOn: first, none: true } };

function briefs(week: string, lastReps: number) {
  const capturedAt = `${week}T06:00:00Z`;
  const profile = { timezone: "Europe/Helsinki" };
  const movement = { id: "squat", slug: "back-squat", display_name: "Back squat" };
  const dates = [addDaysToYmd(first, -5), addDaysToYmd(first, 2)].filter(date => date < week);
  const sessions = dates.map(date => ({ id: date, performed_at: `${date}T08:00:00Z`,
    completed_at: `${date}T08:${date < first ? 30 : 40}:00Z`, duration_min: date < first ? 30 : 40 }));
  const set_logs = dates.map(date => ({ session_id: date, movement_id: movement.id, movement,
    weight_kg: 80, reps: date < first ? 5 : lastReps, set_kind: "main" }));
  const garmin_activities = dates.map((date, i) => ({ garmin_activity_id: 10 + i,
    started_at: `${addDaysToYmd(date, -1)}T09:00:00Z`, sport: "lap_swimming", duration_s: 1800, distance_m: 1200 }));
  const tables = { profiles: [profile], movements: [movement], sessions, set_logs, garmin_activities, ...pool,
    limitations: [], priority_events: [], training_maxes: [], coach_memory: [], cardio_logs: [], planned_sessions: [] };
  const raw = { ...tables, exported_at: capturedAt, profile };
  const sources = fusedSessionsWithSources(raw);
  const swimPlan = swimPlanWeek(raw, week, week, goals);
  const layout = weekLayoutBrief({ head, today: week, weekStart: week, unavailable: [], sessionLimits: [],
    statedWeeklyMinutes: goals.availability.maxWeeklyMinutes, swimPlan,
    completedWork: completedWork(raw, sources, dates.map(date => addDaysToYmd(date, -2))),
    recent: recentFacts(sources, week, week) });
  const athlete = evidence.parse({ ...projectEvidence(capturedAt, goals, tables), live: true });
  const coach = context(athlete, { ...start(athlete), week });
  return { layout, coach };
}

it("DC-K4: both planners see the same dated swim, weekly budget and changed set at equal training time", () => {
  expect(briefs(first, 3)).toEqual(briefs(first, 6));
  for (const [week, reps, totals] of [[first, 5, [60]], [second, 3, [60, 70]], [second, 6, [60, 70]]] as const) {
    const { layout, coach } = briefs(week, reps);
    const date = addDaysToYmd(week, -5);
    const swim = addDaysToYmd(week, 1);
    expect(coach.lastEndedWeek).toMatchObject({ week: addDaysToYmd(week, -7), logged: totals.at(-1) });
    expect(coach.fixedBookings).toMatchObject([{ date: swim, minutes: expect.any(Number) }]);
    expect(coach.committedMinutes).toBe(coach.fixedBookings[0]!.minutes);
    expect(coach.weeklyLimit).toBe(360);
    expect(coach.last.find(s => s.date === date)?.sets).toMatchObject([{ reps, kg: 80 }]);
    expect(layout.training).toMatchObject({ week: {
      weekStart: week, statedWeeklyMinutes: coach.weeklyLimit,
      swims: { sessions: [{ date: swim, minutes: coach.committedMinutes }] },
      completedWork: expect.arrayContaining([expect.objectContaining({ date,
        exercises: [{ slug: "back-squat", sets: [{ reps, kg: 80 }] }] })]),
    } });
    expect(layout.garmin).toMatchObject({ recent: {
      weeklyMinutes: [...Array(WEEK_RISE_WEEKS - totals.length).fill(0), ...totals],
    } });
  }
});
