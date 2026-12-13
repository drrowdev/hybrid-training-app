import { describe, expect, it } from "vitest";
import type { GarminHealth } from "./garmin-health";
import type { FusedSource } from "./load-fusion";
import type { GarminModality } from "./garmin-modality";
import {
  axisTop, coverageOf, matrixOf, plannedFor, recordEndsOf, standingsOf, standoutsOf, trendsOf, usualTiles, verdictOf, weekFacts, weeksEndingAt, weekTiles, weekStanding,
  type PlanInput, type SportKey, type WeekFacts,
} from "./overview";
import type { LayoutSession, WeekLayout } from "./week-layout";
import type { UsualDays } from "./layout-lived";

const day = (ymd: string): string => `${Number(ymd.slice(8, 10))} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(ymd.slice(5, 7)) - 1]}`;
const TODAY = "2026-12-10"; // a Thursday
const MIN = (own: Partial<Record<"strength" | "run" | "hyrox" | "swim" | "mobility" | "bike", number>>) => ({ strength: 0, run: 0, hyrox: 0, swim: 0, mobility: 0, bike: 0, ...own });
const planned = (weeks: readonly string[], own: Parameters<typeof MIN>[0]) => weeks.map((weekStart) => ({ weekStart, minutes: MIN(own) }));
const session = (on: string, modality: GarminModality, minutes: number, extra: Partial<FusedSource> = {}): FusedSource => ({ date: on, day: on, modality, minutes, ...extra });
const WEEKS = weeksEndingAt(TODAY, 14);
const plan = (own: Parameters<typeof MIN>[0], layouts: PlanInput["layouts"] = [], usual: PlanInput["usual"] = null): PlanInput => ({ skeleton: planned(WEEKS, own), layouts, usual, currentWeek: "2026-12-07" });
const facts = (sessions: FusedSource[], input: Partial<Parameters<typeof weekFacts>[0]> & { plan: PlanInput }): WeekFacts[] =>
  weekFacts({ raw: {}, sessions, weeks: WEEKS, today: TODAY, recordEnds: TODAY, ...input });
const at = (list: WeekFacts[], weekStart: string): WeekFacts => list.find((entry) => entry.weekStart === weekStart)!;

describe("what the record covers", () => {
  const health = (own: Partial<GarminHealth>): GarminHealth => ({ status: "ok", savedOn: null, ...own });

  it("reaches the day a sync ran when it succeeded, the day the watch was last stored when it failed, and nothing when none was", () => {
    expect(recordEndsOf(null, TODAY)).toBe(TODAY);
    expect(recordEndsOf(health({ status: "ok", triedOn: "2026-12-09" }), TODAY)).toBe("2026-12-09");
    expect(recordEndsOf(health({ status: "unavailable", savedOn: "2026-12-03", triedOn: TODAY }), TODAY)).toBe("2026-12-03");
    expect(recordEndsOf(health({ status: "unavailable", savedOn: null }), TODAY)).toBeNull();
  });

  it("calls a week covered when the record reaches its end, partly when it ends inside it, and not at all before it", () => {
    expect(coverageOf("2026-11-23", TODAY, "2026-11-29")).toBe("full");
    expect(coverageOf("2026-11-30", TODAY, "2026-12-03")).toBe("partial");
    expect(coverageOf("2026-12-07", TODAY, "2026-12-03")).toBe("none");
    expect(coverageOf("2026-12-07", TODAY, TODAY)).toBe("full");
    expect(coverageOf("2026-12-07", TODAY, null)).toBe("none");
  });
});

describe("counting a week", () => {
  it("counts sessions by sport, leaves out a few minutes of movement, and counts a row as HYROX", () => {
    const counted = facts([
      session("2026-12-01", "strength", 60), session("2026-12-02", "swim", 45), session("2026-12-03", "row", 30), session("2026-12-04", "hyrox", 3), session("2026-12-05", "walk", 40),
    ], { plan: plan({}) });
    const week = at(counted, "2026-11-30").sports;
    expect([week.strength.sessions, week.swim.sessions, week.hyrox.sessions, week.run.sessions, week.bike.sessions]).toEqual([1, 1, 1, 0, 0]);
  });

  it("counts the sets the app holds as working sets, and none for warm-ups or skipped ones", () => {
    const raw = { set_logs: [
      { session_id: "a", set_kind: "main" }, { session_id: "a", set_kind: "main" }, { session_id: "a", set_kind: "warmup" }, { session_id: "a", set_kind: "main", skipped: true }, { session_id: "b", set_kind: "main" },
    ] };
    const sessions = [session("2026-12-01", "strength", 60, { session: { id: "a" } }), session("2026-12-03", "strength", 50, { session: { id: "b" } })];
    expect(at(facts(sessions, { raw, plan: plan({}) }), "2026-11-30").sports.strength.amount).toBe(3);
  });

  it("holds the sets as unknown when none are in the app, and does not read that as none", () => {
    const week = at(facts([session("2026-12-01", "strength", 60)], { plan: plan({}) }), "2026-11-30").sports.strength;
    expect(week.sessions).toBe(1);
    expect(week.amount).toBeNull();
  });

  it("sums the distance of a sport's sessions in kilometres, and holds it unknown when the record has no distance", () => {
    const ride = (on: string, metres?: number) => session(on, "bike", 60, { activity: { ...(metres !== undefined ? { distance_m: metres } : {}), duration_s: 3600 } });
    expect(at(facts([ride("2026-12-01", 20_000), ride("2026-12-03", 15_500)], { plan: plan({}) }), "2026-11-30").sports.bike.amount).toBe(35.5);
    expect(at(facts([ride("2026-12-01")], { plan: plan({}) }), "2026-11-30").sports.bike.amount).toBeNull();
  });

  it("marks the week the record does not reach as not covered, and the one in progress as current", () => {
    const list = facts([], { recordEnds: "2026-12-03", plan: plan({}) });
    expect(at(list, "2026-11-30").coverage).toBe("partial");
    expect(at(list, "2026-12-07").coverage).toBe("none");
    expect(at(list, "2026-12-07").current).toBe(true);
    expect(at(list, "2026-11-23").coverage).toBe("full");
  });
});

describe("what the plan has for a sport in a week", () => {
  const laid = (days: Partial<Record<"Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat" | "Sun", Partial<LayoutSession>[]>>): WeekLayout => ({
    weekStart: "2026-11-30", reasons: [],
    days: Object.fromEntries(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((name) => [name, (days[name as "Mon"] ?? []).map((entry) => ({ modality: "strength", title: "x", minutes: 45, intensity: "moderate", ...entry }))])) as WeekLayout["days"],
  });

  it("counts the sessions of the layout the athlete accepted, over the plan's minutes", () => {
    const layouts = [{ status: "approved", weekStart: "2026-11-30", layout: laid({ Mon: [{ modality: "strength" }], Thu: [{ modality: "strength" }, { modality: "hyrox" }] }) }];
    expect(plannedFor("strength", "2026-11-30", plan({ strength: 300 }, layouts))).toEqual({ sessions: 2, minutes: 300 });
    expect(plannedFor("run", "2026-11-30", plan({ run: 90 }, layouts))).toEqual({ sessions: 0, minutes: 90 });
  });

  it("takes the plan's minutes over the length of the athlete's usual session when no layout was accepted, and knows nothing without it", () => {
    const usual = { weeks: 8, kinds: { strength: { perWeek: 3, minutes: 60 } } };
    expect(plannedFor("strength", "2026-11-23", plan({ strength: 180 }, [], usual)).sessions).toBe(3);
    expect(plannedFor("strength", "2026-11-23", plan({ strength: 20 }, [], usual)).sessions).toBe(1);
    expect(plannedFor("strength", "2026-11-23", plan({ strength: 0 }, [], usual)).sessions).toBe(0);
    expect(plannedFor("run", "2026-11-23", plan({ run: 90 }, [], usual)).sessions).toBeNull();
  });

  it("holds a layout still open only for the week the athlete is in", () => {
    const pending = [{ status: "pending", weekStart: "2026-12-07", layout: laid({ Mon: [{ modality: "swim" }] }) }, { status: "pending", weekStart: "2026-11-30", layout: laid({ Mon: [{ modality: "swim" }] }) }];
    expect(plannedFor("swim", "2026-12-07", plan({ swim: 60 }, pending)).sessions).toBe(1);
    expect(plannedFor("swim", "2026-11-30", plan({ swim: 60 }, pending)).sessions).toBeNull();
  });
});

describe("where a sport stands against the plan", () => {
  // Three full weeks before the one in progress: 16, 23 and 30 November. HYROX is planned for 120 minutes in each.
  const hyroxWeeks = (minutes: [number, number, number], recordEnds: string | null = TODAY) => {
    const sessions = ["2026-11-17", "2026-11-24", "2026-12-01"].flatMap((on, index) => (minutes[index]! > 0 ? [session(on, "hyrox", minutes[index]!)] : []));
    return facts(sessions, { recordEnds, plan: plan({ hyrox: 120 }) }).slice(-8);
  };

  it("is behind when it was short in two of the last three full weeks", () => {
    expect(standingsOf(hyroxWeeks([60, 60, 120])).hyrox).toBe("behind");
  });

  it("is on plan when one week was short and the others were not: one input, one flip", () => {
    expect(standingsOf(hyroxWeeks([120, 60, 120])).hyrox).toBe("on");
    expect(standingsOf(hyroxWeeks([120, 60, 60])).hyrox).toBe("behind");
  });

  it("does not call a week short for a gap inside the plan's own tolerance", () => {
    expect(standingsOf(hyroxWeeks([100, 100, 100])).hyrox).toBe("on");
  });

  it("says nothing of weeks the record does not reach: a gap in the record is not a week of doing nothing", () => {
    const sessions = ["2026-10-27", "2026-11-03", "2026-11-10"].map((on) => session(on, "hyrox", 120));
    const standing = (recordEnds: string | null) => standingsOf(facts(sessions, { recordEnds, plan: plan({ hyrox: 120 }) }).slice(-8)).hyrox;
    expect(standing("2026-11-15")).toBe("on");
    expect(standing(TODAY)).toBe("behind");
    expect(standing(null)).toBe("unknown");
    expect(standing("2026-10-27")).toBe("unknown");
  });

  it("says nothing of a sport the plan holds no minutes of", () => {
    const list = facts([], { plan: plan({}) }).slice(-8);
    expect(standingsOf(list).swim).toBe("unknown");
  });

  it("tells the athlete which sports are behind and which are on plan, and over which weeks", () => {
    const sessions = ["2026-11-17", "2026-11-24", "2026-12-01"].flatMap((on) => [session(on, "strength", 180), session(on, "hyrox", 30)]);
    const list = facts(sessions, { plan: plan({ strength: 180, hyrox: 120 }) }).slice(-8);
    const verdict = verdictOf(list, day);
    expect(verdict.lead).toBe("Behind on HYROX. Lifting is on plan.");
    expect(verdict.basis).toBe("The last 3 full weeks in the record, 16 Nov to 6 Dec, against the plan.");
  });

  it("says there is nothing to compare when there are no full weeks to read", () => {
    expect(verdictOf(facts([], { recordEnds: null, plan: plan({ hyrox: 120 }) }).slice(-8), day).lead).toBe("Nothing to compare with the plan yet.");
  });

  it("colours a past week by whether any sport was short, and leaves out one the record does not cover", () => {
    const list = hyroxWeeks([60, 120, 120]);
    expect([weekStanding(at(list, "2026-11-16")), weekStanding(at(list, "2026-11-23")), weekStanding(at(list, "2026-12-07"))]).toEqual(["short", "on", null]);
    expect(weekStanding(at(hyroxWeeks([60, 60, 60], "2026-11-26"), "2026-11-30"))).toBeNull();
  });
});

describe("what stands out", () => {
  it("states a sport short of its plan with the sessions behind it, and one with nothing in the weeks read with the day it was last done", () => {
    const sessions = [
      session("2026-11-03", "bike", 90), session("2026-11-17", "hyrox", 60), session("2026-11-24", "hyrox", 60), session("2026-12-01", "hyrox", 120),
      ...["2026-11-17", "2026-11-24", "2026-12-01"].flatMap((on) => [session(on, "strength", 180)]),
    ];
    const list = facts(sessions, { plan: plan({ strength: 180, hyrox: 120, bike: 60 }, [], { weeks: 8, kinds: { hyrox: { perWeek: 2, minutes: 60 } } }) }).slice(-8);
    const stands = standoutsOf({ weeks: list, lastDone: { bike: "2026-11-03" }, day });
    expect(stands.map((entry) => entry.head)).toContain("No cycling since 3 Nov.");
    expect(stands.find((entry) => entry.sport === "hyrox")?.head).toBe("HYROX was short of its plan in 2 of the last 3 full weeks.");
    expect(stands.find((entry) => entry.sport === "hyrox")?.detail).toBe("3 sessions in the last 3 full weeks, 6 planned.");
  });

  it("states a weekly amount that has changed by half again or more, the first two weeks of the stretch against the last two, in the athlete's own record", () => {
    const swim = (on: string, metres: number) => session(on, "swim", 40, { activity: { distance_m: metres, duration_s: 2400 } });
    const weeksOn = ["2026-10-20", "2026-10-27", "2026-11-03", "2026-11-10", "2026-11-17", "2026-11-24", "2026-12-01"];
    const ramp = (metres: number[]) => facts(weeksOn.map((on, index) => swim(on, metres[index]!)), { plan: plan({}) }).slice(-8);
    expect(standoutsOf({ weeks: ramp([1200, 1300, 1500, 1800, 2400, 3000, 3600]), lastDone: {}, day })[0]).toMatchObject({ sport: "swim", head: "Swimming is up from 1.3 km to 3.3 km a week." });
    // A big week in the middle of the stretch is the week's own ups and downs, and not a change.
    expect(standoutsOf({ weeks: ramp([1200, 1300, 5000, 1500, 1200, 1100, 1300]), lastDone: {}, day })).toEqual([]);
  });

  it("says nothing of a change that is smaller than that, or of a stretch of fewer than four weeks", () => {
    const swim = (on: string, metres: number) => session(on, "swim", 40, { activity: { distance_m: metres, duration_s: 2400 } });
    const sessions = ["2026-10-20", "2026-10-27", "2026-11-03", "2026-11-10", "2026-11-17", "2026-11-24", "2026-12-01"].map((on, index) => swim(on, 2000 + index * 100));
    expect(standoutsOf({ weeks: facts(sessions, { plan: plan({}) }).slice(-8), lastDone: {}, day })).toEqual([]);
    expect(standoutsOf({ weeks: facts(sessions, { recordEnds: "2026-11-15", plan: plan({}) }).slice(-8), lastDone: {}, day })).toEqual([]);
  });
});

describe("the matrix and the trends", () => {
  it("counts both current-week rides and keeps their distance separate from the previous week's zero", () => {
    const list = facts([
      session("2026-12-09", "bike", 28, { activity: { distance_m: 12_000, duration_s: 1680 } }),
      session("2026-12-10", "bike", 60, { activity: { distance_m: 25_500, duration_s: 3600 } }),
    ], { plan: plan({}) }).slice(-8);
    expect(at(list, "2026-12-07").sports.bike).toMatchObject({ sessions: 2, minutes: 88, amount: 37.5 });
    const bike = trendsOf(list, day).find((trend) => trend.sport === "bike")!;
    expect(bike.bars.at(-2)).toMatchObject({ value: 0, current: false, partial: false });
    expect(bike.bars.at(-1)).toMatchObject({ value: 37.5, current: true, partial: true });
    const gap = standoutsOf({ weeks: facts([
      session("2026-12-10", "bike", 60, { activity: { distance_m: 25_500, duration_s: 3600 } }),
    ], { plan: plan({ bike: 90 }) }), lastDone: { bike: TODAY }, day }).find((entry) => entry.sport === "bike");
    expect(gap?.head).not.toContain(day(TODAY));
    expect(gap).toBeDefined();
  });

  it("draws a dot for every session: done, planned and not done, beyond the plan, and unknown for a week not in the record", () => {
    const sessions = [session("2026-11-17", "swim", 40), session("2026-11-18", "swim", 40), session("2026-11-24", "swim", 40), session("2026-12-01", "swim", 40), session("2026-12-02", "swim", 40), session("2026-12-03", "swim", 40)];
    const layouts = [{ status: "approved", weekStart: "2026-11-30", layout: { weekStart: "2026-11-30", reasons: [], days: Object.fromEntries(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((name) => [name, name === "Tue" || name === "Thu" ? [{ modality: "swim", title: "x", minutes: 40, intensity: "easy" }] : []])) as WeekLayout["days"] } }];
    const usual = { weeks: 8, kinds: { swim: { perWeek: 2, minutes: 40 } } };
    const list = facts(sessions, { recordEnds: "2026-12-03", plan: plan({ swim: 80 }, layouts, usual) }).slice(-8);
    const swimRow = matrixOf(list, day).find((row) => row.sport === "swim")!;
    const cell = (weekStart: string) => swimRow.cells.find((entry) => entry.weekStart === weekStart)!;
    expect(cell("2026-11-16").dots).toEqual(["done", "done"]);
    expect(cell("2026-11-23").dots).toEqual(["done", "plan"]);
    expect(cell("2026-11-30").dots).toEqual(["done", "done", "extra"]);
    expect(cell("2026-12-07").dots).toEqual(["unknown"]);
    expect(cell("2026-11-30").label).toBe("Swimming, week of 30 Nov: 3 sessions so far, 2 planned");
  });

  it("charts kilometres for the cardio sports, sets for lifting and sessions with the plan for HYROX, and says why a week has no bar", () => {
    const ride = (on: string, metres?: number) => session(on, "bike", 60, { activity: { ...(metres !== undefined ? { distance_m: metres } : {}), duration_s: 3600 } });
    const list = facts([ride("2026-11-03", 20_000), ride("2026-11-10"), session("2026-11-17", "hyrox", 60)], { recordEnds: "2026-11-30", plan: plan({ hyrox: 120 }, [], { weeks: 8, kinds: { hyrox: { perWeek: 2, minutes: 60 } } }) }).slice(-8);
    const trends = trendsOf(list, day);
    expect(trends.map((trend) => [trend.sport, trend.unit])).toEqual([["strength", "sets"], ["swim", "km"], ["run", "km"], ["hyrox", "sessions"], ["bike", "km"]]);
    const bike = trends.find((trend) => trend.sport === "bike")!;
    expect(bike.bars.filter((bar) => ["2026-11-02", "2026-11-09", "2026-11-16"].includes(bar.weekStart)).map((bar) => bar.value ?? bar.missing)).toEqual([20, "no distance recorded", 0]);
    expect(bike.bars.at(-1)).toMatchObject({ value: null, missing: "not in the record", partial: true, current: true });
    expect(bike.bars[0]!.range).toBe("19 Oct – 25 Oct");
    const hyrox = trends.find((trend) => trend.sport === "hyrox")!;
    expect(hyrox.bars.find((bar) => bar.weekStart === "2026-11-16")).toMatchObject({ value: 1, planned: 2 });
  });

  it("rounds an axis up to a figure a person would pick", () => {
    expect([axisTop(0.4), axisTop(3.6), axisTop(46), axisTop(61), axisTop(240)]).toEqual([1, 4, 50, 80, 300]);
  });
});

describe("the days", () => {
  const layout = (days: Partial<Record<"Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat" | "Sun", Partial<LayoutSession>[]>>): WeekLayout => ({
    weekStart: "2026-12-07", reasons: [],
    days: Object.fromEntries(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((name) => [name, (days[name as "Mon"] ?? []).map((entry) => ({ modality: "strength", title: "x", minutes: 45, intensity: "moderate", ...entry }))])) as WeekLayout["days"],
  });
  const tiles = (sessions: FusedSource[], own: Partial<Parameters<typeof weekTiles>[0]> = {}) => weekTiles({
    weekStart: "2026-12-07", today: TODAY, recordEnds: TODAY, sessions, layout: layout({ Mon: [{ modality: "strength" }], Tue: [{ modality: "swim" }], Wed: [{ modality: "run", held: true }], Thu: [{ modality: "hyrox" }], Sat: [{ modality: "bike" }] }),
    weekdayLabel: day, heldTag: "Runna", classes: [{ name: "Gymnastics", weekday: "Wed" }], ...own,
  });

  it("marks a planned session done when the record has that sport on the day, planned while the day is not gone, and not done when it is and the record reaches it", () => {
    const list = tiles([session("2026-12-07", "strength", 60), session("2026-12-09", "class", 60)]);
    expect(list.map((entry) => entry.pills.map((pill) => `${pill.label}:${pill.state}`))).toEqual([
      ["Lifting:done"], ["Swimming:missed"], ["Running:missed", "Gymnastics:done"], ["HYROX:plan"], [], ["Cycling:plan"], [],
    ]);
    expect(list[2]!.pills[0]!.tag).toBe("Runna");
    expect(list[3]).toMatchObject({ today: true, past: false, number: 10 });
  });

  it("marks a day gone by that the record does not reach as not known, and not as not done", () => {
    const list = tiles([session("2026-12-07", "strength", 60)], { recordEnds: "2026-12-07" });
    expect(list.slice(1, 3).map((entry) => entry.pills.map((pill) => pill.state))).toEqual([["unknown"], ["unknown"]]);
    expect(list[3]!.pills[0]!.state).toBe("plan");
  });

  it("shows a session the record has and the layout did not, and holds nothing for the sessions of a week with no layout", () => {
    const list = tiles([session("2026-12-08", "run", 40)], { layout: null });
    expect(list[1]!.pills).toEqual([{ sport: "run", label: "Running", state: "done", tag: null }]);
    expect(list.flatMap((entry) => entry.pills)).toHaveLength(1);
  });

  it("puts a kind of session on a weekday of the usual week only when it was done there in at least half of the weeks read", () => {
    const usual: UsualDays = { weeks: 8, days: { Mon: { trainedIn: 6, sessions: { strength: 6, swim: 3 } }, Wed: { trainedIn: 5, sessions: { mobility: 5 } } } };
    const tilesOf = usualTiles(usual, [{ name: "Gymnastics", weekday: "Wed" }])!;
    expect(tilesOf.find((entry) => entry.weekday === "Mon")!.pills.map((pill) => pill.label)).toEqual(["Lifting"]);
    expect(tilesOf.find((entry) => entry.weekday === "Wed")!.pills.map((pill) => pill.label)).toEqual(["Gymnastics"]);
    expect(usualTiles(null, [])).toBeNull();
  });
});

describe("a sport is never counted for what it is not", () => {
  it("has five sports and no mobility among them", () => {
    const sports: SportKey[] = ["strength", "swim", "run", "hyrox", "bike"];
    expect(Object.keys(at(facts([], { plan: plan({}) }), "2026-12-07").sports)).toEqual(sports);
  });
});
