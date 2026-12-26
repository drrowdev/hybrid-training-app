import { describe, expect, it } from "vitest";
import { eventsFromIntake, maxWeeklyMinutesFromIntake } from "./events";
import { coachRunChoice, externalProgramsFromIntake, intakeToLedger, isExternallyProgrammed, swimSessionGoalFromIntake } from "./intake";
import { buildSkeleton } from "./progression-skeleton";
import { MODALITIES } from "./progression-eval";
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
    const id = expect.stringMatching(/^ev-[0-9a-f]{12}$/);
    expect(eventsFromIntake(told)).toEqual([
      { id, date: "2027-04-16", name: "HYROX Open", kind: "hyrox", priority: "A" },
      { id, date: "2027-07-09", name: "300 km bike event", kind: "ride", priority: "A", distanceKm: 300, target: "complete the distance", minutes: 818, minutesBasis: "assumed" },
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

  it("records that nothing hurts or restricts them with the day, replaces an earlier report whole, and reads it from the interpreter as it is told", () => {
    const frozen = structuredClone(INTAKE);
    const told = applyTell(INTAKE, { kind: "no-restrictions" }, TODAY);
    expect(INTAKE).toEqual(frozen);
    expect(told["restrictions"]).toEqual({ none: true, provenance: "reported", reportedOn: TODAY });
    expect(intakeToLedger(told, TODAY).filter((entry) => entry.topic === "limitation_status").map((entry) => entry.data)).toEqual([{ restricted: false, reportedOn: TODAY }]);
    // Told again on a later day it is the later day, and the words an earlier report was kept with, which are of its day, do not stay beside it.
    const earlier = { ...told, restrictions: { none: true, basis: "confirmed repeatedly, most recently 2026-11-24", provenance: "reported", reportedOn: "2026-11-24" } };
    expect(applyTell(earlier, { kind: "no-restrictions" }, "2026-12-20")["restrictions"]).toEqual({ none: true, provenance: "reported", reportedOn: "2026-12-20" });
    expect(describeTell({ kind: "no-restrictions" })).toBe("no pain or restrictions");
    expect(parseTells(JSON.stringify({ changes: [{ kind: "no-restrictions" }], unclear: [] }))).toEqual({ tells: [{ kind: "no-restrictions" }], unclear: [], did: false });
  });

  it("remembers a longest complete swim-workout total as a goal, not continuous distance or a ceiling", () => {
    const goal: Tell = { kind: "swim-session-goal", metres: 2000, from: "the longest workout total" };
    const saved = applyTell(INTAKE, goal, TODAY);
    expect(swimSessionGoalFromIntake(saved)).toEqual({ metres: 2000, from: "the longest workout total", reportedOn: TODAY });
    expect(saved["swimming"]).toMatchObject({ longestSessionGoalMetres: { value: 2000, provenance: "reported", reportedOn: TODAY } });
    expect(describeTell(goal)).toContain("longest swim workout total");

    const cleared = applyTell({ ...saved, swimming: { pool: { value: "25 m", provenance: "reported" }, ...(saved["swimming"] as Record<string, unknown>) } }, { kind: "clear-swim-session-goal" }, TODAY);
    expect(swimSessionGoalFromIntake(cleared)).toBeNull();
    expect(cleared["swimming"]).toMatchObject({ pool: { value: "25 m" } });
    expect(() => applyTell(INTAKE, { kind: "clear-swim-session-goal" }, TODAY)).toThrow(TellError);
  });

  it.each([24, 50_001, 2000.5])("refuses %s metres as a longest-workout goal", (metres) => {
    expect(() => applyTell(INTAKE, { kind: "swim-session-goal", metres }, TODAY)).toThrow(TellError);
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

describe("the runs the athlete tells the coach that someone else sets", () => {
  const day = (offset: number) => new Date(Date.parse(`${TODAY}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
  const run = (date: string, text = "5 km easy") => ({ date, text });
  const told = (runs: { date: string; text: string }[], intake: Record<string, unknown> = INTAKE) => applyTell(intake, { kind: "runs", runs }, TODAY);

  it("moves only the named run, including a second move, not another workout with the same text", () => {
    const before = told([run(day(1)), run(day(2))]);
    const move = (date: string, movedFrom: string, state: Record<string, unknown>) => applyTell(state, { kind: "runs", runs: [{ ...run(date), movedFrom }] }, TODAY);
    const moved = move(day(5), day(3), move(day(3), day(1), before));
    expect(moved["toldRuns"]).toEqual([{ ...run(day(2)), provenance: "reported" }, { ...run(day(5)), movedFrom: day(1), provenance: "reported" }]);
    expect(() => move(day(5), day(5), before)).toThrow();
  });

  it("keeps each run on its day, oldest first, as the athlete reported it, and nothing else of the record changes", () => {
    const frozen = structuredClone(INTAKE);
    const result = told([run(day(4), "9 km conversational"), run(day(1), " 2 km, 6 \u00d7 400 m, 2 km ")]);
    expect(INTAKE).toEqual(frozen);
    expect(result["toldRuns"]).toEqual([{ date: day(1), text: "2 km, 6 \u00d7 400 m, 2 km", provenance: "reported" }, { date: day(4), text: "9 km conversational", provenance: "reported" }]);
    expect({ ...result, toldRuns: undefined }).toEqual({ ...INTAKE, toldRuns: undefined });
  });

  it("takes 14 runs and refuses none, and 15", () => {
    const days = (count: number) => Array.from({ length: count }, (_, i) => run(day(i)));
    expect(told(days(14))["toldRuns"]).toHaveLength(14);
    expect(told(days(1))["toldRuns"]).toHaveLength(1);
    expect(() => told(days(15))).toThrow(TellError);
    expect(() => told([])).toThrow(TellError);
  });

  it("takes the days from a week back to three weeks ahead, and refuses the day before and the day after", () => {
    expect(told([run(day(-7))])["toldRuns"]).toHaveLength(1);
    expect(told([run(day(21))])["toldRuns"]).toHaveLength(1);
    expect(() => told([run(day(-8))])).toThrow(TellError);
    expect(() => told([run(day(22))])).toThrow(TellError);
  });

  it.each(["2026-02-30", "2026-12-32", "2026-11-31", "Wednesday", "12/2/2026", ""])("refuses %j as a day", (date) => {
    expect(() => told([run(date)])).toThrow(TellError);
  });

  it("takes a text of 1 to 160 characters after it is trimmed, and refuses an empty one and a longer one", () => {
    expect(told([run(day(1), "x")])["toldRuns"]).toEqual([expect.objectContaining({ text: "x" })]);
    expect(told([run(day(1), `  ${"x".repeat(160)}  `)])["toldRuns"]).toEqual([expect.objectContaining({ text: "x".repeat(160) })]);
    expect(() => told([run(day(1), "x".repeat(161))])).toThrow(TellError);
    expect(() => told([run(day(1), `${"x".repeat(160)}  y`)])).toThrow(TellError);
    expect(() => told([run(day(1), "")])).toThrow(TellError);
    expect(() => told([run(day(1), "   ")])).toThrow(TellError);
  });

  it("refuses all of it when one run is not one it can take, and keeps nothing", () => {
    expect(() => told([run(day(1)), run(day(40))])).toThrow(TellError);
  });

  it("replaces what was told for a day, in the record and in the same telling", () => {
    const first = told([run(day(1), "old"), run(day(2), "kept")]);
    const again = told([run(day(1), "new")], first);
    expect(again["toldRuns"]).toEqual([expect.objectContaining({ date: day(1), text: "new" }), expect.objectContaining({ date: day(2), text: "kept" })]);
    expect(told([run(day(1), "first"), run(day(1), "second")])["toldRuns"]).toEqual([expect.objectContaining({ date: day(1), text: "second" })]);
    expect(told([run(day(1), "same")], told([run(day(1), "same")]))["toldRuns"]).toEqual(told([run(day(1), "same")])["toldRuns"]);
  });

  it("drops what was told for a day more than 21 days back when runs are told again, and keeps the 21st", () => {
    const old = { ...INTAKE, toldRuns: [{ date: day(-22), text: "gone", provenance: "reported" }, { date: day(-21), text: "kept", provenance: "reported" }] };
    expect((told([run(day(1))], old)["toldRuns"] as { text: string }[]).map((entry) => entry.text)).toEqual(["kept", "5 km easy"]);
    // What was stored in a shape that is not a run is not carried over.
    expect((told([run(day(1))], { ...INTAKE, toldRuns: [{ date: "soon", text: "x" }, 5, { date: day(2) }] })["toldRuns"] as unknown[]).length).toBe(1);
  });

  it("is read back from a kept change as the interpreter reads one, and says what it holds", () => {
    const tell: Tell = { kind: "runs", runs: [run(day(1), "2 km easy")] };
    expect(parseTells(JSON.stringify({ changes: [tell] }))).toEqual({ tells: [tell], unclear: [], did: false });
    expect(describeTell(tell)).toContain(`${day(1)} 2 km easy`);
  });
});

describe("modalities the athlete assigns elsewhere", () => {
  it("DC-K4: restores preferred runs rather than a temporary provider's different days", () => {
    const days = [{ day: "Wed", kind: "quality" }, { day: "Fri", kind: "long" }] as const;
    const own = applyTell(INTAKE, { kind: "run-schedule", days: [...days] }, TODAY);
    const outside = applyTell(own, { kind: "external-program", modality: "run", days: ["Tue", "Sun"] }, TODAY);
    expect(coachRunChoice(outside, TODAY)).toBeUndefined();
    const back = applyTell(outside, { kind: "clear-external-program", modality: "run" }, "2026-12-01");
    expect(coachRunChoice(back, "2026-12-01")).toMatchObject({ preferredDays: days, reportedOn: "2026-12-01" });
  });

  it.each(MODALITIES)("keeps %s outside the Coach until the athlete assigns it back", (modality) => {
    const assigned = applyTell(INTAKE, { kind: "external-program", modality }, TODAY);
    expect(isExternallyProgrammed(assigned, modality)).toBe(true);
    expect(externalProgramsFromIntake(assigned)).toContainEqual({ modality });
    expect(intakeToLedger(assigned, TODAY).filter((entry) => entry.topic === "program_ownership")).toMatchObject([
      { data: { modality: expect.any(String) } },
    ]);

    const returned = applyTell(assigned, { kind: "clear-external-program", modality }, TODAY);
    expect(isExternallyProgrammed(returned, modality)).toBe(false);
    expect(externalProgramsFromIntake(returned)).not.toContainEqual(expect.objectContaining({ modality }));
  });

  it("keeps the source, days and stated volume as reported facts without requiring them for ownership", () => {
    const assigned = applyTell(INTAKE, { kind: "external-program", modality: "swim", source: "Another planner", days: ["Tue", "Fri"], minutesPerWeek: 120 }, TODAY);
    expect(externalProgramsFromIntake(assigned)).toEqual([{ modality: "swim", source: "Another planner", days: ["Tue", "Fri"], minutesPerWeek: 120 }]);
    expect(() => applyTell(INTAKE, { kind: "clear-external-program", modality: "swim" }, TODAY)).toThrow(TellError);
  });

  it("keeps the existing externally programmed run setting as ownership", () => {
    const legacy = { ...INTAKE, runSchedule: { source: "Another planner", days: [{ day: "Wed" }], provenance: "reported" } };
    expect(isExternallyProgrammed(legacy, "run")).toBe(true);
    expect(externalProgramsFromIntake(legacy)).toContainEqual({ modality: "run", source: "Another planner", days: ["Wed"] });
  });
});