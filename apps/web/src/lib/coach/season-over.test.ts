import { describe, expect, it } from "vitest";
import { headOf } from "./accepted-roadmap";
import { athleteSkeleton, roadmapFactsOf } from "./athlete-skeleton";
import { MODALITIES } from "./progression-eval";
import { noteWritable, seasonOver, weekAheadStart } from "./note-start";
import { consider, NO_EVENT, readReply, REDRAW_FAILED } from "./reply";
import type { CoachState } from "./coach-state";
import type { CoachResult } from "./provider";
import type { Ask } from "./week-run";
import { AS_OF, intake, intakeOf, raw, roadmap } from "./reply-fixtures";
import { WEEK_GONE_BY } from "./reply-text";
import { hasSwimProgression, type PhaseIntent } from "./roadmap-candidate";
import { syntheticExport } from "./synthetic-athlete";
import type { Tell } from "./tell";

/** The synthetic athlete's season ends on Sunday 6 June 2027, its last event: what is asked of the coach after that day is what these say. */
const LAST_EVENT = "2027-06-06";
const AFTER = "2027-07-04";
const after = syntheticExport({ asOf: AFTER });
const next: Tell = { kind: "add-event", name: "Ride", date: "2027-09-04", eventKind: "ride" };
const head = headOf(roadmap.roadmap);

describe("what the coach does once the last event is over", () => {
  it("builds the athlete's facts for the weeks after it, which have no event in them, and says so", () => {
    const over = athleteSkeleton(after, intake, { asOf: AFTER });
    expect(over.ended).toBe(true);
    expect(over.events.map((event) => event.date)).toEqual(["2027-04-16", LAST_EVENT]);
    expect(athleteSkeleton(raw, intake, { asOf: AS_OF }).ended).toBe(false);
    // An event added after it is an event ahead again.
    expect(athleteSkeleton(after, intakeOf([...(intake["goals"] as { events: Record<string, unknown>[] }).events, { name: "Ride", date: "2027-09-04", kind: "ride", provenance: "reported" }]), { asOf: AFTER }).ended).toBe(false);
  });

  it("is over from the day the weeks ahead start after the last event, and the week gone by is not what a change to the events waits for", () => {
    expect(weekAheadStart("2027-06-02")).toBe("2027-05-31");
    expect(seasonOver(head, "2027-06-02")).toBe(false);
    expect(seasonOver(head, LAST_EVENT)).toBe(true);
    expect(seasonOver(head, AFTER)).toBe(true);
    // Before the last event, a week that is over still has to be written first.
    expect(noteWritable(head, "2027-03-01")).toBe(true);
    expect(noteWritable(head, AFTER)).toBe(false);
  });

  it("takes a new event told after it, and needs the season drawn for it, in place of waiting for a note that cannot be written", () => {
    const considered = consider({ raw: after, intake, roadmap, tells: [next], today: AFTER });
    expect(considered).toMatchObject({ effect: "blocked", blocked: REDRAW_FAILED, redraw: true });
    expect(considered.blocked).not.toBe(WEEK_GONE_BY);
  });

  it("makes the season from the week the weeks ahead start to the new event when the coach draws it, with nothing of the weeks since the old one", () => {
    const built = athleteSkeleton(after, applyTold(), { asOf: AFTER });
    const facts = roadmapFactsOf(built);
    const swim = facts.swimming?.goalLongestSessionMetres ?? facts.swimming?.recentLongestSessionMetres ?? 0;
    const phases = built.skeleton.phases.map((phase): PhaseIntent => {
      const last = built.skeleton.weeks.filter((week) => week.phase === phase.index).at(-1)!;
      return {
        id: `n${phase.index}`, role: phase.kind, from: phase.startDate, until: phase.endDate, objective: `${phase.kind}`, basis: "assumed",
        targets: Object.fromEntries(MODALITIES.map((modality) => [modality, last.minutes[modality]])), ...(last.longRide !== undefined ? { longRide: last.longRide } : {}),
        ...(hasSwimProgression(facts) ? { longestSwimMetres: swim } : {}),
      };
    });
    const considered = consider({ raw: after, intake, roadmap, tells: [next], today: AFTER, redraw: { candidate: { id: "n", phases, assumptions: [], tradeoffs: [] }, because: { athleteSaid: "A ride in September." } } });
    expect(considered).toMatchObject({ effect: "revision", blocked: null });
    const now = headOf(considered.revised!.roadmap);
    expect(now.facts.start).toBe(weekAheadStart(AFTER));
    expect(now.skeleton.weeks[0]!.weekStart).toBe(weekAheadStart(AFTER));
    expect(now.skeleton.weeks.at(-1)!.weekStart).toBe("2027-08-30");
    expect(now.facts.events.map((event) => event.date)).toEqual(["2027-09-04"]);
  });

  it("says there is no event to plan towards when what is told leaves none, and does not fail", () => {
    const hours: Tell = { kind: "weekly-hours", hours: 6 };
    expect(consider({ raw: after, intake, roadmap, tells: [hours], today: AFTER })).toMatchObject({ effect: "blocked", blocked: NO_EVENT });
  });

  it("still keeps what is only a note, whatever day it is told", () => {
    const note: Tell = { kind: "note", text: "back to running on Sundays" };
    expect(consider({ raw: after, intake, roadmap, tells: [note], today: AFTER })).toMatchObject({ effect: "intake", blocked: null });
  });

  it("reads what the athlete writes to the coach, in place of failing, and takes the event they tell", async () => {
    const asking = (changes: Tell[]): Ask => async () => ({ text: JSON.stringify({ changes, unclear: [] }), inputTokens: 100, outputTokens: 20, costUsd: 0.01, requestId: null, manifest: {} as CoachResult["manifest"] });
    const state: CoachState = { intake, roadmap, shared: true };
    const said = { raw: after, state, said: "I'm riding 4 September", answering: null };
    expect(await readReply({ ...said, ask: asking([next]), askRedraw: asking([]) })).toMatchObject({ status: "read", considered: { taken: [next], blocked: expect.not.stringMatching(WEEK_GONE_BY) } });
    expect(await readReply({ ...said, ask: asking([{ kind: "note", text: "back to running on Sundays" }]) })).toMatchObject({ status: "read", considered: { effect: "intake" } });
  });
});

function applyTold() {
  const events = [...(intake["goals"] as { events: Record<string, unknown>[] }).events, { name: "Ride", date: "2027-09-04", kind: "ride", provenance: "reported" }];
  return intakeOf(events);
}
