import { describe, expect, it } from "vitest";
import { addDaysToYmd } from "../dates";
import { headOf } from "./accepted-roadmap";
import { athleteProfile, decisionChecks } from "./athlete-profile";
import { workloadFigures } from "./figure";
import { rebuildReview } from "./rebuild-review";
import { postRaceContext, returnReductions, returnWarnings } from "./post-race";
import { scheduledStrength, strengthComparison, strengthContinuity } from "./strength-work";
import type { Commitment, DecisionSession } from "./coach-decisions";
import type { LayoutVsLived } from "./layout-lived";
import type { LoadWeek } from "./load-fusion";
import { observedTraining } from "./lived-vs-roadmap";
import { roadmap } from "./reply-fixtures";

const start = "2027-01-04";
const date = (i: number) => addDaysToYmd(start, 7 * i);
const logged = (i: number, run: number, bike = 0): LoadWeek => ({
  weekStart: date(i), minutes: run + bike, sessions: 3, byModality: { run, bike },
});
const response = { lifts: [], swim: null, response: null };

it("DC-K4: changing one pull-up set does not authorise a different squat, order or second training day", () => {
  const pull = { kind: "movement" as const, slug: "weighted-pull-up", sets: 1, reps: 5, load: "5 kg", restSeconds: 120 };
  const squat = { ...pull, slug: "front-squat", reps: 6, load: "60 kg" };
  const first = { modality: "strength" as const, minutes: 25, title: "Lift", intensity: "moderate" as const, parts: [pull, squat] };
  const last: LayoutVsLived = { weekStart: start, week: {}, days: [
    { date: start, day: "Mon", layout: [first], did: {} },
    { date: addDaysToYmd(start, 3), day: "Thu", layout: [first], did: {} },
  ] };
  const decision: Commitment = { metric: "movement", modality: "strength", timing: "weekly", trainingDay: 1, minimum: 1,
    slug: pull.slug, setPlan: [{ reps: 6, loadKg: 5 }], why: "Easier.", expected: "Progress.", review: "Check effort." };
  const changed = { ...pull, reps: 6 };
  const compare = (parts: DecisionSession["parts"], second = first.parts) => strengthContinuity(last,
    [{ ...first, day: "Tue", parts }, { ...first, day: "Fri", parts: second }], [decision]);
  expect(compare([changed, squat])).toEqual([]);
  expect(compare([squat, changed])).toHaveLength(1);
  expect(compare([changed, { ...squat, load: "65 kg" }])).toHaveLength(1);
  expect(compare([changed, squat], [changed, squat])).toHaveLength(1);
  expect(compare([changed, { ...squat, restSeconds: 0 }])).toHaveLength(1);
});

describe("rebuilding after a disruption", () => {
  function scenario() {
    const original = structuredClone(headOf(roadmap.roadmap));
    original.at = original.facts.start = date(0);
    original.facts.events = [{ kind: "ride", date: date(12), priority: "A" }];
    original.skeleton.weeks = Array.from({ length: 7 }, (_, i) => ({
      ...original.skeleton.weeks[0]!, kind: "build", weekStart: date(i), total: 210,
      minutes: { run: 90, bike: 120, strength: 0, hyrox: 0, mobility: 0, swim: 0 },
    }));
    const current = structuredClone(original);
    current.at = current.facts.start = date(3);
    current.intents = [{ ...original.intents[0]!, from: date(3), until: addDaysToYmd(date(4), -1) }];
    current.skeleton.weeks = current.skeleton.weeks.slice(3);
    const history = [-3, -2, -1, 0, 1, 2].map((i) => logged(i, 90, 120));
    return { original, current, history };
  }

  it("DC-K4: exposes a phase-end rebound after missed running without treating continuing cycling as a break", () => {
    const { original, current, history } = scenario();
    const review = () => rebuildReview({ revisions: [original, current] }, history, date(3));
    expect(review()).toBeUndefined();
    history.splice(-2, 2, logged(1, 0, 120), logged(2, 0, 120));
    const snapshot = structuredClone(current);
    expect(review()).toMatchObject({ remainingWeeks: 1, sports: [{
      modality: "run", weeksWithoutSportLogged: 2, priorWindow: { from: date(-3), through: addDaysToYmd(date(1), -1), meanMinutes: 90 },
    }] });
    expect(review()?.sports[0]?.upcoming[0]).toMatchObject({ earlierMinutes: 90, plannedMinutes: 90 });
    expect(current).toEqual(snapshot);
    history.at(-1)!.unavailable = true;
    expect(review()).toBeUndefined();
  });

  it("DC-K4: flags a persistent cut only when the earlier workload fits again, not a taper or new goal", () => {
    const { original, current, history } = scenario();
    const limited = structuredClone(original);
    limited.at = date(1);
    limited.statedWeeklyMinutes = 150;
    for (const week of limited.skeleton.weeks) { week.minutes.bike = 60; week.total = 150; }
    history.splice(-2, 2, logged(1, 90, 60), logged(2, 90, 60));
    const review = () => rebuildReview({ revisions: [original, limited, current] }, history, date(3));
    current.skeleton.weeks[0]!.minutes.bike = 60;
    expect(review()).toBeUndefined();
    current.skeleton.weeks[1]!.minutes.bike = 60;
    current.statedWeeklyMinutes = 150;
    expect(review()).toBeUndefined();
    current.statedWeeklyMinutes = 240;
    expect(review()).toMatchObject({ earlierPlanAt: date(0), currentWeeklyLimit: 240,
      earlierLowerLimit: { at: date(1), minutes: 150 }, sports: [{ modality: "bike", persistentReduction: true }] });
    expect(review()?.sports[0]?.recent.at(-1)).toMatchObject({ plannedMinutes: 60, loggedMinutes: 60 });
    current.skeleton.weeks[1]!.kind = "taper";
    expect(review()).toBeUndefined();
    current.skeleton.weeks[1]!.kind = "build";
    current.facts.events = [{ kind: "ride", date: date(12), priority: "A", distanceKm: 80 }];
    expect(review()).toBeUndefined();
  });

  it("DC-K4: a short return does not replace the pre-break reference, and a new sustained block retires it", () => {
    const { original, current, history } = scenario();
    history.splice(-2, 2, logged(1, 0, 120), logged(2, 0, 120));
    for (const week of current.skeleton.weeks) week.minutes.run = 20;
    const review = () => rebuildReview({ revisions: [original, current] }, history, current.facts.start)?.sports[0];
    const anchor = review()?.priorWindow;
    expect(anchor?.meanMinutes).toBe(90);
    for (const minutes of [20, 30, 40, 45, 50]) {
      const index = history.length - 3;
      history.push(logged(index, minutes, 120));
      const last = original.skeleton.weeks.at(-1)!;
      original.skeleton.weeks.push({ ...last, weekStart: date(index + 4) });
      current.skeleton.weeks.shift();
      current.skeleton.weeks.push({ ...current.skeleton.weeks[0]!, weekStart: date(index + 4) });
      current.facts.start = current.skeleton.weeks[0]!.weekStart;
      expect(review()?.priorWindow).toEqual(anchor);
    }
    for (const row of history.slice(-4)) row.byModality.run = 100;
    expect(review()?.priorWindow).toEqual({ from: date(4), through: addDaysToYmd(date(8), -1), meanMinutes: 100 });
    history.at(-3)!.unavailable = true;
    expect(review()?.priorWindow).toBeNull();
  });

  it("DC-K4: monitors the same reduced block until the check is due or a new shortfall appears", () => {
    const { original, current, history } = scenario();
    const previous = structuredClone(current);
    previous.at = previous.facts.start = date(2);
    previous.skeleton.weeks.unshift(structuredClone(original.skeleton.weeks[2]!));
    for (const revision of [previous, current]) for (const week of revision.skeleton.weeks) week.minutes.bike = 50;
    history[5] = logged(2, 90, 50);
    const check = (...dates: number[]) => rebuildReview({ revisions: [original, previous, current] }, history, date(3), {
      theyWrote: [], yourEarlierNotes: dates.map((due, i) => ({ writtenOn: addDaysToYmd(date(2), i), asked: [], suggested: null, proposed: null,
        decisionReviews: [{ decision: { modality: "bike", metric: "minutes", timing: "weekly", minimum: 50,
          why: "Time limited", expected: "Retain frequency", review: "Compare effort" },
          weekStart: date(1), action: "continue", reason: "Continue", logged: { status: "fulfilled", value: 50 },
          nextCheck: { weekStart: date(due), criterion: "Review the ride" } }] })),
    })?.sports[0];
    expect(rebuildReview({ revisions: [original, previous, current] }, history, date(3))?.sports[0]?.mode).toBe("monitor");
    expect(check(5)?.mode).toBe("monitor");
    expect(check(3)?.mode).toBe("monitor");
    expect(check(2)?.mode).toBe("review");
    expect(check(2, 5)).toMatchObject({ mode: "monitor", checkWeek: date(5) });
    history[5] = logged(2, 90, 15);
    expect(check(5)?.mode).toBe("review");
  });

  it("held out: distinguishes a dated absence from a missing sync and respects a pause or external ownership", () => {
    const { original, current, history } = scenario();
    const review = () => rebuildReview({ revisions: [original, current] }, history, date(3));
    original.unavailable = [{ from: date(2), until: addDaysToYmd(date(3), -1), modality: "bike" }];
    original.skeleton.weeks[2]!.minutes.bike = 0;
    history[5] = logged(2, 90);
    expect(review()?.sports[0]?.recent.at(-1)).toMatchObject({ statedAbsence: true, loggedMinutes: 0 });
    current.facts.focus = { bike: "pause" };
    expect(review()).toBeUndefined();
    current.facts.focusUntil = { bike: date(2) };
    expect(review()?.sports[0]?.modality).toBe("bike");
    current.facts.externalPrograms = [{ modality: "bike", basis: "stated" }];
    expect(review()).toBeUndefined();
    current.facts.externalPrograms = [];
    history[4]!.unavailable = true;
    expect(review()).toBeUndefined();
  });

  it("DC-K4: two planned weeks off or two accepted layouts without a ride are not missed rides", () => {
    const { original, current, history } = scenario();
    history.splice(-2, 2, logged(1, 90), logged(2, 90));
    const plan = { revisions: [original, current] };
    const review = () => rebuildReview(plan, history, date(3));
    expect(review()?.sports[0]?.modality).toBe("bike");
    const observed = observedTraining(plan, history, date(3), date(3), () => ({ run: 90 }));
    expect(rebuildReview(plan, history, date(3), null, observed)).toBeUndefined();
    original.skeleton.weeks[1]!.kind = "taper";
    original.skeleton.weeks[2]!.kind = "recovery";
    expect(review()).toBeUndefined();
    original.skeleton.weeks[2]!.kind = "build";
    original.facts.focus = { bike: "pause" };
    expect(review()).toBeUndefined();
  });
});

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
  function builds(kind: "deload" | "taper" | "recovery") {
    const prior = structuredClone(headOf(roadmap.roadmap));
    const monday = (i: number) => addDaysToYmd("2027-04-19", 7 * i);
    prior.at = prior.facts.start = monday(0);
    prior.facts.events = [{ kind: "triathlon", date: "2027-05-02", goal: true, horizon: true, priority: "A" }];
    prior.intents = [];
    prior.skeleton.weeks = Array.from({ length: 8 }, (_, i) => ({
      ...prior.skeleton.weeks[0]!, weekStart: monday(i), kind: i === 2 ? kind : "build", race: false,
      minutes: { strength: 0, run: 0, swim: 0, bike: i === 2 ? 0 : 90, mobility: 0, hyrox: 0 },
    }));
    const next = structuredClone(prior);
    next.facts.start = monday(4);
    next.skeleton.weeks = next.skeleton.weeks.slice(4);
    const history = [0, 1, 2, 3].map((i) => ({ ...logged(i, 0, i === 2 ? 0 : 30), weekStart: monday(i) }));
    const asOf = "2027-05-16";
    const plan = { revisions: [prior] };
    const review = (bike?: number) => decisionChecks(plan, next, history, asOf, null,
      observedTraining(plan, history, asOf, next.facts.start, () => bike === undefined ? undefined : { bike }));
    return { prior, next, history, review, monday };
  }

  it("DC-K4: changing only the first block end cannot erase either missing triathlon leg in May", () => {
    const { next, review } = builds("deload");
    const missing = () => review().filter((entry) => entry.reason === "priority absent from upcoming builds").map((entry) => entry.modality);
    expect(missing().sort()).toEqual(["run", "swim"]);
    next.facts.events[0]!.date = "2027-08-01";
    expect(missing().sort()).toEqual(["run", "swim"]);
    next.facts.events[0]!.from = "2027-05-24";
    expect(missing()).toEqual([]);
    next.facts.events = [{ kind: "triathlon", date: "2027-05-02", priority: "A" }];
    expect(missing()).toEqual([]);
  });

  it.each(["deload", "taper", "recovery"] as const)("DC-K4: compares accepted builds across a covered %s, never across a gap", (kind) => {
    const { prior, next, history, review, monday } = builds(kind);
    const bike = (minutes?: number) => review(minutes).find((entry) => entry.modality === "bike");
    expect(bike()).toMatchObject({ reason: "repeated shortfall", weekStarts: [monday(0), monday(1), monday(3)],
      planned: [90, 90, 90], logged: [30, 30, 30] });
    expect(bike(30)).toBeUndefined();
    expect(bike(0)).toBeUndefined();
    expect(bike(65)?.planned).toEqual([65, 65, 65]);
    prior.skeleton.weeks[1]!.minutes.bike = 0;
    expect(bike()).toBeUndefined();
    prior.skeleton.weeks[1]!.minutes.bike = 90;
    prior.facts.externalPrograms = [{ modality: "bike", basis: "stated" }];
    expect(bike()).toBeUndefined();
    prior.facts.externalPrograms = [];
    next.facts.focus = { bike: "pause" };
    expect(bike()).toBeUndefined();
    next.facts.focus = {};
    history[2]!.unavailable = true;
    expect(review()).toEqual([]);
    history.splice(2, 1);
    expect(review()).toEqual([]);
  });

  it("DC-P4: binds adjacent workload comparisons to exact dates and never substitutes an older covered period", () => {
    const history = Array.from({ length: 12 }, (_, i) => logged(i, i < 4 ? 120 : i < 8 ? 75 : 45));
    const read = () => workloadFigures(athleteProfile(history, response, date(12)));
    expect(read()).toMatchObject([
      { metric: "runMean0", value: 45, period: `${date(8)} to ${addDaysToYmd(date(12), -1)}` },
      { metric: "runMean1", value: 75, period: `${date(4)} to ${addDaysToYmd(date(8), -1)}` },
      { metric: "runMean2", value: 120 },
    ]);
    history[6]!.unavailable = true;
    expect(read().map((item) => item.metric)).toEqual(["runMean0", "runMean2"]);
  });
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
    expect(check(59, 3)).toMatchObject([{ reason: "near or above planned time without clear benchmark improvement" }]);
    expect(check(60, 3)).toMatchObject([{ reason: "near or above planned time without clear benchmark improvement" }]);
    expect(check(60, 1)).toEqual([]);
    const sameMinutes = (median: number, sessions = 4) => decisionChecks({ revisions: [previous] }, next,
      [0, 1, 2].map((i) => logged(i, 0, 60)), date(3), { ...response, ratings: { sessions: [], byModality: [
        { modality: "bike", recent: { median, sessions }, before: { median: 5, sessions: 4 } },
      ] } }).filter((entry) => entry.modality === "bike");
    expect(sameMinutes(5)).toEqual([]);
    expect(sameMinutes(8, 1)).toEqual([]);
    expect(sameMinutes(8)).toMatchObject([{ modality: "bike", reason: "higher reported session effort" }]);
    expect(next.skeleton.weeks[0]!.minutes.bike).toBe(90);
    next.skeleton.weeks[0]!.minutes.bike = 0;
    next.facts.events = [{ kind: "run", date: date(8), priority: "A" }, { kind: "ride", date: date(17), priority: "B" }];
    expect(check(60, 1)).toMatchObject([{ reason: "priority absent from upcoming builds", objectives: [{ date: date(17) }] }]);
    next.facts.events = [{ kind: "run", date: date(8), priority: "A" }];
    expect(check(60, 1)).toHaveLength(0);
  });
});
