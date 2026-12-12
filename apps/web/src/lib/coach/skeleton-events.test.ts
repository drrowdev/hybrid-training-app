import { addDaysISO } from "@hta/domain";
import { describe, expect, it } from "vitest";
import { eventsFromIntake, type TrainingEvent } from "./events";
import { auditPlan } from "./plan-audit";
import type { CoachPlan, Day, PlanSession } from "./plan-eval";
import { evaluateProgression, MODALITIES, type ModalityMinutes } from "./progression-eval";
import { buildSkeleton, resumeSkeleton, type Skeleton } from "./progression-skeleton";
import { replaySeason, type SeasonReplay, type WeekBehaviour } from "./season-replay";
import { auditPeakAllowance, checkSkeleton, rideCapacity, withSkeleton } from "./skeleton-plan";

const DAY: Record<keyof ModalityMinutes, Day> = { strength: "Mon", run: "Tue", hyrox: "Wed", swim: "Thu", mobility: "Fri", bike: "Sat" };
const totalOf = (week: Partial<ModalityMinutes>) => MODALITIES.reduce((sum, key) => sum + (week[key] ?? 0), 0);
const HISTORY: ModalityMinutes[] = Array.from({ length: 12 }, () => ({ strength: 105, run: 60, swim: 80, hyrox: 45, mobility: 75, bike: 20 }));
const START = "2026-11-30";
const EVENTS: TrainingEvent[] = [
  { date: "2026-12-20", kind: "hyrox", priority: "B", name: "Doubles" },
  { date: "2027-04-16", kind: "hyrox", priority: "A", name: "Solo" },
  { date: "2027-07-09", kind: "ride", priority: "A", name: "300 km", minutes: 818 },
];
const MODALITY_OF = { hyrox: "hyrox", ride: "bike", general: "hyrox", triathlon: "bike" } as const;
const build = (events: TrainingEvent[] = EVENTS, extra: Partial<Parameters<typeof buildSkeleton>[0]> = {}) => buildSkeleton({ start: START, events, recent: HISTORY, held: { mobility: 75 }, ...extra });
const skeleton = build();

/** The skeleton as a plan, with the race days in the modality of their event, so the evaluator and the audit can judge its shape. */
function asPlan(of: Skeleton, events: TrainingEvent[], lived: readonly Partial<ModalityMinutes>[] = of.weeks.map((week) => week.minutes)): CoachPlan {
  return {
    goalAssessment: "", assumptions: [], questions: [], lifestyle: [], monitoring: [],
    phases: of.phases.map((phase) => ({ name: phase.kind === "build" ? "Build" : phase.kind, startDate: phase.startDate, endDate: phase.endDate, emphasis: [], weeklyHours: phase.weeklyHours, rationale: "" })),
    detailedWeeks: of.weeks.map((week, index) => {
      const minutes = lived[index] ?? {};
      const event = events.find((entry) => entry.date >= week.weekStart && entry.date <= addDaysISO(week.weekStart, 6));
      return {
        weekStart: week.weekStart,
        days: {
          ...Object.fromEntries(MODALITIES.filter((key) => (minutes[key] ?? 0) > 0).map((key) => [DAY[key], [{ modality: key, title: key, minutes: minutes[key]!, intensity: "moderate" } as PlanSession]])),
          ...(event ? { Sun: [{ modality: MODALITY_OF[event.kind], title: "Event", minutes: event.minutes ?? 90, intensity: "hard", race: true } as PlanSession] } : {}),
        },
      };
    }),
  };
}
const findings = (of: Skeleton, events: TrainingEvent[] = EVENTS) => {
  const plan = asPlan(of, events);
  const evaluated = evaluateProgression(plan, { priorWeeklyMinutes: HISTORY.map(totalOf), priorByModality: HISTORY, races: events.map(({ date }) => ({ date })) }).filter((finding) => finding.level !== "info").map((finding) => `progression/${finding.code} ${finding.detail}`);
  const audited = auditPlan(plan, {
    planStart: START, races: events.map((event) => ({ date: event.date, name: event.name ?? "event", modality: MODALITY_OF[event.kind] })), baselineWeekMinutes: of.baseline.total, peakAllowance: auditPeakAllowance(of),
    maxTrainingDays: 7, maxSessionsPerDay: 2, minRunsPerWeek: 0, minSwimsPerWeek: 0, restricted: [], held: [], mustKeep: null, evidence: [],
  }).filter((finding) => finding.level !== "info" && (finding.scope === "macro" || finding.scope === "meso")).map((finding) => `audit/${finding.code}`);
  return [...evaluated, ...audited];
};
const FACTS = { planStart: START, races: [], baselineWeekMinutes: null, maxTrainingDays: 7, maxSessionsPerDay: 2, minRunsPerWeek: 0, minSwimsPerWeek: 0, restricted: [], held: [], mustKeep: null, evidence: [] };
/** The skeleton as a plan whose weeks ride their long ride as the week's one bike session, of the length the given function makes of the planned one. */
function withLongRides(of: Skeleton, longRide: (planned: number) => number): CoachPlan {
  const plan = asPlan(of, EVENTS);
  return { ...plan, detailedWeeks: plan.detailedWeeks.map((week, index) => {
    const planned = of.weeks[index]!;
    if (planned.longRide === undefined) return week;
    const long = longRide(planned.longRide);
    return { ...week, days: { ...week.days, Sat: [{ modality: "bike", title: "Long ride", minutes: long, intensity: "easy" } as PlanSession] } };
  }) };
}
const weekOf = (date: string) => skeleton.weeks.findIndex((week) => week.weekStart <= date && date <= addDaysISO(week.weekStart, 6));

describe("training for events of different kinds at once", () => {
  it("reads the events an athlete has reported, with a kind, a priority and how long a ride takes", () => {
    const intake = { goals: { events: [
      { name: "HYROX Open", date: "2027-04-16", provenance: "reported" },
      { name: "300 km bike event", date: "2027-07-09", distanceKm: 300, provenance: "reported" },
      { name: "A race someone suggested", date: "2027-02-01", provenance: "suggested" },
    ] } };
    const id = expect.stringMatching(/^ev-[0-9a-f]{12}$/);
    expect(eventsFromIntake(intake)).toEqual([
      { id, date: "2027-04-16", name: "HYROX Open", kind: "hyrox", priority: "B" },
      { id, date: "2027-07-09", name: "300 km bike event", kind: "ride", priority: "A", minutes: 818, minutesBasis: "assumed" },
    ]);
    expect(eventsFromIntake({ goals: { events: [{ date: "2027-05-01", kind: "ride", priority: "C", expectedHours: 6, provenance: "reported" }] } })).toEqual([{ id, date: "2027-05-01", kind: "ride", priority: "C", minutes: 360, minutesBasis: "stated" }]);
    const own = eventsFromIntake({ goals: { events: [{ name: "300 km", date: "2027-07-09", kind: "ride", distanceKm: 300, provenance: "reported" }] } }, { rideKmh: 20 });
    expect(own).toEqual([{ id, date: "2027-07-09", name: "300 km", kind: "ride", priority: "A", minutes: 900, minutesBasis: "rides" }]);
    expect(eventsFromIntake({})).toEqual([]);
  });

  it("starts riding at once, a little, and raises it all the way to the event, well beyond anything the athlete rides now", () => {
    const bike = skeleton.weeks.map((week) => week.minutes.bike);
    expect(bike[0]).toBeLessThanOrEqual(skeleton.baseline.bike + 25);
    expect(Math.max(...bike)).toBeGreaterThanOrEqual(250);
    expect(Math.max(...bike)).toBeGreaterThanOrEqual(skeleton.baseline.bike * 8);
    const events = EVENTS.map((event) => weekOf(event.date));
    expect(Math.max(...bike.slice(0, events[1]! - 2))).toBeLessThan(Math.max(...bike.slice(events[1]! + 3, events[2]! - 2)));
  });

  it("builds towards the long event after the first one without dropping the rest of the plan: lifting is held, station work builds for its own event and is kept after it", () => {
    const hyroxEvent = weekOf("2027-04-16");
    for (const week of skeleton.weeks) expect(week.minutes.strength, week.weekStart).toBeLessThanOrEqual(skeleton.baseline.strength + 5);
    const before = skeleton.weeks.slice(0, hyroxEvent - 1).filter((week) => week.kind === "build");
    expect(Math.max(...before.map((week) => week.minutes.hyrox))).toBeGreaterThan(skeleton.baseline.hyrox);
    const after = skeleton.weeks.slice(hyroxEvent + 3).filter((week) => week.kind === "build");
    expect(Math.max(...after.map((week) => week.minutes.hyrox))).toBeLessThanOrEqual(skeleton.baseline.hyrox);
    expect(Math.min(...after.map((week) => week.minutes.strength))).toBeLessThan(skeleton.baseline.strength);
  });

  it("gives every week but the event's a long ride that rises a step at a time, is easier in an easier week, and is never most of the riding", () => {
    const eventWeek = weekOf("2027-07-09");
    const longs = skeleton.weeks.map((week) => week.longRide);
    expect(longs[eventWeek]).toBeUndefined();
    expect(Math.max(...longs.filter((value): value is number => value !== undefined))).toBeGreaterThanOrEqual(180);
    skeleton.weeks.forEach((week, index) => {
      if (index === eventWeek) return;
      expect(week.longRide, week.weekStart).toBeDefined();
      expect(week.longRide!, week.weekStart).toBeLessThanOrEqual(Math.round(week.minutes.bike * 0.7 / 5) * 5);
      const reference = Math.max(...longs.slice(Math.max(0, index - 2), index).map((value) => value ?? 0), 0);
      if (week.kind === "build" || week.kind === "return") expect(week.longRide!, week.weekStart).toBeLessThanOrEqual(reference * 1.2 + 20);
    });
    const deload = skeleton.weeks.findIndex((week) => week.kind === "deload");
    expect(skeleton.weeks[deload]!.longRide!).toBeLessThan(skeleton.weeks[deload - 1]!.longRide!);
  });

  it("is clean for the evaluator and the audit, ramps and easier weeks and tapers for each event included", () => {
    expect(findings(skeleton)).toEqual([]);
  });

  it("DC-K4 plans a general or HYROX plan exactly as before when no event is a ride, whether it is given as events or as races", () => {
    const races = ["2026-12-20", "2027-04-16"];
    const asRaces = buildSkeleton({ start: START, races, recent: HISTORY, held: { mobility: 75 } });
    const asEvents = buildSkeleton({ start: START, events: [{ date: races[0]!, kind: "general", priority: "B" }, { date: races[1]!, kind: "general", priority: "A" }], recent: HISTORY, held: { mobility: 75 } });
    expect(asEvents).toEqual(asRaces);
    expect(asRaces.weeks.every((week) => week.longRide === undefined)).toBe(true);
  });

  it("raises riding to the hours the athlete has and no further", () => {
    const small = build(EVENTS, { maxWeeklyMinutes: 520 });
    const large = build(EVENTS, { maxWeeklyMinutes: 780 });
    expect(Math.max(...small.weeks.map((week) => week.total))).toBeLessThanOrEqual(520 + 30);
    expect(Math.max(...large.weeks.map((week) => week.minutes.bike))).toBeGreaterThan(Math.max(...small.weeks.map((week) => week.minutes.bike)));
  });

  it("is resumed from what the athlete did like any other skeleton: the same weeks and long rides for an athlete who followed it, and a long ride that follows the riding when they fell behind", () => {
    const at = 12;
    const recent = [...HISTORY, ...skeleton.weeks.slice(0, at - 1).map((week) => week.minutes)];
    const followed = resumeSkeleton(skeleton, { from: skeleton.weeks[at]!.weekStart, recent, current: skeleton.weeks[at - 1]!.minutes });
    expect(followed).toEqual(skeleton);
    const behind = resumeSkeleton(skeleton, { from: skeleton.weeks[at]!.weekStart, recent: recent.map((week, index) => (index >= recent.length - 3 ? Object.fromEntries(MODALITIES.map((key) => [key, Math.round(week[key] * 0.5)])) as ModalityMinutes : week)), current: { ...skeleton.weeks[at - 1]!.minutes, bike: 20 } });
    behind.weeks.forEach((week, index) => {
      if (index < at) return;
      expect(week.longRide ?? 0, week.weekStart).toBeLessThanOrEqual(skeleton.weeks[index]!.longRide ?? 0);
      expect(week.longRide ?? 0, week.weekStart).toBeLessThanOrEqual(Math.round(week.minutes.bike * 0.7 / 5) * 5);
    });
  });
});

describe("a long event in the brief and in the check of a plan", () => {
  it("says how far the long rides get towards what the event asks, and gives it to the coach with the weeks", () => {
    const [capacity] = rideCapacity(skeleton, EVENTS);
    const peak = Math.max(...skeleton.weeks.map((week) => week.longRide ?? 0));
    expect(capacity).toMatchObject({ date: "2027-07-09", expectedMinutes: 818, peakLongRideMinutes: peak });
    expect(capacity).not.toHaveProperty("athleteLongestRideMinutes");
    expect(capacity).not.toHaveProperty("enough");
    expect(rideCapacity(skeleton, EVENTS, 271)[0]).toMatchObject({ peakLongRideMinutes: peak, athleteLongestRideMinutes: 271 });
    expect(rideCapacity(skeleton, EVENTS.filter((event) => event.kind !== "ride"))).toEqual([]);
    const brief = withSkeleton(undefined, skeleton, EVENTS, undefined, 271).training as { skeleton: { events: Record<string, unknown>[]; weeks: { longRide?: number }[] } };
    expect(brief.skeleton.events.map((event) => event["kind"])).toEqual(["hyrox", "hyrox", "ride"]);
    expect(brief.skeleton.events[2]).toMatchObject({ expectedMinutes: 818, peakLongRideMinutes: peak, athleteLongestRideMinutes: 271 });
    expect(JSON.stringify(brief)).not.toMatch(/enough|cannot prepare|not prepared/i);
    expect(brief.skeleton.weeks.map((week) => week.longRide)).toEqual(skeleton.weeks.map((week) => week.longRide));
    expect(withSkeleton(undefined, skeleton).training).not.toHaveProperty("skeleton.events");
  });

  it("holds a week's longest ride to the skeleton's long ride, and a reason eases a deviation within the margin and no further", () => {
    // The weeks whose long ride is long enough that a fifth off is more than the check's floor.
    const weekStarts = skeleton.weeks.slice(8, 12).filter((week) => (week.longRide ?? 0) * 0.22 > 15).map((week) => week.weekStart);
    expect(weekStarts.length).toBeGreaterThan(1);
    const codes = (plan: CoachPlan) => checkSkeleton(plan, skeleton, { weekStarts }).filter((finding) => finding.code.startsWith("long_ride")).map((finding) => `${finding.level} ${finding.code}`);
    expect(codes(withLongRides(skeleton, (planned) => planned))).toEqual([]);
    expect(codes(withLongRides(skeleton, (planned) => planned * 0.4))).toEqual(weekStarts.map(() => "fail long_ride_deviation"));
    const explained = (share: number) => ({ ...withLongRides(skeleton, (planned) => planned * share), adjustments: weekStarts.map((weekStart) => ({ weekStart, why: "a long week at work" })) });
    expect(codes(withLongRides(skeleton, (planned) => planned * 0.78))).toEqual(weekStarts.map(() => "warn long_ride_deviation"));
    expect(codes(explained(0.78))).toEqual(weekStarts.map(() => "info long_ride_adjusted"));
    expect(codes(explained(0.4))).toEqual(weekStarts.map(() => "fail long_ride_deviation"));
  });

  it("lets a long ride be as long as the skeleton's and no other session, and keeps the length of an event out of the training hours of its week", () => {
    const week = (minutes: number, race = false): CoachPlan => ({ goalAssessment: "", assumptions: [], questions: [], lifestyle: [], monitoring: [], phases: [{ name: "Build", startDate: START, endDate: addDaysISO(START, 6), emphasis: [], weeklyHours: (60 + (race ? 0 : minutes)) / 60, rationale: "" }], detailedWeeks: [{ weekStart: START, days: { Mon: [{ modality: "strength", title: "Lift", minutes: 60, intensity: "moderate" } as PlanSession], Sat: [{ modality: "bike", title: race ? "Event" : "Long ride", minutes, intensity: "easy", ...(race ? { race: true } : {}) } as PlanSession] } }] });
    const codes = (plan: CoachPlan, extra = {}) => auditPlan(plan, { ...FACTS, ...extra }).map((finding) => `${finding.scope}/${finding.code}`);
    expect(codes(week(200))).toContain("micro/long_session");
    expect(codes(week(200), { maxSessionMinutes: { bike: 220 } })).not.toContain("micro/long_session");
    expect(codes(week(240), { maxSessionMinutes: { bike: 220 } })).toContain("micro/long_session");
    for (const eventMinutes of [45, 90, 818]) {
      expect(codes(week(eventMinutes, true), { races: [{ date: addDaysISO(START, 5), name: "Event", modality: "bike" }] }), `an event of ${eventMinutes} min`).not.toContain("meso/phase_hours_mismatch");
    }
  });
});

describe("a season of two kinds of event lived against the skeleton, reviewed every week", () => {
  const SCENARIOS: [string, (index: number) => WeekBehaviour][] = [
    ["followed", () => ({ adherence: 1 })],
    ["an illness in weeks 4 and 5", (index) => (index === 3 ? { adherence: 0.5, easeTo: 0.7 } : index === 4 ? { adherence: 0.3, easeTo: 0.85 } : { adherence: 1 })],
    ["four weeks at half the plan after the first event", (index) => (index >= 8 && index < 12 ? { adherence: 0.5 } : { adherence: 1 })],
    ["every week at 85%", () => ({ adherence: 0.85 })],
  ];
  const seasons = SCENARIOS.map(([name, behave]) => ({ name, season: replaySeason(skeleton, HISTORY, (index) => behave(index)) }));
  const sustainability = (season: SeasonReplay) => evaluateProgression(asPlan(skeleton, EVENTS, season.executed), { priorWeeklyMinutes: HISTORY.map(totalOf), priorByModality: HISTORY, races: EVENTS.map(({ date }) => ({ date })) })
    .filter((finding) => finding.level !== "info" && finding.scope === "meso").map((finding) => `${finding.code}: ${finding.detail}`);

  it("DC-K4 gives the athlete exactly the weeks they had when they followed the plan", () => {
    expect(seasons[0]!.season.planned).toEqual(skeleton.weeks);
  });

  it.each(SCENARIOS.map(([name], index) => [name, index] as const))("keeps the weeks lived sustainable, riding included, when %s", (_name, index) => {
    expect(sustainability(seasons[index]!.season)).toEqual([]);
  });

  it("never plans riding or a long ride above the original after a disturbance, and tells whether the long rides still reach what the event asks", () => {
    for (const { name, season } of seasons) {
      season.planned.forEach((week, index) => {
        expect(week.minutes.bike, `${name} ${week.weekStart}`).toBeLessThanOrEqual(skeleton.weeks[index]!.minutes.bike);
        expect(week.longRide ?? 0, `${name} ${week.weekStart}`).toBeLessThanOrEqual(skeleton.weeks[index]!.longRide ?? 0);
      });
    }
  });
});
