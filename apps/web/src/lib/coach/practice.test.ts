import { describe, expect, it } from "vitest";
import { addDaysToYmd } from "../dates";
import type { TrainingEvent } from "./events";
import { eventWorkToReview, phaseOf, practiceOf, practiceToRevisit } from "./practice";
import type { WeekLayout } from "./week-layout";

const WEEK = "2027-01-18";
const event = (kind: TrainingEvent["kind"], weeksAway: number, over: Partial<TrainingEvent> = {}): TrainingEvent => ({ kind, date: addDaysToYmd(WEEK, weeksAway * 7 + 5), priority: "A", ...over });

describe("the phase of the weeks to an event", () => {
  it("is base from 13 weeks out, build to 9, specific to 3 and a taper in the last 2", () => {
    expect([14, 13, 12, 9, 8, 3, 2, 0].map(phaseOf)).toEqual(["base", "base", "build", "build", "specific", "specific", "taper", "taper"]);
  });
});

describe("what a week owes the events it trains for", () => {
  it("DC-K4: rotating standalone drills is not evidence of transitions, even at higher intensity", () => {
    const layout = (weekStart: string, slug: string): WeekLayout => ({
      weekStart, reasons: [], days: { Mon: [{ modality: "hyrox", title: "Stations", minutes: 35, intensity: "moderate",
        parts: [{ kind: "movement", slug, sets: 3, metres: 30 }] }], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [] },
    });
    const earlier = layout("2027-01-04", "sled-pull");
    const last = layout("2027-01-11", "farmer-carry-kb");
    const review = (external = false) => eventWorkToReview(practiceOf([event("hyrox", 6)], WEEK, "build",
      { external: external ? ["hyrox"] : [] }), [], last, earlier);
    expect(review()).toMatchObject([{ modality: "hyrox", isolatedWeeks: [earlier.weekStart, last.weekStart] }]);
    expect(review(true)).toEqual([]);
    last.days.Mon[0]!.parts!.push({ kind: "movement", slug: "sled-pull", sets: 2, metres: 15, role: "warmup" });
    expect(review()).toHaveLength(1);
    last.days.Mon[0]!.parts!.push({ kind: "movement", slug: "sled-pull", sets: 2, metres: 15 });
    expect(review()).toHaveLength(1);
    last.days.Mon[0]!.parts = [{ kind: "circuit", name: "Mix", rounds: 2, movements: [
      { slug: "sled-pull", metres: 15 }, { slug: "farmer-carry-kb", metres: 30 },
    ] }];
    expect(review()).toEqual([]);
    for (const hyrox of [0, 15]) {
      const limited = practiceOf([event("hyrox", 6)], WEEK, "build", { planned: { hyrox } });
      expect(eventWorkToReview(limited, [])).toMatchObject([{ modality: "hyrox", belowFrequencyGuide: true }]);
    }
  });

  it("DC-K4 held out: a multisport goal revisits the last unverified long ride, not a later fulfilled one", () => {
    const practice = practiceOf([event("triathlon", 6)], WEEK, "build");
    const row = { weekStart: "2027-01-04", coverage: "complete", delivery: "logged", scheduled: { status: "fulfilled", value: 90 },
      logged: { status: "unknown", value: null }, evidence: [], decision: { modality: "bike", metric: "longRide", minimum: 90,
        why: "Build endurance.", expected: "Steady effort.", review: "Check finish.", timing: "weekly" } } as const;
    const first = { ...row, evidence: [] };
    const previous: WeekLayout = { weekStart: first.weekStart, reasons: [], days: { Mon: [], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [] } };
    expect(eventWorkToReview(practice, [first], previous)).toMatchObject([{ modality: "bike", gaps: [], unverified: [{ logged: "unknown" }] }]);
    expect(eventWorkToReview(practice, [first], { ...previous, weekStart: "2027-01-11" })).toEqual([]);
    expect(eventWorkToReview(practice, [first, { ...first, weekStart: "2027-01-11", logged: first.scheduled }])).toEqual([]);
  });
  it.each([["hyrox", "hyrox"], ["ride", "bike"]] as const)("DC-K4: revisits a repeated easy prescription only for an owned specific build (%s)", (kind, modality) => {
    const layout = (weekStart: string, intensity: "easy" | "moderate" = "easy"): WeekLayout => ({
      weekStart, reasons: [], days: { Mon: [{ modality, title: "Technique", minutes: 35, intensity,
        parts: [{ kind: "cardio", slug: "drill", intensity: "z2", intervals: [] }] }], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [] },
    });
    const earlier = layout("2027-01-04");
    const review = (away: number, external = false, last = layout("2027-01-11")) =>
      practiceToRevisit(practiceOf([event(kind, away)], WEEK, "build", { external: external ? [modality] : [] }), last, earlier);
    expect(review(5)).toMatchObject([{ modality, drill: "drill" }]);
    expect(review(5, true)).toEqual([]);
    expect(review(14)).toEqual([]);
    expect(review(5, false, layout("2027-01-11", "moderate"))).toEqual([]);
  });
  it("DC-K4: keeps event context without borrowing frequency or intensity from optional and externally set sports", () => {
    const tri = event("triathlon", 10);
    const options = { externalRuns: true, discretionary: new Set(["bike"] as const) };
    expect(practiceOf([tri], WEEK, "build", options)?.sessions).toEqual({ swim: 2 });
    const all = practiceOf([tri], WEEK, "build")!.lines;
    expect(practiceOf([tri], WEEK, "build", { externalRuns: true })?.lines).toEqual(all);
    expect(practiceOf([tri], WEEK, "build", { discretionary: new Set(["swim"]) })?.lines).toEqual(all);
    expect(practiceOf([tri], WEEK, "build", options)?.lines).toEqual([all[0]]);
    expect(practiceOf([event("triathlon", 5)], WEEK, "build", options)?.lines)
      .toEqual([expect.stringMatching(/swim/i)]);
    expect(practiceOf([event("triathlon", 1)], WEEK, "taper", options)?.lines).toHaveLength(1);
    expect(practiceOf([event("ride", 10), event("run", 5)], WEEK, "build", options))
      .toMatchObject({ sessions: {}, quality: 0, lines: [], events: [{ kind: "ride" }, { kind: "run" }] });
    expect(practiceOf([event("ride", 5), event("swim", 18)], WEEK, "build", options)?.quality).toBe(1);
  });

  it("asks of a sport the most any one event asks and not what they add up to, so a ride is for a 70.3 and a long ride alike", () => {
    const tri = event("triathlon", 10, { goal: true });
    const ride = event("ride", 25);
    expect(practiceOf([tri], WEEK, "build")?.sessions).toEqual({ swim: 2, bike: 2, run: 2 });
    expect(practiceOf([ride], WEEK, "build")?.sessions).toEqual({ bike: 2 });
    expect(practiceOf([tri, ride], WEEK, "build")?.sessions).toEqual({ swim: 2, bike: 2, run: 2 });
    expect(practiceOf([event("hyrox", 12), ride], WEEK, "build")?.sessions).toEqual({ hyrox: 1, bike: 2 });
  });

  it("does not ask for runs when someone else sets them, and does not ask for a sport the plan has too few minutes of", () => {
    const tri = event("triathlon", 10, { goal: true });
    expect(practiceOf([tri], WEEK, "build", { externalRuns: true })?.sessions).toEqual({ swim: 2, bike: 2 });
    expect(practiceOf([tri], WEEK, "build", { planned: { swim: 40, bike: 45, run: 90 } })?.sessions).toEqual({ swim: 2, run: 2 });
    expect(practiceOf([tri], WEEK, "build", { planned: { swim: 40, bike: 60, run: 90 } })?.sessions).toEqual({ swim: 2, bike: 2, run: 2 });
  });

  it("owes more hard sessions as an event nears, none in a lighter week, one short one in a taper, and nothing after an event", () => {
    const quality = (weeksAway: number, kind: Parameters<typeof practiceOf>[2]) => practiceOf([event("hyrox", weeksAway)], WEEK, kind)?.quality;
    expect([16, 10, 5].map((weeks) => quality(weeks, "build"))).toEqual([1, 2, 2]);
    expect(quality(10, "deload")).toBe(0);
    expect(quality(0, "taper")).toBe(1);
    expect(quality(10, "return")).toBe(0);
    expect(practiceOf([event("hyrox", 10)], WEEK, "recovery")?.sessions).toEqual({});
  });

  it("takes the nearest phase of the events for the hard sessions, and a goal with no race has no taper", () => {
    expect(practiceOf([event("ride", 28), event("hyrox", 10)], WEEK, "build")?.quality).toBe(2);
    const goal = practiceOf([event("triathlon", 1, { goal: true })], WEEK, "build");
    expect(goal?.events[0]).toMatchObject({ weeksOut: 1, phase: "specific" });
    expect(practiceOf([event("triathlon", 1)], WEEK, "taper")?.events[0]).toMatchObject({ phase: "taper" });
    // The week before a smaller race is a building week in the season, so it is not read as a taper.
    expect(practiceOf([event("triathlon", 1)], WEEK, "build")?.events[0]).toMatchObject({ phase: "specific" });
  });

  it("owes nothing in a race week, asks nothing of a sport someone else programs, keeps an open-ended goal in base, and says nothing of a phase in a lighter week", () => {
    const race = event("hyrox", 0);
    expect(practiceOf([race], WEEK, "taper", { race: true })).toMatchObject({ sessions: {}, quality: 0 });
    expect(practiceOf([race], WEEK, "taper")?.quality).toBe(1);
    expect(practiceOf([event("triathlon", 10, { goal: true })], WEEK, "build", { external: ["bike", "run"] })?.sessions).toEqual({ swim: 2 });
    expect(practiceOf([event("triathlon", 2, { goal: true, horizon: true })], WEEK, "build")?.events[0]).toMatchObject({ weeksOut: 2, phase: "base" });
    expect(practiceOf([event("hyrox", 10)], WEEK, "deload")?.lines).toEqual([]);
    expect(practiceOf([event("hyrox", 10)], WEEK, "build")?.lines).not.toEqual([]);
  });

  it("is about the events that are planned, ahead and ask for something, and says nothing when there are none", () => {
    expect(practiceOf([event("hyrox", -2)], WEEK, "build")).toBeNull();
    expect(practiceOf([event("hyrox", 5, { priority: "C" })], WEEK, "build")).toBeNull();
    expect(practiceOf([event("general", 5)], WEEK, "build")).toBeNull();
    expect(practiceOf([event("triathlon", 10, { goal: true, from: addDaysToYmd(WEEK, 14) })], WEEK, "build")).toBeNull();
    expect(practiceOf([event("triathlon", 10, { goal: true, from: WEEK })], WEEK, "build")).not.toBeNull();
  });

  it("says what changes as each event nears, once, in the phase it is in", () => {
    const both = practiceOf([event("hyrox", 10), event("hyrox", 11, { priority: "B" })], WEEK, "build");
    expect(both?.lines).toHaveLength(1);
    expect(both?.events.map((entry) => entry.phase)).toEqual(["build", "build"]);
    expect(practiceOf([event("hyrox", 5)], WEEK, "build")?.lines).not.toEqual(both?.lines);
  });
});
