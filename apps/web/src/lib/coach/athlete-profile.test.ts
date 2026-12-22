import { describe, expect, it } from "vitest";
import { addDaysToYmd } from "../dates";
import { headOf } from "./accepted-roadmap";
import { athleteProfile, decisionChecks } from "./athlete-profile";
import { postRaceContext, returnReductions, returnWarnings } from "./post-race";
import { scheduledStrength, strengthComparison } from "./strength-work";
import type { LoadWeek } from "./load-fusion";
import { roadmap } from "./reply-fixtures";

const start = "2027-01-04";
const date = (i: number) => addDaysToYmd(start, 7 * i);
const logged = (i: number, run: number, bike = 0): LoadWeek => ({
  weekStart: date(i), minutes: run + bike, sessions: 3, byModality: { run, bike },
});
const response = { lifts: [], swim: null, response: null };

describe("post-race comparisons", () => {
  const race = { kind: "activity-result", activityId: "123456", date: "2027-01-10", startedAt: "2027-01-10T08:00:00Z",
    time: "08:00", recordedSeconds: 4000, competition: true, recordedAs: "run", originalSport: "running", modality: "hyrox", title: "Pairs" };
  const intake = { activityResults: [race] };
  const history = [-6, -5, -4, -3, -2, -1, 0, 1].map((index) => logged(index, index < 0 ? 90 : 10, index < 0 ? 120 : 15));
  const plan = () => {
    const head = structuredClone(headOf(roadmap.roadmap));
    head.facts.start = date(1);
    head.skeleton.weeks = [1, 2, 3].map((index) => ({ ...head.skeleton.weeks[0]!, weekStart: date(index),
      kind: index === 1 ? "recovery" : "return", minutes: { run: 30, bike: index === 1 ? 20 : 120, strength: 0, mobility: 0, hyrox: 0, swim: 0 } }));
    return head;
  };

  it("DC-K4: shorter slots with the same sets are not a cut; fewer sets in longer slots prompt review", () => {
    const weeks = [-3, -2, -1];
    const sessions = weeks.map((i) => ({ id: String(i), performed_at: `${date(i)}T09:00:00Z`, completed_at: `${date(i)}T10:00:00Z`, duration_min: 60, session_rpe: 7 }));
    const set_logs = weeks.flatMap((i) => [8, 8, 9].map((rpe) => ({ session_id: String(i), movement: { slug: "bench-press-flat" },
      reps: 5, weight_kg: 85 + i * 2.5, set_kind: "main", rpe })));
    const context = postRaceContext(intake, weeks.map((i) => ({ ...logged(i, 0), byModality: { strength: 60 } })),
      { revisions: [] }, date(1), date(1), { exported_at: `${date(1)}T12:00:00Z`, sessions, set_logs })!;
    const head = plan();
    const check = (minutes: number, sets: number) => {
      for (const week of head.skeleton.weeks) week.minutes.strength = minutes;
      return returnReductions(context, head, [2, 3].map((i) => ({ weekStart: date(i), scheduledSwimsMetres: [],
        scheduledStrength: scheduledStrength([{ title: "Lift", modality: "strength", intensity: "moderate", minutes,
          parts: [{ kind: "movement", slug: "bench-press-flat", sets, reps: 5, load: "85 kg" }] }]) })));
    };
    expect(context.baseline.work.at(-1)).toMatchObject({ sessionRpe: 7, exercises: [{ sets: [{ n: 2, rpe: 8 }, { rpe: 9 }] }] });
    expect(check(30, 3)).toEqual([]);
    const reduced = check(90, 1);
    expect(reduced).toHaveLength(1);
    expect(reduced[0]?.strength?.[0]?.comparison?.lifts[0]).toMatchObject({ changeKgAtSameRepsAndEffort: 2.5, plannedMinusLoggedKgAtSameReps: 2.5 });
    expect(returnWarnings(reduced)).toHaveLength(1);
  });

  it("held out: a circuit uses rounds and a lower load is comparable only at matching reps and stated effort", () => {
    const scheduled = scheduledStrength([{ title: "Pull", modality: "strength", minutes: 50, intensity: "moderate",
      parts: [{ kind: "circuit", name: "Pull", rounds: 3, movements: [{ slug: "weighted-pull-up", reps: 6, load: "RIR 2" }] }] }]);
    const compare = (rpe?: number) => strengthComparison([20, 15].map((kg, index) => ({
      date: date(index), modality: "strength", exercises: [{ slug: "weighted-pull-up", sets: [{ reps: 6, kg, rpe: index ? rpe : 8 }] }],
    })), scheduled)?.lifts[0];
    expect(compare(8)).toMatchObject({ sets: 3, changeKgAtSameRepsAndEffort: -5 });
    expect(compare(7)?.changeKgAtSameRepsAndEffort).toBeUndefined();
    expect(compare()?.changeKgAtSameRepsAndEffort).toBeUndefined();
    expect(compare(8)?.plannedMinusLoggedKgAtSameReps).toBeUndefined();
    expect(scheduledStrength([])).toBeNull();
  });

  it("DC-K4: separates the immediate recovery week from a continued sport-specific reduction", () => {
    const head = plan();
    const context = postRaceContext(intake, history, { revisions: [] }, date(2), date(1), {});
    expect(context).toMatchObject({ recoveryFrom: date(1), returnFrom: date(2) });
    const reduced = returnReductions(context, head);
    expect(reduced).toEqual([{ weekStart: date(2), modality: "run", meanWeeklyMinutes: 90, plannedMinutes: [30, 30] }]);
    expect(returnWarnings(reduced, [{ modality: "bike" }])).toHaveLength(1);
    expect(returnWarnings(reduced, [{ modality: "run" }])).toEqual([]);
    expect(head.skeleton.weeks[1]!.minutes.run).toBe(30);
    head.skeleton.weeks[2]!.minutes.run = 90;
    expect(returnReductions(context, head)).toEqual([]);
    head.skeleton.weeks[2]!.minutes.run = 30;
    head.facts.externalPrograms = [{ modality: "run", basis: "stated" }];
    expect(returnReductions(context, head)).toEqual([]);
  });

  it("held out: a midweek swim race excludes a previous taper and missing sync without inventing a riding baseline", () => {
    const previous = plan();
    previous.at = previous.facts.start = date(-1);
    previous.skeleton.weeks = [{ ...previous.skeleton.weeks[0]!, weekStart: date(-1), kind: "taper" }];
    const swim = { ...race, date: "2027-01-06", startedAt: "2027-01-06T08:00:00Z", modality: "swim", recordedAs: "swim" };
    const loads = [logged(-5, 90, 60), logged(-4, 110), logged(-3, 100, 120), { ...logged(-2, 0, 90), unavailable: true as const }, logged(-1, 20, 30)];
    const compare = (competition: boolean, today: string) => postRaceContext({ activityResults: [{ ...swim, competition }] }, loads, { revisions: [previous] }, today, date(2), {});
    expect(compare(true, date(1))?.baseline.sports).toEqual([
      { modality: "run", meanWeeklyMinutes: 100, weeksWithTraining: 3 },
      { modality: "bike", meanWeeklyMinutes: null, weeksWithTraining: 2 },
    ]);
    expect(compare(false, date(1))).toBeUndefined();
    expect(compare(true, date(0))).toBeUndefined();
    expect(postRaceContext(intake, history, { revisions: [] }, date(8), date(8), {})).toBeUndefined();
  });

  it("challenges an unusually short issued pool workout without treating a single peak or open water as the normal dose", () => {
    const swims = [1100, 1450, 1600, 3100].map((distance_m, i) => ({
      started_at: `${date(i - 4)}T08:00:00Z`, sport: i === 3 ? "open_water_swimming" : "lap_swimming", distance_m, duration_s: 2400,
    }));
    const load = [-4, -3, -2, -1].map((i) => ({ ...logged(i, 0), byModality: { swim: 40 } }));
    const context = postRaceContext(intake, load, { revisions: [] }, date(1), date(1), { garmin_activities: swims });
    const head = plan();
    for (const week of head.skeleton.weeks) week.minutes.swim = 40;
    const review = (metres: number) => returnReductions(context, head, [{ weekStart: date(2), scheduledSwimsMetres: [metres] }]);
    expect(review(1200)).toMatchObject([{ modality: "swim", shorterSwim: { latest: { metres: 1600 }, longestIssuedMetres: 1200 } }]);
    expect(review(1500)).toEqual([]);
    expect(returnReductions(context, head, [{ weekStart: date(1), scheduledSwimsMetres: [800] }])).toEqual([]);
  });
});

describe("revisable athlete evidence", () => {
  it("compares simultaneous sport loads, preserving unknown weeks and revising effort from new reports (DC-P4)", () => {
    const weeks = Array.from({ length: 8 }, (_, i) => logged(i, i < 4 ? 100 : 40, i < 4 ? 30 : 90));
    const profile = (rpe: number) => athleteProfile(weeks, {
      ...response, ratings: { byModality: [], sessions: [4, 5, 6].map((i) => ({
        date: date(i), minutes: 40, rpe, source: "tapped" as const, modality: "run" as const,
      })) },
    }, date(8))!;
    expect(profile(8).periods.slice(-2)).toMatchObject([
      { coveredWeeks: 4, sports: [{ modality: "run", meanWeeklyMinutes: 100 }, { modality: "bike", meanWeeklyMinutes: 30 }] },
      { coveredWeeks: 4, sports: [{ modality: "run", meanWeeklyMinutes: 40, medianStatedEffort: 8 }, { modality: "bike", meanWeeklyMinutes: 90 }] },
    ]);
    expect(profile(4).periods.at(-1)?.sports[0]?.medianStatedEffort).toBe(4);
    weeks[6]!.unavailable = true;
    expect(profile(4).periods.at(-1)).toMatchObject({ coveredWeeks: 3, sports: [{ meanWeeklyMinutes: null }, { meanWeeklyMinutes: null }] });
  });

  it("DC-K4: distinguishes a persistent return reduction from progression, a taper or externally programmed running", () => {
    const previous = structuredClone(headOf(roadmap.roadmap));
    previous.at = previous.facts.start = start;
    previous.skeleton.weeks = [0, 1, 2].map((i) => ({ ...previous.skeleton.weeks[0]!, weekStart: date(i), kind: "return",
      minutes: { strength: 0, run: 30, swim: 0, bike: 0, mobility: 0, hyrox: 0 } }));
    const head = structuredClone(previous);
    head.facts.focus = { run: "build" };
    head.skeleton.weeks = [{ ...head.skeleton.weeks[0]!, weekStart: date(3), kind: "build" }];
    const history = [0, 1, 2].map((i) => logged(i, 30));
    const checks = () => decisionChecks({ revisions: [previous] }, head, history, date(3)).filter((entry) => entry.modality === "run");
    expect(checks()).toMatchObject([{ reason: "return level persists", logged: [30, 30, 30] }]);
    head.skeleton.weeks[0]!.minutes.run = 45;
    expect(checks()).toEqual([]);
    head.skeleton.weeks[0]!.minutes.run = 0;
    expect(checks()).toMatchObject([{ reason: "priority absent from upcoming builds" }]);
    head.skeleton.weeks[0]!.kind = "taper";
    expect(checks()).toEqual([]);
    head.skeleton.weeks[0]!.kind = "build";
    head.facts.externalPrograms = [{ modality: "run", basis: "stated" }];
    expect(checks()).toEqual([]);
    head.facts.externalPrograms = [];
    history[1]!.unavailable = true;
    expect(checks()).toEqual([]);
  });

  it("held out: repeated cycling shortfalls and a stalled benchmark prompt different reviews, not a prescribed rise", () => {
    const previous = structuredClone(headOf(roadmap.roadmap));
    previous.at = previous.facts.start = start;
    previous.skeleton.weeks = [0, 1, 2, 3].map((i) => ({ ...previous.skeleton.weeks[0]!, weekStart: date(i), kind: "build",
      minutes: { strength: 0, run: 0, swim: 0, bike: i === 3 ? 90 : 60, mobility: 0, hyrox: 0 } }));
    const next = { ...previous, skeleton: { ...previous.skeleton, weeks: previous.skeleton.weeks.slice(3) } };
    const check = (minutes: number, recent: number) => decisionChecks({ revisions: [previous] }, next, [0, 1, 2].map((i) => logged(i, 0, minutes)), date(3), {
      ...response, response: { efficiency: [], bestEfforts: [{ modality: "bike", effort: "best 20 min power", reading: "no better", unit: "watts",
        recent: 210, before: 215, efforts: { recent, before: 3 } }] },
    }).filter((entry) => entry.modality === "bike");
    expect(check(30, 3)).toMatchObject([{ reason: "repeated shortfall" }]);
    expect(check(59, 3)).toEqual([]);
    expect(check(60, 3)).toMatchObject([{ reason: "completed volume without clear benchmark improvement" }]);
    expect(check(60, 1)).toEqual([]);
    expect(next.skeleton.weeks[0]!.minutes.bike).toBe(90);
    next.skeleton.weeks[0]!.minutes.bike = 0;
    next.facts.events = [{ kind: "run", date: date(8), priority: "A" }, { kind: "ride", date: date(17), priority: "B" }];
    expect(check(60, 1)).toMatchObject([{ reason: "priority absent from upcoming builds", objectives: [{ date: date(17) }] }]);
    next.facts.events = [{ kind: "run", date: date(8), priority: "A" }];
    expect(check(60, 1)).toHaveLength(0);
  });
});
