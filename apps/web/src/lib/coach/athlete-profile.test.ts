import { describe, expect, it } from "vitest";
import { addDaysToYmd } from "../dates";
import { headOf } from "./accepted-roadmap";
import { athleteProfile, decisionChecks } from "./athlete-profile";
import type { LoadWeek } from "./load-fusion";
import { roadmap } from "./reply-fixtures";

const start = "2027-01-04";
const date = (i: number) => addDaysToYmd(start, 7 * i);
const logged = (i: number, run: number, bike = 0): LoadWeek => ({
  weekStart: date(i), minutes: run + bike, sessions: 3, byModality: { run, bike },
});
const response = { lifts: [], swim: null, response: null };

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
