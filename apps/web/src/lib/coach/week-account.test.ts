import { describe, expect, it } from "vitest";
import { changesOf, keptWhyOf, readKeptWhy, weekAccountOf } from "./week-account";

const zero = { strength: 0, run: 0, hyrox: 0, swim: 0, mobility: 0, bike: 0 };
const sum = (minutes: typeof zero) => Object.values(minutes).reduce((a, b) => a + b, 0);
const minutes = (own: Partial<typeof zero>) => ({ ...zero, ...own });
const week = (weekStart: string, kind: "build" | "taper", own: Partial<typeof zero>, race = false) => ({ weekStart, kind, race, minutes: minutes(own), total: sum(minutes(own)), effort: sum(minutes(own)), phase: 0 });

const BASE = {
  skeleton: {
    weeks: [week("2026-12-07", "build", { strength: 50, run: 60, hyrox: 60, swim: 55, mobility: 75, bike: 60 }), week("2026-12-14", "taper", { strength: 50, run: 60, hyrox: 40, swim: 55, mobility: 75, bike: 55 }, true)],
    baseline: { ...minutes({ strength: 95, run: 45, hyrox: 20, swim: 40, mobility: 55 }), total: 255, effort: 255 },
  },
  intents: [
    { id: "a", role: "build", from: "2026-11-30", until: "2026-12-13", objective: "Practise leaving a station at an effort you can run from.", targets: minutes({ strength: 130 }), protect: ["hyrox", "bike"], basis: "derived" },
    { id: "b", role: "taper", from: "2026-12-14", until: "2026-12-20", objective: "Keep a brief reminder of station pace and remove work that leaves your legs sore.", targets: minutes({ strength: 75 }), basis: "derived" },
  ],
  reconciled: [
    { weekStart: "2026-12-07", modality: "strength", proposed: 130, used: 60, because: "ramp" },
    { weekStart: "2026-12-07", modality: "strength", proposed: 60, used: 50, because: "held" },
    { weekStart: "2026-12-07", modality: "bike", proposed: 70, used: 62, because: "ramp" },
    { weekStart: "2026-12-07", modality: "bike", proposed: 60, used: 40, of: "long ride", because: "riding share" },
    { weekStart: "2026-12-14", modality: "strength", proposed: 75, used: 50, because: "easier" },
  ],
  facts: { held: { mobility: 75, run: 58 }, events: [{ date: "2026-12-20", name: "HYROX Doubles", kind: "hyrox", priority: "B" }, { date: "2027-04-16", kind: "hyrox", priority: "A" }, { date: "2026-12-10", kind: "general", priority: "C" }] },
} as never as Parameters<typeof weekAccountOf>[0];

describe("a week's account", () => {
  it("says what the week is, what the coach said it is for, and which event it is before", () => {
    const account = weekAccountOf(BASE, "2026-12-14")!;
    expect(account).toMatchObject({ kind: "taper", race: true, total: 335, usual: 255, objective: "Keep a brief reminder of station pace and remove work that leaves your legs sore.", protect: [], event: { date: "2026-12-20", priority: "B", name: "HYROX Doubles", inWeek: true } });
    const earlier = weekAccountOf(BASE, "2026-12-07")!;
    expect(earlier).toMatchObject({ kind: "build", protect: ["hyrox", "bike"], event: { date: "2026-12-20", inWeek: false } });
  });

  it("follows what the coach asked through each change to what the plan came to, in order, and leaves out a long ride's", () => {
    const strength = weekAccountOf(BASE, "2026-12-07")!.lines.find((line) => line.modality === "strength")!;
    expect(strength).toEqual({ modality: "strength", minutes: 50, usual: 95, setElsewhere: 0, asked: 130, because: ["ramp", "held"] });
    expect(weekAccountOf(BASE, "2026-12-07")!.lines.find((line) => line.modality === "bike")).toMatchObject({ asked: 70, because: ["ramp"] });
    expect(weekAccountOf(BASE, "2026-12-14")!.lines.find((line) => line.modality === "strength")).toMatchObject({ asked: 75, because: ["easier"] });
  });

  it("shows what is held, and a modality with nothing planned and nothing asked is not a line", () => {
    const account = weekAccountOf(BASE, "2026-12-07")!;
    expect(account.lines.find((line) => line.modality === "run")).toMatchObject({ setElsewhere: 58, minutes: 60 });
    const bare = weekAccountOf({ ...BASE, skeleton: { ...BASE.skeleton, weeks: [week("2026-12-07", "build", { strength: 40 })] }, reconciled: [] }, "2026-12-07")!;
    expect(bare.lines.map((line) => line.modality)).toEqual(["strength", "run", "mobility"]);
  });

  it("one input varied: without the recorded changes the week asks for what it has, and without the phase it has no words of the coach's", () => {
    expect(weekAccountOf({ ...BASE, reconciled: [] }, "2026-12-07")!.lines.every((line) => line.asked === null && line.because.length === 0)).toBe(true);
    expect(weekAccountOf({ ...BASE, intents: [] }, "2026-12-07")).toMatchObject({ objective: null, protect: [] });
    expect(weekAccountOf({ ...BASE, facts: { ...BASE.facts, events: [] } }, "2026-12-07")!.event).toBeNull();
  });

  it("is null for a week the plan does not hold, and a change under ten minutes is not one the plan made", () => {
    expect(weekAccountOf(BASE, "2027-02-01")).toBeNull();
    const small = weekAccountOf({ ...BASE, reconciled: [{ weekStart: "2026-12-14", modality: "strength", proposed: 55, used: 50, because: "ramp" }] }, "2026-12-14")!;
    expect(small.lines.find((line) => line.modality === "strength")!.asked).toBeNull();
  });

  it("names a limit once however many times it cut the week", () => {
    const twice = weekAccountOf({ ...BASE, reconciled: [{ weekStart: "2026-12-07", modality: "strength", proposed: 130, used: 90, because: "ramp" }, { weekStart: "2026-12-07", modality: "strength", proposed: 90, used: 50, because: "ramp" }] }, "2026-12-07")!;
    expect(twice.lines.find((line) => line.modality === "strength")).toMatchObject({ asked: 130, because: ["ramp"] });
  });

  it("is kept as the kind of week, the coach's words and the event, and read back as it was kept; what is not that is left out rather than shown wrong", () => {
    const account = weekAccountOf(BASE, "2026-12-14")!;
    const kept = keptWhyOf(account);
    expect(kept).toEqual({ kind: "taper", objective: "Keep a brief reminder of station pace and remove work that leaves your legs sore.", event: { name: "HYROX Doubles", date: "2026-12-20", inWeek: true } });
    expect(readKeptWhy(JSON.parse(JSON.stringify(kept)))).toEqual(kept);
    expect(readKeptWhy({ kind: "build", objective: null, event: null })).toEqual({ kind: "build", objective: null, event: null });
    for (const bad of [null, "x", [], { ...kept, kind: "peak" }, { ...kept, event: { date: 5, inWeek: true } }, { ...kept, event: { date: "2026-12-20", inWeek: "yes" } }, { ...kept, objective: 4 }]) {
      expect(readKeptWhy(bad), JSON.stringify(bad)).toBeNull();
    }
    expect(readKeptWhy({ ...kept, objective: "x".repeat(2000) })!.objective).toHaveLength(600);
  });

  it("tells the coach where the week has less than the season asked for, in the limits' own facts and not the application's words, and nothing when it has what was asked", () => {
    expect(changesOf(weekAccountOf(BASE, "2026-12-07")!)).toEqual([
      { modality: "strength", asked: 130, inPlan: 50, because: ["a week was held to at most 30% above the larger of the last two weeks", "what someone else sets is kept first"] },
      { modality: "bike", asked: 70, inPlan: 60, because: ["a week was held to at most 30% above the larger of the last two weeks"] },
    ]);
    expect(changesOf(weekAccountOf(BASE, "2026-12-14")!)).toEqual([{ modality: "strength", asked: 75, inPlan: 50, because: ["an easier week is no bigger than the week before it"] }]);
    expect(changesOf(weekAccountOf({ ...BASE, reconciled: [] }, "2026-12-07")!)).toEqual([]);
  });
});
