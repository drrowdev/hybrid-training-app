import { addDaysISO } from "@hta/domain";
import { describe, expect, it } from "vitest";
import { auditPlan } from "./plan-audit";
import type { CoachPlan, Day, PlanSession } from "./plan-eval";
import { evaluateProgression, MODALITIES, type ModalityMinutes } from "./progression-eval";
import { baselineFrom, buildSkeleton, DEFAULT_MAX_WEEKLY_MINUTES, MAX_BUILD_WEEKS, PEAK_FACTOR, PEAK_TOTAL, resumeSkeleton, type Skeleton } from "./progression-skeleton";

const DAY: Record<keyof ModalityMinutes, Day> = { strength: "Mon", run: "Tue", hyrox: "Wed", swim: "Thu", mobility: "Fri", bike: "Sat" };
const steady = (weeks: number, minutes: Partial<ModalityMinutes>) => Array.from({ length: weeks }, () => ({ ...minutes }));
const totalOf = (week: Partial<ModalityMinutes>) => MODALITIES.reduce((sum, key) => sum + (week[key] ?? 0), 0);
const total = totalOf;
/** How long the event in these tests takes. It is the event's: nothing a plan is judged on depends on it. */
const EVENT_MINUTES = 100;

/** The skeleton as a plan with one session per modality a week, so the evaluator and the audit can judge its shape. */
function asPlan(skeleton: Skeleton): CoachPlan {
  return {
    goalAssessment: "", assumptions: [], questions: [], lifestyle: [], monitoring: [],
    phases: skeleton.phases.map((phase) => ({ name: phase.kind === "build" ? "Build" : phase.kind, startDate: phase.startDate, endDate: phase.endDate, emphasis: [], weeklyHours: phase.weeklyHours, rationale: "" })),
    detailedWeeks: skeleton.weeks.map((week) => ({
      weekStart: week.weekStart,
      days: {
        ...Object.fromEntries(MODALITIES.filter((key) => week.minutes[key] > 0).map((key) => [DAY[key], [{ modality: key, title: key, minutes: week.minutes[key], intensity: "moderate" } as PlanSession]])),
        ...(week.race ? { Sat: [{ modality: "hyrox", title: "Race", minutes: EVENT_MINUTES, intensity: "hard", race: true } as PlanSession] } : {}),
      },
    })),
  };
}

/** Everything the evaluator and the audit find in the skeleton's shape. The audit reads the skeleton's own baseline, so the two agree on the athlete's typical week. */
/** `ahead` judges only the weeks from a date on, against what the athlete did before it, as a review does; the audit still reads the whole plan. */
function findingsOf(given: { recent: Partial<ModalityMinutes>[]; start: string; races: string[]; startFactor?: number }, skeleton: Skeleton, ahead?: { from: string; prior: Partial<ModalityMinutes>[] }): string[] {
  const plan = asPlan(skeleton);
  const judged = ahead ? asPlan({ ...skeleton, weeks: skeleton.weeks.filter((week) => week.weekStart >= ahead.from), phases: skeleton.phases.filter((phase) => phase.endDate >= ahead.from) }) : plan;
  const prior = ahead?.prior ?? given.recent;
  const evaluated = evaluateProgression(judged, { priorWeeklyMinutes: prior.map(totalOf), priorByModality: prior, races: given.races.map((date) => ({ date })) }).filter((finding) => finding.level !== "info").map((finding) => `progression/${finding.code}`);
  const audited = auditPlan(plan, {
    planStart: given.start, races: given.races.map((date) => ({ date, name: "race" })), baselineWeekMinutes: skeleton.baseline.total,
    maxTrainingDays: 6, maxSessionsPerDay: 2, minRunsPerWeek: 0, minSwimsPerWeek: 0, restricted: [], held: [], mustKeep: null, evidence: [],
  }).filter((finding) => finding.level !== "info" && (finding.scope === "macro" || finding.scope === "meso")).map((finding) => `audit/${finding.code}`);
  return [...evaluated, ...audited];
}

type Case = { name: string; recent: Partial<ModalityMinutes>[]; start: string; races: string[]; maxWeeklyMinutes?: number };
const CASES: Case[] = [
  { name: "one race, a steady week", recent: steady(12, { strength: 123, run: 90, swim: 80 }), start: "2027-01-18", races: ["2027-05-08"] },
  { name: "a short build to one race", recent: steady(6, { strength: 120, run: 90, swim: 60, hyrox: 30 }), start: "2027-01-18", races: ["2027-02-27"] },
  { name: "a long build to one race", recent: steady(6, { strength: 120, run: 90, swim: 60, hyrox: 30 }), start: "2027-01-18", races: ["2027-08-14"] },
  { name: "an athlete already at the weekly cap", recent: steady(6, { strength: 200, run: 150, swim: 60, hyrox: 60 }), start: "2027-01-18", races: ["2027-05-08"] },
  {
    name: "a first race three weeks in and a last one four months on, after an irregular month",
    recent: [{ strength: 160, run: 130, swim: 40, hyrox: 60, mobility: 33 }, { strength: 180, run: 160, swim: 60, hyrox: 80, mobility: 40 }, { strength: 20, mobility: 35 }, { strength: 150, run: 120, swim: 40, hyrox: 40, mobility: 28 }, { strength: 110, run: 100, swim: 30, hyrox: 20, mobility: 15 }, { strength: 170, run: 150, swim: 60, hyrox: 70, mobility: 34 }],
    start: "2026-11-30", races: ["2026-12-20", "2027-04-16"],
  },
];
const AFTER_LIGHTER_WEEKS: Case = { name: "one race after two lighter weeks", recent: [...steady(4, { strength: 150, run: 120, swim: 40, hyrox: 40, mobility: 20 }), ...steady(2, { strength: 100, run: 70, swim: 30, hyrox: 20, mobility: 10 })], start: "2027-01-18", races: ["2027-05-08"] };

describe("progression skeleton", () => {
  it("takes the athlete's typical week from the median of their weekly totals, so one missed or one huge week does not set it, split by their mix", () => {
    const baseline = baselineFrom([{ run: 100 }, { run: 100 }, { run: 5 }, { run: 100 }, { run: 400 }, { run: 100 }]);
    expect(baseline.run).toBe(100);
    expect(baselineFrom([{ strength: 100, run: 50 }]).total).toBe(150);
    const uneven = baselineFrom([{ strength: 180, mobility: 200 }, { strength: 60, mobility: 0 }, { strength: 200, mobility: 180 }, { strength: 150, mobility: 60 }, { strength: 200, mobility: 100 }, { strength: 20, mobility: 0 }]);
    expect(uneven.total).toBeGreaterThanOrEqual(250);
    expect(uneven.total).toBeLessThanOrEqual(260);
    expect(uneven.strength / uneven.total).toBeCloseTo(810 / (810 + 540), 1);
  });

  it("DC-K4 is the same for the same athlete and data, so two plans start from the same numbers", () => {
    const given = CASES[4]!;
    expect(buildSkeleton(given)).toEqual(buildSkeleton({ ...given, recent: given.recent.map((week) => ({ ...week })) }));
  });

  describe.each(CASES)("for $name", (given) => {
    const skeleton = buildSkeleton(given);

    it("covers every week to the last race, in phases with no gap that end on the race", () => {
      const last = given.races.at(-1)!;
      expect(skeleton.weeks[0]!.weekStart).toBe(given.start);
      expect(skeleton.weeks.at(-1)!.race).toBe(true);
      expect(skeleton.phases[0]!.startDate).toBe(given.start);
      expect(skeleton.phases.at(-1)!.endDate).toBe(last);
      skeleton.phases.slice(1).forEach((phase, index) => expect(Date.parse(`${phase.startDate}T00:00:00Z`) - Date.parse(`${skeleton.phases[index]!.endDate}T00:00:00Z`)).toBe(86_400_000));
    });

    it("builds the load progressively and sustainably: the evaluator and the audit find no ramp, easier week, deload, taper or peak problem in it", () => {
      expect(findingsOf(given, skeleton)).toEqual([]);
    });

    it("keeps every week within the cap, the whole week within its peak and each modality within its own", () => {
      const ceiling = Math.min(given.maxWeeklyMinutes ?? DEFAULT_MAX_WEEKLY_MINUTES, skeleton.baseline.total * PEAK_TOTAL);
      for (const week of skeleton.weeks) {
        expect(week.total).toBeLessThanOrEqual(ceiling + 10);
        for (const key of MODALITIES) expect(week.minutes[key]).toBeLessThanOrEqual(Math.max(skeleton.baseline[key], key === "hyrox" ? 20 : 0) * PEAK_FACTOR[key] + 5);
      }
    });

    it("never builds for more than the allowed number of weeks without an easier one, and puts the taper last", () => {
      let run = 0;
      for (const week of skeleton.weeks) {
        run = week.kind === "build" ? run + 1 : 0;
        expect(run).toBeLessThanOrEqual(MAX_BUILD_WEEKS);
      }
      expect(skeleton.weeks.at(-1)!.kind).toBe("taper");
      expect(skeleton.weeks.at(-2)!.total).toBeLessThan(Math.max(...skeleton.weeks.filter((week) => week.kind === "build").map((week) => week.total)));
    });
  });

  it("stays clean across athletes of different mixes, recent weeks, readiness, plan lengths and a second race", () => {
    const mixes: Partial<ModalityMinutes>[] = [{ strength: 0.4, run: 0.3, swim: 0.2, hyrox: 0.1 }, { strength: 0.6, run: 0.1, swim: 0.1, mobility: 0.2 }, { strength: 0.2, run: 0.6, swim: 0.1, hyrox: 0.1 }];
    const shapes = [[1, 1, 1, 1, 1, 1], [1.2, 0.8, 1.3, 0.2, 1, 1.1]];
    const addWeeks = (date: string, weeks: number) => new Date(Date.parse(`${date}T00:00:00Z`) + weeks * 7 * 86_400_000).toISOString().slice(0, 10);
    const failures: string[] = [];
    let checked = 0;
    const costs: (ModalityMinutes | undefined)[] = [undefined, { strength: 1, run: 1.6, hyrox: 1.5, swim: 1.3, mobility: 0.4, bike: 0.8 }];
    for (const weights of costs) for (const mix of mixes) for (const shape of shapes) for (const startFactor of [1, 0.85]) for (const weeks of [8, 16, 24]) for (const secondRaceWeek of [0, 6]) {
      // Two races less than a month apart are one block, not a taper for each.
      if (secondRaceWeek > 0 && weeks - secondRaceWeek < 4) continue;
      const recent = shape.map((share) => Object.fromEntries(MODALITIES.map((key) => [key, Math.round(300 * share * (mix[key] ?? 0))])) as ModalityMinutes);
      const start = "2027-01-18";
      const races = secondRaceWeek > 0 ? [addWeeks(start, secondRaceWeek), addWeeks(start, weeks)] : [addWeeks(start, weeks)];
      const given = { recent, start, races: races.map((date) => addDaysISO(date, 5)), startFactor, ...(weights ? { weights } : {}) };
      const found = findingsOf(given, buildSkeleton(given));
      checked++;
      if (found.length > 0) failures.push(`${JSON.stringify({ mix, shape, startFactor, weeks, secondRaceWeek, weights })}: ${found.join(", ")}`);
    }
    expect(checked).toBe(120);
    expect(failures).toEqual([]);
  });

  it("brings a modality that does not grow, a swim or a class, back to the athlete's usual week once it has climbed, and does not leave it at the share it climbed to", () => {
    const given = { ...CASES[0]!, recent: steady(12, { strength: 120, run: 60, swim: 80, hyrox: 30, mobility: 75 }), startFactor: 0.85 };
    const skeleton = buildSkeleton(given);
    const building = skeleton.weeks.filter((week) => week.kind === "build");
    expect(building.length).toBeGreaterThan(0);
    for (const week of building) expect(week.minutes.swim).toBeGreaterThanOrEqual(skeleton.baseline.swim - 5);
    expect(findingsOf(given, skeleton)).toEqual([]);
  });

  it("for a HYROX race holds the lifting at what the athlete has and builds station work further, with the peak week within a tenth of a general plan's, and clean for the evaluator and the audit", () => {
    for (const given of CASES) {
      const general = buildSkeleton(given);
      const stations = buildSkeleton({ ...given, goal: "hyrox" });
      const label = given.name;
      expect(findingsOf(given, stations), label).toEqual([]);
      for (const week of stations.weeks) expect(week.minutes.strength, `${label} ${week.weekStart}`).toBeLessThanOrEqual(stations.baseline.strength + 10);
      const peak = (skeleton: Skeleton, key: keyof ModalityMinutes) => Math.max(...skeleton.weeks.map((week) => week.minutes[key]));
      expect(peak(stations, "hyrox"), label).toBeGreaterThanOrEqual(peak(general, "hyrox"));
      expect(Math.max(...stations.weeks.map((week) => week.total)), label).toBeGreaterThanOrEqual(Math.max(...general.weeks.map((week) => week.total)) * 0.9);
    }
    const given = CASES[0]!;
    expect(buildSkeleton({ ...given, goal: "general" })).toEqual(buildSkeleton(given));
    expect(Math.max(...buildSkeleton({ ...given, goal: "hyrox" }).weeks.map((week) => week.minutes.hyrox))).toBeGreaterThan(Math.max(...buildSkeleton(given).weeks.map((week) => week.minutes.hyrox)));
  });

  it("plans in effort when the watch says what a minute of each modality costs, and by minutes exactly as before when it does not", () => {
    const given = CASES[0]!;
    const plain = buildSkeleton(given);
    expect(plain.weeks.every((week) => week.effort === week.total)).toBe(true);
    expect(buildSkeleton({ ...given, weights: { strength: 1, run: 1, hyrox: 1, swim: 1, mobility: 1, bike: 1 } })).toEqual(plain);
    const weights = { strength: 1, run: 1.5, hyrox: 1.5, swim: 1.2, mobility: 0.4, bike: 1 };
    const weighed = buildSkeleton({ ...given, recent: steady(12, { strength: 120, run: 60, swim: 60, hyrox: 30, mobility: 130 }), weights });
    for (const week of weighed.weeks) expect(Math.abs(week.effort - MODALITIES.reduce((sum, key) => sum + week.minutes[key] * weights[key], 0))).toBeLessThanOrEqual(40);
    // A class that costs little counts for little: the athlete's typical week is smaller in effort than the same minutes counted at face value,
    // and no week goes past a quarter above it.
    const counted = buildSkeleton({ ...given, recent: steady(12, { strength: 120, run: 60, swim: 60, hyrox: 30, mobility: 130 }), weights: { ...weights, mobility: 1 } });
    expect(weighed.baseline.effort).toBeLessThan(counted.baseline.effort);
    for (const week of weighed.weeks) expect(week.effort).toBeLessThanOrEqual(weighed.baseline.effort * 1.25 + 25);
  });

  it("mixes the typical week to include what the athlete says they commit to, without making it any bigger", () => {
    const given = { ...CASES[0]!, recent: steady(12, { strength: 150, run: 40, swim: 40, hyrox: 30, mobility: 40 }) };
    const plain = buildSkeleton(given);
    expect(plain.baseline.mobility).toBe(40);
    const committed = buildSkeleton({ ...given, commitments: { mobility: 75, swim: 80 } });
    expect(committed.baseline.mobility).toBe(75);
    expect(committed.baseline.swim).toBe(80);
    expect(committed.baseline.strength).toBeLessThan(plain.baseline.strength);
    expect(Math.abs(committed.baseline.total - plain.baseline.total)).toBeLessThanOrEqual(10);
    expect(committed.baseline.total).toBe(MODALITIES.reduce((sum, key) => sum + committed.baseline[key], 0));
    // More commitments than the week has room for are met in proportion, not past what the athlete has shown.
    const crowded = buildSkeleton({ ...given, commitments: { mobility: 400, swim: 400 } });
    expect(Math.abs(crowded.baseline.total - plain.baseline.total)).toBeLessThanOrEqual(15);
    expect(findingsOf(given, committed)).toEqual([]);
    expect(buildSkeleton({ ...given, commitments: { mobility: 0 } })).toEqual(plain);
  });

  it("keeps what is held in every week, however light, and the rest of the week gives way for it", () => {
    for (const given of [...CASES, AFTER_LIGHTER_WEEKS]) {
      // The class is already in the athlete's weeks, so holding it is no ramp.
      const mixed = { ...given, recent: given.recent.map((week) => ({ ...week, mobility: 75 })) };
      const held = buildSkeleton({ ...mixed, held: { mobility: 75 } });
      expect(held.weeks.every((week) => week.minutes.mobility >= 75), given.name).toBe(true);
      expect(held.baseline.mobility, given.name).toBeGreaterThanOrEqual(75);
      expect(findingsOf(mixed, held), given.name).toEqual([]);
      const plain = buildSkeleton(mixed);
      for (const [index, week] of held.weeks.entries()) expect(Math.abs(week.total - plain.weeks[index]!.total), `${given.name} ${week.weekStart}`).toBeLessThanOrEqual(15);
    }
  });

  it("rebuilds a modality the athlete has let slip faster, within the room the whole week allows, and no further than they have sustained", () => {
    const given = { ...CASES[0]!, recent: steady(8, { strength: 120, run: 30, swim: 60 }) };
    const usual = buildSkeleton(given);
    const sustained = buildSkeleton({ ...given, demonstrated: { run: 120 } });
    const peakRun = (skeleton: Skeleton) => Math.max(...skeleton.weeks.map((week) => week.minutes.run));
    expect(peakRun(usual)).toBeLessThanOrEqual(45);
    expect(peakRun(sustained)).toBeGreaterThan(peakRun(usual) + 5);
    expect(peakRun(sustained)).toBeLessThanOrEqual(120);
    const total = (skeleton: Skeleton) => Math.max(...skeleton.weeks.map((week) => week.total));
    expect(total(sustained)).toBeLessThanOrEqual(total(usual) + 10);
    expect(findingsOf(given, sustained)).toEqual([]);
  });

  it("lays a plan with two races out with a taper and race week for each, and a recovery week after the first", () => {
    const skeleton = buildSkeleton(CASES[4]!);
    expect(skeleton.weeks.filter((week) => week.race).map((week) => week.weekStart)).toEqual(["2026-12-14", "2027-04-12"]);
    expect(skeleton.weeks.find((week) => week.weekStart === "2026-12-21")?.kind).toBe("recovery");
    const recovery = skeleton.weeks.find((week) => week.kind === "recovery")!;
    const raceWeek = skeleton.weeks.find((week) => week.race)!;
    expect(recovery.total).toBeLessThan(skeleton.baseline.total * 0.7);
    expect(raceWeek.total).toBeLessThan(skeleton.baseline.total * 0.7);
  });

  it("grows a long plan more slowly than a short one, so that it peaks at its end and does not reach the ceiling early and sit there", () => {
    const [short, long] = [CASES[1]!, CASES[2]!].map((given) => buildSkeleton(given));
    const weeklyRise = (skeleton: Skeleton) => {
      const builds = skeleton.weeks.filter((week) => week.kind === "build");
      return (builds.at(-1)!.total / builds[0]!.total) ** (1 / builds.length);
    };
    expect(weeklyRise(long!)).toBeLessThan(weeklyRise(short!));
    const builds = long!.weeks.filter((week) => week.kind === "build");
    expect(builds.at(-1)!.total).toBeGreaterThan(Math.max(...builds.slice(0, 6).map((week) => week.total)));
  });

  it("steps back up to the typical week after lighter weeks instead of starting at it: no week is a spike on the weeks before", () => {
    const skeleton = buildSkeleton(AFTER_LIGHTER_WEEKS);
    const prior = AFTER_LIGHTER_WEEKS.recent.map(totalOf);
    const mean = prior.slice(-4).reduce((sum, value) => sum + value, 0) / 4;
    expect(skeleton.weeks[0]!.total).toBeLessThanOrEqual(mean * 1.2 + 5);
    expect(skeleton.weeks[0]!.total).toBeLessThan(skeleton.baseline.total);
    expect(Math.max(...skeleton.weeks.slice(0, 8).map((week) => week.total))).toBeGreaterThanOrEqual(skeleton.baseline.total - 10);
    const rampCodes = evaluateProgression(asPlan(skeleton), { priorWeeklyMinutes: prior, priorByModality: AFTER_LIGHTER_WEEKS.recent, races: [{ date: "2027-05-08" }] }).map((finding) => finding.code).filter((code) => /ramp|acute_chronic/.test(code));
    expect(rampCodes).toEqual([]);
  });

  it("eases the first week for an athlete who is not recovered and climbs back to the plan without a spike", () => {
    const given = CASES[0]!;
    const normal = buildSkeleton(given);
    const tired = buildSkeleton({ ...given, startFactor: 0.7 });
    expect(tired.weeks[0]!.total).toBeLessThanOrEqual(normal.baseline.total * 0.7 + 5);
    expect(tired.weeks[0]!.total).toBeGreaterThan(normal.baseline.total * 0.6);
    const climb = tired.weeks.slice(0, 4).map((week) => week.total);
    expect(climb).toEqual([...climb].sort((a, b) => a - b));
    expect(tired.weeks[0]!.kind).toBe("return");
    expect(tired.phases[0]).toMatchObject({ kind: "return", startDate: given.start });
    expect(Math.max(...tired.weeks.slice(0, 6).map((week) => week.total))).toBeGreaterThanOrEqual(normal.baseline.total - 10);
    const prior = given.recent.map(totalOf);
    const found = evaluateProgression(asPlan(tired), { priorWeeklyMinutes: prior, priorByModality: given.recent, races: given.races.map((date) => ({ date })) }).filter((finding) => finding.level !== "info");
    expect(found).toEqual([]);
    expect(buildSkeleton({ ...given, startFactor: 1 })).toEqual(normal);
  });

  it("refuses a plan it cannot ground: no race, no recent training, or a race before the start", () => {
    expect(() => buildSkeleton({ start: "2027-01-18", races: [], recent: steady(4, { run: 60 }) })).toThrow("needs a race");
    expect(() => buildSkeleton({ start: "2027-01-18", races: ["2027-05-08"], recent: [] })).toThrow("recent training");
    expect(() => buildSkeleton({ start: "2027-01-18", races: ["2027-01-01"], recent: steady(4, { run: 60 }) })).toThrow("before the start");
  });
});

describe("resuming the skeleton from what the athlete did", () => {
  type Behaviour = { name: string; current: number; before: number; factor?: number };
  const BEHAVIOURS: Behaviour[] = [
    { name: "followed", current: 1, before: 1 },
    { name: "missed half of the week under way", current: 0.5, before: 1 },
    { name: "two weeks at 60%", current: 0.6, before: 0.6 },
    { name: "not recovered", current: 1, before: 1, factor: 0.7 },
    { name: "ahead of the plan", current: 1.2, before: 1.2 },
  ];
  // Plans of every length to one race, so that some easier week is followed by only a short build before the taper.
  const LENGTHS: Case[] = Array.from({ length: 16 }, (_, index) => ({ ...CASES[0]!, name: `${index + 7} weeks to one race`, races: [addDaysISO("2027-01-18", (index + 7) * 7 - 2)] }));
  const share = (minutes: ModalityMinutes, by: number): ModalityMinutes => Object.fromEntries(MODALITIES.map((key) => [key, Math.round((minutes[key] * by) / 5) * 5])) as ModalityMinutes;
  const originalOf = (given: Case) => buildSkeleton({ ...given, recent: given.recent });
  const resumed = (given: Case, original: Skeleton, at: number, behaviour: Behaviour) => {
    const from = original.weeks[at]!.weekStart;
    const actual = original.weeks.slice(0, at - 1).map((week, index) => (index >= at - 3 ? share(week.minutes, behaviour.before) : week.minutes));
    const current = share(original.weeks[at - 1]!.minutes, behaviour.current);
    const recent = [...given.recent, ...actual];
    return { from, recent, current, prior: [...recent, current], skeleton: resumeSkeleton(original, { from, recent, current, ...(behaviour.factor ? { startFactor: behaviour.factor } : {}) }) };
  };

  it("gives the same weeks and phases back to an athlete who followed the plan, or did more than it", () => {
    for (const given of [...CASES, AFTER_LIGHTER_WEEKS]) {
      const original = originalOf(given);
      for (const at of [2, 5, 9, 14].filter((index) => index < original.weeks.length)) {
        for (const behaviour of BEHAVIOURS.filter((entry) => entry.current >= 1 && !entry.factor)) {
          const { skeleton } = resumed(given, original, at, behaviour);
          expect(skeleton, `${given.name} at ${at} ${behaviour.name}`).toEqual(original);
        }
      }
    }
  });

  it("never plans above the original and stays clean for the evaluator and the audit, whatever the athlete did", () => {
    const found: string[] = [];
    for (const given of [...CASES, AFTER_LIGHTER_WEEKS, ...LENGTHS]) {
      const original = originalOf(given);
      for (const at of [2, 4, 7, 11, 16].filter((index) => index < original.weeks.length - 1)) {
        for (const behaviour of BEHAVIOURS) {
          const { skeleton, from, prior } = resumed(given, original, at, behaviour);
          const label = `${given.name} at ${at}, ${behaviour.name}`;
          skeleton.weeks.forEach((week, index) => {
            // A planned easier week the athlete is too far below to ease from is the one week allowed to be above the plan, as a climb.
            if (original.weeks[index]!.kind === "deload" && week.kind === "return") return;
            for (const key of MODALITIES) expect(week.minutes[key], `${label} ${week.weekStart} ${key}`).toBeLessThanOrEqual(original.weeks[index]!.minutes[key]);
          });
          expect(skeleton.weeks.map((week) => week.weekStart)).toEqual(original.weeks.map((week) => week.weekStart));
          // What the plan was already read as is not the review's doing: the same weeks, as the athlete would have followed them, are the reference.
          const asPlanned = originalOf(given).weeks.slice(0, at).map((week) => week.minutes);
          const reference = findingsOf(given, original, { from, prior: [...given.recent, ...asPlanned] });
          // An eased week inside a phase makes the phase's weekly hours a poorer description of its weeks; that and an athlete ahead of a plan that does not move are the only things a review may add.
          const shape = ["progression/phases_disagree_with_weeks", "audit/phase_hours_mismatch", "audit/peak_below_baseline", ...(behaviour.current > 1 ? ["progression/weak_build"] : [])];
          for (const finding of findingsOf(given, skeleton, { from, prior })) if (!reference.includes(finding) && !shape.includes(finding)) found.push(`${label}: ${finding}`);
        }
      }
    }
    expect(found).toEqual([]);
  });

  it("eases the first week for an athlete who is not recovered and climbs back to the plan", () => {
    const given = CASES[0]!;
    const original = originalOf(given);
    const { skeleton, from } = resumed(given, original, 6, BEHAVIOURS.find((entry) => entry.factor)!);
    const first = skeleton.weeks.find((week) => week.weekStart === from)!;
    expect(first.total).toBeLessThanOrEqual(original.weeks[6]!.total * 0.75);
    expect(skeleton.weeks.at(-3)!.total).toBe(original.weeks.at(-3)!.total);
    const regained = skeleton.weeks.findIndex((week, index) => index >= 7 && week.total === original.weeks[index]!.total);
    expect(regained).toBeGreaterThan(6);
  });

  it("leaves out a planned easier week while the athlete is still below the level it would ease from, and keeps one that is due", () => {
    let skippedAt = 0;
    for (const given of [...CASES, AFTER_LIGHTER_WEEKS, ...LENGTHS]) {
      const original = originalOf(given);
      original.weeks.forEach((week, index) => {
        if (week.kind !== "deload" || index < 3) return;
        const label = `${given.name} deload at ${index}`;
        const behind = resumed(given, original, index, { name: "behind", current: 0.6, before: 0.6 });
        const own = behind.skeleton.weeks[index]!;
        // Slightly behind, and still at the athlete's usual week: left out only if the building that follows still ends in an easier week within the evaluator's limit.
        const slightly = resumed(given, original, index, { name: "slightly behind", current: 0.93, before: 0.93 });
        if (slightly.skeleton.weeks[index]!.kind === "return") {
          const next = slightly.skeleton.weeks.findIndex((entry, at) => at > index && (entry.kind === "deload" || entry.kind === "taper" || entry.kind === "recovery"));
          expect(next - index, label).toBeLessThanOrEqual(MAX_BUILD_WEEKS);
        }
        if (own.kind === "return") {
          skippedAt++;
          expect(own.total, label).toBeGreaterThan(total(behind.current));
        } else {
          expect(own.kind, label).toBe("deload");
          expect(own.total, label).toBeLessThanOrEqual(week.total);
        }
        expect(resumed(given, original, index, BEHAVIOURS[0]!).skeleton.weeks[index], label).toEqual(week);
      });
    }
    expect(skippedAt).toBeGreaterThan(0);
  });

  it("makes a taper lighter when the athlete has been below the plan for weeks, and leaves it as planned after one lighter week", () => {
    const given = CASES[0]!;
    const original = originalOf(given);
    const taper = original.weeks.findIndex((week) => week.kind === "taper");
    const sustained = resumed(given, original, taper, { name: "below the plan", current: 0.7, before: 0.7 }).skeleton;
    expect(sustained.weeks[taper]!.total).toBeLessThan(original.weeks[taper]!.total);
    expect(sustained.weeks[taper]!.total).toBeGreaterThan(0);
    expect(original.weeks.slice(taper).every((week, index) => sustained.weeks[taper + index]!.total <= week.total)).toBe(true);
    const oneWeek = buildSkeleton({ ...given, recent: given.recent });
    const half = resumeSkeleton(oneWeek, { from: oneWeek.weeks[taper]!.weekStart, recent: [...given.recent, ...oneWeek.weeks.slice(0, taper - 1).map((week) => week.minutes)], current: share(oneWeek.weeks[taper - 1]!.minutes, 0.5) });
    expect(half.weeks[taper]!.total).toBe(oneWeek.weeks[taper]!.total);
  });

  it("returns the skeleton unchanged when no week is left to plan again", () => {
    const given = CASES[0]!;
    const original = originalOf(given);
    expect(resumeSkeleton(original, { from: addDaysISO(original.weeks.at(-1)!.weekStart, 7), recent: given.recent })).toBe(original);
  });
});