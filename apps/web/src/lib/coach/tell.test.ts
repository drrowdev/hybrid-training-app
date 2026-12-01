import { describe, expect, it } from "vitest";
import { eventsFromIntake, maxWeeklyMinutesFromIntake } from "./events";
import { buildSkeleton } from "./progression-skeleton";
import { applyTell, compareSkeletons, describeTell, TellError, warningsOf, type Tell } from "./tell";
import { parseTells } from "./tell-interpret";

const TODAY = "2026-11-24";
const HISTORY = Array.from({ length: 12 }, () => ({ strength: 105, run: 60, swim: 80, hyrox: 45, mobility: 75, bike: 20 }));
const INTAKE = { goals: { main: "keep fit", events: [{ name: "HYROX Open", date: "2027-04-16", provenance: "reported", priority: "A" }], constraints: [] } };
const RIDE: Tell = { kind: "add-event", name: "300 km bike event", date: "2027-07-09", eventKind: "ride", priority: "A", distanceKm: 300, target: "complete the distance" };
const skeletonOf = (intake: Record<string, unknown>) => buildSkeleton({ start: "2026-11-30", events: eventsFromIntake(intake), recent: HISTORY, held: { mobility: 75 }, ...(maxWeeklyMinutesFromIntake(intake) ? { maxWeeklyMinutes: maxWeeklyMinutesFromIntake(intake)! } : {}) });

describe("what the athlete tells the coach", () => {
  it("records an event as reported and dated, keeps the rest of the record, and leaves the record it was given as it was", () => {
    const frozen = structuredClone(INTAKE);
    const told = applyTell(INTAKE, RIDE, TODAY);
    expect(INTAKE).toEqual(frozen);
    expect(told["goals"]).toMatchObject({ main: "keep fit" });
    expect(eventsFromIntake(told)).toEqual([
      { date: "2027-04-16", name: "HYROX Open", kind: "hyrox", priority: "A" },
      { date: "2027-07-09", name: "300 km bike event", kind: "ride", priority: "A", minutes: 818, minutesBasis: "assumed" },
    ]);
    expect((told["goals"] as { events: { reportedOn?: string }[] }).events.at(-1)!.reportedOn).toBe(TODAY);
  });

  it("replaces an event on the same date, removes one on request, and says why when it cannot", () => {
    const moved = applyTell(applyTell(INTAKE, RIDE, TODAY), { ...RIDE, name: "Gravel 300", eventKind: "ride", distanceKm: 280 }, TODAY);
    expect(eventsFromIntake(moved).map((event) => [event.name, event.minutes])).toEqual([["HYROX Open", undefined], ["Gravel 300", 764]]);
    expect(eventsFromIntake(applyTell(moved, { kind: "remove-event", date: "2027-07-09" }, TODAY)).map((event) => event.date)).toEqual(["2027-04-16"]);
    expect(() => applyTell(INTAKE, { kind: "remove-event", date: "2027-01-01" }, TODAY)).toThrow(TellError);
    expect(() => applyTell(INTAKE, { ...RIDE, date: "2026-01-01" }, TODAY)).toThrow("has passed");
    expect(() => applyTell(INTAKE, { ...RIDE, date: "July 9" }, TODAY)).toThrow("YYYY-MM-DD");
    // A date in the right shape that is not on the calendar is no date.
    expect(() => applyTell(INTAKE, { ...RIDE, date: "2027-13-01" }, TODAY)).toThrow("YYYY-MM-DD");
    expect(() => applyTell(INTAKE, { ...RIDE, date: "2027-02-30" }, TODAY)).toThrow("YYYY-MM-DD");
    expect(() => applyTell(INTAKE, { ...RIDE, distanceKm: -3 }, TODAY)).toThrow("more than zero");
    expect(() => applyTell(INTAKE, { kind: "weekly-hours", hours: 90 }, TODAY)).toThrow(TellError);
  });

  it("takes the hours a week and a note into the record", () => {
    const told = applyTell(applyTell(INTAKE, { kind: "weekly-hours", hours: 12.5 }, TODAY), { kind: "note", text: " long rides are on Sundays " }, TODAY);
    expect(maxWeeklyMinutesFromIntake(told)).toBe(750);
    expect((told["goals"] as { constraints: { text: string; provenance: string }[] }).constraints).toEqual([{ text: "long rides are on Sundays", provenance: "reported", reportedOn: TODAY }]);
  });

  it("takes a time limit away when they say they have none, and refuses when there is none to take", () => {
    const limited = applyTell(INTAKE, { kind: "weekly-hours", hours: 10 }, TODAY);
    expect(maxWeeklyMinutesFromIntake(limited)).toBe(600);
    const cleared = applyTell(limited, { kind: "clear-weekly-hours" }, TODAY);
    expect(maxWeeklyMinutesFromIntake(cleared)).toBeUndefined();
    expect(JSON.stringify(cleared)).not.toContain("maxWeeklyMinutes");
    expect(cleared["availability"]).toBeUndefined();
    expect(() => applyTell(INTAKE, { kind: "clear-weekly-hours" }, TODAY)).toThrow("no weekly time limit");
    expect(describeTell({ kind: "clear-weekly-hours" })).toContain("no limit");
    expect(parseTells(JSON.stringify({ changes: [{ kind: "clear-weekly-hours" }], unclear: [] }))).toEqual({ tells: [{ kind: "clear-weekly-hours" }], unclear: [], did: false });
  });
  it("takes the level of what the coach says an event asks that they want to be built towards, replaces it, takes it back, and refuses an event that is not there", () => {
    const withRide = applyTell(INTAKE, RIDE, TODAY);
    const least = applyTell(withRide, { kind: "build-to", date: "2027-07-09", level: "minimum" }, TODAY);
    expect(eventsFromIntake(least).map((event) => [event.date, event.buildTo])).toEqual([["2027-04-16", undefined], ["2027-07-09", "minimum"]]);
    expect(eventsFromIntake(applyTell(least, { kind: "build-to", date: "2027-07-09", level: "recommended" }, TODAY)).at(-1)!.buildTo).toBe("recommended");
    const cleared = applyTell(least, { kind: "build-to", date: "2027-07-09", level: "none" }, TODAY);
    expect(eventsFromIntake(cleared).at(-1)).not.toHaveProperty("buildTo");
    expect(JSON.stringify(cleared)).not.toContain("buildTo");
    expect(() => applyTell(withRide, { kind: "build-to", date: "2027-01-01", level: "minimum" }, TODAY)).toThrow("no event");
    expect(() => applyTell(withRide, { kind: "build-to", date: "2027-07-09", level: "most" as never }, TODAY)).toThrow(TellError);
    expect(describeTell({ kind: "build-to", date: "2027-07-09", level: "minimum" })).toContain("the least");
    // Moving the event to another date takes the level away with the old entry: it was chosen for that event.
    expect(eventsFromIntake(applyTell(least, { ...RIDE, date: "2027-07-10" }, TODAY)).at(-1)).not.toHaveProperty("buildTo");
  });

  it("is read from the athlete's words, and a level that is not one of the three is reported and not taken", () => {
    const reply = (change: unknown) => JSON.stringify({ changes: [change], unclear: [] });
    expect(parseTells(reply({ kind: "build-to", date: "2027-07-09", level: "minimum" }))).toEqual({ tells: [{ kind: "build-to", date: "2027-07-09", level: "minimum" }], unclear: [], did: false });
    const refused = parseTells(reply({ kind: "build-to", date: "2027-07-09", level: "most" }));
    expect("tells" in refused && refused.tells).toEqual([]);
    expect("unclear" in refused && refused.unclear[0]).toContain("a level to build towards");
  });
  it("changes the plan at every level when an event is added: how long it runs, the hours of the weeks, the first weeks and the long rides", () => {
    const before = skeletonOf(INTAKE);
    const after = skeletonOf(applyTell(INTAKE, RIDE, TODAY));
    const change = compareSkeletons(before, after);
    expect(change.lastDay).toEqual({ before: "2027-04-16", after: "2027-07-09" });
    expect(change.modalityPeaks["bike"]!.after).toBeGreaterThan(change.modalityPeaks["bike"]!.before * 2);
    expect(change.longestLongRide.before).toBe(0);
    expect(change.longestLongRide.after).toBeGreaterThanOrEqual(150);
    expect(change.changedWeeks).toBeGreaterThan(5);
    expect(change.firstWeeks).toHaveLength(4);
    expect(change.firstWeeks[0]!.weekStart).toBe("2026-11-30");
    expect(after.weeks.length).toBeGreaterThan(before.weeks.length);
  });

  it("changes nothing when what is told changes nothing, and warns when the week the athlete is in would change a lot", () => {
    const before = skeletonOf(INTAKE);
    expect(compareSkeletons(before, skeletonOf(applyTell(INTAKE, { kind: "note", text: "x" }, TODAY)))).toMatchObject({ changedWeeks: 0, firstWeekShare: 0 });
    expect(warningsOf({ ...compareSkeletons(before, before), firstWeekShare: 0 })).toEqual([]);
    expect(warningsOf({ ...compareSkeletons(before, before), firstWeekShare: -22 })).toEqual(["The first week changes by -22%."]);
  });
});
