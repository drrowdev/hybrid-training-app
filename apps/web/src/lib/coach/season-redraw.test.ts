import { describe, expect, it, vi } from "vitest";
import { headOf, phasesFrom } from "./accepted-roadmap";
import { CoachProviderError, type CoachResult } from "./provider";
import { MODALITIES } from "./progression-eval";
import { eventIdOf, eventsFromIntake, type TrainingEvent } from "./events";
import { AS_OF, hyroxRedraw, intake, intakeOf, moveHyrox, raw, roadmap, roadmapFor, unusableRedraws, withResponse } from "./reply-fixtures";
import { readDoses, type EventDose } from "./roadmap-candidate";
import { PROPOSAL_TASK_ADDENDUM } from "./roadmap-ask";
import { redrawSeason } from "./season-redraw";
import { DOSES_STAY } from "./season-proposal";
import { applyReply, consider, readChanges } from "./reply";
import { livedAgainstRoadmap } from "./lived-vs-roadmap";
import { weeklyNoteBrief } from "./weekly-note";
import { syntheticExport } from "./synthetic-athlete";
import { swimPlanRows } from "./swim-plan-fixtures";
import { applyTell, type Tell } from "./tell";
import type { Ask } from "./week-run";

const SAID = "The HYROX is a week later";
const answer = (text: string, costUsd = 0.1): CoachResult => ({ text, inputTokens: 1, outputTokens: 1, costUsd, requestId: null, manifest: {} as CoachResult["manifest"] });
const asking = (text: string, costUsd = 0.1) => vi.fn<Ask>(async () => answer(text, costUsd));
const state = { intake, roadmap, shared: true };
const toldOf = (tells: readonly Tell[]): Record<string, unknown> => tells.reduce((acc, tell) => applyTell(acc, tell, AS_OF), intake as Record<string, unknown>);
const redraw = (ask: Ask, over: Partial<Parameters<typeof redrawSeason>[0]> = {}) => redrawSeason({ raw, state, told: toldOf(moveHyrox), said: SAID, ask, ...over });
const dose = (event: string, why: string, modality: EventDose["modality"] = "hyrox"): EventDose => ({ event, modality, minimum: { longestSessionMinutes: 60 }, recommended: { longestSessionMinutes: 90 }, basis: "assumed", why });
type Sent = { brief: { training: { roadmap: { events: { date: string }[]; earlierDoses?: { event: string; modality: string }[]; recentWeeksMinutes: { weeks: unknown[] }; revising: { current: { from: string }[]; athleteSaid: string } } } } };
const sentTo = (ask: ReturnType<typeof asking>) => (JSON.parse(ask.mock.calls[0]![0].prepared.body) as Sent).brief.training.roadmap;
const head = headOf(roadmap.roadmap);
const current = phasesFrom(head.intents, head.facts.start);

describe("drawing the season again for events that changed", () => {
  it.each(["ride", "hyrox"] as const)("DC-K4: taking over running keeps a past %s in history but out of future phase requirements", async (kind) => {
    const past = { date: "2027-01-10", kind, name: "Winter event", priority: "B", provenance: "reported" };
    const ongoing = { date: "2027-01-11", kind: "triathlon", triDistance: "half", name: "Keep practising", goal: true, horizon: true, provenance: "reported" };
    const future = { date: "2027-04-18", kind: "run", name: "Spring run", priority: "A", provenance: "reported" };
    const outside = applyTell(intakeOf([future]), { kind: "run-schedule", source: "Club", days: [{ day: "Tue" }] }, AS_OF);
    const kept = roadmapFor(outside, { externalRuns: true });
    const history = { ...outside, goals: { events: [past, ongoing, future] } };
    const prior = headOf(kept.roadmap);
    const phases = prior.intents.map((phase) => ({ ...phase, targets: { ...phase.targets, run: 55 } }));
    const ask = asking(JSON.stringify({ id: "handover", phases }));
    const tells: Tell[] = [{ kind: "run-schedule", days: [{ day: "Tue" }] }];
    const snapshot = { intake: history, roadmap: kept, shared: true };
    const read = await readChanges({ raw, state: snapshot, tells, said: "Plan my running.", askRedraw: ask });
    if (read.status !== "read" || !read.redraw) throw new Error(read.status);
    expect(sentTo(ask).events.map((event) => event.date)).toEqual([future.date]);
    expect(sentTo(ask)).toMatchObject({ ongoingGoals: [{ blockThrough: ongoing.date }] });
    const applied = applyReply({ raw, state: snapshot, tells, basis: read.considered.basis, redraw: read.redraw });
    if (applied.status !== "ready" || !applied.considered.revised) throw new Error(applied.status);
    expect(eventsFromIntake(applied.considered.told).map((event) => event.date)).toContain(past.date);
    const updated = headOf(applied.considered.revised.roadmap);
    expect(updated.facts.events.map((event) => event.date)).toEqual([ongoing.date, future.date]);
    expect(updated.facts.externalPrograms).toBeUndefined();
    expect(updated.skeleton.weeks.at(-1)?.minutes.run).toBe(55);
  });

  it.each(["run", "bike"] as const)("DC-K4: taking over the %s leg of a triathlon keeps each other leg's guide through approval", async (modality) => {
    const date = "2027-04-18";
    const goals = intakeOf([{ name: "Spring tri", date, kind: "triathlon", priority: "A", provenance: "reported" }]);
    const outside = applyTell(goals, { kind: "external-program", modality, days: ["Wed"] }, AS_OF);
    const accepted = { intake: outside, shared: true, roadmap: roadmapFor(outside, { externalRuns: modality === "run" }) };
    const before = headOf(accepted.roadmap.roadmap);
    const other = modality === "run" ? "bike" : "run";
    before.doses = [dose(date, "Earlier swim.", "swim"), dose(date, "Earlier land leg.", other)];
    const phases = phasesFrom(before.intents, before.facts.start).map((phase) => ({ ...phase, targets: { ...phase.targets, [modality]: 60 } }));
    const guide = { ...dose(date, "New leg.", modality), minimum: { peakWeekMinutes: 45 }, recommended: { peakWeekMinutes: 75 } };
    const ask = asking(JSON.stringify({ id: "transfer", phases, doses: [dose(date, "Rewritten.", "swim"), guide, guide, dose(date, "Unrelated.", "strength")] }));
    const tells: Tell[] = [{ kind: "clear-external-program", modality }];
    const shown = await readChanges({ raw, state: accepted, tells, said: `Plan the ${modality} leg too.`, askRedraw: ask });
    if (shown.status !== "read" || !shown.redraw) throw new Error(`No transfer: ${shown.status}`);
    const applied = applyReply({ raw, state: accepted, tells, basis: shown.considered.basis, redraw: shown.redraw });
    if (applied.status !== "ready" || !applied.considered.revised) throw new Error(applied.status);
    const after = headOf(applied.considered.revised.roadmap);
    expect(after.doses?.map((entry) => entry.why)).toEqual(["Earlier swim.", "Earlier land leg.", "New leg."]);
    const review = weeklyNoteBrief({ before: after, head: after, lived: livedAgainstRoadmap(after, [], "2027-03-28") });
    expect(review.training).toMatchObject({ weekly: { season: {
      eventAsks: expect.arrayContaining([guide]),
      preparation: expect.arrayContaining([expect.objectContaining({ modality,
        guide: { basis: "assumed", comparisons: [expect.objectContaining({ minimum: 45, recommended: 75 })] } })]),
    } } });
  });

  it("DC-K4: a handoff brings the athlete's preferred run days and recent evidence into the season redraw", async () => {
    const ask = asking(hyroxRedraw());
    const days = [{ day: "Tue" as const }, { day: "Sun" as const, kind: "long" as const }];
    const external = applyTell(intake, { kind: "run-schedule", source: "Club", days }, AS_OF);
    const own = applyTell(external, { kind: "clear-external-program", modality: "run" }, AS_OF);
    const pool = swimPlanRows({ start: head.facts.start, weeks: 5, budget: 40 });
    await redraw(ask, { state: { ...state, intake: external }, raw: { ...raw, ...pool }, told: own, said: "Plan running too." });
    expect(sentTo(ask)).toMatchObject({ running: { plannedBy: "Coach", preferredDays: days, reportedOn: AS_OF },
      scheduledSwims: pool.swim_workouts.slice(0, 8).map((workout) => ({ date: workout.scheduled_date, estimatedMinutes: 40 })) });
    expect(ask.mock.calls[0]![0].prepared.payload.brief?.garmin).toMatchObject({ running: { asOf: AS_OF, recentRuns: expect.any(Array) } });
    const elsewhere = asking(hyroxRedraw());
    await redraw(elsewhere, { told: external });
    expect(sentTo(elsewhere)).not.toHaveProperty("running");
    expect(sentTo(elsewhere)).not.toHaveProperty("scheduledSwims");
  });

  it("DC-K4: transferring running out removes both the target and a run-only protection from inherited phases", async () => {
    const accepted = structuredClone(state);
    headOf(accepted.roadmap.roadmap).intents[0]!.protect = ["run"];
    const tells: Tell[] = [{ kind: "external-program", modality: "run", days: ["Tue", "Sun"] }];
    const ask = asking(JSON.stringify({ id: "transfer", phases: [] }));
    const result = await redraw(ask, { state: accepted, told: toldOf(tells), said: "The club sets the runs now." });
    if (result.status !== "redrawn") throw new Error(result.status);
    expect(sentTo(ask)).not.toHaveProperty("running");
    expect(result.redraw.candidate.phases[0]?.protect).toBeUndefined();
    expect(result.redraw.candidate.phases.every((phase) => phase.targets.run === undefined)).toBe(true);
    expect(consider({ raw, ...accepted, tells, today: AS_OF, redraw: result.redraw }).effect).toBe("revision");
  });

  it("DC-K4: moving an event preserves a dated review even if the writer replaces the phase and supplies its own criterion", async () => {
    const accepted = structuredClone(state);
    const first = headOf(accepted.roadmap.roadmap).intents[0]!;
    const review = { modality: "bike" as const, weekStart: first.from, criterion: "Compare effort at the same power." };
    first.followUps = [review];
    const reply = JSON.parse(hyroxRedraw());
    reply.phases.unshift({ ...first, id: "replacement", followUps: [{ ...review, criterion: "Invented." }] });
    const result = await redraw(asking(JSON.stringify(reply)), { state: accepted });
    if (result.status !== "redrawn") throw new Error(result.status);
    expect(result.redraw.candidate.phases[0]).toMatchObject({ id: "replacement", followUps: [review] });
  });

  it("includes performance, efficiency and rated effort when a changed event triggers a redraw", async () => {
    const ask = asking(hyroxRedraw());
    await redraw(ask, { raw: withResponse(raw, 4) });
    expect(ask.mock.calls[0]![0].prepared.payload.brief).toMatchObject({
      health: { progress: { efficiency: [{ reading: "rising" }] } },
      garmin: { progress: { bestEfforts: [{ effort: "fastest 1 km" }], effortRatings: { sources: ["watch", "tapped"] } } },
    });
  });

  it("asks the coach against the events as the athlete told them, in their words, for the phases it changes, and stands those in for the whole phases they replace", async () => {
    const ask = asking(hyroxRedraw());
    const result = await redraw(ask);
    if (result.status !== "redrawn") throw new Error(`not redrawn: ${JSON.stringify(result)}`);
    expect(result.costUsd).toBe(0.1);
    expect(result.redraw.because).toEqual({ athleteSaid: SAID });
    expect(result.redraw.candidate.phases.map((phase) => phase.id)).toEqual(["p0", "p1", "p2", "p3", "p4", "n1", "n2", "p7", "p8", "p9"]);
    expect(result.redraw.candidate.tradeoffs).toHaveLength(1);
    const call = ask.mock.calls[0]![0];
    expect(call.task).toContain("from 2027-01-18 to 2027-06-06");
    expect(call.task).toContain(PROPOSAL_TASK_ADDENDUM);
    // A redraw keeps the doses it writes, so it is not told to leave them out.
    expect(call.task).not.toContain(DOSES_STAY);
    const sent = sentTo(ask);
    expect(sent).toMatchObject({ planningWindow: { start: "2027-01-18", detailUntil: "2027-02-14", outlookUntil: "2027-04-11" } });
    expect(sent.events.map((event) => event.date)).toEqual(["2027-04-23", "2027-06-06"]);
    expect(sent.revising).toMatchObject({ athleteSaid: SAID, current: current.map((phase) => ({ from: phase.from })) });
  });

  it("is given what the athlete wrote since the coach's last notes, in their words, when there is some, and nothing when there is none", async () => {
    const conversation = { yourEarlierNotes: [], theyWrote: [{ on: "2027-01-15", text: "My right shoulder has been sore since Monday" }] };
    const given = asking(hyroxRedraw());
    await redraw(given, { conversation });
    expect(sentTo(given).revising).toMatchObject({ conversation });
    const none = asking(hyroxRedraw());
    await redraw(none);
    expect(sentTo(none).revising).not.toHaveProperty("conversation");
  });

  it("draws the season to the last event that is raced, and not to one the athlete only fits in", async () => {
    const ask = asking(hyroxRedraw());
    await redraw(ask, { told: toldOf([...moveHyrox, { kind: "add-event", name: "Fun ride", date: "2027-09-04", eventKind: "ride", priority: "C" }]) });
    const task = ask.mock.calls[0]![0].task;
    expect(task).toContain("to 2027-06-06");
    expect(task).not.toContain("2027-09-04");
  });

  it("removes outside-program ownership from the redraw context and does not carry its earlier event doses forward", async () => {
    const response = JSON.parse(hyroxRedraw()) as { phases: Record<string, unknown>[]; doses: EventDose[] };
    response.phases = response.phases.map((phase) => ({
      ...phase,
      targets: Object.fromEntries(Object.entries(phase["targets"] as Record<string, number>).filter(([modality]) => modality !== "swim" && modality !== "bike")),
      protect: [],
      longRide: undefined,
    }));
    response.doses = [];
    const told = toldOf([
      ...moveHyrox,
      { kind: "external-program", modality: "swim" },
      { kind: "external-program", modality: "bike" },
    ]);
    const seeded = structuredClone(roadmap);
    const first = headOf(seeded.roadmap).intents[0]!;
    first.longRide = 75;
    first.longestSwimMetres = 1800;
    first.keySessions = { longRide: [45, 0, 75], longestSwimMetres: [1200, 0, 1800] };
    headOf(seeded.roadmap).doses = [dose("2027-06-06", "Swim.", "swim"), dose("2027-06-06", "Ride.", "bike"), dose("2027-06-06", "Hybrid.", "hyrox")];

    const ask = asking(JSON.stringify(response));
    const result = await redraw(ask, { told, state: { ...state, roadmap: seeded } });
    if (result.status !== "redrawn") throw new Error(`not redrawn: ${JSON.stringify(result)}`);
    const revising = sentTo(ask).revising as { current: { targets?: Record<string, number>; protect?: string[]; longRide?: number }[] };
    for (const phase of revising.current) {
      expect(phase.targets).not.toHaveProperty("swim");
      expect(phase.targets).not.toHaveProperty("bike");
      expect(phase.protect ?? []).not.toContain("swim");
      expect(phase.protect ?? []).not.toContain("bike");
      expect(phase).not.toHaveProperty("longRide");
      expect(phase).not.toHaveProperty("longestSwimMetres");
    }
    expect(result.redraw.candidate.phases[0]).not.toHaveProperty("keySessions");
    expect(sentTo(ask).earlierDoses?.map((entry) => [entry.event, entry.modality])).toEqual([["2027-06-06", "hyrox"]]);
    expect(result.redraw.candidate.doses?.map((entry) => entry.modality)).toContain("hyrox");
    expect(result.redraw.candidate.doses?.map((entry) => entry.modality)).not.toContain("swim");
    expect(result.redraw.candidate.doses?.map((entry) => entry.modality)).not.toContain("bike");
  });

  it("leaves the phases as they are when the coach writes none, and takes what it writes as the whole season when there were no phases to leave", async () => {
    const result = await redraw(asking(JSON.stringify({ id: "c", phases: [], tradeoffs: ["Nothing else needs to move."] })));
    expect(result).toMatchObject({ status: "redrawn", redraw: { candidate: { phases: current, tradeoffs: ["Nothing else needs to move."] } } });
    const baseline = structuredClone(roadmap);
    headOf(baseline.roadmap).intents = [];
    const whole = await redraw(asking(JSON.stringify({ id: "c", phases: current })), { state: { ...state, roadmap: baseline } });
    expect(whole).toMatchObject({ status: "redrawn", redraw: { candidate: { phases: current } } });
  });

  it("keeps citations on the replaced phase and the new event guide, not on inherited entries", async () => {
    const accepted = structuredClone(state);
    headOf(accepted.roadmap.roadmap).doses = [dose("2027-06-06", "Earlier guide.")];
    const reply = JSON.parse(hyroxRedraw({ doses: [dose("2027-06-06", "Not kept: {{runMean0}}."), dose("2027-04-23", "Compare {{strengthMean0}}.")] }));
    reply.phases[1].objective = "Ease back after {{runMean0}}.";
    const result = await redraw(asking(JSON.stringify(reply)), { state: accepted });
    if (result.status !== "redrawn") throw new Error(result.status);
    const { phases, evidence, doses } = result.redraw.candidate;
    const index = phases.findIndex((phase) => phase.id === "n2");
    expect(evidence).toMatchObject([{ field: `phases.${index}.objective`, metric: "runMean0" }, { field: "doses.1.why", metric: "strengthMean0" }]);
    expect(phases[index]!.objective).toContain(evidence![0]!.phrase);
    expect(doses![1]!.why).toContain(evidence![1]!.phrase);
  });

  it("draws a season that ends on a later event, or on an earlier one, which the phases it replaces do not", async () => {
    const last = current.at(-1)!;
    const ride: Tell = { kind: "add-event", name: "Ride", date: "2027-09-04", eventKind: "ride", priority: "B" };
    const after = [
      { ...last, id: "a1", role: "recovery", from: "2027-06-07", until: "2027-06-13", objective: "Recover." },
      { ...last, id: "a2", role: "taper", from: "2027-06-14", until: "2027-09-04", objective: "Ride." },
    ];
    const later = await redraw(asking(JSON.stringify({ id: "c", phases: after })), { told: toldOf([ride]) });
    expect(later).toMatchObject({ status: "redrawn" });
    expect(later.status === "redrawn" && later.redraw.candidate.phases.map((phase) => [phase.id, phase.until])).toEqual([...current.map((phase) => [phase.id, phase.until]), ["a1", "2027-06-13"], ["a2", "2027-09-04"]]);

    const taper = current.find((phase) => phase.id === "p5")!;
    const earlier = await redraw(asking(JSON.stringify({ id: "c", phases: [{ ...taper, id: "r1", until: "2027-04-16" }] })), { told: toldOf([{ kind: "remove-event", date: "2027-06-06" }]) });
    expect(earlier.status === "redrawn" && earlier.redraw.candidate.phases.map((phase) => [phase.id, phase.until])).toEqual([...current.slice(0, 5).map((phase) => [phase.id, phase.until]), ["r1", "2027-04-16"]]);
  });

  it("is refused, with the reasons, when what the coach wrote is not whole phases, and is still paid for", async () => {
    const taper = current.find((phase) => phase.id === "p5")!;
    const result = await redraw(asking(JSON.stringify({ id: "c", phases: [{ ...taper, from: "2027-04-07" }] }), 0.07));
    expect(result).toMatchObject({ status: "refused", costUsd: 0.07, reasons: [expect.stringContaining("does not start where a phase starts")] });
  });

  it("keeps what an event asks as it was for every event on the same day, whatever the coach writes of it, takes the coach's for an event that is new or has moved, and keeps none for an event that is gone", async () => {
    const seeded = structuredClone(roadmap);
    headOf(seeded.roadmap).doses = [dose("2027-04-16", "From the old day."), dose("2027-06-06", "From the half marathon.")];
    const ask = asking(hyroxRedraw({ doses: [dose("2027-04-23", "From the new day."), dose("2027-04-16", "Still from the old day."), dose("2027-06-06", "Reworded."), dose("2027-06-06", "Another sport.", "run")] }));
    const result = await redraw(ask, { state: { ...state, roadmap: seeded } });
    if (result.status !== "redrawn") throw new Error("not redrawn");
    expect(result.redraw.candidate.doses!.map((entry) => [entry.event, entry.modality, entry.why])).toEqual([["2027-06-06", "hyrox", "From the half marathon."], ["2027-04-23", "hyrox", "From the new day."]]);
    // The coach is told only what it gave before for the events that are still there.
    expect(sentTo(ask).earlierDoses!.map((entry) => entry.event)).toEqual(["2027-06-06"]);
    // With none given before and none for the event that is new there are none.
    const none = await redraw(asking(hyroxRedraw()));
    expect(none.status === "redrawn" && none.redraw.candidate.doses).toBeUndefined();
    const unwritten = await redraw(asking(hyroxRedraw()), { state: { ...state, roadmap: seeded } });
    expect(unwritten.status === "redrawn" && unwritten.redraw.candidate.doses!.map((entry) => entry.why)).toEqual(["From the half marathon."]);
  });

  it("is an answer that could not be read, and is paid for, when what the coach wrote is well shaped and is not a season: a day not on the calendar, a phase that is nothing, no targets, minutes that are not numbers", async () => {
    for (const [what, text] of unusableRedraws()) expect(await redraw(asking(text, 0.07)), what).toEqual({ status: "failed", code: "not_read", costUsd: 0.07 });
  });

  it("DC-K4: keeps a transfer's targets and whole explanations when dated figures expand beyond 500 characters", async () => {
    const external = applyTell(intake, { kind: "external-program", modality: "run", days: ["Tue"] }, AS_OF);
    const accepted = { intake: external, shared: true, roadmap: roadmapFor(external, { externalRuns: true }) };
    const phases = phasesFrom(headOf(accepted.roadmap.roadmap).intents, head.facts.start).map((phase) =>
      ({ ...phase, targets: { ...phase.targets, run: 60 } }));
    const commitment = { modality: "strength", metric: "minutes", minimum: 20, timing: "weekly",
      why: "Retain practice.", expected: "Maintain strength.", review: "Check the next session.", tradeoff: "Compare {{strengthMean0}}." };
    const tradeoffs = Array.from({ length: 13 }, (_, i) => i < 4
      ? `${i}: ${"Compare like weeks. ".repeat(22)}{{strengthMean0}}. Only if comfortable.` : `Reason ${i}.`);
    const ask = asking(JSON.stringify({ phases: [{ ...phases[0], commitments: [commitment] }, ...phases.slice(1)], tradeoffs }));
    const tells: Tell[] = [{ kind: "clear-external-program", modality: "run" }];
    const shown = await readChanges({ raw, state: accepted, tells, said: "Plan running too.", askRedraw: ask });
    if (shown.status !== "read" || !shown.redraw) throw new Error(`No transfer: ${shown.status}`);
    const { candidate } = shown.redraw;
    const phrase = JSON.parse(ask.mock.calls[0]![0].prepared.body).brief.garmin.figures.strengthMean0.phrase;
    expect(candidate.tradeoffs).toEqual(tradeoffs.map((line) => line.replace("{{strengthMean0}}", phrase)));
    expect(candidate.tradeoffs![0]!.length).toBeGreaterThan(500);
    expect(candidate.phases[0]!.commitments).toEqual([{ ...commitment, tradeoff: `Compare ${phrase}.` }]);
    expect(candidate.evidence?.map(({ field }) => field)).toEqual(["phases.0.commitments.0.tradeoff", "tradeoffs.0", "tradeoffs.1", "tradeoffs.2", "tradeoffs.3"]);
    const applied = applyReply({ raw, state: accepted, tells, basis: shown.considered.basis, redraw: shown.redraw });
    if (applied.status !== "ready" || !applied.considered.revised) throw new Error(applied.status);
    expect(headOf(applied.considered.revised.roadmap).intents.map((phase) => phase.targets)).toEqual(phases.map((phase) => phase.targets));
    expect(applied.considered.revised.tradeoffs).toEqual(candidate.tradeoffs);
    expect(ask).toHaveBeenCalledOnce();
  });

  it("keeps complete explanations and the weeks the season was worked out from whatever day the export is of", async () => {
    const tradeoffs = Array.from({ length: 9 }, (_, index) => `${index}${"x".repeat(600)}`);
    const wordy = await redraw(asking(hyroxRedraw({ tradeoffs, assumptions: ["Fine.", 5, { no: 1 }] })));
    if (wordy.status !== "redrawn") throw new Error("not redrawn");
    expect(wordy.redraw.candidate.tradeoffs).toEqual(tradeoffs);
    expect(wordy.redraw.candidate.assumptions).toEqual(["Fine."]);
    // What the athlete did lately is read from the season and not from the day's export, which is a week on a day later.
    const weeksSent = async (day: string) => { const ask = asking(hyroxRedraw()); await redraw(ask, { raw: syntheticExport({ asOf: day }) }); return sentTo(ask).recentWeeksMinutes.weeks; };
    expect(await weeksSent("2027-01-20")).toEqual(await weeksSent(AS_OF));
    expect(await weeksSent(AS_OF)).toEqual(head.facts.recent.map((week) => Object.fromEntries(MODALITIES.map((key) => [key, week[key] ?? 0]))));
  });

  it("is a failure by its code when the model fails or its answer is not one, and what was paid for is counted", async () => {
    expect(await redraw(vi.fn<Ask>(async () => { throw new CoachProviderError("over_budget", "The cap would be exceeded."); }))).toEqual({ status: "failed", code: "over_budget", costUsd: 0 });
    expect(await redraw(vi.fn<Ask>(async () => { throw new Error("secret sk-1 in the message"); }))).toEqual({ status: "failed", code: "error", costUsd: 0 });
    expect(await redraw(asking("no", 0.07))).toEqual({ status: "failed", code: "not_read", costUsd: 0.07 });
  });

  it("asks nothing when the athlete has not chosen to share, when there is no season or date to work from, and when there is no training or no event to plan for", async () => {
    const ask = asking(hyroxRedraw());
    expect(await redraw(ask, { state: { ...state, shared: false } })).toEqual({ status: "stopped", reason: "not_shared" });
    expect(await redraw(ask, { state: { ...state, roadmap: null } })).toEqual({ status: "stopped", reason: "no_roadmap" });
    expect(await redraw(ask, { raw: {} })).toEqual({ status: "stopped", reason: "no_date" });
    expect(await redraw(ask, { raw: { exported_at: raw["exported_at"] } })).toEqual({ status: "stopped", reason: "no_history" });
    expect(await redraw(ask, { told: intakeOf([]) })).toEqual({ status: "stopped", reason: "no_event" });
    expect(await redraw(ask, { told: { goals: { main: "keep fit", events: [{ name: "Fun run", date: "2027-05-01", kind: "general", priority: "C", provenance: "reported" }] } } })).toEqual({ status: "stopped", reason: "no_event" });
    expect(ask).not.toHaveBeenCalled();
  });

  it("sends nothing of the athlete's sleep, heart rate variability, resting heart rate or stress, whatever their export holds", async () => {
    const withWatchHealth = { ...raw, wellness: [...(raw["wellness"] as Record<string, unknown>[]), { date: "2027-01-16", sleep_score: 77, hrv_ms: 55, resting_hr: 49, stress_level: 31, bodyweight_kg: 85 }], garmin_daily: [{ day: "2027-01-16", sleep_score: 77, hrv: 55, resting_hr: 49, stress: 31 }] };
    const ask = asking(hyroxRedraw());
    await redraw(ask, { raw: withWatchHealth });
    expect(ask.mock.calls[0]![0].prepared.body).not.toMatch(/sleep|hrv|resting_hr|restingHr|stress/i);
  });
});

describe("what an event asks, for an event the athlete changed where it stands", () => {
  const events = head.facts.events;
  const idOn = (date: string) => eventIdOf(events.find((event) => event.date === date)!);
  const dated = (list: readonly string[], withIds: boolean): EventDose[] => list.map((date) => ({ ...dose(date, `From ${date}.`), ...(withIds ? { eventId: idOn(date) } : {}) }));
  /** The season as it was kept before events had ids: no id on an event of its facts and none on a dose. */
  const kept = (withIds: boolean) => {
    const seeded = structuredClone(roadmap);
    const was = headOf(seeded.roadmap);
    if (!withIds) was.facts = { ...was.facts, events: was.facts.events.map((event) => Object.fromEntries(Object.entries(event).filter(([key]) => key !== "id")) as unknown as TrainingEvent) };
    was.doses = dated(["2027-04-16", "2027-06-06"], withIds);
    return { ...state, roadmap: seeded };
  };
  const move: Tell[] = [{ kind: "change-event", date: "2027-04-16", to: "2027-04-23" }];
  it.each([["run", 21.1, "Finish"], ["swim", 3.8, "Finish"], ["run", 1, "Under 5 minutes"]] as const)("reassesses a %s event at %s km with target %s even if the name and date stay fixed", async (kind, distanceKm, target) => {
    const date = "2027-06-06";
    const original = { kind: "add-event" as const, eventKind: kind, date, name: "Summer", distanceKm: 1, target: "Finish" };
    const before = toldOf([original]);
    const changed = { ...original, distanceKm, target };
    const seeded = kept(true);
    seeded.intake = before;
    const old = headOf(seeded.roadmap.roadmap);
    old.facts.events = eventsFromIntake(before);
    old.doses = [{ ...dose(date, "Original course.", kind), eventId: eventIdOf(old.facts.events.find((event) => event.date === date)!) }];
    expect(consider({ raw, intake: before, roadmap: seeded.roadmap, tells: [changed], today: AS_OF }).redraw).toBe(true);
    const ask = asking(JSON.stringify({ id: "updated", phases: [], doses: [dose(date, "Reassessed.", kind)] }));
    const result = await redraw(ask, { state: seeded, told: applyTell(before, changed, AS_OF) });
    expect(sentTo(ask).events.at(-1)).toMatchObject({ statedDistanceKm: distanceKm, statedTarget: target });
    expect(sentTo(ask).earlierDoses?.some((item) => item.event === date)).not.toBe(true);
    expect(result.status === "redrawn" && result.redraw.candidate.doses?.at(-1)?.why).toBe("Reassessed.");
  });
  const redrawn = async (over: Partial<Parameters<typeof redrawSeason>[0]>, text = hyroxRedraw()) => {
    const ask = asking(text);
    const result = await redraw(ask, over);
    if (result.status !== "redrawn") throw new Error(`not redrawn: ${JSON.stringify(result)}`);
    return { ask, doses: result.redraw.candidate.doses! };
  };

  it.each([["a dose kept before events had ids", false], ["a dose with the id of its event", true]])("carries %s to the new day of the event it is for, as it was said, and gives the coach that day and not its own for it", async (_what, withIds) => {
    const { ask, doses } = await redrawn({ state: kept(withIds), told: toldOf(move) }, hyroxRedraw({ doses: [dose("2027-04-23", "Written again."), dose("2027-06-06", "Reworded.")] }));
    expect(doses.map((entry) => [entry.event, entry.why])).toEqual([["2027-04-23", "From 2027-04-16."], ["2027-06-06", "From 2027-06-06."]]);
    expect(doses.map((entry) => entry.eventId)).toEqual([idOn("2027-04-16"), idOn("2027-06-06")]);
    expect(sentTo(ask).earlierDoses!.map((entry) => entry.event)).toEqual(["2027-04-23", "2027-06-06"]);
    // The coach is given the doses as it always was: by the day, with no id.
    expect(ask.mock.calls[0]![0].prepared.body).not.toMatch(/eventId|ev-[0-9a-f]{12}/);
  });

  it("is the coach's own dose, written for the day, and none kept, when the event on the day is not the one the dose was for", async () => {
    // The event was taken away and another told on its day: a new event, however it came.
    const { doses } = await redrawn({ state: kept(true), told: toldOf(moveHyrox) }, hyroxRedraw({ doses: [dose("2027-04-23", "From the new day.")] }));
    expect(doses.map((entry) => [entry.event, entry.why])).toEqual([["2027-06-06", "From 2027-06-06."], ["2027-04-23", "From the new day."]]);
    const gone = await redrawn({ state: kept(true), told: toldOf([{ kind: "remove-event", date: "2027-04-16" }]) });
    expect(gone.doses.map((entry) => entry.event)).toEqual(["2027-06-06"]);
    expect(sentTo(gone.ask).earlierDoses!.map((entry) => entry.event)).toEqual(["2027-06-06"]);
    // An event that is no longer planned for (priority C) keeps none.
    const ridden = await redrawn({ state: kept(true), told: toldOf([{ kind: "change-event", date: "2027-04-16", priority: "C" }]) });
    expect(ridden.doses.map((entry) => entry.event)).toEqual(["2027-06-06"]);
  });

  it("leaves what an event asks as it was, byte for byte, when another event is the one that moved", async () => {
    const stored = kept(true);
    const { doses, ask } = await redrawn({ state: stored, told: toldOf([{ kind: "change-event", date: "2027-06-06", to: "2027-06-13" }]) });
    const [before, after] = [headOf(stored.roadmap.roadmap).doses!.find((entry) => entry.event === "2027-04-16"), doses.find((entry) => entry.event === "2027-04-16")];
    expect(JSON.stringify(after)).toBe(JSON.stringify(before));
    expect(doses.find((entry) => entry.eventId === idOn("2027-06-06"))).toMatchObject({ event: "2027-06-13", why: "From 2027-06-06." });
    expect(sentTo(ask).earlierDoses!.map((entry) => entry.event)).toEqual(["2027-04-16", "2027-06-13"]);
  });

  it("takes the id of the event that was on its day for a dose kept before ids, so that only an event of that id keeps it", async () => {
    // A rename on the same day is the same event; the event told on the day another was taken away from is not.
    const { doses } = await redrawn({ state: kept(false), told: toldOf([{ kind: "change-event", date: "2027-04-16", name: "Singles" }]) });
    expect(doses.map((entry) => [entry.event, entry.eventId])).toEqual([["2027-04-16", idOn("2027-04-16")], ["2027-06-06", idOn("2027-06-06")]]);
    const replaced = await redrawn({ state: kept(false), told: toldOf([{ kind: "remove-event", date: "2027-04-16" }, { kind: "add-event", name: "HYROX Open", date: "2027-04-16", eventKind: "hyrox" }]) });
    expect(replaced.doses.map((entry) => entry.event)).toEqual(["2027-06-06"]);
  });

  it("is an id read from the event of the season's facts when a dose is read, and the id it was stored with when it has one", () => {
    const stored: TrainingEvent[] = [{ ...events[0]!, id: "ev-stored" }, events[1]!];
    const read = readDoses([dose("2027-04-16", "A."), dose("2027-06-06", "B.")], { ...head.facts, events: stored }).doses;
    expect(read.map((entry) => entry.eventId)).toEqual(["ev-stored", eventIdOf(events[1]!)]);
    const byHand = readDoses([dose("2027-04-16", "A.")], { ...head.facts, events: [{ date: "2027-04-16", name: "HYROX Open", kind: "hyrox", priority: "A" }] }).doses;
    expect(byHand[0]!.eventId).toBe(eventIdOf({ date: "2027-04-16", name: "HYROX Open" }));
  });
});
