import { addDaysISO } from "@hta/domain";
import { describe, expect, it } from "vitest";
import { HISTORY_WEEKS, longHistory } from "./history-brief";
import type { LoadWeek } from "./load-fusion";
import { roadmapBrief } from "./roadmap-ask";

const week = (weekStart: string, byModality: LoadWeek["byModality"]): LoadWeek => ({ weekStart, sessions: 1, minutes: Object.values(byModality).reduce((sum, value) => sum + (value ?? 0), 0), byModality });
const MONDAY = "2026-11-16";
/** `count` complete weeks ending the week before `MONDAY`, riding as given by week index from the oldest. */
const weeks = (count: number, riding: (index: number) => number): LoadWeek[] => Array.from({ length: count }, (_, index) => week(addDaysISO(MONDAY, -7 * (count - index)), { bike: riding(index), run: 40 }));

describe("what the athlete has done over the last year and at their best", () => {
  it("shows each return to cycling, including an incomplete one, without calling ongoing running a break", () => {
    const record = weeks(9, (i) => [80, 0, 0, 30, 60, 90, 0, 0, 15][i]!);
    const history = longHistory(record, MONDAY)!;
    expect(history.modalities.run.loggedReturns).toBeUndefined();
    expect(history.modalities.bike.loggedReturns).toMatchObject([
      { beforeMinutes: 80, weeksWithoutSportLogged: 2, resumed: record[3]!.weekStart, followingMinutesIncludingReturn: [30, 60, 90] },
      { beforeMinutes: 90, weeksWithoutSportLogged: 2, followingMinutesIncludingReturn: [15] },
    ]);
    record[1]!.unavailable = true;
    expect(longHistory(record, MONDAY)!.modalities.bike.loggedReturns).toHaveLength(1);
  });

  it("does not join training across an unobserved week to claim sustained volume", () => {
    const record = weeks(5, () => 90);
    record[2]!.unavailable = true;
    expect(longHistory(record, MONDAY)!.modalities.bike.bestFourWeeksInARowMinutes).toBeNull();
  });
  it("gives the last year week by week, oldest first, and the best week of the whole record even when it is older than that", () => {
    const record = weeks(70, (index) => (index === 3 ? 512 : index === 60 ? 200 : 0));
    const history = longHistory(record, "2026-11-22")!;
    expect(history.weeks).toBe(HISTORY_WEEKS);
    expect(history.modalities.bike.weeklyMinutes).toHaveLength(HISTORY_WEEKS);
    expect(history.modalities.bike.weeklyMinutes[42]).toBe(200);
    expect(history.modalities.bike.weeklyMinutes).not.toContain(512);
    expect(history.modalities.bike.bestWeek).toEqual({ minutes: 512, weekStart: addDaysISO(MONDAY, -7 * 67) });
    expect(history).toMatchObject({ basis: "measured", to: addDaysISO(MONDAY, -7), recordFrom: addDaysISO(MONDAY, -7 * 70) });
    expect(history.from).toBe(addDaysISO(MONDAY, -7 * HISTORY_WEEKS));
  });

  it("counts the weeks they did any and their best stretch of four weeks, and has nothing for what they have never done", () => {
    const history = longHistory(weeks(20, (index) => (index >= 10 && index < 14 ? 100 : index === 3 ? 40 : 0)), "2026-11-22")!;
    expect(history.modalities.bike).toMatchObject({ weeksWithAny: 5, bestFourWeeksInARowMinutes: 100 });
    expect(history.modalities.swim).toMatchObject({ weeksWithAny: 0, bestWeek: null, bestFourWeeksInARowMinutes: null });
    expect(history.modalities.run.bestFourWeeksInARowMinutes).toBe(40);
  });

  it("leaves out the week still under way, and is nothing without a complete week", () => {
    const record = weeks(6, () => 50);
    expect(longHistory(record, "2026-11-18")!.weeks).toBe(6);
    expect(longHistory([week(MONDAY, { bike: 60 })], "2026-11-18")).toBeNull();
    expect(longHistory([], "2026-11-18")).toBeNull();
  });

  it("is given to the roadmap prompt only when there is a record", () => {
    const brief = (history: ReturnType<typeof longHistory>) => (roadmapBrief({ today: "2026-11-22", facts: { start: "2026-11-30", events: [{ date: "2027-07-09", kind: "ride", priority: "A" }], recent: [{ bike: 0 }] }, weeklyTime: { minutes: 480, stated: false }, sessionLimits: [], unavailable: [], athleteLongestRideMinutes: null, history }).training as { roadmap: Record<string, unknown> }).roadmap;
    expect(brief(longHistory(weeks(10, () => 30), "2026-11-22"))).toHaveProperty("history.modalities.bike.weeklyMinutes");
    expect(brief(null)).not.toHaveProperty("history");
  });
});
