import { describe, expect, it, vi } from "vitest";
import { acceptCandidate, headOf } from "./accepted-roadmap";
import { athleteSkeleton, roadmapFactsOf, type AthleteSkeleton } from "./athlete-skeleton";
import type { CoachState, RoadmapState } from "./coach-state";
import { CoachProviderError, type CoachResult } from "./provider";
import type { PhaseIntent, RoadmapCandidate } from "./roadmap-candidate";
import { syntheticExport } from "./synthetic-athlete";
import { applyTell, type Tell } from "./tell";
import { writeWeekNote, type Ask } from "./week-run";

const FIRST = "2027-01-17";
const SECOND = "2027-01-24";
const intake = { goals: { main: "keep fit", events: [{ name: "HYROX Open", date: "2027-04-16", kind: "hyrox", provenance: "reported" }, { name: "300 km", date: "2027-09-04", kind: "ride", distanceKm: 300, provenance: "reported" }] } };

/** A proposal standing for what the coach writes: one phase for each phase of the athlete's own baseline, aiming for the minutes that phase ends on. */
function proposalFrom(built: AthleteSkeleton): RoadmapCandidate {
  const weeks = built.skeleton.weeks;
  return {
    id: "c1",
    phases: built.skeleton.phases.map((phase): PhaseIntent => {
      const last = weeks.filter((week) => week.phase === phase.index).at(-1)!;
      return {
        id: `p${phase.index}`, role: phase.kind, from: phase.startDate, until: phase.endDate, objective: `${phase.kind} from ${phase.startDate}`, basis: "assumed",
        targets: { strength: last.minutes.strength, run: last.minutes.run, hyrox: last.minutes.hyrox, swim: last.minutes.swim, mobility: last.minutes.mobility, bike: last.minutes.bike },
        ...(last.longRide !== undefined ? { longRide: last.longRide } : {}),
      };
    }),
  };
}

/** The athlete's roadmap as it was accepted on `asOf`, as the coach keeps it. */
function kept(asOf: string, told: Record<string, unknown> = intake): RoadmapState {
  const built = athleteSkeleton(syntheticExport({ asOf }), told, { asOf });
  const accepted = acceptCandidate(proposalFrom(built), { at: asOf, facts: roadmapFactsOf(built), baseline: built.skeleton, unavailable: built.unavailable });
  if (!accepted.accepted) throw new Error(`refused: ${accepted.reasons.join("; ")}`);
  return { roadmap: accepted.roadmap, assumptions: ["a"], tradeoffs: ["b"] };
}

const note = (extra: Record<string, unknown> = {}) => JSON.stringify({ summary: "You did what the weeks had in them.", questions: ["Was it a one-off?"], suggestion: null, ...extra });
const answer = (text: string, costUsd = 0.3): CoachResult => ({ text, inputTokens: 1000, outputTokens: 500, costUsd, requestId: null, manifest: {} as CoachResult["manifest"] });
const asking = (text = note(), costUsd = 0.3) => vi.fn<Ask>(async () => answer(text, costUsd));
const state = (extra: Partial<CoachState> = {}): CoachState => ({ intake, roadmap: kept(FIRST), shared: true, ...extra });
const week = (asOf: string, ask: Ask, s: CoachState = state()) => writeWeekNote({ raw: syntheticExport({ asOf }), state: s, ask });

describe("the weekly note: the week is carried forward by the application and the coach writes it up", () => {
  it("carries the roadmap forward and returns the note with the weeks ahead, to be kept together", async () => {
    const ask = asking();
    const result = await week(SECOND, ask);
    if (result.status !== "done") throw new Error(`expected a note, got ${JSON.stringify(result)}`);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(result.costUsd).toBe(0.3);
    expect(result.note).toMatchObject({ asOf: SECOND, roadmap: { from: "r1", to: "r2" }, summary: "You did what the weeks had in them.", questions: ["Was it a one-off?"], suggestion: null });
    expect(headOf(result.roadmap.roadmap).id).toBe("r2");
    // The page draws last week from what the note keeps: a row for every modality, in minutes.
    expect(result.note.last).toMatchObject({ weekStart: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
    expect(result.note.last!.rows.map((row) => row.modality).sort()).toEqual(["bike", "hyrox", "mobility", "run", "strength", "swim"]);
    for (const row of result.note.last!.rows) expect(row).toMatchObject({ did: expect.any(Number), planned: expect.any(Number) });
    expect(result.roadmap.assumptions).toEqual(["a"]);
    expect(result.roadmap.tradeoffs).toEqual(["b"]);
    expect(result.note.lived.length).toBeGreaterThan(0);
    expect(result.note.ahead.length).toBeGreaterThan(0);
    expect(result.note.ahead.length).toBeLessThanOrEqual(4);
    for (const entry of result.note.ahead) expect(entry).toMatchObject({ weekStart: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), total: expect.any(Number) });
    // It asks with the weekly note's own instructions and the application's payload, for the athlete's own day.
    const call = ask.mock.calls[0]![0];
    expect(call.day).toBe(SECOND);
    expect(call.system).toContain("You do not write or change the plan");
    expect(call.prepared.manifest.tiers).toContain("health");
    // What the application worked out of the week goes with it, so the coach reads the verdict's figures and does not add them up.
    const weekly = (JSON.parse(call.prepared.body) as { brief: { training: { weekly: { read: { weekStart: string; load: { did: number; planned: number }; events: { daysAway: number }[] } } } } }).brief.training.weekly;
    expect(weekly.read).toMatchObject({ weekStart: result.note.last!.weekStart, load: { did: expect.any(Number), planned: expect.any(Number) } });
    expect(weekly.read).not.toHaveProperty("typicalWeek");
    expect(weekly.read.events.length).toBeGreaterThan(0);
    for (const event of weekly.read.events) expect(event.daysAway).toBeGreaterThanOrEqual(0);
  });

  it("does not ask the model, or carry anything forward, until the athlete has chosen to share their data", async () => {
    const ask = asking();
    expect(await week(SECOND, ask, state({ shared: false }))).toEqual({ status: "stopped", reason: "not_shared", detail: [] });
    expect(ask).not.toHaveBeenCalled();
  });

  it("stops when there is no roadmap to carry forward, and when the export has no date", async () => {
    const ask = asking();
    expect(await week(SECOND, ask, state({ roadmap: null }))).toEqual({ status: "stopped", reason: "no_roadmap", detail: [] });
    expect(await writeWeekNote({ raw: {}, state: state(), ask })).toEqual({ status: "stopped", reason: "no_date", detail: [] });
    expect(ask).not.toHaveBeenCalled();
  });

  it("finds nothing new when the week has been carried forward already, and does not ask again", async () => {
    const first = await week(SECOND, asking());
    if (first.status !== "done") throw new Error("expected a note");
    const ask = asking();
    expect(await week(SECOND, ask, state({ roadmap: first.roadmap }))).toEqual({ status: "nothing_new" });
    expect(ask).not.toHaveBeenCalled();
  });

  it("waits for the first week of the plan to be over: a press before then asks nothing and carries nothing forward, so that the week is judged when it is over", async () => {
    // The plan was kept on a Thursday and starts on Monday the 25th.
    const planned = state({ roadmap: kept("2027-01-21") });
    expect(headOf(planned.roadmap!.roadmap).facts.start).toBe("2027-01-25");
    const early = asking();
    for (const day of ["2027-01-22", "2027-01-25", "2027-01-27", "2027-01-30"]) expect(await week(day, early, planned), day).toEqual({ status: "nothing_new" });
    expect(early).not.toHaveBeenCalled();
    // The Sunday the week is over, it is written, from that week.
    const ask = asking();
    const over = await week("2027-01-31", ask, planned);
    if (over.status !== "done") throw new Error(`expected a note, got ${JSON.stringify(over)}`);
    expect(over.note.last!.weekStart).toBe("2027-01-25");
    expect(headOf(over.roadmap.roadmap).facts.start).toBe("2027-02-01");
    expect((JSON.parse(ask.mock.calls[0]![0].prepared.body) as { brief: { training: { weekly: { read: { weekStart: string } } } } }).brief.training.weekly.read.weekStart).toBe("2027-01-25");
  });

  it("stops, and says why, when what the athlete has told the coach since needs the season proposed again", async () => {
    const changed = applyTell(intake, { kind: "build-to", date: "2027-09-04", level: "minimum" } satisfies Tell, SECOND);
    const ask = asking();
    const result = await week(SECOND, ask, state({ intake: changed }));
    expect(result).toMatchObject({ status: "stopped", reason: "carry_forward" });
    expect(result.status === "stopped" && result.detail.join(" ")).toContain("needs-candidate");
    expect(ask).not.toHaveBeenCalled();
  });

  it("keeps nothing when the model fails, so that the next try carries the same week forward again, and names the failure and not what was sent", async () => {
    const result = await week(SECOND, vi.fn<Ask>(async () => { throw new CoachProviderError("timeout", "The model did not answer in time."); }));
    expect(result).toEqual({ status: "failed", reason: "model", code: "timeout", costUsd: 0 });
    expect(await week(SECOND, vi.fn<Ask>(async () => { throw new Error("secret key sk-123 in the message"); }))).toEqual({ status: "failed", reason: "model", code: "error", costUsd: 0 });
    // The week was not carried forward by the failure, so the next try is a new note and not nothing new.
    expect((await week(SECOND, asking())).status).toBe("done");
  });

  it("counts what a reply that is not a note cost, and keeps nothing of it", async () => {
    expect(await week(SECOND, asking("I could not write that.", 0.41))).toEqual({ status: "failed", reason: "not_read", code: "not_read", costUsd: 0.41 });
    expect(await week(SECOND, asking(JSON.stringify({ summary: 3 }), 0.2))).toMatchObject({ status: "failed", reason: "not_read", costUsd: 0.2 });
  });

  it("lists the numbers in the note that the coach was not given, for the athlete to look at", async () => {
    const result = await week(SECOND, asking(note({ summary: "You did 9876543 minutes of lifting." })));
    expect(result.status === "done" && result.note.numbersNotGiven).toEqual(["9876543"]);
    const plain = await week(SECOND, asking());
    expect(plain.status === "done" && plain.note.numbersNotGiven).toEqual([]);
  });

  it("treats runs the athlete says someone else sets as held, not planned", async () => {
    const withRuns = { ...intake, runSchedule: { source: "Runna", days: [{ day: "Wed", kind: "quality" }, { day: "Sat", kind: "long" }], provenance: "reported" } };
    const ask = asking();
    const result = await week(SECOND, ask, state({ intake: withRuns, roadmap: kept(FIRST, withRuns) }));
    expect(result.status).toBe("done");
    const body = ask.mock.calls[0]![0].prepared.body;
    expect(body).toContain("\"held\"");
  });
});
