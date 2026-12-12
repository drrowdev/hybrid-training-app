import { describe, expect, it } from "vitest";
import { derivedEventId, eventIdOf, eventsFromIntake } from "./events";
import { applyTell, describeTell, TellError, type Tell } from "./tell";

type Row = Record<string, unknown>;
const TODAY = "2026-12-05";
const RACE: Row = { name: "HYROX Open", date: "2027-04-16", kind: "hyrox", priority: "A", provenance: "reported", reportedOn: "2026-11-01", buildTo: "recommended", buildToOn: "2026-11-30", distanceKm: 8, target: "finish" };
const HALF: Row = { name: "Half marathon", date: "2027-06-06", kind: "general", priority: "B", provenance: "reported" };
const GOAL: Row = { name: "Triathlon fitness", date: "2027-03-14", kind: "triathlon", triDistance: "half", goal: true, from: "2026-12-21", priority: "A", provenance: "reported", buildTo: "minimum", buildToOn: "2026-12-01" };
const intakeOf = (...events: Row[]): Row => ({ goals: { main: "keep fit", events, constraints: [{ text: "No training before 7", provenance: "reported" }] } });
const LEGACY = intakeOf(RACE, HALF);
const withGoal = intakeOf(RACE, GOAL);
const entries = (intake: Row): Row[] => (intake["goals"] as { events: Row[] }).events;
const entryOn = (intake: Row, date: string): Row => entries(intake).find((entry) => entry["date"] === date)!;
const tell = (intake: Row, ...tells: Tell[]): Row => tells.reduce((now, one) => applyTell(now, one, TODAY), intake);
const change = (over: Partial<Extract<Tell, { kind: "change-event" }>> & { date: string }): Tell => ({ kind: "change-event", ...over });

describe("an event's id", () => {
  it("is the same on every read, and is the one a later write stores, so it never changes when events are first written", () => {
    const read = eventsFromIntake(LEGACY).map((event) => event.id);
    expect(read).toEqual(eventsFromIntake(structuredClone(LEGACY)).map((event) => event.id));
    expect(read).toEqual([derivedEventId({ date: "2027-04-16", name: "HYROX Open" }), derivedEventId({ date: "2027-06-06", name: "Half marathon" })]);
    const written = tell(LEGACY, { kind: "build-to", date: "2027-06-06", level: "minimum" });
    expect(entries(written).map((entry) => entry["id"])).toEqual(read);
    expect(eventsFromIntake(written).map((event) => event.id)).toEqual(read);
  });

  it("is stored on every legacy entry by any write to the events and by no other, and a second write changes none", () => {
    for (const write of [{ kind: "remove-event", date: "2027-06-06" }, { kind: "build-to", date: "2027-04-16", level: "none" }, change({ date: "2027-06-06", name: "Half" })] as Tell[]) {
      const written = tell(LEGACY, write);
      for (const entry of entries(written)) expect(entry["id"], write.kind).toMatch(/^ev-[0-9a-f]{12}$/);
      const again = tell(written, { kind: "add-event", name: "Fun ride", date: "2027-09-04", eventKind: "ride", priority: "C" });
      for (const entry of entries(written)) expect(entryOn(again, entry["date"] as string)["id"], write.kind).toBe(entry["id"]);
    }
    expect(entries(tell(LEGACY, { kind: "weekly-hours", hours: 10 })).every((entry) => entry["id"] === undefined)).toBe(true);
    expect(entries(tell(LEGACY, { kind: "note", text: "Long runs on Sundays" })).every((entry) => entry["id"] === undefined)).toBe(true);
  });

  it("is the one stored when there is one, whatever the day and name now are", () => {
    expect(eventIdOf({ id: "ev-abc", date: "2027-04-16", name: "Other" })).toBe("ev-abc");
    expect(eventIdOf({ id: "", date: "2027-04-16", name: "Other" })).toBe(derivedEventId({ date: "2027-04-16", name: "Other" }));
    expect(eventIdOf({ date: "2027-04-16" })).toBe(derivedEventId({ date: "2027-04-16", name: "" }));
  });

  it("is given to a new event from what they told, the same each time and different for a different name, day or day they said it", () => {
    const add: Tell = { kind: "add-event", name: "Gravel ride", date: "2027-09-04", eventKind: "ride", priority: "B" };
    const id = (intake: Row, today = TODAY, one: Tell = add) => entryOn(applyTell(intake, one, today), (one as { date: string }).date)["id"];
    expect(id(LEGACY)).toMatch(/^ev-[0-9a-f]{12}$/);
    expect(id(LEGACY)).toBe(id(structuredClone(LEGACY)));
    expect(id(LEGACY)).not.toBe(id(LEGACY, TODAY, { ...add, name: "Gravel race" }));
    expect(id(LEGACY)).not.toBe(id(LEGACY, TODAY, { ...add, date: "2027-09-05" }));
    expect(id(LEGACY)).not.toBe(id(LEGACY, "2026-12-06"));
    expect(entries(tell(LEGACY, add)).map((entry) => entry["id"])).not.toContain(undefined);
  });
});

describe("an event told on a day that already has one (DC-K4: what they chose for an event is theirs until they say otherwise)", () => {
  const raceAgain: Tell = { kind: "add-event", name: "HYROX Open Elite", date: "2027-04-16", eventKind: "hyrox", priority: "B" };

  it("is the same event when both are races: it keeps its id and the level chosen for it, and takes the new name", () => {
    const before = entryOn(tell(LEGACY, { kind: "build-to", date: "2027-04-16", level: "recommended" }), "2027-04-16");
    const after = entryOn(tell(LEGACY, raceAgain), "2027-04-16");
    expect(after).toMatchObject({ id: before["id"], name: "HYROX Open Elite", priority: "B", buildTo: "recommended", buildToOn: "2026-11-30" });
    // What the new words say replaces the rest.
    expect(after).not.toHaveProperty("distanceKm");
    expect(after).not.toHaveProperty("target");
  });

  it("is the same event when both are goals: it keeps its id, its level and its start when the words give none, and takes the start the words give", () => {
    const goal: Tell = { kind: "add-event", name: "Triathlon fitness", date: "2027-03-14", eventKind: "triathlon", triathlon: { distance: "half" }, goal: true };
    const kept = entryOn(tell(withGoal, goal), "2027-03-14");
    expect(kept).toMatchObject({ id: entryOn(tell(withGoal, { kind: "build-to", date: "2027-03-14", level: "minimum" }), "2027-03-14")["id"], from: "2026-12-21", buildTo: "minimum", buildToOn: "2026-12-01", goal: true });
    expect(entryOn(tell(withGoal, { ...goal, from: "2027-01-04" }), "2027-03-14")).toMatchObject({ from: "2027-01-04", buildTo: "minimum" });
  });

  it("is a new event when one is a goal and the other a race: a new id, and nothing of the level or the start carried", () => {
    const wasGoal = entryOn(tell(withGoal, { kind: "build-to", date: "2027-03-14", level: "minimum" }), "2027-03-14");
    const race = entryOn(tell(withGoal, { kind: "add-event", name: "Triathlon fitness", date: "2027-03-14", eventKind: "triathlon", triathlon: { distance: "half" } }), "2027-03-14");
    expect(race["id"]).not.toBe(wasGoal["id"]);
    expect(race).not.toHaveProperty("buildTo");
    expect(race).not.toHaveProperty("from");
    expect(race).not.toHaveProperty("goal");

    const goalOverRace = entryOn(tell(LEGACY, { kind: "add-event", name: "HYROX Open", date: "2027-04-16", goal: true }), "2027-04-16");
    expect(goalOverRace["id"]).not.toBe(entryOn(tell(LEGACY, { kind: "build-to", date: "2027-04-16", level: "recommended" }), "2027-04-16")["id"]);
    expect(goalOverRace).not.toHaveProperty("buildTo");
  });

  it("is a new id even when the words, the day and the day they were told are the same as those of the event it replaces", () => {
    const asGoal: Tell = { kind: "add-event", name: "Ready", date: "2027-02-01", goal: true };
    const goal = entryOn(tell(LEGACY, asGoal), "2027-02-01");
    const race = entryOn(tell(LEGACY, asGoal, { ...asGoal, goal: undefined }), "2027-02-01");
    expect(race["id"]).not.toBe(goal["id"]);
  });
});

describe("an event changed where it stands (DC-K4: the athlete says what changes, in the open)", () => {
  const idOn = (intake: Row, date: string) => entryOn(tell(intake, { kind: "build-to", date, level: "recommended" }), date)["id"];

  it("moves a race to another day and keeps everything else about it, its id and the level chosen for it included", () => {
    const moved = tell(LEGACY, change({ date: "2027-04-16", to: "2027-04-23" }));
    expect(entries(moved).map((entry) => entry["date"])).toEqual(["2027-04-23", "2027-06-06"]);
    expect(entryOn(moved, "2027-04-23")).toEqual({ ...RACE, id: idOn(LEGACY, "2027-04-16"), date: "2027-04-23" });
    expect(eventsFromIntake(moved)[0]).toMatchObject({ id: idOn(LEGACY, "2027-04-16"), date: "2027-04-23", name: "HYROX Open", buildTo: "recommended" });
  });

  it("puts the events in date order when one moves past another", () => {
    const moved = tell(LEGACY, change({ date: "2027-04-16", to: "2027-07-10" }));
    expect(entries(moved).map((entry) => entry["name"])).toEqual(["Half marathon", "HYROX Open"]);
  });

  it("moves a goal and keeps that it is a goal, its start, the course of its triathlon and its level", () => {
    const moved = tell(withGoal, change({ date: "2027-03-14", to: "2027-03-21" }));
    expect(entryOn(moved, "2027-03-21")).toMatchObject({ id: idOn(withGoal, "2027-03-14"), goal: true, from: "2026-12-21", triDistance: "half", buildTo: "minimum", buildToOn: "2026-12-01", kind: "triathlon" });
    const goalOf = (intake: Row) => eventsFromIntake(intake).find((event) => event.goal)!;
    const [before, after] = [goalOf(withGoal), goalOf(moved)];
    expect(after).toEqual({ ...before, date: "2027-03-21" });
    expect(after.triathlon).toMatchObject({ distance: "half", swimM: 1900 });
  });

  it("renames an event and nothing else about it", () => {
    const renamed = tell(LEGACY, change({ date: "2027-04-16", name: "  HYROX Singles  " }));
    expect(entryOn(renamed, "2027-04-16")).toEqual({ ...RACE, id: idOn(LEGACY, "2027-04-16"), name: "HYROX Singles" });
  });

  it("changes the priority of a race, to C as well, and of a goal, but not to C", () => {
    expect(entryOn(tell(LEGACY, change({ date: "2027-06-06", priority: "A" })), "2027-06-06")).toMatchObject({ priority: "A", name: "Half marathon" });
    expect(entryOn(tell(LEGACY, change({ date: "2027-06-06", priority: "C" })), "2027-06-06")["priority"]).toBe("C");
    expect(entryOn(tell(withGoal, change({ date: "2027-03-14", priority: "B" })), "2027-03-14")).toMatchObject({ priority: "B", goal: true });
    expect(() => tell(withGoal, change({ date: "2027-03-14", priority: "C" }))).toThrow("A or B");
  });

  it("changes a name, a day and a priority together, in one event", () => {
    const changed = tell(LEGACY, change({ date: "2027-04-16", name: "Singles", to: "2027-04-23", priority: "B" }));
    expect(entryOn(changed, "2027-04-23")).toMatchObject({ id: idOn(LEGACY, "2027-04-16"), name: "Singles", priority: "B", buildTo: "recommended" });
  });

  it("changes only what it is told to: each field alone leaves the other two as they were", () => {
    const [name, date, priority] = [RACE["name"], RACE["date"], RACE["priority"]];
    expect(entryOn(tell(LEGACY, change({ date: "2027-04-16", to: "2027-04-23" })), "2027-04-23")).toMatchObject({ name, priority });
    expect(entryOn(tell(LEGACY, change({ date: "2027-04-16", name: "Singles" })), "2027-04-16")).toMatchObject({ date, priority });
    expect(entryOn(tell(LEGACY, change({ date: "2027-04-16", priority: "B" })), "2027-04-16")).toMatchObject({ name, date });
  });

  it("can be told the day it is already on, and then changes nothing about the day", () => {
    expect(entries(tell(LEGACY, change({ date: "2027-04-16", to: "2027-04-16", name: "Singles" })))).toMatchObject([{ date: "2027-04-16", name: "Singles" }, { date: "2027-06-06" }]);
  });

  it("is refused, with a sentence, for an event that is not there, nothing to change, an empty or long name, a day that is not one or has passed, a day that has an event, a priority that is none, and a goal that would be ready by its start", () => {
    const refused = (one: Tell, intake: Row = LEGACY) => { try { applyTell(intake, one, TODAY); } catch (error) { if (error instanceof TellError) return error.message; throw error; } return null; };
    expect(refused(change({ date: "2027-01-01", name: "X" }))).toContain("no event on 2027-01-01");
    expect(refused(change({ date: "2027-04-16" }))).toContain("Say what changes");
    expect(refused(change({ date: "2027-04-16", name: "   " }))).toContain("needs a name");
    expect(refused(change({ date: "2027-04-16", name: "x".repeat(81) }))).toContain("at most 80");
    expect(refused(change({ date: "2027-04-16", name: "x".repeat(80) }))).toBeNull();
    expect(refused(change({ date: "2027-04-16", to: "April 23" }))).toContain("YYYY-MM-DD");
    expect(refused(change({ date: "2027-04-16", to: "2027-02-30" }))).toContain("YYYY-MM-DD");
    expect(refused(change({ date: "2027-04-16", to: "2026-12-04" }))).toContain("has passed");
    expect(refused(change({ date: "2027-04-16", to: TODAY }))).toBeNull();
    expect(refused(change({ date: "2027-04-16", to: "2027-06-06" }))).toContain("already an event on 2027-06-06");
    expect(refused(change({ date: "2027-04-16", priority: "D" as never }))).toContain("A, B, C");
    // A goal is ready by a day after the one it starts on.
    expect(refused(change({ date: "2027-03-14", to: "2026-12-20" }), withGoal)).toContain("2026-12-21");
    expect(refused(change({ date: "2027-03-14", to: "2026-12-21" }), withGoal)).toContain("2026-12-21");
    expect(refused(change({ date: "2027-03-14", to: "2026-12-22" }), withGoal)).toBeNull();
    // The same day is no obstacle to a race, which has no start.
    expect(refused(change({ date: "2027-04-16", to: "2026-12-21" }), withGoal)).toBeNull();
  });

  it("leaves the intake it was given as it was, and records nothing for an event that is refused", () => {
    const frozen = structuredClone(LEGACY);
    expect(() => tell(LEGACY, change({ date: "2027-04-16", to: "2027-06-06" }))).toThrow(TellError);
    tell(LEGACY, change({ date: "2027-04-16", to: "2027-04-23" }));
    expect(LEGACY).toEqual(frozen);
    expect(describeTell(change({ date: "2027-04-16", name: "Singles", to: "2027-04-23", priority: "B" }))).toBe("the event on 2027-04-16 is called Singles moves to 2027-04-23, priority B");
  });
});

describe("a note, told or taken away in other words", () => {
  const notes = (intake: Row) => (intake["goals"] as { constraints?: { text: string }[] }).constraints?.map((note) => note.text);

  it("is taken away by the same words with other spacing or capitals, and by no other", () => {
    expect(notes(tell(LEGACY, { kind: "clear-note", text: "  no   training before 7 " }))).toBeUndefined();
    expect(notes(tell(LEGACY, { kind: "clear-note", text: "NO TRAINING\tBEFORE 7" }))).toBeUndefined();
    expect(() => tell(LEGACY, { kind: "clear-note", text: "no training before 8" })).toThrow("isn't there");
    expect(() => tell(LEGACY, { kind: "clear-note", text: "notraining before 7" })).toThrow("isn't there");
  });

  it("is the same note when it is told again in other spacing or capitals, and another note when its words differ", () => {
    expect(notes(tell(LEGACY, { kind: "note", text: "no training   before 7" }))).toEqual(["No training before 7"]);
    expect(notes(tell(LEGACY, { kind: "note", text: "NO TRAINING BEFORE 7" }))).toEqual(["No training before 7"]);
    expect(notes(tell(LEGACY, { kind: "note", text: "no training before 6" }))).toEqual(["No training before 7", "no training before 6"]);
  });
});
