import { afterEach, describe, expect, it, vi } from "vitest";
import { addDaysToYmd } from "../dates";
import type { BlockRecord, BlockReview } from "./block-review";
import { headOf, phasesFrom } from "./accepted-roadmap";
import { blockLength, blockWeeksOf, type Block } from "./block";
import { COACH_PROGRAM_ID, weekToRows } from "./coach-program";
import { coachStore } from "./coach-store";
import { resultsOf } from "./activity-result";
import { sourceOf } from "./competition-review";
import { fakeClient } from "./fake-client";
import { readCoachCalendar } from "./record-reader";
import { planWeekWrite, preservedWeek } from "./week-write";
import { coachPageOf } from "./page-model";
import { proposeSeason } from "./season-proposal";
import { completedWeek } from "./layout-lived";
import { fusedSessionsWithSources } from "./load-fusion";
import { basisOf } from "./reply";
import { intake, raw, roadmap, roadmapFor, withResponse } from "./reply-fixtures";
import { applyRequest, changeRequest } from "./reply-request";
import { addReviewedMovements, privateMovementRows } from "./movement-library";
import { catalogFor, identifyMovements, movementOptions, planningCatalog, resolveMovements, type MovementSelections } from "./movement-review";
import { logProblems } from "./workout-log";
import { CUSTOM_EMPTY_PRESET } from "../settings/equipment-presets";
import { CoachProviderError, type CoachResult } from "./provider";
import { replyStore } from "./reply-store";
import { seedCatalog } from "./seed-catalog";
import { catalogLines } from "./session-parts";
import { storedSwimPlan } from "./swim-proposal-fixtures";
import { decisionHistory } from "./planning-checks";
import { swimPlanRows, SWIM_PLAN_ID } from "./swim-plan-fixtures";
import { syntheticExport } from "./synthetic-athlete";
import { layoutFits, retryTask, WEEK_LAYOUT_SYSTEM, WEEK_LAYOUT_TASK, type WeekLayout } from "./week-layout";
import { weekLayoutRequest, type WeekRequestDeps } from "./week-layout-request";
import { planMovedPastTheWeek } from "./week-in-progress-fixtures";
import { MIN_PROPOSAL_MS, REQUEST_BUDGET_MS, writeNoteRequest } from "./write-note-request";

const A = "user-a";
const WEEK = "2027-01-18";
const env = { COACH_AZURE_BASE_URL: "https://example.openai.azure.com/openai/v1", COACH_AZURE_API_KEY: "secret-key" };
const result = (text: string, costUsd = 0.08): CoachResult => ({ text, inputTokens: 1, outputTokens: 1, costUsd, requestId: null, manifest: {} as CoachResult["manifest"] });

const MOVES = ["bench-press-flat", "pull-up-overhand", "lateral-raise-db", "face-pull", "pull-up-neutral"];
/** What a session is, as the coach is asked to say it: exercises for strength and HYROX, and lines of what to do for the rest, with exercises that add up to about the session's minutes. */
const detail = (modality: string, minutes: number) => modality === "strength" || modality === "hyrox"
  ? { parts: Array.from({ length: Math.ceil((minutes * 0.9 * 60) / (4 * 160)) }, (_, index) => ({ kind: "movement", slug: MOVES[index % MOVES.length], role: index === 0 ? "main" : "accessory", sets: 4, reps: index === 0 ? "5" : "8", load: "RIR 2", restSeconds: 120 })) }
  : modality === "run" || modality === "bike"
    ? { parts: [{ kind: "cardio", slug: modality === "run" ? "run-easy-z2" : "bike-outdoor-easy", intensity: "z2", intervals: [{ label: "Steady", effort: "easy", seconds: minutes * 60 }] }] }
    : { steps: ["10 min easy", "Steady in the middle", "10 min easy"] };
const session = (modality: string, minutes: number, intensity = "moderate") => ({ modality, title: `${modality} session`, minutes, intensity, ...detail(modality, minutes) });
/** A week that sits within the conventions of the plan week (strength 125, running 90, swimming 80 minutes), with the runs on the athlete's usual days. */
const days = (over: Record<string, unknown[]> = {}) => ({
  Mon: [session("strength", 60)], Tue: [session("swim", 40, "hard")], Wed: [session("run", 45)], Thu: [session("strength", 65)], Fri: [session("run", 45, "hard")], Sat: [session("swim", 40, "easy")], Sun: [], ...over,
});
const answer = (over: Record<string, unknown[]> = {}, reasons: string[] = ["Two runs, one of them hard."]) => JSON.stringify({ days: days(over), reasons });

type Call = { system: string; task: string; body: string; config: { maxOutputTokens: number; timeoutMs: number; maxRetries?: number } };
/** What the coach was given of the week, as far as the tests read it. */
type BriefWeek = { days: { day: string; over?: true }[]; [key: string]: unknown };

async function setup(options: { shared?: boolean; intake?: Record<string, unknown>; export?: Record<string, unknown>; reply?: () => Promise<CoachResult> } = {}) {
  const fake = fakeClient();
  const store = coachStore(fake.client, A);
  await store.saveState({ intake: options.intake ?? intake, roadmap, shared: options.shared ?? true });
  const replies = replyStore(fake.client, fake.client, A);
  const calls: Call[] = [];
  let reply = options.reply ?? (async () => result(answer()));
  const ask: NonNullable<WeekRequestDeps["ask"]> = async (config, call) => {
    calls.push({ system: call.system, task: call.task, body: call.prepared.body, config: { maxOutputTokens: config.maxOutputTokens, timeoutMs: config.timeoutMs, ...(config.maxRetries !== undefined ? { maxRetries: config.maxRetries } : {}) } });
    return reply();
  };
  const payload = options.export ?? raw;
  const readExport = vi.fn(async () => ({ ok: true as const, payload }));
  const deps: WeekRequestDeps = { store, replies, readExport, env, ask };
  const briefOf = (index = 0) => (JSON.parse(calls[index]!.body) as { brief: { training: { week: BriefWeek }; garmin?: Record<string, unknown> } }).brief;
  return { ...fake, store, replies, calls, deps, readExport, briefOf, answer: (next: typeof reply) => { reply = next; } };
}

const spent = (tables: Record<string, Record<string, unknown>[]>) => tables["coach_memory"]!.map((row) => row["data"]);
const proposals = (tables: Record<string, Record<string, unknown>[]>) => tables["coach_proposals"]!;
const validLayout = (weekStart = WEEK): WeekLayout => ({ weekStart, reasons: [], days: { Mon: [{ modality: "strength", title: "Strength", minutes: 60, intensity: "moderate" }], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [] } });

afterEach(() => vi.restoreAllMocks());

it("DC-K4: gives the layout writer a sport-specific gap alongside the accepted week, without changing its target", async () => {
  const context = await setup({ export: syntheticExport({ asOf: "2027-01-17", noRunsFrom: "2027-01-04" }) });
  expect((await weekLayoutRequest(context.deps)).body.kind).toBe("made");
  const week = context.briefOf().training.week;
  expect(week.rebuildReview).toMatchObject({ sports: [{ modality: "run", weeksWithoutSportLogged: 2 }] });
  expect(week.plan).toMatchObject({ minutes: { run: headOf(roadmap.roadmap).skeleton.weeks[0]!.minutes.run } });
  expect((await context.store.state())!.roadmap).toEqual(roadmap);
});

it("DC-K4: leaves session count to the weekly writer for a time-only strength decision and checks the delivered time", async () => {
  const context = await setup();
  const accepted = structuredClone(roadmap);
  const decision = { metric: "minutes", modality: "strength", minimum: 90, timing: "weekly",
    why: "Restore time for lifting.", expected: "Maintain strength.", review: "Compare working loads." } as const;
  headOf(accepted.roadmap).intents[0]!.commitments = [decision];
  await context.store.saveState({ roadmap: accepted });
  let attempt = 0;
  context.answer(async () => result(++attempt === 1 ? answer({ Thu: [] }) : answer()));
  expect((await weekLayoutRequest(context.deps)).body.kind).toBe("made");
  expect(context.briefOf().training.week).toMatchObject({ strengthDetailDue: "sessions", decisions: [decision] });
  expect(context.calls).toHaveLength(2);
  const [saved] = await context.replies.weekProposals("1970-01-01", 1);
  expect(saved?.layout.days.Thu[0]?.modality).toBe("strength");
});

const full = (minutes: number) => {
  const lift = session("strength", minutes);
  return { ...lift, parts: lift.parts?.map((part, index) => index === 2 ? { ...part, slug: "back-squat-high-bar" } : part) };
};

it("DC-K4: follows four approved weeks across variable pool access, external runs, an omitted ride and a missed lift", async () => {
  const elsewhere = { ...intake, runSchedule: { source: "club", days: ["Wed", "Fri"], provenance: "reported" } };
  const context = await setup({ intake: elsewhere });
  const accepted = roadmapFor(elsewhere, { externalRuns: true });
  const head = headOf(accepted.roadmap);
  const base = { timing: "weekly" as const, why: "Keep practice.", expected: "Maintain strength.", review: "Compare working sets." };
  const end = addDaysToYmd(WEEK, 27);
  for (const phase of head.intents.filter((entry) => entry.from <= end)) {
    const dates = { from: phase.from, until: phase.until < end ? phase.until : end };
    phase.commitments = [
      { ...base, ...dates, metric: "fullBodyDays", modality: "strength", minimum: 2 },
      { ...base, ...dates, metric: "optional", modality: "bike", minimum: 0 },
    ];
  }
  await context.store.saveState({ roadmap: accepted });
  const travel = addDaysToYmd(WEEK, 10);
  const pb = addDaysToYmd(WEEK, 14);
  const feedback = "My legs felt heavy after the club run. I was travelling on Thursday.";
  let asOf = addDaysToYmd(WEEK, -1);
  const readExport = async () => {
    const payload = syntheticExport({ asOf, benchPbOn: pb });
    for (const [key, field] of [["sessions", "performed_at"], ["garmin_activities", "started_at"]] as const) {
      payload[key] = (payload[key] as Record<string, string>[]).filter((row) => {
        const date = row[field]!.slice(0, 10);
        return date !== travel && !(row.sport === "lap_swimming" && date >= addDaysToYmd(WEEK, 7) && date < pb);
      });
    }
    return { ok: true as const, payload };
  };
  for (let i = 0; i < 4; i++) {
    const monday = addDaysToYmd(WEEK, i * 7);
    context.answer(async () => result(answer({ Mon: [full(50)], Thu: [full(50)], Wed: [{ ...session("run", 45), held: true }],
      Fri: [{ ...session("run", 45, "hard"), held: true }], ...(i === 1 ? { Tue: [], Sat: [] } : {}) })));
    expect((await weekLayoutRequest({ ...context.deps, readExport, scheduled: true })).body.kind).toBe("made");
    const [offer] = await context.replies.weekProposals("1970-01-01", 1);
    expect(offer?.weekStart).toBe(monday);
    expect(Object.values(offer!.layout.days).flat().filter((s) => s.held && s.modality === "run")).toHaveLength(2);
    await context.replies.decide(offer!.id, "approved");
    asOf = addDaysToYmd(monday, 6);
    if (i === 1) await context.replies.keep({ reading: "words", text: feedback, noteId: null, questionId: null, quote: null, costUsd: 0 });
    const briefs: string[] = [];
    const outcome = await writeNoteRequest({ ...context.deps, readExport, proposing: { replies: context.replies, day: String },
      ask: async (_, call) => {
        briefs.push(call.prepared.body);
        return result(JSON.stringify({ summary: "Review.", questions: [] }));
      } });
    expect(outcome.body).toMatchObject({ kind: "written" });
    const weekly = JSON.parse(briefs[0]!).brief.training.weekly;
    const rows = weekly.decisionHistory.filter((row: { weekStart: string }) => row.weekStart === monday);
    expect(rows, monday).toEqual(expect.arrayContaining([
      expect.objectContaining({ decision: expect.objectContaining({ metric: "optional" }), delivery: "none logged", logged: { status: "unknown", value: null } }),
      expect.objectContaining({ decision: expect.objectContaining({ metric: "fullBodyDays" }), scheduled: { status: "fulfilled", value: 2 } }),
    ]));
    if (i === 1) {
      expect(briefs[0]).toContain(feedback);
      expect(weekly.read.modalities.find((item: { modality: string }) => item.modality === "swim")?.did ?? 0).toBe(0);
      expect(rows[0].logged).toMatchObject({ status: "partial", value: 1 });
    }
    if (i === 2) expect(rows[0].evidence).toContainEqual(expect.objectContaining({ date: pb, kg: 95, reps: 3 }));
  }
});

it("DC-K4: asks for a reason for a large jump, not a minor overrun, and leaves the decision reviewable", async () => {
  for (const [extra, count] of [[15, 1], [200, 2]] as const) {
    const context = await setup({ reply: async () => result(answer({ Sat: [session("swim", 40, "easy"), session("bike", extra, "easy")] })) });
    expect((await weekLayoutRequest(context.deps)).body.kind).toBe("made");
    expect(context.calls).toHaveLength(count);
    if (count === 2) expect(context.calls[1]?.task).toContain("week-rise");
  }
});

it("DC-K4: an event-specific build reconsiders a repeated easy prescription and can keep it with a reason", async () => {
  const context = await setup();
  const accepted = structuredClone(roadmap);
  const head = headOf(accepted.roadmap);
  head.facts.events = [{ date: "2027-02-28", kind: "run", priority: "A" }];
  await context.store.saveState({ roadmap: accepted });
  for (const weekStart of ["2027-01-04", "2027-01-11"]) {
    const layout = validLayout(weekStart);
    layout.days.Wed = [{ modality: "run", title: "Easy run", intensity: "easy", minutes: 40, note: "Stop if effort rises.",
      parts: [{ kind: "cardio", slug: "run-easy-z2", intensity: "z2", intervals: [{ effort: "easy", label: "Easy", seconds: 2400 }] }] }];
    const { proposalId } = await context.replies.keepWeek({ layout, basis: weekStart, warnings: [], detail: true, costUsd: 0 });
    await context.replies.decide(proposalId, "approved");
  }
  const why = "Keep the easy route until we compare effort on Friday.";
  const easy = [session("run", 45, "easy")];
  let attempts = 0;
  context.answer(async () => result(JSON.stringify({ days: days({ Wed: easy, Fri: easy }), reasons: [why],
    departures: ++attempts === 1 ? [] : [{ guideline: "event-practice", why }] })));
  expect((await weekLayoutRequest(context.deps)).body.kind).toBe("made");
  expect(context.briefOf().training.week.practice).toMatchObject({ revisit: [{ modality: "run", drill: "run-easy-z2" }] });
  const practice = context.briefOf().training.week.earlierPractice;
  if (!Array.isArray(practice)) throw new Error("Expected workout history");
  const [recent, ...older] = practice;
  expect(recent).toMatchObject({
    prescribed: expect.arrayContaining([expect.objectContaining({ date: "2027-01-06", modality: "run",
      parts: [expect.objectContaining({ intervals: [expect.objectContaining({ seconds: 2400 })] })] })]),
    logged: expect.arrayContaining([expect.objectContaining({ date: "2027-01-06", modality: "run" })]),
  });
  expect(older).toContainEqual(expect.objectContaining({ coverage: "sample", logged: expect.arrayContaining([
    expect.objectContaining({ modality: "run", cardio: expect.objectContaining({ distanceM: 9000 }) }),
  ]) }));
  expect(context.briefOf().training.week.lastWeek).toMatchObject({ days: expect.arrayContaining([
    expect.objectContaining({ day: "Wed", layout: [expect.objectContaining({ modality: "run", note: "Stop if effort rises." })] }),
  ]) });
  expect(context.calls[1]?.task).toContain("event-practice");
  const [pending] = await context.replies.weekProposals("1970-01-01", 1, ["pending"]);
  expect(pending?.warnings).toContainEqual(expect.stringContaining(why));
});

it("DC-K4: checks the promised full-body days even when a split routine meets the time and frequency", async () => {
  const context = await setup();
  const accepted = structuredClone(roadmap);
  headOf(accepted.roadmap).intents[0]!.commitments = [{ metric: "fullBodyDays", modality: "strength", minimum: 2,
    timing: "weekly", why: "Practise the main lifts.", expected: "Maintain strength.", review: "Compare working loads." }];
  await context.store.saveState({ roadmap: accepted });
  let attempt = 0;
  context.answer(async () => result(++attempt === 1 ? answer() : answer({ Mon: [full(60)], Thu: [full(65)] })));
  expect((await weekLayoutRequest(context.deps)).body.kind).toBe("made");
  expect(context.calls).toHaveLength(2);
  const [saved] = await context.replies.weekProposals("1970-01-01", 1);
  for (const day of ["Mon", "Thu"] as const) {
    expect(saved?.layout.days[day][0]?.parts).toContainEqual(expect.objectContaining({ slug: "back-squat-high-bar" }));
  }
});

it("DC-K4: keeps added weight, assistance, side counts and station cues through the first calendar write", async () => {
  const context = await setup({ reply: async () => result(answer({
    Mon: [{ ...session("strength", 30), parts: [
      { kind: "movement", slug: "weighted-pull-up", sets: 2, reps: "4", load: "+5 kg" },
      { kind: "movement", slug: "bar-muscle-up", sets: 1, reps: 1, load: "Foot-assisted, RIR 3", notes: "Use the low bar." },
      { kind: "movement", slug: "single-leg-rdl-bb", sets: 1, reps: "6 each side", load: "20 kg" },
    ] }],
    Sun: [{ ...session("hyrox", 15, "easy"), parts: [{ kind: "circuit", name: "Stations", rounds: 2, movements: [
      { slug: "farmer-carry-kb", metres: 40, load: "Light; finish with grip to spare" },
      { slug: "walking-lunge", reps: 8, load: "Bodyweight, RIR 4" },
    ] }] }],
  })) });
  expect((await weekLayoutRequest(context.deps)).body.kind).toBe("made");
  expect(context.calls).toHaveLength(1);
  const [saved] = await context.replies.weekProposals("1970-01-01", 1);
  const { rows } = weekToRows(saved!.layout, { today: WEEK, catalog: seedCatalog(), weekIndex: 0 });
  const items = rows.flatMap((row) => row.prescription.items);
  const first = (slug: string) => items.find((item) => item.movementSlug === slug && item.kind !== "warmup");
  expect(first("weighted-pull-up")?.targetWeightKg).toBe(5);
  expect(first("bar-muscle-up")).toMatchObject({ targetRir: { min: 3 }, notes: "Foot-assisted. Use the low bar." });
  expect(first("single-leg-rdl-bb")).toMatchObject({ reps: 6, meta: { authoredReps: "6/side" } });
  expect(first("farmer-carry-kb")).toMatchObject({ notes: "Light; finish with grip to spare", distanceM: { min: 40 } });
  expect(first("farmer-carry-kb")?.targetWeightKg).toBeUndefined();
  expect(first("walking-lunge")).toMatchObject({ notes: "Bodyweight", targetRir: { min: 4 } });
});

it.each(["missing sets", "relative effort"])("DC-K4: repairs %s and writes the approved load and last set to the calendar", async (problem) => {
  const context = await setup();
  const accepted = structuredClone(roadmap);
  const slug = "bench-press-flat";
  headOf(accepted.roadmap).intents[0]!.commitments = [{ metric: "movement", modality: "strength", minimum: 1,
    timing: "weekly", why: "Add one rep.", expected: "Hold effort.", review: "Compare sets.", trainingDay: 1, slug,
    setPlan: [4, 4, 5].map((reps) => ({ reps, loadKg: 80 })) }];
  await context.store.saveState({ roadmap: accepted });
  const group = (sets: number, reps: number) => ({ kind: "movement", slug, sets, reps, load: "80 kg", restSeconds: 150, role: "main" });
  let attempts = 0;
  const approved = [group(2, 4), group(1, 5)];
  const draft = problem === "missing sets" ? [group(1, 5)] : approved.map((part) => ({ ...part, load: "RIR 2" }));
  context.answer(async () => result(answer({ Mon: [{ ...session("strength", 30), parts: ++attempts === 1 ? draft : approved }] })));
  expect((await weekLayoutRequest(context.deps)).body.kind).toBe("made");
  expect(attempts).toBe(2);
  const [saved] = await context.replies.weekProposals("1970-01-01", 1);
  const calendar = weekToRows(saved!.layout, { today: WEEK, catalog: seedCatalog(), weekIndex: 0 });
  expect(saved!.warnings.some((line) => line.includes("75 kg") && line.includes("1RM"))).toBe(true);
  expect(calendar.rows.find((row) => row.date === WEEK)?.prescription.items.filter((item) => item.kind === "main"))
    .toMatchObject([4, 4, 5].map((reps) => ({ reps, targetWeightKg: 80 })));
});

it.each(["restore", "explain", "unresolved", "unchanged"])("DC-K4: a targeted adjustment checks the rest of the accepted strength work (%s)", async (mode) => {
  const context = await setup();
  const accepted = structuredClone(roadmap);
  const slug = "bench-press-flat";
  headOf(accepted.roadmap).intents[0]!.commitments = [{ metric: "movement", modality: "strength", minimum: 1,
    timing: "weekly", why: "One extra rep.", expected: "Hold effort.", review: "Compare sets.", trainingDay: 1, slug,
    setPlan: [4, 4, 5].map((reps) => ({ reps, loadKg: 80 })), restSeconds: 180 }];
  await context.store.saveState({ roadmap: accepted });
  const bench = (sets: number, reps: number) => ({ kind: "movement" as const, slug, sets, reps, restSeconds: 180, load: "80 kg" });
  const row = (sets: number, restSeconds: number) => ({ kind: "movement" as const, slug: "cable-row-seated", sets, reps: 8,
    load: "40 kg", restSeconds, notes: "Pause at the ribs." });
  const previous = validLayout("2027-01-11");
  previous.days.Mon[0]!.parts = [bench(3, 4), row(2, 150)];
  const { proposalId } = await context.replies.keepWeek({ layout: previous, basis: "previous", warnings: [], costUsd: 0, detail: true });
  await context.replies.decide(proposalId, "approved");
  const why = "Shorter rowing rests leave time for the next session.";
  let calls = 0;
  context.answer(async () => {
    calls++;
    const rest = mode === "unchanged" || (mode === "restore" && calls === 2) ? 150 : 90;
    const parts = [bench(2, 4), bench(1, 5), row(1, rest), row(1, rest)];
    return result(JSON.stringify({ days: days({ Mon: [{ ...session("strength", 20), parts }], Thu: [] }),
      reasons: [], departures: mode === "explain" ? [{ guideline: "strength-continuity", why }] : [] }));
  });
  expect((await weekLayoutRequest(context.deps)).body.kind).toBe("made");
  expect(context.briefOf().training.week.lastWeek).toMatchObject({ days: expect.arrayContaining([expect.objectContaining({
    layout: [expect.objectContaining({ parts: previous.days.Mon[0]!.parts })],
  })]) });
  expect(calls).toBe(mode === "restore" || mode === "unresolved" ? 2 : 1);
  if (calls === 2) expect(context.calls[1]!.task).toContain("strength-continuity");
  const [pending] = await context.replies.weekProposals("1970-01-01", 1);
  const restChanges = pending!.warnings.filter((line) => line.includes("150 to 90"));
  expect(restChanges).toHaveLength(mode === "explain" || mode === "unresolved" ? 1 : 0);
  if (mode === "explain") expect(restChanges[0]).toContain(why);
  const saved = weekToRows(pending!.layout, { today: WEEK, catalog: seedCatalog(), weekIndex: 0 });
  expect(saved.rows[0]!.prescription.items.map((item) => item.meta?.restSeconds)).toEqual(
    [180, 180, 180, ...(mode === "explain" || mode === "unresolved" ? [90, 90] : [150, 150])]);
});

it("DC-K4: a correction with the wrong weight cannot replace a relative target", async () => {
  const context = await setup();
  const accepted = structuredClone(roadmap);
  const slug = "weighted-pull-up";
  headOf(accepted.roadmap).intents[0]!.commitments = [{ metric: "movement", modality: "strength", minimum: 1,
    timing: "weekly", why: "Keep the load.", expected: "Hold effort.", review: "Check reps.", day: "Mon",
    slug, sets: 2, reps: 5, loadKg: 5 }];
  await context.store.saveState({ roadmap: accepted });
  context.answer(async () => result(answer({ Mon: [{ ...session("strength", 30), parts: [
    { kind: "movement", slug, sets: 2, reps: 5, load: context.calls.length === 1 ? "RIR 2" : "+10 kg" },
  ] }] })));
  expect((await weekLayoutRequest(context.deps)).body.kind).toBe("made");
  expect(context.calls).toHaveLength(2);
  const [saved] = await context.replies.weekProposals("1970-01-01", 1);
  expect(saved!.layout.days.Mon[0]?.parts).toMatchObject([{ slug, load: "RIR 2" }]);
  expect(saved!.warnings.length).toBeGreaterThan(0);
});

it("DC-K4: fixes an overfull strength slot even when session count and total weekly time fit", async () => {
  const context = await setup();
  const accepted = structuredClone(roadmap);
  headOf(accepted.roadmap).intents[0]!.commitments = [{ metric: "sessions", modality: "strength", minimum: 2,
    timing: "weekly", why: "Separate the lifts.", expected: "Keep the working sets.", review: "Compare the presses." }];
  await context.store.saveState({ roadmap: accepted });
  const tooShort = answer({ Mon: [{ ...session("strength", 60), minutes: 25 }], Thu: [session("strength", 45)] });
  let count = 0;
  context.answer(async () => result(++count === 1 ? tooShort : answer({ Mon: [session("strength", 55)], Thu: [session("strength", 55)] })));
  expect((await weekLayoutRequest(context.deps)).body.kind).toBe("made");
  expect(context.calls).toHaveLength(2);
  const [stored] = await context.replies.weekProposals("1970-01-01", 1);
  expect(stored!.layout.days.Mon[0]?.minutes).toBe(55);
});

it.each([true, false])("DC-K4: a lifting correction can omit a planned sport only when discretionary (optional: %s)", async (optional) => {
  const context = await setup();
  const accepted = structuredClone(roadmap);
  headOf(accepted.roadmap).intents[0]!.commitments = [{ metric: "sessions", modality: "strength", minimum: 2,
    timing: "weekly", why: "Separate the lifts.", expected: "Maintain pressing strength.", review: "Compare the presses." }];
  if (optional) headOf(accepted.roadmap).intents[0]!.commitments!.push({
    metric: "optional", modality: "swim", minimum: 0, timing: "weekly", from: WEEK, until: addDaysToYmd(WEEK, 6),
    why: "Pool access varies.", expected: "Keep flexibility.", review: "Check availability next week.",
  });
  await context.store.saveState({ roadmap: accepted });
  let count = 0;
  context.answer(async () => result(++count === 1 ? answer({ Thu: [] }) : answer({ Tue: [], Sat: [] })));
  expect((await weekLayoutRequest(context.deps)).body.kind).toBe("made");
  expect(context.calls).toHaveLength(2);
  const [stored] = await context.replies.weekProposals("1970-01-01", 1);
  if (optional) {
    expect(stored!.layout.days.Tue).toEqual([]);
    expect(stored!.layout.days.Thu[0]?.modality).toBe("strength");
  } else {
    expect(stored!.layout.days.Tue[0]?.modality).toBe("swim");
    expect(stored!.layout.days.Thu).toEqual([]);
  }
});

it.each([65, 85])("DC-K4: the accepted long ride must be one ride, not a matching total (%i minutes)", async (minutes) => {
  const context = await setup();
  const accepted = structuredClone(roadmap);
  const head = headOf(accepted.roadmap);
  const first = head.skeleton.weeks[0]!;
  first.minutes.bike = 85;
  first.total += 85;
  head.intents[0]!.commitments = [{ metric: "longRide", modality: "bike", minimum: 85, from: WEEK, until: addDaysToYmd(WEEK, 6),
    timing: "weekly", why: "Restore the familiar ride.", expected: "Steady effort.", review: "Compare comfort late in the ride." }];
  await context.store.saveState({ roadmap: accepted });
  let attempt = 0;
  context.answer(async () => result(++attempt === 1 && minutes < 85
    ? answer({ Thu: [session("strength", 65), session("bike", 85 - minutes, "easy")], Sun: [session("bike", minutes, "easy")] })
    : answer({ Sun: [session("bike", 85, "easy")] })));
  expect((await weekLayoutRequest(context.deps)).body.kind).toBe("made");
  expect(context.calls).toHaveLength(minutes < 85 ? 2 : 1);
  const [saved] = await context.replies.weekProposals("1970-01-01", 1);
  expect(saved?.layout.days.Sun[0]?.minutes).toBe(85);
});

it("DC-K4: a buildable week missing a promised movement gets one repair, with the original available if repair fails", async () => {
  for (const repaired of [true, false]) {
    const context = await setup();
    const accepted = structuredClone(roadmap);
    const decision = { metric: "movement", modality: "strength", minimum: 1, timing: "weekly", day: "Thu",
      slug: "bench-press-flat", sets: 4, reps: 5, restSeconds: 120, why: "Keep the Thursday press.", expected: "Maintain pressing strength.", review: "Check the next press." } as const;
    headOf(accepted.roadmap).intents[0]!.commitments = [decision];
    await context.store.saveState({ roadmap: accepted });
    const moved = answer({ Thu: [], Sat: [session("strength", 65), session("swim", 40, "easy")] });
    let count = 0;
    context.answer(async () => result(++count === 1 ? moved : repaired ? answer() : "invalid"));
    expect((await weekLayoutRequest(context.deps)).body.kind).toBe("made");
    expect(context.briefOf().training.week.decisions).toEqual([decision]);
    expect(context.calls).toHaveLength(2);
    const [stored] = await context.replies.weekProposals("1970-01-01", 1);
    expect(stored!.layout.days.Thu.length).toBe(repaired ? 1 : 0);
    expect(stored!.warnings.some((line) => line.includes(decision.why))).toBe(!repaired);
    expect(spent(context.tables)).toEqual([{ costUsd: 0.16, for: "week" }]);
  }
});

it("connects a race to a real workout, correcting a nonexistent link without changing the accepted season (DC-K4)", async () => {
  const race = { kind: "activity-result", activityId: "7654321", date: "2027-01-16", time: "12:00", startedAt: "2027-01-16T12:00:00.000Z",
    originalSport: "running", recordedAs: "run", modality: "hyrox", title: "Pairs", competition: true, recordedSeconds: 4000,
    splits: [{ label: "Run 1", time: "5:10" }, { label: "Run 2", time: "6:00" }] };
  let attempt = 0;
  const context = await setup({ intake: { ...intake, activityResults: [race] }, reply: async () => result(JSON.stringify({
    days: days(), reasons: [], raceApplication: { day: ++attempt === 1 ? "Sun" : "Wed", title: "run session", why: "Use the easy interval to practise a controlled start after your uneven race splits." },
  })) });
  const ref = sourceOf(resultsOf({ activityResults: [race] })[0]!);
  const explain = (target: typeof context, quote: string, decision: "act" | "monitor" | "dismiss") =>
    target.replies.keep({ text: quote, reading: "words", noteId: null, questionId: null, quote: null, costUsd: 0,
      followUp: { performance: { ref, decision, quote } } });
  await explain(context, "I consistently lose my rhythm after stations", "act");
  expect((await weekLayoutRequest(context.deps)).body.kind).toBe("made");
  expect(context.calls).toHaveLength(2);
  expect(context.briefOf().training.week.raceReviews).toMatchObject([{ comparisons: [{ differenceSeconds: 50 }] }]);
  expect(context.briefOf().training.week.postRace).toMatchObject({ recoveryFrom: WEEK, returnFrom: "2027-01-25" });
  const [proposal] = await context.replies.weekProposals("1970-01-01", 1);
  expect(proposal!.layout.days.Wed[0]?.parts?.[0]).toMatchObject({ kind: "cardio", intervals: [{ seconds: 2700 }] });
  expect(proposal!.layout.reasons[0]).toContain("run session");
  expect(proposal!.layout.racePractice).toEqual({ day: "Wed", title: "run session" });
  expect((await context.store.state())!.roadmap).toEqual(roadmap);

  const deferred = await setup({ intake: { ...intake, activityResults: [race] }, reply: async () => result(JSON.stringify({
    days: days(), reasons: [], raceApplication: { defer: true, why: "Keep the easy week and reassess after the recovery sessions." },
  })) });
  await explain(deferred, "I consistently lose my rhythm after stations", "act");
  expect((await weekLayoutRequest(deferred.deps)).body.kind).toBe("made");
  expect((await deferred.replies.weekProposals("1970-01-01", 1))[0]!.layout.reasons).toHaveLength(1);
  expect((await deferred.replies.weekProposals("1970-01-01", 1))[0]!.layout.racePractice).toEqual({ defer: true });

  for (const [quote, decision] of [["I was waiting for my partner", "dismiss"], ["I don't remember", "monitor"]] as const) {
    const ordinary = await setup({ intake: { ...intake, activityResults: [race] } });
    await explain(ordinary, quote, decision);
    expect((await weekLayoutRequest(ordinary.deps)).body.kind).toBe("made");
    expect(ordinary.calls).toHaveLength(1);
    expect(ordinary.briefOf().training.week).not.toHaveProperty("reviewRace");
    expect(ordinary.briefOf().training.week.raceReviews).toMatchObject([{ decision, answer: { quote } }]);
    expect((await ordinary.replies.weekProposals("1970-01-01", 1))[0]!.layout.racePractice).toBeUndefined();
  }

  const quote = "My rhythm changed at the transition.";
  const why = "Practise settling back into an easy rhythm.";
  let part = 0;
  const focused = await setup({ intake: { ...intake, activityResults: [race] }, reply: async () => result(JSON.stringify({
    days: days(), reasons: [], raceApplication: { day: "Wed", title: "run session", partSlug: ++part === 1 ? "not-in-session" : "run-easy-z2", why },
  })) });
  const accepted = structuredClone(roadmap);
  accepted.roadmap.revisions.at(-1)!.intents[0]!.raceFocus = { source: ref, why, quote };
  await focused.store.saveState({ roadmap: accepted });
  await explain(focused, quote, "monitor");
  expect((await weekLayoutRequest(focused.deps)).body.kind).toBe("made");
  expect(focused.calls).toHaveLength(2);
  expect(focused.briefOf().training.week.raceFocus).toMatchObject({ why, quote });
  expect((await focused.replies.weekProposals("1970-01-01", 1))[0]!.layout.racePractice).toMatchObject({ partSlug: "run-easy-z2" });
});

it.each([[2, "falling"], [4, "rising"]] as const)("passes %s m/s steady running response to the layout with the same minutes", async (speed, reading) => {
  const { deps, briefOf } = await setup({ export: withResponse(raw, speed) });
  await weekLayoutRequest(deps);
  expect(briefOf()).toMatchObject({
    health: { progress: { efficiency: [{ modality: "run", reading }] } },
    garmin: { progress: { bestEfforts: [{ effort: "fastest 1 km" }], effortRatings: { basis: "stated", byModality: [{ modality: "run", recent: { median: 6 } }, { modality: "bike", recent: { median: 8 } }] } } },
  });
  expect(JSON.stringify(briefOf())).not.toContain("991772");
});

/** The fixture athlete is six or seven weeks in a row without a lighter one, by the day: the one warning of their own record that every layout of them has, found by its figure. It has its own tests. */
const isDue = (line: string): boolean => /\b[67] weeks\b/.test(line);
/** What a warning shows of the athlete's own figures and days: each of them, however it is said. */
const shows = (line: string | undefined, ...figures: (string | number)[]): void => {
  expect(line).toBeDefined();
  for (const figure of figures) expect(line!.toLowerCase()).toContain(String(figure).toLowerCase());
};
/** The warnings of a layout without that one. */
const withoutDue = (warnings: readonly string[]): string[] => warnings.filter((line) => !isDue(line));

describe("laying out the coming week on request", () => {
  it("says there is no coach, and reads and asks nothing, when the athlete has none", async () => {
    const { deps, readExport, calls, tables } = await setup();
    tables["coach_state"]!.length = 0;
    expect(await weekLayoutRequest(deps)).toEqual({ status: 404, body: { kind: "no_coach" } });
    expect(readExport).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
  });

  it("reads and sends nothing until the athlete has chosen to share", async () => {
    const { deps, readExport, calls, tables } = await setup({ shared: false });
    expect(await weekLayoutRequest(deps)).toEqual({ status: 200, body: { kind: "stopped", reason: "not_shared" } });
    expect(readExport).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
    expect(proposals(tables)).toHaveLength(0);
    expect(tables["coach_memory"]).toHaveLength(0);
  });

  it("says the model is not set up before it reads anything, and names no variable or value", async () => {
    const { deps, readExport } = await setup();
    const answered = await weekLayoutRequest({ ...deps, env: { COACH_AZURE_API_KEY: "secret-key" } });
    expect(answered).toEqual({ status: 503, body: { kind: "not_set_up" } });
    expect(JSON.stringify(answered)).not.toMatch(/COACH_|secret-key/);
    expect(readExport).not.toHaveBeenCalled();
  });

  it("says the export could not be read, and asks nothing", async () => {
    const { deps, calls } = await setup();
    expect(await weekLayoutRequest({ ...deps, readExport: async () => ({ ok: false }) })).toEqual({ status: 503, body: { kind: "failed", code: "export" } });
    expect(calls).toHaveLength(0);
  });

  it("says there is no season to lay a week out of, and asks nothing", async () => {
    const { deps, calls } = await setup();
    const bare = coachStore(fakeClient().client, A);
    await bare.saveState({ intake, shared: true });
    expect(await weekLayoutRequest({ ...deps, store: bare })).toEqual({ status: 200, body: { kind: "stopped", reason: "no_roadmap" } });
    expect(calls).toHaveLength(0);
  });

  it("asks the model once, at the routine tier with the proposal's settings, and keeps what it answers as a proposal for the plan's first week, with its cost counted", async () => {
    const { deps, calls, tables, store } = await setup();
    expect(await weekLayoutRequest(deps)).toEqual({ status: 200, body: { kind: "made" } });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ system: WEEK_LAYOUT_SYSTEM, config: { maxOutputTokens: 24_000, maxRetries: 0 } });
    expect(calls[0]!.config.timeoutMs).toBeLessThanOrEqual(120_000);
    const [row] = proposals(tables);
    expect(row).toMatchObject({ status: "pending", basis: `${headOf((await store.state())!.roadmap!.roadmap).id}:${WEEK}` });
    const [item] = row!["items"] as { kind: string; weekStart: string; layout: WeekLayout; warnings: string[] }[];
    expect(item).toMatchObject({ kind: "week", weekStart: WEEK });
    expect(withoutDue(item!.warnings)).toEqual([]);
    expect(item!.layout.days.Wed).toEqual([session("run", 45)]);
    expect(item!.layout.reasons).toEqual(["Two runs, one of them hard."]);
    expect(spent(tables)).toEqual([{ costUsd: 0.08, for: "week" }]);
  });

  it("keeps with the week what kind of week it is, the coach's words for the phase and the event, from the plan as it stands and not from the model: the same answer on another plan keeps another kind", async () => {
    const { deps, tables, store } = await setup();
    expect(await weekLayoutRequest(deps)).toEqual({ status: 200, body: { kind: "made" } });
    const head = headOf((await store.state())!.roadmap!.roadmap);
    const week = head.skeleton.weeks.find((entry) => entry.weekStart === WEEK)!;
    const [item] = proposals(tables)[0]!["items"] as { why?: { kind: string; objective: string | null; event: { date: string } | null } }[];
    expect(item!.why).toMatchObject({ kind: week.kind });
    expect(Object.keys(item!.why!).sort()).toEqual(["event", "kind", "objective"]);
    const other = await setup({ reply: async () => result(answer({}, ["This is a taper week."])) });
    const state = (await other.store.state())!;
    const heads = state.roadmap!.roadmap;
    const changed = { ...heads, revisions: heads.revisions.map((revision, index, all) => (index === all.length - 1 ? { ...revision, skeleton: { ...revision.skeleton, weeks: revision.skeleton.weeks.map((entry) => (entry.weekStart === WEEK ? { ...entry, kind: "taper" as const } : entry)) } } : revision)) };
    await other.store.saveState({ intake, roadmap: { ...state.roadmap!, roadmap: changed }, shared: true });
    await weekLayoutRequest(other.deps);
    const [kept] = proposals(other.tables)[0]!["items"] as { why?: { kind: string } }[];
    expect(kept!.why!.kind).toBe("taper");
  });

  it("tells the coach what kind of week it is and what the athlete usually does of each kind, and asks it to say so in plain words without the application's terms or any study, and gives it nothing of how the season counted the week's minutes", async () => {
    const { deps, briefOf, calls } = await setup();
    await weekLayoutRequest(deps);
    const brief = briefOf().training.week as BriefWeek & { usual?: unknown; changes?: unknown; usualSessions?: Record<string, unknown> };
    expect(brief.usualSessions).toMatchObject({ weeksRead: expect.any(Number), strength: { sessionsPerWeek: expect.any(Number), typicalMinutes: expect.any(Number) } });
    for (const absent of ["usual", "changes"]) expect(brief[absent]).toBeUndefined();
    expect(JSON.stringify(brief)).not.toMatch(/Nielsen|Bosquet|ramp/);
    expect(calls[0]!.system).toMatch(/Never describe how the week was worked out/);
    expect(calls[0]!.system).toMatch(/no studies, papers or guidelines by name/);
  });

  it("does not tell the coach where the season cut a week's minutes, and does not refuse a build week for saying nothing of it: varying only the recorded changes", async () => {
    const withChanges = async (changed: boolean) => {
      const context = await setup({ reply: async () => result(answer({}, [])) });
      const state = (await context.store.state())!;
      const heads = state.roadmap!.roadmap;
      const edited = { ...heads, revisions: heads.revisions.map((revision, index, all) => (index === all.length - 1 ? { ...revision, reconciled: changed ? [{ weekStart: WEEK, modality: "strength" as const, proposed: 400, used: 100, because: "ramp" as const }] : [], skeleton: { ...revision.skeleton, weeks: revision.skeleton.weeks.map((entry) => (entry.weekStart === WEEK ? { ...entry, kind: "build" as const } : entry)) } } : revision)) };
      await context.store.saveState({ intake, roadmap: { ...state.roadmap!, roadmap: edited }, shared: true });
      return { context, result: await weekLayoutRequest(context.deps) };
    };
    for (const changed of [false, true]) {
      const made = await withChanges(changed);
      expect(made.result.body, String(changed)).toEqual({ kind: "made" });
      expect((made.context.briefOf().training.week as BriefWeek)["changes"], String(changed)).toBeUndefined();
    }
  });

  it("DC-K4: keeps executable weeks without buying a rewrite solely for missing taper commentary", async () => {
    const lighter = async (kind: "build" | "taper") => {
      const context = await setup({ reply: async () => result(answer({}, [])) });
      const state = (await context.store.state())!;
      const heads = state.roadmap!.roadmap;
      const edited = { ...heads, revisions: heads.revisions.map((revision, index, all) => (index === all.length - 1 ? { ...revision, reconciled: [], skeleton: { ...revision.skeleton, weeks: revision.skeleton.weeks.map((entry) => (entry.weekStart === WEEK ? { ...entry, kind } : entry)) } } : revision)) };
      await context.store.saveState({ intake, roadmap: { ...state.roadmap!, roadmap: edited }, shared: true });
      return { context, result: await weekLayoutRequest(context.deps) };
    };
    const plain = await lighter("build");
    expect(plain.result.body).toEqual({ kind: "made" });
    const taper = await lighter("taper");
    expect(taper.result.body).toEqual({ kind: "made" });
    expect(taper.context.calls).toHaveLength(plain.context.calls.length);
    expect(taper.context.briefOf().training.week.plan).toMatchObject({ kind: "taper" });
    expect(proposals(taper.context.tables)).toHaveLength(1);
  });

  it("writes nothing to the athlete's programs, sessions or plan, and changes no state", async () => {
    const { deps, tables } = await setup();
    const before = JSON.stringify([tables["coach_state"], tables["coach_runs"]]);
    await weekLayoutRequest(deps);
    expect(JSON.stringify([tables["coach_state"], tables["coach_runs"]])).toBe(before);
    expect(Object.keys(tables).sort()).toEqual(["coach_memory", "coach_proposals", "coach_runs", "coach_state"]);
  });

  it("gives the coach the plan's week, the days, what the athlete cannot train, the watch's usual days and the programs, and nothing of sleep, heart rate variability, resting heart rate or stress (DC-P4)", async () => {
    const { deps, calls, briefOf } = await setup();
    await weekLayoutRequest(deps);
    const brief = briefOf();
    expect(brief.training.week).toMatchObject({ weekStart: WEEK, today: "2027-01-17", firstDay: "Mon", plan: { kind: "build", total: 300 } });
    expect(brief.training.week["days"]).toHaveLength(7);
    expect(brief.garmin).toMatchObject({ usualDays: { days: { Mon: { sessions: { strength: expect.any(Number) } } } } });
    expect(calls[0]!.body).not.toMatch(/sleep|hrv|variability|resting|stress/i);
  });

  it("gives the coach what the athlete stated it must hold to, and the layout is refused if it does not: varying only the athlete's absence changes what is accepted", async () => {
    const thursday = { ...intake, unavailable: [{ from: "2027-01-21", until: "2027-01-21", provenance: "reported" }] };
    const plain = await setup();
    expect(await weekLayoutRequest(plain.deps)).toEqual({ status: 200, body: { kind: "made" } });
    expect(plain.briefOf().training.week).not.toHaveProperty("cannot");

    const absent = await setup({ intake: thursday });
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await weekLayoutRequest(absent.deps)).toEqual({ status: 200, body: { kind: "refused" } });
    // What it was refused for is kept in the log, with the day and the cause and nothing of the athlete's own words.
    expect(logged).toHaveBeenCalledWith(expect.stringMatching(/"event":"coach_week_refused".*Thu session 1/));
    logged.mockRestore();
    expect(absent.briefOf().training.week["cannot"]).toEqual({ Thu: "any" });
    expect(proposals(absent.tables)).toHaveLength(0);
    // The same absence on a day the layout has no session on is no refusal.
    const elsewhere = await setup({ intake: { ...intake, unavailable: [{ from: "2027-01-24", until: "2027-01-24", provenance: "reported" }] } });
    expect(await weekLayoutRequest(elsewhere.deps)).toEqual({ status: 200, body: { kind: "made" } });
  });

  it("holds a session to the limit the athlete gave", async () => {
    const limited = await setup({ intake: { ...intake, sessionLimits: [{ modality: "strength", maxMinutes: 60, provenance: "reported" }] } });
    expect(await weekLayoutRequest(limited.deps)).toEqual({ status: 200, body: { kind: "refused" } });
    expect(limited.briefOf().training.week["sessionLimits"]).toEqual([{ modality: "strength", maxMinutes: 60 }]);
  });

  it.each([["run", 22, 2], ["bike", 37, 1], ["run", 24, 1]] as const)(
    "DC-R3: delivers all %s intervals through storage and scheduling (%i intervals, %i repeats)", async (kind, count, repeats) => {
      const intervals = Array.from({ length: count }, (_, i) => ({
        label: i === count - 1 ? "Finish at conversational effort on the flat. Stop if the earlier discomfort returns." : `Stage ${i + 1}`,
        seconds: i % 2 === 0 ? 90 : 30, effort: i % 2 === 0 ? "steady" : "recovery",
      }));
      const minutes = Math.ceil(intervals.reduce((sum, interval) => sum + interval.seconds, 0) * repeats / 60);
      const workout = { ...session(kind, minutes, "easy"), parts: [{ kind: "cardio", slug: kind === "run" ? "run-easy-z2" : "bike-outdoor-easy",
        intensity: "z2", repeats, intervals }] };
      const context = await setup({ reply: async () => result(JSON.stringify({ days: { Thu: [workout] }, reasons: [null, "Keep it easy.", 1] })) });
      expect((await weekLayoutRequest(context.deps)).body.kind).toBe("made");
      expect(context.calls).toHaveLength(1);
      const [proposal] = await context.replies.weekProposals("1970-01-01", 1);
      const written = weekToRows(proposal!.layout, { today: WEEK, catalog: seedCatalog(), weekIndex: 0 });
      expect(written.skipped).toEqual([]);
      const item = written.rows[0]?.prescription.items[0];
      expect(item?.cardioPlan?.segments?.map(({ label }) => label)).toEqual(intervals.map(({ label }) => label));
      expect(item?.meta).toMatchObject({ repeats, intervals: intervals.map(({ seconds, effort }) => ({ effort, target: { seconds } })) });
      expect(item?.durationMin).toBe(intervals.reduce((sum, interval) => sum + interval.seconds, 0) * repeats / 60);
    });

  it("DC-R3: corrects step-only mobility before offering a week that can be scheduled", async () => {
    let attempt = 0;
    const context = await setup({ reply: async () => result(JSON.stringify({ days: { Tue: [{
      modality: "mobility", title: "Core mobility", minutes: 15, intensity: "easy",
      ...(attempt++ ? { parts: [{ kind: "movement", slug: "bird-dog", sets: 2, reps: "6/side" }] } : { steps: ["Bird dogs"] }),
    }] } })) });
    expect((await weekLayoutRequest(context.deps)).body.kind).toBe("made");
    expect(context.calls).toHaveLength(2);
    const [proposal] = await context.replies.weekProposals("1970-01-01", 1);
    const made = weekToRows(proposal!.layout, { today: WEEK, catalog: seedCatalog(), weekIndex: 0 });
    expect(made.skipped).toEqual([]);
    expect(made.rows[0]?.prescription.items.map((item) => item.movementSlug)).toEqual(["bird-dog", "bird-dog"]);
  });

  it("DC-K4: only the corrected run survives the proposal and calendar round-trip", async () => {
    for (const first of [
      { steps: ["30 min easy"] },
      detail("run", 40),
      detail("run", 75),
    ]) {
      let attempt = 0;
      const context = await setup({
        intake: { ...intake, sessionLimits: [{ modality: "run", maxMinutes: 30, provenance: "reported" }] },
        reply: async () => result(answer({ Wed: [{ modality: "run", title: "Jog", intensity: "easy", minutes: 30, ...(attempt++ ? detail("run", 30) : first) }], Fri: [] })),
      });
      expect(await weekLayoutRequest(context.deps)).toMatchObject({ body: { kind: "made" } });
      expect(attempt).toBe(2);
      const [proposal] = await context.replies.weekProposals("1970-01-01T00:00:00Z", 1);
      const calendar = weekToRows(proposal!.layout, { today: WEEK, catalog: seedCatalog(), weekIndex: 0 });
      expect(calendar.rows.find((row) => row.title === "Jog")?.prescription.items).toMatchObject([{ durationMin: 30 }]);
    }
  });

  it("DC-K4, DC-R3: the Coach owns the intervals after handoff, preserves preferred days and rechecks the saved schedule", async () => {
    const preferredDays = [{ day: "Wed", kind: "quality" }, { day: "Fri", kind: "long" }];
    const own = { ...intake, runSchedule: { days: preferredDays, provenance: "reported" },
      toldRuns: [{ date: "2027-01-21", movedFrom: "2027-01-20", text: "Old club run" }] };
    const context = await setup({ intake: own });
    const intervals = [
      { label: "Warm up", effort: "easy", seconds: 600 },
      { label: "Strong", effort: "hard", seconds: 300 },
      { label: "Jog", effort: "recovery", seconds: 120 },
      { label: "Strong", effort: "hard", seconds: 300 },
      { label: "Cool down", effort: "easy", seconds: 480 },
    ];
    const run = { ...session("run", 30), parts: [{ kind: "cardio", slug: "run-tempo", intensity: "threshold", intervals }] };
    let attempt = 0;
    context.answer(async () => result(answer({ Wed: ++attempt === 1 ? [] : [run], Fri: [session("run", 55, "easy")] })));
    expect((await weekLayoutRequest(context.deps)).body.kind).toBe("made");
    expect(context.calls).toHaveLength(2);
    expect(context.calls[1]!.task).toContain("run-plan");
    const { training, garmin } = context.briefOf();
    expect(training.week.running).toMatchObject({ plannedBy: "Coach", preferredDays });
    expect(training.week).not.toHaveProperty("runs");
    expect(JSON.stringify(training.week)).not.toContain("Old club run");
    expect(garmin?.running).toMatchObject({ asOf: "2027-01-17", recentRuns: expect.arrayContaining([expect.objectContaining({ paceSecPerKm: expect.any(Number) })]) });
    expect(JSON.stringify(garmin?.running)).not.toMatch(/avgBpm|hrBands|heartRate|activity_id/);
    const [saved] = await context.replies.weekProposals("1970-01-01", 1);
    const layout = saved!.layout;
    const catalog = seedCatalog();
    const { rows } = weekToRows(layout, { today: WEEK, catalog, weekIndex: 0 });
    const wed = rows.find((row) => row.date === "2027-01-20")!;
    expect(wed.prescription.items[0]).toMatchObject({ movementSlug: "run-tempo", durationMin: 30,
      meta: { modality: "run", intervals: intervals.map(({ effort, seconds }) => ({ effort, target: { seconds } })) } });
    expect(wed.prescription.meta?.coachSession).not.toHaveProperty("setElsewhere");
    const head = headOf(roadmap.roadmap);
    expect(layoutFits(layout, head, own, WEEK, catalog)).toBe(true);
    expect(layoutFits(layout, head, { ...own, runSchedule: { ...own.runSchedule, days: ["Tue"] } }, WEEK, catalog)).toBe(false);
    expect(layoutFits(layout, head, { ...own, runSchedule: { ...own.runSchedule, source: "Club" } }, WEEK, catalog)).toBe(false);
  });

  it.each([true, false])("DC-K4: an incomplete running transfer gets one repair and never inherits old held minutes (repaired: %s)", async (repair) => {
    const external = { ...intake, externalPrograms: [{ modality: "run", source: "Club", days: ["Tue", "Sun"], provenance: "reported" }] };
    const previous = roadmapFor(external, { externalRuns: true });
    // Some older plans kept numeric targets even while the club set every run.
    for (const phase of headOf(previous.roadmap).intents) phase.targets.run = 90;
    const context = await setup({ intake: external });
    await context.store.saveState({ intake: external, roadmap: previous });
    await context.replies.keep({ reading: "words", text: "The club plans my two runs. Keep both lifts.",
      noteId: null, questionId: null, quote: null, costUsd: 0 });
    const candidate = headOf(roadmap.roadmap);
    const calls: string[] = [];
    const change = await changeRequest({ ...context.deps, day: (ymd) => ymd, ask: async (_config, call) => {
      calls.push(call.prepared.body);
      const phases = structuredClone(phasesFrom(candidate.intents, candidate.facts.start));
      if (calls.length === 1) phases.pop();
      else if (!repair) for (const phase of phases) delete phase.targets.run;
      return result(JSON.stringify({ id: "take-over", phases }));
    } }, { tells: [{ kind: "clear-run-schedule" }] });
    expect(calls).toHaveLength(2);
    expect(JSON.parse(calls[0]!).memory).toContainEqual(expect.objectContaining({ topic: "program_ownership",
      data: expect.objectContaining({ plannedBy: "Coach", reportedOn: "2027-01-17" }) }));
    expect(change.body.kind).toBe(repair ? "applied" : "blocked");
    const saved = (await context.store.state())!;
    if (repair) expect(headOf(saved.roadmap!.roadmap).intents.every((phase) => phase.targets.run !== undefined)).toBe(true);
    else {
      expect(saved.intake).toEqual(external);
      expect(headOf(saved.roadmap!.roadmap).id).toBe(headOf(previous.roadmap).id);
    }
  });

  it.each([
    { complete: true, seconds: 60, retry: false },
    { complete: true, seconds: 115, retry: true },
    { complete: false, seconds: 60, retry: true },
  ])("DC-K4: only a checked handoff can stand without a correction (complete: $complete, $seconds seconds left)", async ({ complete, seconds, retry }) => {
    const external = { ...intake, runSchedule: { source: "Club", days: ["Tue", "Sun"], provenance: "reported" } };
    const context = await setup({ intake: external });
    await context.store.saveState({ intake: external, roadmap: roadmapFor(external, { externalRuns: true }) });
    const candidate = headOf(roadmap.roadmap);
    const phases = structuredClone(phasesFrom(candidate.intents, candidate.facts.start));
    for (const phase of phases) {
      phase.targets.swim = 0;
      if (!complete) delete phase.targets.run;
    }
    const stages: (string | undefined)[] = [];
    const change = await changeRequest({ ...context.deps, deadline: Date.now() + seconds * 1000, day: (ymd) => ymd, ask: async (_config, call) => {
      stages.push(call.stage);
      if (call.stage === "correction") throw new CoachProviderError("timeout", "No time left");
      return result(JSON.stringify({ id: "transfer", phases }));
    } }, { tells: [{ kind: "clear-run-schedule" }] });
    expect(stages).toEqual(retry ? ["proposal", "correction"] : ["proposal"]);
    expect(change.body.kind).toBe(complete ? "applied" : "blocked");
    if (complete) expect(change.body.lines).toContainEqual(expect.objectContaining({ tone: "warn" }));
    else expect((await context.store.state())!.intake).toEqual(external);
  });

  it("DC-K4: saving the handoff replaces held running in the season and proposes real runs for separate acceptance", async () => {
    const preferred = [{ day: "Wed", kind: "quality" }, { day: "Fri", kind: "long" }];
    const external = { ...intake, runSchedule: { source: "Club", days: preferred, provenance: "reported" } };
    const from = roadmapFor(external, { externalRuns: true });
    const context = await setup({ intake: external });
    await context.store.saveState({ intake: external, roadmap: from });
    expect(headOf(from.roadmap).facts.held?.run).toBeGreaterThan(0);
    const candidate = headOf(roadmap.roadmap);
    const change = await changeRequest({ ...context.deps, day: (ymd) => ymd,
      ask: async () => result(JSON.stringify({ id: "take-over", phases: phasesFrom(candidate.intents, candidate.facts.start) })) },
    { tells: [{ kind: "run-schedule", days: preferred }] });
    expect(change.body).toMatchObject({ kind: "applied" });
    const head = headOf((await context.store.state())!.roadmap!.roadmap);
    expect(head.facts.held?.run).toBeUndefined();
    expect(head.facts.externalPrograms?.some((p) => p.modality === "run")).not.toBe(true);
    expect(head.skeleton.weeks.some((w) => w.minutes.run > 0)).toBe(true);
    expect((await context.replies.weekProposals("1970-01-01", 1))).toEqual([]);
    expect((await weekLayoutRequest(context.deps)).body.kind).toBe("made");
    const [pending] = await context.replies.weekProposals("1970-01-01", 1);
    expect(pending?.status).toBe("pending");
    expect(pending?.layout.days.Wed[0]?.parts?.[0]).toMatchObject({ kind: "cardio", intervals: [{ seconds: 2700 }] });
    expect(pending?.layout.days.Wed[0]?.held).toBeUndefined();
  });

  it("DC-K4: app running survives absent or stale watch coverage without manufacturing zero weeks", async () => {
    const record = syntheticExport({ asOf: "2027-01-17" });
    const session = { id: "local-run", performed_at: "2027-01-15T09:00:00Z", completed_at: "2027-01-15T09:35:00Z", duration_min: 35 };
    const app = { ...record, sessions: [...record.sessions as unknown[], session],
      cardio_logs: [{ session_id: session.id, duration_sec: 2100, distance_km: 6, modality: "run" }] };
    for (const watch of [false, true]) {
      const context = await setup({ export: { ...app, garmin_activities: watch ? [{
        started_at: "2027-01-06T09:00:00Z", fetched_at: "2027-01-07T08:00:00Z", duration_s: 2400,
        distance_m: 7000, garmin_activity_id: 1001, sport: "running",
      }] : [] } });
      await weekLayoutRequest(context.deps);
      const brief = context.briefOf();
      expect(brief.training.week.running).toMatchObject({ appRuns: [{ date: "2027-01-15", seconds: 2100, distanceM: 6000 }] });
      if (watch) expect(brief.garmin?.running).toMatchObject({ recordEndsOn: "2027-01-07",
        weeks: [{ weekStart: "2027-01-04", runs: 1, minutes: 40, partial: true }] });
      else expect(brief.garmin?.running).toBeUndefined();
    }
  });

  it.each([null, 5550])("DC-K4: a linked run counts once and keeps moving pace separate from recorded pace (%s m)", async (distance_m) => {
    const record = syntheticExport({ asOf: "2027-01-20" });
    const at = "2027-01-20T08:00:00Z";
    const logged = { id: "local-run", performed_at: at, completed_at: "2027-01-20T08:35:00Z", duration_min: 35, session_rpe: 9 };
    const context = await setup({ export: { ...record, sessions: [...record.sessions as unknown[], logged],
      cardio_logs: [{ session_id: logged.id, duration_sec: 2100, distance_km: "5.500", modality: "run" }],
      garmin_activities: [{ started_at: at, duration_s: 2070, distance_m, garmin_activity_id: 1001, sport: "running",
        summary: { movingDuration: 1960 } }] } });
    await weekLayoutRequest(context.deps);
    const brief = context.briefOf();
    expect(brief.training.week.running).toMatchObject({ appRuns: [], completedRunsToday: [
      { modality: "run", minutes: 35, cardio: { seconds: 1960, timeBasis: "moving", ...(distance_m && { paceSecPerKm: 353 }) } },
    ] });
    expect(brief.garmin?.running).toMatchObject({ timeBasis: "recorded",
      recentRuns: [{ minutes: 35, paceSecPerKm: distance_m ? 373 : null }] });
    expect(brief.garmin?.progress).toMatchObject({ exposure: { latest: expect.arrayContaining([
      expect.objectContaining({ day: "2027-01-20", modality: "run", sessionRpe: 9, ratingSource: "session", metres: distance_m ?? 5500 }),
    ]) } });
  });

  it("DC-K4: a completed run meets today's preference and only the remaining running is planned", async () => {
    const context = await setup({ intake: { ...intake, runSchedule: { provenance: "reported", days: ["Wed", "Fri"] } },
      export: syntheticExport({ asOf: "2027-01-20" }),
      reply: async () => result(answer({ Mon: [], Tue: [], Wed: [], Fri: [session("run", 50, "easy")] })) });
    expect((await weekLayoutRequest(context.deps)).body.kind).toBe("made");
    expect(context.calls).toHaveLength(1);
    expect(context.briefOf().training.week.running).toMatchObject({
      completedRunsToday: [{ modality: "run", minutes: 40 }], remainingRunMinutes: 50,
    });
    const [saved] = await context.replies.weekProposals("1970-01-01", 1);
    expect(saved!.layout.days.Wed).toEqual([]);
    expect(saved!.done?.days.map((d) => d.date)).not.toContain("2027-01-20");
  });

  it.each(["session", "cardio"])("DC-K4: retries an oversized %s cue and keeps the complete condition through scheduling", async (field) => {
    const context = await setup();
    const condition = "Start only if the earlier session felt normal.";
    const guidance = "Keep the effort conversational.";
    const full = `${"Easy running. ".repeat(32)}${condition}`;
    let attempts = 0;
    context.answer(async () => {
      const cue = ++attempts === 1 ? `${"Easy running. ".repeat(40)}${condition}` : full;
      return result(answer({ Wed: [{ ...session("run", 40, "easy"), note: field === "session" ? cue : guidance,
        parts: [{ kind: "cardio", slug: "run-easy-z2", intensity: "z2", notes: field === "cardio" ? cue : guidance,
          intervals: [{ label: "Easy", effort: "easy", seconds: 2400 }] }] }] }));
    });
    expect((await weekLayoutRequest(context.deps)).body.kind).toBe("made");
    expect(attempts).toBe(2);
    const [saved] = await context.replies.weekProposals("1970-01-01", 1);
    const { rows } = weekToRows(saved!.layout, { today: WEEK, catalog: seedCatalog(), weekIndex: 0 });
    const effort = rows.find((row) => row.day_index === 2)!.prescription.items[0]!.cardioPlan!.effort;
    expect(effort).toContain(full);
    expect(effort).toContain(guidance);
  });

  it.each(["interval", "notes", "title"])("DC-K4: challenges a numeric running target in the %s before calendar delivery", async (field) => {
    const context = await setup();
    let count = 0;
    context.answer(async () => {
      const invented = ++count === 1;
      const run = { ...session("run", 40, "easy"), title: invented && field === "title" ? "Hold 165 bpm" : "Easy",
        parts: [{ kind: "cardio", slug: "run-easy-z2", intensity: "z2",
          notes: invented && field === "notes" ? "Aim for 160–165 bpm." : "Stay conversational.",
          intervals: [{ label: invented && field === "interval" ? "Hold 3:05/km" : "Easy", effort: "easy", seconds: 2400 }] }] };
      return result(answer({ Wed: [run] }));
    });
    expect((await weekLayoutRequest(context.deps)).body.kind).toBe("made");
    expect(context.calls).toHaveLength(2);
    expect(context.calls[1]!.task).toContain("run-plan");
    const [saved] = await context.replies.weekProposals("1970-01-01", 1);
    expect(JSON.stringify(weekToRows(saved!.layout, { today: WEEK, catalog: seedCatalog(), weekIndex: 0 }))).not.toMatch(/165 bpm|3:05/);
  });

  it("DC-K4: accepts and shows a deliberate departure instead of forcing an extra run", async () => {
    const why = "You asked for less impact after the race.";
    const context = await setup({ intake: { ...intake, runSchedule: { days: ["Wed", "Fri"], provenance: "reported" } },
      reply: async () => result(JSON.stringify({ days: days({ Wed: [] }), reasons: [], departures: [{ guideline: "run-plan", why }] })) });
    expect((await weekLayoutRequest(context.deps)).body.kind).toBe("made");
    expect(context.calls).toHaveLength(1);
    const [saved] = await context.replies.weekProposals("1970-01-01", 1);
    expect(saved!.warnings.some((line) => line.includes(why))).toBe(true);
    expect(saved!.layout.days.Wed).toEqual([]);
  });

  it("does not write a run when someone else sets the athlete's runs, and places theirs as held; when they do not, the coach's runs stand", async () => {
    const elsewhere = { ...intake, runSchedule: { source: "the club", days: ["Wed", "Fri"], provenance: "reported" } };
    const authored = await setup({ intake: elsewhere });
    expect(await weekLayoutRequest(authored.deps)).toEqual({ status: 200, body: { kind: "refused" } });
    expect(authored.briefOf().training.week["runs"]).toMatchObject({ setElsewhere: true, by: "the club", days: ["Wed", "Fri"] });
    expect(authored.briefOf().training.week).not.toHaveProperty("running");
    expect(authored.briefOf().garmin).not.toHaveProperty("running");
    expect(proposals(authored.tables)).toHaveLength(0);

    const held = await setup({ intake: elsewhere, reply: async () => result(answer({ Wed: [{ ...session("run", 45), held: true }], Fri: [{ ...session("run", 45, "hard"), held: true }] })) });
    expect(await weekLayoutRequest(held.deps)).toEqual({ status: 200, body: { kind: "made" } });
    expect(JSON.stringify(proposals(held.tables)[0]!["items"])).toContain('"held":true');
    const stray = await setup({ intake: elsewhere, reply: async () => result(answer({
      Wed: [{ ...session("run", 45), held: true, parts: [{ kind: "cardio", slug: "club-run", intensity: "z2",
        intervals: [{ label: "Run", seconds: 2700, effort: "easy" }] }] }],
      Fri: [{ ...session("run", 45, "hard"), held: true }],
    })) });
    expect((await weekLayoutRequest(stray.deps)).body.kind).toBe("made");
    expect((await stray.replies.weekProposals("1970-01-01", 1))[0]?.layout.movementReview).toBeUndefined();
    expect(stray.calls).toHaveLength(1);

    const own = await setup();
    expect(await weekLayoutRequest(own.deps)).toEqual({ status: 200, body: { kind: "made" } });
    expect(own.briefOf().training.week).not.toHaveProperty("runs");
  });

  it("does not write a modality assigned elsewhere and only carries its stated session as held", async () => {
    const elsewhere = { ...intake, externalPrograms: [{ modality: "swim", source: "Another planner", days: ["Tue"], minutesPerWeek: 80, provenance: "reported" }] };
    const authored = await setup({ intake: elsewhere });
    expect(await weekLayoutRequest(authored.deps)).toEqual({ status: 200, body: { kind: "refused" } });
    expect(authored.briefOf().training.week["externalPrograms"]).toEqual([{ modality: "swim", days: ["Tue"], minutesPerWeek: 80, volumeBasis: "stated" }]);
    expect(proposals(authored.tables)).toHaveLength(0);

    const held = await setup({
      intake: elsewhere,
      reply: async () => result(answer({ Tue: [{ ...session("swim", 40, "easy"), held: true }], Sat: [] })),
    });
    expect(await weekLayoutRequest(held.deps)).toEqual({ status: 200, body: { kind: "made" } });
    expect(JSON.stringify(proposals(held.tables)[0]!["items"])).toContain('"held":true');
  });

  it("keeps what the conventions said of the layout with it, and says nothing is refused for them", async () => {
    const { deps, tables } = await setup({ reply: async () => result(answer({ Thu: [session("strength", 65, "hard")] })) });
    expect(await weekLayoutRequest(deps)).toEqual({ status: 200, body: { kind: "made" } });
    const spaced = withoutDue((proposals(tables)[0]!["items"] as { warnings: string[] }[])[0]!.warnings).filter((line) => /back to back/.test(line));
    expect(spaced).toHaveLength(1);
    shows(spaced[0], "Thursday", "Friday");
  });

  describe("what coaches do", () => {
    // The fixture athlete is six weeks on from a lighter week, so a seventh without one is due.
    const warningsOf = (tables: Record<string, Record<string, unknown>[]>) => (proposals(tables)[0]!["items"] as { warnings: string[] }[])[0]!.warnings;
    const departing = (why?: string) => JSON.stringify({ days: days(), reasons: ["Two runs, one of them hard."], departures: [{ guideline: "lighter-week", ...(why ? { why } : {}) }] });

    it("gives the coach the athlete's own record the guidelines are measured against, and tells them where the week departs, and that no reason was given", async () => {
      const context = await setup();
      expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(context.briefOf().garmin).toMatchObject({ recent: { weeklyMinutes: [293, 195, 293, 293, 293, 293, 293, 293], biggestWeekMinutes: 293, weeksWithoutLighter: 6 } });
      const lines = warningsOf(context.tables).filter(isDue);
      expect(lines).toHaveLength(1);
      shows(lines[0], 7);
    });

    it("gives the coach what the week owes the events it trains for, and warns when the week has fewer hard sessions than that", async () => {
      const context = await setup();
      expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(context.briefOf().training.week["practice"]).toMatchObject({ quality: 2, events: [{ kind: "hyrox", phase: "build" }], lines: [expect.any(String)] });
      expect(warningsOf(context.tables).filter((line) => /hard session/.test(line))).toEqual([]);
      const easy = await setup({ reply: async () => result(answer({ Tue: [session("swim", 40, "easy")] })) });
      expect(await weekLayoutRequest(easy.deps)).toEqual({ status: 200, body: { kind: "made" } });
      shows(warningsOf(easy.tables).find((line) => /hard session/.test(line)), "1 hard session", "at least 2");
    });

    it("counts the quality run someone else sets as one of the week's hard sessions on its day, and is not asked for runs of the coach's own", async () => {
      const elsewhere = { ...intake, runSchedule: { source: "Runna", days: [{ day: "Wed", kind: "quality" }, { day: "Fri", kind: "long" }], provenance: "reported" } };
      const runs = { Wed: [{ ...session("run", 45), held: true }], Fri: [{ ...session("run", 60, "easy"), held: true }] };
      const hardOf = (tables: Record<string, Record<string, unknown>[]>) => warningsOf(tables).find((line) => /hard session/.test(line));
      const counted = await setup({ intake: elsewhere, reply: async () => result(answer(runs)) });
      expect(await weekLayoutRequest(counted.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(counted.briefOf().training.week["practice"]).toMatchObject({ quality: 2, sessions: {} });
      expect(hardOf(counted.tables)).toBeUndefined();
      const alone = await setup({ intake: elsewhere, reply: async () => result(answer({ ...runs, Tue: [session("swim", 40, "easy")] })) });
      expect(await weekLayoutRequest(alone.deps)).toEqual({ status: 200, body: { kind: "made" } });
      shows(hardOf(alone.tables), "1 hard session", "at least 2");
      const moved = await setup({ intake: elsewhere, reply: async () => result(answer({ Wed: [], Fri: [{ ...session("run", 45), held: true }], Tue: [session("swim", 40, "easy")] })) });
      // A run of theirs that is not on its day is not a week the athlete can be given: it is refused, and not counted as a week with no hard session.
      expect(await weekLayoutRequest(moved.deps)).toEqual({ status: 200, body: { kind: "refused" } });
    });

    it("reads whether the runs someone else sets were hard from what the watch recorded of them: a quality day stands as a hard session unless its runs clearly were not", async () => {
      const elsewhere = { ...intake, runSchedule: { source: "Runna", days: [{ day: "Wed", kind: "quality" }, { day: "Fri", kind: "long" }], provenance: "reported" } };
      const zones = (shares: number[]) => Object.fromEntries(shares.map((share, i) => [`hrTimeInZone_${i + 1}`, Math.round(2400 * share)]));
      const EASY = zones([0.05, 0.85, 0.1, 0, 0]);
      const HARD = zones([0.02, 0.2, 0.3, 0.45, 0.03]);
      const wednesdays = (summaries: Record<string, number>[]) => ["2027-01-13", "2027-01-06", "2026-12-30", "2026-12-23", "2026-12-16"].map((day, index) => ({ garmin_activity_id: 9000 + index, started_at: `${day}T10:00:00Z`, fetched_at: `${day}T12:00:00Z`, sport: "running", duration_s: 2400, distance_m: 6500, summary: summaries[index]! }));
      const exportWith = (rows: unknown[]) => ({ ...raw, garmin_activities: [...(raw["garmin_activities"] as { sport: string }[]).filter((activity) => activity.sport !== "running"), ...rows] });
      const runs = { Wed: [{ ...session("run", 45), held: true }], Fri: [{ ...session("run", 60, "easy"), held: true }] };
      const hardOf = (tables: Record<string, Record<string, unknown>[]>) => warningsOf(tables).find((line) => /hard session/.test(line));
      const made = async (summaries: Record<string, number>[], intakeOf: Record<string, unknown> = elsewhere) => {
        const context = await setup({ intake: intakeOf, export: exportWith(wednesdays(summaries)), reply: async () => result(answer(runs)) });
        expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
        return context;
      };
      const notHard = await made([EASY, EASY, EASY, EASY, EASY]);
      const wednesday = (notHard.briefOf().garmin as { runsByDay: { Wed: { hard: number; of: number; runs: Record<string, unknown>[] } } }).runsByDay.Wed;
      expect(wednesday).toMatchObject({ hard: 0, of: 5 });
      expect(wednesday.runs).toHaveLength(5);
      expect(wednesday.runs[0]).toEqual({ date: "2027-01-13", minutes: 40, kind: "easy", hard: false });
      shows(hardOf(notHard.tables), "1 hard session", "at least 2");
      for (const summaries of [[HARD, HARD, HARD, EASY, EASY], [HARD, EASY, EASY, HARD, EASY], [EASY, EASY, HARD, {}, {}], [{}, {}, {}, {}, {}]]) {
        const stands = await made(summaries);
        expect(hardOf(stands.tables), JSON.stringify(summaries)).toBeUndefined();
      }
      const own = await made([EASY, EASY, EASY, EASY, EASY], intake);
      expect(own.briefOf().garmin ?? {}).not.toHaveProperty("runsByDay");
    });

    it("shows the coach a run's workout by name, and what the run was beside it", async () => {
      const elsewhere = { ...intake, runSchedule: { source: "Runna", days: [{ day: "Wed", kind: "quality" }], provenance: "reported" } };
      const rows = [{ garmin_activity_id: 9001, started_at: "2027-01-13T10:00:00Z", fetched_at: "2027-01-13T12:00:00Z", sport: "running", duration_s: 3000, distance_m: 9000, summary: { workout: { name: "Intervals 6 x 800 m", steps: [{ stepIndex: 0, intensity: "ACTIVE", durationType: "TIME", durationValue: 240 }, { stepIndex: 1, intensity: "REST", durationType: "TIME", durationValue: 90 }, { stepIndex: 2, intensity: "ACTIVE", durationType: "TIME", durationValue: 240 }, { stepIndex: 3, intensity: "REST", durationType: "TIME", durationValue: 90 }, { stepIndex: 4, intensity: "ACTIVE", durationType: "TIME", durationValue: 240 }] } } }];
      const context = await setup({ intake: elsewhere, export: { ...raw, garmin_activities: [...(raw["garmin_activities"] as { sport: string }[]).filter((activity) => activity.sport !== "running"), ...rows] }, reply: async () => result(answer({ Wed: [{ ...session("run", 45), held: true }], Fri: [] })) });
      expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(context.briefOf().garmin).toMatchObject({ runsByDay: { Wed: { runs: [{ date: "2027-01-13", kind: "intervals", hard: true, workout: "Intervals 6 x 800 m" }] } } });
    });

    it("shows the coach's reason for the departure beside it, and the week is kept either way", async () => {
      const context = await setup({ reply: async () => result(departing("The race is two weeks out.")) });
      expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
      const none = await setup({ reply: async () => result(departing()) });
      expect(await weekLayoutRequest(none.deps)).toEqual({ status: 200, body: { kind: "made" } });
      const bare = warningsOf(none.tables).filter(isDue);
      expect(bare).toHaveLength(1);
      // The reason comes after the same sentence, and a departure with none adds nothing to it.
      const reasoned = warningsOf(context.tables).filter(isDue);
      expect(reasoned).toHaveLength(1);
      expect(reasoned[0]!.startsWith(bare[0]!)).toBe(true);
      expect(reasoned[0]).toContain("The race is two weeks out.");
    });

    it("says nothing of a lighter week once the athlete has had one: varying only their record", async () => {
      const eased = { ...raw, garmin_activities: (raw["garmin_activities"] as { started_at: string }[]).filter((activity) => activity.started_at < "2027-01-11") };
      const context = await setup({ export: eased });
      expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(warningsOf(context.tables).filter(isDue)).toEqual([]);
    });
  });

  describe("a session placed as held", () => {
    const elsewhere = { ...intake, runSchedule: { source: "the club", days: ["Wed", "Fri"], provenance: "reported" } };
    const warningsOf = (tables: Record<string, Record<string, unknown>[]>) => (proposals(tables)[0]!["items"] as { warnings: string[] }[])[0]!.warnings;
    const heldRun = (...days: string[]) => answer({ Wed: [], Fri: [], ...Object.fromEntries(days.map((day) => [day, [{ ...session("run", 45), held: true }]])) });

    it("DC-K4: repairs a third program workout before offering a day with a reserved run", async () => {
      const run = { ...session("run", 45), held: true };
      const ride = session("bike", 30, "easy");
      const lift = session("strength", 40);
      let attempt = 0;
      const context = await setup({ intake: elsewhere, reply: async () => result(answer({
        Wed: ++attempt === 1 ? [lift, ride, run] : [lift, run], Fri: [run], Sun: attempt === 1 ? [] : [ride],
      })) });
      expect((await weekLayoutRequest(context.deps)).body.kind).toBe("made");
      const [offer] = await context.replies.weekProposals("1970-01-01", 10);
      expect(offer?.layout.days.Wed.map((s) => s.modality)).toEqual(["strength", "run"]);
      expect(offer?.layout.days.Sun[0]?.modality).toBe("bike");
    });

    it("is a run of theirs only on a day they run: the days are the ones the athlete said, and the brief gives the coach the same days", async () => {
      const both = await setup({ intake: elsewhere, reply: async () => result(heldRun("Wed", "Fri")) });
      expect(await weekLayoutRequest(both.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(both.briefOf().training.week["runs"]).toMatchObject({ days: ["Wed", "Fri"] });
      // Varying the day only: the same held run on a day they do not run is a run the coach wrote, and is refused and paid for: the coach is asked once more, gives the same answer, and both calls are paid.
      const thursday = await setup({ intake: elsewhere, reply: async () => result(heldRun("Wed", "Fri", "Thu")) });
      expect(await weekLayoutRequest(thursday.deps)).toEqual({ status: 200, body: { kind: "refused" } });
      expect(proposals(thursday.tables)).toHaveLength(0);
      expect(spent(thursday.tables)).toEqual([{ costUsd: 0.16, for: "week" }]);
    });

    it("has each run the athlete said someone else sets on its day: a layout that leaves one out is refused, and one that is out of the week's reach, on a day gone by or a day they cannot train, is not", async () => {
      const left = await setup({ intake: elsewhere, reply: async () => result(heldRun("Wed")) });
      expect(await weekLayoutRequest(left.deps)).toEqual({ status: 200, body: { kind: "refused" } });
      expect(proposals(left.tables)).toHaveLength(0);
      const cannot = { ...elsewhere, unavailable: [{ from: "2027-01-22", until: "2027-01-22", provenance: "reported" }] };
      const absent = await setup({ intake: cannot, reply: async () => result(heldRun("Wed")) });
      expect(await weekLayoutRequest(absent.deps)).toEqual({ status: 200, body: { kind: "made" } });
    });

    it("has a run the athlete told of on a day they do not usually run, which the coach is shown among the days and which a layout may not leave out", async () => {
      const told = { ...elsewhere, toldRuns: [{ date: "2027-01-21", text: "8 km steady", provenance: "reported" }] };
      const placed = await setup({ intake: told, reply: async () => result(heldRun("Wed", "Fri", "Thu")) });
      expect(await weekLayoutRequest(placed.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(placed.briefOf().training.week["runs"]).toMatchObject({ days: ["Wed", "Thu", "Fri"], told: [{ day: "Thu", text: "8 km steady" }] });
      expect(placed.briefOf().training.week["runs"]).not.toHaveProperty("guessed");
      const left = await setup({ intake: told, reply: async () => result(heldRun("Wed", "Fri")) });
      expect(await weekLayoutRequest(left.deps)).toEqual({ status: 200, body: { kind: "refused" } });
    });

    it("tells the coach which of the days only their record suggests, does not require a run there, and tells the athlete when one is placed there", async () => {
      // The athlete said who sets their runs and not which days; the watch shows Wednesday and Friday.
      const said = { ...intake, runSchedule: { source: "the club", provenance: "reported" } };
      const without = await setup({ intake: said, reply: async () => result(answer({ Wed: [{ ...session("run", 45), held: true }], Fri: [] })) });
      expect(await weekLayoutRequest(without.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(without.briefOf().training.week["runs"]).toMatchObject({ days: ["Wed", "Fri"], guessed: ["Wed", "Fri"] });
      expect(warningsOf(without.tables).filter((line) => /only where your runs usually are/.test(line))).toEqual(["Wednesday's run is only where your runs usually are. You haven't said there is one this week."]);
      // What they said is not a guess: with Wednesday said, only Friday could be, and the watch shows no day they did not say.
      const stated = await setup({ intake: elsewhere, reply: async () => result(heldRun("Wed", "Fri")) });
      expect(await weekLayoutRequest(stated.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(stated.briefOf().training.week["runs"]).not.toHaveProperty("guessed");
      expect(warningsOf(stated.tables).some((line) => /only where your runs usually are/.test(line))).toBe(false);
    });

    it("says when a ride is followed by a run someone else sets that the athlete has not told the coach about, and not when they have", async () => {
      const brick = async () => result(answer({ Wed: [session("bike", 60, "easy"), { ...session("run", 45), held: true, brick: true }], Fri: [{ ...session("run", 45), held: true }], Sat: [], Sun: [] }));
      const untold = await setup({ intake: elsewhere, reply: brick });
      expect(await weekLayoutRequest(untold.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(warningsOf(untold.tables).some((line) => /followed by a run someone else sets/.test(line))).toBe(true);
      const told = await setup({ intake: { ...elsewhere, toldRuns: [{ date: "2027-01-20", text: "8 km steady", provenance: "reported" }] }, reply: brick });
      expect(await weekLayoutRequest(told.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(warningsOf(told.tables).some((line) => /followed by a run someone else sets/.test(line))).toBe(false);
    });

    it("is not honoured on a run when nobody else sets the runs, nor on a kind that nothing is held for: it is kept as a session without the flag", async () => {
      const own = await setup({ reply: async () => result(heldRun("Wed")) });
      expect(await weekLayoutRequest(own.deps)).toEqual({ status: 200, body: { kind: "made" } });
      const swim = await setup({ reply: async () => result(answer({ Tue: [{ ...session("swim", 40, "easy"), held: true }] })) });
      expect(await weekLayoutRequest(swim.deps)).toEqual({ status: 200, body: { kind: "made" } });
      for (const context of [own, swim]) expect(JSON.stringify(proposals(context.tables)[0]!["items"])).not.toContain('"held"');
    });
  });

  describe("the athlete's swimming plan", () => {
    const WEEK_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const withPlan = (over: Parameters<typeof swimPlanRows>[0] = { start: WEEK, weekdays: [3, 6] }) => ({ ...raw, ...swimPlanRows(over) });
    const itemOf = (tables: Record<string, Record<string, unknown>[]>) => (proposals(tables)[0]!["items"] as { layout: WeekLayout; warnings: string[] }[])[0]!;
    const swimsIn = (layout: WeekLayout) => WEEK_DAYS.flatMap((day) => layout.days[day as keyof WeekLayout["days"]].filter((entry) => entry.modality === "swim").map((entry) => ({ day, entry })));

    it("DC-K4: an issued plan that needs revision still reaches the swim planner in a paused zero-minute week", async () => {
      const accepted = structuredClone(roadmap);
      const head = headOf(accepted.roadmap);
      head.skeleton.weeks[0]!.minutes.swim = 0;
      head.intents[0]!.commitments = [{ modality: "swim", metric: "pause", timing: "weekly",
        minimum: 0, from: WEEK, until: addDaysToYmd(WEEK, 6), why: "Pool closed.", expected: "Resume later.", review: "Check access." }];
      const context = await setup({ export: withPlan(), reply: async () => result(JSON.stringify({ ask: ["When can you return to the pool?"] })),
        intake: { ...intake, swimming: { pool: { lengthM: 25, provenance: "reported", reportedOn: "2027-01-17" } },
          unavailable: [{ modality: "swim", from: "2027-01-27", until: "2027-01-27", provenance: "reported" }] } });
      await context.store.saveState({ roadmap: accepted });
      const swimAvailable = vi.fn(async () => true);
      const response = await weekLayoutRequest({ ...context.deps, env: { ...env, COACH_WRITE_WEEKS: "1" }, scheduled: true,
        scheduledSwim: { swimAvailable, previewSwim: vi.fn() } });
      expect(swimAvailable).toHaveBeenCalledOnce();
      expect(response.body.kind).toBe("swim_questions");
      expect(await context.replies.weekProposals("1970-01-01", 1)).toEqual([]);
    });

    it("DC-K4: pausing all remaining swim work does not silently cancel existing visits or create an empty course", async () => {
      const record = withPlan();
      const accepted = structuredClone(roadmap);
      const head = headOf(accepted.roadmap);
      for (const week of head.skeleton.weeks) {
        week.total -= week.minutes.swim;
        week.minutes.swim = 0;
      }
      head.intents[0]!.commitments = [{ modality: "swim", metric: "pause", timing: "weekly", minimum: 0,
        from: WEEK, until: addDaysToYmd(WEEK, 6), why: "Take a break.", expected: "No pool work.", review: "Review next week." }];
      const context = await setup({ export: record });
      await context.store.saveState({ roadmap: accepted });
      const previewSwim = vi.fn();
      const response = await weekLayoutRequest({ ...context.deps, env: { ...env, COACH_WRITE_WEEKS: "1" }, scheduled: true,
        scheduledSwim: { swimAvailable: async () => true, previewSwim } });
      expect(response.body.kind).toBe("made");
      expect(previewSwim).not.toHaveBeenCalled();
      expect(record.swim_plans[0]?.status).toBe("active");
      expect(swimsIn(itemOf(context.tables).layout).map(({ day }) => day)).toEqual(["Wed", "Sat"]);
      expect(context.briefOf().training.week).toMatchObject({
        decisions: [{ modality: "swim", metric: "pause" }],
        swims: { sessions: [{ day: "Wed" }, { day: "Sat" }] },
      });
    });

    it.each([false, true])("DC-K4: optional pool time needs no new plan and keeps issued workouts (issued: %s)", async (issued) => {
      const context = await setup({ export: issued ? withPlan() : raw });
      const accepted = structuredClone(roadmap);
      headOf(accepted.roadmap).intents[0]!.commitments = [{ modality: "swim", metric: "optional", timing: "weekly",
        minimum: 0, from: WEEK, until: addDaysToYmd(WEEK, 6), why: "Pool access varies.", expected: "Flexibility.", review: "Check access." }];
      await context.store.saveState({ roadmap: accepted });
      const outcome = await weekLayoutRequest({ ...context.deps, env: { ...env, COACH_WRITE_WEEKS: "1" }, scheduled: true });
      expect(outcome.body.kind).toBe("made");
      const item = itemOf(context.tables);
      expect(swimsIn(item.layout)).toHaveLength(issued ? 2 : 0);
      expect(item.warnings.filter((line) => /swim/i.test(line))).toEqual([]);
    });

    it("sets the week's swims: the coach is told them, a swim it writes is left out, and each of the plan's is on its day with its lines and no refusal", async () => {
      const planned = await setup({ export: withPlan() });
      expect(await weekLayoutRequest(planned.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(planned.briefOf().training.week["swims"]).toMatchObject({ setBy: "the athlete's swimming plan", sessions: [{ day: "Wed", date: "2027-01-20", minutes: 45 }, { day: "Sat", date: "2027-01-23", minutes: 45 }] });
      // The coach wrote swims on Tuesday and Saturday: neither is kept, and the plan's are on Wednesday and Saturday.
      const swims = swimsIn(itemOf(planned.tables).layout);
      expect(swims.map((swim) => swim.day)).toEqual(["Wed", "Sat"]);
      expect(swims[0]!.entry).toMatchObject({ held: true, setBy: "swim_plan", title: "Technique & base · 1325 m", steps: expect.arrayContaining(["Warm-up: 100 m freestyle"]) });
      expect(swims.every((swim) => swim.entry.title !== "swim session")).toBe(true);
      const [stored] = await planned.replies.weekProposals("1970-01-01", 1);
      const accepted = structuredClone(roadmap);
      headOf(accepted.roadmap).intents[0]!.commitments = [{ metric: "longestMetres", modality: "swim", day: "Wed", minimum: 1500,
        timing: "weekly", why: "Build pool time.", expected: "Steady pace.", review: "Check rests." }];
      const [review] = decisionHistory(accepted.roadmap, addDaysToYmd(WEEK, 7), addDaysToYmd(WEEK, 6),
        [{ ...stored!, status: "approved" }], [], {});
      expect(review?.scheduled).toEqual({ status: "partial", value: 1325 });
      expect(review?.logged.status).toBe("unknown");
    });

    it("changes nothing when no active plan covers the week, varying only the plan: the coach's own swims stand and it is told none", async () => {
      for (const over of [{ start: "2027-01-04", weeks: 1 }, { start: WEEK, weekdays: [3, 6], status: "paused" }]) {
        const own = await setup({ export: withPlan(over) });
        expect(await weekLayoutRequest(own.deps)).toEqual({ status: 200, body: { kind: "made" } });
        expect(own.briefOf().training.week).not.toHaveProperty("swims");
        expect(swimsIn(itemOf(own.tables).layout).map((swim) => swim.entry.title)).toEqual(["swim session", "swim session"]);
      }
    });

    it("is a week with no swim when the plan covers it and has none left, and the plan's swimming minutes are not held against it", async () => {
      const done = withPlan({ start: WEEK, weekdays: [3, 6] });
      const none = { ...done, swim_workouts: [] };
      const context = await setup({ export: none });
      expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(context.briefOf().training.week["swims"]).toEqual({ setBy: "the athlete's swimming plan", sessions: [] });
      const item = itemOf(context.tables);
      expect(swimsIn(item.layout)).toEqual([]);
      expect(item.warnings.filter((line) => /swimming/i.test(line))).toEqual([]);
    });

    it("is not a layout when the coach said nothing of its own: the plan's swims alone are refused and paid for, and with a reason they are made", async () => {
      const nothing = (reasons: string[]) => async () => result(answer({ Mon: [], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [] }, reasons));
      const silent = await setup({ export: withPlan(), reply: nothing([]) });
      expect(await weekLayoutRequest(silent.deps)).toEqual({ status: 200, body: { kind: "refused" } });
      expect(proposals(silent.tables)).toHaveLength(0);
      const explained = await setup({ export: withPlan(), reply: nothing(["Nothing of mine this week."]) });
      expect(await weekLayoutRequest(explained.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(swimsIn(itemOf(explained.tables).layout).map((swim) => swim.day)).toEqual(["Wed", "Sat"]);
    });

    it("is the swims still to come in a week that has begun: today's, and not those of the days that have gone", async () => {
      const remaining = answer({ Mon: [], Tue: [], Wed: [], Thu: [session("strength", 60)], Fri: [session("run", 45, "hard")], Sat: [session("run", 45, "easy"), session("swim", 40, "easy")] });
      const midweek = await setup({ export: { ...syntheticExport({ asOf: "2027-01-20" }), ...swimPlanRows({ start: WEEK, weekdays: [1, 3, 5] }) }, reply: async () => result(remaining) });
      expect(await weekLayoutRequest(midweek.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect((midweek.briefOf().training.week["swims"] as { sessions: { day: string }[] }).sessions.map((swim) => swim.day)).toEqual(["Wed", "Fri"]);
      expect(swimsIn(itemOf(midweek.tables).layout).map((swim) => swim.day)).toEqual(["Wed", "Fri"]);
    });

    it("DC-K4: an unavailable Saturday keeps its original booking with a warning, not a new swim", async () => {
      // Saturday: the coach put nothing else there, and its own swim on it is left out for the plan's.
      const context = await setup({ export: withPlan({ start: WEEK, weekdays: [3, 6] }), intake: { ...intake, unavailable: [{ from: "2027-01-23", until: "2027-01-23", provenance: "reported" }] } });
      const made = await weekLayoutRequest(context.deps);
      expect(made.body.kind).toBe("made");
      const item = itemOf(context.tables);
      expect(item.layout.days.Sat).toMatchObject([{ held: true, setBy: "swim_plan", retainedSwim: { unavailable: true } }]);
      expect(item.warnings.some((warning) => /Saturday.*swim/.test(warning))).toBe(true);
      expect(weekToRows(item.layout, { today: WEEK, weekIndex: 0, catalog: seedCatalog() }).rows.some((row) => row.date === "2027-01-23")).toBe(false);
    });

    it.each(["fit", "over", "edited", "new cap"] as const)("DC-K4: a retained Sunday booking counts against the budget and is rechecked (%s)", async (change) => {
      const today = "2027-01-21";
      const record = { ...withPlan({ start: WEEK, weekdays: [0], weeks: 1 }), exported_at: `${today}T09:00:00Z` };
      const told = { ...intake, availability: { maxWeeklyMinutes: change === "over" ? 119 : 120 },
        sessionLimits: [{ modality: "swim", maxMinutes: 30, from: "2027-01-24", until: "2027-01-24", provenance: "reported" }] };
      const context = await setup({ intake: told, export: record, reply: async () => result(JSON.stringify({ days: { Fri: [session("bike", 75)] } })) });
      const outcome = await weekLayoutRequest({ ...context.deps, env: { ...env, COACH_WRITE_WEEKS: "1" } });
      expect(outcome.body.kind).toBe(change === "over" ? "refused" : "made");
      if (change === "over") return;
      const [proposal] = await context.replies.weekProposals("1970-01-01", 1);
      expect(proposal?.warnings.some((warning) => /Sunday.*45.*30/.test(warning))).toBe(true);
      if (change === "edited") record.swim_workouts[0]!.revision++;
      if (change === "new cap") await context.store.saveState({ intake: { ...told, sessionLimits: [{ ...told.sessionLimits[0], maxMinutes: 20 }] } });
      const write = vi.fn(async () => ({ status: "written" as const, added: [{ date: "2027-01-22", title: "Ride" }], notAdded: [] }));
      const answer = await applyRequest({ ...context.deps, today, weeks: { write } }, { proposalId: proposal!.id });
      expect(answer.body.kind).toBe(change === "fit" ? "applied" : "stale");
      expect(write).toHaveBeenCalledTimes(change === "fit" ? 1 : 0);
    });

    describe("a plan the coach proposed and the athlete has not accepted yet", () => {
      const BASIS = basisOf(headOf(roadmap.roadmap).id, intake);
      const proposedFor = async (context: Awaited<ReturnType<typeof setup>>, over: Parameters<typeof storedSwimPlan>[0] = {}, basis = BASIS, options: Parameters<typeof storedSwimPlan>[1] = {}) =>
        (await context.replies.keepSwim({ basis, plan: await storedSwimPlan(over, options), costUsd: 0 })).proposalId;
      const linked = (tables: Record<string, Record<string, unknown>[]>) => (proposals(tables).find((row) => (row["items"] as { kind: string }[])[0]!.kind === "week")!["items"] as { swimProposalId?: string; layout: WeekLayout }[])[0]!;

      it.each(["explain", "unanswered", "worse", "restore"] as const)(
        "DC-K4: reviews the loss outside the longest ride and keeps the better offer (%s)", async (mode) => {
          const season = structuredClone(roadmap);
          const head = headOf(season.roadmap);
          const week = head.skeleton.weeks[0]!;
          week.minutes = { bike: 520, run: 30, strength: 30, swim: 20, hyrox: 0, mobility: 0 };
          week.longRide = 390;
          week.total = 600;
          head.intents[0]!.protect = ["bike"];
          const told = { ...intake, availability: { maxWeeklyMinutes: mode === "restore" ? 650 : 600 } };
          const why = "Keep both technique visits and the long ride. Review the shorter ride after Sunday.";
          let attempt = 0;
          const context = await setup({ intake: told, reply: async () => {
            const second = ++attempt === 2;
            return result(JSON.stringify({ days: { Mon: [session("strength", 30)], Wed: [session("run", 30, "easy")],
              Thu: [session("bike", second && mode === "restore" ? 130 : second && mode === "worse" ? 15 : 60, "easy")],
              Sun: [session("bike", 390, "easy")] }, reasons: ["Keep the long ride."],
              departures: second && mode !== "unanswered" ? [{ guideline: "sport-balance", why }] : [] }));
          } });
          await context.store.saveState({ roadmap: season });
          const swim = await storedSwimPlan({ sessionMinutes: 35, allocationByWeek: [{ visitMinutes: [35, 35],
            otherSessions: [{ day: "Sun", modality: "bike", minutes: 390 }] }, { visitMinutes: [35, 35] }] }, { choice: { weeks: 2 } });
          for (const visit of swim.preview.weeks[0]!.swims) visit.minutes = 35;
          const id = (await context.replies.keepSwim({ basis: basisOf(head.id, told), plan: swim, costUsd: 0 })).proposalId;
          expect((await weekLayoutRequest(context.deps)).body.kind).toBe("made");
          expect(context.briefOf().training.week.poolStrategy).toMatchObject({ dates: ["2027-01-19", "2027-01-22"], visitMinutes: [35, 35] });
          expect(context.calls).toHaveLength(2);
          expect(context.calls[1]?.task).toContain("60 of 130");
          const [saved] = await context.replies.weekProposals("1970-01-01", 1);
          expect(saved?.swimProposalId).toBe(id);
          expect(saved?.layout.days.Thu[0]?.minutes).toBe(mode === "restore" ? 130 : 60);
          expect(saved?.warnings.some((line) => line.includes(why))).toBe(mode === "explain" || mode === "restore");
          expect(saved?.warnings.some((line) => line.includes("60 of 130"))).toBe(mode !== "restore");
          expect(saved?.warnings.some((line) => line.includes("70 min") && line.includes("20 min"))).toBe(true);
          expect((await context.replies.swimProposal(id))?.status).toBe("pending");
          const write = vi.fn(async () => ({ status: "written" as const, added: [], notAdded: [] }));
          const importSwims = vi.fn(async () => ({ status: "written" as const, swims: 4 }));
          const readSwim = context.replies.swimProposal.bind(context.replies);
          const replies = { ...context.replies, swimProposal: async (key: string) => {
            const linked = await readSwim(key);
            if (mode === "worse" && linked?.plan) linked.plan.preview.weeks[0]!.swims[0]!.minutes = 40;
            return linked;
          } };
          const approval = await applyRequest({ ...context.deps, today: WEEK, replies, swims: { write: importSwims },
            weeks: { preflight: async () => ({ status: "ready" }), write } }, { proposalId: saved!.id });
          expect(approval.body.kind).toBe(mode === "worse" ? "stale" : "applied");
          expect(importSwims).toHaveBeenCalledTimes(mode === "worse" ? 0 : 1);
          expect(write).toHaveBeenCalledTimes(mode === "worse" ? 0 : 1);
        });

      it("DC-K4: a held-out running objective displaced by issued visits is visible without a retry budget", async () => {
        const season = structuredClone(roadmap);
        const week = headOf(season.roadmap).skeleton.weeks[0]!;
        week.minutes.swim = 30;
        const context = await setup({ export: withPlan(), reply: async () => result(answer({ Wed: [], Fri: [session("run", 35)] })) });
        await context.store.saveState({ roadmap: season });
        expect((await weekLayoutRequest({ ...context.deps, deadline: Date.now() + 60_000 })).body.kind).toBe("made");
        expect(context.calls).toHaveLength(1);
        expect(itemOf(context.tables).warnings).toContainEqual(expect.stringContaining("Running: 35 of 90 min"));
      });

      it("sets the week's swims as an active plan does, and the layout is kept with the plan it is made around", async () => {
        const context = await setup();
        const id = await proposedFor(context);
        expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
        expect(context.briefOf().training.week["swims"]).toMatchObject({ setBy: "the athlete's swimming plan", sessions: [{ day: "Tue", date: "2027-01-19", minutes: 45 }, { day: "Fri", date: "2027-01-22", minutes: 45 }] });
        const item = linked(context.tables);
        expect(item.swimProposalId).toBe(id);
        const swims = swimsIn(item.layout);
        expect(swims.map((swim) => swim.day)).toEqual(["Tue", "Fri"]);
        expect(swims[0]!.entry).toMatchObject({ held: true, setBy: "swim_plan", minutes: 45, steps: expect.any(Array) });
        expect(swims.every((swim) => swim.entry.title !== "swim session")).toBe(true);
      });

      it("is not the week's when it is not the plan's now, varying one input each: the coach's own swims stand and the layout is kept with no plan", async () => {
        const cases: [string, (context: Awaited<ReturnType<typeof setup>>) => Promise<unknown>][] = [
          ["another plan of the season", (context) => proposedFor(context, {}, "r9:other")],
          ["an older generator", (context) => proposedFor(context, { generator: "an-older-generator" })],
          ["a first day that has gone", (context) => proposedFor(context, {}, BASIS, { start: "2027-01-11" })],
          ["a plan that begins after the week", (context) => proposedFor(context, {}, BASIS, { start: "2027-02-01" })],
          ["questions in place of a plan", async (context) => context.replies.keepSwim({ basis: BASIS, ask: ["How far can you swim without stopping?"], costUsd: 0 })],
          ["a plan that was declined", async (context) => context.replies.decide(await proposedFor(context), "rejected")],
        ];
        for (const [name, make] of cases) {
          const context = await setup();
          await make(context);
          expect(await weekLayoutRequest(context.deps), name).toEqual({ status: 200, body: { kind: "made" } });
          expect(context.briefOf().training.week, name).not.toHaveProperty("swims");
          expect(linked(context.tables), name).not.toHaveProperty("swimProposalId");
          expect(swimsIn(linked(context.tables).layout).map((swim) => swim.entry.title), name).toEqual(["swim session", "swim session"]);
        }
      });

      it("is not used when an active plan covers the week: that plan's swims are the week's, and the layout is not linked to a proposal", async () => {
        const context = await setup({ export: withPlan() });
        await proposedFor(context);
        expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
        expect(swimsIn(linked(context.tables).layout).map((swim) => swim.day)).toEqual(["Wed", "Sat"]);
        expect(linked(context.tables)).not.toHaveProperty("swimProposalId");
      });

      it("is the swims still to come in a week that has begun, and not those of the days that have gone", async () => {
        const context = await setup({ export: syntheticExport({ asOf: "2027-01-20" }), reply: async () => result(answer({ Mon: [], Tue: [], Wed: [], Thu: [session("strength", 60)], Fri: [session("run", 45, "hard")], Sat: [session("run", 45, "easy")] })) });
        const id = await proposedFor(context, {}, BASIS, { start: "2027-01-20" });
        expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
        expect((context.briefOf().training.week["swims"] as { sessions: { day: string; minutes: number }[] }).sessions.map((swim) => [swim.day, swim.minutes])).toEqual([["Fri", 45]]);
        expect(linked(context.tables).swimProposalId).toBe(id);
      });

      it("links a replacement only when it covers the active week's remaining bookings", async () => {
        const replaces = { id: SWIM_PLAN_ID, endedOn: "2027-01-31", poolM: 50 };
        // The new plan begins this week: its swims are the week's, and the running plan's are not.
        const begins = await setup({ export: withPlan() });
        const id = await proposedFor(begins, {}, BASIS, { start: "2027-01-18", replaces });
        expect(await weekLayoutRequest(begins.deps)).toEqual({ status: 200, body: { kind: "made" } });
        expect(linked(begins.tables).swimProposalId).toBe(id);
        expect(swimsIn(linked(begins.tables).layout).map((swim) => swim.day)).toEqual(["Tue", "Fri"]);
        // Linking next week's replacement would finish this one early.
        const after = await setup({ export: withPlan() });
        await proposedFor(after, {}, BASIS, { start: "2027-01-25", replaces });
        expect(await weekLayoutRequest(after.deps)).toEqual({ status: 200, body: { kind: "made" } });
        expect(linked(after.tables).swimProposalId).toBeUndefined();
        expect(after.briefOf().training.week).toHaveProperty("swims");
        expect(swimsIn(linked(after.tables).layout).map((swim) => swim.day)).toEqual(["Wed", "Sat"]);
      });
    });
  });

  describe("what the athlete said that the conventions read the layout against", () => {
    const warningsOf = (tables: Record<string, Record<string, unknown>[]>) => withoutDue((proposals(tables)[0]!["items"] as { warnings: string[] }[])[0]!.warnings);

    it("warns, and does not refuse, of a session that seems to ask for what they said they cannot do, in their words", async () => {
      const avoid = { ...intake, avoid: [{ label: "deep squats", slugs: ["squat"], provenance: "reported" }] };
      const squats = answer({ Thu: [{ ...session("strength", 65), title: "Deep squats and rows" }] });
      const told = await setup({ intake: avoid, reply: async () => result(squats) });
      expect(await weekLayoutRequest(told.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(warningsOf(told.tables)).toEqual([expect.stringMatching(/Thursday.*"Deep squats and rows".*deep squats/)]);
      // Varying one input: without what they said, the same layout has no such warning.
      const untold = await setup({ reply: async () => result(squats) });
      await weekLayoutRequest(untold.deps);
      expect(warningsOf(untold.tables)).toEqual([]);
    });

    it("DC-K4: only fixed bookings reserve unscheduled time at generation and acceptance", async () => {
      const facts = (held: boolean) => ({ ...intake, availability: { maxWeeklyMinutes: 300, provenance: "reported" },
        commitments: [{ modality: "swim", minutesPerWeek: 90, held, provenance: "reported" }] });
      const reply = async () => result(answer({ Tue: [session("swim", 45, "easy")], Sat: [], Sun: [session("bike", 32, "easy")] }));
      const flexible = await setup({ intake: facts(false), reply });
      expect((await weekLayoutRequest(flexible.deps)).body.kind).toBe("made");
      expect(flexible.calls).toHaveLength(1);
      const [proposal] = await flexible.replies.weekProposals("1970-01-01", 1);
      const head = headOf(roadmap.roadmap);
      expect(layoutFits(proposal!.layout, head, facts(false), WEEK)).toBe(true);
      expect(layoutFits(proposal!.layout, head, facts(true), WEEK)).toBe(false);
      const fixed = await setup({ intake: facts(true), reply });
      expect((await weekLayoutRequest(fixed.deps)).body.kind).toBe("refused");
      expect(fixed.calls[1]?.task).toContain("337 min");
    });

    it("DC-K4: requests correction before offering a week over stated availability", async () => {
      const told = await setup({ intake: { ...intake, availability: { maxWeeklyMinutes: 250, provenance: "reported" } } });
      expect(await weekLayoutRequest(told.deps)).toEqual({ status: 200, body: { kind: "refused" } });
      expect(proposals(told.tables)).toHaveLength(0);
      const plain = await setup();
      await weekLayoutRequest(plain.deps);
      expect(warningsOf(plain.tables).filter((line) => line.includes("250"))).toEqual([]);
    });
  });

  describe("a week that has begun", () => {
    const today = "2027-01-19";
    const budget = { ...intake, availability: { maxWeeklyMinutes: 120, provenance: "reported" } };
    const withActivity = (sport: string, minutes: number, date = today) => ({
      ...raw, exported_at: `${today}T18:00:00Z`,
      garmin_activities: [...raw.garmin_activities as unknown[], { garmin_activity_id: 90001, started_at: `${date}T08:00:00Z`, sport, duration_s: minutes * 60 }],
    });
    const friday = async () => result(JSON.stringify({ days: { Fri: [session("bike", 90)] } }));

    it.each(["cycling", "strength_training", "lap_swimming", "hyrox", "running", "indoor_rowing", "indoor_cardio"])(
      "DC-K4: includes today's %s when planning against a stated weekly limit", async (sport) => {
        const context = await setup({ intake: { ...budget, watchClassification: [{ sport: "indoor_cardio", provenance: "reported", otherwise: "hyrox",
          classes: [{ name: "Class", weekday: "Tue", from: "07:00", to: "09:00" }] }] }, export: withActivity(sport, 60), reply: friday });
        expect((await weekLayoutRequest(context.deps)).body.kind).toBe("refused");
        expect(context.calls[1]?.task).toContain("150 min");
        expect(proposals(context.tables)).toHaveLength(0);
        const week = context.briefOf().training.week;
        if (sport === "running") expect(week.running).toMatchObject({ completedRunsToday: [{ minutes: 60 }] });
        else expect(week.completedToday).toMatchObject([{ minutes: 60 }]);
      });

    it("DC-K4: counts a paired ride once, ignores unfinished work and rechecks after a second workout during overlap review", async () => {
      const record = withActivity("cycling", 30);
      const ride = { id: "ride", performed_at: `${today}T08:00:00Z`, completed_at: `${today}T08:30:00Z`, duration_min: 30 };
      const payload = { ...record, sessions: [...raw.sessions as unknown[], ride, { ...ride, id: "open", completed_at: null }],
        cardio_logs: ["ride", "open"].map((session_id) => ({ session_id, modality: "bike", duration_sec: 1800 })) };
      const context = await setup({ intake: budget, export: payload, reply: friday });
      expect((await weekLayoutRequest(context.deps)).body.kind).toBe("made");
      const [proposal] = await context.replies.weekProposals("1970-01-01", 1);
      expect(context.briefOf().training.week.completedToday).toMatchObject([{ modality: "bike", minutes: 30 }]);
      const write = vi.fn(async () => ({ status: "review" as const, revision: "a".repeat(32), replaces: null, replacesBlockId: null, overlaps: [] }));
      const deps = { ...context.deps, today, weeks: { write } };
      const proposalId = proposal!.id;
      const first = await applyRequest(deps, { proposalId });
      expect(first.body.kind).toBe("review");
      payload.garmin_activities.push({ garmin_activity_id: 90002, started_at: `${today}T15:00:00Z`, sport: "cycling", duration_s: 1800 });
      expect((await applyRequest(deps, { proposalId, confirm: { revision: first.body.revision, acceptOverlap: true } })).body)
        .toMatchObject({ kind: "stale", reason: "stated" });
      expect(write).toHaveBeenCalledTimes(1);
      expect((await context.replies.weekProposal(proposalId))?.status).toBe("stale");
    });

    it("DC-K4: today's outside run covers a recurring day, but not a specific second run the athlete named", async () => {
      const elsewhere = { ...budget, runSchedule: { source: "Club", days: ["Tue"], provenance: "reported" } };
      const done = await setup({ intake: elsewhere, export: withActivity("running", 30), reply: friday });
      expect((await weekLayoutRequest(done.deps)).body.kind).toBe("made");
      expect(done.briefOf().training.week.completedToday).toMatchObject([{ modality: "run", minutes: 30 }]);
      const [proposal] = await done.replies.weekProposals("1970-01-01", 1);
      expect((await applyRequest({ ...done.deps, today }, { proposalId: proposal!.id })).body.kind).toBe("applied");
      const second = await setup({ intake: { ...elsewhere, toldRuns: [{ date: today, text: "Evening intervals", provenance: "reported" }] },
        export: withActivity("running", 30), reply: friday });
      expect((await weekLayoutRequest(second.deps)).body.kind).toBe("refused");
    });

    it("DC-K4: credits today's work to the approved decision without freezing the day on the card", async () => {
      const context = await setup({ intake: budget, export: withActivity("strength_training", 30), reply: friday });
      const accepted = structuredClone(roadmap);
      const decision = { modality: "strength", metric: "minutes", timing: "weekly", minimum: 30,
        why: "Keep pressing.", review: "Review next week.", expected: "Maintain strength." } as const;
      headOf(accepted.roadmap).intents[0]!.commitments = [decision];
      await context.store.saveState({ roadmap: accepted });
      expect((await weekLayoutRequest(context.deps)).body.kind).toBe("made");
      expect(context.calls).toHaveLength(1);
      const [proposal] = await context.replies.weekProposals("1970-01-01", 1);
      expect(proposal?.warnings.some((line) => line.includes(decision.why))).toBe(false);
      expect(proposal?.done?.days).toEqual([]);
      expect((await applyRequest({ ...context.deps, today }, { proposalId: proposal!.id })).body.kind).toBe("applied");
    });

    it.each(["moved", "started", "completed", "skipped"] as const)("DC-K4: a %s calendar slot is not a second new workout or evidence for a different decision", async (status) => {
      const basis = validLayout();
      basis.days.Mon = [];
      basis.days.Tue = [{ modality: "bike", title: "Ride", minutes: 30, intensity: "easy",
        parts: [{ kind: "cardio", slug: "bike-outdoor-easy", intensity: "z2", intervals: [{ label: "Ride", effort: "easy", seconds: 1800 }] }] }];
      const [row] = weekToRows(basis, { today, catalog: seedCatalog(), weekIndex: 0 }).rows;
      const block = { id: "coach", program_id: COACH_PROGRAM_ID, started_on: WEEK, weeks: 1, status: "active" };
      const planned = { ...row, block_id: block.id, id: "00000000-0000-4000-8000-0000000000a1", notes: null,
        planned_at: status === "moved" ? "2027-01-21T10:00:00Z" : null,
        completed_session_id: status === "completed" || status === "started" ? "ridden" : null, skipped_at: status === "skipped" ? `${today}T10:00:00Z` : null };
      const record = { ...withActivity("cycling", status === "completed" ? 30 : 0), training_blocks: [block], planned_sessions: [planned],
        sessions: [...raw.sessions as unknown[], ...(planned.completed_session_id ? [{ id: "ridden", performed_at: `${today}T08:00:00Z`, completed_at: status === "completed" ? `${today}T08:30:00Z` : null, duration_min: 30 }] : [])],
        cardio_logs: [{ session_id: "ridden", modality: "bike", duration_sec: 1800 }] };
      const before = structuredClone(record);
      const context = await setup({ intake: budget, export: record, reply: async () => result(JSON.stringify({
        days: { Tue: [session("strength", 50)], Fri: [session("bike", 90)] },
      })) });
      const accepted = structuredClone(roadmap);
      const why = "Keep the second ride.";
      headOf(accepted.roadmap).intents[0]!.commitments = [{ modality: "bike", metric: "sessions", minimum: 2,
        timing: "weekly", why, review: "Review next week.", expected: "Keep practicing." }];
      await context.store.saveState({ roadmap: accepted });
      expect((await weekLayoutRequest({ ...context.deps, env: { ...env, COACH_WRITE_WEEKS: "1" } })).body.kind).toBe("made");
      const week = context.briefOf().training.week;
      expect(week.alreadyScheduled).toEqual(status === "moved" || status === "started" ? [{ day: status === "moved" ? "Thu" : "Tue", modality: "bike", minutes: 30 }] : undefined);
      expect(week.completedToday).toEqual(status === "completed" ? [expect.objectContaining({ modality: "bike", minutes: 30 })] : undefined);
      const [proposal] = await context.replies.weekProposals("1970-01-01", 1);
      expect(proposal?.warnings.some((line) => line.includes(why))).toBe(status === "skipped");
      const { client } = fakeClient({
        training_blocks: [{ ...block, user_id: A }], planned_sessions: [{ ...planned, user_id: A }],
        sessions: status === "started" ? [{ user_id: A, id: "ridden", completed_at: null }] : [],
      });
      const calendar = preservedWeek((await readCoachCalendar(client, A, "UTC"))!, WEEK, today);
      expect(calendar?.kept).toEqual(week.alreadyScheduled ?? []);
      const pageRecord = { ...completedWeek(fusedSessionsWithSources(record), WEEK, today), calendar };
      expect(layoutFits(proposal!.layout, headOf(accepted.roadmap), budget, today, seedCatalog(), [], pageRecord)).toBe(true);
      const write = vi.fn(async () => ({ status: "written" as const, added: [{ date: "2027-01-22", title: "Ride" }], notAdded: [] }));
      expect((await applyRequest({ ...context.deps, today, weeks: { write } }, { proposalId: proposal!.id })).body.kind).toBe("applied");
      expect(record).toEqual(before);
    });

    it("DC-K4: counts a completed swim and an outstanding issued swim once each, even with a fixed booking", async () => {
      const pool = swimPlanRows({ start: WEEK, weekdays: [2, 5], weeks: 1 });
      pool.swim_workouts[0]!.status = "completed";
      for (const maxWeeklyMinutes of [119, 120]) {
        const context = await setup({ intake: { ...budget, availability: { maxWeeklyMinutes },
          commitments: [{ modality: "swim", minutesPerWeek: 75, held: true, provenance: "reported" }] },
        export: { ...withActivity("swimming", 30), ...pool },
        reply: async () => result(JSON.stringify({ days: { Fri: [session("swim", 45)], Sat: [session("bike", 45)] } })) });
        expect((await weekLayoutRequest(context.deps)).body.kind).toBe(maxWeeklyMinutes === 120 ? "made" : "refused");
        if (maxWeeklyMinutes === 120) {
          const [proposal] = await context.replies.weekProposals("1970-01-01", 1);
          expect(proposal!.layout.days.Fri).toMatchObject([{ setBy: "swim_plan", minutes: 45 }]);
          expect((await applyRequest({ ...context.deps, today }, { proposalId: proposal!.id })).body.kind).toBe("applied");
        }
      }
    });

    it("DC-K4: the approval budget replaces elapsed prescriptions with actual work, not both or either by assumption", async () => {
      for (const logged of [0, 30, 31]) {
        const context = await setup({ intake: budget, export: withActivity("cycling", logged, WEEK) });
        const layout = validLayout();
        layout.days.Fri = [{ modality: "strength", title: "Lift", minutes: 90, intensity: "moderate" }];
        const { proposalId } = await context.replies.keepWeek({ layout, basis: `${headOf(roadmap.roadmap).id}:${WEEK}`, warnings: [], detail: true, costUsd: 0 });
        const write = vi.fn(async () => ({ status: "written" as const, added: [{ date: "2027-01-22", title: "Lift" }], notAdded: [] }));
        const applied = await applyRequest({ ...context.deps, today, weeks: { write } }, { proposalId });
        expect(applied.body.kind).toBe(logged > 30 ? "stale" : "applied");
        expect(write).toHaveBeenCalledTimes(logged > 30 ? 0 : 1);
      }
    });

    it("DC-K4: applies a session limit only on its dates at generation and again at approval", async () => {
      const limit = { modality: "bike", maxMinutes: 60, from: "2027-01-20", until: "2027-01-21", provenance: "reported" };
      const context = await setup({ intake: { ...intake, sessionLimits: [limit] }, reply: friday });
      expect((await weekLayoutRequest(context.deps)).body.kind).toBe("made");
      expect(context.briefOf().training.week.sessionLimits).toMatchObject([{ from: limit.from, until: limit.until, days: ["Wed", "Thu"] }]);
      const [proposal] = await context.replies.weekProposals("1970-01-01", 1);
      await context.store.saveState({ intake: { ...intake, sessionLimits: [{ ...limit, until: "2027-01-22" }] } });
      expect((await applyRequest(context.deps, { proposalId: proposal!.id })).body.kind).toBe("stale");
    });

    // On Wednesday 20 January the athlete has done 65 min of strength and 40 of swimming, so the plan's strength 125, running 90, HYROX 5 and swimming 80 leave 60, 90, 5 and 40 for the days that remain.
    const remaining = answer({ Mon: [], Tue: [], Wed: [], Thu: [session("strength", 60)], Fri: [session("run", 45, "hard")], Sat: [session("run", 45, "easy"), session("swim", 40, "easy")] });
    const warningsOf = (tables: Record<string, Record<string, unknown>[]>) => withoutDue((proposals(tables)[0]!["items"] as { warnings: string[] }[])[0]!.warnings);

    it("DC-K4: show the difference by sport only when completed work and the remaining sessions together fall short", async () => {
      const midweek = await setup({ export: syntheticExport({ asOf: "2027-01-20", noRunsFrom: "2027-01-20" }), reply: async () => result(remaining) });
      expect(await weekLayoutRequest(midweek.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(warningsOf(midweek.tables)).toEqual([]);
      const afterRun = await setup({ export: syntheticExport({ asOf: "2027-01-20" }), reply: async () => result(remaining) });
      expect((await weekLayoutRequest(afterRun.deps)).body.kind).toBe("made");
      expect(warningsOf(afterRun.tables)).toContainEqual(expect.stringMatching(/190.*155/));
      // With no completed work, the same draft falls short in two sports. It can still be offered.
      const monday = await setup({ export: syntheticExport({ asOf: "2027-01-18" }), reply: async () => result(remaining) });
      expect((await weekLayoutRequest(monday.deps)).body.kind).toBe("made");
      const differences = warningsOf(monday.tables).filter((line) => /strength|running|swimming|HYROX/i.test(line));
      expect(differences).toEqual([expect.stringMatching(/Strength: 60 of 125.*Swimming: 40 of 80/)]);
      expect(differences[0]).not.toMatch(/running|HYROX/i);
    });

    it("keeps with the layout what they did on the days before it, with what each session held, for the card to show, and keeps nothing for a week that has not begun; the coach is given each session with its exercises or its cardio figures", async () => {
      const doneOf = (tables: Record<string, Record<string, unknown>[]>) => (proposals(tables)[0]!["items"] as { done?: { from: string; days: { date: string; sessions: { modality: string; minutes: number; detail?: { exercises?: { slug: string; sets: unknown[] }[]; cardio?: unknown } }[] }[] } }[])[0]!.done;
      const midweek = await setup({ export: syntheticExport({ asOf: "2027-01-20" }), reply: async () => result(remaining) });
      await weekLayoutRequest(midweek.deps);
      const kept = doneOf(midweek.tables)!;
      expect(kept.from).toBe("2027-01-20");
      expect(kept.days.map((entry) => [entry.date, entry.sessions.map((entry2) => [entry2.modality, entry2.minutes])])).toEqual([["2027-01-18", [["strength", 65]]], ["2027-01-19", [["swim", 40]]]]);
      expect(kept.days[0]!.sessions[0]!.detail?.exercises?.length).toBeGreaterThan(0);
      expect(kept.days[0]!.sessions[0]!.detail?.exercises?.[0]).toMatchObject({ slug: expect.any(String), sets: expect.any(Array) });
      const given = midweek.briefOf().training.week["soFar"] as { day: string; did: Record<string, number>; sessions: { modality: string; minutes: number; exercises?: unknown[]; cardio?: unknown; detail?: unknown }[] }[];
      expect(given.map((entry) => [entry.day, entry.did, entry.sessions.map((each) => [each.modality, each.minutes])])).toEqual([["Mon", { strength: 65 }, [["strength", 65]]], ["Tue", { swim: 40 }, [["swim", 40]]]]);
      // What the athlete did on Monday is what the coach is given of it: the same exercises and sets the card opens to.
      expect(given[0]!.sessions[0]!.exercises).toEqual(kept.days[0]!.sessions[0]!.detail!.exercises);
      expect(given[0]!.sessions[0]).not.toHaveProperty("detail");
      expect(given[0]!.sessions[0]).not.toHaveProperty("cardio");
      expect(given[1]!.sessions[0]).not.toHaveProperty("exercises");
      expect(given[1]!.sessions[0]).not.toHaveProperty("detail");
      const coming = await setup();
      await weekLayoutRequest(coming.deps);
      expect(doneOf(coming.tables)).toBeUndefined();
    });
  });

  it("lists the figures in the coach's reasons that are in neither what it was given nor the layout", async () => {
    const { deps, tables } = await setup({ reply: async () => result(answer({}, ["Strength is 60 minutes on Monday, and 4321 across the block."])) });
    await weekLayoutRequest(deps);
    expect((proposals(tables)[0]!["items"] as { unmatched: string[] }[])[0]!.unmatched).toEqual(["4321"]);
  });

  it("lists the figures in the coach's reasons for a departure from a guideline that are not in what it was given, and not those that are", async () => {
    const departing = (why: string) => JSON.stringify({ days: days(), reasons: ["Two runs, one of them hard."], departures: [{ guideline: "lighter-week", why }] });
    const { deps, tables } = await setup({ reply: async () => result(departing("The race is in 6 weeks, and 4321 minutes are left to it.")) });
    await weekLayoutRequest(deps);
    expect((proposals(tables)[0]!["items"] as { unmatched: string[] }[])[0]!.unmatched).toEqual(["4321"]);
  });
});

describe("a layout already made for the week", () => {
  it.each([false, true])("DC-K4: a week without a pool plan shows displaced work without forcing a quota (explained: %s)", async (explained) => {
    const why = "Keep the week light and reassess after the trip.";
    const context = await setup({ reply: async () => result(JSON.stringify({
      days: { Wed: [session("bike", 45, "easy")], Fri: [session("run", 35, "easy")] },
      reasons: ["Separate the two sessions."], departures: explained ? [{ guideline: "sport-balance", why }] : [],
    })) });
    expect((await weekLayoutRequest(context.deps)).body.kind).toBe("made");
    const [offer] = await context.replies.weekProposals("1970-01-01", 1);
    const comparison = offer?.warnings.find((line) => line.includes("Strength: 0 of 125"));
    expect(comparison).toContain("Running: 35 of 90");
    expect(comparison).toContain("Swimming: 0 of 80");
    expect(comparison?.includes(why)).toBe(explained);
    expect(Object.values(offer!.layout.days).flat().map((work) => work.minutes)).toEqual([45, 35]);
  });

  it.each(["week first", "season first"] as const)("DC-K4: reconcile a removed run across approval, reload and scheduled planning (%s)", async (order) => {
    const calendar = { ...raw, training_blocks: [{ id: "block", started_on: WEEK, program_id: COACH_PROGRAM_ID, status: "active" }],
      planned_sessions: [] as Record<string, unknown>[] };
    const context = await setup({ export: calendar, reply: async () => result(answer({ Wed: [], Fri: [], Tue: [], Sat: [] })) });
    const { store, replies, deps } = context;
    const state = (await store.state())!;
    const head = headOf(state.roadmap!.roadmap);
    const first = head.intents[0]!;
    const run = head.skeleton.weeks.filter((week) => week.weekStart <= first.until).map((week) => week.minutes.run);
    const minutes = run[0]!;
    run[0] = 0;
    const day = (date: string) => date;
    const made = await proposeSeason({ state, raw, day, suggestion: "Take this week off running.", ask: async () => result(JSON.stringify({
      id: "recovery", phases: [{ ...first, targets: { ...first.targets, run } }], tradeoffs: ["Resume running next week."],
    })) });
    if (made.status !== "proposed") throw new Error(made.status);
    const season = (await replies.keepSeason({ noteId: "review", proposal: made.proposal, costUsd: 0 })).proposalId;
    const layout = validLayout();
    layout.days.Wed = [{ modality: "run", minutes, intensity: "easy", title: "Easy run",
      parts: [{ kind: "cardio", slug: "run-easy-z2", intensity: "z2", intervals: [{ label: "Easy", effort: "easy", seconds: minutes * 60 }] }] }];
    const week = (await replies.keepWeek({ layout, basis: `${head.id}:${WEEK}`, warnings: [], detail: true, costUsd: 0 })).proposalId;
    const today = "2027-01-17";
    const rows: number[] = [];
    const apply = (proposalId: string) => applyRequest({ ...deps, today, weeks: {
      preflight: async () => ({ status: "ready" }),
      write: async (args) => {
        const decision = planWeekWrite({ ...args, block: null, existing: [], catalog: seedCatalog() });
        if (decision.status !== "plan") throw new Error(decision.status);
        const added = decision.plan.insertions;
        calendar.planned_sessions.push(...added.map((row, i) => ({ ...row, block_id: "block", id: `87a10ee0-c7f9-44c6-af48-42d604bdd34${i}`,
          completed_session_id: null, skipped_at: null, planned_at: null, notes: null })));
        for (const row of added) if (row.prescription.meta?.coachSession?.modality === "run") rows.push(row.prescription.meta.coachSession.minutes);
        return { status: "written", added: added.map(({ date, title }) => ({ date, title })), notAdded: [] };
      },
    } }, { proposalId });
    const reload = async () => {
      const current = (await store.state())!;
      return coachPageOf({ state: current, notes: [], latest: null, today, spentUsd: 0, capUsd: 5, seen: null, dismissed: null,
        weekDelivery: { calendar, done: [] },
        now: new Date(`${today}T19:30:00Z`), labels: { day, weekday: day }, basis: basisOf(headOf(current.roadmap!.roadmap).id, current.intake),
        conversation: { replies: [], proposals: [], nothings: [], weekProposals: await replies.weekProposals("1970-01-01", 10),
          seasonProposals: await replies.seasonProposals("1970-01-01", 10) } });
    };
    const preview = (await reload()).thread.find((item) => item.kind === "week");
    expect(preview?.kind === "week" && preview.week.warnings.length).toBeGreaterThan(0);
    const [a, b] = order === "week first" ? [week, season] : [season, week];
    expect((await apply(a)).body.kind).toBe("applied");
    expect((await apply(b)).body.kind).toBe(order === "week first" ? "applied" : "stale");
    expect(headOf((await store.state())!.roadmap!.roadmap).skeleton.weeks[0]!.minutes.run).toBe(0);
    const page = await reload();
    if (order === "week first") {
      expect(rows).toEqual([minutes]);
      expect(page.thread).toContainEqual(expect.objectContaining({ kind: "notice", tone: "warn", retryJob: "week" }));
    } else {
      expect(rows).toEqual([]);
      expect((await replies.weekProposal(week))?.status).toBe("stale");
    }
    expect((await weekLayoutRequest({ ...deps, scheduled: true })).body.kind).toBe("made");
    expect(context.briefOf().training.week.plan).toMatchObject({ minutes: expect.not.objectContaining({ run: expect.any(Number) }) });
    const replacement = (await replies.weekProposals("1970-01-01", 10)).at(-1)!;
    expect(replacement.status).toBe("pending");
    expect(Object.values(replacement.layout.days).flat().some((session) => session.modality === "run")).toBe(false);
    expect((await weekLayoutRequest({ ...deps, scheduled: true })).body.kind).toBe("already");
    if (order === "week first") {
      expect(context.briefOf().training.week.changedSinceApproval).toEqual([expect.stringContaining(String(minutes))]);
      expect((await replies.weekProposal(week))?.status).toBe("approved");
      await replies.decide(replacement.id, "rejected");
      expect((await weekLayoutRequest({ ...deps, scheduled: true })).body.kind).toBe("already");
      expect((await reload()).thread).toContainEqual(expect.objectContaining({ kind: "notice", retryJob: "week" }));
      expect(rows).toEqual([minutes]);
    }
  });

  const keep = async (context: Awaited<ReturnType<typeof setup>>, status: "pending" | "approved" | "rejected" | "stale", basis?: string) => {
    const head = headOf((await context.store.state())!.roadmap!.roadmap).id;
    const { proposalId } = await context.replies.keepWeek({ layout: validLayout(), basis: basis ?? `${head}:${WEEK}`, warnings: [], detail: true, costUsd: 0 });
    if (status !== "pending") await context.replies.decide(proposalId, status);
    return proposalId;
  };

  it("is found pending, and nothing is asked", async () => {
    const context = await setup();
    await keep(context, "pending");
    expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "already", status: "pending" } });
    expect(context.calls).toHaveLength(0);
    expect(context.readExport).toHaveBeenCalledTimes(1);
  });

  it("keeps a legacy approval with no comparable season history rather than guessing a change", async () => {
    const context = await setup();
    await keep(context, "approved", "r0:old");
    expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "already", status: "approved" } });
    expect(context.calls).toHaveLength(0);
  });

  it("is asked for again when the athlete declined it, by the button, and replaced by the new one; a schedule finds it done", async () => {
    const context = await setup();
    const declined = await keep(context, "rejected");
    expect(await weekLayoutRequest({ ...context.deps, scheduled: true })).toEqual({ status: 200, body: { kind: "already", status: "rejected" } });
    expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
    expect(context.calls).toHaveLength(1);
    expect((await context.replies.weekProposals("1970-01-01T00:00:00Z", 10)).map((entry) => entry.status)).toEqual(["rejected", "pending"]);
    expect((await context.replies.weekProposal(declined))?.status).toBe("rejected");
  });

  it("is asked for again when the athlete asked for it after accepting one: a proposal beside the accepted one, which stands until they accept the new one; varying only that they asked, nothing is asked", async () => {
    const context = await setup();
    const accepted = await keep(context, "approved");
    // Not asked for: the accepted layout is the week's.
    expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "already", status: "approved" } });
    expect(context.calls).toHaveLength(0);
    // Asked for: a new layout, kept beside it.
    expect(await weekLayoutRequest({ ...context.deps, again: true })).toEqual({ status: 200, body: { kind: "made" } });
    expect(context.calls).toHaveLength(1);
    expect((await context.replies.weekProposals("1970-01-01T00:00:00Z", 10)).map((entry) => entry.status)).toEqual(["approved", "pending"]);
    expect((await context.replies.weekProposal(accepted))?.status).toBe("approved");
    // With the new one open, asking again finds it, and nothing is asked.
    expect(await weekLayoutRequest({ ...context.deps, again: true })).toEqual({ status: 200, body: { kind: "already", status: "pending" } });
    expect(context.calls).toHaveLength(1);
  });

  it("can be asked for again each time the athlete has answered the last: declined, and accepted", async () => {
    const context = await setup();
    await keep(context, "approved");
    const again = { ...context.deps, again: true };
    expect(await weekLayoutRequest(again)).toEqual({ status: 200, body: { kind: "made" } });
    const [, first] = await context.replies.weekProposals("1970-01-01T00:00:00Z", 10);
    await context.replies.decide(first!.id, "rejected");
    expect(await weekLayoutRequest(again)).toEqual({ status: 200, body: { kind: "made" } });
    const [, , second] = await context.replies.weekProposals("1970-01-01T00:00:00Z", 10);
    await context.replies.decide(second!.id, "approved");
    expect(await weekLayoutRequest(again)).toEqual({ status: 200, body: { kind: "made" } });
    expect((await context.replies.weekProposals("1970-01-01T00:00:00Z", 10)).map((entry) => entry.status)).toEqual(["approved", "rejected", "approved", "pending"]);
    expect(context.calls).toHaveLength(3);
  });

  it("is not asked for again by a schedule, whatever else was asked", async () => {
    const context = await setup();
    await keep(context, "approved");
    expect(await weekLayoutRequest({ ...context.deps, scheduled: true })).toEqual({ status: 200, body: { kind: "already", status: "approved" } });
    expect(context.calls).toHaveLength(0);
  });

  it("is asked for again when the one open was made for a plan that has moved, and that one is replaced", async () => {
    const context = await setup();
    const old = await keep(context, "pending", "r0:old");
    expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
    expect((await context.replies.weekProposal(old))?.status).toBe("superseded");
  });

  it("is a week of its own: a layout for another week does not stand in for this one", async () => {
    const context = await setup();
    await context.replies.keepWeek({ layout: validLayout("2027-01-25"), basis: "r1:2027-01-25", warnings: [], detail: true, costUsd: 0 });
    expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
  });

  it("is asked for again when the one open was made before layouts said what each session is, and that one is found stale; one accepted or declined stays as it was", async () => {
    const head = async (context: Awaited<ReturnType<typeof setup>>) => headOf((await context.store.state())!.roadmap!.roadmap).id;
    const old = await setup();
    const open = (await old.replies.keepWeek({ layout: validLayout(), basis: `${await head(old)}:${WEEK}`, warnings: [], costUsd: 0 })).proposalId;
    expect(await weekLayoutRequest(old.deps)).toEqual({ status: 200, body: { kind: "made" } });
    expect((await old.replies.weekProposal(open))?.status).toBe("stale");
    expect((await old.replies.weekProposals("1970-01-01T00:00:00Z", 10)).map((entry) => [entry.status, entry.detail])).toEqual([["stale", false], ["pending", true]]);
    // Varying one input: the same layout kept with the marker is the one that stands, and nothing is asked.
    const marked = await setup();
    await marked.replies.keepWeek({ layout: validLayout(), basis: `${await head(marked)}:${WEEK}`, warnings: [], detail: true, costUsd: 0 });
    expect(await weekLayoutRequest(marked.deps)).toEqual({ status: 200, body: { kind: "already", status: "pending" } });
    expect(marked.calls).toHaveLength(0);
    // An accepted layout without the marker has no detail to show and is the athlete's week all the same.
    const accepted = await setup();
    const { proposalId } = await accepted.replies.keepWeek({ layout: validLayout(), basis: `${await head(accepted)}:${WEEK}`, warnings: [], costUsd: 0 });
    await accepted.replies.decide(proposalId, "approved");
    expect(await weekLayoutRequest(accepted.deps)).toEqual({ status: 200, body: { kind: "already", status: "approved" } });
    expect(accepted.calls).toHaveLength(0);
  });

  it("says it could not read what was kept, and asks nothing, rather than make a second", async () => {
    const context = await setup();
    const unread = { ...context.deps, replies: { ...context.replies, weekProposals: async () => { throw new Error("database is down"); } } };
    expect(await weekLayoutRequest(unread)).toEqual({ status: 503, body: { kind: "failed", code: "not_read" } });
    expect(context.calls).toHaveLength(0);
  });

  describe("when requests overlap", () => {
    it("keeps one layout when two requests are made together: the other is told which stands, and both calls are counted", async () => {
      const context = await setup();
      const [one, other] = await Promise.all([weekLayoutRequest(context.deps), weekLayoutRequest(context.deps)]);
      expect([one.body.kind, other.body.kind].sort()).toEqual(["already", "made"]);
      expect([one, other].find((answered) => answered.body.kind === "already")?.body).toEqual({ kind: "already", status: "pending" });
      expect(context.calls).toHaveLength(2);
      expect(proposals(context.tables)).toHaveLength(1);
      expect(spent(context.tables)).toEqual([{ costUsd: 0.08, for: "week" }, { costUsd: 0.08, for: "week" }]);
    });

    it("keeps nothing beside the layout the athlete accepted while the coach was asked, says that one stands, and counts the call", async () => {
      const context = await setup();
      const accepted = async () => {
        const head = headOf((await context.store.state())!.roadmap!.roadmap).id;
        const { proposalId } = await context.replies.keepWeek({ layout: validLayout(), basis: `${head}:${WEEK}`, warnings: [], costUsd: 0 });
        await context.replies.decide(proposalId, "approved");
        return result(answer());
      };
      context.answer(accepted);
      expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "already", status: "approved" } });
      expect(context.calls).toHaveLength(1);
      expect((await context.replies.weekProposals("1970-01-01T00:00:00Z", 10)).map((entry) => entry.status)).toEqual(["approved"]);
      expect(spent(context.tables)).toEqual([{ costUsd: 0.08, for: "week" }]);
    });
  });

  describe("one still open that no longer fits what the athlete told the coach", () => {
    const withThursday: WeekLayout = { weekStart: WEEK, reasons: [], days: { Mon: [], Tue: [], Wed: [], Thu: [{ modality: "strength", title: "Strength", minutes: 60, intensity: "moderate" }], Fri: [], Sat: [], Sun: [] } };
    const thursday = { ...intake, unavailable: [{ from: "2027-01-21", until: "2027-01-21", provenance: "reported" }] };
    const keepOpen = async (context: Awaited<ReturnType<typeof setup>>) => {
      const head = headOf((await context.store.state())!.roadmap!.roadmap).id;
      return (await context.replies.keepWeek({ layout: withThursday, basis: `${head}:${WEEK}`, warnings: [], detail: true, costUsd: 0 })).proposalId;
    };

    it("rechecks the remaining accepted week and proposes a replacement without revoking approval", async () => {
      const context = await setup({ intake: thursday, reply: async () => result(answer({ Thu: [] })) });
      await context.replies.decide(await keepOpen(context), "approved");
      expect(await weekLayoutRequest(context.deps)).toMatchObject({ body: { kind: "made" } });
      expect((await context.replies.weekProposals("1970-01-01", 10)).map((entry) => entry.status)).toEqual(["approved", "pending"]);
    });

    it("is found stale, and the week is laid out again; one that still fits is the one that stands", async () => {
      const context = await setup({ intake: thursday, reply: async () => result(answer({ Thu: [] })) });
      const open = await keepOpen(context);
      expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect((await context.replies.weekProposals("1970-01-01T00:00:00Z", 10)).map((entry) => [entry.id === open, entry.status])).toEqual([[true, "stale"], [false, "pending"]]);

      const fits = await setup({ intake: { ...intake, unavailable: [{ from: "2027-01-24", until: "2027-01-24", provenance: "reported" }] } });
      await keepOpen(fits);
      expect(await weekLayoutRequest(fits.deps)).toEqual({ status: 200, body: { kind: "already", status: "pending" } });
      expect(fits.calls).toHaveLength(0);
    });

    it("is found stale when one of its exercises is now something they said they cannot do, which only the catalog can tell, and stands when they said nothing", async () => {
      const squatting: WeekLayout = { ...withThursday, days: { ...withThursday.days, Thu: [{ modality: "strength", title: "Strength", minutes: 60, intensity: "moderate", parts: [{ kind: "movement", slug: "back-squat-high-bar", role: "main", sets: 3, reps: "5", load: "RIR 2", restSeconds: 150 }] }] } };
      const kept = async (context: Awaited<ReturnType<typeof setup>>) => {
        const head = headOf((await context.store.state())!.roadmap!.roadmap).id;
        return (await context.replies.keepWeek({ layout: squatting, basis: `${head}:${WEEK}`, warnings: [], detail: true, costUsd: 0 })).proposalId;
      };
      const told = await setup({ intake: { ...intake, avoid: [{ label: "squats", patterns: ["squat"], provenance: "reported" }] }, reply: async () => result(answer({ Thu: [] })) });
      const open = await kept(told);
      expect(await weekLayoutRequest(told.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect((await told.replies.weekProposal(open))?.status).toBe("stale");
      const untold = await setup();
      await kept(untold);
      expect(await weekLayoutRequest(untold.deps)).toEqual({ status: 200, body: { kind: "already", status: "pending" } });
    });
  });
});

describe("which week it lays out", () => {
  it("is the plan's first week, and none once its seventh day has gone by: the note is then due", async () => {
    const over = await setup({ export: syntheticExport({ asOf: "2027-01-25" }) });
    expect(await weekLayoutRequest(over.deps)).toEqual({ status: 200, body: { kind: "nothing_new" } });
    expect(over.calls).toHaveLength(0);
    // On its last day there is only that day to lay out.
    const none = { Mon: [], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [{ ...session("mobility", 30, "easy"), steps: undefined,
      parts: [{ kind: "movement", slug: "plank", sets: 3, seconds: 30 }] }] };
    const last = await setup({ export: syntheticExport({ asOf: "2027-01-24" }), reply: async () => result(JSON.stringify({ days: none, reasons: [] })) });
    expect(await weekLayoutRequest(last.deps)).toMatchObject({ body: { kind: "made" } });
    const refused = await setup({ export: syntheticExport({ asOf: "2027-01-24" }) });
    expect(await weekLayoutRequest(refused.deps)).toMatchObject({ body: { kind: "refused" } });
  });

  it("is laid out from the day it is asked for in the week, with the days before it marked as gone by, and what they did on them", async () => {
    const midweek = await setup({ export: syntheticExport({ asOf: "2027-01-20" }) });
    expect(await weekLayoutRequest(midweek.deps)).toEqual({ status: 200, body: { kind: "refused" } });
    const week = midweek.briefOf().training.week;
    expect(week["firstDay"]).toBe("Wed");
    expect(week["days"].filter((entry: { over?: true }) => entry.over)).toHaveLength(2);
    expect(week["soFar"]).toEqual([
      { day: "Mon", date: "2027-01-18", did: { strength: 65 }, sessions: [{ modality: "strength", minutes: 65, exercises: expect.any(Array) }] },
      { day: "Tue", date: "2027-01-19", did: { swim: 40 }, sessions: [{ modality: "swim", minutes: 40, cardio: expect.objectContaining({ seconds: expect.any(Number) }) }] },
    ]);
    const monday = (week["soFar"] as { sessions: { exercises: unknown[] }[] }[])[0]!.sessions[0]!;
    expect(monday.exercises[0]).toMatchObject({ slug: expect.any(String), sets: expect.any(Array) });
    // A layout with nothing before the day it is asked on is accepted.
    const accepted = await setup({ export: syntheticExport({ asOf: "2027-01-20" }), reply: async () => result(answer({ Mon: [], Tue: [] })) });
    expect(await weekLayoutRequest(accepted.deps)).toMatchObject({ body: { kind: "made" } });
  });

  it("tells the coach each session of the days gone by on its own: two runs on a day are two, and one run of the same minutes is one", async () => {
    const base = syntheticExport({ asOf: "2027-01-20" });
    const runs = (durations: number[]) => durations.map((minutes, index) => ({ garmin_activity_id: 900 + index, started_at: `2027-01-19T${index === 0 ? "05:30" : "16:00"}:00Z`, sport: "running", duration_s: minutes * 60 }));
    const tuesday = async (durations: number[]) => {
      const context = await setup({ export: { ...base, garmin_activities: [...(base["garmin_activities"] as unknown[]), ...runs(durations)] } });
      await weekLayoutRequest(context.deps);
      return (context.briefOf().training.week["soFar"] as { day: string; did: Record<string, number>; sessions: { modality: string; minutes: number }[] }[]).find((entry) => entry.day === "Tue")!;
    };
    expect(await tuesday([25, 43])).toMatchObject({ did: { swim: 40, run: 68 }, sessions: [{ modality: "run", minutes: 43 }, { modality: "run", minutes: 25 }, { modality: "swim", minutes: 40 }] });
    expect(await tuesday([68])).toMatchObject({ did: { swim: 40, run: 68 }, sessions: [{ modality: "run", minutes: 68 }, { modality: "swim", minutes: 40 }] });
  });

  it("is, for a schedule, only a week that has not begun", async () => {
    const begun = await setup({ export: syntheticExport({ asOf: "2027-01-18" }) });
    expect(await weekLayoutRequest({ ...begun.deps, scheduled: true })).toEqual({ status: 200, body: { kind: "nothing_new" } });
    expect(begun.calls).toHaveLength(0);
    const coming = await setup();
    expect(await weekLayoutRequest({ ...coming.deps, scheduled: true })).toEqual({ status: 200, body: { kind: "made" } });
  });

  describe("a plan an earlier note moved past the week in progress", () => {
    const itemOf = (tables: Record<string, Record<string, unknown>[]>) => (proposals(tables)[0]!["items"] as { kind: string; weekStart: string }[])[0]!;
    const moved = async () => {
      const context = await setup({ export: syntheticExport({ asOf: "2027-01-27" }), reply: async () => result(answer({ Mon: [], Tue: [] })) });
      await context.store.saveState({ intake, roadmap: planMovedPastTheWeek(), shared: true });
      return context;
    };

    it("is brought back to that week when the week is asked for, and it is that week that is laid out: the plan is kept as it comes back", async () => {
      const context = await moved();
      expect(headOf((await context.store.state())!.roadmap!.roadmap).facts.start).toBe("2027-02-01");
      expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
      const head = headOf((await context.store.state())!.roadmap!.roadmap);
      expect(head.facts.start).toBe("2027-01-25");
      expect(itemOf(context.tables)).toMatchObject({ kind: "week", weekStart: "2027-01-25" });
      expect(proposals(context.tables)[0]).toMatchObject({ basis: `${head.id}:2027-01-25` });
      expect(context.briefOf().training.week).toMatchObject({ weekStart: "2027-01-25", today: "2027-01-27" });
    });

    it("is left as it is for a run on a schedule, which lays out only a week that has not begun", async () => {
      const context = await moved();
      expect(await weekLayoutRequest({ ...context.deps, scheduled: true })).toEqual({ status: 200, body: { kind: "made" } });
      expect(headOf((await context.store.state())!.roadmap!.roadmap).facts.start).toBe("2027-02-01");
      expect(itemOf(context.tables)).toMatchObject({ weekStart: "2027-02-01" });
    });

    it("does not ask for a layout against an obsolete week when the versioned carry cannot be kept", async () => {
      const context = await moved();
      const before = JSON.stringify((await context.store.state())!.roadmap);
      const broken = { ...context.store, saveState: async () => { throw new Error("down"); } };
      expect(await weekLayoutRequest({ ...context.deps, store: broken })).toEqual({ status: 503, body: { kind: "failed", code: "not_kept" } });
      expect(JSON.stringify((await context.store.state())!.roadmap)).toBe(before);
      expect(context.calls).toHaveLength(0);
      expect(proposals(context.tables)).toHaveLength(0);
    });
  });
});

describe("what comes of the model's answer", () => {
  it("is a refusal that shows no one anything, keeps nothing and counts what was paid: the coach is asked twice, and both are paid", async () => {
    const { deps, tables, calls } = await setup({ reply: async () => result(answer({ Mon: [session("yoga", 30)] }), 0.09) });
    expect(await weekLayoutRequest(deps)).toEqual({ status: 200, body: { kind: "refused" } });
    expect(calls).toHaveLength(2);
    expect(proposals(tables)).toHaveLength(0);
    expect(spent(tables)).toEqual([{ costUsd: 0.18, for: "week" }]);
  });

  it("is a failure to read, kept as nothing, with the cost of both asks counted", async () => {
    const { deps, tables } = await setup({ reply: async () => result("I could not do that.", 0.05) });
    expect(await weekLayoutRequest(deps)).toEqual({ status: 200, body: { kind: "failed", code: "not_read" } });
    expect(proposals(tables)).toHaveLength(0);
    expect(spent(tables)).toEqual([{ costUsd: 0.1, for: "week" }]);
  });

  it("names the model's failure by its code, and counts what it was billed before it failed", async () => {
    const { deps, tables, answer: set } = await setup();
    set(async () => { throw new CoachProviderError("timeout", "too slow"); });
    expect(await weekLayoutRequest(deps)).toEqual({ status: 200, body: { kind: "failed", code: "timeout" } });
    expect(spent(tables)).toEqual([]);
    const billed = await setup();
    const falls: NonNullable<WeekRequestDeps["ask"]> = async (_config, _call, providerDeps) => { await providerDeps.ledger.addUsd("2027-01-17", 0.06); throw new Error("fell over"); };
    expect(await weekLayoutRequest({ ...billed.deps, ask: falls })).toEqual({ status: 200, body: { kind: "failed", code: "error" } });
    expect(spent(billed.tables)).toEqual([{ costUsd: 0.06, for: "week" }]);
  });

  it("counts what was billed when it is more than the answers say", async () => {
    const context = await setup();
    const billedMore: NonNullable<WeekRequestDeps["ask"]> = async (_config, _call, providerDeps) => { await providerDeps.ledger.addUsd("2027-01-17", 0.11); return result("nothing useful", 0.02); };
    await weekLayoutRequest({ ...context.deps, ask: billedMore });
    expect(spent(context.tables)).toEqual([{ costUsd: 0.22, for: "week" }]);
  });

  describe("when the answer cannot be used", () => {
    const bad = answer({ Mon: [session("yoga", 30)] });
    const lies = { Mon: [{ modality: "strength", title: "Strength session", minutes: 60, intensity: "moderate", parts: [{ kind: "movement", slug: "scap-pull-up", role: "main", sets: 3, reps: "8", load: "RIR 2", restSeconds: 90 }] }] };

    it("DC-K4: repairs only the missing exercise and never accepts or rewrites the week during the choice", async () => {
      const context = await setup();
      let asks = 0;
      context.answer(async () => result(++asks === 1 ? answer(lies) : JSON.stringify({
        movements: [{ slug: "scap-pull-up", alternative: "scapular-pull-up" }],
      }), 0.12));
      expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(context.calls).toHaveLength(2);
      expect(context.calls[0]!.task).toBe(WEEK_LAYOUT_TASK);
      expect(context.calls[1]!.task).toContain("scap-pull-up");
      expect(context.calls[1]!.body).toBe(context.calls[0]!.body);
      expect(proposals(context.tables)).toHaveLength(1);
      const [old] = await context.replies.weekProposals("1970-01-01", 5);
      expect(old!.layout.movementReview).toEqual([{ slug: "scap-pull-up", alternative: "scapular-pull-up" }]);
      const save = vi.fn(async () => true);
      const write = vi.fn();
      const deps = { ...context.deps, weeks: { write }, resolveMovements: (id: string, choices: MovementSelections) =>
        weekLayoutRequest({ ...context.deps, resolution: { id, choices, save } }) };
      expect((await applyRequest(deps, { proposalId: old!.id })).body.kind).toBe("blocked");
      const choose = (choice: string) => applyRequest(deps, { proposalId: old!.id, confirm: { movements: [{ slug: "scap-pull-up", choice }] } });
      expect((await choose("add")).body.kind).toBe("blocked");
      expect((await choose("scapular-pull-up")).body.kind).toBe("revised");
      expect((await choose("scapular-pull-up")).body.kind).toBe("stale");
      const [next] = await context.replies.weekProposals("1970-01-01", 5, ["pending"]);
      expect(next!.layout.movementReview).toBeUndefined();
      expect(next!.layout.days.Mon[0]?.parts).toMatchObject([{ slug: "scapular-pull-up", sets: 3, reps: "8", restSeconds: 90 }]);
      expect(next!.layout.days.Thu).toEqual(old!.layout.days.Thu);
      expect(save).not.toHaveBeenCalled();
      expect(write).not.toHaveBeenCalled();
      expect(context.calls).toHaveLength(2);
      expect(spent(context.tables)).toEqual([{ costUsd: 0.24, for: "week" }]);
    });

    it("resolves an exact display name or formatting alias including circuit stations without another call", async () => {
      const context = await setup({ reply: async () => result(answer({ Mon: [{ ...session("strength", 25), parts: [
        { kind: "movement", slug: "Bench Press (flat)", sets: 2, reps: 4, load: "RIR 3" },
        { kind: "circuit", name: "Pair", rounds: 3, movements: [
          { slug: "FARMER_CARRY_KB", metres: 20 }, { slug: "plank", seconds: 40 },
        ] },
      ] }] })) });
      expect((await weekLayoutRequest(context.deps)).body.kind).toBe("made");
      const [pending] = await context.replies.weekProposals("1970-01-01", 1);
      expect(pending!.layout.days.Mon[0]?.parts).toMatchObject([{ slug: "bench-press-flat" },
        { movements: [{ slug: "farmer-carry-kb" }, { slug: "plank" }] }]);
      expect(pending!.layout.movementReview).toBeUndefined();
      expect(context.calls).toHaveLength(1);
    });

    it("DC-J5, DC-V1: a calf raise is not a private template and dryland work needs bands and an unrestricted shoulder", () => {
      const catalog = seedCatalog();
      const layout = validLayout();
      const slug = "new-exercise";
      layout.days.Mon[0]!.parts = [{ kind: "movement", slug, sets: 2, reps: 8 }];
      const gaps = identifyMovements(layout, catalog);
      const option = { slug, alternative: "band-swim-pull", addition: {
        name: "Offset calf raise", reference: "bent-knee-calf-raise", variation: true,
        steps: ["Stand.", "Raise your heels."], loading: "bodyweight",
      } };
      const read = (bands: boolean, regions: string[]) => movementOptions(JSON.stringify({ movements: [option] }),
        gaps, layout, catalog, { profile: { equipment: { ...CUSTOM_EMPTY_PRESET, accessories: { ...CUSTOM_EMPTY_PRESET.accessories, bands } } } },
        [{ label: "Avoid", regions }]);
      expect(read(true, [])).toEqual([{ slug, alternative: "band-swim-pull" }]);
      expect(read(false, [])).toEqual([{ slug }]);
      expect(read(true, ["shoulder_scapular"])).toEqual([{ slug }]);
    });

    it("DC-K4: ambiguous names require a choice, and changing exercises never transfers a weight or technique note", () => {
      const catalog = seedCatalog();
      const name = "Paused press";
      const aliases = ["press-a", "press-b"].map((slug) => ({ ...catalog[0]!, slug, displayName: name }));
      const layout = validLayout();
      layout.days.Mon[0]!.parts = [{ kind: "movement", slug: name, sets: 2, reps: 6, restSeconds: 120, load: "60 kg", notes: "Original cue" }];
      const gaps = identifyMovements(layout, [...catalog, ...aliases]);
      expect(gaps).toEqual([{ slug: "paused-press" }]);
      const option = { slug: "paused-press", alternative: "bench-press-flat", addition: {
        name, reference: "bench-press-flat", variation: false, steps: ["Set up.", "Press."], loading: "external",
      } };
      const read = (value: unknown) => movementOptions(JSON.stringify(value), gaps, layout, catalog, raw, []);
      expect(read({ movements: [option, option] })).toEqual(gaps);
      expect(read({ movements: [option], days: {} })).toEqual(gaps);
      expect(read({ movements: [{ ...option, addition: { ...option.addition, reference: "row-erg" } }] })[0]?.addition).toBeUndefined();
      layout.movementReview = read({ movements: [option] });
      expect(layout.movementReview[0]?.addition?.variation).toBe(false);
      const picked = resolveMovements(layout, [{ slug: option.slug, choice: "bench-press-flat" }], catalog, raw, []);
      expect(picked?.draft.days.Mon[0]?.parts).toEqual([{ kind: "movement", slug: "bench-press-flat", sets: 2, reps: 6, restSeconds: 120 }]);
      expect(picked?.additions).toEqual([]);
      expect(layout.days.Mon[0]?.parts[0]).toHaveProperty("load", "60 kg");
    });

    it("keeps a draft usable midweek and does not reapply the loading wave to unrelated lifts", async () => {
      const original = answer({ Wed: lies.Mon, Thu: [{ ...session("strength", 30), parts: [
        { kind: "movement", slug: "bench-press-flat", role: "main", sets: 3, reps: 4, notes: "Keep the pause." },
      ] }] });
      const context = await setup({ reply: async () => result(original) });
      expect((await weekLayoutRequest({ ...context.deps, deadline: Date.now() + 60_000 })).body.kind).toBe("made");
      expect(context.calls).toHaveLength(1);
      const [first] = await context.replies.weekProposals("1970-01-01", 1);
      const resolution = { id: first!.id, choices: [{ slug: "scap-pull-up", choice: "scapular-pull-up" }], save: vi.fn() };
      const readExport = async () => ({ ok: true as const, payload: syntheticExport({ asOf: "2027-01-19" }) });
      expect((await weekLayoutRequest({ ...context.deps, readExport, resolution })).body.kind).toBe("revised");
      const [next] = await context.replies.weekProposals("1970-01-01", 1);
      expect(next!.layout.days.Mon).toEqual([]);
      expect(next!.layout.days.Wed[0]?.parts?.[0]).toMatchObject({ slug: "scapular-pull-up" });
      expect(next!.layout.days.Thu).toEqual(first!.layout.days.Thu);
      expect(resolution.save).not.toHaveBeenCalled();
      expect(context.calls).toHaveLength(1);
    });

    it("DC-K4: a missing accessory cannot suppress the retry for an approved lift", async () => {
      const context = await setup();
      const accepted = structuredClone(roadmap);
      headOf(accepted.roadmap).intents[0]!.commitments = [{ metric: "movement", modality: "strength", minimum: 1,
        timing: "weekly", slug: "bench-press-flat", day: "Mon", sets: 3, reps: 4, loadKg: 80,
        why: "Keep the press.", expected: "Maintain.", review: "Compare." }];
      await context.store.saveState({ roadmap: accepted });
      context.answer(async () => result(answer({ Mon: [{ ...session("strength", 30), parts: [
        { kind: "movement", slug: "bench-press-flat", role: "main", sets: 3, reps: 4, load: context.calls.length === 1 ? "RIR 3" : "80 kg" },
        { kind: "movement", slug: context.calls.length === 1 ? "scap-pull-up" : "scapular-pull-up", sets: 2, reps: 8 },
      ] }] })));
      expect((await weekLayoutRequest(context.deps)).body.kind).toBe("made");
      expect(context.calls[1]?.task).toContain("scap-pull-up");
      const [week] = await context.replies.weekProposals("1970-01-01", 1);
      expect(week!.layout.days.Mon[0]?.parts?.[0]).toMatchObject({ load: "80 kg" });
      expect(week!.layout.movementReview).toBeUndefined();
    });

    it("DC-K4: a reviewed variation becomes private, reusable and loggable only after explicit approval", async () => {
      const slug = "pause-goblet-squat";
      const addition = { name: "Pause goblet squat", reference: "goblet-squat", variation: true,
        steps: ["Hold the weight at your chest.", "Pause at the bottom, then stand."], loading: "external" };
      const context = await setup();
      context.deps.env = { ...env, COACH_WRITE_WEEKS: "1" };
      const ref = seedCatalog().find((m) => m.slug === addition.reference)!;
      context.tables.movements = [{ id: "ref", slug: ref.slug, user_id: null, pattern: ref.pattern, equipment: ref.equipment,
        primary_region: ref.primaryRegion, primary_muscles: ref.primaryMuscles, secondary_regions: ref.secondaryRegions, secondary_muscles: ref.secondaryMuscles }];
      context.tables.limitations = [];
      const body = answer({ Tue: [], Sat: [], Mon: [{ ...session("strength", 25), parts: [
        { kind: "movement", slug, role: "accessory", sets: 2, reps: 6, load: "RIR 3" },
      ] }] });
      context.answer(async () => result(context.calls.length === 1 ? body : JSON.stringify({ movements: [{ slug, addition }] })));
      expect((await weekLayoutRequest(context.deps)).body.kind).toBe("made");
      const [pending] = await context.replies.weekProposals("1970-01-01", 1);
      expect(pending!.layout.movementReview?.[0]?.addition).toEqual(addition);
      expect(context.tables.movements).toHaveLength(1);
      const choices = [{ slug, choice: "add" }];
      expect(resolveMovements(pending!.layout, choices, seedCatalog(), raw, [{ label: "Avoid squats", patterns: ["squat"] }])).toBeNull();
      expect(resolveMovements(pending!.layout, choices, seedCatalog(), { profile: { equipment: CUSTOM_EMPTY_PRESET } }, [])).toBeNull();
      const save = vi.fn((requests: Parameters<typeof addReviewedMovements>[2]) => addReviewedMovements(context.client, A, requests));
      const resolve = () => weekLayoutRequest({ ...context.deps, resolution: { id: pending!.id, choices, save } });
      context.tables.limitations.push({ user_id: A, region: ref.primaryRegion, kind: "pain", resolved_at: null });
      expect((await resolve()).body.kind).toBe("blocked");
      expect(context.tables.movements).toHaveLength(1);
      context.tables.limitations.length = 0;
      expect((await resolve()).body.kind).toBe("revised");
      expect(context.calls).toHaveLength(2);
      const key = `coach-${slug}`;
      const own = context.tables.movements.slice(1);
      expect(own).toMatchObject([{ user_id: A, slug: key, metadata: { coachMovement: addition } }]);
      const saved = await privateMovementRows(context.client, A, [key]);
      expect(saved).toHaveLength(1);
      expect(await privateMovementRows(context.client, "someone-else", [key])).toEqual([]);
      const catalog = catalogFor({ custom_movements: saved });
      const again = validLayout();
      again.days.Mon[0]!.parts = [{ kind: "movement", slug, sets: 2, reps: 6 }];
      expect(identifyMovements(again, catalog)).toEqual([]);
      expect(again.days.Mon[0]!.parts[0]).toMatchObject({ slug: key });
      expect(planningCatalog({ custom_movements: saved, profile: { equipment: CUSTOM_EMPTY_PRESET } }).some((m) => m.slug === key)).toBe(false);
      const [next] = await context.replies.weekProposals("1970-01-01", 1, ["pending"]);
      expect(next!.layout.movementReview).toBeUndefined();
      expect(weekToRows(next!.layout, { today: WEEK, catalog, weekIndex: 0 }).rows[0]?.prescription.items[0])
        .toMatchObject({ movementSlug: key, reps: 6, targetRir: { min: 3 } });
      expect(logProblems({ date: WEEK, time: null, title: "Lower", exercises: [{ slug: key,
        sets: [{ reps: 6, kg: 20, seconds: null, metres: null, rpe: null }] }], cardio: [], notes: null }, catalog)).toEqual([]);
      expect((await resolve()).body.kind).toBe("stale");
      expect(context.tables.movements).toHaveLength(2);
      expect(await addReviewedMovements(context.client, A, [{ slug: key, addition: pending!.layout.movementReview![0]!.addition! }])).toBe(true);
      expect(context.tables.movements).toHaveLength(2);
      const apply = { ...context.deps, readExport: async () => ({ ok: true as const, payload: { ...raw, custom_movements: saved } }),
        weeks: { write: vi.fn(async () => ({ status: "written" as const, added: [{ date: WEEK, title: "Lower" }], notAdded: [] })) } };
      expect((await applyRequest(apply, { proposalId: next!.id })).body.kind).toBe("applied");
      expect(apply.weeks.write).toHaveBeenCalledOnce();
    });

    it("asks again after an answer that could not be read, saying why, and not after one that was used", async () => {
      const unread = await setup();
      let asks = 0;
      unread.answer(async () => result(++asks === 1 ? "I could not do that." : answer(), 0.05));
      expect(await weekLayoutRequest(unread.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(unread.calls).toHaveLength(2);
      expect(unread.calls[1]!.task).toBe(retryTask(["The reply holds no layout."]));
      const used = await setup();
      expect(await weekLayoutRequest(used.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(used.calls).toHaveLength(1);
    });

    it("holds the second answer to the same checks: what the athlete stated is not overruled by asking again", async () => {
      const thursday = { ...intake, unavailable: [{ from: "2027-01-21", until: "2027-01-21", provenance: "reported" }] };
      const context = await setup({ intake: thursday });
      let asks = 0;
      context.answer(async () => result(++asks === 1 ? bad : answer({ Thu: [session("strength", 60)] }), 0.1));
      expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "refused" } });
      expect(context.calls).toHaveLength(2);
      expect(proposals(context.tables)).toHaveLength(0);
      expect(spent(context.tables)).toEqual([{ costUsd: 0.2, for: "week" }]);
    });

    it("asks only once more, however the second answer fares", async () => {
      const context = await setup({ reply: async () => result(bad, 0.05) });
      await weekLayoutRequest(context.deps);
      expect(context.calls).toHaveLength(2);
    });

    it("does not ask again when the request has less than 75 seconds left, which is too little for a layout, and the first answer's outcome stands", async () => {
      const context = await setup({ reply: async () => result(bad, 0.09) });
      const clock = vi.spyOn(Date, "now");
      const start = Date.now();
      let reads = 0;
      // The first read is the start of the request; every later one is after the first answer, with 74.999 seconds of the budget left.
      clock.mockImplementation(() => (reads++ === 0 ? start : start + REQUEST_BUDGET_MS - 74_999));
      expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "refused" } });
      expect(context.calls).toHaveLength(1);
      expect(spent(context.tables)).toEqual([{ costUsd: 0.09, for: "week" }]);
      clock.mockRestore();
    });

    it("keeps the first answer's outcome, and counts what was billed, when the second ask fails", async () => {
      const context = await setup();
      let asks = 0;
      const second: NonNullable<WeekRequestDeps["ask"]> = async (_config, _call, providerDeps) => {
        if (++asks === 1) { await providerDeps.ledger.addUsd("2027-01-17", 0.09); return result(bad, 0.09); }
        await providerDeps.ledger.addUsd("2027-01-17", 0.04);
        throw new CoachProviderError("timeout", "too slow");
      };
      expect(await weekLayoutRequest({ ...context.deps, ask: second })).toEqual({ status: 200, body: { kind: "refused" } });
      expect(asks).toBe(2);
      expect(spent(context.tables)).toEqual([{ costUsd: 0.13, for: "week" }]);
    });

    it("gives the second ask the time that is left of the request, and not more than a call may take", async () => {
      const context = await setup();
      const configs: { timeoutMs: number }[] = [];
      let asks = 0;
      const clock = vi.spyOn(Date, "now");
      const start = Date.now();
      // The request began ten seconds in and the first answer is back at ninety: 80 seconds have gone, and 90 of the budget are left for the second ask.
      clock.mockImplementation(() => start + (asks === 0 ? 10_000 : 90_000));
      const record: NonNullable<WeekRequestDeps["ask"]> = async (config) => { configs.push({ timeoutMs: config.timeoutMs }); return result(++asks === 1 ? bad : answer(), 0.05); };
      await weekLayoutRequest({ ...context.deps, ask: record });
      clock.mockRestore();
      expect(configs).toEqual([{ timeoutMs: 120_000 }, { timeoutMs: REQUEST_BUDGET_MS - 80_000 }]);
    });

    it("asks again when exactly 75 seconds are left", async () => {
      const context = await setup({ reply: async () => result(bad, 0.05) });
      const clock = vi.spyOn(Date, "now");
      const start = Date.now();
      let reads = 0;
      clock.mockImplementation(() => (reads++ === 0 ? start : start + REQUEST_BUDGET_MS - 75_000));
      await weekLayoutRequest(context.deps);
      clock.mockRestore();
      expect(context.calls).toHaveLength(2);
    });

    it("writes at most eight of the reasons to the record, and tells the coach six", async () => {
      const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const many = answer({ Mon: [session("yoga", 30), session("yoga", 30)], Tue: [session("yoga", 30), session("yoga", 30)], Wed: [session("yoga", 30), session("yoga", 30)], Thu: [session("yoga", 30), session("yoga", 30)], Fri: [session("yoga", 30), session("yoga", 30)] });
      const context = await setup({ reply: async () => result(many, 0.05) });
      await weekLayoutRequest(context.deps);
      const lines = logged.mock.calls.map((call) => JSON.parse(String(call[0])) as { reasons: string[] });
      logged.mockRestore();
      expect(lines[0]!.reasons).toHaveLength(8);
      expect(context.calls[1]!.task.split("; ")).toHaveLength(6);
    });

    it("writes each refusal to the record with its attempt, and neither it nor what the coach is told holds the athlete's words for what they cannot do", async () => {
      const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const squat = answer({ Mon: [{ modality: "strength", title: "Squats", minutes: 60, intensity: "moderate", parts: [{ kind: "movement", slug: "back-squat-high-bar", role: "main", sets: 4, reps: "5", load: "RIR 2", restSeconds: 150 }] }] });
      const context = await setup({ intake: { ...intake, avoid: [{ label: "zebra-ankle-tendon", patterns: ["squat"], provenance: "reported" }] }, reply: async () => result(squat, 0.05) });
      await weekLayoutRequest(context.deps);
      const lines = logged.mock.calls.map((call) => JSON.parse(String(call[0])) as { event: string; attempt: number; reasons: string[] });
      logged.mockRestore();
      expect(lines.map((line) => [line.event, line.attempt])).toEqual([["coach_week_refused", 1], ["coach_week_refused", 2]]);
      expect(lines[0]!.reasons.join(" ")).toContain("back-squat-high-bar");
      expect(JSON.stringify(lines)).not.toContain("zebra");
      expect(context.calls[1]!.task).toContain("back-squat-high-bar");
      expect(context.calls[1]!.task).not.toContain("zebra");
    });

    it("tells the coach which load was wrong and which forms are taken, and keeps the week when the second answer is right", async () => {
      const lifting = (load: string) => answer({ Mon: [{ modality: "strength", title: "Squats", minutes: 60, intensity: "moderate", parts: [{ kind: "movement", slug: "back-squat-high-bar", role: "accessory", sets: 4, reps: "5", load, restSeconds: 150 }] }] });
      let asked = 0;
      const context = await setup({ reply: async () => result(lifting(++asked === 1 ? "Light" : "RIR 2"), 0.05) });
      expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(context.calls).toHaveLength(2);
      expect(context.calls[1]!.task).toContain('back-squat-high-bar: "Light" is not a load: write "80 kg" or "RIR 2", or leave it out');
    });
  });

  it("is paid for and not kept when the plan changed while the coach was asked", async () => {
    const context = await setup();
    const moves = async () => {
      const revisions = (context.tables["coach_state"]![0]!["roadmap"] as { roadmap: { revisions: { id: string }[] } }).roadmap.revisions;
      revisions.push({ ...revisions.at(-1)!, id: "r2" });
      return result(answer());
    };
    context.answer(moves);
    expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "failed", code: "state_changed" } });
    expect(proposals(context.tables)).toHaveLength(0);
    expect(spent(context.tables)).toEqual([{ costUsd: 0.08, for: "week" }]);
  });

  it("is paid for and not kept when the athlete turned sharing off while the coach was asked", async () => {
    const context = await setup();
    context.answer(async () => { await context.store.saveState({ shared: false }); return result(answer()); });
    expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "failed", code: "state_changed" } });
    expect(proposals(context.tables)).toHaveLength(0);
    expect(spent(context.tables)).toEqual([{ costUsd: 0.08, for: "week" }]);
  });

  it("says it could not keep the layout when the database fails after the call, and still counts the cost", async () => {
    const context = await setup();
    const keeping = { ...context.deps, replies: { ...context.replies, keepWeek: async () => { throw new Error("database is down"); } } };
    expect(await weekLayoutRequest(keeping)).toEqual({ status: 200, body: { kind: "failed", code: "error" } });
    expect(spent(context.tables)).toEqual([]);
  });
});

describe("the time a request has", () => {
  it("is not spent on a call when too little of it is left, and the call is given what is left when there is", async () => {
    const clock = vi.spyOn(Date, "now");
    clock.mockReturnValueOnce(0).mockReturnValue(REQUEST_BUDGET_MS - MIN_PROPOSAL_MS + 1);
    const late = await setup();
    expect(await weekLayoutRequest(late.deps)).toEqual({ status: 200, body: { kind: "failed", code: "no_time" } });
    expect(late.calls).toHaveLength(0);
    expect(proposals(late.tables)).toHaveLength(0);

    clock.mockReset();
    clock.mockReturnValueOnce(0).mockReturnValue(REQUEST_BUDGET_MS - 90_000);
    const enough = await setup();
    expect(await weekLayoutRequest(enough.deps)).toMatchObject({ body: { kind: "made" } });
    expect(enough.calls[0]!.config.timeoutMs).toBe(90_000);
  });
});

describe("bringing the data up to date first", () => {
  it("is done before the model is asked, and the export is read again after it", async () => {
    const order: string[] = [];
    const context = await setup();
    const readExport = vi.fn(async () => { order.push("read"); return { ok: true as const, payload: raw }; });
    const freshen = vi.fn(async () => { order.push("freshen"); return { ok: true as const }; });
    const ask: NonNullable<WeekRequestDeps["ask"]> = async () => { order.push("ask"); return result(answer()); };
    await weekLayoutRequest({ ...context.deps, readExport, freshen, ask });
    expect(order).toEqual(["read", "freshen", "read", "ask"]);
  });

  it("is not done when there is nothing to ask", async () => {
    const freshen = vi.fn(async () => ({ ok: false as const, code: "rate_limited" }));
    const over = await setup({ export: syntheticExport({ asOf: "2027-01-25" }) });
    await weekLayoutRequest({ ...over.deps, freshen });
    expect(freshen).not.toHaveBeenCalled();
  });

  describe("when Garmin could not be reached", () => {
    const stored = (fetchedAt: string | null) => ({
      ...raw,
      garmin_activities: (raw["garmin_activities"] as Record<string, unknown>[]).map((row, index) => ({ ...row, ...(fetchedAt && index === 0 ? { fetched_at: fetchedAt } : {}) })),
    });
    const unreachable = async () => ({ ok: false as const, code: "rate_limited" });

    it("lays the week out from what is stored, and tells the coach the day the watch's record ends, in the athlete's own day", async () => {
      const context = await setup({ export: stored("2027-01-17T23:30:00Z") });
      expect(await weekLayoutRequest({ ...context.deps, freshen: unreachable })).toMatchObject({ status: 200, body: { kind: "made" } });
      expect(context.briefOf().garmin).toMatchObject({ endsOn: "2027-01-17" });
      expect(context.readExport).toHaveBeenCalledTimes(1);
      const helsinki = await setup({ export: stored("2027-01-17T23:30:00Z") });
      expect(await weekLayoutRequest({ ...helsinki.deps, timezone: "Europe/Helsinki", freshen: async () => { throw new Error("boom"); } })).toMatchObject({ body: { kind: "made" } });
      expect(helsinki.briefOf().garmin).toMatchObject({ endsOn: "2027-01-18" });
    });

    it("tells the coach what they usually do over the complete weeks the watch's record reaches the end of, and over all of them when the data was brought up to date", async () => {
      // The record ends on the 13th, in the middle of the week before this one: that week is not complete and is not read as a week of doing nothing.
      const cut = await setup({ export: stored("2027-01-13T10:00:00Z") });
      await weekLayoutRequest({ ...cut.deps, freshen: unreachable });
      const fresh = await setup({ export: stored("2027-01-13T10:00:00Z") });
      await weekLayoutRequest({ ...fresh.deps, freshen: async () => ({ ok: true as const }) });
      const weeksRead = (context: typeof cut) => (context.briefOf().training.week as { usualSessions?: { weeksRead: number } }).usualSessions?.weeksRead;
      expect(weeksRead(cut)).toBeDefined();
      expect(weeksRead(fresh)).toBe(weeksRead(cut)! + 1);
    });

    it("tells the coach nothing of an end when the data was brought up to date, or when nothing from the watch was ever stored, and keeps what it was given otherwise", async () => {
      const fresh = await setup({ export: stored("2027-01-17T23:30:00Z") });
      await weekLayoutRequest({ ...fresh.deps, freshen: async () => ({ ok: true as const }) });
      expect(fresh.briefOf().garmin ?? {}).not.toHaveProperty("endsOn");
      const never = await setup({ export: stored(null) });
      expect(await weekLayoutRequest({ ...never.deps, freshen: unreachable })).toMatchObject({ body: { kind: "made" } });
      expect(never.briefOf().garmin ?? {}).not.toHaveProperty("endsOn");
      expect(never.briefOf().garmin).toMatchObject({ recent: expect.anything() });
    });

    it("still holds the layout to what the athlete stated, as when the data is fresh", async () => {
      const thursday = { ...intake, unavailable: [{ from: "2027-01-21", until: "2027-01-21", provenance: "reported" }] };
      const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const unreached = await setup({ intake: thursday, export: stored("2027-01-17T23:30:00Z") });
      expect(await weekLayoutRequest({ ...unreached.deps, freshen: unreachable })).toEqual({ status: 200, body: { kind: "refused" } });
      const reached = await setup({ intake: thursday, export: stored("2027-01-17T23:30:00Z") });
      expect(await weekLayoutRequest({ ...reached.deps, freshen: async () => ({ ok: true as const }) })).toEqual({ status: 200, body: { kind: "refused" } });
      logged.mockRestore();
      expect(proposals(unreached.tables)).toHaveLength(0);
    });
  });
});

describe("what last week's layout and the conversation add", () => {
  const lastWeek = async (context: Awaited<ReturnType<typeof setup>>, status: "approved" | "rejected" | "pending") => {
    const { proposalId } = await context.replies.keepWeek({
      layout: { weekStart: "2027-01-11", reasons: ["PRIVATE REASON"], days: { Mon: [{ modality: "strength", title: "Strength", minutes: 60, intensity: "moderate" }], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [] } },
      basis: "r0:2027-01-11", warnings: [], costUsd: 0,
    });
    if (status !== "pending") await context.replies.decide(proposalId, status);
  };

  it("is last week's accepted layout against what they did, and nothing of the coach's reasons", async () => {
    const context = await setup();
    await lastWeek(context, "approved");
    await weekLayoutRequest(context.deps);
    const brief = context.briefOf().training.week["lastWeek"];
    expect(brief).toMatchObject({ weekStart: "2027-01-11", days: [expect.objectContaining({ day: "Mon", did: { strength: 65 } }), expect.anything(), expect.anything(), expect.anything(), expect.anything(), expect.anything()] });
    // Each session of last week is given as the days of this week are: with the exercises and sets they did.
    const days = (brief as { days: { day: string; sessions?: { modality: string; minutes: number; exercises?: { slug: string }[] }[] }[] }).days;
    expect(days[0]!.sessions).toEqual([{ modality: "strength", minutes: 65, exercises: expect.any(Array) }]);
    expect(days[0]!.sessions![0]!.exercises![0]).toMatchObject({ slug: expect.any(String) });
    expect(context.calls[0]!.body).not.toContain("PRIVATE REASON");
  });

  it("is the latest layout accepted for last week when a late duplicate was accepted beside it", async () => {
    const context = await setup();
    await lastWeek(context, "approved");
    const first = context.tables["coach_proposals"]![0]!;
    const items = (first["items"] as Record<string, unknown>[]).map((item) => ({ ...item, layout: { ...(item["layout"] as WeekLayout), days: { ...(item["layout"] as WeekLayout).days, Mon: [{ modality: "strength", title: "Strength", minutes: 30, intensity: "moderate" }] } } }));
    context.tables["coach_proposals"]!.push({ ...first, id: "late-duplicate", digest: "b".repeat(64), created_at: "2026-12-31T00:00:00.000Z", items });
    await weekLayoutRequest(context.deps);
    expect(context.briefOf().training.week["lastWeek"]).toMatchObject({ week: { strength: { layout: 30, did: expect.any(Number) } } });
  });

  it("warns of a hard run on Monday when last week's accepted layout ended on heavy leg work, and not when it did not", async () => {
    const squat = { kind: "movement", slug: "back-squat-high-bar", sets: 4, reps: 5, role: "main", load: "RIR 2" };
    const sunday = (parts: unknown[]) => ({
      layout: { weekStart: "2027-01-11", reasons: [], days: { Mon: [], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [{ modality: "strength", title: "Legs", minutes: 60, intensity: "moderate", parts }] } },
      basis: "r0:2027-01-11", warnings: [], costUsd: 0,
    });
    const warned = async (parts: unknown[]) => {
      const context = await setup({ reply: async () => result(answer({ Mon: [{ ...session("run", 45), intensity: "hard" }], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [] })) });
      const { proposalId } = await context.replies.keepWeek(sunday(parts) as Parameters<typeof context.replies.keepWeek>[0]);
      await context.replies.decide(proposalId, "approved");
      expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
      return (proposals(context.tables).at(-1)!["items"] as { warnings: string[] }[])[0]!.warnings.some((line) => /Sunday's heavy leg work, which closed last week, is the day before Monday's hard run/.test(line));
    };
    expect(await warned([squat])).toBe(true);
    expect(await warned([{ ...squat, slug: "bench-press-flat" }])).toBe(false);
  });

  it("is nothing when the layout for last week was not accepted", async () => {
    for (const status of ["rejected", "pending"] as const) {
      const context = await setup();
      await lastWeek(context, status);
      await weekLayoutRequest(context.deps);
      expect(context.briefOf().training.week, status).not.toHaveProperty("lastWeek");
    }
    const none = await setup();
    await weekLayoutRequest(none.deps);
    expect(none.briefOf().training.week).not.toHaveProperty("lastWeek");
  });

  it("is what the athlete wrote since the coach's notes, and the layout is made without it when it cannot be read", async () => {
    const context = await setup();
    await context.replies.keep({ text: "ZZ away on Thursday", noteId: null, questionId: null, quote: null, costUsd: 0, reading: "nothing", lines: [] });
    await weekLayoutRequest(context.deps);
    expect(JSON.stringify(context.briefOf().training.week["conversation"])).toContain("ZZ away on Thursday");

    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const unread = await setup();
    const broken = { ...unread.deps, replies: { ...unread.replies, replies: async () => { throw new Error("database is down"); } } };
    expect(await weekLayoutRequest(broken)).toEqual({ status: 200, body: { kind: "made" } });
    expect(unread.briefOf().training.week).not.toHaveProperty("conversation");
  });
});

describe("what each session of the layout is", () => {
  const move = (slug: string, load: string, over: Record<string, unknown> = {}) => ({ kind: "movement", slug, role: "accessory", sets: 4, reps: "5", load, restSeconds: 150, ...over });
  const strength = (parts: unknown[]) => ({ modality: "strength", title: "Strength session", minutes: 60, intensity: "moderate", parts });
  const logged = (slug: string, kg: number, kind = "main") => Array.from({ length: 3 }, () => ({ session_id: "late", movement: { slug }, weight_kg: kg, reps: 5, set_kind: kind, skipped: false }));
  // A session two days before the day asked, after the synthetic athlete's last bench session, with one lift they have no catalog entry for and one they only warmed up with.
  const exported = {
    ...raw,
    sessions: [...(raw["sessions"] as unknown[]), { id: "late", performed_at: "2027-01-15T10:00:00Z", completed_at: "2027-01-15T11:00:00Z", deleted_at: null }],
    set_logs: [...(raw["set_logs"] as unknown[]), ...logged("bench-press-flat", 82.5), ...logged("made-up-lift", 50), ...logged("back-squat-high-bar", 140, "warmup")],
  };
  const week = (parts: unknown[]) => answer({ Mon: [strength(parts)] });
  const usual = [move("bench-press-flat", "82.5 kg", { role: "main" }), move("leg-press-45", "RIR 2", { reps: "10", restSeconds: 120 }), move("pull-up-overhand", "RIR 2", { reps: "8", restSeconds: 120 })];
  const itemOf = (tables: Record<string, Record<string, unknown>[]>) => (proposals(tables)[0]!["items"] as { layout: WeekLayout; warnings: string[]; lastDone: Record<string, unknown>; detail: boolean }[])[0]!;

  it("gives the coach the catalog, and what their record shows they last did of the movements in it and of no other: the latest session's top sets, the window's heaviest, no warm-up", async () => {
    const context = await setup({ export: exported });
    await weekLayoutRequest(context.deps);
    const body = JSON.parse(context.calls[0]!.body) as { catalog: string[]; brief: { training: { week: { lastDone: Record<string, unknown> } } } };
    expect(body.catalog).toEqual(catalogLines(seedCatalog()));
    const done = body.brief.training.week.lastDone;
    expect(done["bench-press-flat"]).toEqual({ on: "2027-01-15", sets: 3, reps: 5, topKg: 82.5, heaviestKg: 87.5 });
    expect(done["leg-press-45"]).toMatchObject({ topKg: 140 });
    for (const absent of ["made-up-lift", "back-squat-high-bar"]) expect(done).not.toHaveProperty(absent);
    expect(Object.keys(done).length).toBeLessThanOrEqual(40);
    expect(context.calls[0]!.system).toContain("lastDone");
  });

  it("keeps with the layout that it says what each session is, and the record of the movements the layout uses, as the coach was given it, and no more", async () => {
    const context = await setup({ export: exported, reply: async () => result(week(usual)) });
    expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
    const item = itemOf(context.tables);
    expect(item.detail).toBe(true);
    expect(Object.keys(item.lastDone).sort()).toEqual(["bench-press-flat", "leg-press-45"]);
    expect(item.lastDone["bench-press-flat"]).toMatchObject({ on: "2027-01-15", topKg: 82.5 });
    expect(item.layout.days.Mon[0]).toMatchObject({ parts: [expect.objectContaining({ slug: "bench-press-flat", load: "75 kg" }), expect.anything(), expect.anything()] });
    expect(await context.replies.weekProposals("1970-01-01T00:00:00Z", 5)).toEqual([expect.objectContaining({ detail: true, lastDone: item.lastDone })]);
  });

  it("fills an omitted load from a saved 1RM even with no working-set history", async () => {
    const loading = async (oneRmKg: number | null) => {
      const context = await setup({
        export: { ...exported, training_maxes: [{ movement: { slug: "ohp-seated" }, one_rm_kg: oneRmKg, tm_percent: 80 }] },
        reply: async () => result(week([move("ohp-seated", "50 kg", { role: "main", sets: 3, ...(oneRmKg ? { load: undefined } : {}) }), ...usual.slice(1)])),
      });
      expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
      const item = itemOf(context.tables);
      return { item, load: item.layout.days.Mon[0]?.parts?.[0], brief: context.briefOf().training.week };
    };
    const anchored = await loading(90);
    expect(anchored.brief["strengthLoading"]).toMatchObject({ percent: 75, targets: { "ohp-seated": { kg: 67.5 } } });
    expect(anchored.load).toMatchObject({ load: "67.5 kg", sets: 3, reps: "5" });
    expect(anchored.item.warnings).not.toContainEqual(expect.stringMatching(/67\.5 kg is my guess/));
    const written = weekToRows(anchored.item.layout, { today: WEEK, catalog: seedCatalog(), weekIndex: 0 });
    const sets = written.rows.find((row) => row.date === WEEK)?.prescription.items.filter((item) => item.kind === "main");
    expect(sets?.map((item) => item.targetWeightKg)).toEqual([67.5, 67.5, 67.5]);
    const unanchored = await loading(null);
    expect(unanchored.load).toMatchObject({ load: "50 kg" });
    expect(unanchored.item.warnings).toContainEqual(expect.stringMatching(/50 kg is my guess/));
  });

  it("keeps explicit lighter loads and effort prescriptions regardless of where the coach explained them", async () => {
    const maxes = [{ movement: { slug: "ohp-seated" }, one_rm_kg: 90, tm_percent: 80 }, { movement: { slug: "bench-press-flat" }, one_rm_kg: 100, tm_percent: 80 }];
    const loading = async (slug: string, load: string | undefined, notes?: string) => {
      const reply = async () => result(week([move(slug, "", { role: "main", sets: 3, load, ...(notes ? { notes } : {}) }), ...usual.filter((entry) => entry.slug !== slug && entry.slug !== "bench-press-flat").slice(0, 2)]));
      const context = await setup({ export: { ...exported, training_maxes: maxes }, reply });
      expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
      return itemOf(context.tables).layout.days.Mon[0]?.parts?.[0];
    };
    for (const [slug, oneRm, kg] of [["ohp-seated", 90, 67.5], ["bench-press-flat", 100, 75]] as const) {
      const basis = `75% of your saved ${oneRm} kg 1RM.`;
      expect(await loading(slug, undefined), slug).toMatchObject({ load: `${kg} kg`, notes: basis });
      expect(await loading(slug, "50 kg"), slug).toMatchObject({ load: "50 kg" });
      expect(await loading(slug, "RIR 3"), slug).toMatchObject({ load: "RIR 3" });
      expect(await loading(slug, "RIR 3", "Use a lighter triple."), slug).toMatchObject({ load: "RIR 3", notes: "Use a lighter triple." });
      // A lower weight with its reason is the coach's and stays.
      expect(await loading(slug, "60 kg", "Your last sets were close to a max."), slug).toMatchObject({ load: "60 kg", notes: "Your last sets were close to a max." });
    }
  });

  it("returns incompatible rep ranges for correction instead of previewing them at the working weight", async () => {
    let attempts = 0;
    const context = await setup({
      export: { ...exported, training_maxes: [{ movement: { slug: "bench-press-flat" }, one_rm_kg: 100 }] },
      reply: async () => result(week([move("bench-press-flat", "", { role: "main", reps: "6-8", load: attempts++ ? "55 kg" : undefined })])),
    });
    expect(await weekLayoutRequest(context.deps)).toMatchObject({ body: { kind: "made" } });
    expect(context.calls).toHaveLength(2);
    const plan = itemOf(context.tables).layout;
    expect(plan.days.Mon[0]?.parts?.[0]).toMatchObject({ load: "55 kg", reps: "6-8" });
    expect(weekToRows(plan, { today: WEEK, catalog: seedCatalog(), weekIndex: 0 }).rows[0]?.prescription.items[0]).toMatchObject({ targetWeightKg: 55 });
  });

  it("refuses missing detail, but preserves the complete draft for a movement the Coach couldn't resolve", async () => {
    const refusals: [string, string][] = [
      ["no exercises", answer({ Mon: [{ modality: "strength", title: "Strength session", minutes: 60, intensity: "moderate" }] })],
      ["no steps", answer({ Tue: [{ modality: "swim", title: "Swim", minutes: 40, intensity: "easy" }] })],
    ];
    for (const [what, text] of refusals) {
      const context = await setup({ export: exported, reply: async () => result(text, 0.09) });
      expect(await weekLayoutRequest(context.deps), what).toEqual({ status: 200, body: { kind: "refused" } });
      expect(proposals(context.tables), what).toHaveLength(0);
      expect(spent(context.tables), what).toEqual([{ costUsd: 0.18, for: "week" }]);
    }
    const missing = await setup({ export: exported, reply: async () => result(week([...usual, move("made-up-lift", "RIR 2")]), 0.09) });
    expect((await weekLayoutRequest(missing.deps)).body.kind).toBe("made");
    expect(itemOf(missing.tables).layout.movementReview).toEqual([{ slug: "made-up-lift" }]);
    expect(itemOf(missing.tables).layout.days.Mon[0]?.parts).toHaveLength(usual.length + 1);
    expect(spent(missing.tables)).toEqual([{ costUsd: 0.18, for: "week" }]);
    const whole = await setup({ export: exported, reply: async () => result(week(usual)) });
    expect(await weekLayoutRequest(whole.deps)).toEqual({ status: 200, body: { kind: "made" } });
  });

  it("refuses an exercise that matches something the athlete said they cannot do (DC-K4), and makes the same layout when they said nothing", async () => {
    const squat = week([...usual, move("back-squat-high-bar", "RIR 2")]);
    const told = await setup({ export: exported, intake: { ...intake, avoid: [{ label: "zebra-ankle-tendon", patterns: ["squat"], provenance: "reported" }] }, reply: async () => result(squat) });
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await weekLayoutRequest(told.deps)).toEqual({ status: 200, body: { kind: "refused" } });
    // The record of the refusal names the day and the movement and none of the athlete's own words for what they cannot do.
    const record = logged.mock.calls.map((call) => String(call[0])).join("\n");
    logged.mockRestore();
    expect(record).toContain("coach_week_refused");
    expect(record).toContain("back-squat-high-bar");
    expect(record).not.toContain("zebra");
    expect(proposals(told.tables)).toHaveLength(0);
    const untold = await setup({ export: exported, reply: async () => result(squat) });
    expect(await weekLayoutRequest(untold.deps)).toEqual({ status: 200, body: { kind: "made" } });
  });

  describe("a lift whose sets have been falling", () => {
    // Eight weekly sessions of an overhead press that comes down from 60 to 45 kg, against a max of 75 kg held in the app.
    const sessionDays = ["2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28", "2027-01-04", "2027-01-11"];
    const falling = {
      ...exported,
      sessions: [...(exported["sessions"] as unknown[]), ...sessionDays.map((day, index) => ({ id: `ohp-${index}`, performed_at: `${day}T10:00:00Z`, completed_at: `${day}T11:00:00Z`, deleted_at: null }))],
      set_logs: [
        ...(exported["set_logs"] as unknown[]),
        ...[60, 60, 60, 57.5, 52.5, 50, 47.5, 45].flatMap((kg, index) => Array.from({ length: 3 }, () => ({ session_id: `ohp-${index}`, movement: { slug: "ohp-seated" }, weight_kg: kg, reps: 5, set_kind: "main", skipped: false, prescribed: { percentTm: (kg / 75) * 100, basis: "TM" } }))),
      ],
      training_maxes: [...((raw["training_maxes"] as unknown[] | undefined) ?? []), { movement: { slug: "ohp-seated" }, one_rm_kg: 75, tm_percent: 100, source: "tested", updated_at: "2026-11-01T00:00:00Z" }],
    };
    const press = (load: string, notes?: string) => week([move("ohp-seated", load, { role: "main", notes }), move("pull-up-overhand", "RIR 2", { reps: "8", restSeconds: 120 })]);
    const stepsOf = (tables: Record<string, Record<string, unknown>[]>) => itemOf(tables).warnings.filter((line) => line.includes("50") && /dropping/.test(line));

    it("gives the coach how each main lift is moving and the weeks the plan has after this one", async () => {
      const context = await setup({ export: falling, reply: async () => result(press("45 kg")) });
      await weekLayoutRequest(context.deps);
      const week = context.briefOf().training.week as unknown as { progress: { lifts: { lift: string; reading: string; activeWeeks: number }[] }; ahead: { weekStart: string }[] };
      expect(week.progress.lifts).toEqual([expect.objectContaining({ lift: "ohp-seated", reading: "falling", activeWeeks: 8 })]);
      expect(week.ahead.map((entry) => entry.weekStart)).toEqual(["2027-01-25", "2027-02-01", "2027-02-08"]);
      expect(context.briefOf().garmin?.progress).toEqual({
        athleteProfile: expect.objectContaining({ lifts: [expect.objectContaining({ lift: "ohp-seated", reading: "falling", through: "2027-01-11" })] }),
        exposure: expect.objectContaining({ weeks: expect.arrayContaining([expect.objectContaining({ weekStart: "2027-01-11", workingSets: 24 })]) }),
      });
    });

    it("warns of a main lift taken above what it was last taken to while its sets have been falling, and not of one that holds: varying only the load", async () => {
      // The last three weeks it was done in were 50, 47.5 and 45 kg.
      const held = await setup({ export: falling, reply: async () => result(press("50 kg", "Hold while your press is dropping.")) });
      expect(await weekLayoutRequest(held.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(stepsOf(held.tables)).toEqual([]);
      expect(itemOf(held.tables).layout.days.Mon[0]?.parts?.[0]).toMatchObject({ load: "50 kg" });
      const over = await setup({ export: falling, reply: async () => result(press("57.5 kg")) });
      expect(await weekLayoutRequest(over.deps)).toEqual({ status: 200, body: { kind: "made" } });
      expect(stepsOf(over.tables)).toEqual([expect.stringMatching(/57\.5.*50/)]);
    });

    it("shows the coach's reason for taking it above beside the warning", async () => {
      const reply = JSON.stringify({ ...(JSON.parse(press("52.5 kg")) as object), reasons: [], departures: [{ guideline: "falling-lift", why: "The last session was cut short." }] });
      const context = await setup({ export: falling, reply: async () => result(reply) });
      await weekLayoutRequest(context.deps);
      expect(stepsOf(context.tables)).toEqual([expect.stringContaining("The last session was cut short.")]);
    });
  });

  it("warns, and does not refuse, of a load in kilograms the record does not back, and keeps the warning with the layout", async () => {
    const heavy = week([move("bench-press-flat", "180 kg", { role: "main" }), move("pull-up-overhand", "10 kg", { reps: "8" }), move("leg-press-45", "RIR 2", { reps: "10", restSeconds: 120 })]);
    const context = await setup({ export: { ...exported, training_maxes: [] }, reply: async () => result(heavy) });
    expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
    const warnings = itemOf(context.tables).warnings;
    expect(warnings.filter((line) => line.includes("kg"))).toEqual([
      expect.stringMatching(/180.*10 weeks.*87\.5/),
      expect.stringMatching(/10 weeks.*10 kg/),
    ]);
  });

  it("leaves a session someone else sets with no detail, whatever the coach wrote for it", async () => {
    const elsewhere = { ...intake, runSchedule: { source: "the club", days: ["Wed", "Fri"], provenance: "reported" } };
    const held = answer({ Wed: [{ ...session("run", 45), held: true }], Fri: [{ ...session("run", 45, "hard"), held: true }] });
    const context = await setup({ intake: elsewhere, reply: async () => result(held) });
    expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
    const { layout } = itemOf(context.tables);
    expect(layout.days.Wed).toEqual([{ modality: "run", title: "run session", minutes: 45, intensity: "moderate", held: true }]);
    expect(layout.days.Mon[0]).toHaveProperty("parts");
  });

  it("is refused here, and counted, when the answer is too long to keep", async () => {
    const lifting = (index: number) => ({ modality: "strength", title: `Strength ${index}`, minutes: 60, intensity: "easy", parts: Array.from({ length: 14 }, () => move("bench-press-flat", "RIR 2", { notes: "x".repeat(200) })) });
    const long = [lifting(0), lifting(1)];
    const context = await setup({ reply: async () => result(answer({ Mon: long, Tue: long, Wed: long, Thu: long, Fri: long, Sat: long }), 0.07) });
    expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "refused" } });
    expect(context.calls[1]?.task).toContain("too long to keep");
    expect(spent(context.tables)).toEqual([{ costUsd: 0.14, for: "week" }]);
  });
});

describe("the block a week is one of", () => {
  type Item = { layout: WeekLayout; warnings: string[]; block?: { weeks: { weekStart: string; kind: string }[]; levers: { modality: string; lever: string }[]; lifts: string[] } };
  const itemOf = (tables: Record<string, Record<string, unknown>[]>, at = 0) => (proposals(tables)[at]!["items"] as Item[])[0]!;
  const season = headOf(roadmap.roadmap).skeleton.weeks.map(({ weekStart, kind }) => ({ weekStart, kind }));
  const available = blockWeeksOf(season, WEEK);
  const weeks = available.slice(0, blockLength(available));
  const withBlock = (block: unknown, over: Record<string, unknown[]> = {}) => JSON.stringify({ days: days(over), reasons: ["Two runs, one of them hard."], block });
  const levers = { levers: [{ modality: "strength", lever: "Top sets of the bench rise." }, { modality: "run", lever: "The long run grows by a few minutes." }, { modality: "hyrox", lever: "Not a session of this week." }] };
  /** A block the athlete accepted with the layout of the week before, which has this plan's weeks in it. */
  const accepted = async (context: Awaited<ReturnType<typeof setup>>, block: Block, status: "approved" | "rejected" | null = "approved") => {
    await context.replies.keepWeek({ layout: validLayout("2027-01-11"), basis: "earlier", warnings: [], detail: true, block, costUsd: 0 });
    const row = proposals(context.tables).at(-1)!;
    if (status) await context.replies.decide(String(row["id"]), status);
  };
  const under: Block = { weeks, levers: [{ modality: "strength", lever: "Top sets of the squat rise." }], lifts: ["back-squat-high-bar"] };

  it("reviews an accepted block through multiple rebases and gives its dated decision to the next layout without changing accepted weeks", async () => {
    const intent = { purpose: "Preserve pressing strength", stimulus: "Repeat bench sets", expectedResponse: "Repeat the same reps", criteria: "Reconsider the stimulus when reps fall" };
    const context = await setup({ reply: async () => result(withBlock({ ...levers, intent })) });
    expect((await weekLayoutRequest(context.deps)).body.kind).toBe("made");
    const id = String(proposals(context.tables)[0]!.id);
    await context.replies.decide(id, "approved");
    const original = structuredClone(itemOf(context.tables));
    expect(original.block).toMatchObject({ intent });
    let previous: BlockReview | undefined;
    for (const [i, week] of weeks.entries()) {
      const asOf = addDaysToYmd(week.weekStart, 6);
      const readExport = async () => ({ ok: true as const, payload: syntheticExport({ asOf, benchPbOn: weeks.at(-1)!.weekStart }) });
      const records: BlockRecord[] = [];
      const conversations: { blockReview?: BlockReview }[] = [];
      const outcome = await writeNoteRequest({
        ...context.deps, readExport, proposing: { replies: context.replies, day: String },
        ask: async (_, call) => {
          const weekly = JSON.parse(call.prepared.body).brief.training.weekly;
          const record: BlockRecord = weekly.block;
          conversations.push(weekly.conversation ?? {});
          records.push(record);
          const refs = Object.keys(record.observations).filter((key) => record.observations[key]!.lift === "bench-press-flat");
          const fewer = record.observations[refs.at(-1)!]!.reps! < record.observations[refs[0]!]!.reps!;
          return result(JSON.stringify({ summary: "Bench work reviewed.", questions: [], blockReview: {
            assessment: fewer ? "Fewer reps with more weight." : "The reps held.", action: fewer ? "replace" : "continue",
            next: fewer ? "Return to lighter sets for comparison." : "Repeat the sets.", refs,
          } }));
        },
      });
      expect(outcome.body).toEqual({ kind: "written" });
      expect(records).toHaveLength(1);
      expect(conversations[0]?.blockReview).toEqual(previous);
      expect(records[0]).toMatchObject({ intent, complete: i === weeks.length - 1, from: WEEK, through: asOf });
      expect(records[0]!.weeks.map((row) => row.weekStart)).toEqual(weeks.slice(0, i + 1).map((row) => row.weekStart));
      const review = (await context.store.notes(1))[0]!.note.blockReview!;
      previous = review;
      expect(review.action).toBe(i === weeks.length - 1 ? "replace" : "continue");
      expect(review.evidence.map((row) => row.date)).toEqual(weeks.slice(0, i + 1).map((row) => row.weekStart));
      if (review.complete) expect(review.evidence.at(-1)).toMatchObject({ kg: 95, reps: 3, basis: "measured" });
      expect((await weekLayoutRequest({ ...context.deps, readExport, scheduled: true })).body.kind).toBe("made");
      const next = context.briefOf(i + 1).training.week;
      expect(next.conversation).toMatchObject({ blockReview: review });
      if (!review.complete) {
        expect(next.block).toMatchObject({ intent, week: i + 2 });
        await context.replies.decide(String(proposals(context.tables).at(-1)!.id), "approved");
      } else expect(next).not.toHaveProperty("block");
    }
    expect(itemOf(context.tables)).toEqual(original);
  });

  it("has weeks the season gives it, to begin with: the season goes on for more than a week from the one laid out", () => {
    expect(weeks.length).toBeGreaterThanOrEqual(2);
  });

  it("asks the coach, with no block under way, what rises across the weeks the block begins with, and keeps the block with the week: the season's weeks, the levers of the kinds it sets, and the lifts of the layout", async () => {
    const context = await setup({ reply: async () => result(withBlock(levers)) });
    expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
    const week = context.briefOf().training.week;
    expect(week["newBlock"]).toEqual({ weeks: available.map((entry) => entry.kind) });
    expect(week).not.toHaveProperty("block");
    expect(itemOf(context.tables).block).toEqual({ weeks, levers: [{ modality: "strength", lever: "Top sets of the bench rise." }, { modality: "run", lever: "The long run grows by a few minutes." }], lifts: ["bench-press-flat"] });
  });

  it("DC-K4: preserves the Coach's chosen horizon in the pending proposal, not model-supplied dates", async () => {
    const context = await setup({ reply: async () => result(withBlock({ ...levers, weekCount: 7, weeks: [] })) });
    expect((await weekLayoutRequest(context.deps)).body.kind).toBe("made");
    expect(available.length).toBeGreaterThanOrEqual(7);
    expect(itemOf(context.tables).block?.weeks).toEqual(available.slice(0, 7));
  });

  it("keeps the week without levers when the coach wrote none it could read, and never refuses it for them", async () => {
    for (const block of [undefined, "words", { levers: "no" }, { levers: [{ modality: "hyrox", lever: "Nothing of this week." }] }]) {
      const context = await setup({ reply: async () => result(withBlock(block)) });
      expect(await weekLayoutRequest(context.deps), JSON.stringify(block)).toEqual({ status: 200, body: { kind: "made" } });
      expect(itemOf(context.tables).block, JSON.stringify(block)).toEqual({ weeks, levers: [], lifts: ["bench-press-flat"] });
    }
  });

  it("gives the coach the block under way, which the athlete accepted with an earlier week of it, and asks for none: the block stays what it was, and a main lift outside it is warned of", async () => {
    const context = await setup({ reply: async () => result(withBlock(levers)) });
    await accepted(context, under);
    const before = proposals(context.tables).length;
    expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
    expect(proposals(context.tables)).toHaveLength(before + 1);
    const week = context.briefOf().training.week;
    expect(week["block"]).toEqual({ week: 1, of: weeks.length, kind: weeks[0]!.kind, next: weeks[1]!.kind, levers: under.levers, lifts: under.lifts });
    expect(week).not.toHaveProperty("newBlock");
    const item = itemOf(context.tables, before);
    expect(item.block).toEqual(under);
    const outside = item.warnings.filter((line) => line.includes("Bench Press (flat)") && line.includes("Back Squat (high-bar)"));
    expect(outside).toHaveLength(1);
  });

  it("uses the second strength-wave load when the roadmap has dropped the accepted block's first week", async () => {
    const context = await setup({ reply: async () => result(answer({ Mon: [{ ...session("strength", 60), parts: [{ kind: "movement", slug: "bench-press-flat", sets: 4, reps: 3, role: "main" }] }] })) });
    const block: Block = { ...under, weeks: [{ weekStart: "2027-01-11", kind: "build" }, ...weeks.slice(0, -1)] };
    expect(season.some((entry) => entry.weekStart === "2027-01-11")).toBe(false);
    await accepted(context, block);
    expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
    expect(context.briefOf().training.week["block"]).toMatchObject({ week: 2 });
    expect(itemOf(context.tables, 1).layout.days.Mon[0]?.parts?.[0]).toMatchObject({ load: "80 kg" });
  });

  it("does not take a block for the athlete's until they accepted its week, or when the season is no longer the one it was written for", async () => {
    for (const status of ["rejected", null] as const) {
      const context = await setup();
      await accepted(context, under, status);
      await weekLayoutRequest(context.deps);
      expect(context.briefOf().training.week, String(status)).not.toHaveProperty("block");
      expect(context.briefOf().training.week["newBlock"]).toEqual({ weeks: available.map((entry) => entry.kind) });
    }
    const changed = await setup();
    await accepted(changed, { ...under, weeks: under.weeks.map((entry, index) => (index === 0 ? { ...entry, kind: entry.kind === "build" ? "deload" : "build" } : entry)) });
    await weekLayoutRequest(changed.deps);
    expect(changed.briefOf().training.week).not.toHaveProperty("block");
  });

  it("asks for no block when the season has no more of it than the week itself, and keeps none", async () => {
    const context = await setup();
    const cut = structuredClone(roadmap);
    const last = cut.roadmap.revisions.at(-1)!;
    last.skeleton.weeks = last.skeleton.weeks.slice(0, 1);
    await context.store.saveState({ intake, roadmap: cut, shared: true });
    expect(await weekLayoutRequest(context.deps)).toEqual({ status: 200, body: { kind: "made" } });
    expect(context.briefOf().training.week).not.toHaveProperty("newBlock");
    expect(itemOf(context.tables)).not.toHaveProperty("block");
  });
});

