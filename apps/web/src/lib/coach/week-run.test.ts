import { describe, expect, it, vi } from "vitest";
import { acceptCandidate, headOf, patchRoadmap } from "./accepted-roadmap";
import { athleteSkeleton, correctedPlanningFacts, roadmapChangeOf, roadmapFactsOf, type AthleteSkeleton } from "./athlete-skeleton";
import { parseRoadmapState, parseStoredNote, type CoachState, type RoadmapState } from "./coach-state";
import { recordEndsOf } from "./note-record";
import { CoachProviderError, type CoachResult } from "./provider";
import { MODALITIES } from "./progression-eval";
import { checkCandidate, hasSwimProgression, type PhaseIntent, type RoadmapCandidate } from "./roadmap-candidate";
import { EXPLANATION_CHARS } from "./figure";
import { syntheticExport } from "./synthetic-athlete";
import { applyTell, type Tell } from "./tell";
import { writeWeekNote, type Ask } from "./week-run";
import { bindRaceFocus, currentRacePlans, phaseRaceFocus, racePlanning, racePreparation, sourceOf } from "./competition-review";
import { eventsFromIntake } from "./events";
import { proposeSeason } from "./season-proposal";
import { parseWeeklyNote } from "./weekly-note";
import type { ActivityResult } from "./activity-result";
import { conversationOf, withoutCoachsWords } from "./conversation";
import { weekLayoutBrief } from "./week-layout";
import { practiceOf } from "./practice";
import { addDaysToYmd } from "../dates";

const FIRST = "2027-01-17";
const SECOND = "2027-01-24";
const intake = { goals: { main: "keep fit", events: [{ name: "HYROX Open", date: "2027-04-16", kind: "hyrox", provenance: "reported" }, { name: "300 km", date: "2027-09-04", kind: "ride", distanceKm: 300, provenance: "reported" }] } };

/** A proposal standing for what the coach writes: one phase for each phase of the athlete's own baseline, aiming for the minutes that phase ends on. */
function proposalFrom(built: AthleteSkeleton): RoadmapCandidate {
  const weeks = built.skeleton.weeks;
  const external = new Set(built.externalPrograms.map((program) => program.modality));
  const facts = roadmapFactsOf(built);
  const swimTarget = facts.swimming?.goalLongestSessionMetres ?? facts.swimming?.recentLongestSessionMetres ?? 0;
  return {
    id: "c1",
    phases: built.skeleton.phases.map((phase): PhaseIntent => {
      const last = weeks.filter((week) => week.phase === phase.index).at(-1)!;
      return {
        id: `p${phase.index}`, role: phase.kind, from: phase.startDate, until: phase.endDate, objective: `${phase.kind} from ${phase.startDate}`, basis: "assumed",
        targets: Object.fromEntries(MODALITIES.filter((modality) => !external.has(modality)).map((modality) => [modality, last.minutes[modality]])),
        ...(last.longRide !== undefined && !external.has("bike") ? { longRide: last.longRide } : {}),
        ...(hasSwimProgression(facts) && !external.has("swim") ? { longestSwimMetres: swimTarget } : {}),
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

it.each(["interpolated", "weekly"])("DC-K4: no change after missed cycling preserves every %s allocation and ride", async (shape) => {
  const built = athleteSkeleton(syntheticExport({ asOf: FIRST }), intake, { asOf: FIRST });
  const candidate = proposalFrom(built);
  const first = candidate.phases[0]!;
  const dates = built.skeleton.weeks.filter((row) => row.weekStart <= first.until);
  expect(dates).toHaveLength(3);
  first.targets.bike = 325;
  if (shape === "weekly") first.weekly = [{ modality: "bike", minutes: [315, 290, 325] }];
  first.longRide = 185;
  const facts = { ...roadmapFactsOf(built), level: { ...built.skeleton.baseline, bike: 220 } };
  const accepted = acceptCandidate(candidate, { at: FIRST, facts, baseline: built.skeleton });
  if (!accepted.accepted) throw new Error(accepted.reasons.join());
  const original = headOf(accepted.roadmap);
  expect(original.skeleton.weeks.slice(0, 3).map((row) => row.minutes.bike)).toEqual([shape === "weekly" ? 315 : 255, 290, 325]);
  let current = state({ roadmap: { roadmap: accepted.roadmap, assumptions: [], tradeoffs: [] } });
  for (const day of [SECOND, "2027-01-31"]) {
    const ask = asking(note({ change: null }));
    const result = await week(day, ask, current);
    if (result.status !== "done") throw new Error(JSON.stringify(result));
    const now = headOf(result.roadmap.roadmap);
    const remaining = original.skeleton.weeks.filter((entry) => entry.weekStart >= now.facts.start);
    expect(now.skeleton.weeks.map(({ minutes, longRide }) => ({ minutes, longRide })))
      .toEqual(remaining.map(({ minutes, longRide }) => ({ minutes, longRide })));
    expect(result.note.ahead[0]!.minutes.bike).toBe(day === SECOND ? 290 : 325);
    expect(result.note.last?.rows.find((row) => row.modality === "bike")?.did).toBe(0);
    expect(result.note.change).toBeUndefined();
    expect(JSON.parse(ask.mock.calls[0]![0].prepared.body).brief.training.weekly.observedTraining.at(-1).logged.bike).toBe(0);
    current = { ...current, roadmap: parseRoadmapState(JSON.parse(JSON.stringify(result.roadmap))) };
  }
});

it.each(["2027-01-24", "2027-01-31"])("DC-K4: a fitness block ending on Sunday is reviewed once, including a delayed note on %s", async (date) => {
  const block = { name: "Triathlon fitness", kind: "triathlon", triDistance: "half", date: SECOND, goal: true, horizon: true, provenance: "reported" };
  const goals = { goals: { events: [block, ...intake.goals.events] } };
  const ask = asking();
  const result = await week(date, ask, state({ intake: goals, roadmap: kept(FIRST, goals) }));
  if (result.status !== "done") throw new Error(result.status);
  const payload = JSON.parse(ask.mock.calls[0]![0].prepared.body);
  expect(payload.memory).toContainEqual(expect.objectContaining({ topic: "goal", data: expect.objectContaining({ name: block.name, horizon: true }) }));
  expect(payload.memory).not.toContainEqual(expect.objectContaining({ topic: "race", data: expect.objectContaining({ name: block.name }) }));
  expect(payload.brief.training.weekly.reviewGoals).toMatchObject([{ name: block.name, blockThrough: SECOND }]);
  expect(payload.brief.training.weekly.read.events.map((entry: { date: string }) => entry.date)).not.toContain(SECOND);
  const head = headOf(result.roadmap.roadmap);
  const weekStart = head.facts.start;
  expect(head.facts.events[0]).toMatchObject({ date: SECOND, goal: true, horizon: true });
  const practice = practiceOf(head.facts.events, weekStart, "build")!;
  const brief = weekLayoutBrief({ head, practice, weekStart, today: date, sessionLimits: [], unavailable: [] });
  expect(brief.training).toMatchObject({ week: { practice: { sessions: { run: 2, bike: 2, swim: 2 } },
    ongoingGoals: [{ name: block.name, course: { runKm: 21.1 }, blockThrough: SECOND }] } });
  const later = asking();
  const rolled = await week(addDaysToYmd(date, 7), later, state({ intake: goals, roadmap: result.roadmap }));
  if (rolled.status !== "done") throw new Error(rolled.status);
  expect(headOf(rolled.roadmap.roadmap).facts.events[0]).toMatchObject({ date: SECOND, horizon: true });
  const weekly = JSON.parse(later.mock.calls[0]![0].prepared.body).brief.training.weekly;
  expect(weekly).not.toHaveProperty("reviewGoals");
  expect(weekly.season.goalOutlook).toMatchObject([{ ongoing: block.name, legs: [{ modality: "swim" }, { modality: "bike" }, { modality: "run" }] },
    { event: "2027-04-16" }, { event: "2027-09-04" }]);
  expect(weekly.observedTraining.at(-1)).toMatchObject({ weekStart, planned: head.skeleton.weeks[0]!.minutes, logged: expect.any(Object) });
});

it("DC-K4: restores a reported ongoing goal after a legacy roll, but never a past race or a removed goal", async () => {
  const past = { name: "Early run", kind: "run", date: "2026-12-06", provenance: "reported" };
  const goal = { ...past, name: "Pool endurance", kind: "swim", date: "2027-01-03", goal: true, horizon: true };
  const goals = { goals: { events: [past, goal, ...intake.goals.events] } };
  const original = kept(FIRST);
  const result = await week(SECOND, asking(), state({ intake: goals, roadmap: original }));
  if (result.status !== "done") throw new Error(result.status);
  const current = headOf(result.roadmap.roadmap);
  expect(current.facts.events.map((event) => event.date)).toEqual([goal.date, ...intake.goals.events.map((event) => event.date)]);
  expect(headOf(original.roadmap).facts.events).not.toContainEqual(expect.objectContaining({ date: goal.date }));
  const removed = applyTell(goals, { kind: "remove-event", date: goal.date }, SECOND);
  const change = roadmapChangeOf(athleteSkeleton(syntheticExport({ asOf: SECOND }), removed, { asOf: SECOND, start: current.facts.start }), current.id, SECOND);
  expect(patchRoadmap(result.roadmap.roadmap, change)).toMatchObject({ committed: false, reason: "needs-candidate" });
});

it("DC-K4: reviews a held sport when due, including a skipped note, without treating a prior hypothesis as evidence", async () => {
  const current = state();
  const head = headOf(current.roadmap!.roadmap);
  const review = { modality: "hyrox" as const, weekStart: "2027-01-25", criterion: "Compare the run after stations with fresh running." };
  head.intents[0]!.followUps = [review];
  const check = async (date: string, input: CoachState) => {
    const ask = asking();
    const result = await week(date, ask, input);
    if (result.status !== "done") throw new Error(result.status);
    const body = ask.mock.calls[0]![0].prepared.body;
    expect(withoutCoachsWords(body)).not.toContain(review.criterion);
    return { due: JSON.parse(body).brief.training.weekly.followUps, next: { ...input, roadmap: result.roadmap } };
  };
  const early = await check(SECOND, current);
  expect(early.due).toBeUndefined();
  const due = await check("2027-01-31", early.next);
  expect(due.due).toEqual([review]);
  expect((await check("2027-02-07", due.next)).due).toBeUndefined();
  expect((await check("2027-02-07", current)).due).toEqual([review]);
});

it("DC-K4: carries the same return evidence from a weekly note into a proposed season change without applying it", async () => {
  const before = state();
  const raw = syntheticExport({ asOf: SECOND, noRunsFrom: "2027-01-18" });
  const weekly = asking(note({ change: "Ease back into running." }));
  const outcome = await writeWeekNote({ raw, state: before, ask: weekly });
  if (outcome.status !== "done") throw new Error(outcome.status);
  const comparison = JSON.parse(weekly.mock.calls[0]![0].prepared.body).brief.training.weekly.rebuildReview;
  expect(comparison.sports).toContainEqual(expect.objectContaining({ modality: "run", weeksWithoutSportLogged: 1 }));
  const snapshot = structuredClone(outcome.roadmap);
  const proposed = async (fetched: string) => {
    const ask = asking("{}");
    const record = { ...raw, garmin_activities: (raw.garmin_activities as object[]).map((activity) =>
      ({ ...activity, fetched_at: `${fetched}T12:00:00Z` })) };
    await proposeSeason({ raw: record, state: { ...before, roadmap: outcome.roadmap }, ask, suggestion: outcome.note.change!, day: (date) => date });
    return JSON.parse(ask.mock.calls[0]![0].prepared.body).brief.training.roadmap.rebuildReview;
  };
  expect(await proposed(SECOND)).toEqual(comparison);
  expect(await proposed(FIRST)).toBeUndefined();
  expect(outcome.roadmap).toEqual(snapshot);
});

it("DC-K4: shows accepted sessions alongside the original season and log, never a pending replacement or stale sync", async () => {
  const current = state();
  const prior = structuredClone(current);
  const weekStart = "2027-01-18";
  const layout = (status: string, minutes: number) => ({ status, weekStart, layout: { weekStart, reasons: [],
    days: { Mon: [{ modality: "run" as const, intensity: "easy" as const, title: "Steady", minutes }],
      Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [] } } });
  const raw = syntheticExport({ asOf: SECOND, noRunsFrom: weekStart });
  const read = async (stale: boolean) => {
    const ask = asking();
    const result = await writeWeekNote({ raw, state: current, ask, layouts: [layout("approved", 25), layout("pending", 60)],
      ...(stale && { record: { endsOn: SECOND } }) });
    if (result.status !== "done") throw new Error(result.status);
    return JSON.parse(ask.mock.calls[0]![0].prepared.body).brief.training.weekly;
  };
  const complete = await read(false);
  expect(complete.observedTraining).toMatchObject([{ weekStart, planned: headOf(prior.roadmap!.roadmap).skeleton.weeks[0]!.minutes,
    acceptedLayout: { run: 25 }, logged: { run: 0 } }]);
  expect(complete.rebuildReview.sports).toContainEqual(expect.objectContaining({ modality: "run",
    recent: expect.arrayContaining([expect.objectContaining({ weekStart, acceptedMinutes: 25 })]) }));
  const stale = await read(true);
  expect(stale).not.toHaveProperty("observedTraining");
  expect(stale).not.toHaveProperty("aheadOfPlan");
  expect(stale).not.toHaveProperty("decisions");
  expect(current).toEqual(prior);
});

it("DC-K4: carries only observation-linked decision advice into later planning without changing the plan", async () => {
  const initial = state();
  const decision = { modality: "strength", metric: "sessions", timing: "weekly", minimum: 2,
    why: "Space the lifts.", expected: "Repeat the main lifts comfortably.", review: "Compare working sets." } as const;
  headOf(initial.roadmap!.roadmap).intents[0]!.commitments = [decision];
  const reason = "Compare the next comparable session before changing the load.";
  const ask = asking(note({ decisionReviews: [
    { ref: "d0", action: "unknown", reason, logged: { value: 777 } },
    { ref: "invented", action: "progress", reason: "Unsupported." },
  ] }));
  const result = await week(SECOND, ask, initial);
  expect(JSON.parse(ask.mock.calls[0]![0].prepared.body).brief.training.weekly.decisionHistory)
    .toContainEqual(expect.objectContaining({ ref: "d0", decision, weekStart: "2027-01-18" }));
  if (result.status !== "done") throw new Error(result.status);
  const stored = parseStoredNote(JSON.parse(JSON.stringify(result.note)))!;
  expect(stored.decisionReviews).toHaveLength(1);
  expect(stored.decisionReviews![0]!.logged.value).not.toBe(777);
  const conversation = conversationOf([{ id: "n", createdAt: SECOND, status: "done", forDay: SECOND, error: null, costUsd: 0, note: stored }], []);
  expect(conversation?.yourEarlierNotes[0]?.decisionReviews?.[0]).toMatchObject({ reason, decision, action: "unknown" });
  expect(withoutCoachsWords(JSON.stringify({ brief: { training: { weekly: { conversation } } } }))).not.toContain(reason);
  expect(headOf(result.roadmap.roadmap).intents[0]!.commitments).toEqual([decision]);
});

describe("competition follow-through", () => {
  const race: ActivityResult = {
    kind: "activity-result", activityId: "78541022", date: SECOND, startedAt: `${SECOND}T09:00:00.000Z`, time: "09:00",
    originalSport: "running", recordedAs: "run", recordedSeconds: 3600, modality: "hyrox", title: "Winter pairs",
    competition: true, finish: "59:50", details: [{ label: "Division", value: "Pairs" }],
    splits: [{ label: "Run 1", time: "5:30" }, { label: "Pull", time: "3:00" }, { label: "Run 2", time: "5:40" },
      { label: "Carry", time: "2:00" }, { label: "Run 3", time: "6:35" }],
  };
  const review = { ref: "race0", decision: "act", strength: "You held your rhythm through {{race0Split2}}.",
    development: "{{race0Difference0}} after the carry; the split alone cannot establish why.",
    next: "After recovery, practise a solo carry into an easy run.", check: "Compare equal-distance repeats at the same effort." };
  const report = { raceReviews: [review], change: "Plan a controlled transition practice." };
  it("held out: a reported race can inform an ongoing objective after block end without making its intervention evergreen", async () => {
    const goal = { kind: "hyrox", goal: true, horizon: true, name: "Station skill", date: FIRST, provenance: "reported" };
    const told = { goals: { events: [goal, intake.goals.events[1]] }, activityResults: [race] };
    const ask = asking(note(report));
    const result = await week(SECOND, ask, state({ intake: told, roadmap: kept(FIRST, told) }));
    if (result.status !== "done") throw new Error(JSON.stringify(result));
    expect(ask.mock.calls[0]![0].prepared.payload.brief?.training).toMatchObject({ weekly: {
      races: [{ nextEvent: { name: goal.name, blockThrough: FIRST } }],
    } });
    const use = (date: string) => racePlanning(result.roadmap.raceReviews, told, eventsFromIntake(told), date);
    expect(use("2027-01-31")).toMatchObject([{ next: review.next }]);
    goal.date = "2027-03-14";
    expect(use("2027-01-31")).toMatchObject([{ next: review.next }]);
    expect(use("2027-05-16")).toEqual([]);
  });
  const strategy = { ref: "start0", expectation: "Aim to hold an even effort in the winter pairs.", premise: "Comparable solo station times are unknown.",
    pacing: "Start at the effort you rehearsed.", nutrition: "Use your practised drinks.", taper: "Shorten the final practice." };

  it("carries a dated race-week expectation into the result and retains the lesson for the next block (DC-K4)", async () => {
    const told = { goals: { ...intake.goals, events: [
      { name: race.title, date: SECOND, kind: "hyrox", priority: "A", provenance: "reported" }, ...intake.goals.events,
    ] } };
    const initial = "2027-01-10";
    const prepare = asking(note({ racePlans: [strategy] }));
    const first = await week(FIRST, prepare, { shared: true, intake: told, roadmap: kept(initial, told) });
    if (first.status !== "done") throw new Error(JSON.stringify(first));
    expect(prepare).toHaveBeenCalledOnce();
    expect(parseWeeklyNote(note(), prepare.mock.calls[0]![0].prepared.payload.brief)).toHaveProperty("errors");
    expect(first.note.summary).toContain(strategy.pacing);
    const restored = parseRoadmapState(JSON.parse(JSON.stringify(first.roadmap)))!;
    expect(restored.racePlans).toMatchObject([{ writtenOn: FIRST, event: SECOND, stage: "race week", expectation: strategy.expectation }]);
    const events = eventsFromIntake(told);
    expect(racePreparation(events, restored.racePlans!, FIRST)).toEqual([]);
    expect(currentRacePlans(restored.racePlans, events.map((entry) => ({ ...entry, target: "Changed" })), FIRST)).toEqual([]);
    const lesson = "The finish was less even than expected; rehearse the transition again before increasing effort.";
    const ask = asking(note({ raceReviews: [{ ...review, lesson }] }));
    const result = await week(SECOND, ask, { shared: true, intake: { ...told, activityResults: [race] }, roadmap: restored });
    if (result.status !== "done") throw new Error(JSON.stringify(result));
    const brief = ask.mock.calls[0]![0].prepared.payload.brief;
    expect(brief?.training).toMatchObject({ weekly: { races: [{ prior: { expectation: strategy.expectation, writtenOn: FIRST } }] } });
    expect(brief?.training).toMatchObject({ weekly: { postRace: { recoveryFrom: "2027-01-25", returnFrom: "2027-02-01" } } });
    expect(parseWeeklyNote(note(report), brief)).toHaveProperty("errors");
    expect(result.note.summary).toContain(lesson);
    expect(result.roadmap.raceReviews?.[0]?.lesson).toBe(lesson);
    const next = racePreparation(events, [], "2027-04-01", { activityResults: [race] }, result.roadmap.raceReviews);
    expect(next).toMatchObject([{ learning: [{ lesson, reportedFinish: race.finish }] }]);
    expect(racePreparation(events, [], "2027-04-01", {}, result.roadmap.raceReviews)[0]).not.toHaveProperty("learning");
  });

  it("held out: excludes fitness horizons and distant starts, then rechecks only in race week", () => {
    const event = { date: "2027-02-07", kind: "ride" as const, priority: "A" as const, distanceKm: 90 };
    expect(racePreparation([event], [], "2027-01-09")).toEqual([]);
    expect(racePreparation([{ ...event, goal: true }], [], FIRST)).toEqual([]);
    const [request] = racePreparation([event], [], FIRST);
    expect(request?.stage).toBe("prepare");
    const plans = [{ ...strategy, key: request!.key, event: event.date, writtenOn: FIRST, stage: "prepare" as const }];
    expect(racePreparation([event], plans, SECOND)).toEqual([]);
    expect(racePreparation([event], plans, "2027-01-31")).toMatchObject([{ stage: "race week", previous: { writtenOn: FIRST } }]);
    expect(racePreparation([event], plans, event.date)).toEqual([]);
  });
  const base = syntheticExport({ asOf: SECOND });
  const raw = { ...base, garmin_activities: [...base.garmin_activities as unknown[], {
    garmin_activity_id: Number(race.activityId), sport: race.originalSport, started_at: race.startedAt, duration_s: race.recordedSeconds,
  }] };

  it("refreshes the carried level from a confirmed correction without changing the accepted week or double-counting", async () => {
    const original = await writeWeekNote({ raw, state: state(), ask: asking() });
    if (original.status !== "done") throw new Error(original.status);
    const facts = headOf(original.roadmap.roadmap).facts;
    const before = structuredClone(facts);
    const told = { activityResults: [race] };
    const updated = correctedPlanningFacts(facts, raw, told);
    expect(updated.level!.run).toBe((facts.level!.run ?? 0) - 60);
    expect(updated.level!.hyrox).toBe((facts.level!.hyrox ?? 0) + 60);
    expect(correctedPlanningFacts(updated, raw, told)).toBe(updated);
    expect(correctedPlanningFacts(facts, base, told)).toBe(facts);
    expect(facts).toEqual(before);
  });

  it("DC-K4: an explained practice supersedes monitoring only while its answer and recording stand", () => {
    const source = sourceOf(race);
    const told = { activityResults: [race] };
    const context = [{ ref: source, date: SECOND, title: race.title, answer: { decision: "monitor" as const, quote: "I lost my rhythm", on: SECOND } }];
    const original = headOf(state().roadmap!.roadmap);
    const why = "Observe the transition in ordinary practice without adding a separate test. ".repeat(5) + "Stop if it changes your stride.";
    const phase = { ...original.intents[0]!, raceFocus: { source, why } };
    expect(bindRaceFocus([phase], racePlanning([], told, [], SECOND))).toBe(false);
    expect(bindRaceFocus([phase], racePlanning([], told, [], SECOND, [], context))).toBe(true);
    expect(phaseRaceFocus(phase, told, context)).toMatchObject({ quote: context[0]!.answer.quote, why });
    const candidate = { id: "review", phases: [phase, ...original.intents.slice(1)] };
    expect(checkCandidate(candidate, original.facts)).toEqual([]);
    const tooLong = { ...phase, raceFocus: { source, why: "x".repeat(EXPLANATION_CHARS + 1) } };
    expect(bindRaceFocus([tooLong], racePlanning([], told, [], SECOND, [], context))).toBe(false);
    expect(checkCandidate({ ...candidate, phases: [tooLong, ...original.intents.slice(1)] }, original.facts)).not.toEqual([]);
    expect(phaseRaceFocus(phase, {}, context)).toBeUndefined();
    context[0]!.answer.quote = "Actually, we waited.";
    expect(phaseRaceFocus(phase, told, context)).toBeUndefined();
  });

  it("DC-K4: replaces the watch run once, debriefs the signed split change and carries it into the next proposal", async () => {
    const original = state();
    const before = await writeWeekNote({ raw, state: original, ask: asking() });
    const told = { ...intake, activityResults: [race] };
    const ask = asking(note(report));
    const result = await writeWeekNote({ raw, state: { ...original, intake: told }, ask, efforts: [
      { date: SECOND, recordedAt: `${SECOND}T12:00:00Z`, activityId: race.activityId, modality: "run", minutes: 60, rpe: 9 },
    ] });
    if (result.status !== "done" || before.status !== "done") throw new Error(JSON.stringify(result));
    const minutes = (rows: typeof result.note.last, sport: string) => rows!.rows.find((row) => row.modality === sport)!.did;
    expect(minutes(result.note.last, "run")).toBe(minutes(before.note.last, "run") - 60);
    expect(minutes(result.note.last, "hyrox")).toBe(minutes(before.note.last, "hyrox") + 60);
    const call = ask.mock.calls[0]![0];
    expect(call.prepared.body).not.toContain(race.activityId);
    const weekly = JSON.parse(call.prepared.body).brief.training.weekly;
    expect(weekly.races).toMatchObject([{ statedEffort: { rpe: 9, source: "tapped" }, recorded: { countedAs: "hyrox", minutes: 60 }, nextEvent: { date: "2027-04-16", kind: "hyrox" },
      comparisons: [{ earlierMeanSeconds: 335, differenceSeconds: 60, last: { after: "Carry" } }] }]);
    expect(weekly.season).not.toHaveProperty("preparation");
    expect(result.note.summary).toContain("Run 3 was 60 seconds longer");
    expect(result.note.summary).toContain(review.next);
    expect(result.note.evidence).toMatchObject([{ basis: "stated", value: 340 }, { basis: "derived", value: 60 }]);
    expect(result.note.numbersNotGiven).toEqual([]);
    const restored = parseRoadmapState(JSON.parse(JSON.stringify(result.roadmap)))!;
    const seasonAsk = asking(JSON.stringify({ id: "kept", phases: [] }));
    await proposeSeason({ raw, state: { ...original, intake: told, roadmap: restored }, suggestion: result.note.change!, ask: seasonAsk, day: String });
    const season = JSON.parse(seasonAsk.mock.calls[0]![0].prepared.body).brief.training.roadmap;
    expect(season.raceReviews).toMatchObject([{ next: review.next, check: review.check, goal: "2027-04-16" }]);
    expect(racePlanning(restored.raceReviews, intake, eventsFromIntake(intake), SECOND)).toEqual([]);
    const changed = { ...told, activityResults: [{ ...race, finish: "58:00" }] };
    expect(JSON.stringify(racePlanning(restored.raceReviews, changed, eventsFromIntake(told), SECOND))).not.toContain(review.next);
    expect(racePlanning(restored.raceReviews, told, eventsFromIntake(told), "2027-04-17")).toEqual([]);
    const later = asking();
    const following = await week("2027-01-31", later, { ...original, intake: told, roadmap: restored });
    expect(following.status).toBe("done");
    expect(JSON.parse(later.mock.calls[0]![0].prepared.body).brief.training.weekly).not.toHaveProperty("races");
  });

  it("DC-K4: asks without prescribing, and keeps a later answer ahead of an older interpretation", async () => {
    const told = { ...intake, activityResults: [race] };
    const question = "What happened on the final run?";
    const askReview = { ref: review.ref, strength: review.strength, development: review.development, decision: "ask", question };
    const ask = asking(note({ questions: [], raceReviews: [askReview] }));
    const result = await writeWeekNote({ raw, state: state({ intake: told }), ask });
    if (result.status !== "done") throw new Error(JSON.stringify(result));
    expect(result.note.questions).toEqual([question]);
    expect(result.note.summary).not.toContain(question);
    const stored = parseRoadmapState(JSON.parse(JSON.stringify(result.roadmap)))!.raceReviews!;
    expect(stored[0]).not.toHaveProperty("next");
    const brief = ask.mock.calls[0]![0].prepared.payload.brief;
    expect(parseWeeklyNote(note({ raceReviews: [{ ...review, ...askReview }] }), brief)).toHaveProperty("errors");
    const events = eventsFromIntake(told);
    expect(racePlanning(stored, told, events, SECOND)).toMatchObject([{ decision: "ask" }]);
    for (const [quote, decision] of [["I waited for my partner", "dismiss"], ["I'm unsure", "monitor"], ["I keep fading after carries", "act"]] as const) {
      const context = [{ ref: stored[0]!.source, title: race.title, date: SECOND, question, answer: { on: SECOND, quote, decision } }];
      expect(racePlanning(stored, told, events, SECOND, [], context)).toMatchObject([{ decision, answer: { quote } }]);
      const nextAsk = asking(note({ questions: [], raceReviews: [{ ...review, decision: "act" }] }));
      await writeWeekNote({ raw, state: state({ intake: told }), ask: nextAsk,
        conversation: { yourEarlierNotes: [], theyWrote: [], performance: context } });
      const nextBrief = nextAsk.mock.calls[0]![0].prepared.payload.brief;
      expect(parseWeeklyNote(note(report), nextBrief)).toHaveProperty(decision === "act" ? "note" : "errors");
      expect(parseWeeklyNote(note({ raceReviews: [askReview] }), nextBrief)).toHaveProperty("errors");
    }
  });

  it("rejects an omitted debrief, an invented reference and another race's evidence", async () => {
    const ask = asking(note(report));
    await writeWeekNote({ raw, state: state({ intake: { ...intake, activityResults: [race] } }), ask });
    const brief = ask.mock.calls[0]![0].prepared.payload.brief;
    expect(parseWeeklyNote(note(), brief)).toHaveProperty("errors");
    for (const strength of ["Good race.", "{{race0Split999}}", "{{race1Split0}}"]) {
      expect(parseWeeklyNote(note({ raceReviews: [{ ...review, strength, development: "Check again." }] }), brief)).toHaveProperty("errors");
    }
  });

  it("held out: a faster final swim leg reverses the comparison; no station is assumed", async () => {
    const swim = { ...race, title: "Lake swim", modality: "swim", splits: [{ label: "Lap 1", time: "6:00" }, { label: "Lap 2", time: "5:40" }] };
    const ask = asking(note({ raceReviews: [{ ...review, strength: "{{race0Difference0}}.", development: "Compare the courses before attributing that to fitness.", next: "Practise pacing.", check: "Time equal laps." }] }));
    const result = await writeWeekNote({ raw, state: state({ intake: { ...intake, activityResults: [swim] } }), ask });
    if (result.status !== "done") throw new Error(result.status);
    expect(result.note.summary).toContain("Lap 2 was 20 seconds shorter");
    expect(result.roadmap.raceReviews![0]).not.toHaveProperty("goal");
  });
});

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
    expect(call.system).toContain("You do not change the plan yourself");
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

  it("reviews the last event once without inventing a successor or offering another plan", async () => {
    const ask = asking(note({ change: "Build again.", suggestion: "Plan a race." }));
    const before = state();
    const result = await week("2027-09-05", ask, before);
    if (result.status !== "done") throw new Error(result.status);
    expect(result.note).toMatchObject({ ahead: [], suggestion: null, last: { weekStart: "2027-08-30" } });
    expect(result.note.change).toBeUndefined();
    expect(result.roadmap.roadmap.revisions).toEqual(before.roadmap!.roadmap.revisions);
    expect(JSON.parse(ask.mock.calls[0]![0].prepared.body).brief.training.weekly).toMatchObject({ ahead: [], read: { nextWeek: null }, season: { phases: [] } });
    for (const day of ["2027-09-12", "2028-02-06"]) expect(await week(day, ask, { ...before, roadmap: result.roadmap })).toEqual({ status: "nothing_new" });
    expect(ask).toHaveBeenCalledTimes(1);
    // Until then there is an event ahead, and the note is carried forward or refused as it always was.
    expect(await week("2027-09-03", asking())).not.toMatchObject({ reason: "season_over" });
  });

  it("tells the coach what the athlete has done above the plan once three building weeks in a row have gone by, review after review, though each review keeps only the weeks from the last", async () => {
    const told = applyTell(intake, { kind: "weekly-hours", hours: 4 } satisfies Tell, FIRST);
    let current = state({ intake: told, roadmap: kept(FIRST, told) });
    const brief = (ask: ReturnType<typeof asking>) => (JSON.parse(ask.mock.calls[0]![0].prepared.body) as { brief: { training: { weekly: { aheadOfPlan?: { weeks: number } } } } }).brief.training.weekly;
    const seen: (number | null)[] = [];
    for (const day of ["2027-01-24", "2027-01-31", "2027-02-07", "2027-02-14", "2027-02-21"]) {
      const ask = asking();
      const result = await week(day, ask, current);
      if (result.status !== "done") throw new Error(`${day}: ${JSON.stringify(result)}`);
      seen.push(brief(ask).aheadOfPlan?.weeks ?? null);
      current = { ...current, roadmap: result.roadmap };
    }
    // The first two reviews have fewer than three weeks to read, and no revision ever holds three complete weeks of its own.
    expect(seen.slice(0, 2)).toEqual([null, null]);
    expect(seen.slice(2)).toContain(3);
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

  it("renders measurements from the shared week and records their source, not a model-supplied value", async () => {
    const result = await week(SECOND, asking(note({ summary: "{{logged}}; {{vsPlan}}.", evidence: [{ value: 999 }], suggestion: "Keep {{next}}." })));
    if (result.status !== "done") throw new Error(result.status);
    const logged = result.note.last!.rows.reduce((sum, row) => sum + row.did, 0);
    expect(result.note.summary).toContain(`${logged} minutes`);
    expect(result.note.evidence).toMatchObject([
      { field: "summary", metric: "logged", period: result.note.last!.weekStart, value: logged, basis: "measured", unit: "min" },
      { field: "summary", metric: "vsPlan", unit: "%", basis: "derived" },
      { field: "suggestion", metric: "next", period: result.note.ahead[0]!.weekStart, value: result.note.ahead[0]!.total },
    ]);
    expect(result.note.numbersNotGiven).toEqual([]);
  });

  it("rejects unknown or malformed measurement references, counting the billed reply", async () => {
    for (const summary of ["{{__proto__}}", "{{memory.0}}", "{{logged}"]) {
      expect(await week(SECOND, asking(note({ summary })))).toMatchObject({ status: "failed", code: "not_read", costUsd: 0.3 });
    }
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

  it("gives the coach the runs set elsewhere and the ones told for the weeks ahead, and nothing of them when the runs are the athlete's own", async () => {
    const withRuns = { ...intake, runSchedule: { source: "Runna", days: [{ day: "Wed", kind: "quality" }, { day: "Sat", kind: "long" }], provenance: "reported" }, toldRuns: [{ date: "2027-01-02", text: "too old" }, { date: "2027-01-30", text: "90 min long run" }, { date: "2027-03-01", text: "too far" }] };
    const ask = asking();
    await week(SECOND, ask, state({ intake: withRuns, roadmap: kept(FIRST, withRuns) }));
    const runs = (JSON.parse(ask.mock.calls[0]![0].prepared.body) as { brief: { training: { weekly: { runs?: unknown } } } }).brief.training.weekly.runs;
    expect(runs).toEqual({ setElsewhere: true, by: "Runna", days: [{ day: "Wed", kind: "quality" }, { day: "Sat", kind: "long" }], told: [{ date: "2027-01-30", text: "90 min long run" }] });
    const own = asking();
    await week(SECOND, own);
    expect((JSON.parse(own.mock.calls[0]![0].prepared.body) as { brief: { training: { weekly: Record<string, unknown> } } }).brief.training.weekly).not.toHaveProperty("runs");
    expect(own.mock.calls[0]![0].prepared.payload.brief).toMatchObject({
      training: { weekly: { running: { plannedBy: "Coach" } } }, garmin: { running: { recentRuns: expect.any(Array) } },
    });
    expect(ask.mock.calls[0]![0].prepared.payload.brief?.garmin).not.toHaveProperty("running");
  });
  it("gives the coach the efforts the athlete rated, on their watch and in the app, each once with where it came from, and nothing of them when none was rated", async () => {
    const raw = syntheticExport({ asOf: SECOND }) as { garmin_activities: { started_at: string; sport: string; summary: Record<string, unknown> }[] };
    // 13 January 2027 is a Wednesday: the watch holds a rating of 7 for the run of that day.
    raw.garmin_activities.find((row) => row.sport === "running" && row.started_at.startsWith("2027-01-13"))!.summary["directWorkoutRpe"] = 70;
    const tapped = (activityId: string, rpe: number | null, date: string) => ({ activityId, rpe, date, modality: "run" as const, minutes: 50, recordedAt: `${date}T20:00:00.000Z` });
    const ask = asking();
    await writeWeekNote({ raw, state: state(), ask, efforts: [tapped("5", 9, "2027-01-08"), tapped("6", null, "2027-01-10")] });
    const weekly = (JSON.parse(ask.mock.calls[0]![0].prepared.body) as { brief: { training: { weekly: Record<string, unknown> } } }).brief.training.weekly;
    expect(ask.mock.calls[0]![0].system).toContain("weekly.effortRatings");
    expect(weekly["effortRatings"]).toEqual({
      basis: "stated",
      sessions: [{ date: "2027-01-08", modality: "run", minutes: 50, rpe: 9, source: "tapped" }, { date: "2027-01-13", modality: "run", minutes: 40, rpe: 7, source: "watch" }],
      byModality: [{ modality: "run", recent: { sessions: 2, median: 8 }, before: { sessions: 0, median: null } }],
    });
    const none = asking();
    await week(SECOND, none);
    expect(none.mock.calls[0]![0].system).not.toContain("weekly.effortRatings");
    expect(none.mock.calls[0]![0].task).toBe(ask.mock.calls[0]![0].task);
    expect((JSON.parse(none.mock.calls[0]![0].prepared.body) as { brief: { training: { weekly: Record<string, unknown> } } }).brief.training.weekly).not.toHaveProperty("effortRatings");
  });
});

describe("the weekly note starts the weeks ahead in the week in progress", () => {
  const done = (result: Awaited<ReturnType<typeof week>>) => { if (result.status !== "done") throw new Error(`expected a note, got ${JSON.stringify(result)}`); return result; };
  const startOf = (result: ReturnType<typeof done>) => headOf(result.roadmap.roadmap).facts.start;
  /** The plan as an earlier note left it when written before the week was over: moved to `start`, with the weeks before it dropped. */
  const movedTo = (s: CoachState, asOf: string, start: string): CoachState => {
    const built = athleteSkeleton(syntheticExport({ asOf }), intake, { asOf, start });
    const moved = patchRoadmap(s.roadmap!.roadmap, roadmapChangeOf(built, headOf(s.roadmap!.roadmap).id, asOf));
    if (!moved.committed) throw new Error(`refused: ${moved.reason}`);
    return { ...s, roadmap: { ...s.roadmap!, roadmap: moved.roadmap } };
  };

  it("starts them on the Monday of the week the note is written in, and on the Monday after when it is written on the Sunday that ends it", async () => {
    // The plan starts on Monday the 18th: its first week is over on the 24th, the second on the 31st.
    const days: [string, string][] = [["2027-01-24", "2027-01-25"], ["2027-01-25", "2027-01-25"], ["2027-01-27", "2027-01-25"], ["2027-01-30", "2027-01-25"], ["2027-01-31", "2027-02-01"]];
    for (const [day, start] of days) {
      const result = done(await week(day, asking()));
      expect([day, startOf(result), result.note.ahead[0]?.weekStart]).toEqual([day, start, start]);
    }
    // The same when the watch's record ends in an earlier week: the weeks ahead do not start from where the record ends.
    const early = done(await writeWeekNote({ raw: syntheticExport({ asOf: "2027-02-03" }), state: state(), ask: asking(), record: { endsOn: "2027-01-20" } }));
    expect(startOf(early)).toBe("2027-02-01");
  });

  it("gives a note written on the Monday the weeks the Sunday evening's would have given", async () => {
    const totals = (result: ReturnType<typeof done>) => headOf(result.roadmap.roadmap).skeleton.weeks.map((entry) => [entry.weekStart, entry.total]);
    expect(totals(done(await week("2027-01-25", asking())))).toEqual(totals(done(await week("2027-01-24", asking()))));
  });

  it("does the same for another plan and other days (held-out)", async () => {
    // Kept on a Thursday, starting on Monday 8 February.
    const planned = state({ roadmap: kept("2027-02-04") });
    expect(headOf(planned.roadmap!.roadmap).facts.start).toBe("2027-02-08");
    for (const [day, start] of [["2027-02-17", "2027-02-15"], ["2027-02-21", "2027-02-22"], ["2027-02-16", "2027-02-15"]] as const) expect([day, startOf(done(await week(day, asking(), planned)))]).toEqual([day, start]);
  });

  it("takes a plan back that an earlier note moved past the week in progress, and carries it forward again from that week", async () => {
    const dropped = movedTo(state(), "2027-01-25", "2027-02-01");
    expect(headOf(dropped.roadmap!.roadmap).facts.start).toBe("2027-02-01");
    const ask = asking();
    const result = done(await week("2027-01-25", ask, dropped));
    expect(result.roadmap.roadmap.revisions.map((entry) => entry.id)).toEqual(["r1", "r2"]);
    expect(headOf(result.roadmap.roadmap)).toMatchObject({ id: "r2", parent: "r1", cause: { kind: "rebase" }, facts: { start: "2027-01-25" } });
    expect(result.note).toMatchObject({ roadmap: { from: "r1", to: "r2" } });
    expect(result.note.ahead[0]?.weekStart).toBe("2027-01-25");
    expect(result.note.last?.weekStart).toBe("2027-01-18");
  });

  it("takes back the same plan for another athlete and another week (held-out)", async () => {
    const dropped = movedTo(state({ roadmap: kept("2027-02-04") }), "2027-02-16", "2027-02-22");
    const result = done(await week("2027-02-16", asking(), dropped));
    expect(startOf(result)).toBe("2027-02-15");
    expect(result.roadmap.roadmap.revisions).toHaveLength(2);
  });

  it("leaves the plan as it is when it starts where a note written that day would start it", async () => {
    // Moved to the 1st of February, which is where a note written on the Sunday the 31st puts it: there is nothing to take back, and no week of it is over.
    const ask = asking();
    expect(await week("2027-01-31", ask, movedTo(state(), "2027-01-31", "2027-02-01"))).toEqual({ status: "nothing_new" });
    expect(ask).not.toHaveBeenCalled();
  });
});

describe("the weekly note when the watch's record ends before the week does", () => {
  const brief = (ask: ReturnType<typeof asking>) => (JSON.parse(ask.mock.calls[0]![0].prepared.body) as { brief: { garmin?: { endsOn?: string }; training: { weekly: { lived: { weekStart: string }[]; read?: unknown } } } }).brief;
  const run = (raw: Record<string, unknown>, ask: Ask, record?: { endsOn: string }, s: CoachState = state()) => writeWeekNote({ raw, state: s, ask, ...(record ? { record } : {}) });
  const done = (result: Awaited<ReturnType<typeof run>>) => { if (result.status !== "done") throw new Error(`expected a note, got ${JSON.stringify(result)}`); return result; };
  /** What the first of the weeks ahead holds of one kind of training. */
  const firstAhead = (result: ReturnType<typeof done>, key: "run" | "strength") => headOf(result.roadmap.roadmap).skeleton.weeks[0]!.minutes[key];

  it("still carries the week forward when every day of it is missing after a failed sync", async () => {
    const old = syntheticExport({ asOf: FIRST });
    const raw = { ...old, exported_at: `${SECOND}T18:00:00Z`, garmin_sync_state: [{ last_status: "unavailable" }],
      garmin_activities: (old["garmin_activities"] as object[]).map((activity) => ({ ...activity, fetched_at: "2027-01-18T01:00:00Z" })) };
    const ask = asking();
    const result = done(await run(raw, ask, { endsOn: "2027-01-18" }));
    expect(brief(ask).training.weekly.lived).toEqual([]);
    expect(result.note.last).toBeUndefined();
    expect(result.note.lived).toHaveLength(1);
    expect(headOf(result.roadmap.roadmap).facts.start).toBe("2027-01-25");
  });

  it("DC-K4: a missing record and a covered running gap change the review evidence, not the accepted weeks", async () => {
    const raw = syntheticExport({ asOf: SECOND, noRunsFrom: "2027-01-19" });
    const completeAsk = asking();
    const staleAsk = asking();
    const stopped = done(await run(raw, completeAsk));
    const unseen = done(await run(raw, staleAsk, { endsOn: "2027-01-19" }));
    expect(brief(completeAsk).training.weekly).toMatchObject({ rebuildReview: {
      sports: expect.arrayContaining([expect.objectContaining({ modality: "run", weeksWithoutSportLogged: 1 })]),
    } });
    expect(brief(staleAsk).training.weekly).not.toHaveProperty("rebuildReview");
    expect(firstAhead(stopped, "run")).toBe(firstAhead(unseen, "run"));
    expect(firstAhead(stopped, "run")).toBe(headOf(state().roadmap!.roadmap).skeleton.weeks[1]!.minutes.run);
    // The weeks ahead start on the same day either way: the week the record does not cover is dropped from the plan as it is when the record is whole.
    expect(headOf(unseen.roadmap.roadmap).facts.start).toBe(headOf(stopped.roadmap.roadmap).facts.start);
    // Varying only the day the record ends: a record that runs on past the week is the complete record, and is read as it is.
    const covering = done(await run(raw, asking(), { endsOn: "2027-01-25" }));
    expect(headOf(covering.roadmap.roadmap).skeleton.weeks.map((entry) => entry.total)).toEqual(headOf(stopped.roadmap.roadmap).skeleton.weeks.map((entry) => entry.total));
  });

  it("gives no figures for the week the record does not cover, says where the record ends, and keeps nothing of it as the week they did", async () => {
    const ask = asking();
    const result = done(await run(syntheticExport({ asOf: SECOND }), ask, { endsOn: "2027-01-21" }));
    const told = brief(ask);
    expect(told.garmin).toMatchObject({ endsOn: "2027-01-21" });
    expect(told.training.weekly.lived).toEqual([]);
    expect(told.training.weekly).not.toHaveProperty("read");
    expect(ask.mock.calls[0]![0].system).toContain("brief.garmin.endsOn");
    expect(result.note.last).toBeUndefined();
    expect(result.note.lived).toEqual(["Week of 2027-01-18: the watch's record ends on 2027-01-21, so what they did in it is not known."]);
    expect(result.note.recordEnds).toBe("2027-01-21");
    // What the note keeps in words reads back as the same day, as it does for a note kept before it carried the day.
    expect(recordEndsOf({ lived: result.note.lived })).toBe("2027-01-21");
    // The same export with a record that covers the week is the note as before: its week, its figures and nothing said of an end.
    const plainAsk = asking();
    const plain = done(await run(syntheticExport({ asOf: SECOND }), plainAsk));
    expect(brief(plainAsk).garmin?.endsOn).toBeUndefined();
    expect(brief(plainAsk).training.weekly.lived.map((entry) => entry.weekStart)).toEqual(["2027-01-18"]);
    expect(plain.note.last?.weekStart).toBe("2027-01-18");
    expect(plain.note.lived.join(" ")).not.toContain("record ends");
    expect(plain.note).not.toHaveProperty("recordEnds");
  });

  it("keeps the weeks the record does cover and leaves out the first the record stops in: the week it is read from is the last that is whole", async () => {
    const ask = asking();
    // Two weeks of the plan are over; the record ends on the 27th, in the second.
    const result = done(await run(syntheticExport({ asOf: "2027-01-31" }), ask, { endsOn: "2027-01-27" }));
    expect(brief(ask).training.weekly.lived.map((entry) => entry.weekStart)).toEqual(["2027-01-18"]);
    expect(result.note.last?.weekStart).toBe("2027-01-18");
    expect(result.note.lived.at(-1)).toBe("Week of 2027-01-25: the watch's record ends on 2027-01-27, so what they did in it is not known.");
    // The day the record ends is not counted whole: it may have been stored part-way through, so a week is whole only to the day before.
    const sunday = done(await run(syntheticExport({ asOf: "2027-01-31" }), asking(), { endsOn: "2027-01-31" }));
    expect(sunday.note.lived.at(-1)).toContain("Week of 2027-01-25: the watch's record ends");
    const next = done(await run(syntheticExport({ asOf: "2027-01-31" }), asking(), { endsOn: "2027-02-01" }));
    expect(next.note.lived.join(" ")).not.toContain("record ends");
    // However long ago the record ends, the weeks ahead start on the Monday after the weeks gone by, as they do when the record is whole.
    const early = done(await run(syntheticExport({ asOf: "2027-01-31" }), asking(), { endsOn: "2027-01-20" }));
    expect(headOf(early.roadmap.roadmap).facts.start).toBe("2027-02-01");
    expect(headOf(next.roadmap.roadmap).facts.start).toBe("2027-02-01");
  });

  it("does the same for another athlete and another end: an ill week the record does not show is not read as an ill week (held-out)", async () => {
    // Another athlete, another week and another end than the cases above were written against: ill from Tuesday to Friday, in the week the record ends in.
    const raw = syntheticExport({ asOf: SECOND, illWeek: "2027-01-18" });
    const ill = done(await run(raw, asking()));
    const unseen = done(await run(raw, asking(), { endsOn: "2027-01-20" }));
    expect(firstAhead(ill, "strength")).toBe(firstAhead(unseen, "strength"));
    expect(headOf(unseen.roadmap.roadmap).skeleton.weeks).toEqual(headOf(ill.roadmap.roadmap).skeleton.weeks);
    expect(ill.note.last).toBeDefined();
    expect(unseen.note.last).toBeUndefined();
  });

  it("finds nothing new, as it did, when no week of the plan is over, whatever the record says", async () => {
    const ask = asking();
    expect(await run(syntheticExport({ asOf: FIRST }), ask, { endsOn: "2027-01-10" })).toEqual({ status: "nothing_new" });
    expect(ask).not.toHaveBeenCalled();
  });
});
