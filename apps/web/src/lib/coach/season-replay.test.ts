import { addDaysISO } from "@hta/domain";
import { describe, expect, it } from "vitest";
import type { CoachPlan, Day, PlanSession } from "./plan-eval";
import { evaluateProgression, MODALITIES, type ModalityMinutes } from "./progression-eval";
import { buildSkeleton, type Skeleton } from "./progression-skeleton";
import { replaySeason, type SeasonReplay, type WeekBehaviour } from "./season-replay";

const DAY: Record<keyof ModalityMinutes, Day> = { strength: "Mon", run: "Tue", hyrox: "Wed", swim: "Thu", mobility: "Fri", bike: "Sat" };
const totalOf = (week: Partial<ModalityMinutes>) => MODALITIES.reduce((sum, key) => sum + (week[key] ?? 0), 0);
const HISTORY = Array.from({ length: 12 }, () => ({ strength: 105, run: 60, swim: 80, hyrox: 45, mobility: 75 }));
/** How long the event in these tests takes; nothing a plan is judged on depends on it. */
const EVENT_MINUTES = 100;
const START = "2027-01-18";
const WEEKS = 24;
const RACE = addDaysISO(START, WEEKS * 7 - 2);
const original = buildSkeleton({ start: START, races: [RACE], recent: HISTORY, held: { mobility: 75 } });

/** The weeks the athlete lived as a plan, so that the evaluator reads them as it reads any plan. */
function lived(season: SeasonReplay, skeleton: Skeleton): CoachPlan {
  return {
    goalAssessment: "", assumptions: [], questions: [], lifestyle: [], monitoring: [],
    phases: skeleton.phases.map((phase) => ({ name: phase.kind, startDate: phase.startDate, endDate: phase.endDate, emphasis: [], weeklyHours: phase.weeklyHours, rationale: "" })),
    detailedWeeks: season.executed.map((minutes, index) => ({
      weekStart: skeleton.weeks[index]!.weekStart,
      days: {
        ...Object.fromEntries(MODALITIES.filter((key) => minutes[key] > 0).map((key) => [DAY[key], [{ modality: key, title: key, minutes: minutes[key], intensity: "moderate" } as PlanSession]])),
        ...(skeleton.weeks[index]!.race ? { Sat: [{ modality: "hyrox", title: "Race", minutes: EVENT_MINUTES, intensity: "hard", race: true } as PlanSession] } : {}),
      },
    })),
  };
}
/** What the evaluator finds in the weeks as lived that has to do with how they follow one another. */
const sustainability = (season: SeasonReplay) => evaluateProgression(lived(season, original), { priorWeeklyMinutes: HISTORY.map(totalOf), priorByModality: HISTORY, races: [{ date: RACE }] })
  .filter((finding) => finding.level !== "info" && finding.scope === "meso").map((finding) => `${finding.code}: ${finding.detail}`);
const totals = (season: SeasonReplay) => season.executed.map(totalOf);

type Scenario = { name: string; behaviour: (index: number) => WeekBehaviour };
const SCENARIOS: Scenario[] = [
  { name: "the plan is followed", behaviour: () => ({ adherence: 1 }) },
  { name: "an illness in weeks 6 and 7", behaviour: (index) => (index === 5 ? { adherence: 0.5, readiness: 0.7 } : index === 6 ? { adherence: 0.3, readiness: 0.85 } : { adherence: 1 }) },
  { name: "a trip in week 12 and a poor week of recovery in week 15", behaviour: (index) => (index === 11 ? { adherence: 0.4 } : index === 14 ? { adherence: 1, readiness: 0.7 } : { adherence: 1 }) },
  { name: "four weeks at half the plan in the middle of the build", behaviour: (index) => (index >= 8 && index < 12 ? { adherence: 0.5 } : { adherence: 1 }) },
  { name: "every week at 85% of the plan", behaviour: () => ({ adherence: 0.85 }) },
  { name: "every week a tenth over the plan", behaviour: () => ({ adherence: 1.1 }) },
];

describe("a season lived against the skeleton, reviewed every week", () => {
  const seasons = SCENARIOS.map((scenario) => ({ scenario, season: replaySeason(original, HISTORY, (index) => scenario.behaviour(index)) }));

  it("is long enough to hold several building blocks, easier weeks and a taper", () => {
    expect(original.weeks.length).toBe(WEEKS);
    expect(original.weeks.filter((week) => week.kind === "deload").length).toBeGreaterThanOrEqual(3);
    expect(original.weeks.at(-1)!.kind).toBe("taper");
  });

  it("DC-K4 gives the athlete exactly the weeks they had when they followed the plan", () => {
    const followed = seasons[0]!.season;
    expect(followed.planned).toEqual(original.weeks);
    expect(followed.executed.map(totalOf)).toEqual(original.weeks.map((week) => week.total));
  });

  it.each(SCENARIOS.map((scenario, index) => [scenario.name, index] as const))("keeps the weeks the athlete lives sustainable when %s", (_name, index) => {
    expect(sustainability(seasons[index]!.season)).toEqual([]);
  });

  it("builds the athlete up over the season: the weeks before the taper are bigger than the first ones, and the last build block is a tenth above the typical week", () => {
    const followed = totals(seasons[0]!.season);
    const typical = original.baseline.total;
    const beforeTaper = followed.slice(0, original.weeks.findIndex((week) => week.kind === "taper"));
    expect(Math.max(...beforeTaper)).toBeGreaterThanOrEqual(typical * 1.1);
    expect(Math.max(...beforeTaper.slice(-6))).toBeGreaterThan(Math.max(...beforeTaper.slice(0, 6)));
  });

  it("brings the athlete back to the plan after a disturbance, and never plans them above it", () => {
    const peak = (weeks: number[]) => Math.max(...weeks);
    const taper = original.weeks.findIndex((week) => week.kind === "taper");
    const planPeak = peak(original.weeks.slice(0, taper).map((week) => week.total));
    // How much of the plan's peak the athlete is back to in the last weeks before the taper: all but a few percent after a short disturbance, and not a month of lost training.
    for (const [index, share] of [[1, 0.95], [2, 0.95], [3, 0.85]] as const) {
      const { scenario, season } = seasons[index]!;
      expect(peak(totals(season).slice(taper - 4, taper)), scenario.name).toBeGreaterThanOrEqual(planPeak * share);
      season.planned.forEach((week, at) => {
        if (original.weeks[at]!.kind === "deload" && week.kind === "return") return;
        for (const key of MODALITIES) expect(week.minutes[key], `${scenario.name} week ${at} ${key}`).toBeLessThanOrEqual(original.weeks[at]!.minutes[key]);
      });
    }
  });

  it("eases the week after an illness and the weeks after it by no more than the athlete is behind, and climbs back at the evaluator's pace", () => {
    const { season } = seasons[1]!;
    const plan = original.weeks.map((week) => week.total);
    const got = totals(season);
    expect(got[5]).toBeLessThan(plan[5]!);
    expect(got[6]!).toBeLessThan(plan[6]!);
    for (let index = 7; index < 14; index++) expect(got[index]!).toBeLessThanOrEqual(Math.max(got[index - 1]!, got[index - 2]!) * 1.15 + 30);
    expect(got[16]!).toBeGreaterThanOrEqual(plan[16]! * 0.9);
  });

  it("holds a taper before the race whatever came before it", () => {
    for (const { scenario, season } of seasons) {
      const executed = totals(season);
      const last = executed.length - 1;
      expect(executed[last]!, scenario.name).toBeLessThan(Math.max(...executed.slice(0, last - 2)));
    }
  });
});
