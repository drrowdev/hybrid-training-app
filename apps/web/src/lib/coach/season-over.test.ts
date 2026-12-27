import { describe, expect, it, vi } from "vitest";
import { headOf } from "./accepted-roadmap";
import { athleteSkeleton, roadmapFactsOf } from "./athlete-skeleton";
import { MODALITIES } from "./progression-eval";
import { noteWritable, seasonOver, weekAheadStart } from "./note-start";
import { applyReply, consider, NO_EVENT, readChanges, readReply, REDRAW_FAILED } from "./reply";
import { previewRecordOf } from "./reply-view";
import { writeWeekNote, type Ask } from "./week-run";
import { noteViewOf } from "./page-model";
import type { CoachState } from "./coach-state";
import type { CoachResult } from "./provider";
import { AS_OF, intake, intakeOf, raw, roadmap, roadmapFor } from "./reply-fixtures";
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
  it.each(["earlier", "keep", "unreadable"])("DC-K4: a fragile build gets one optional comparison, not an automatic increase (%s)", async (choice) => {
    const told = intakeOf([{ name: "Keep running", date: LAST_EVENT, kind: "run", goal: true, horizon: true, provenance: "reported" }]);
    const state = { intake: told, roadmap: roadmapFor(told), shared: true };
    const initial = [50, 55, 60, 65, 70, 75, 85, 160, 40];
    const earlier = [60, 65, 70, 80, 35, 25, 125, 160, 40];
    expect(earlier.reduce((sum, minutes) => sum + minutes)).toBe(initial.reduce((sum, minutes) => sum + minutes));
    const askRedraw = vi.fn<Ask>(async ({ prepared, stage }) => {
      const correction = stage === "correction";
      const reply = correction && choice === "keep" ? { phases: [], tradeoffs: ["Keep the limited riding time to protect the run."] } : {
        phases: [{ id: "p", from: "2027-07-05", until: "2027-09-04", role: "build", basis: "assumed",
          objective: "Build endurance.", targets: { bike: correction ? earlier : initial, run: 60 }, longestSwimMetres: 1000 }],
        tradeoffs: [correction ? "Start earlier while maintaining running." : "Prioritize the final ride."],
      };
      return { text: correction && choice === "unreadable" ? "not JSON" : JSON.stringify(reply),
        inputTokens: 1, outputTokens: 1, costUsd: 0, requestId: null, manifest: prepared.manifest };
    });
    const result = await readChanges({ raw: after, state, tells: [next], said: "Add the September ride.", askRedraw });
    if (result.status !== "read" || !result.redraw || !result.considered.revised) throw new Error("No successor");
    expect(askRedraw).toHaveBeenCalledTimes(2);
    const review = JSON.parse(askRedraw.mock.calls[1]![0].prepared.body).brief.training.prescription;
    expect(review.initialGaps).toBeUndefined();
    expect(review.brittle).toContainEqual(expect.objectContaining({ modality: "bike" }));
    expect(review.buildDistribution).toContainEqual(expect.objectContaining({ ongoing: "Keep running", modality: "run" }));
    const offered = headOf(result.considered.revised.roadmap);
    expect(offered.skeleton.weeks.map((week) => week.minutes.bike)).toEqual(choice === "earlier" ? earlier : initial);
    expect(result.considered.reasons).toHaveLength(choice === "keep" ? 2 : 1);
    expect(applyReply({ raw: after, state, tells: [next], basis: result.considered.basis, redraw: result.redraw }).status).toBe("ready");
  });

  it.each([
    { minimum: 120, alternative: 200, selected: 160 },
    { minimum: 240, alternative: 200, selected: 200 },
    { minimum: 240, alternative: null, selected: 160 },
    { minimum: 240, alternative: 160, selected: 160 },
    { minimum: 240, alternative: 100, selected: 160 },
  ])("DC-K4: compares a $minimum minute guide with the actual build and a $alternative minute alternative", async ({ minimum, alternative, selected }) => {
    const goal = { name: "Endurance", date: LAST_EVENT, kind: "run", goal: true, horizon: true, provenance: "reported" };
    const told = intakeOf([goal]);
    const state = { intake: told, roadmap: roadmapFor(told), shared: true };
    const askRedraw = vi.fn<Ask>(async ({ prepared, stage }) => {
      const { roadmap } = JSON.parse(prepared.body).brief.training;
      const correction = stage === "correction";
      const draft = correction && alternative === null ? { phases: [], tradeoffs: ["Preserve running until the next review."] }
        : { id: "new", phases: [{ id: "build", from: roadmap.start, until: "2027-09-04", role: "build",
        basis: "assumed", objective: "Ride and maintain running.", targets: { run: 60, bike: correction ? alternative : 160 }, longestSwimMetres: 1000 }],
        tradeoffs: correction ? ["Protect the run while monitoring the ride."] : ["Build riding time."],
        doses: [{ event: "2027-09-04", modality: "bike", basis: "assumed", minimum: { peakWeekMinutes: correction ? 80 : minimum },
          recommended: { peakWeekMinutes: 260 }, why: "Allow for endurance and support work." }] };
      return { text: JSON.stringify(draft), inputTokens: 1, outputTokens: 1, costUsd: 0.01, requestId: null, manifest: prepared.manifest };
    });
    const result = await readChanges({ raw: after, state, tells: [next], said: "A ride in September.", askRedraw });
    if (result.status !== "read" || !result.redraw || !result.considered.revised) throw new Error("No successor");
    const offered = headOf(result.considered.revised.roadmap);
    expect(askRedraw).toHaveBeenCalledTimes(minimum === 120 ? 1 : 2);
    if (minimum === 240) {
      const review = JSON.parse(askRedraw.mock.calls[1]![0].prepared.body).brief.training.prescription;
      expect(review.initialGaps).toMatchObject([{ modality: "bike", minimum, plan: expect.any(Number) }]);
      expect(review.simulatedBuildBalance).toMatchObject([{ beforeRaceWeek: "2027-08-30", meanMinutes: { run: expect.any(Number) } }]);
    }
    expect(offered.intents[0]?.targets.bike).toBe(selected);
    expect(result.considered.reasons).toHaveLength(alternative === null ? 2 : 1);
    if (alternative !== null) expect(result.considered.reasons).toEqual(
      minimum === 240 && alternative >= 160 ? ["Protect the run while monitoring the ride."] : ["Build riding time."]);
    expect(offered.doses?.[0]?.minimum.peakWeekMinutes).toBe(minimum);
    expect(applyReply({ raw: after, state, tells: [next], basis: result.considered.basis, redraw: result.redraw }).status).toBe("ready");
  });

  it("DC-K4: keeps an ongoing objective for the successor without inventing another block or a race", async () => {
    const goal = { name: "Endurance", date: LAST_EVENT, kind: "run", goal: true, horizon: true, provenance: "reported" };
    const told = intakeOf([goal]);
    const prior = roadmapFor(told);
    expect(seasonOver(headOf(prior.roadmap), AFTER)).toBe(true);
    const askRedraw = vi.fn<Ask>(async (call) => {
      const { roadmap } = JSON.parse(call.prepared.body).brief.training;
      return { text: JSON.stringify({ id: "next", phases: [{ id: "build", from: roadmap.start, until: "2027-09-04", role: "build",
        basis: "assumed", objective: "Ride and maintain running.", targets: { run: 60, bike: 120 }, longestSwimMetres: 1000 }] }),
        costUsd: 0, inputTokens: 1, outputTokens: 1, requestId: null, manifest: call.prepared.manifest };
    });
    const result = await readReply({ raw: after, state: { intake: told, roadmap: prior, shared: true }, said: "A ride in September.", answering: null,
      ask: async (call) => ({ text: JSON.stringify({ changes: [next], unclear: [] }), costUsd: 0, inputTokens: 1, outputTokens: 1, requestId: null, manifest: call.prepared.manifest }),
      askRedraw });
    const sent = JSON.parse(askRedraw.mock.calls[0]![0].prepared.body).brief.training.roadmap;
    expect(sent.events).toMatchObject([{ date: "2027-09-04", kind: "ride" }]);
    expect(sent.ongoingGoals).toMatchObject([{ name: goal.name, blockThrough: LAST_EVENT }]);
    expect(sent.revising.current).toEqual([]);
    if (result.status !== "read" || !result.considered.revised) throw new Error("No successor offered");
    const current = headOf(result.considered.revised.roadmap);
    expect(current.facts.events.map((event) => event.date)).toEqual([LAST_EVENT, "2027-09-04"]);
    expect(current.skeleton.weeks.filter((w) => w.race).map((w) => w.weekStart)).toEqual(["2027-08-30"]);
  });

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

  it("uses the current baseline and future events from the model request through preview and acceptance", async () => {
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
    const state = { intake, roadmap: structuredClone(roadmap), shared: true };
    const old = headOf(state.roadmap.roadmap);
    old.facts.recent = [{ run: 5 }];
    old.facts.level = { run: 5 };
    const answer = (data: unknown): CoachResult => ({ text: JSON.stringify(data), inputTokens: 100, outputTokens: 20, costUsd: 0.01, requestId: null, manifest: {} as CoachResult["manifest"] });
    const result = await readReply({
      raw: after, state, said: "A ride in September.", answering: null,
      ask: async () => answer({ changes: [next], unclear: [] }),
      askRedraw: async ({ task, prepared }) => {
        const sent = JSON.parse(prepared.body).brief.training.roadmap;
        expect(task).toContain(`from ${weekAheadStart(AFTER)} to 2027-09-04`);
        expect(sent.events.map((event: { date: string }) => event.date)).toEqual(["2027-09-04"]);
        expect(sent.revising.current).toEqual([]);
        expect(sent.recentWeeksMinutes.weeks.at(-1)).toMatchObject(facts.recent.at(-1)!);
        phases[0]!.targets.run = 360;
        return answer({ id: "n", phases, assumptions: [], tradeoffs: [] });
      },
    });
    if (result.status !== "read" || !result.redraw) throw new Error(JSON.stringify(result));
    const { considered } = result;
    expect(considered).toMatchObject({ effect: "revision", blocked: null });
    const now = headOf(considered.revised!.roadmap);
    expect(now.facts.start).toBe(weekAheadStart(AFTER));
    expect(now.skeleton.weeks[0]!.weekStart).toBe(weekAheadStart(AFTER));
    expect(now.skeleton.weeks.at(-1)!.weekStart).toBe("2027-08-30");
    expect(now.facts.events.map((event) => event.date)).toEqual(["2027-09-04"]);
    expect(now.facts.recent).toEqual(facts.recent);
    expect(now.facts.level).toBeUndefined();
    const preview = previewRecordOf(considered, [], (date) => date);
    expect(now.warnings.some((line) => line.includes("run_ramp:") && line.includes("%"))).toBe(true);
    expect(preview.lines.some((line) => line.tone === "warn" && line.text.includes("running") && line.text.includes("%"))).toBe(false);
    const applied = applyReply({ raw: after, state, tells: considered.taken, basis: considered.basis, redraw: result.redraw });
    if (applied.status !== "ready") throw new Error(applied.status);
    expect(headOf(applied.considered.revised!.roadmap)).toEqual(now);
    const review = await writeWeekNote({
      raw: syntheticExport({ asOf: "2027-07-11" }), state: { intake: applied.considered.told, roadmap: applied.considered.revised, shared: true },
      ask: async () => answer({ summary: "Review.", questions: [], suggestion: null }),
    });
    if (review.status !== "done") throw new Error(review.status);
    const view = noteViewOf({ note: review.note, id: "final", status: "done", forDay: review.note.asOf, createdAt: review.note.asOf, costUsd: 0, error: null }, { day: (date) => date.slice(5), weekday: (date) => date }, null);
    expect((view.warnings ?? []).join(" ")).not.toMatch(/2027-|_ramp|running .*%/);
  });

  it("closes a seven-month swim season and accepts a new goal midweek without carrying its old phases over", async () => {
    const goals = intakeOf([{ name: "Lake swim", date: "2027-08-21", kind: "swim", provenance: "reported" }]);
    const original = { intake: goals, roadmap: roadmapFor(goals), shared: true };
    const respond = (value: unknown): Ask => async ({ prepared }) => ({ text: JSON.stringify(value), inputTokens: 1, outputTokens: 1, costUsd: 0, requestId: null, manifest: prepared.manifest });
    const closed = await writeWeekNote({ state: original, raw: syntheticExport({ asOf: "2027-08-22" }), ask: respond({ summary: "Review.", questions: [], suggestion: null }) });
    if (closed.status !== "done") throw new Error(closed.status);
    const state = { ...original, roadmap: closed.roadmap };
    const record = syntheticExport({ asOf: "2027-08-25" });
    const date = "2027-10-10";
    const result = await readReply({
      state, raw: record, said: "I have a run on October 10.", answering: null,
      ask: respond({ changes: [{ kind: "add-event", name: "Autumn run", eventKind: "run", date }], unclear: [] }),
      askRedraw: async (call) => {
        const request = JSON.parse(call.prepared.body).brief.training.roadmap;
        expect(request).toMatchObject({ start: "2027-08-23", events: [{ date }], revising: { current: [] } });
        return respond({ id: "new", phases: [{ id: "base", from: request.start, until: date, role: "build", basis: "assumed", objective: "Prepare for the run.", targets: { run: 120 }, longestSwimMetres: 1000 }] })(call);
      },
    });
    if (result.status !== "read" || !result.redraw) throw new Error(JSON.stringify(result));
    const applied = applyReply({ state, raw: record, basis: result.considered.basis, tells: result.considered.taken, redraw: result.redraw });
    if (applied.status !== "ready") throw new Error(applied.status);
    const kept = applied.considered.revised!.roadmap;
    expect(kept.reviewedFinalHead).toBeUndefined();
    expect(headOf(kept).intents.map((phase) => phase.id)).toEqual(["base"]);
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
