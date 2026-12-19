import { describe, expect, it, vi } from "vitest";
import { acceptCandidate, headOf } from "./accepted-roadmap";
import { athleteSkeleton, roadmapFactsOf, type AthleteSkeleton } from "./athlete-skeleton";
import type { CoachRunView, CoachState, RoadmapState, StoredNote } from "./coach-state";
import { CoachStateChanged, type Claim, type CoachStore } from "./coach-store";
import { runWeekNote } from "./coach-run";
import { CoachProviderError, type CoachResult } from "./provider";
import { hasSwimProgression, type PhaseIntent, type RoadmapCandidate, type RoadmapFacts } from "./roadmap-candidate";
import { syntheticExport } from "./synthetic-athlete";
import type { Ask } from "./week-run";

const intake = { goals: { main: "keep fit", events: [{ name: "HYROX Open", date: "2027-04-16", kind: "hyrox", provenance: "reported" }, { name: "300 km", date: "2027-09-04", kind: "ride", distanceKm: 300, provenance: "reported" }] } };

function proposalFrom(built: AthleteSkeleton, facts: RoadmapFacts): RoadmapCandidate {
  const weeks = built.skeleton.weeks;
  const swimTarget = facts.swimming?.goalLongestSessionMetres ?? facts.swimming?.recentLongestSessionMetres ?? 0;
  return {
    id: "c1",
    phases: built.skeleton.phases.map((phase): PhaseIntent => {
      const last = weeks.filter((week) => week.phase === phase.index).at(-1)!;
      return {
        id: `p${phase.index}`, role: phase.kind, from: phase.startDate, until: phase.endDate, objective: `${phase.kind} from ${phase.startDate}`, basis: "assumed",
        targets: { strength: last.minutes.strength, run: last.minutes.run, hyrox: last.minutes.hyrox, swim: last.minutes.swim, mobility: last.minutes.mobility, bike: last.minutes.bike },
        ...(last.longRide !== undefined ? { longRide: last.longRide } : {}),
        ...(hasSwimProgression(facts) ? { longestSwimMetres: swimTarget } : {}),
      };
    }),
  };
}
function kept(asOf: string): RoadmapState {
  const built = athleteSkeleton(syntheticExport({ asOf }), intake, { asOf });
  const facts = roadmapFactsOf(built);
  const accepted = acceptCandidate(proposalFrom(built, facts), { at: asOf, facts, baseline: built.skeleton, unavailable: built.unavailable });
  if (!accepted.accepted) throw new Error(`refused: ${accepted.reasons.join("; ")}`);
  return { roadmap: accepted.roadmap, assumptions: [], tradeoffs: [] };
}

type Run = { id: string; day: string; status: "running" | "done" | "failed"; note: StoredNote | null; cost: number; error: string | null };
/** The store's behaviour in memory: one running or done run a day, a note kept with its roadmap or not at all. */
function memoryStore(initial: CoachState | null) {
  let state: CoachState | null = initial && { updatedAt: "t1", ...initial };
  const runs: Run[] = [];
  const failures = { finish: false };
  const view = (run: Run): CoachRunView => ({ id: run.id, forDay: run.day, status: run.status, note: run.note, costUsd: run.cost, error: run.error, createdAt: "2026-12-01T00:00:00Z" });
  const store: CoachStore = {
    state: async () => state,
    saveState: async (patch) => { state = { intake: {}, roadmap: null, shared: false, ...state, ...patch }; },
    claim: async (day): Promise<Claim> => {
      const holder = runs.find((run) => run.day === day && run.status !== "failed");
      if (holder) return { claimed: false, run: view(holder) };
      const run: Run = { id: `run-${runs.length + 1}`, day, status: "running", note: null, cost: 0, error: null };
      runs.push(run);
      return { claimed: true, id: run.id };
    },
    finish: async (id, note, costUsd, roadmap, expected) => {
      if (state?.updatedAt !== expected) throw new CoachStateChanged();
      if (failures.finish) throw new Error("could not keep");
      Object.assign(runs.find((run) => run.id === id)!, { status: "done", note, cost: costUsd });
      state = { ...state!, roadmap };
    },
    fail: async (id, code, costUsd) => { Object.assign(runs.find((run) => run.id === id)!, { status: "failed", error: code, cost: costUsd }); },
    release: async (id) => { runs.splice(runs.findIndex((run) => run.id === id && run.status === "running"), 1); },
    spentInMonth: async () => runs.reduce((sum, run) => sum + run.cost, 0),
    latest: async () => (runs.length > 0 ? view(runs.at(-1)!) : null),
    notes: async (limit) => runs.filter((run) => run.status === "done" && run.note).slice(-limit).reverse().map((run) => ({ ...view(run), note: run.note! })),
  };
  return { store, runs, failures, state: () => state };
}

const answer = (text: string, costUsd = 0.3): CoachResult => ({ text, inputTokens: 1, outputTokens: 1, costUsd, requestId: null, manifest: {} as CoachResult["manifest"] });
const NOTE = JSON.stringify({ summary: "You did what the weeks had in them.", questions: [], suggestion: null });
const asking = (text = NOTE, costUsd = 0.3) => vi.fn<Ask>(async () => answer(text, costUsd));
const state = (extra: Partial<CoachState> = {}): CoachState => ({ intake, roadmap: kept("2027-01-17"), shared: true, ...extra });
const raw = (asOf: string) => syntheticExport({ asOf });

describe("writing the week's note for the athlete, and keeping it", () => {
  it("claims the day, asks once, and keeps the note with the roadmap it was written with", async () => {
    const memory = memoryStore(state());
    const ask = asking();
    const outcome = await runWeekNote({ store: memory.store, raw: raw("2027-01-24"), ask });
    expect(outcome).toMatchObject({ kind: "written", id: "run-1", costUsd: 0.3, note: { asOf: "2027-01-24", roadmap: { from: "r1", to: "r2" } } });
    expect(ask).toHaveBeenCalledTimes(1);
    expect(memory.runs).toMatchObject([{ day: "2027-01-24", status: "done", cost: 0.3 }]);
    expect(headOf(memory.state()!.roadmap!.roadmap).id).toBe("r2");
  });

  it("asks nothing when the day already has its note, or has one being written", async () => {
    const memory = memoryStore(state());
    await runWeekNote({ store: memory.store, raw: raw("2027-01-24"), ask: asking() });
    const ask = asking();
    expect(await runWeekNote({ store: memory.store, raw: raw("2027-01-24"), ask })).toMatchObject({ kind: "already", run: { status: "done", forDay: "2027-01-24" } });
    memory.runs[0]!.status = "running";
    expect(await runWeekNote({ store: memory.store, raw: raw("2027-01-24"), ask })).toMatchObject({ kind: "already", run: { status: "running" } });
    expect(ask).not.toHaveBeenCalled();
  });

  it("claims nothing when there is no state or no date, and leaves no run behind when the athlete has not shared or there is nothing new", async () => {
    const ask = asking();
    const none = memoryStore(null);
    expect(await runWeekNote({ store: none.store, raw: raw("2027-01-24"), ask })).toEqual({ kind: "stopped", reason: "no_state", detail: [] });
    expect(await runWeekNote({ store: memoryStore(state()).store, raw: {}, ask })).toEqual({ kind: "stopped", reason: "no_date", detail: [] });
    const unshared = memoryStore(state({ shared: false }));
    expect(await runWeekNote({ store: unshared.store, raw: raw("2027-01-24"), ask })).toEqual({ kind: "stopped", reason: "not_shared", detail: [] });
    expect(unshared.runs).toEqual([]);
    const written = memoryStore(state());
    await runWeekNote({ store: written.store, raw: raw("2027-01-26"), ask: asking() });
    // The next day is a new claim, and its week was carried forward already: nothing is asked and nothing is left running.
    expect(await runWeekNote({ store: written.store, raw: raw("2027-01-27"), ask })).toEqual({ kind: "nothing_new" });
    expect(written.runs.map((run) => run.day)).toEqual(["2027-01-26"]);
    expect(ask).not.toHaveBeenCalled();
  });

  it("keeps a failure by its code with what it cost and keeps no roadmap, so that the next try writes the note", async () => {
    const memory = memoryStore(state());
    const timeout = vi.fn<Ask>(async () => { throw new CoachProviderError("over_budget", "The daily spend cap would be exceeded."); });
    expect(await runWeekNote({ store: memory.store, raw: raw("2027-01-24"), ask: timeout })).toEqual({ kind: "failed", code: "over_budget", costUsd: 0 });
    expect(memory.runs).toMatchObject([{ status: "failed", error: "over_budget", cost: 0 }]);
    expect(headOf(memory.state()!.roadmap!.roadmap).id).toBe("r1");
    expect(await runWeekNote({ store: memory.store, raw: raw("2027-01-24"), ask: asking("not a note", 0.4) })).toEqual({ kind: "failed", code: "not_read", costUsd: 0.4 });
    expect(await runWeekNote({ store: memory.store, raw: raw("2027-01-24"), ask: asking() })).toMatchObject({ kind: "written" });
    expect(memory.runs.map((run) => [run.status, run.cost])).toEqual([["failed", 0], ["failed", 0.4], ["done", 0.3]]);
    expect(await memory.store.spentInMonth("2027-01-24")).toBeCloseTo(0.7);
  });

  it("keeps nothing over a change made to the state while the note was being written, counts what the call cost, and leaves the next try to write it", async () => {
    const memory = memoryStore(state());
    const stamped = memory.store;
    const turnsOff = vi.fn<Ask>(async () => { memory.state()!.updatedAt = "t2"; return answer(NOTE, 0.3); });
    expect(await runWeekNote({ store: stamped, raw: raw("2027-01-24"), ask: turnsOff })).toEqual({ kind: "failed", code: "state_changed", costUsd: 0.3 });
    expect(memory.runs).toMatchObject([{ status: "failed", error: "state_changed", cost: 0.3 }]);
    expect(headOf(memory.state()!.roadmap!.roadmap).id).toBe("r1");
    expect(await runWeekNote({ store: stamped, raw: raw("2027-01-24"), ask: asking() })).toMatchObject({ kind: "written" });
  });

  it("counts what the call cost when the note could not be kept, and keeps no roadmap", async () => {
    const memory = memoryStore(state());
    memory.failures.finish = true;
    expect(await runWeekNote({ store: memory.store, raw: raw("2027-01-24"), ask: asking() })).toEqual({ kind: "failed", code: "not_kept", costUsd: 0.3 });
    expect(memory.runs).toMatchObject([{ status: "failed", error: "not_kept", cost: 0.3 }]);
    expect(headOf(memory.state()!.roadmap!.roadmap).id).toBe("r1");
  });

  it("fails the run, and says only that it failed, when something unexpected goes wrong", async () => {
    const memory = memoryStore(state());
    const broken = syntheticExport({ asOf: "2027-01-24" });
    Object.defineProperty(broken, "garmin_activities", { enumerable: true, get() { throw new Error("secret detail"); } });
    const outcome = await runWeekNote({ store: memory.store, raw: broken, ask: asking() });
    expect(outcome).toEqual({ kind: "failed", code: "error", costUsd: 0 });
    expect(memory.runs).toMatchObject([{ status: "failed", error: "error" }]);
  });

  it("stops, and says why, when the roadmap cannot be carried forward as it stands", async () => {
    const changed = { ...intake, goals: { ...intake.goals, events: [{ name: "HYROX Open", date: "2027-04-23", kind: "hyrox", provenance: "reported" }] } };
    const memory = memoryStore(state({ intake: changed }));
    const outcome = await runWeekNote({ store: memory.store, raw: raw("2027-01-24"), ask: asking() });
    expect(outcome).toMatchObject({ kind: "stopped", reason: "carry_forward" });
    expect(memory.runs).toEqual([]);
  });
});
