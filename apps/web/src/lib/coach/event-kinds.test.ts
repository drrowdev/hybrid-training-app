import { describe, expect, it } from "vitest";
import { addDaysToYmd } from "../dates";
import { EVENT_KINDS, EVENT_MODALITY, eventLegs, eventName, eventsFromIntake, type TrainingEvent } from "./events";
import { practiceOf } from "./practice";
import { type ModalityMinutes } from "./progression-eval";
import { buildSkeleton } from "./progression-skeleton";
import { skeletonFindings } from "./skeleton-contract";
import { applyTell, TellError } from "./tell";

const START = "2026-12-14";
const TODAY = "2026-12-09";
const history = (over: Partial<ModalityMinutes> = {}): ModalityMinutes[] => Array.from({ length: 12 }, () => ({ strength: 105, run: 60, swim: 40, hyrox: 0, mobility: 30, bike: 20, ...over }));
const raceOn = (weeks: number, kind: TrainingEvent["kind"]): TrainingEvent[] => [{ date: addDaysToYmd(START, weeks * 7 - 1), kind, priority: "A" }];
const peak = (weeks: ReturnType<typeof buildSkeleton>["weeks"], key: keyof ModalityMinutes): number => Math.max(...weeks.filter((week) => week.kind === "build").map((week) => week.minutes[key]));

describe("an event that is a run or a swim", () => {
  it("is told by the athlete as a kind, read back as that kind, and its race day is in that training; a kind it does not know is refused", () => {
    for (const kind of ["run", "swim"] as const) {
      const intake = applyTell({}, { kind: "add-event", name: "The day", date: "2027-05-01", eventKind: kind }, TODAY);
      expect(eventsFromIntake(intake)[0]).toMatchObject({ kind });
      expect(EVENT_MODALITY[kind]).toBe(kind);
      expect(eventLegs({ kind })).toEqual([kind]);
    }
    expect(() => applyTell({}, { kind: "add-event", name: "The day", date: "2027-05-01", eventKind: "golf" as never }, TODAY)).toThrow(TellError);
    expect(EVENT_KINDS).toEqual(["general", "hyrox", "ride", "run", "swim", "triathlon"]);
    expect(eventName({ kind: "run" })).toBe("Run");
  });

  it("builds the one training the race is in and keeps the station work out of it, where the same race as `general` grows station work", () => {
    const run = buildSkeleton({ start: START, events: raceOn(16, "run"), recent: history() });
    const general = buildSkeleton({ start: START, events: raceOn(16, "general"), recent: history() });
    expect(peak(run.weeks, "run")).toBeGreaterThan(60 * 1.2);
    expect(peak(run.weeks, "hyrox")).toBe(0);
    expect(peak(general.weeks, "hyrox")).toBeGreaterThan(0);
    // Riding and swimming are held, not grown, for a run.
    expect(peak(run.weeks, "bike")).toBeLessThanOrEqual(20);
    expect(peak(run.weeks, "swim")).toBeLessThanOrEqual(40);
  });

  it("grows swimming for a swim, from a first session for an athlete who has none, and nothing else", () => {
    const swim = buildSkeleton({ start: START, events: raceOn(16, "swim"), recent: history() });
    expect(peak(swim.weeks, "swim")).toBeGreaterThan(40 * 1.3);
    expect(peak(swim.weeks, "hyrox")).toBe(0);
    expect(peak(swim.weeks, "run")).toBeLessThanOrEqual(60);
    const fromNothing = buildSkeleton({ start: START, events: raceOn(12, "swim"), recent: history({ swim: 0 }) });
    expect(Math.max(...fromNothing.weeks.filter((week) => week.kind === "build").map((week) => week.minutes.swim))).toBeGreaterThanOrEqual(30);
  });

  it("holds the whole plan to the evaluator's rises, easier weeks and taper, and to the hours the athlete has, for athletes the profiles were not set against", () => {
    for (const kind of ["run", "swim"] as const) {
      for (const [weeks, over, hours] of [[16, {}, undefined], [10, { [kind]: 0 }, undefined], [20, { run: 120, swim: 60, strength: 150, bike: 60 }, 600]] as const) {
        const events = raceOn(weeks, kind);
        const skeleton = buildSkeleton({ start: START, events, recent: history(over), ...(hours ? { maxWeeklyMinutes: hours } : {}) });
        expect(skeletonFindings(skeleton, events, history(over), START).map((finding) => `${finding.source}/${finding.code}`), `${kind}, ${weeks} weeks`).toEqual([]);
        expect(skeleton.weeks.at(-1)!.race).toBe(true);
      }
    }
  });
});

describe("what a week owes an event that is a run or a swim", () => {
  const WEEK = "2027-01-18";
  const event = (kind: TrainingEvent["kind"], weeksAway: number): TrainingEvent => ({ kind, date: addDaysToYmd(WEEK, weeksAway * 7 + 5), priority: "A" });

  it("is two sessions of that sport, and runs are not asked of an athlete whose runs someone else sets", () => {
    expect(practiceOf([event("run", 20)], WEEK, "build")?.sessions).toEqual({ run: 2 });
    expect(practiceOf([event("swim", 20)], WEEK, "build")?.sessions).toEqual({ swim: 2 });
    expect(practiceOf([event("run", 20)], WEEK, "build", { externalRuns: true })?.sessions).toEqual({});
    // The most any one event asks, not their sum.
    expect(practiceOf([event("run", 20), event("triathlon", 10)], WEEK, "build")?.sessions).toEqual({ swim: 2, bike: 2, run: 2 });
  });
});
