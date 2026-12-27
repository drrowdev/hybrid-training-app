import { afterEach, describe, expect, it, vi } from "vitest";
import { addDaysToYmd } from "../dates";
import { scheduleInputHash } from "../schedule/storage";
import { parseSwimCourseFile } from "../swim/course-file";
import { planPrivateSwimCourse } from "../swim/course-planning";
import { parseSetupForm } from "../swim/forms";
import { headOf } from "./accepted-roadmap";
import { COACH_PROGRAM_ID, weekToRows } from "./coach-program";
import { coachStore } from "./coach-store";
import { fakeClient } from "./fake-client";
import { acceptedVsLived } from "./layout-lived";
import { DAYS } from "./plan-eval";
import { applyRequest } from "./reply-request";
import { seedCatalog } from "./seed-catalog";
import { proposedSwimWeek, scheduledSwims, swimPlanWeek, withSwimPlan } from "./swim-plan";
import { courseSwimActions, isPlanOf, swimWriter } from "./swim-writer";
import { weekLayoutRequest } from "./week-layout-request";
import { intake, raw, roadmap, withResponse } from "./reply-fixtures";
import { CoachProviderError, type CoachResult } from "./provider";
import { replyStore, type StoredSwimPlan } from "./reply-store";
import { COACH_SWIM_WRITER, SWIM_BLOCK_SYSTEM } from "./swim-block";
import { offlinePreview } from "./swim-offline";
import { storedSwimPlan } from "./swim-proposal-fixtures";
import { basisOf } from "./reply";
import { swimPlanRows, SWIM_PLAN_ID } from "./swim-plan-fixtures";
import { syntheticExport } from "./synthetic-athlete";
import { planMovedPastTheWeek } from "./week-in-progress-fixtures";
import { SWIM_PLAN_SYSTEM, COMFORTABLE_QUESTION, EQUIPMENT_QUESTION, LEVEL_QUESTION, STROKES_QUESTION } from "./swim-choice";
import { swimAnswerText } from "./swim-questions";
import { swimPlanRequest, type SwimPlanDeps } from "./swim-plan-request";
import { MIN_PROPOSAL_MS, REQUEST_BUDGET_MS } from "./write-note-request";

const A = "user-a";
const env = { COACH_AZURE_BASE_URL: "https://example.openai.azure.com/openai/v1", COACH_AZURE_API_KEY: "secret-key" };
const result = (text: string, costUsd = 0.03): CoachResult => ({ text, inputTokens: 1, outputTokens: 1, costUsd, requestId: null, manifest: {} as CoachResult["manifest"] });

const FOUR_HUNDRED = "I can swim 400 m without stopping at an easy pace.";
const STROKES = "I swim freestyle.";
const GEAR = "I have fins.";
const LEVEL = "I'm a regular swimmer.";
/** What the athlete has said about how they swim: all four facts the plan needs, in the forms that are read. */
const KNOWN = [FOUR_HUNDRED, STROKES, GEAR, LEVEL];
/** The words that say how they swim apart from how far: what a test that varies the distance holds still. */
const THE_REST = [STROKES, GEAR, LEVEL];
const said = (...texts: string[]) => ({ ...intake, goals: { ...(intake["goals"] as Record<string, unknown>), constraints: texts.map((text) => ({ text, provenance: "reported" })) } });
/** What the athlete said about the pool they swim in, with all they have said about how they swim. */
const statedPool = (lengthM: number, reportedOn: string, over: Record<string, unknown> = {}) => ({ ...said(...KNOWN), swimming: { pool: { value: `${lengthM} m`, lengthM, provenance: "reported", reportedOn, ...over } } });
/** The watch's record of one pool swim a few days before the export, in a pool of the length given in centimetres. */
const pool = (centimetres: number) => ({
  ...raw,
  garmin_activities: [...(raw["garmin_activities"] as Record<string, unknown>[]), { garmin_activity_id: 7001, started_at: "2027-01-12T07:00:00Z", sport: "lap_swimming", duration_s: 2400, distance_m: 1500, summary: { poolLength: centimetres, movingDuration: 1900 } }],
});
const FACTS = {
  comfortableMetres: { value: 400, from: FOUR_HUNDRED }, strokes: { value: ["freestyle"], from: STROKES }, equipment: { value: ["fins"], from: GEAR }, experience: { value: "regular", from: LEVEL },
};
const plan = (over: Record<string, unknown> = {}) => ({
  weekdays: [2, 5], sessionMinutes: 40, weeks: 3, goal: "technique", ...over, facts: { ...FACTS, ...(over["facts"] as Record<string, unknown> | undefined) },
});
/** The swims the coach writes for the weeks and days it was asked for, in the stroke the athlete said they swim: every swim its own, as a coach writes them. */
const BLOCK_REASONS = ["The first week is easy swimming, the next two build on it."];
type SwimBrief = { weeks: number; days: string[]; week?: { dates?: string[] }[]; facts: { strokes: string[] } };
const blockOf = (swim: SwimBrief, reasons: string[] = BLOCK_REASONS) => JSON.stringify({
  weeks: Array.from({ length: swim.weeks }, (_, w) => ({
    workouts: (swim.week?.[w]?.dates ?? swim.days).map((_day, s) => ({
      title: `Swim ${w + 1}.${s + 1}`,
      sections: [
        { kind: "warmup", label: "Warm-up", rounds: 1, items: [{ repeats: 1, distanceMetres: 200, stroke: swim.facts.strokes[0], effort: "easy", equipment: [] }] },
        { kind: "main", label: "Main set", rounds: 1, items: [{ repeats: 3 + w * 2 + s, distanceMetres: 200, stroke: swim.facts.strokes[0], effort: "steady", equipment: [], restSeconds: 20 }] },
        { kind: "cooldown", label: "Cool-down", rounds: 1, items: [{ repeats: 1, distanceMetres: 100, stroke: "choice", effort: "easy", equipment: [] }] },
      ],
    })),
  })),
  reasons,
});
/** The swims for the brief the coach was given, with the reasons it says. */
const blockFor = (body: string, reasons?: string[]): CoachResult => result(blockOf((JSON.parse(body) as { brief: { training: { swim: SwimBrief } } }).brief.training.swim, reasons));

type Call = { system: string; task: string; body: string; config: { maxOutputTokens: number; timeoutMs: number; maxRetries?: number } };

async function setup(options: { shared?: boolean; intake?: Record<string, unknown>; export?: Record<string, unknown>; reply?: () => Promise<CoachResult>; block?: (body: string, attempt: number) => Promise<CoachResult>; roadmap?: typeof roadmap } = {}) {
  const fake = fakeClient();
  const store = coachStore(fake.client, A);
  await store.saveState({ intake: options.intake ?? said(...KNOWN), roadmap: options.roadmap ?? roadmap, shared: options.shared ?? true });
  const replies = replyStore(fake.client, fake.client, A);
  /** The asks for the setup, and apart from them the asks for the swims. */
  const calls: Call[] = [];
  const blockCalls: Call[] = [];
  let reply = options.reply ?? (async () => result(JSON.stringify(plan())));
  let block = options.block ?? (async (body: string) => blockFor(body));
  const ask: NonNullable<SwimPlanDeps["ask"]> = async (config, call) => {
    const kept = { system: call.system, task: call.task, body: call.prepared.body, config: { maxOutputTokens: config.maxOutputTokens, timeoutMs: config.timeoutMs, ...(config.maxRetries !== undefined ? { maxRetries: config.maxRetries } : {}) } };
    if (call.system === SWIM_BLOCK_SYSTEM) { blockCalls.push(kept); return block(call.prepared.body, blockCalls.length); }
    calls.push(kept);
    return reply();
  };
  const payload = options.export ?? pool(2500);
  const readExport = vi.fn(async () => ({ ok: true as const, payload }));
  const previewSwim = vi.fn(offlinePreview());
  const deps: SwimPlanDeps = { store, replies, readExport, env, ask, previewSwim };
  const swimOf = (index = 0) => (JSON.parse(calls[index]!.body) as { brief: { training: { swim: Record<string, unknown> } } }).brief.training.swim;
  const blockSwimOf = (index = 0) => (JSON.parse(blockCalls[index]!.body) as { brief: { training: { swim: Record<string, unknown> } } }).brief.training.swim;
  return { ...fake, store, replies, calls, blockCalls, deps, readExport, previewSwim, swimOf, blockSwimOf, answer: (next: typeof reply) => { reply = next; }, answerBlock: (next: typeof block) => { block = next; } };
}

const spent = (tables: Record<string, Record<string, unknown>[]>) => tables["coach_memory"]!.map((row) => row["data"]);
const proposals = (tables: Record<string, Record<string, unknown>[]>) => tables["coach_proposals"]!;
const itemOf = (tables: Record<string, Record<string, unknown>[]>, index = 0) => (proposals(tables)[index]!["items"] as { kind: string; ask: string[]; plan?: StoredSwimPlan }[])[0]!;
const compile = (form: FormData) => {
  const source = parseSwimCourseFile(String(form.get("courseFile")));
  return planPrivateSwimCourse({ source, ...parseSetupForm(form, "course"), poolChoices: [] });
};

afterEach(() => vi.restoreAllMocks());

describe("setting up a swimming plan on request", () => {
  it("DC-SW3: the pool allocator and the workout writer receive the same dated key decisions and projection", async () => {
    const season = structuredClone(roadmap);
    const head = headOf(season.roadmap);
    head.intents[0]!.longestSwimMetres = 1800;
    head.intents[0]!.keySessions = { longestSwimMetres: [1100, null, 1800] };
    const context = await setup({ roadmap: season });
    expect((await swimPlanRequest(context.deps)).body.kind).toBe("made");
    const targets = [
      { weekStart: "2027-01-18", longestSwimMetres: 1100, longestSwimBasis: "coach" },
      { weekStart: "2027-01-25", longestSwimMetres: 1700, longestSwimBasis: "projection" },
      { weekStart: "2027-02-01", longestSwimMetres: 1800, longestSwimBasis: "coach" },
    ];
    expect(context.swimOf().skeleton).toEqual(expect.arrayContaining(targets.map((row) => expect.objectContaining(row))));
    expect(context.blockSwimOf().week).toMatchObject(targets);
  });

  it("DC-K4/SW3: reconsiders displaced cycling before the specialist writes any sets", async () => {
    const season = structuredClone(roadmap);
    const head = headOf(season.roadmap);
    const week = head.skeleton.weeks[0]!;
    week.minutes = { bike: 520, run: 30, strength: 30, swim: 20, mobility: 0, hyrox: 0 };
    week.total = 600;
    week.longRide = 390;
    head.facts.events = [{ kind: "ride", date: "2027-04-16", priority: "A" }, { kind: "swim", date: "2027-06-06", priority: "B" }];
    const phase = head.intents[0]!;
    phase.protect = ["bike"];
    phase.objective = "Build endurance for the ride.";
    phase.raceFocus = { source: "withdrawn", why: "Act on a result that has since been removed." };
    const other = [{ day: "Sun", modality: "bike", minutes: 390 }, { day: "Mon", modality: "run", minutes: 30 },
      { day: "Wed", modality: "strength", minutes: 30 }];
    const choose = (visitMinutes: number[], support: number) => result(JSON.stringify(plan({
      weeks: 1, weekdaysByWeek: [visitMinutes.length === 1 ? [2] : [2, 5]],
      allocationByWeek: [{ visitMinutes, otherSessions: [...other, { day: "Thu", modality: "bike", minutes: support }] }],
    })));
    const reply = vi.fn().mockResolvedValueOnce(choose([35, 35], 60)).mockResolvedValueOnce(choose([20], 130));
    const context = await setup({ roadmap: season, reply, intake: { ...said(...KNOWN), availability: { maxWeeklyMinutes: 600 },
      sessionLimits: [{ modality: "bike", maxMinutes: 390, days: ["Sun"], provenance: "reported" }] } });
    expect((await swimPlanRequest(context.deps)).body.kind).toBe("made");
    expect(context.swimOf()).toMatchObject({ statedWeeklyMinutes: 600,
      priorities: [{ kind: "ride", priority: "A" }, { kind: "swim", priority: "B" }],
      other: { sessionLimits: [{ modality: "bike", maxMinutes: 390, days: ["Sun"] }] } });
    expect((context.swimOf().skeleton as unknown[])[0]).toMatchObject({ minutes: week.minutes, objective: phase.objective,
      protectedSports: ["bike"], longestRideMinutes: 390, supportingRideMinutes: 130 });
    expect((context.swimOf().skeleton as unknown[])[0]).not.toHaveProperty("raceFocus");
    expect(reply).toHaveBeenCalledTimes(2);
    expect(context.calls[1]?.task).toContain("60 of 130");
    expect(context.blockCalls).toHaveLength(1);
    expect(context.blockSwimOf().week).toMatchObject([{ dates: ["2027-01-19"], visitMinutes: [20], swimMinutes: 20 }]);
    const [kept] = await context.replies.swimProposals("1970-01-01", 1);
    expect(kept?.plan?.preview.weeks[0]?.swims).toHaveLength(1);
    expect(kept?.plan?.allocationByWeek?.[0]?.otherSessions?.at(-1)).toMatchObject({ day: "Thu", minutes: 130 });
    expect((await context.store.state())!.roadmap).toEqual(season);
  });

  it("DC-K4/SW3: reviews a specialist time overrun without giving the specialist control of dates", async () => {
    const season = structuredClone(roadmap);
    const week = headOf(season.roadmap).skeleton.weeks[0]!;
    week.minutes.swim = 30;
    const context = await setup({ roadmap: season, reply: async () => result(JSON.stringify(plan({ weeks: 1, weekdaysByWeek: [[4]],
      allocationByWeek: [{ visitMinutes: [30] }] }))), block: async (body, attempt) => {
      const reply = JSON.parse(blockFor(body).text);
      reply.weeks[0].workouts[0].sections[1].items[0].repeats = attempt === 1 ? 12 : 7;
      return result(JSON.stringify(reply));
    } });
    expect((await swimPlanRequest(context.deps)).body.kind).toBe("made");
    expect(context.calls).toHaveLength(1);
    expect(context.blockCalls).toHaveLength(2);
    expect(context.blockCalls[1]?.task).toContain("30 allocated");
    expect(context.blockSwimOf(1).week).toMatchObject([{ dates: ["2027-01-21"], visitMinutes: [30] }]);
    expect(itemOf(context.tables).plan!.preview.weeks[0]?.swims).toMatchObject([{ date: "2027-01-21", metres: 1700 }]);
  });

  it.each([110, 120])("DC-K4: a small change in pool time only needs review when it displaces work under a stated %i min limit", async (maxWeeklyMinutes) => {
    const season = structuredClone(roadmap);
    const week = headOf(season.roadmap).skeleton.weeks[0]!;
    week.minutes = { bike: 90, run: 0, strength: 0, swim: 20, mobility: 0, hyrox: 0 };
    week.longRide = 90;
    week.total = 110;
    const context = await setup({ roadmap: season, intake: { ...said(...KNOWN), availability: { maxWeeklyMinutes } },
      reply: async () => result(JSON.stringify(plan({ weeks: 1, weekdaysByWeek: [[2]], allocationByWeek: [{
        visitMinutes: [20], otherSessions: [{ day: "Wed", modality: "bike", minutes: 90 }],
      }] }))) });
    expect((await swimPlanRequest(context.deps)).body.kind).toBe("made");
    expect(context.calls).toHaveLength(1);
    expect(context.blockCalls).toHaveLength(maxWeeklyMinutes === 110 ? 2 : 1);
    const saved = itemOf(context.tables).plan!;
    const total = 90 + saved.preview.weeks[0]!.swims[0]!.minutes!;
    expect(saved.reasons.some((line) => line.includes(`${total} min`) && line.includes("110 min"))).toBe(total > maxWeeklyMinutes);
  });

  it("DC-K4/SW3: reviews a shift between visits even when their weekly total still fits", async () => {
    const season = structuredClone(roadmap);
    headOf(season.roadmap).skeleton.weeks[0]!.minutes.swim = 60;
    const context = await setup({ roadmap: season, reply: async () => result(JSON.stringify(plan({
      weeks: 1, weekdaysByWeek: [[2, 5]], allocationByWeek: [{ visitMinutes: [50, 10] }],
    }))) });
    expect((await swimPlanRequest(context.deps)).body.kind).toBe("made");
    expect(context.calls).toHaveLength(1);
    expect(context.blockCalls[1]?.task).toContain("2027-01-19");
    expect(itemOf(context.tables).plan!.reasons).toContainEqual(expect.stringContaining("2027-01-19"));
  });

  it("DC-K4: keeps a deliberate allocation and the Head Coach's explanation with the proposal", async () => {
    const why = "Keep both pool visits for the swim event, shorten the other ride and review after Sunday.";
    const season = structuredClone(roadmap);
    headOf(season.roadmap).skeleton.weeks[0]!.minutes.swim = 20;
    const context = await setup({ roadmap: season, reply: async () => result(JSON.stringify(plan({ weeks: 1, weekdaysByWeek: [[2, 4]],
      allocationByWeek: [{ visitMinutes: [25, 30], why }] }))) });
    expect((await swimPlanRequest(context.deps)).body.kind).toBe("made");
    expect(context.calls).toHaveLength(1);
    expect(context.blockCalls).toHaveLength(1);
    expect(context.blockSwimOf().week).toMatchObject([{ swimMinutes: 55, visitMinutes: [25, 30] }]);
    const [stored] = await context.replies.swimProposals("1970-01-01", 1);
    expect(stored?.plan?.reasons).toContainEqual(expect.stringContaining(why));
    expect(stored?.plan?.allocationByWeek).toEqual([{ visitMinutes: [25, 30], why }]);
    expect((await swimPlanRequest(context.deps)).body.kind).toBe("already");
    expect(context.calls).toHaveLength(1);
  });

  it("DC-K4/SW3: keeps dated estimates when there is no pace and counts a moved booking once", async () => {
    const exported = { ...raw, garmin_activities: (raw.garmin_activities as Record<string, unknown>[]).filter((entry) => entry.sport !== "lap_swimming"),
      training_blocks: [{ id: "run", program_kind: "running", status: "active", started_on: "2027-01-18" }],
      planned_sessions: [{ id: SWIM_PLAN_ID, block_id: "run", week_index: 0, day_index: 0, slot: "single", role: "training",
        planned_at: "2027-01-20T12:00:00Z", skipped_at: null, completed_session_id: null, notes: null,
        prescription: { items: [{ kind: "cardio_z2", durationMin: 35 }] } }] };
    const season = structuredClone(roadmap);
    const week = headOf(season.roadmap).skeleton.weeks[0]!;
    week.minutes = { bike: 0, run: 35, strength: 0, swim: 60, mobility: 0, hyrox: 0 };
    week.total = 95;
    const context = await setup({ roadmap: season, export: exported, intake: { ...statedPool(25, "2027-01-10"),
      availability: { maxWeeklyMinutes: 95 }, commitments: [{ modality: "run", minutesPerWeek: 35, held: true, provenance: "reported" }] },
      reply: async () => result(JSON.stringify(plan({ weeks: 1, weekdaysByWeek: [[2, 6]], sessionMinutes: 40,
        allocationByWeek: [{ visitMinutes: [25, 35], otherSessions: [] }] }))) });
    expect((await swimPlanRequest(context.deps)).body.kind).toBe("made");
    expect(context.calls).toHaveLength(1);
    expect((context.swimOf().skeleton as unknown[])[0]).toMatchObject({
      booked: [{ day: "Wed", modality: "run", minutes: 35 }], availableSwimMinutes: 60,
    });
    expect(context.blockSwimOf().week).toMatchObject([{ dates: ["2027-01-19", "2027-01-23"], visitMinutes: [25, 35] }]);
    expect(itemOf(context.tables).plan?.preview.weeks[0]?.swims.map((visit) => visit.minutes)).toEqual([25, 35]);
    expect(exported.planned_sessions[0]?.completed_session_id).toBeNull();
  });

  const variableCourse = async (maxWeeklyMinutes: number) => setup({
    intake: { ...said(...KNOWN), availability: { maxWeeklyMinutes } },
    reply: async () => result(JSON.stringify(plan({ weekdays: undefined, weekdaysByWeek: [[2], [2, 5], [2, 5]] }))),
    block: async (body) => {
      const draft = JSON.parse(blockFor(body).text);
      const mainMetres = [700, 1000, 1000, 1200, 1225];
      for (const week of draft.weeks) for (const workout of week.workouts) {
        const item = workout.sections[1].items[0];
        item.distanceMetres = 25;
        item.repeats = mainMetres.shift()! / 25;
      }
      return result(JSON.stringify(draft));
    },
  });

  it.each([60, 120])("DC-K4/SW9: fits compiled visits in every week of a %i-minute budget, not only the linked week", async (limit) => {
    const run = await variableCourse(limit);
    const made = await swimPlanRequest(run.deps);
    expect(run.swimOf().skeleton).toEqual(expect.arrayContaining([expect.objectContaining({ availableSwimMinutes: limit })]));
    expect(run.blockSwimOf().week).toMatchObject(Array(3).fill({ availableSwimMinutes: limit }));
    if (limit === 60) {
      expect(made.body.kind).toBe("refused");
      expect(run.blockCalls[1]?.task).toContain("2027-02-01");
      expect(proposals(run.tables)).toHaveLength(0);
    } else {
      expect(made.body.kind).toBe("made");
      expect(itemOf(run.tables).plan!.preview.weeks.map(({ swims }) =>
        swims.reduce((sum, swim) => sum + swim.minutes!, 0))).toEqual([27, 70, 81]);
    }
  });

  it("DC-K4: repairs an unpaced overbooking before asking for sets, without cutting the Coach's visits", async () => {
    const run = await setup({ intake: { ...statedPool(25, "2027-01-10"), availability: { maxWeeklyMinutes: 60 } },
      export: { ...raw, garmin_activities: (raw.garmin_activities as Record<string, unknown>[]).filter((entry) => entry.sport !== "lap_swimming") } });
    let attempts = 0;
    run.answer(async () => result(JSON.stringify(plan({ sessionMinutes: ++attempts === 1 ? 45 : 30 }))));
    expect((await swimPlanRequest(run.deps)).body).toEqual({ kind: "made" });
    expect(attempts).toBe(2);
    expect(itemOf(run.tables).plan!.sessionMinutes).toBe(30);
    expect(itemOf(run.tables).plan!.preview.weeks.map((week) => week.swims.length)).toEqual([2, 2, 2]);
    const [stored] = await run.replies.swimProposals("1970-01-01", 1);
    const visits = stored!.plan!.preview.weeks.flatMap((week) => week.swims);
    expect(visits.map(({ minutes }) => minutes)).toEqual([30, 30, 30, 30, 30, 30]);
    const course = parseSwimCourseFile(String(stored!.plan!.form.courseFile));
    expect(course.weeks.flatMap((week) => week.workouts.map((workout) => workout.elapsed?.minutes))).toEqual(visits.map(({ minutes }) => minutes));
  });

  it.each([39, 40])("DC-K4/SW9: rechecks an untouched future %i-minute booking before either linked write", async (minutes) => {
    const run = await variableCourse(120);
    expect((await swimPlanRequest(run.deps)).body.kind).toBe("made");
    const ride = { modality: "bike", title: "Ride", minutes: 30, intensity: "easy",
      parts: [{ kind: "cardio", slug: "bike-outdoor-easy", intensity: "z2", intervals: [{ label: "Easy", effort: "easy", seconds: 1800 }] }] };
    expect((await weekLayoutRequest({ ...run.deps, scheduled: true, env: { ...env, COACH_WRITE_WEEKS: "1" },
      ask: async () => result(JSON.stringify({ days: { Wed: [ride] }, reasons: [] })) })).body.kind).toBe("made");
    const [week] = await run.replies.weekProposals("1970-01-01", 1);
    const [row] = weekToRows(week!.layout, { today: "2027-01-18", catalog: seedCatalog(), weekIndex: 2 }).rows;
    const block = { id: "coach", program_id: COACH_PROGRAM_ID, started_on: "2027-01-18", weeks: 3, status: "active" };
    const booked = { ...row, id: SWIM_PLAN_ID, block_id: block.id, planned_at: null, notes: null, completed_session_id: null, skipped_at: null,
      prescription: { ...row!.prescription, meta: { coachSession: { modality: "bike", minutes, intensity: "easy" } } } };
    const payload = { ...pool(2500), training_blocks: [block], planned_sessions: [booked] };
    const write = vi.fn(async () => ({ status: "written" as const, added: [], notAdded: [] }));
    const swim = vi.fn(async () => ({ status: "written" as const, swims: 5 }));
    const readExport = vi.fn(async () => ({ ok: true as const, payload }));
    const accepted = await applyRequest({ ...run.deps, readExport, today: "2027-01-18", swims: { write: swim },
      weeks: { preflight: async () => ({ status: "ready" }), write } }, { proposalId: week!.id });
    expect(accepted.body.kind).toBe(minutes === 39 ? "applied" : "stale");
    expect(readExport).toHaveBeenCalledOnce();
    expect(swim).toHaveBeenCalledTimes(minutes === 39 ? 1 : 0);
    expect(write).toHaveBeenCalledTimes(minutes === 39 ? 1 : 0);
    expect((await run.replies.swimProposal(week!.swimProposalId!))?.status).toBe(minutes === 39 ? "approved" : "stale");
  });

  it.each(["move", "changed", "past", "closed", "asked", "started", "new booking", "unreadable"] as const)(
    "DC-K4/DC-SW5/DC-SW7: Wednesday replan with Friday closed and a Saturday ride (%s)", async (scenario) => {
      const today = "2027-01-20";
      const rows = swimPlanRows({ start: "2027-01-18", weeks: 2 });
      const [tuesday, friday] = rows.swim_workouts;
      const visits = rows.swim_workouts.map((row) => row === tuesday ? { ...row, status: "completed", session_id: "done" }
        : row === friday && scenario === "started" ? { ...row, status: "started", session_id: "open" } : row);
      const initial = pool(2500);
      const record = { ...initial, ...rows, exported_at: `${today}T10:00:00Z`, swim_workouts: visits, garmin_activities: [...initial.garmin_activities,
        { garmin_activity_id: 7100, started_at: "2027-01-19T07:00:00Z", sport: "lap_swimming", duration_s: 2400, distance_m: 1500, summary: { poolLength: 2500 } }] };
      const run = await setup({ export: record, intake: { ...statedPool(25, today),
        unavailable: [{ modality: "swim", from: "2027-01-22", until: "2027-01-22", provenance: "reported" }] } });
      run.tables.swim_plans = rows.swim_plans;
      run.tables.swim_workouts = visits;
      const before = structuredClone(visits);
      const proposedDay = scenario === "past" ? 2 : scenario === "closed" ? 5 : 4;
      const ride = { modality: "bike", title: "Steady ride", minutes: 50, intensity: "easy",
        parts: [{ kind: "cardio", slug: "bike-outdoor-easy", intensity: "z2", intervals: [{ label: "Steady", effort: "easy", seconds: 3000 }] }] };
      const inputs: unknown[] = [];
      const ask: NonNullable<SwimPlanDeps["ask"]> = async (_config, call) => {
        if (call.system === SWIM_PLAN_SYSTEM) {
          inputs.push(JSON.parse(call.prepared.body).brief.training.swim);
          if (scenario === "unreadable") return result("not a schedule");
          return result(JSON.stringify(scenario === "asked" ? { ask: ["Can you swim on Thursday?"] }
            : plan({ weeks: 2, weekdaysByWeek: [[proposedDay], [2, 5]] })));
        }
        if (call.system === SWIM_BLOCK_SYSTEM) return blockFor(call.prepared.body);
        return result(JSON.stringify({ days: { Sat: [ride] }, reasons: ["Saturday is available."] }));
      };
      const response = await weekLayoutRequest({ ...run.deps, scheduled: false, ask, scheduledSwim: { previewSwim: run.previewSwim },
        env: { ...env, COACH_WRITE_WEEKS: "1" } });
      expect(response.body.kind).toBe("made");
      if (scenario === "started") expect(inputs).toEqual([]);
      else expect(inputs[0]).toMatchObject({
        start: "2027-01-18", reconsider: { conflicts: ["2027-01-22"], after: today, completed: [{ day: "Tue", minutes: 40 }] },
        skeleton: expect.arrayContaining([expect.objectContaining({ weekStart: "2027-01-18", swimMinutes: 40 })]),
      });

      const [week] = await run.replies.weekProposals("1970-01-01", 1);
      expect(week?.layout.days.Sat).toMatchObject([{ modality: "bike", minutes: 50 }]);
      const stale = scenario === "changed" || scenario === "new booking";
      const linked = scenario === "move" || stale;
      if (linked) {
        const proposal = (await run.replies.swimProposal(week!.swimProposalId!))!.plan!;
        expect(proposal.start).toBe(today);
        expect(proposal.preview.weeks.map((week) => [week.startDate, week.swims.map((swim) => swim.date)])).toEqual([
          ["2027-01-18", ["2027-01-21"]], ["2027-01-25", ["2027-01-26", "2027-01-29"]],
        ]);
        expect(week?.layout.days.Thu).toMatchObject([{ setBy: "swim_plan" }]);
        expect(week?.layout.days.Fri).toEqual([]);
        expect(week?.warnings.some((warning) => warning.includes("2027-01-22"))).toBe(true);
      } else {
        expect(week?.swimProposalId).toBeUndefined();
        expect(week?.layout.days.Fri).toMatchObject([{ setBy: "swim_plan", retainedSwim: { id: friday!.id } }]);
        expect(week?.warnings.some((warning) => /Friday.*swim/i.test(warning))).toBe(true);
      }
      expect(visits).toEqual(before);
      if (scenario === "changed") {
        rows.swim_plans[0]!.revision++;
        visits[1]!.revision++;
      }
      if (scenario === "new booking") run.tables.swim_workouts.push({ ...friday, id: "extra", scheduled_date: today });
      const save = vi.fn(async (form: FormData) => {
        expect(form.get("acceptReplacement")).toBe("on");
        expect(form.get("replacePlanRevision")).toBe("1");
        expect(form.get("startDate")).toBe(today);
        const compiled = compile(form);
        expect(compiled.workouts.map((row) => row.scheduled_date)).toEqual(["2027-01-21", "2027-01-26", "2027-01-29"]);
        expect(compiled.endsOn).toBe("2027-01-31");
        return { ok: true, planId: "new" };
      });
      const swims = swimWriter(run.client, A, courseSwimActions({
        preview: async (form) => ({ preview: { id: "new-preview", plan: compile(form).preview } }), import: save,
      }), () => today);
      const write = vi.fn(async () => {
        const { rows, skipped } = weekToRows(week!.layout, { today, proposalId: week!.id, weekIndex: 0, catalog: seedCatalog() });
        expect(rows.map((row) => [row.date, row.title])).toEqual([["2027-01-23", ride.title]]);
        expect(skipped).toEqual([]);
        return { status: "written" as const, added: rows.map(({ date, title }) => ({ date, title })), notAdded: [] };
      });
      const applied = await applyRequest({ ...run.deps, today, swims, weeks: { preflight: async () => ({ status: "ready" }), write } }, { proposalId: week!.id });
      expect(applied.body.kind).toBe(stale ? "stale" : "applied");
      expect(save).toHaveBeenCalledTimes(scenario === "move" ? 1 : 0);
      expect(write).toHaveBeenCalledTimes(stale ? 0 : 1);
      expect(visits[0]).toEqual(before[0]);
    });

  it("DC-SW3/DC-SW5: a Thursday closure through Sunday permits a reviewed empty remainder, not a catch-up swim", async () => {
    const today = "2027-01-21";
    const rows = swimPlanRows({ start: "2027-01-18", weeks: 2 });
    const run = await setup({ export: { ...pool(2500), ...rows, exported_at: `${today}T10:00:00Z` },
      intake: { ...statedPool(25, today), unavailable: [{ modality: "swim", from: today, until: "2027-01-24", provenance: "reported" }] },
      reply: async () => result(JSON.stringify(plan({ weeks: 2, weekdaysByWeek: [[], [2, 5]] }))) });
    expect((await swimPlanRequest(run.deps)).body.kind).toBe("made");
    const pending = itemOf(run.tables).plan!;
    expect(proposedSwimWeek(pending, "2027-01-18", today)).toEqual({ sessions: [] });
    expect(pending.preview.weeks[1]?.swims.map((visit) => visit.date)).toEqual(["2027-01-26", "2027-01-29"]);
    expect(rows.swim_workouts.map((visit) => visit.scheduled_date)).toContain("2027-01-22");
  });

  it.each([
    { weekdaysByWeek: [[2, 5], [5], [2, 5], []], dates: [["2027-01-19", "2027-01-22"], ["2027-01-29"], ["2027-02-02", "2027-02-05"], []] },
    { weekdaysByWeek: [[0]], dates: [["2027-01-24"]] },
  ])("DC-SW3/SW5/SW7: delivers $weekdaysByWeek through linked approval, native scheduling, readback and review", async ({ weekdaysByWeek, dates }) => {
    const start = "2027-01-18";
    const run = await setup({ intake: { ...said(...KNOWN), unavailable: [{ modality: "swim", from: "2027-01-26", until: "2027-01-26", provenance: "reported" }] },
      reply: async () => result(JSON.stringify(plan({ weekdays: undefined, weekdaysByWeek, weeks: dates.length }))) });
    run.tables.swim_plans = [];
    run.tables.swim_workouts = [];
    expect((await swimPlanRequest(run.deps)).body.kind).toBe("made");
    const extra = { modality: "swim", title: "Extra", minutes: 30, intensity: "easy", steps: ["Easy"] };
    const jog = { modality: "run", title: "Easy run", minutes: 30, intensity: "easy",
      parts: [{ kind: "cardio", slug: "run-easy-z2", intensity: "z2", intervals: [{ label: "Steady", effort: "easy", seconds: 1800 }] }] };
    const days = { Mon: [], Tue: [extra], Wed: [jog], Thu: [], Fri: [], Sat: [], Sun: [] };
    const layout = await weekLayoutRequest({ ...run.deps, scheduled: true, env: { ...env, COACH_WRITE_WEEKS: "1" },
      ask: async () => result(JSON.stringify({ days, reasons: [] })) });
    expect(layout.body.kind).toBe("made");
    const [week] = await run.replies.weekProposals("1970-01-01T00:00:00Z", 10);
    const stored = (await run.replies.swimProposal(week!.swimProposalId!))!.plan!;
    expect(stored.preview.weeks.map((week) => week.swims.map((swim) => swim.date))).toEqual(dates);
    const save = vi.fn(async (form: FormData) => {
      expect(form.get("reviewed")).toBe("on");
      const { definition, workouts, endsOn } = compile(form);
      definition.schedule.courseHash = scheduleInputHash(form.get("courseFile"));
      run.tables.swim_plans = [{ id: "new", user_id: A, status: "active", definition, started_on: start, ends_on: endsOn }];
      run.tables.swim_workouts = workouts.map((row) => ({ ...row, plan_id: "new", status: "scheduled" }));
      return { ok: true, planId: "new" };
    });
    const swims = swimWriter(run.client, A, courseSwimActions({
      preview: async (form) => ({ preview: { id: "preview", plan: compile(form).preview } }), import: save,
    }));
    expect(run.tables.swim_workouts).toHaveLength(0);
    const accepted = await applyRequest({ ...run.deps, today: start, swims, weeks: {
      preflight: async () => ({ status: "ready" }), write: async ({ layout, proposalId }) => {
        const { rows, skipped } = weekToRows(layout, { today: start, proposalId, weekIndex: 0, catalog: seedCatalog() });
        expect(rows.map((row) => row.title)).toEqual(["Easy run"]);
        expect(skipped).toEqual([]);
        return { status: "written", added: rows.map(({ date, title }) => ({ date, title })), notAdded: [] };
      },
    } }, { proposalId: week!.id });
    expect(accepted.body.kind).toBe("applied");
    expect(await swims.write({ proposalId: week!.swimProposalId!, plan: stored })).toEqual({ status: "exists", swims: dates.flat().length });
    expect(save).toHaveBeenCalledOnce();
    const { definition } = compile(save.mock.calls[0]![0]);
    expect(isPlanOf({ id: "other", definition: { ...definition, schedule: { ...definition.schedule, courseHash: "different" } } }, stored)).toBe(false);
    const other = { ...definition.schedule, weekdaysByWeek: [[2, 5], [2], [2, 5], []] };
    expect(isPlanOf({ id: "other", definition: { ...definition, schedule: other } }, stored)).toBe(false);
    const payload = { ...pool(2500), swim_plans: run.tables.swim_plans!, swim_workouts: run.tables.swim_workouts! };
    expect(scheduledSwims(payload, start, start, {}).map(({ date }) => date)).toEqual(dates.flat());
    for (const [index, expected] of dates.entries()) {
      const monday = addDaysToYmd(start, 7 * index);
      const active = swimPlanWeek(payload, monday, monday);
      const proposed = proposedSwimWeek(stored, monday, monday);
      expect(active?.sessions.map(({ date }) => date)).toEqual(expected);
      expect(proposed?.sessions.map(({ date }) => date)).toEqual(expected);
      const held = withSwimPlan({ days: { Tue: [extra] }, reasons: [] }, active);
      expect(Object.values(held.days).flat().map((session) => session.setBy)).toEqual(expected.map(() => "swim_plan"));
    }
    const following = addDaysToYmd(start, dates.length * 7);
    expect(swimPlanWeek(payload, following, start)).toBeNull();
    expect(proposedSwimWeek(stored, following, start)).toBeNull();
    const review = acceptedVsLived([(await run.replies.weekProposal(week!.id))!], start, [], "2027-01-24", {
      training_blocks: [], planned_sessions: [], swim_plans: [...payload.swim_plans, { id: "old", status: "finished" }],
      swim_workouts: [...payload.swim_workouts, ...["scheduled", "started", "completed"].map((status) => ({ plan_id: "old", scheduled_date: start, status }))],
    });
    expect(review?.calendar?.map(({ date, status }) => [date, status])).toEqual([
      [start, "started"], [start, "completed"], ...dates[0]!.map((date) => [date, "scheduled"]),
    ]);
    expect(review?.days.flatMap((day) => day.layout.filter((session) => session.setBy === "swim_plan").map((session) => session.metres)))
      .toEqual(stored.preview.weeks[0]!.swims.map((swim) => swim.metres));
  });

  it("gives both setup and the swim writer the same response and rated efforts", async () => {
    const { deps, calls, blockCalls } = await setup({ export: withResponse(pool(2500), 2) });
    await swimPlanRequest(deps);
    for (const call of [calls[0]!, blockCalls[0]!]) {
      expect(JSON.parse(call.body).brief).toMatchObject({
        health: { progress: { efficiency: [{ reading: "falling" }] } },
        garmin: { progress: { bestEfforts: [{ effort: "fastest 1 km" }], effortRatings: { sources: ["watch", "tapped"] } } },
      });
    }
  });

  it("says there is no coach, and reads and asks nothing, when the athlete has none", async () => {
    const { deps, readExport, calls, tables } = await setup();
    tables["coach_state"]!.length = 0;
    expect(await swimPlanRequest(deps)).toEqual({ status: 404, body: { kind: "no_coach" } });
    expect(readExport).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
  });

  it("reads and sends nothing until the athlete has chosen to share", async () => {
    const { deps, readExport, calls, tables } = await setup({ shared: false });
    expect(await swimPlanRequest(deps)).toEqual({ status: 200, body: { kind: "stopped", reason: "not_shared" } });
    expect(readExport).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
    expect(proposals(tables)).toHaveLength(0);
  });

  it("says the model is not set up before it reads anything, and names no variable or value", async () => {
    const { deps, readExport } = await setup();
    const answered = await swimPlanRequest({ ...deps, env: { COACH_AZURE_API_KEY: "secret-key" } });
    expect(answered).toEqual({ status: 503, body: { kind: "not_set_up" } });
    expect(JSON.stringify(answered)).not.toMatch(/COACH_|secret-key/);
    expect(readExport).not.toHaveBeenCalled();
  });

  it("says the export could not be read, and asks nothing", async () => {
    const { deps, calls } = await setup();
    expect(await swimPlanRequest({ ...deps, readExport: async () => ({ ok: false }) })).toEqual({ status: 503, body: { kind: "failed", code: "export" } });
    expect(calls).toHaveLength(0);
  });

  describe("stops, and asks nothing, when there is nothing to set up", () => {
    const stoppedFor = async (context: Awaited<ReturnType<typeof setup>>, reason: string) => {
      expect(await swimPlanRequest(context.deps)).toMatchObject({ status: 200, body: { kind: "stopped", reason } });
      expect(context.calls).toHaveLength(0);
      expect(proposals(context.tables)).toHaveLength(0);
    };
    const swimless = () => { const copy = structuredClone(roadmap); for (const week of headOf(copy.roadmap).skeleton.weeks) week.minutes.swim = 0; return copy; };

    it("has no season, no swimming in the season, no pool on record, and no date", async () => {
      const bare = await setup();
      const empty = coachStore(fakeClient().client, A);
      await empty.saveState({ intake: said(FOUR_HUNDRED), shared: true });
      expect(await swimPlanRequest({ ...bare.deps, store: empty })).toEqual({ status: 200, body: { kind: "stopped", reason: "no_roadmap" } });
      await stoppedFor(await setup({ roadmap: swimless() }), "no_swim");
      await stoppedFor(await setup({ export: raw }), "no_pool");
      await stoppedFor(await setup({ export: { ...pool(2500), exported_at: null } }), "no_date");
    });

    it("does not read the athlete's export or ask for a swimming plan when swimming is assigned elsewhere", async () => {
      const { deps, readExport, calls } = await setup({ intake: { ...said(...KNOWN), externalPrograms: [{ modality: "swim", provenance: "reported" }] } });
      expect(await swimPlanRequest(deps)).toEqual({ status: 200, body: { kind: "stopped", reason: "externally_programmed" } });
      expect(readExport).not.toHaveBeenCalled();
      expect(calls).toHaveLength(0);
    });

    it("has a swimming plan that has not ended: the module holds one at a time; varying only its last day, one that ended is no plan", async () => {
      await stoppedFor(await setup({ export: { ...pool(2500), ...swimPlanRows({ start: "2027-01-11", weeks: 2 }) } }), "has_plan");
      const ended = await setup({ export: { ...pool(2500), ...swimPlanRows({ start: "2027-01-11", weeks: 2, endsOn: "2027-01-16" }) } });
      expect(await swimPlanRequest(ended.deps)).toEqual({ status: 200, body: { kind: "made" } });
      // The module never finishes a plan on its own, so a plan that is over is still the athlete's one active plan: the new one replaces it, which the card says.
      expect(itemOf(ended.tables).plan).toMatchObject({ form: { replacePlanId: SWIM_PLAN_ID }, replaces: { endedOn: "2027-01-16" } });
      expect(ended.previewSwim).toHaveBeenCalledWith(expect.objectContaining({ replacePlanId: SWIM_PLAN_ID }));
      const paused = await setup({ export: { ...pool(2500), ...swimPlanRows({ start: "2027-01-11", weeks: 2, status: "completed" }) } });
      expect(await swimPlanRequest(paused.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(itemOf(paused.tables).plan!.form).not.toHaveProperty("replacePlanId");
      expect(itemOf(paused.tables).plan).not.toHaveProperty("replaces");
      // An active plan that cannot be told to be over, or cannot be named to be replaced, is not replaced.
      const rows = swimPlanRows({ start: "2027-01-11", weeks: 2, endsOn: "2027-01-16" });
      await stoppedFor(await setup({ export: { ...pool(2500), swim_plans: [{ ...rows.swim_plans[0], id: undefined }], swim_workouts: [] } }), "has_plan");
      await stoppedFor(await setup({ export: { ...pool(2500), swim_plans: [{ ...rows.swim_plans[0], ends_on: undefined }], swim_workouts: [] } }), "has_plan");
    });

    it.each(["unavailable", "sessionLimits"])("DC-K4/DC-SW5: rebooks the date affected by %s through linked approval after a late result", async (constraint) => {
      const rows = swimPlanRows({ start: "2027-01-11", weeks: 3, weekdays: [3, 5] });
      const context = await setup({ intake: { ...statedPool(25, "2027-01-17"), [constraint]: [
        { modality: "swim", from: "2027-01-20", until: "2027-01-20", provenance: "reported", ...(constraint === "sessionLimits" && { maxMinutes: 15 }) },
      ] }, export: { ...pool(2500), ...rows }, reply: async () => result(JSON.stringify(plan({ weekdaysByWeek: [[2, 5], [3, 5], [3, 5]] }))), block: async (body) => {
        const block = JSON.parse(blockFor(body).text);
        block.weeks[0].workouts[1].sections[1].items[0].repeats = 6;
        return result(JSON.stringify(block));
      } });
      expect((await swimPlanRequest(context.deps)).body.kind).toBe("made");
      expect(context.swimOf().reconsider).toMatchObject({ conflicts: ["2027-01-20"], changes: [] });
      const dates = [["2027-01-19", "2027-01-22"], ["2027-01-27", "2027-01-29"], ["2027-02-03", "2027-02-05"]];
      expect(context.blockSwimOf().week).toMatchObject(dates.map((dates) => ({ dates })));
      expect(itemOf(context.tables).plan!.preview.weeks.map((week) => week.swims.map((swim) => swim.date))).toEqual(dates);
      expect(itemOf(context.tables).plan?.form.replacePlanId).toBe(SWIM_PLAN_ID);
      expect(rows.swim_plans[0]?.status).toBe("active");
      const layout = await weekLayoutRequest({ ...context.deps, scheduled: true, env: { ...env, COACH_WRITE_WEEKS: "1" },
        ask: async () => result(JSON.stringify({ days: {}, reasons: ["The Wednesday swim moves to Tuesday this week."] })) });
      expect(layout.body.kind).toBe("made");
      const [week] = await context.replies.weekProposals("1970-01-01", 1);
      expect(week?.swimProposalId).toBeTruthy();
      // A watch result starts and completes last Friday's swim after the proposal.
      context.tables.swim_plans = [{ ...rows.swim_plans[0], revision: 3 }];
      context.tables.swim_workouts = rows.swim_workouts.map((row) => row.scheduled_date === "2027-01-15"
        ? { ...row, status: "completed", revision: 3, session_id: "done" } : row);
      const save = vi.fn(async (form: FormData) => {
        expect(form.get("replacePlanRevision")).toBe("3");
        expect(compile(form).workouts.map((workout) => workout.scheduled_date)).toEqual(dates.flat());
        return { ok: true, planId: "new" };
      });
      const swims = swimWriter(context.client, A, courseSwimActions({
        preview: async (form) => ({ preview: { id: "new-preview", plan: compile(form).preview } }), import: save,
      }), () => "2027-01-18");
      const applied = await applyRequest({ ...context.deps, today: "2027-01-18", swims, weeks: {
        preflight: async () => ({ status: "ready" }), write: async () => ({ status: "written", added: [], notAdded: [] }),
      } }, { proposalId: week!.id });
      expect(applied.body.kind).toBe("applied");
      expect(save).toHaveBeenCalledOnce();
    });

    it("DC-K4: previews a replacement for a short issued week only against an accepted workout target", async () => {
      const season = structuredClone(roadmap);
      season.roadmap.revisions.push(structuredClone(headOf(season.roadmap)));
      const head = headOf(season.roadmap);
      const phase = head.intents.find((entry) => entry.from <= "2027-01-18" && entry.until >= "2027-01-18")!;
      phase.longestSwimMetres = 1800;
      const rows = swimPlanRows({ start: "2027-01-18", weeks: 2 });
      const payload = { ...pool(2500), ...rows };
      const options = { intake: statedPool(25, "2027-01-17"), export: payload, roadmap: season };
      const worse = await setup(options);
      expect((await swimPlanRequest(worse.deps)).body).toMatchObject({ kind: "stopped", reason: "has_plan" });
      expect(worse.previewSwim).not.toHaveBeenCalled();
      expect(spent(worse.tables)).toEqual([{ costUsd: 0.09, for: "swim" }]);
      const context = await setup({ ...options, block: async (body, attempt) => {
        const block = JSON.parse(blockFor(body).text);
        if (attempt === 2) for (const week of block.weeks) week.workouts[1].sections[1].items[0].repeats = 8;
        return result(JSON.stringify(block));
      } });
      expect((await swimPlanRequest(context.deps)).body.kind).toBe("made");
      expect(context.blockSwimOf()).toMatchObject({ reconsider: { targetMetres: 1600, issued: expect.any(Array) } });
      expect(context.swimOf().reconsider).toEqual(context.blockSwimOf().reconsider);
      expect(context.blockCalls).toHaveLength(2);
      expect(itemOf(context.tables).plan?.form.replacePlanId).toBe(SWIM_PLAN_ID);
      expect(rows.swim_plans[0]?.status).toBe("active");
      rows.swim_workouts[0]!.status = "started";
      await stoppedFor(await setup({ export: payload, roadmap: season }), "has_plan");
    });

    it("DC-SW3/SW5: a later accepted pause removes only those visits from the proposal, not the active calendar", async () => {
      const season = structuredClone(roadmap);
      season.roadmap.revisions.push(structuredClone(headOf(season.roadmap)));
      const head = headOf(season.roadmap);
      head.skeleton.weeks[1]!.minutes.swim = 0;
      const phase = head.intents.find((p) => p.from <= "2027-01-25" && p.until >= "2027-01-25")!;
      phase.commitments = [{ modality: "swim", metric: "pause", minimum: 0, timing: "weekly",
        from: "2027-01-25", until: "2027-01-31", why: "Pool closed.", expected: "Rest.", review: "Check next week." }];
      const rows = swimPlanRows({ start: "2027-01-18", weeks: 3 });
      const context = await setup({ export: { ...pool(2500), ...rows }, roadmap: season,
        reply: async () => result(JSON.stringify(plan({ weekdaysByWeek: [[2, 5], [], [2, 5]],
          allocationByWeek: [{ visitMinutes: [40, 40] }, { visitMinutes: [] }, { visitMinutes: [40, 40] }] }))) });
      expect((await swimPlanRequest(context.deps)).body.kind).toBe("made");
      expect(context.swimOf().reconsider).toMatchObject({ weekStart: "2027-01-25", unmet: phase.commitments });
      expect(context.blockSwimOf().week).toMatchObject([{ dates: ["2027-01-19", "2027-01-22"] }, { dates: [], visitMinutes: [], swimMinutes: 0 }, { dates: ["2027-02-02", "2027-02-05"] }]);
      const proposal = itemOf(context.tables).plan!;
      expect(proposal.form).toMatchObject({ replacePlanId: SWIM_PLAN_ID, replacePlanRevision: "1", replaceScope: expect.any(String) });
      expect(proposal.preview.weeks.map((week) => week.swims.length)).toEqual([2, 0, 2]);
      expect(rows.swim_plans[0]?.status).toBe("active");
      expect(rows.swim_workouts).toHaveLength(6);
    });

    it("DC-K4: an accepted change can reduce an issued frequency or restore a visit to an empty week", async () => {
      for (const [was, now] of [[2, 1], [0, 1]] as const) {
        const season = structuredClone(roadmap);
        const phase = headOf(season.roadmap).intents[0]!;
        const visit = { modality: "swim" as const, metric: "sessions" as const, minimum: 1, timing: "weekly" as const,
          from: "2027-01-18", until: "2027-01-24", why: "Practise.", expected: "Repeat.", review: "Check attendance." };
        phase.commitments = was ? [{ ...visit, minimum: was }] : [];
        season.roadmap.revisions.push(structuredClone(headOf(season.roadmap)));
        headOf(season.roadmap).intents[0]!.commitments = [{ ...visit, minimum: now }];
        const rows = swimPlanRows({ start: "2027-01-18", weeks: 2 });
        if (!was) rows.swim_workouts.splice(0, 2);
        const context = await setup({ export: { ...pool(2500), ...rows }, roadmap: season,
          reply: async () => result(JSON.stringify(plan({ weeks: 2, weekdaysByWeek: [[5], [2, 5]] }))),
          block: async (body) => {
            const block = JSON.parse(blockFor(body).text);
            // Vary frequency without sacrificing the accepted longest workout.
            block.weeks[0].workouts[0].sections[1].items[0].repeats = 7;
            return result(JSON.stringify(block));
          } });
        expect((await swimPlanRequest(context.deps)).body.kind, `previous visits: ${was}`).toBe("made");
        expect(context.swimOf().reconsider).toMatchObject({ weekStart: "2027-01-18", issued: expect.any(Array) });
        expect(itemOf(context.tables).plan?.preview.weeks[0]?.swims.map((swim) => swim.date)).toEqual(["2027-01-22"]);
      }
    });

    it("DC-K4: a later frequency change reaches both writers and the linked replacement needs approval", async () => {
      const season = structuredClone(roadmap);
      season.roadmap.revisions.push(structuredClone(headOf(season.roadmap)));
      const phase = headOf(season.roadmap).intents.find((p) => p.from <= "2027-01-25" && p.until >= "2027-01-25")!;
      phase.commitments = [{ modality: "swim", metric: "sessions", minimum: 2, timing: "weekly",
        from: "2027-01-25", until: "2027-01-31", why: "Practise turns.", expected: "Two visits.", review: "Compare effort." }];
      const rows = swimPlanRows({ start: "2027-01-18", weeks: 2, weekdays: [2] });
      const setupReply = vi.fn().mockResolvedValueOnce(result(JSON.stringify(plan({ weekdays: [2] }))))
        .mockResolvedValueOnce(result(JSON.stringify(plan({ weekdays: [2, 4] }))));
      const context = await setup({ export: { ...pool(2500), ...rows }, roadmap: season, reply: setupReply });
      expect((await swimPlanRequest(context.deps)).body.kind).toBe("made");
      expect(itemOf(context.tables).plan?.weekdays).toEqual([2, 4]);
      expect(context.blockCalls).toHaveLength(1);
      for (const input of [context.swimOf().skeleton, context.blockSwimOf().week]) {
        expect(input).toContainEqual(expect.objectContaining({ weekStart: "2027-01-25", commitments: phase.commitments }));
      }
      expect(itemOf(context.tables).plan?.form.replacePlanId).toBe(SWIM_PLAN_ID);
      expect(rows.swim_plans[0]?.status).toBe("active");
      const met = swimPlanRows({ start: "2027-01-18", weeks: 2, weekdays: [2, 4] });
      await stoppedFor(await setup({ export: { ...pool(2500), ...met }, roadmap: season }), "has_plan");
      const longer = swimPlanRows({ start: "2027-01-18", weeks: 4, weekdays: [2] });
      const shorter = await setup({ export: { ...pool(2500), ...longer }, roadmap: season });
      expect((await swimPlanRequest(shorter.deps)).body.kind).toBe("refused");
      expect(shorter.previewSwim).not.toHaveBeenCalled();
    });

    describe("a swimming plan that is running, written for another pool than the one they said they swim in now", () => {
      const running = (over: Partial<Parameters<typeof swimPlanRows>[0]> = {}) => swimPlanRows({ start: "2027-01-11", weeks: 2, ...over });
      /** The pool they said on the 17th, with the watch's last swim (the 12th, in 50 m) before it. */
      const told = (lengthM: number) => statedPool(lengthM, "2027-01-17");

      it("is replaced by swims written for that pool, which the card says, with what the plan being replaced is given to the coach; varying only the pool they said, the same pool as the plan's is no reason to replace it", async () => {
        const moved = await setup({ intake: told(25), export: { ...pool(5000), ...running({ poolM: 50 }) } });
        expect(await swimPlanRequest(moved.deps)).toEqual({ status: 200, body: { kind: "made" } });
        expect(itemOf(moved.tables).plan).toMatchObject({ form: { pool: "25m", replacePlanId: SWIM_PLAN_ID }, replaces: { endedOn: "2027-01-24", poolM: 50 } });
        expect(moved.previewSwim).toHaveBeenCalledWith(expect.objectContaining({ replacePlanId: SWIM_PLAN_ID }));
        expect(moved.swimOf()).toMatchObject({ poolM: 25, replacing: { poolM: 50, endsOn: "2027-01-24", weekdays: [2, 5], sessionMinutes: 45 } });
        const same = await setup({ intake: told(50), export: { ...pool(5000), ...running({ poolM: 50 }) } });
        expect(await swimPlanRequest(same.deps)).toEqual({ status: 200, body: { kind: "stopped", reason: "has_plan" } });
        expect(same.calls).toHaveLength(0);
      });

      it("is replaced for a pool in another length than a plan in yards was written for, and not for a swim of the watch's in another pool: only what they said moves a plan they have", async () => {
        // Held out of what the first case was made from: a plan in yards, and a pool said in metres.
        const yards = await setup({ intake: told(25), export: { ...pool(5000), ...running({ unit: "yd" }) } });
        expect(await swimPlanRequest(yards.deps)).toEqual({ status: 200, body: { kind: "made" } });
        expect(itemOf(yards.tables).plan).toMatchObject({ replaces: { poolM: 22.86 } });
        // With nothing said, the watch's 50 m swim does not take a plan in 25 m away.
        const watch = await setup({ export: { ...pool(5000), ...running({ poolM: 25 }) } });
        expect(await swimPlanRequest(watch.deps)).toEqual({ status: 200, body: { kind: "stopped", reason: "has_plan" } });
        // What they said is overtaken by a swim of the watch's after it, in another length: the pool is the watch's, and the plan is theirs as it stands.
        const overtaken = await setup({ intake: statedPool(25, "2027-01-10"), export: { ...pool(5000), ...running({ poolM: 50 }) } });
        expect(await swimPlanRequest(overtaken.deps)).toEqual({ status: 200, body: { kind: "stopped", reason: "has_plan" } });
        expect(overtaken.calls).toHaveLength(0);
      });

      it("reads what they said about how they swim back to the day the plan began, so that the facts they gave then are not asked for again", async () => {
        const context = await setup({ intake: told(25), export: { ...pool(5000), ...running({ poolM: 50, start: "2026-10-12", weeks: 16 }) } });
        const read = vi.spyOn(context.replies, "replies");
        await swimPlanRequest(context.deps);
        // Another read in the request takes its window from the real clock; the one under test is built from the export's day, which is on a midnight.
        const fromExportDay = read.mock.calls.map((call) => call[0]).filter((from) => from.endsWith("T00:00:00Z"));
        expect(fromExportDay.length).toBeGreaterThan(0);
        expect(fromExportDay.every((from) => from <= "2026-10-12T00:00:00Z")).toBe(true);
      });
    });

    it("has data that could not be freshened, and makes the plan from what is stored, telling the coach where the watch's record ends", async () => {
      const base = pool(2500);
      const stored = { ...base, garmin_activities: (base["garmin_activities"] as Record<string, unknown>[]).map((row) => (row["garmin_activity_id"] === 7001 ? { ...row, fetched_at: "2027-01-12T05:30:00Z" } : row)) };
      const context = await setup({ export: stored });
      expect(await swimPlanRequest({ ...context.deps, freshen: async () => ({ ok: false, code: "garmin_down" }) })).toEqual({ status: 200, body: { kind: "made" } });
      expect(context.calls).toHaveLength(1);
      expect(JSON.parse(context.calls[0]!.body).brief.garmin).toMatchObject({ endsOn: "2027-01-12" });
      // Brought up to date, or with nothing from the watch stored, there is no end to tell.
      const fresh = await setup({ export: stored });
      await swimPlanRequest({ ...fresh.deps, freshen: async () => ({ ok: true }) });
      expect(JSON.parse(fresh.calls[0]!.body).brief.garmin ?? {}).not.toHaveProperty("endsOn");
      const never = await setup();
      await swimPlanRequest({ ...never.deps, freshen: async () => ({ ok: false, code: "garmin_down" }) });
      expect(JSON.parse(never.calls[0]!.body).brief.garmin ?? {}).not.toHaveProperty("endsOn");
      // The day is the athlete's own: a swim stored late in the evening in UTC is stored the next day in Helsinki.
      const evening = { ...base, garmin_activities: (base["garmin_activities"] as Record<string, unknown>[]).map((row) => (row["garmin_activity_id"] === 7001 ? { ...row, fetched_at: "2027-01-12T23:30:00Z" } : row)) };
      const helsinki = await setup({ export: evening });
      await swimPlanRequest({ ...helsinki.deps, timezone: "Europe/Helsinki", freshen: async () => ({ ok: false, code: "garmin_down" }) });
      expect(JSON.parse(helsinki.calls[0]!.body).brief.garmin).toMatchObject({ endsOn: "2027-01-13" });
    });
  });

  it("DC-SW3: can prescribe the final week without adding workouts outside the season", async () => {
    const cut = (weeks: number) => { const copy = structuredClone(roadmap); headOf(copy.roadmap).skeleton.weeks.splice(weeks); return copy; };
    const short = await setup({ roadmap: cut(0) });
    expect(await swimPlanRequest(short.deps)).toEqual({ status: 200, body: { kind: "stopped", reason: "no_season" } });
    expect(short.calls).toHaveLength(0);
    const last = await setup({ roadmap: cut(1), reply: async () => result(JSON.stringify(plan({ weeks: 1, weekdaysByWeek: [[0]] }))) });
    expect((await swimPlanRequest(last.deps)).body.kind).toBe("made");
    expect(itemOf(last.tables).plan).toMatchObject({ weeks: 1, preview: { weeks: [{ swims: [{ date: "2027-01-24" }] }] } });
    const two = await setup({ roadmap: cut(2), reply: async () => result(JSON.stringify(plan({ weeks: 2 }))) });
    expect(await swimPlanRequest(two.deps)).toEqual({ status: 200, body: { kind: "made" } });
    expect(two.swimOf()["maxWeeks"]).toBe(2);
    // The plan is held to the weeks the season has.
    const over = await setup({ roadmap: cut(3), reply: async () => result(JSON.stringify(plan({ weeks: 4 }))) });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await swimPlanRequest(over.deps)).toEqual({ status: 200, body: { kind: "refused" } });
  });

  it("is a plan that has not ended through its last day: the module holds it, and the day after it is none", async () => {
    const lastDay = await setup({ export: { ...pool(2500), ...swimPlanRows({ start: "2027-01-11", weeks: 1, endsOn: "2027-01-17" }) } });
    expect(await swimPlanRequest(lastDay.deps)).toEqual({ status: 200, body: { kind: "stopped", reason: "has_plan" } });
  });

  it("brings the watch up to date first, and reads the export again for what it brought", async () => {
    const context = await setup();
    const freshen = vi.fn(async () => ({ ok: true as const }));
    expect(await swimPlanRequest({ ...context.deps, freshen })).toEqual({ status: 200, body: { kind: "made" } });
    expect(freshen).toHaveBeenCalledTimes(1);
    expect(context.readExport).toHaveBeenCalledTimes(2);
    const failing = await setup();
    const throwing = async () => { throw new Error("down"); };
    expect(await swimPlanRequest({ ...failing.deps, freshen: throwing })).toEqual({ status: 200, body: { kind: "made" } });
    const unreadable = await setup();
    let reads = 0;
    expect(await swimPlanRequest({ ...unreadable.deps, freshen, readExport: async () => (++reads < 2 ? { ok: true, payload: pool(2500) } : { ok: false }) })).toEqual({ status: 503, body: { kind: "failed", code: "export" } });
  });

  it("gives the coach the days of the athlete's runs that someone else sets, and none when nobody does", async () => {
    const elsewhere = await setup({ intake: { ...said(FOUR_HUNDRED), runSchedule: { source: "the club", days: ["Wed", "Fri"], provenance: "reported" } } });
    await swimPlanRequest(elsewhere.deps);
    expect((elsewhere.swimOf()["other"] as { held: unknown[] }).held).toEqual([{ day: "Wed", kind: "run set by the club" }, { day: "Fri", kind: "run set by the club" }]);
    const own = await setup();
    await swimPlanRequest(own.deps);
    expect(own.swimOf()["other"]).not.toHaveProperty("held");
  });

  it("keeps the figures in its reasons that are in neither what it was given nor the plan, for the athlete to see, and the size of the swims against the athlete's own", async () => {
    const plain = await setup();
    await swimPlanRequest(plain.deps);
    expect(itemOf(plain.tables).plan).toMatchObject({ unmatched: [], generator: COACH_SWIM_WRITER, smaller: null });
    // The swims the plan holds are well under what the watch recorded of their own.
    const longSwim = (id: number, started_at: string) => ({ garmin_activity_id: id, started_at, sport: "lap_swimming", duration_s: 4800, distance_m: 4000, summary: { poolLength: 2500, movingDuration: 4500 } });
    const longer = { ...raw, garmin_activities: [...(raw["garmin_activities"] as Record<string, unknown>[]).filter((row) => row["sport"] !== "lap_swimming"), longSwim(7101, "2027-01-05T07:00:00Z"), longSwim(7102, "2027-01-09T07:00:00Z"), longSwim(7103, "2027-01-13T07:00:00Z")] };
    const smaller = await setup({ export: longer });
    await swimPlanRequest(smaller.deps);
    expect(itemOf(smaller.tables).plan!.smaller).toEqual({ plannedMetres: expect.any(Number), recentMetres: 4000 });
    const wrong = await setup({ block: async (body) => blockFor(body, ["Two swims of 7777 minutes."]) });
    await swimPlanRequest(wrong.deps);
    expect(itemOf(wrong.tables).plan!.unmatched).toEqual(["7777"]);
  });

  it("is a failure paid for when what it made cannot be kept", async () => {
    const context = await setup();
    const broken = { ...context.replies, keepSwim: async () => { throw new Error("down"); } } as unknown as typeof context.replies;
    expect(await swimPlanRequest({ ...context.deps, replies: broken })).toEqual({ status: 200, body: { kind: "failed", code: "error" } });
  });

  it("says it did not have the time, and asks nothing, when the request has too little left", async () => {
    const context = await setup();
    const clock = vi.spyOn(Date, "now");
    clock.mockReturnValueOnce(0).mockReturnValue(REQUEST_BUDGET_MS - MIN_PROPOSAL_MS + 1);
    expect(await swimPlanRequest(context.deps)).toEqual({ status: 200, body: { kind: "failed", code: "no_time" } });
    expect(context.calls).toHaveLength(0);
    expect(proposals(context.tables)).toHaveLength(0);
  });

  it("asks the model for the setup and then for the swims, at the routine tier with the proposal's settings, and keeps the plan for the athlete to accept, with the cost of both counted", async () => {
    const { deps, calls, blockCalls, tables, store } = await setup();
    expect(await swimPlanRequest(deps)).toEqual({ status: 200, body: { kind: "made" } });
    expect(calls).toHaveLength(1);
    expect(blockCalls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ system: SWIM_PLAN_SYSTEM, config: { maxRetries: 0 } });
    expect(blockCalls[0]).toMatchObject({ system: SWIM_BLOCK_SYSTEM, config: { maxRetries: 0 } });
    expect(blockCalls[0]!.config.timeoutMs).toBeLessThanOrEqual(120_000);
    const [row] = proposals(tables);
    expect(row).toMatchObject({ status: "pending", basis: expect.stringContaining(headOf((await store.state())!.roadmap!.roadmap).id) });
    const item = itemOf(tables);
    expect(item).toMatchObject({ kind: "swim", ask: [] });
    expect(item.plan).toMatchObject({
      start: "2027-01-18", weekdays: [2, 5], sessionMinutes: 40, weeks: 3, goal: "technique", digest: expect.stringMatching(/^[0-9a-f]{64}$/), generator: COACH_SWIM_WRITER,
      form: { weekdays: expect.anything(), startDate: "2027-01-18", weeks: "3", comfortableDistance: "400", pool: "25m", courseFile: expect.stringContaining("Swim 3.2") },
      setup: [
        { label: "Pool", value: "25 m", basis: "record" },
        { label: "Without stopping", value: "400 m", basis: "stated", from: FOUR_HUNDRED },
        { label: "Strokes", value: "Freestyle", basis: "stated", from: STROKES }, { label: "Equipment", value: "Fins", basis: "stated", from: GEAR }, { label: "Level", value: "Regular swimmer", basis: "stated", from: LEVEL },
      ],
      reasons: BLOCK_REASONS,
    });
    expect(item.plan!.form).not.toHaveProperty("timeBudgetMinutes");
    expect(item.plan!.preview.weeks).toHaveLength(3);
    expect(spent(tables)).toEqual([{ costUsd: 0.06, for: "swim" }]);
  });

  it("writes every swim of the plan itself: no two swims of the plan are the same, and the weeks differ", async () => {
    const { deps, tables } = await setup();
    await swimPlanRequest(deps);
    const lines = itemOf(tables).plan!.preview.weeks.flatMap((week) => week.swims.map((swim) => swim.lines.join("|")));
    expect(lines).toHaveLength(6);
    expect(new Set(lines).size).toBe(6);
  });

  it("gives the coach what the athlete told it and what their record says to write the swims from: the facts, the days, the weeks, the metres of the season's swimming at their pace and the swims of their last plan", async () => {
    const rows = swimPlanRows({ start: "2027-01-04", weeks: 1, endsOn: "2027-01-10", status: "completed" });
    const context = await setup({ export: { ...pool(2500), ...rows } });
    await swimPlanRequest(context.deps);
    const swim = context.blockSwimOf();
    expect(swim).toMatchObject({ start: "2027-01-18", weeks: 3, days: ["Tue", "Fri"], poolM: 25, goal: "technique", facts: { comfortableMetres: 400, level: "regular", strokes: ["freestyle"], equipment: ["fins"] } });
    // 1500 m in 40 minutes recorded: 37.5 m a minute, so 80 minutes of swimming is 3000 m.
    expect(swim["metresPerMinute"]).toBe(37.5);
    expect((swim["week"] as { swimMinutes: number; aboutMetres: number }[])[0]).toMatchObject({ weekStart: "2027-01-18", swimMinutes: 80, aboutMetres: 3000 });
    expect((swim["previous"] as { status: string }[]).length).toBeGreaterThan(0);
    expect(context.blockCalls[0]!.body).not.toMatch(/sleep|hrv|variability|resting|stress/i);
    // About how long each swim is at their pace is kept with it, and is not what the module previews.
    expect(itemOf(context.tables).plan!.preview.weeks[0]!.swims[0]).toMatchObject({ minutes: expect.any(Number) });
  });

  it("asks for the swims again once, with what was wrong, when the first answer cannot be used, and pays for both; the second answer is held to the same checks", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const context = await setup({ block: async (body, attempt) => (attempt === 1 ? result(JSON.stringify({ weeks: [], reasons: [] })) : blockFor(body)) });
    expect(await swimPlanRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
    expect(context.blockCalls).toHaveLength(2);
    expect(context.blockCalls[1]!.task).toMatch(/Your last answer could not be used: .*Write 3 weeks/);
    expect(spent(context.tables)).toEqual([{ costUsd: 0.09, for: "swim" }]);
    const stubborn = await setup({ block: async () => result(JSON.stringify({ weeks: [], reasons: [] })) });
    expect(await swimPlanRequest(stubborn.deps)).toEqual({ status: 200, body: { kind: "refused" } });
    expect(stubborn.blockCalls).toHaveLength(2);
    expect(proposals(stubborn.tables)).toHaveLength(0);
    expect(spent(stubborn.tables)).toEqual([{ costUsd: 0.09, for: "swim" }]);
    expect(logged).toHaveBeenCalledWith(expect.stringMatching(/"event":"coach_swim_refused","attempt":2/));
  });

  it("holds the swims to the strokes and equipment the athlete said they have, and to their pool: a swim in a stroke they did not say is not offered", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const breast = (body: string) => result(blockOf({ ...(JSON.parse(body) as { brief: { training: { swim: SwimBrief } } }).brief.training.swim, facts: { strokes: ["breaststroke"] } }));
    const wrong = await setup({ block: async (body) => breast(body) });
    expect(await swimPlanRequest(wrong.deps)).toEqual({ status: 200, body: { kind: "refused" } });
    expect(proposals(wrong.tables)).toHaveLength(0);
    // Varying only the stroke the swims are in: freestyle is what they said.
    const right = await setup();
    expect(await swimPlanRequest(right.deps)).toEqual({ status: 200, body: { kind: "made" } });
  });

  it("does not ask for the swims when the athlete has not said how they swim: the questions come first and the swims after the answers", async () => {
    const context = await setup({ intake: said() });
    expect(await swimPlanRequest(context.deps)).toEqual({ status: 200, body: { kind: "asked" } });
    expect(context.blockCalls).toHaveLength(0);
    expect(spent(context.tables)).toEqual([{ costUsd: 0.03, for: "swim" }]);
  });

  it("puts a plan kept before the coach wrote the swims aside, and asks again: its facts were not the athlete's, and the same plan written by the coach still stands", async () => {
    const intakeWithout = said();
    const seeded = async (generator: string) => {
      const context = await setup({ intake: intakeWithout });
      const head = headOf((await context.store.state())!.roadmap!.roadmap);
      await context.replies.keepSwim({ basis: basisOf(head.id, intakeWithout), plan: await storedSwimPlan({ generator, start: "2027-01-18" }), costUsd: 0 });
      return context;
    };
    const old = await seeded("swim-gen-1");
    expect(await swimPlanRequest(old.deps)).toEqual({ status: 200, body: { kind: "asked" } });
    expect(proposals(old.tables).map((row) => row["status"]).sort()).toEqual(["pending", "stale"]);
    const written = await seeded(COACH_SWIM_WRITER);
    expect(await swimPlanRequest(written.deps)).toEqual({ status: 200, body: { kind: "already", status: "pending" } });
    expect(written.calls).toHaveLength(0);
  });

  it("stops, and writes no swim, for a pool in yards before anything is asked, not after the questions are answered and the model is paid for", async () => {
    const context = await setup({ export: pool(2286), intake: said() });
    expect(await swimPlanRequest(context.deps)).toEqual({ status: 200, body: { kind: "stopped", reason: "yard_pool" } });
    expect(context.calls).toHaveLength(0);
    expect(context.blockCalls).toHaveLength(0);
    expect(proposals(context.tables)).toHaveLength(0);
    expect(spent(context.tables)).toEqual([]);
  });

  it("says before anything is asked that the module cannot write a plan from the coach's swims, and asks as usual where it can: varying only that", async () => {
    const off = await setup();
    expect(await swimPlanRequest({ ...off.deps, swimAvailable: async () => false })).toEqual({ status: 200, body: { kind: "stopped", reason: "not_available" } });
    expect(off.calls).toHaveLength(0);
    expect(spent(off.tables)).toEqual([]);
    const throwing = await setup();
    expect(await swimPlanRequest({ ...throwing.deps, swimAvailable: async () => { throw new Error("not ready"); } })).toEqual({ status: 200, body: { kind: "stopped", reason: "not_available" } });
    expect(throwing.calls).toHaveLength(0);
    const on = await setup();
    expect(await swimPlanRequest({ ...on.deps, swimAvailable: async () => true })).toEqual({ status: 200, body: { kind: "made" } });
  });

  it("asks again once when the weeks repeat, and keeps the repeating weeks, and says so, when the second answer is no better or cannot be had: the athlete may have asked for the same swims (DC-K4)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const same = (body: string) => { const brief = (JSON.parse(body) as { brief: { training: { swim: SwimBrief } } }).brief.training.swim; const one = JSON.parse(blockOf({ ...brief, weeks: 1 })) as { weeks: unknown[] }; return result(JSON.stringify({ weeks: Array.from({ length: brief.weeks }, () => one.weeks[0]), reasons: BLOCK_REASONS })); };
    const better = await setup({ block: async (body, attempt) => (attempt === 1 ? same(body) : blockFor(body)) });
    expect(await swimPlanRequest(better.deps)).toEqual({ status: 200, body: { kind: "made" } });
    expect(better.blockCalls).toHaveLength(2);
    expect(better.blockCalls[1]!.task).toMatch(/Every week is the same swims.*unless they asked you for the same swims/);
    expect(itemOf(better.tables).plan!.notes.repeats).toBe(false);
    expect(spent(better.tables)).toEqual([{ costUsd: 0.09, for: "swim" }]);
    const asked = await setup({ block: async (body) => same(body) });
    expect(await swimPlanRequest(asked.deps)).toEqual({ status: 200, body: { kind: "made" } });
    expect(asked.blockCalls).toHaveLength(2);
    expect(itemOf(asked.tables).plan!.notes.repeats).toBe(true);
    // A second answer that cannot be used does not take the first's place.
    const worse = await setup({ block: async (body, attempt) => (attempt === 1 ? same(body) : result(JSON.stringify({ weeks: [], reasons: [] }))) });
    expect(await swimPlanRequest(worse.deps)).toEqual({ status: 200, body: { kind: "made" } });
    expect(itemOf(worse.tables).plan!.notes.repeats).toBe(true);
  });

  it.each([false, true])("DC-K4: a swim correction must improve the short week without losing another visit (loses visit: %s)", async (losesVisit) => {
    const season = structuredClone(roadmap);
    const phase = headOf(season.roadmap).intents[0]!;
    phase.commitments = [{ modality: "swim", metric: "sessions", minimum: 2, timing: "weekly",
      why: "Keep two visits", expected: "Keep frequency", review: "Check attendance" }];
    const context = await setup({ roadmap: season, block: async (body, attempt) => {
      const brief = JSON.parse(body).brief.training.swim as SwimBrief;
      const block = JSON.parse(blockOf(brief, [`Version ${attempt}`]));
      if (attempt === 1) block.weeks[1].workouts.pop();
      else if (losesVisit) block.weeks[2].workouts.pop();
      return result(JSON.stringify(block));
    } });
    expect((await swimPlanRequest(context.deps)).body.kind).toBe("made");
    expect(context.blockCalls).toHaveLength(2);
    expect(context.blockCalls[1]!.task).toContain("2027-01-25");
    const saved = itemOf(context.tables).plan!;
    expect(saved.preview.weeks.map((week) => week.swims.length)).toEqual(losesVisit ? [2, 1, 2] : [2, 2, 2]);
    expect(spent(context.tables)).toEqual([{ costUsd: 0.09, for: "swim" }]);
  });

  it("keeps the largest block it will write: 24 swims of five parts each with a word to the swimmer, within what a proposal can hold", async () => {
    const big = (body: string) => {
      const brief = (JSON.parse(body) as { brief: { training: { swim: SwimBrief } } }).brief.training.swim;
      const rich = (JSON.parse(blockOf({ ...brief, weeks: 6, days: ["Mon", "Tue", "Wed", "Thu"] })) as { weeks: { workouts: { sections: { items: Record<string, unknown>[] }[] }[] }[] });
      for (const week of rich.weeks) for (const swim of week.workouts) for (const section of swim.sections) for (const item of section.items) item["note"] = "x".repeat(200);
      return result(JSON.stringify({ ...rich, reasons: BLOCK_REASONS }));
    };
    const context = await setup({ reply: async () => result(JSON.stringify(plan({ weekdaysByWeek: Array(6).fill([1, 2, 3, 4]), weeks: 6,
      allocationByWeek: Array(6).fill({ visitMinutes: [25, 30, 35, 40], why: "Revisit the balance after this week.",
        otherSessions: DAYS.flatMap((day) => [{ day, modality: "bike", minutes: 60 }, { day, modality: "mobility", minutes: 10 }]) }),
    }))), block: async (body) => big(body) });
    expect(await swimPlanRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
    expect(itemOf(context.tables).plan!.preview.weeks.flatMap((week) => week.swims)).toHaveLength(24);
  });

  it("takes the pace of the longer record when the last weeks hold no swim: the swims are timed from what the watch has, and the coach is told the pace", async () => {
    const old = { ...raw, garmin_activities: [...(raw["garmin_activities"] as Record<string, unknown>[]).filter((row) => row["sport"] !== "lap_swimming"), { garmin_activity_id: 7003, started_at: "2026-12-01T07:00:00Z", sport: "lap_swimming", duration_s: 2400, distance_m: 1500, summary: { poolLength: 2500, movingDuration: 1900 } }] };
    const context = await setup({ export: old });
    expect(await swimPlanRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
    expect(context.blockSwimOf()).not.toHaveProperty("recent");
    expect(context.blockSwimOf()["metresPerMinute"]).toBe(37.5);
    expect(itemOf(context.tables).plan!.preview.weeks[0]!.swims[0]).toMatchObject({ minutes: expect.any(Number) });
  });

  it("writes nothing to the swimming module or the athlete's programs: the module is asked for a preview and nothing is saved", async () => {
    const { deps, tables, previewSwim } = await setup();
    const before = JSON.stringify([tables["coach_state"], tables["coach_runs"]]);
    await swimPlanRequest(deps);
    expect(previewSwim).toHaveBeenCalledTimes(1);
    expect(JSON.stringify([tables["coach_state"], tables["coach_runs"]])).toBe(before);
    expect(Object.keys(tables).sort()).toEqual(["coach_memory", "coach_proposals", "coach_runs", "coach_state"]);
  });

  it("gives the coach the season's swimming by week, the pool and the athlete's swims, and nothing of sleep, heart rate variability, resting heart rate or stress (DC-P4)", async () => {
    const { deps, calls, swimOf } = await setup();
    await swimPlanRequest(deps);
    expect(swimOf()).toMatchObject({ today: "2027-01-17", start: "2027-01-18", poolM: 25, recent: { swims: expect.any(Number) } });
    expect((swimOf()["skeleton"] as unknown[])[0]).toMatchObject({ weekStart: "2027-01-18", swimMinutes: 80 });
    expect(calls[0]!.body).not.toMatch(/sleep|hrv|variability|resting|stress/i);
  });

  describe("how they swim, which is theirs to tell and has no default", () => {
    it("asks for each of the four facts they have not said, in one go, and makes no plan until they have: varying one fact said at a time", async () => {
      const nothing = await setup({ intake: said() });
      expect(await swimPlanRequest(nothing.deps)).toEqual({ status: 200, body: { kind: "asked" } });
      expect(itemOf(nothing.tables).ask).toEqual([COMFORTABLE_QUESTION, STROKES_QUESTION, EQUIPMENT_QUESTION, LEVEL_QUESTION]);
      expect(nothing.previewSwim).not.toHaveBeenCalled();
      expect(spent(nothing.tables)).toEqual([{ costUsd: 0.03, for: "swim" }]);
      for (const [told, asks] of [
        [[FOUR_HUNDRED], [STROKES_QUESTION, EQUIPMENT_QUESTION, LEVEL_QUESTION]],
        [[STROKES], [COMFORTABLE_QUESTION, EQUIPMENT_QUESTION, LEVEL_QUESTION]],
        [[GEAR], [COMFORTABLE_QUESTION, STROKES_QUESTION, LEVEL_QUESTION]],
        [[LEVEL], [COMFORTABLE_QUESTION, STROKES_QUESTION, EQUIPMENT_QUESTION]],
        [[FOUR_HUNDRED, STROKES, GEAR], [LEVEL_QUESTION]],
      ] as const) {
        const context = await setup({ intake: said(...told) });
        expect(await swimPlanRequest(context.deps), told.join(" ")).toEqual({ status: 200, body: { kind: "asked" } });
        expect(itemOf(context.tables).ask, told.join(" ")).toEqual(asks);
      }
    });

    it("is made from a reply to each question in the form the question asks for: strokes, equipment and level written bare, and no equipment as none", async () => {
      const context = await setup({ intake: said() });
      expect(await swimPlanRequest(context.deps)).toEqual({ status: 200, body: { kind: "asked" } });
      for (const text of ["400 m", "Freestyle and breaststroke", "None", "Returning after a break"]) await context.replies.keep({ text, noteId: null, questionId: null, quote: null, costUsd: 0, reading: "words" });
      context.answer(async () => result(JSON.stringify(plan({ facts: {
        comfortableMetres: { value: 400, from: "400 m" }, strokes: { value: ["freestyle", "breaststroke"], from: "Freestyle and breaststroke" }, equipment: { value: [], from: "None" }, experience: { value: "returning", from: "Returning after a break" },
      } }))));
      expect(await swimPlanRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(itemOf(context.tables, 1).plan).toMatchObject({
        form: { strokes: ["freestyle", "breaststroke"], equipment: [], experience: "returning", comfortableDistance: "400" },
        setup: [
          { label: "Pool" }, { label: "Without stopping", value: "400 m", basis: "stated" }, { label: "Strokes", value: "Freestyle, Breaststroke", basis: "stated" },
          { label: "Equipment", value: "None", basis: "stated", from: "None" }, { label: "Level", value: "Returning", basis: "stated", from: "Returning after a break" },
        ],
      });
    });

    it("is made from what the form kept as the athlete's words, each fact in the sentence the form wrote for it", async () => {
      const context = await setup({ intake: said() });
      expect(await swimPlanRequest(context.deps)).toEqual({ status: 200, body: { kind: "asked" } });
      const text = swimAnswerText({ distance: { amount: 16, unit: "lengths" }, strokes: ["freestyle", "butterfly"], equipment: ["pull_buoy", "paddles"], level: "trained" });
      await context.replies.keep({ text, noteId: null, questionId: null, quote: null, costUsd: 0, reading: "words" });
      context.answer(async () => result(JSON.stringify(plan({ facts: {
        comfortableMetres: { value: 400, from: "16 lengths" }, strokes: { value: ["freestyle", "butterfly"], from: "Freestyle and butterfly" },
        equipment: { value: ["pull_buoy", "paddles"], from: "Pull buoy and paddles" }, experience: { value: "trained", from: "Trained" },
      } }))));
      expect(await swimPlanRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(itemOf(context.tables, 1).plan).toMatchObject({ form: { strokes: ["freestyle", "butterfly"], equipment: ["pull_buoy", "paddles"], experience: "trained", comfortableDistance: "400" } });
    });

    it("is asked again for what the reply did not say: an answer that is not one of the forms is not a fact, and nothing takes its place", async () => {
      const context = await setup({ intake: said() });
      await swimPlanRequest(context.deps);
      for (const text of ["400 m", "I swim mostly crawl but I hate butterfly", "Fins", "Somewhere between beginner and intermediate"]) await context.replies.keep({ text, noteId: null, questionId: null, quote: null, costUsd: 0, reading: "words" });
      context.answer(async () => result(JSON.stringify(plan({ facts: {
        comfortableMetres: { value: 400, from: "400 m" }, strokes: { value: ["freestyle"], from: "I swim mostly crawl but I hate butterfly" }, equipment: { value: ["fins"], from: "Fins" }, experience: { value: "regular", from: "Somewhere between beginner and intermediate" },
      } }))));
      expect(await swimPlanRequest(context.deps)).toEqual({ status: 200, body: { kind: "asked" } });
      expect(itemOf(context.tables, 1).ask).toEqual([STROKES_QUESTION, LEVEL_QUESTION]);
    });
  });

  describe("how they swim, as they keep it in their profile", () => {
    const on = "2027-01-05";
    const KEPT = { version: 1, strokes: { value: ["freestyle"], on }, equipment: { value: ["fins"], on }, experience: { value: "regular", on }, comfortableMetres: { value: 400, on } };
    const withProfile = (payload: Record<string, unknown>, swim: unknown) => ({ ...payload, profile: { ...(payload["profile"] as object), swim_profile: swim } });
    const NO_FACTS = async () => result(JSON.stringify({ weekdays: [2, 5], sessionMinutes: 40, weeks: 3, goal: "technique" }));

    it("is made from it with none of it asked for, and the plan says where each fact came from: varying only what the profile holds, the fact it does not hold is asked", async () => {
      const kept = await setup({ intake: said(), export: withProfile(pool(2500), KEPT), reply: NO_FACTS });
      expect(await swimPlanRequest(kept.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(itemOf(kept.tables).plan).toMatchObject({
        form: { strokes: ["freestyle"], equipment: ["fins"], experience: "regular", comfortableDistance: "400" },
        setup: [{ label: "Pool" }, { label: "Without stopping", basis: "profile" }, { label: "Strokes", basis: "profile" }, { label: "Equipment", value: "Fins", basis: "profile" }, { label: "Level", basis: "profile" }],
      });
      expect(kept.swimOf()["known"]).toMatchObject({ equipment: { value: ["fins"], on }, comfortableMetres: { value: 400, on } });
      const { equipment: _equipment, ...rest } = KEPT;
      const missing = await setup({ intake: said(), export: withProfile(pool(2500), rest), reply: NO_FACTS });
      expect(await swimPlanRequest(missing.deps)).toEqual({ status: 200, body: { kind: "asked" } });
      expect(itemOf(missing.tables).ask).toEqual([EQUIPMENT_QUESTION]);
    });

    it("stands for what the plan is made from over what they said earlier, and their words fill what it does not hold", async () => {
      const paddles = { ...KEPT, equipment: { value: ["paddles"], on } };
      const context = await setup({ intake: said(...KNOWN), export: withProfile(pool(2500), paddles) });
      expect(await swimPlanRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(itemOf(context.tables).plan).toMatchObject({ form: { equipment: ["paddles"] }, setup: [{ label: "Pool" }, { basis: "profile" }, { basis: "profile" }, { label: "Equipment", value: "Paddles", basis: "profile" }, { basis: "profile" }] });
      const { strokes: _strokes, ...gap } = KEPT;
      const filled = await setup({ intake: said(...KNOWN), export: withProfile(pool(2500), gap) });
      expect(await swimPlanRequest(filled.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(itemOf(filled.tables).plan!.setup.map((fact) => [fact.label, fact.basis])).toEqual([["Pool", "record"], ["Without stopping", "profile"], ["Strokes", "stated"], ["Equipment", "profile"], ["Level", "profile"]]);
    });

    it("replaces a running plan that was written for other equipment or strokes than they keep, and not one written for what they keep: varying only the equipment", async () => {
      const running = swimPlanRows({ start: "2027-01-11", weeks: 2 });
      const equipped = (kit: string[], strokes = ["freestyle", "backstroke"]) => withProfile({ ...pool(2500), ...running }, { ...KEPT, equipment: { value: kit, on }, strokes: { value: strokes, on } });
      const moved = await setup({ intake: said(), export: equipped(["fins"]), reply: NO_FACTS });
      expect(await swimPlanRequest(moved.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(itemOf(moved.tables).plan).toMatchObject({ form: { replacePlanId: SWIM_PLAN_ID, equipment: ["fins"] }, replaces: { poolM: 25 } });
      // The equipment the plan was written for, in another order, is the same equipment.
      const same = await setup({ intake: said(), export: equipped(["pull_buoy", "kickboard"], ["backstroke", "freestyle"]), reply: NO_FACTS });
      expect(await swimPlanRequest(same.deps)).toEqual({ status: 200, body: { kind: "stopped", reason: "has_plan" } });
      expect(same.calls).toHaveLength(0);
      // Held out: other strokes alone, and a profile that holds neither.
      const strokes = await setup({ intake: said(), export: equipped(["pull_buoy", "kickboard"], ["butterfly"]), reply: NO_FACTS });
      expect(await swimPlanRequest(strokes.deps)).toEqual({ status: 200, body: { kind: "made" } });
      const none = await setup({ intake: said(...KNOWN), export: { ...pool(2500), ...running } });
      expect(await swimPlanRequest(none.deps)).toEqual({ status: 200, body: { kind: "stopped", reason: "has_plan" } });
    });

    it("writes for the pool they keep, from the day they gave it, and the pool they said to the coach when that is later: the later of the two", async () => {
      const kept = (poolOn: string) => withProfile(pool(5000), { ...KEPT, pool: { numerator: 25, denominator: 1, unit: "m", on: poolOn } });
      const profile = await setup({ intake: said(...KNOWN), export: kept("2027-01-16") });
      await swimPlanRequest(profile.deps);
      expect(profile.swimOf()["poolM"]).toBe(25);
      const told = await setup({ intake: statedPool(20, "2027-01-17"), export: kept("2027-01-16") });
      await swimPlanRequest(told.deps);
      expect(told.swimOf()["poolM"]).toBe(20);
      const profileLater = await setup({ intake: statedPool(20, "2027-01-10"), export: kept("2027-01-16") });
      await swimPlanRequest(profileLater.deps);
      expect(profileLater.swimOf()["poolM"]).toBe(25);
    });
  });

  describe("how far they can swim without stopping, which is theirs to tell and has no default", () => {
  // Here the athlete has said how they swim apart from how far.
  const intake = said(...THE_REST);
  it("is how far they swim without stopping from the intake's own field for it, and not from a typical distance: the plan is made from the one and waits for the answer to the other", async () => {
    const field = (key: string, value: string) => ({ ...said(...THE_REST), swimming: { [key]: { value, provenance: "reported" } } });
    const claims = (words: string, value: number) => async () => result(JSON.stringify(plan({ facts: { comfortableMetres: { value, from: words } } })));
    const continuous = await setup({ intake: field("continuousDistance", "400 m"), reply: claims("400 m", 400) });
    expect(await swimPlanRequest(continuous.deps)).toEqual({ status: 200, body: { kind: "made" } });
    expect(itemOf(continuous.tables).plan!.setup[1]).toMatchObject({ label: "Without stopping", value: "400 m", basis: "stated", from: "400 m" });
    const typical = await setup({ intake: field("typicalDistance", "1 to 2 km"), reply: claims("1 to 2 km", 2000) });
    expect(await swimPlanRequest(typical.deps)).toEqual({ status: 200, body: { kind: "asked" } });
    const bound = await setup({ intake: field("continuousDistance", "at least 100 m with flip turns, exact limit unknown"), reply: claims("at least 100 m with flip turns, exact limit unknown", 100) });
    expect(await swimPlanRequest(bound.deps)).toEqual({ status: 200, body: { kind: "asked" } });
  });

  it("is asked when it is not in what they said, and the question is kept in place of a plan: varying only what they said, the plan is made", async () => {
      const silent = await setup({ intake: said(...THE_REST) });
      expect(await swimPlanRequest(silent.deps)).toEqual({ status: 200, body: { kind: "asked" } });
      expect(silent.previewSwim).not.toHaveBeenCalled();
      expect(itemOf(silent.tables)).toEqual({ kind: "swim", basis: expect.any(String), ask: [COMFORTABLE_QUESTION] });
      expect(spent(silent.tables)).toEqual([{ costUsd: 0.03, for: "swim" }]);
      const told = await setup();
      expect(await swimPlanRequest(told.deps)).toEqual({ status: 200, body: { kind: "made" } });
    });

    it("is not what a minimum, a total or repeats say, whatever the coach reads them as: the words are held to, and the plan waits for their answer", async () => {
      for (const words of ["I can swim at least 100 m with flip turns.", "I swim 1500 m in total per session.", "I do 8 x 50 m with 20 s rest."]) {
        const figure = Number(/\d+/.exec(words)![0]);
        const context = await setup({ intake: said(words, ...THE_REST), reply: async () => result(JSON.stringify(plan({ facts: { comfortableMetres: { value: figure, from: words } } }))) });
        expect(await swimPlanRequest(context.deps), words).toEqual({ status: 200, body: { kind: "asked" } });
        expect(itemOf(context.tables).ask, words).toEqual([COMFORTABLE_QUESTION]);
      }
    });

    it("is asked as the coach words it when it asks, and what it asked is given back to it the next time", async () => {
      const first = await setup({ intake: said(...THE_REST), reply: async () => result(JSON.stringify({ ask: ["How far can you swim without stopping, in metres?"] })) });
      expect(await swimPlanRequest(first.deps)).toEqual({ status: 200, body: { kind: "asked" } });
      expect(itemOf(first.tables).ask).toEqual(["How far can you swim without stopping, in metres?"]);
      // Answered since, which is a new basis: the plan is made and the question is given back with the request.
      await first.store.saveState({ intake: said(...KNOWN), roadmap, shared: true });
      first.answer(async () => result(JSON.stringify(plan())));
      expect(await swimPlanRequest(first.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(first.swimOf(1)["asked"]).toEqual(["How far can you swim without stopping, in metres?"]);
      expect(first.swimOf(0)).not.toHaveProperty("asked");
    });

    it("is answered in the conversation: what they wrote to the coach since is their word for it, the question that was open is replaced and the plan is made", async () => {
      const context = await setup({ intake });
      expect(await swimPlanRequest(context.deps)).toEqual({ status: 200, body: { kind: "asked" } });
      // The athlete's state is the same: it is the words they wrote that are new, and the request is not refused as one made already.
      await context.replies.keep({ text: FOUR_HUNDRED, noteId: null, questionId: null, quote: null, costUsd: 0, reading: "words" });
      context.answer(async () => result(JSON.stringify(plan())));
      expect(await swimPlanRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(proposals(context.tables).map((row) => row["status"]).sort()).toEqual(["pending", "superseded"]);
      expect(itemOf(context.tables, 1).plan!.setup[1]).toMatchObject({ label: "Without stopping", value: "400 m", basis: "stated", from: FOUR_HUNDRED });
    });

    it("is not the athlete's word for it when it is what they quoted of the coach's question, or words that say it is a bound: the plan waits, varying only the words", async () => {
      const quoted = await setup({ intake });
      await quoted.replies.keep({ text: "Not sure.", noteId: null, questionId: null, quote: FOUR_HUNDRED, costUsd: 0, reading: "words" });
      quoted.answer(async () => result(JSON.stringify(plan())));
      expect(await swimPlanRequest(quoted.deps)).toEqual({ status: 200, body: { kind: "asked" } });
      const bound = await setup({ intake });
      await bound.replies.keep({ text: "At least 400 m.", noteId: null, questionId: null, quote: null, costUsd: 0, reading: "words" });
      bound.answer(async () => result(JSON.stringify(plan({ facts: { comfortableMetres: { value: 400, from: "At least 400 m." } } }))));
      expect(await swimPlanRequest(bound.deps)).toEqual({ status: 200, body: { kind: "asked" } });
      const exact = await setup({ intake });
      expect(await swimPlanRequest(exact.deps)).toEqual({ status: 200, body: { kind: "asked" } });
      await exact.replies.keep({ text: "400 m.", noteId: null, questionId: null, quote: null, costUsd: 0, reading: "words" });
      exact.answer(async () => result(JSON.stringify(plan({ facts: { comfortableMetres: { value: 400, from: "400 m." } } }))));
      expect(await swimPlanRequest(exact.deps)).toEqual({ status: 200, body: { kind: "made" } });
    });

    it("is read from after the coach asked, and not from before: a bare distance they wrote earlier was not an answer to a question not yet asked", async () => {
      const context = await setup({ intake });
      await context.replies.keep({ text: "400 m.", noteId: null, questionId: null, quote: null, costUsd: 0, reading: "words" });
      context.answer(async () => result(JSON.stringify(plan({ facts: { comfortableMetres: { value: 400, from: "400 m." } } }))));
      expect(await swimPlanRequest(context.deps)).toEqual({ status: 200, body: { kind: "asked" } });
      // The question was asked after it was written: it is still not an answer to it.
      expect(await swimPlanRequest(context.deps)).toEqual({ status: 200, body: { kind: "asked" } });
      await context.replies.keep({ text: "400 m.", noteId: null, questionId: null, quote: null, costUsd: 0, reading: "words" });
      expect(await swimPlanRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
    });

    it("is read from after the coach first asked since its last plan, so that an answer to one question stands when the coach asks another: the athlete is not asked again for what they answered", async () => {
      const context = await setup({ intake, reply: async () => result(JSON.stringify({ ask: ["Which days can you swim?"] })) });
      expect(await swimPlanRequest(context.deps)).toEqual({ status: 200, body: { kind: "asked" } });
      await context.replies.keep({ text: "400 m.", noteId: null, questionId: null, quote: null, costUsd: 0, reading: "words" });
      // The coach still needs something else, and asks it: that does not take back what was answered.
      context.answer(async () => result(JSON.stringify({ ask: ["Which days can you swim?"] })));
      expect(await swimPlanRequest(context.deps)).toEqual({ status: 200, body: { kind: "asked" } });
      await context.replies.keep({ text: "Tuesdays and Fridays.", noteId: null, questionId: null, quote: null, costUsd: 0, reading: "words" });
      context.answer(async () => result(JSON.stringify(plan({ facts: { comfortableMetres: { value: 400, from: "400 m." } } }))));
      expect(await swimPlanRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(itemOf(context.tables, 2).plan!.setup[1]).toMatchObject({ label: "Without stopping", value: "400 m", basis: "stated", from: "400 m." });
    });

    it("is not read from before its last plan: what they answered to the question a plan was made from is not an answer to a later request", async () => {
      const context = await setup({ intake });
      expect(await swimPlanRequest(context.deps)).toEqual({ status: 200, body: { kind: "asked" } });
      await context.replies.keep({ text: "400 m.", noteId: null, questionId: null, quote: null, costUsd: 0, reading: "words" });
      context.answer(async () => result(JSON.stringify(plan({ facts: { comfortableMetres: { value: 400, from: "400 m." } } }))));
      expect(await swimPlanRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
      // What they have told the coach has changed since, and nothing was asked of them after the plan.
      await context.store.saveState({ intake: said("I only have 40 minutes."), roadmap, shared: true });
      expect(await swimPlanRequest(context.deps)).toEqual({ status: 200, body: { kind: "asked" } });
    });

    it("is read from the last 60 days of what they wrote, and a message that cannot be read leaves the plan to be made from the rest", async () => {
      const context = await setup({ intake });
      const kept = await context.replies.keep({ text: FOUR_HUNDRED, noteId: null, questionId: null, quote: null, costUsd: 0, reading: "words" });
      const row = context.tables["coach_memory"]!.find((entry) => entry["id"] === kept.statementId)!;
      row["recorded_at"] = "2026-11-01T10:00:00.000Z";
      context.answer(async () => result(JSON.stringify(plan())));
      expect(await swimPlanRequest(context.deps)).toEqual({ status: 200, body: { kind: "asked" } });
      row["recorded_at"] = "2026-11-19T10:00:00.000Z";
      expect(await swimPlanRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
      const unread = await setup({ intake });
      const broken = { ...unread.replies, replies: async () => { throw new Error("down"); } } as unknown as typeof unread.replies;
      expect(await swimPlanRequest({ ...unread.deps, replies: broken })).toEqual({ status: 200, body: { kind: "asked" } });
    });
  });

  describe("what they said about how they swim, held to their own words", () => {
    it("is the plan's strokes and equipment where their words say them, and what they said they do not have is left out: varying only the negation", async () => {
      const words = "I can swim 300 m without stopping. I don't have fins, only a pull buoy and a kickboard. I swim freestyle and some breaststroke.";
      const reply = (equipment: string[]) => async () => result(JSON.stringify(plan({ facts: {
        comfortableMetres: { value: 300, from: words }, strokes: { value: ["freestyle", "breaststroke"], from: words }, equipment: { value: equipment, from: words },
      } })));
      const held = await setup({ intake: said(words, LEVEL), reply: reply(["pull_buoy", "kickboard"]) });
      expect(await swimPlanRequest(held.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(itemOf(held.tables).plan!.setup).toEqual(expect.arrayContaining([
        expect.objectContaining({ label: "Strokes", value: "Freestyle, Breaststroke", basis: "stated" }),
        expect.objectContaining({ label: "Equipment", value: "Pull buoy, Kickboard", basis: "stated" }),
      ]));
      // The coach says fins as well: its claim is not what their words say, so there is no equipment they have said, and they are asked for it, with no default put in its place.
      const wrong = await setup({ intake: said(words, LEVEL), reply: reply(["pull_buoy", "fins"]) });
      expect(await swimPlanRequest(wrong.deps)).toEqual({ status: 200, body: { kind: "asked" } });
      expect(itemOf(wrong.tables)).toEqual({ kind: "swim", basis: expect.any(String), ask: [EQUIPMENT_QUESTION] });
    });

    it("stops, and writes no swim, for a pool in yards, and writes them for the pool of another length in metres", async () => {
      const words = "I can swim 300 yards without stopping.";
      const yards = await setup({ intake: said(words, ...THE_REST), export: pool(2286), reply: async () => result(JSON.stringify(plan({ facts: { comfortableMetres: { value: 274, from: words } } }))) });
      expect(await swimPlanRequest(yards.deps)).toEqual({ status: 200, body: { kind: "stopped", reason: "yard_pool" } });
      const other = await setup({ export: pool(2000) });
      expect(await swimPlanRequest(other.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(itemOf(other.tables).plan!.form).toMatchObject({ pool: "custom", poolLength: "20", poolUnit: "m" });
    });
  });

  describe("what the athlete said they cannot do", () => {
    it("holds a swim to the limit they gave for swimming, varying only the limit, and keeps what it refused paid for and not offered (DC-K4)", async () => {
      const limit = (maxMinutes: number) => ({ ...said(...KNOWN), sessionLimits: [{ modality: "swim", maxMinutes, provenance: "reported" }] });
      const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const over = await setup({ intake: limit(30) });
      expect(await swimPlanRequest(over.deps)).toEqual({ status: 200, body: { kind: "refused" } });
      expect(logged).toHaveBeenCalledWith(expect.stringMatching(/"event":"coach_swim_refused".*40 min/));
      expect(proposals(over.tables)).toHaveLength(0);
      expect(spent(over.tables)).toEqual([{ costUsd: 0.03, for: "swim" }]);
      expect(over.swimOf()["sessionLimits"]).toEqual([{ maxMinutes: 30 }]);
      const within = await setup({ intake: limit(60) });
      expect(await swimPlanRequest(within.deps)).toEqual({ status: 200, body: { kind: "made" } });
    });

    it("DC-K4: does not offer a block that schedules a swim during an absence", async () => {
      const away = { ...said(...KNOWN), unavailable: [{ from: "2027-01-26", until: "2027-01-26", provenance: "reported" }] };
      const absent = await setup({ intake: away });
      expect(await swimPlanRequest(absent.deps)).toEqual({ status: 200, body: { kind: "refused" } });
      expect(absent.tables["coach_proposals"]).toHaveLength(0);
      expect(absent.swimOf()["cannot"]).toEqual([{ from: "2027-01-26", until: "2027-01-26" }]);
      const present = await setup();
      await swimPlanRequest(present.deps);
      expect(itemOf(present.tables).plan!.notes.absentDates).toEqual([]);
    });
  });

  describe("a plan that is not made", () => {
    it("is paid for and not kept when the answer is not a plan, or the plan is outside what the module holds", async () => {
      const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const junk = await setup({ reply: async () => result("Sure, swim more.") });
      expect(await swimPlanRequest(junk.deps)).toEqual({ status: 200, body: { kind: "failed", code: "not_read" } });
      expect(spent(junk.tables)).toEqual([{ costUsd: 0.03, for: "swim" }]);
      for (const over of [{ weekdays: [] }, { sessionMinutes: 5 }, { weeks: 40 }]) {
        const refused = await setup({ reply: async () => result(JSON.stringify(plan(over))) });
        expect(await swimPlanRequest(refused.deps), JSON.stringify(over)).toEqual({ status: 200, body: { kind: "refused" } });
        expect(proposals(refused.tables)).toHaveLength(0);
        expect(spent(refused.tables)).toEqual([{ costUsd: 0.03, for: "swim" }]);
      }
      expect(logged).toHaveBeenCalled();
    });

    it("is paid for as far as it got when the model fails, whatever it says", async () => {
      const failing = await setup({ reply: async () => { throw new CoachProviderError("timeout", "too slow"); } });
      expect(await swimPlanRequest(failing.deps)).toEqual({ status: 200, body: { kind: "failed", code: "timeout" } });
      expect(proposals(failing.tables)).toHaveLength(0);
      const broken = await setup({ reply: async () => { throw new Error("boom"); } });
      expect(await swimPlanRequest(broken.deps)).toEqual({ status: 200, body: { kind: "failed", code: "error" } });
    });

    it("is not a plan when the module will not preview it: the module's answer decides, and a module that is off is said to be not available", async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      for (const [reason, expected] of [["guidance", { status: 200, body: { kind: "stopped", reason: "too_short" } }], ["invalid", { status: 200, body: { kind: "refused" } }], ["off", { status: 200, body: { kind: "stopped", reason: "not_available" } }]] as const) {
        const context = await setup();
        expect(await swimPlanRequest({ ...context.deps, previewSwim: async () => ({ ok: false, reason }) }), reason).toEqual(expected);
        expect(proposals(context.tables)).toHaveLength(0);
        expect(spent(context.tables)).toEqual([{ costUsd: 0.06, for: "swim" }]);
      }
    });

    it("is said, and not retried as a plan that could not be made, when they swim less than one length of the pool: the module makes no pool plan from it; one length is enough", async () => {
      const shorter = (words: string) => async () => result(JSON.stringify(plan({ facts: { comfortableMetres: { value: Number(/\d+/.exec(words)![0]), from: words } } })));
      const words = "I can swim 15 m without stopping.";
      const short = await setup({ intake: said(words, ...THE_REST), reply: shorter(words) });
      expect(await swimPlanRequest(short.deps)).toEqual({ status: 200, body: { kind: "stopped", reason: "too_short" } });
      expect(short.previewSwim).not.toHaveBeenCalled();
      expect(proposals(short.tables)).toHaveLength(0);
      expect(spent(short.tables)).toEqual([{ costUsd: 0.03, for: "swim" }]);
      const one = "I can swim 25 m without stopping.";
      const enough = await setup({ intake: said(one, ...THE_REST), reply: shorter(one) });
      expect(await swimPlanRequest(enough.deps)).toEqual({ status: 200, body: { kind: "made" } });
      // In a pool of another length the same distance is more or less than a length.
      const fifty = await setup({ intake: said(one, ...THE_REST), export: pool(5000), reply: shorter(one) });
      expect(await swimPlanRequest(fifty.deps)).toEqual({ status: 200, body: { kind: "stopped", reason: "too_short" } });
    });

    it("is not kept for a state that is not the athlete's any more: what they said while the coach was asked is the new basis, and the old plan is paid for and dropped", async () => {
      const context = await setup();
      context.answer(async () => { await context.store.saveState({ intake: said(...KNOWN, "I swim on Mondays only."), roadmap, shared: true }); return result(JSON.stringify(plan())); });
      expect(await swimPlanRequest(context.deps)).toEqual({ status: 200, body: { kind: "failed", code: "state_changed" } });
      expect(proposals(context.tables)).toHaveLength(0);
      expect(spent(context.tables)).toEqual([{ costUsd: 0.03, for: "swim" }]);
      const stopped = await setup();
      stopped.answer(async () => { await stopped.store.saveState({ intake: said(...KNOWN), roadmap, shared: false }); return result(JSON.stringify(plan())); });
      expect(await swimPlanRequest(stopped.deps)).toEqual({ status: 200, body: { kind: "failed", code: "state_changed" } });
    });
  });

  describe("a request made again", () => {
    it("decides a plan whose first day has gone stale and makes a new one, since it can be neither accepted nor asked for as it stands; one that starts today still stands", async () => {
      const context = await setup();
      expect(await swimPlanRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
      const kept = proposals(context.tables)[0]!;
      const item = (kept["items"] as { plan: { start: string } }[])[0]!;
      // The export is of the day before the plan starts, and then of the plan's first day.
      expect(await swimPlanRequest(context.deps)).toEqual({ status: 200, body: { kind: "already", status: "pending" } });
      item.plan.start = "2027-01-17";
      expect(await swimPlanRequest(context.deps)).toEqual({ status: 200, body: { kind: "already", status: "pending" } });
      expect(proposals(context.tables).map((row) => row["status"])).toEqual(["pending"]);
      item.plan.start = "2027-01-16";
      expect(await swimPlanRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(proposals(context.tables).map((row) => row["status"]).sort()).toEqual(["pending", "stale"]);
      expect(context.calls).toHaveLength(2);
    });

    it("is the plan already kept, with no second model call, while it is open and the athlete's state is the same", async () => {
      const context = await setup();
      expect(await swimPlanRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(await swimPlanRequest(context.deps)).toEqual({ status: 200, body: { kind: "already", status: "pending" } });
      expect(context.calls).toHaveLength(1);
      expect(proposals(context.tables)).toHaveLength(1);
    });

    it("is a plan of its own once the athlete has said something since, and the one before it is superseded", async () => {
      const context = await setup();
      await swimPlanRequest(context.deps);
      await context.store.saveState({ intake: said(...KNOWN, "I only have 40 minutes."), roadmap, shared: true });
      expect(await swimPlanRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(context.calls).toHaveLength(2);
      expect(proposals(context.tables).map((row) => row["status"]).sort()).toEqual(["pending", "superseded"]);
    });

    it("reads what was kept before it asks anything: when that cannot be read it says so", async () => {
      const context = await setup();
      const broken = { ...context.replies, swimProposals: async () => { throw new Error("down"); } } as unknown as typeof context.replies;
      expect(await swimPlanRequest({ ...context.deps, replies: broken })).toEqual({ status: 503, body: { kind: "failed", code: "not_read" } });
      expect(context.calls).toHaveLength(0);
    });
  });

  it("reads a pool record only from the weeks that count: a swim long ago is no pool, and the latest swim's pool is the pool", async () => {
    const old = { ...raw, garmin_activities: [...(raw["garmin_activities"] as Record<string, unknown>[]), { garmin_activity_id: 7002, started_at: "2026-08-03T07:00:00Z", sport: "lap_swimming", duration_s: 2400, distance_m: 1500, summary: { poolLength: 2500, movingDuration: 1900 } }] };
    const none = await setup({ export: old });
    expect(await swimPlanRequest(none.deps)).toEqual({ status: 200, body: { kind: "stopped", reason: "no_pool" } });
    const fifty = await setup({ export: pool(5000) });
    expect(await swimPlanRequest(fifty.deps)).toEqual({ status: 200, body: { kind: "made" } });
    expect(itemOf(fifty.tables).plan!.form).toMatchObject({ pool: "50m" });
  });

  it("is made for the pool the athlete said they swim in, when the watch has none or records another from before they said it, and for the watch's pool when it recorded a swim after they said it: varying only what they said (DC-K4)", async () => {
    const stated = statedPool;
    const old = { ...raw, garmin_activities: (raw["garmin_activities"] as Record<string, unknown>[]).filter((activity) => !String(activity["sport"]).includes("swim")) };
    const poolOf = (made: Awaited<ReturnType<typeof setup>>) => ({ form: itemOf(made.tables).plan!.form, fact: itemOf(made.tables).plan!.setup.find((entry) => entry.label === "Pool") });
    // No pool swim on the watch: without what they said there is no pool, and with it the plan is for that pool.
    expect(await swimPlanRequest((await setup({ export: old })).deps)).toEqual({ status: 200, body: { kind: "stopped", reason: "no_pool" } });
    const none = await setup({ intake: stated(25, "2027-01-17"), export: old });
    expect(await swimPlanRequest(none.deps)).toEqual({ status: 200, body: { kind: "made" } });
    expect(poolOf(none)).toMatchObject({ form: { pool: "25m" }, fact: { value: "25 m", basis: "stated" } });
    // The watch recorded 50 m on the 12th. They said 25 m on the 17th: the plan is for 25 m, and without what they said it is for 50 m.
    const said25 = await setup({ intake: stated(25, "2027-01-17"), export: pool(5000) });
    expect(await swimPlanRequest(said25.deps)).toEqual({ status: 200, body: { kind: "made" } });
    expect(poolOf(said25)).toMatchObject({ form: { pool: "25m" }, fact: { value: "25 m", basis: "stated" } });
    const unsaid = await setup({ export: pool(5000) });
    await swimPlanRequest(unsaid.deps);
    expect(poolOf(unsaid)).toMatchObject({ form: { pool: "50m" }, fact: { value: "50 m", basis: "record" } });
    // What they said begins on a day: the watch's 50 m swim on the 12th is after the 10th, so it is later than what they said.
    const later = await setup({ intake: stated(25, "2027-01-10"), export: pool(5000) });
    await swimPlanRequest(later.deps);
    expect(poolOf(later)).toMatchObject({ form: { pool: "50m" }, fact: { basis: "record" } });
    const ahead = await setup({ intake: stated(25, "2027-01-10", { from: "2027-02-01" }), export: pool(5000) });
    await swimPlanRequest(ahead.deps);
    expect(poolOf(ahead)).toMatchObject({ form: { pool: "50m" }, fact: { basis: "record" } });
  });

  it("is made for the week in progress when an earlier note moved the plan past it: the plan is brought back to that week first, and its first week is the plan's first", async () => {
    const week = syntheticExport({ asOf: "2027-01-25" });
    const swum = { garmin_activity_id: 7001, started_at: "2027-01-23T07:00:00Z", sport: "lap_swimming", duration_s: 2400, distance_m: 1500, summary: { poolLength: 2500, movingDuration: 1900 } };
    const context = await setup({ export: { ...week, garmin_activities: [...(week["garmin_activities"] as Record<string, unknown>[]), swum] } });
    await context.store.saveState({ intake: said(...KNOWN), roadmap: planMovedPastTheWeek(), shared: true });
    expect(headOf((await context.store.state())!.roadmap!.roadmap).facts.start).toBe("2027-02-01");
    expect(await swimPlanRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
    const head = headOf((await context.store.state())!.roadmap!.roadmap);
    expect(head.facts.start).toBe("2027-01-25");
    expect(context.swimOf()).toMatchObject({ start: "2027-01-25" });
    expect((context.swimOf()["skeleton"] as { weekStart: string }[])[0]).toMatchObject({ weekStart: "2027-01-25" });
    expect(proposals(context.tables)[0]).toMatchObject({ basis: expect.stringContaining(head.id) });
  });
});
