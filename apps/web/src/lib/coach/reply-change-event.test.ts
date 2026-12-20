import { describe, expect, it, vi } from "vitest";
import { headOf } from "./accepted-roadmap";
import type { CoachState } from "./coach-state";
import { eventIdOf } from "./events";
import type { CoachResult } from "./provider";
import { applyReply, consider, readReply } from "./reply";
import { AS_OF, events, hyroxRedraw, intakeOf, moveHyrox, raw, REASON, roadmapFor } from "./reply-fixtures";
import { readingLines } from "./reply-view";
import type { EventDose } from "./roadmap-candidate";
import type { Tell } from "./tell";
import type { Ask } from "./week-run";

const SAID = "The HYROX is a week later";
const day = (ymd: string) => `d:${ymd.slice(5)}`;
const result = (text: string, costUsd = 0.01): CoachResult => ({ text, inputTokens: 100, outputTokens: 20, costUsd, requestId: null, manifest: {} as CoachResult["manifest"] });
const asking = (text: string) => vi.fn<Ask>(async () => result(text));
const reading = (changes: unknown[]) => JSON.stringify({ changes, unclear: [] });

// The athlete has chosen a level to be built towards for the first event, and the coach has said what it asks.
const chosen = intakeOf([{ ...events[0]!, buildTo: "recommended", buildToOn: "2027-01-10" }, events[1]!]);
const dose = (event: string, why: string): EventDose => ({ event, modality: "hyrox", minimum: { longestSessionMinutes: 60 }, recommended: { longestSessionMinutes: 90 }, basis: "assumed", why });
const held = (): CoachState => {
  const roadmap = roadmapFor(chosen);
  headOf(roadmap.roadmap).doses = [dose("2027-04-16", "What the HYROX asks."), dose("2027-06-06", "What the half marathon asks.")];
  return { intake: chosen, roadmap, shared: true };
};
const move: Tell = { kind: "change-event", date: "2027-04-16", to: "2027-04-23" };
const read = (over: Partial<Parameters<typeof readReply>[0]> = {}) => readReply({ raw, state: held(), said: SAID, answering: null, ask: asking(reading([move])), askRedraw: asking(hyroxRedraw()), ...over });
const drawn = async (over: Partial<Parameters<typeof readReply>[0]> = {}) => {
  const outcome = await read(over);
  if (outcome.status !== "read" || !outcome.redraw) throw new Error(`not drawn: ${JSON.stringify(outcome)}`);
  return { ...outcome, redraw: outcome.redraw };
};
const levels = (state: ReturnType<typeof headOf>) => state.facts.events.map((event) => [event.date, event.buildTo]);

describe("a reply that moves an event where it stands (DC-K4: what they chose for it stays theirs)", () => {
  it("is read, drawn again by the coach and applied with the event's own level, id and doses, and what the athlete said is what the season is kept with", async () => {
    const { considered, redraw } = await drawn();
    expect(considered).toMatchObject({ effect: "revision", blocked: null, refused: [], taken: [{ kind: "change-event", date: "2027-04-16", to: "2027-04-23", label: "HYROX Open" }] });
    const now = headOf(considered.revised!.roadmap);
    expect(levels(now)).toEqual([["2027-04-23", "recommended"], ["2027-06-06", undefined]]);
    expect(now.facts.events[0]!.id).toBe(eventIdOf({ date: "2027-04-16", name: "HYROX Open" }));
    expect(now.because).toEqual({ athleteSaid: SAID });
    // The doses the coach gave for it go with it to its new day, and the other event's are as they were.
    expect(now.doses!.map((entry) => [entry.event, entry.why, entry.eventId])).toEqual([["2027-04-23", "What the HYROX asks.", now.facts.events[0]!.id], ["2027-06-06", "What the half marathon asks.", now.facts.events[1]!.id]]);
    // What the intake keeps of the event is the event itself, on its new day.
    const [entry] = (considered.told["goals"] as { events: Record<string, unknown>[] }).events;
    expect(entry).toMatchObject({ id: now.facts.events[0]!.id, name: "HYROX Open", date: "2027-04-23", buildTo: "recommended", buildToOn: "2027-01-10" });

    const applied = applyReply({ raw, state: held(), tells: considered.taken, basis: considered.basis, redraw });
    expect(applied.status).toBe("ready");
    expect(applied.status === "ready" && headOf(applied.considered.revised!.roadmap)).toEqual(now);
  });

  it("loses the level chosen for the event, and what the coach said it asks, when the same move is told as taking it away and putting one on the new day", async () => {
    const outcome = await read({ ask: asking(reading(moveHyrox)) });
    if (outcome.status !== "read" || !outcome.redraw) throw new Error("not drawn");
    const now = headOf(outcome.considered.revised!.roadmap);
    expect(levels(now)).toEqual([["2027-04-23", undefined], ["2027-06-06", undefined]]);
    expect(now.doses!.map((entry) => entry.event)).toEqual(["2027-06-06"]);
  });

  it("is said on the card as a move of the event by the name the athlete's record holds for it, never one the words came with", async () => {
    const { considered } = await drawn({ ask: asking(reading([{ ...move, label: "Something else", name: undefined }])) });
    const lines = readingLines(considered, [], day);
    expect(lines.filter((line) => line.tone !== "warn").map((line) => line.text)).toEqual(["Move HYROX Open from d:04-16 to d:04-23", REASON, expect.stringMatching(/^\d+ weeks change, through d:\d\d-\d\d\.$/)]);
    expect(headOf(considered.revised!.roadmap).warnings).toEqual(expect.arrayContaining([
      expect.stringMatching(/2027-05-03.*290 min.*16%/),
      expect.stringMatching(/2027-05-03.*95 min.*19%/),
    ]));
    expect(lines.filter((line) => line.tone === "warn")).toEqual([]);
    expect(considered.taken).toEqual([{ kind: "change-event", date: "2027-04-16", to: "2027-04-23", label: "HYROX Open" }]);
  });

  it("is applied only while what it was worked out from is as it was: stale once what they had told the coach has changed, and not otherwise", async () => {
    const { considered, redraw } = await drawn();
    const apply = (state: CoachState) => applyReply({ raw, state, tells: considered.taken, basis: considered.basis, redraw }).status;
    expect(apply(held())).toBe("ready");
    const told = held();
    expect(apply({ ...told, intake: { ...told.intake, availability: { maxWeeklyMinutes: 900 } } })).toBe("stale");
    // A change of the name is a change of what they had told the coach too.
    expect(apply({ ...told, intake: { goals: { ...(told.intake["goals"] as object), events: [{ ...events[0]!, name: "Renamed", buildTo: "recommended", buildToOn: "2027-01-10" }, events[1]!] } } })).toBe("stale");
  });

  it("is refused, with the event named, when the day it moves to has an event, and nothing of it is applied", () => {
    const state = held();
    const refused = consider({ raw, intake: state.intake, roadmap: state.roadmap!, tells: [{ ...move, to: "2027-06-06" }], today: AS_OF });
    expect(refused).toMatchObject({ effect: "none", taken: [], refused: [{ tell: { kind: "change-event", label: "HYROX Open" }, reason: expect.stringContaining("already an event on 2027-06-06") }] });
    expect(readingLines(refused, [], day).map((line) => line.text)).toEqual(["Move HYROX Open from d:04-16 to d:06-06: There is already an event on d:06-06."]);
  });

  it("is named for each change as the record held the event before it: a move and then a rename of the same event, and an event with no name by its day", () => {
    const state = held();
    const nameless = intakeOf([{ date: "2027-04-16", kind: "hyrox", provenance: "reported" }, events[1]!]);
    const considered = consider({ raw, intake: state.intake, roadmap: state.roadmap!, tells: [move, { kind: "change-event", date: "2027-04-23", name: "Singles" }], today: AS_OF });
    expect(considered.taken.map((tell) => tell.kind === "change-event" && tell.label)).toEqual(["HYROX Open", "HYROX Open"]);
    const unnamed = consider({ raw, intake: nameless, roadmap: roadmapFor(nameless), tells: [{ kind: "change-event", date: "2027-04-16", priority: "B" }], today: AS_OF });
    expect(unnamed.taken[0]).not.toHaveProperty("label");
    expect(readingLines(unnamed, [], day)[0]!.text).toBe("The event on d:04-16: priority B");
  });

  it("is a revision of the season with the same weeks and no season drawn, when it changes the name and nothing the weeks are for: the season then names the event as the athlete does", () => {
    const state = held();
    const before = headOf(state.roadmap!.roadmap);
    const considered = consider({ raw, intake: state.intake, roadmap: state.roadmap!, tells: [{ kind: "change-event", date: "2027-04-16", name: "HYROX Singles" }], today: AS_OF });
    expect(considered).toMatchObject({ effect: "revision", redraw: false, blocked: null, ahead: [], taken: [{ label: "HYROX Open", name: "HYROX Singles" }] });
    expect((considered.told["goals"] as { events: { name: string; buildTo: string }[] }).events[0]).toMatchObject({ name: "HYROX Singles", buildTo: "recommended" });
    expect(readingLines(considered, [], day)[0]!.text).toBe("Rename HYROX Open to HYROX Singles");
    const after = headOf(considered.revised!.roadmap);
    expect(after.id).not.toBe(before.id);
    expect(after.facts.events.map((event) => [event.date, event.name])).toEqual([["2027-04-16", "HYROX Singles"], ["2027-06-06", before.facts.events[1]!.name]]);
    expect(JSON.stringify(after.skeleton.weeks)).toBe(JSON.stringify(before.skeleton.weeks));
    expect(after.doses).toEqual(before.doses);
    expect(levels(after)).toEqual(levels(before));
  });
});
