import { afterEach, describe, expect, it, vi } from "vitest";
import { headOf, patchRoadmap, phasesFrom } from "./accepted-roadmap";
import { applyRequest, tellRequest } from "./reply-request";
import { weekLayoutBrief } from "./week-layout";
import { decisionsFor, sessionCheck } from "./coach-decisions";
import { seasonSummary } from "./proposal-summary";
import { blockWeeksOf } from "./block";
import type { BlockRecord } from "./block-review";
import { athleteSkeleton, roadmapChangeOf } from "./athlete-skeleton";
import type { CoachRunView, CoachState } from "./coach-state";
import { coachStore, type CoachStore } from "./coach-store";
import { CoachProviderError } from "./provider";
import { ATHLETE_WORDS } from "./conversation";
import { applyTell } from "./tell";
import { fakeClient } from "./fake-client";
import { intake, raw, roadmap } from "./reply-fixtures";
import { replyStore } from "./reply-store";
import { ROADMAP_SYSTEM } from "./roadmap-ask";
import { REVISION_READER_SYSTEM } from "./revision-reader";
import { syntheticExport } from "./synthetic-athlete";
import type { WeekLayout } from "./week-layout";
import { conversationFor, describeOutcome, MIN_PROPOSAL_MS, REQUEST_BUDGET_MS, writeNoteRequest, type NoteRequestDeps } from "./write-note-request";

const env = { COACH_AZURE_BASE_URL: "https://example.openai.azure.com/openai/v1", COACH_AZURE_API_KEY: "secret-key" };
const state = (over: Partial<CoachState> = {}): CoachState => ({ intake: {}, roadmap: null, shared: true, ...over });
const storeOf = (kept: CoachState | null) => ({ state: vi.fn(async () => kept) }) as unknown as CoachStore;

describe("writing a note on request", () => {
  it("keeps a retryable failure without calling the model when setup used the route budget", async () => {
    const { client } = fakeClient();
    const store = coachStore(client, "user-a");
    await store.saveState({ intake, roadmap, shared: true });
    const ask = vi.fn();
    const readExport = async () => ({ ok: true as const, payload: syntheticExport({ asOf: "2027-01-24" }) });
    expect((await writeNoteRequest({ store, readExport, env, ask, deadline: Date.now() - 1 })).body).toEqual({ kind: "failed", code: "timeout" });
    expect(ask).not.toHaveBeenCalled();
    expect(await store.latest()).toMatchObject({ status: "failed", error: "timeout", costUsd: 0 });
  });

  it("does not sync or ask again after the closing note is kept", async () => {
    const store = coachStore(fakeClient().client, "user-a");
    await store.saveState({ intake, roadmap, shared: true });
    const readExport = vi.fn(async () => ({ ok: true as const, payload: syntheticExport({ asOf: "2027-06-06" }) }));
    const ask = vi.fn<NonNullable<NoteRequestDeps["ask"]>>(async (_config, call) => ({ text: JSON.stringify({ summary: "Review.", questions: [], suggestion: null, change: "Start over." }), costUsd: 0, inputTokens: 1, outputTokens: 1, requestId: null, manifest: call.prepared.manifest }));
    const deps = { store, readExport, env, ask };
    expect((await writeNoteRequest(deps)).body).toMatchObject({ kind: "written" });
    expect((await writeNoteRequest(deps)).body).toEqual({ kind: "nothing_new" });
    expect(ask).toHaveBeenCalledTimes(1);
    expect(readExport).toHaveBeenCalledTimes(1);
  });
  it("says there is no coach, and reads and asks nothing, when the athlete has none", async () => {
    const readExport = vi.fn();
    const ask = vi.fn();
    expect(await writeNoteRequest({ store: storeOf(null), readExport, env, ask })).toEqual({ status: 404, body: { kind: "no_coach" } });
    expect(readExport).not.toHaveBeenCalled();
    expect(ask).not.toHaveBeenCalled();
  });

  it("reads and asks nothing until the athlete has chosen to share", async () => {
    const readExport = vi.fn();
    const ask = vi.fn();
    expect(await writeNoteRequest({ store: storeOf(state({ shared: false })), readExport, env, ask })).toEqual({ status: 200, body: { kind: "stopped", reason: "not_shared" } });
    expect(readExport).not.toHaveBeenCalled();
    expect(ask).not.toHaveBeenCalled();
  });

  it("says the model is not set up before it reads anything, and names no variable or value", async () => {
    const readExport = vi.fn();
    const result = await writeNoteRequest({ store: storeOf(state()), readExport, env: { COACH_AZURE_API_KEY: "secret-key" } });
    expect(result).toEqual({ status: 503, body: { kind: "not_set_up" } });
    expect(JSON.stringify(result)).not.toMatch(/COACH_|secret-key/);
    expect(readExport).not.toHaveBeenCalled();
  });

  it("says the export could not be read, and asks nothing", async () => {
    const ask = vi.fn();
    const result = await writeNoteRequest({ store: storeOf(state()), readExport: async () => ({ ok: false }), env, ask });
    expect(result).toEqual({ status: 503, body: { kind: "failed", code: "export" } });
    expect(ask).not.toHaveBeenCalled();
  });

  it("says which day a note can be written when no week of the plan is over, asks nothing and keeps nothing", async () => {
    const fake = fakeClient();
    const store = coachStore(fake.client, "user-a");
    await store.saveState({ intake, roadmap, shared: true });
    const ask = vi.fn();
    const deps = { store, readExport: async () => ({ ok: true as const, payload: raw }), env, ask, weekday: (ymd: string) => `day ${ymd}` };
    // The plan starts on Monday the 18th and the export is of Sunday the 17th: its first week is over on the 24th.
    expect(await writeNoteRequest(deps)).toEqual({ status: 200, body: { kind: "nothing_new", readyOn: "day 2027-01-24" } });
    expect(ask).not.toHaveBeenCalled();
    expect(fake.tables["coach_runs"] ?? []).toHaveLength(0);
    // Without a way to say the day, it says only that there is nothing new.
    expect(await writeNoteRequest({ ...deps, weekday: undefined })).toEqual({ status: 200, body: { kind: "nothing_new" } });
  });
});

describe("bringing the data up to date before a note is written", () => {
  // The plan starts on Monday 18 January: its first week is over on the 24th, and on the 17th no week is.
  const OVER = syntheticExport({ asOf: "2027-01-24" });
  const NOT_OVER = raw;
  const ready = () => state({ intake, roadmap });
  const kept = async () => {
    const fake = fakeClient();
    const store = coachStore(fake.client, "user-a");
    await store.saveState({ intake, roadmap, shared: true });
    return { store, tables: fake.tables };
  };
  const exportOf = (payload: Record<string, unknown>, order: string[] = []) => vi.fn(async () => { order.push("read"); return { ok: true as const, payload }; });

  it("is done when a week of the plan is over, before the note is written, and the export is read again after it", async () => {
    const order: string[] = [];
    const freshen = vi.fn(async () => { order.push("freshen"); return { ok: true as const }; });
    const ask = vi.fn(async () => { order.push("ask"); throw new Error("stop here"); });
    await writeNoteRequest({ store: (await kept()).store, readExport: exportOf(OVER, order), env, ask, freshen });
    expect(order).toEqual(["read", "freshen", "read", "ask"]);
  });

  it("is not done while no week of the plan is over, and the answer then does not depend on it", async () => {
    const freshen = vi.fn(async () => ({ ok: false as const, code: "rate_limited" }));
    const ask = vi.fn();
    const { store, tables } = await kept();
    const answered = await writeNoteRequest({ store, readExport: exportOf(NOT_OVER), env, ask, freshen });
    expect(answered.body).toEqual({ kind: "nothing_new" });
    expect(tables["coach_runs"] ?? []).toHaveLength(0);
    expect(freshen).not.toHaveBeenCalled();
    expect(ask).not.toHaveBeenCalled();
  });

  it("is not done for an athlete with no coach or who has not shared, or with no model, or when the export cannot be read", async () => {
    const freshen = vi.fn(async () => ({ ok: true as const }));
    const read = exportOf(OVER);
    for (const [kept, vars] of [[null, env], [state({ shared: false }), env], [ready(), { COACH_AZURE_API_KEY: "secret-key" }]] as const) {
      await writeNoteRequest({ store: storeOf(kept), readExport: read, env: vars, freshen });
    }
    expect(await writeNoteRequest({ store: storeOf(ready()), readExport: async () => ({ ok: false }), env, freshen })).toEqual({ status: 503, body: { kind: "failed", code: "export" } });
    expect(freshen).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
  });

  it("writes no note, and asks nothing, when the data could not be brought up to date and nothing of the watch is stored to write it from, and says why", async () => {
    const ask = vi.fn();
    const stale = async () => ({ ok: false as const, code: "rate_limited" });
    const read = exportOf(OVER);
    expect(await writeNoteRequest({ store: storeOf(ready()), readExport: read, env, ask, freshen: stale })).toEqual({ status: 200, body: { kind: "stopped", reason: "data_not_fresh", code: "rate_limited" } });
    const throwing = async () => { throw new Error("boom"); };
    expect(await writeNoteRequest({ store: storeOf(ready()), readExport: read, env, ask, freshen: throwing })).toEqual({ status: 200, body: { kind: "stopped", reason: "data_not_fresh", code: "error" } });
    expect(ask).not.toHaveBeenCalled();
  });

  it("writes the note from what is stored, with the day the watch's record ends, when the data could not be brought up to date and something is stored; the export is not read again", async () => {
    const stored = { ...OVER, garmin_activities: (OVER["garmin_activities"] as Record<string, unknown>[]).map((row) => ({ ...row, fetched_at: "2027-01-21T10:00:00Z" })) };
    const bodies: string[] = [];
    const ask = vi.fn<NonNullable<NoteRequestDeps["ask"]>>(async (_config, call) => { bodies.push(call.prepared.body); return { text: JSON.stringify({ summary: "Summary.", questions: [], suggestion: null, change: null }), inputTokens: 1, outputTokens: 1, costUsd: 0.1, requestId: null, manifest: {} as never }; });
    const read = exportOf(stored);
    const freshen = vi.fn(async () => ({ ok: false as const, code: "unavailable" }));
    const { store, tables } = await kept();
    expect(await writeNoteRequest({ store, readExport: read, env, ask, freshen })).toEqual({ status: 200, body: { kind: "written" } });
    expect(freshen).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledTimes(1);
    expect((JSON.parse(bodies[0]!) as { brief: { garmin: { endsOn: string } } }).brief.garmin.endsOn).toBe("2027-01-21");
    expect(tables["coach_runs"]).toHaveLength(1);
  });

  it("tells the coach when it last tried Garmin and why it could not, on the athlete's own clock, and not when the sync went through", async () => {
    const stored = { ...OVER, garmin_activities: (OVER["garmin_activities"] as Record<string, unknown>[]).map((row) => ({ ...row, fetched_at: "2027-01-21T10:00:00Z" })) };
    const bodies: string[] = [];
    const ask = vi.fn<NonNullable<NoteRequestDeps["ask"]>>(async (_config, call) => { bodies.push(call.prepared.body); return { text: JSON.stringify({ summary: "Summary.", questions: [], suggestion: null, change: null }), inputTokens: 1, outputTokens: 1, costUsd: 0.1, requestId: null, manifest: {} as never }; });
    const replies = replyStore(fakeClient().client, fakeClient().client, "user-a");
    const now = new Date("2027-01-24T21:40:00Z");
    const { store } = await kept();
    await writeNoteRequest({ store, readExport: exportOf(stored), env, ask, now, freshen: async () => ({ ok: false, code: "unavailable" }), proposing: { replies, day: (ymd) => ymd, timezone: "Europe/Helsinki" } });
    expect((JSON.parse(bodies[0]!) as { brief: { garmin: { lastTried: unknown } } }).brief.garmin.lastTried).toEqual({ on: "2027-01-24", time: "23:40", why: "Garmin couldn't be reached." });
    const ok = await kept();
    await writeNoteRequest({ store: ok.store, readExport: exportOf(OVER), env, ask, now, freshen: async () => ({ ok: true }) });
    expect((JSON.parse(bodies[1]!) as { brief: { garmin?: Record<string, unknown> } }).brief.garmin ?? {}).not.toHaveProperty("lastTried");
  });

  it("brings the data up to date for a plan an earlier note moved past the week in progress, and writes it from what is stored when it cannot", async () => {
    // A note written on Monday the 25th by the earlier rule moved the plan to the 1st of February, leaving the week of the 25th out of it.
    const asOf = "2027-01-25";
    const built = athleteSkeleton(syntheticExport({ asOf }), intake, { asOf, start: "2027-02-01" });
    const moved = patchRoadmap(roadmap.roadmap, roadmapChangeOf(built, headOf(roadmap.roadmap).id, asOf));
    if (!moved.committed) throw new Error(`refused: ${moved.reason}`);
    const fake = fakeClient();
    const store = coachStore(fake.client, "user-a");
    await store.saveState({ intake, roadmap: { ...roadmap, roadmap: moved.roadmap }, shared: true });
    const week = syntheticExport({ asOf });
    const stored = { ...week, garmin_activities: (week["garmin_activities"] as Record<string, unknown>[]).map((row) => ({ ...row, fetched_at: "2027-01-23T10:00:00Z" })) };
    const bodies: string[] = [];
    const ask = vi.fn<NonNullable<NoteRequestDeps["ask"]>>(async (_config, call) => { bodies.push(call.prepared.body); return { text: JSON.stringify({ summary: "Summary.", questions: [], suggestion: null, change: null }), inputTokens: 1, outputTokens: 1, costUsd: 0.1, requestId: null, manifest: {} as never }; });
    const freshen = vi.fn(async () => ({ ok: false as const, code: "unavailable" }));
    expect(await writeNoteRequest({ store, readExport: exportOf(stored), env, ask, freshen })).toEqual({ status: 200, body: { kind: "written" } });
    expect(freshen).toHaveBeenCalledTimes(1);
    expect((JSON.parse(bodies[0]!) as { brief: { garmin: { endsOn: string } } }).brief.garmin.endsOn).toBe("2027-01-23");
    expect(headOf((await store.state())!.roadmap!.roadmap).facts.start).toBe("2027-01-25");
  });

  it("says the day the record ends in the athlete's own time zone", async () => {
    const stored = { ...OVER, garmin_activities: (OVER["garmin_activities"] as Record<string, unknown>[]).map((row) => ({ ...row, fetched_at: "2027-01-21T23:30:00Z" })) };
    const bodies: string[] = [];
    const ask = vi.fn<NonNullable<NoteRequestDeps["ask"]>>(async (_config, call) => { bodies.push(call.prepared.body); return { text: JSON.stringify({ summary: "Summary.", questions: [], suggestion: null, change: null }), inputTokens: 1, outputTokens: 1, costUsd: 0.1, requestId: null, manifest: {} as never }; });
    const replies = replyStore(fakeClient().client, fakeClient().client, "user-a");
    const { store } = await kept();
    await writeNoteRequest({ store, readExport: exportOf(stored), env, ask, freshen: async () => ({ ok: false, code: "unavailable" }), proposing: { replies, day: (ymd) => ymd, timezone: "Europe/Helsinki" } });
    expect((JSON.parse(bodies[0]!) as { brief: { garmin: { endsOn: string } } }).brief.garmin.endsOn).toBe("2027-01-22");
  });

  it("says the export could not be read when it cannot be read again after the sync", async () => {
    const reads = vi.fn<NoteRequestDeps["readExport"]>().mockResolvedValueOnce({ ok: true, payload: OVER }).mockResolvedValueOnce({ ok: false });
    const ask = vi.fn();
    expect(await writeNoteRequest({ store: storeOf(ready()), readExport: reads, env, ask, freshen: async () => ({ ok: true }) })).toEqual({ status: 503, body: { kind: "failed", code: "export" } });
    expect(ask).not.toHaveBeenCalled();
  });
});

describe("what the browser is told of a run", () => {
  const view: CoachRunView = { id: "r1", forDay: "2027-01-26", status: "done", note: null, costUsd: 0.05, error: null, createdAt: "2027-01-26T18:00:00Z" };
  const note = { asOf: "2027-01-26", roadmap: { from: "a", to: "b" }, lived: [], ahead: [], summary: "PRIVATE SUMMARY", questions: ["PRIVATE QUESTION"], suggestion: null, numbersNotGiven: [] };

  it("is what happened and, for a failure, its code", () => {
    expect(describeOutcome({ kind: "already", run: view })).toEqual({ kind: "already", status: "done" });
    expect(describeOutcome({ kind: "already", run: { ...view, status: "running" } })).toEqual({ kind: "already", status: "running" });
    expect(describeOutcome({ kind: "nothing_new" })).toEqual({ kind: "nothing_new" });
    expect(describeOutcome({ kind: "stopped", reason: "carry_forward", detail: ["a detail"] })).toEqual({ kind: "stopped", reason: "carry_forward" });
    expect(describeOutcome({ kind: "failed", code: "over_budget", costUsd: 0 })).toEqual({ kind: "failed", code: "over_budget" });
  });

  it("is never the note, which is read from where it is kept", () => {
    const body = describeOutcome({ kind: "written", id: "run-1", note, costUsd: 0.05 });
    expect(body).toEqual({ kind: "written" });
    expect(JSON.stringify(body)).not.toContain("PRIVATE");
  });
});

describe("what a note is given of the conversation so far", () => {
  const result = (text: string) => ({ text, inputTokens: 1, outputTokens: 1, costUsd: 0.05, requestId: null, manifest: {} as never });
  /** The words kept in the order they were kept, a second apart after the first note: rows written in the same millisecond have no order of their own. */
  const inOrder = (fake: ReturnType<typeof fakeClient>) => {
    const start = Date.now() + 60_000;
    fake.tables["coach_memory"]!.filter((row) => row["topic"] === "reply").forEach((row, index) => { row["recorded_at"] = new Date(start + index * 1000).toISOString(); });
  };
  const first = { summary: "FIRST SUMMARY about the knee.", questions: ["How is the knee?"], suggestion: "Cut the week to 190 minutes.", change: null };
  const second = { summary: "Second.", questions: [], suggestion: null, change: null };

  async function twoNotes(readReplies?: () => Promise<never>, timezone?: string, secondSummary = "Second.") {
    const fake = fakeClient();
    const store = coachStore(fake.client, "user-a");
    await store.saveState({ intake, roadmap, shared: true });
    const replies = replyStore(fake.client, fake.client, "user-a");
    const bodies: string[] = [];
    let answer: { summary: string; questions: string[]; suggestion: string | null; change: string | null } = first;
    const ask: NonNullable<NoteRequestDeps["ask"]> = async (_config, call) => { bodies.push(call.prepared.body); return result(JSON.stringify(answer)); };
    const proposing = { replies: readReplies ? { ...replies, replies: readReplies } : replies, day: (ymd: string) => ymd, ...(timezone ? { timezone } : {}) };
    const deps = (asOf: string): NoteRequestDeps => ({ store, readExport: async () => ({ ok: true as const, payload: syntheticExport({ asOf }) }), env, ask, proposing });
    await writeNoteRequest(deps("2027-01-24"));
    const noteId = String(fake.tables["coach_runs"]![0]!["id"]);
    const keep = (text: string, over: { questionId?: string | null } = {}) => replies.keep({ text, noteId, questionId: over.questionId ?? null, quote: null, costUsd: 0, reading: "nothing", lines: [] });
    answer = { ...second, summary: secondSummary };
    return { bodies, keep, next: () => writeNoteRequest(deps("2027-01-31")), fake, deps, tables: fake.tables, replies };
  }

  it("is given the note before it, the question asked and what was answered, and what was written since, each dated", async () => {
    const { bodies, keep, next } = await twoNotes();
    await keep("ZZ the knee is fine now", { questionId: "q0" });
    await keep("ZZ away on Thursday");
    expect(await next()).toMatchObject({ status: 200, body: { kind: "written" } });
    const body = JSON.parse(bodies[1]!) as { brief: { training: { weekly: { conversation: { yourEarlierNotes: { asked: { question: string; theyAnswered: { text: string }[] }[] }[]; theyWrote: { text: string }[] } } } } };
    const given = body.brief.training.weekly.conversation;
    expect(given.yourEarlierNotes).toHaveLength(1);
    expect(JSON.stringify(given)).not.toContain("FIRST SUMMARY");
    expect(given.yourEarlierNotes[0]!.asked).toEqual([{ question: "How is the knee?", theyAnswered: [{ on: expect.any(String), text: "ZZ the knee is fine now" }] }]);
    expect(given.theyWrote).toEqual([{ on: expect.any(String), text: "ZZ away on Thursday" }]);
    // The first note had nothing before it to carry on from.
    expect(bodies[0]).not.toContain("yourEarlierNotes");
  });

  it("keeps the athlete's clarification even after the question drops out of the note window", async () => {
    const { bodies, keep, next, fake } = await twoNotes();
    await keep("ZZ after the note");
    const anchor = Date.parse(String(fake.tables["coach_runs"]![0]!.created_at));
    for (const days of [35, 61, 84, 121]) {
      fake.tables["coach_memory"]!.push({ id: `old-${days}`, user_id: "user-a", kind: "statement", topic: "reply", source: "athlete", recorded_at: new Date(anchor - days * 86_400_000).toISOString(), data: { text: `ZZ update ${days}` } });
    }
    await next();
    expect(bodies[1]).toContain("ZZ after the note");
    expect(bodies[1]).toContain("ZZ update 35");
    expect(bodies[1]).toContain("ZZ update 61");
    expect(bodies[1]).toContain("ZZ update 84");
    expect(bodies[1]).not.toContain("ZZ update 121");
  });

  it("DC-K4: recalls an older relevant response across a busy chat, but not a withdrawn message or an expired absence", async () => {
    const { fake, replies, keep } = await twoNotes();
    const store = coachStore(fake.client, "user-a");
    const state = (await store.state())!;
    const older = await keep("Higher cadence made the last interval easier.");
    const withdrawn = await keep("Withdrawn cadence feedback.");
    await replies.keepUndone({ proposalId: "old", statementId: withdrawn.statementId, sessionId: null });
    for (let i = 0; i < ATHLETE_WORDS + 2; i++) await keep(`Other training ${i}`);
    const expired = await keep("Away from the gym.");
    fake.tables.coach_proposals!.push({ user_id: "user-a", basis: "test", id: "past", status: "approved", created_at: "2026-12-01T07:01:00Z",
      items: [{ statementId: expired.statementId, tells: [{ kind: "unavailable", from: "2026-12-01", until: "2026-12-07" }], preview: { title: "Trip" } }] });
    fake.tables.coach_memory!.find((row) => row.id === older.statementId)!.recorded_at = "2026-05-10T22:30:00Z";
    const recall = (query: string) => conversationFor(store, replies, "Europe/Helsinki", { state, query });
    const result = await recall("How was my cadence?");
    expect(result?.historicalStatements).toEqual([{ on: "2026-05-11", text: "Higher cadence made the last interval easier." }]);
    expect(JSON.stringify(result)).not.toMatch(/Withdrawn|Away from the gym/);
    expect(await recall("Which exercise?")).not.toHaveProperty("historicalStatements");
  });

  it("preserves the final correction through the outbound privacy scrubber", async () => {
    const { bodies, next, keep } = await twoNotes();
    await keep(`coach@example.org ${"x".repeat(1900)} Correction: not available on Saturday.`);
    await next();
    expect(bodies[1]).toContain("Correction: not available on Saturday.");
    expect(bodies[1]).not.toContain("coach@example.org");
  });

  it("is given what they wrote in the chat and not the lines a change made with a form leaves, which take no place among the words however many there are", async () => {
    const { bodies, keep, next, replies, fake } = await twoNotes();
    await keep("ZZ my knee has been sore since Monday");
    // More form lines than the words it is given, written after the remark: if they counted, the remark would be pushed out.
    for (let index = 0; index < ATHLETE_WORDS + 5; index++) {
      await replies.keep({ text: `ZZFORM line ${index}`, noteId: null, questionId: null, quote: null, costUsd: 0, reading: "nothing", lines: [], form: true });
    }
    inOrder(fake);
    await next();
    expect(bodies[1]).toContain("ZZ my knee has been sore since Monday");
    expect(bodies[1]).not.toContain("ZZFORM");
  });

  it("is given a remark from early in a busy stretch of writing, and drops the oldest words only once there are more than it is given", async () => {
    const written = async (since: number) => {
      const { bodies, keep, next, fake } = await twoNotes();
      await keep("ZZ first remark");
      for (let index = 0; index < since; index++) await keep(`ZZ later ${index}`);
      inOrder(fake);
      await next();
      return bodies[1]!;
    };
    // Forty messages since the remark is a stretch of busy writing, more than a week of it.
    expect(await written(40)).toContain("ZZ first remark");
    // Varying only how many follow it: past what the note is given the oldest is the one that goes.
    const over = await written(ATHLETE_WORDS + 3);
    expect(over).not.toContain("ZZ first remark");
    expect(over).toContain(`ZZ later ${ATHLETE_WORDS + 2}`);
  });

  it("dates what was written on the day it fell on in the athlete's timezone, and in UTC when the zone cannot be read", async () => {
    const dated = async (timezone: string | undefined) => {
      const { bodies, keep, next, fake } = await twoNotes(undefined, timezone);
      await keep("ZZ written late");
      const late = fake.tables["coach_memory"]!.find((row) => (row["data"] as { text?: string }).text === "ZZ written late")!;
      late["recorded_at"] = "2027-02-01T22:30:00.000Z";
      await next();
      return (JSON.parse(bodies[1]!) as { brief: { training: { weekly: { conversation: { theyWrote: { on: string }[] } } } } }).brief.training.weekly.conversation.theyWrote[0]!.on;
    };
    expect(await dated("Europe/Helsinki")).toBe("2027-02-02");
    expect(await dated("America/Los_Angeles")).toBe("2027-02-01");
    expect(await dated("Not/AZone")).toBe("2027-02-01");
    expect(await dated(undefined)).toBe("2027-02-01");
  });

  it("tells the coach the latest six changes the athlete answered, however many that could not be applied were dismissed since", async () => {
    const { bodies, tables, next } = await twoNotes();
    const row = (id: string, createdAt: string, blocked: string | null, suggestion: string) => ({ id, user_id: "user-a", digest: id, basis: "r:x", status: "rejected", created_at: createdAt, decided_at: createdAt, items: [{ kind: "season", noteId: "n", suggestion, because: {}, candidate: { id: "c", phases: [{ id: "p" }] }, preview: { title: "t", lines: [], blocked, ahead: null, fact: null } }] });
    tables["coach_proposals"]!.push(row("a1", "2027-01-01T00:00:00Z", null, "ZZ real answer."), ...Array.from({ length: 8 }, (_, index) => row(`b${index}`, `2027-01-1${index}T00:00:00Z`, "Too large.", `ZZ blocked ${index}`)));
    await next();
    expect(bodies[1]).toContain("ZZ real answer.");
    expect(bodies[1]).not.toContain("ZZ blocked");
  });

  it("still lists a figure the note repeats from the coach's own earlier advice as one the record did not give", async () => {
    const { next, fake } = await twoNotes(undefined, undefined, "Hold to 190 minutes.");
    await next();
    const notes = fake.tables["coach_runs"]!.map((run) => run["output"] as { summary: string; numbersNotGiven: string[] });
    expect(notes.find((note) => note.summary.startsWith("Hold to 190"))!.numbersNotGiven).toContain("190");
  });

  it("is given the efforts the athlete rated in the app, those put aside left out, and the note is written without them, and says so, when they cannot be read", async () => {
    const { bodies, next, replies, deps } = await twoNotes();
    await replies.keepEffort({ activityId: "1", rpe: 8, date: "2027-01-20", modality: "run", minutes: 50 });
    await replies.keepEffort({ activityId: "2", rpe: null, date: "2027-01-21", modality: "run", minutes: 50 });
    expect(await next()).toMatchObject({ status: 200, body: { kind: "written" } });
    const weekly = (JSON.parse(bodies[1]!) as { brief: { training: { weekly: { effortRatings: { basis: string; sessions: unknown[] } } } } }).brief.training.weekly;
    expect(weekly.effortRatings).toMatchObject({ basis: "stated", sessions: [{ date: "2027-01-20", modality: "run", minutes: 50, rpe: 8, source: "tapped" }] });
    expect(bodies[0]).not.toContain("effortRatings");

    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const down = deps("2027-02-07");
    expect(await writeNoteRequest({ ...down, proposing: { ...down.proposing!, replies: { ...replies, effortMarks: async () => { throw new Error("database down"); } } } })).toMatchObject({ status: 200, body: { kind: "written" } });
    expect(bodies[2]).not.toContain("effortRatings");
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("coach_efforts_unread"));
    warn.mockRestore();
  });

  it("writes the note without it, and says so, when it cannot be read", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { bodies, next } = await twoNotes(async () => { throw new Error("database down"); });
    expect(await next()).toMatchObject({ status: 200, body: { kind: "written" } });
    expect(bodies[1]).not.toContain("yourEarlierNotes");
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("coach_conversation_unread"));
    warn.mockRestore();
  });

  it("is not given to a request that cannot read the athlete's own conversation", async () => {
    const fake = fakeClient();
    const store = coachStore(fake.client, "user-a");
    await store.saveState({ intake, roadmap, shared: true });
    const bodies: string[] = [];
    const ask: NonNullable<NoteRequestDeps["ask"]> = async (_config, call) => { bodies.push(call.prepared.body); return result(JSON.stringify(first)); };
    await writeNoteRequest({ store, readExport: async () => ({ ok: true as const, payload: syntheticExport({ asOf: "2027-01-24" }) }), env, ask });
    expect(bodies[0]).not.toContain("conversation");
  });
});

describe("a change the coach proposes in its note", () => {
  afterEach(() => vi.restoreAllMocks());

  const SUNDAY = syntheticExport({ asOf: "2027-01-24" });
  const result = (text: string, costUsd = 0.05) => ({ text, inputTokens: 1, outputTokens: 1, costUsd, requestId: null, manifest: {} as never });
  const noteJson = (change: string | null) => JSON.stringify({ summary: "Summary.", questions: [], suggestion: null, change });
  // The first phase from the Monday the plan starts on, written again with half its targets: a change that moves weeks.
  const first = phasesFrom(headOf(roadmap.roadmap).intents, "2027-01-25")[0]!;
  const candidateJson = JSON.stringify({ id: "c2", phases: [{ ...first, objective: "Ease in.", targets: { ...first.targets, strength: Math.round((first.targets.strength ?? 0) / 2), run: Math.round((first.targets.run ?? 0) / 2) } }], tradeoffs: ["I halved the first phase."] });

  async function setup(change: string | null = "Ease the first phase.", options: { proposing?: boolean; note?: (block: BlockRecord) => string } = {}) {
    const fake = fakeClient();
    const store = coachStore(fake.client, "user-a");
    await store.saveState({ intake, roadmap, shared: true });
    const replies = replyStore(fake.client, fake.client, "user-a");
    const calls: { system: string; config: { maxOutputTokens: number; timeoutMs: number; maxRetries?: number; deployment: string }; body: string }[] = [];
    let plan: (call: { system: string }, providerDeps: Parameters<NonNullable<NoteRequestDeps["ask"]>>[2]) => Promise<ReturnType<typeof result>> = async () => result(candidateJson, 0.1);
    const ask: NonNullable<NoteRequestDeps["ask"]> = async (config, call, providerDeps) => {
      calls.push({ system: call.system, config: { maxOutputTokens: config.maxOutputTokens, timeoutMs: config.timeoutMs, deployment: config.deployment, ...(config.maxRetries !== undefined ? { maxRetries: config.maxRetries } : {}) }, body: call.prepared.body });
      if (call.system === REVISION_READER_SYSTEM) return result(JSON.stringify({ changes: [{ refs: ["w0"], what: "Less strength work", arguedBy: "neither", restsOn: "", why: "The request concerns riding." }], account: { matches: true, mismatches: [] } }), 0.2);
      return call.system === ROADMAP_SYSTEM ? plan(call, providerDeps) : result(options.note?.(JSON.parse(call.prepared.body).brief.training.weekly.block) ?? noteJson(change));
    };
    const deps: NoteRequestDeps = { store, readExport: async () => ({ ok: true as const, payload: SUNDAY }), env, ask, ...(options.proposing === false ? {} : { proposing: { replies, day: (ymd: string) => `d:${ymd.slice(5)}` } }) };
    return { ...fake, store, replies, calls, deps, onPlan: (next: typeof plan) => { plan = next; } };
  }

  it("DC-K4: a held-out running response informs a pending revision; no observations do not become a verdict", async () => {
    for (const noRunsFrom of [undefined, "2027-01-18"]) {
      const intent = { purpose: "Build durability", stimulus: "Steady runs", expectedResponse: "Hold pace on longer runs", criteria: "Shorten if effort rises at the same pace" };
      const { deps, replies, calls, store } = await setup(null, { note: (block) => {
        const refs = Object.keys(block.observations).filter((key) => block.observations[key]!.modality === "run");
        const known = refs.length > 0;
        return JSON.stringify({ summary: "Review.", questions: [], change: known ? "Ease the first phase." : null,
          blockReview: { action: known ? "shorten" : "unknown", assessment: known ? "Compare the recorded runs." : "No runs to compare.", next: "Check effort.", refs, evidence: [{ date: "invented" }] } });
      } });
      const weekStart = "2027-01-18";
      const layout: WeekLayout = { weekStart, reasons: [], days: { Mon: [], Tue: [], Wed: [{ modality: "run", title: "Steady", minutes: 45, intensity: "easy" }], Thu: [], Fri: [], Sat: [], Sun: [] } };
      const block = { weeks: blockWeeksOf(headOf(roadmap.roadmap).skeleton.weeks, weekStart), intent, levers: [{ modality: "run" as const, lever: "Longer runs." }], lifts: [] };
      const { proposalId } = await replies.keepWeek({ layout, block, basis: "r1", warnings: [], costUsd: 0 });
      await replies.decide(proposalId, "approved");
      const payload = syntheticExport({ asOf: "2027-01-24", ...(noRunsFrom ? { noRunsFrom } : {}) });
      expect((await writeNoteRequest({ ...deps, readExport: async () => ({ ok: true, payload }) })).body.kind).toBe("written");
      const review = (await store.notes(1))[0]!.note.blockReview!;
      expect(calls).toHaveLength(noRunsFrom ? 1 : 2);
      if (noRunsFrom) {
        expect(review).toMatchObject({ action: "unknown", evidence: [] });
      } else {
        expect(review).toMatchObject({ action: "shorten", intent });
        expect(review.evidence).toContainEqual(expect.objectContaining({ date: "2027-01-20", modality: "run", paceSecPerKm: expect.any(Number) }));
        expect(JSON.parse(calls[1]!.body).brief.training.roadmap.revising.conversation.blockReview).toEqual(review);
        expect(await replies.seasonProposals("1970-01-01T00:00:00Z", 1, ["pending"])).toHaveLength(1);
      }
      expect(headOf((await store.state())!.roadmap!.roadmap).cause.kind).toBe("rebase");
    }
  });

  it("DC-K4: saves the analysis without creating a proposal when an adjustment lacks its exit criteria", async () => {
    const { deps, calls, store, replies } = await setup(null, { note: () => JSON.stringify({
      summary: "The same pace felt harder.", questions: [], change: { summary: "Hold the build.", commitments: [], followUps: [] },
    }) });
    expect((await writeNoteRequest(deps)).body).toEqual({ kind: "written", proposal: "failed" });
    expect((await store.notes(1))[0]?.note).toMatchObject({ summary: "The same pace felt harder.", adjustmentFailed: true });
    expect(await replies.seasonProposals("1970-01-01", 1)).toHaveLength(0);
    expect(calls).toHaveLength(1);
  });

  it("DC-K4: a review-only hold needs approval, and newer athlete feedback prevents replaying stale advice", async () => {
    const change = { summary: "Recheck station tolerance.", commitments: [], followUps: [
      { modality: "hyrox", weekStart: first.from, criterion: "If stride stays normal, resume short station transitions." },
    ] };
    const { deps, replies, store, calls, onPlan } = await setup(null, { note: () => JSON.stringify({ summary: "Hold for now.", questions: [], change }) });
    onPlan(async () => result(JSON.stringify({ id: "monitor", phases: [] })));
    expect((await writeNoteRequest(deps)).body).toMatchObject({ proposal: "made" });
    const [proposal] = await replies.seasonProposals("1970-01-01", 1);
    expect(proposal?.candidate.phases[0]?.followUps).toEqual(change.followUps);
    expect(headOf((await store.state())!.roadmap!.roadmap).intents[0]?.followUps).toBeUndefined();
    await replies.keep({ reading: "words", text: "My stride changed again.", noteId: null, questionId: null, quote: null, costUsd: 0 });
    const retry = await tellRequest({ store, replies, env, readExport: deps.readExport, ask: deps.ask, day: String }, { retryId: proposal!.id });
    expect(retry.body.kind).toBe("build_stale");
    expect(calls).toHaveLength(2);
  });

  it("DC-K4: exposes the dated movement dose and rejects an altered approval summary", async () => {
    const change = { summary: "Lighten the second lift.", commitments: [{
      modality: "strength", metric: "movement", slug: "bench-press-flat", trainingDay: 2, minimum: 1,
      sets: 2, reps: 4, loadKg: 77.5, timing: "weekly", from: first.from, until: "2027-01-31",
      why: "Higher effort.", expected: "Hold repetitions.", review: "Compare matched loads.",
    }], followUps: [{ modality: "strength", weekStart: first.from, criterion: "Restore volume if effort settles." }] };
    const { deps, replies, tables, store, onPlan } = await setup(null, { note: () => JSON.stringify({ summary: "Monitor.", questions: [], change }) });
    onPlan(async () => result(JSON.stringify({ id: "lighter", phases: [] })));
    expect((await writeNoteRequest(deps)).body).toMatchObject({ proposal: "made" });
    const [proposal] = await replies.seasonProposals("1970-01-01", 1);
    const head = headOf((await store.state())!.roadmap!.roadmap);
    const review = seasonSummary(proposal!, proposal!.preview, head, String).review;
    const content = review?.content?.find((entry) => entry.text.includes("77.5 kg"));
    expect(content?.label).toContain("25 Jan");
    expect(content?.text).toMatch(/bench.*day 2.*2 sets.*4 reps.*77\.5 kg/i);
    expect(content?.text).not.toContain("bench-press-flat");
    const unclear = await tellRequest({ store, replies, env, readExport: deps.readExport, ask: deps.ask, day: String },
      { retryId: proposal!.id, revision: "What time does the pool open?" });
    expect(unclear.body.kind).toBe("build_failed");
    expect(await replies.seasonProposal(proposal!.id)).toMatchObject({ status: "pending", adjustment: change });
    const row = tables.coach_proposals![0]!;
    const items = JSON.parse(JSON.stringify(row.items));
    items[0].adjustment.commitments[0].loadKg = 95;
    row.items = items;
    expect((await applyRequest({ store, replies, readExport: deps.readExport }, { proposalId: proposal!.id })).body.kind).toBe("stale");
  });

  it("DC-K4: an approved weekly decision survives an omitted phase and reaches the layout and due review", async () => {
    const weekStart = first.from;
    const criterion = "Restore the third set if reps hold at comparable effort, otherwise keep two.";
    const change = { summary: "Keep two full-body days while reducing sets.", commitments: [{
      modality: "strength", metric: "fullBodyDays", minimum: 2, from: weekStart, until: "2027-01-31",
      timing: "weekly", why: "Higher reported effort.", expected: "Keep normal rests.", review: criterion,
    }], followUps: [{ modality: "strength", weekStart, criterion }] };
    const { deps, replies, calls, store, onPlan } = await setup(null, { note: () => JSON.stringify({ summary: "Compare the lifts.", questions: [], change }) });
    onPlan(async () => result(JSON.stringify({ id: "same-time", phases: [] })));
    expect((await writeNoteRequest(deps)).body).toMatchObject({ kind: "written", proposal: "made" });
    expect(JSON.parse(calls[1]!.body).brief.training.weeklyAdjustment).toEqual(change);
    const [proposal] = await replies.seasonProposals("1970-01-01", 1);
    const latest = async () => headOf((await store.state())!.roadmap!.roadmap);
    expect(decisionsFor((await latest()).intents, weekStart)).toEqual([]);
    const review = seasonSummary(proposal!, proposal!.preview, await latest(), String).review;
    expect(review?.checkpoint).toContain(criterion);
    expect(review?.content).toContainEqual(expect.objectContaining({ text: expect.stringContaining("2 full-body days") }));
    await replies.decide(proposal!.id, "stale");
    const retry = await tellRequest({ store, replies, env, readExport: deps.readExport, ask: deps.ask, day: String }, { retryId: proposal!.id });
    expect(retry.body).toMatchObject({ kind: "previewed" });
    const rebuilt = await replies.seasonProposal(String(retry.body.proposalId));
    expect(rebuilt?.adjustment).toEqual(change);
    expect((await applyRequest({ store, readExport: deps.readExport, replies }, { proposalId: rebuilt!.id })).body.kind).toBe("applied");
    const head = await latest();
    const [decision] = decisionsFor(head.intents, weekStart);
    expect(sessionCheck(decision!, weekStart, [], "scheduled").status).toBe("compromised");
    expect(weekLayoutBrief({ head, weekStart, today: weekStart, unavailable: [], sessionLimits: [] }).training)
      .toMatchObject({ week: { decisions: change.commitments, followUps: { observeDuringPlannedWork: change.followUps } } });
    expect(decisionsFor(head.intents, "2027-02-01")).toEqual([]);
    await writeNoteRequest({ ...deps, readExport: async () => ({ ok: true, payload: syntheticExport({ asOf: "2027-01-31" }) }),
      ask: async (config, call) => {
        calls.push({ body: call.prepared.body, system: call.system, config });
        return result(noteJson(null));
      } });
    expect(JSON.parse(calls.at(-1)!.body).brief.training.weekly.followUps).toEqual(change.followUps);
  });

  it("is proposed after the note is kept, for the note it answers, and its cost is counted", async () => {
    const { deps, tables, calls } = await setup();
    const outcome = await writeNoteRequest(deps);
    expect(outcome).toEqual({ status: 200, body: { kind: "written", proposal: "made" } });
    expect(calls.map((call) => call.system === ROADMAP_SYSTEM ? "season" : "note")).toEqual(["note", "season"]);
    const run = tables["coach_runs"]![0]!;
    expect(run).toMatchObject({ status: "done" });
    const [row] = tables["coach_proposals"]!;
    expect(row).toMatchObject({ status: "pending" });
    expect((row!["items"] as { noteId: string; suggestion: string }[])[0]).toMatchObject({ noteId: run["id"], suggestion: "Ease the first phase." });
    expect(tables["coach_memory"]!.map((entry) => entry["data"])).toContainEqual({ costUsd: 0.1, for: "season" });
    // It is given the output a revision needs and no more time than the request has left, and the athlete's date format is in what it says.
    expect(calls[1]!.config.maxOutputTokens).toBe(16_000);
    expect(calls[1]!.config.timeoutMs).toBeLessThanOrEqual(120_000);
    // It is asked once: a retry would have the whole time again and the request does not.
    expect(calls[1]!.config.maxRetries).toBe(0);
    expect(JSON.stringify((row!["items"] as { preview: unknown }[])[0]!.preview)).toMatch(/d:\d\d-\d\d/);
  });

  it("is given what the athlete wrote, as the note is, so that the change to the season is made knowing it", async () => {
    const { deps, calls, replies } = await setup();
    await replies.keep({ text: "ZZ my left knee has been sore since the long run", noteId: null, questionId: null, quote: null, costUsd: 0, reading: "nothing", lines: [] });
    expect(await writeNoteRequest(deps)).toEqual({ status: 200, body: { kind: "written", proposal: "made" } });
    const season = JSON.parse(calls.find((call) => call.system === ROADMAP_SYSTEM)!.body) as { brief: { training: { roadmap: { revising: { conversation: { theyWrote: { text: string }[] } } } } } };
    expect(season.brief.training.roadmap.revising.conversation.theyWrote.map((entry) => entry.text)).toEqual(["ZZ my left knee has been sore since the long run"]);
    const quiet = await setup();
    await writeNoteRequest(quiet.deps);
    expect(quiet.calls.find((call) => call.system === ROADMAP_SYSTEM)!.body).not.toContain('"conversation"');
  });

  it("is read by a second model, from another deployment than the one that wrote it, when the environment turns that on, and by none otherwise", async () => {
    const on = await setup();
    const reviewing = { ...on.deps, env: { ...env, COACH_REVIEW: "1" } };
    expect(await writeNoteRequest(reviewing)).toEqual({ status: 200, body: { kind: "written", proposal: "made" } });
    expect(on.calls.map((call) => call.system === ROADMAP_SYSTEM ? "season" : call.system === REVISION_READER_SYSTEM ? "reader" : "note")).toEqual(["note", "season", "reader"]);
    expect(on.calls[2]!.config.deployment).not.toBe(on.calls[1]!.config.deployment);
    expect(on.calls[2]!.config).toMatchObject({ deployment: "gpt-6-3-astra", maxOutputTokens: 8_000, maxRetries: 0 });
    expect(on.calls[2]!.config.timeoutMs).toBeLessThanOrEqual(120_000);
    const [row] = on.tables["coach_proposals"]!;
    expect((row!["items"] as { preview: { lines: unknown[] } }[])[0]!.preview.lines).toContainEqual({ tone: "warn", text: expect.stringContaining("Less strength work") });
    for (const flag of [undefined, "0", "true", ""]) {
      const off = await setup();
      await writeNoteRequest({ ...off.deps, env: { ...env, ...(flag !== undefined ? { COACH_REVIEW: flag } : {}) } });
      expect(off.calls.some((call) => call.system === REVISION_READER_SYSTEM)).toBe(false);
    }
  });

  it("is not read when too little of the request is left for the reader, and the change is offered as it is", async () => {
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const late = await setup();
    // The season call takes all of the request but 30 s, which is less than a read needs.
    late.onPlan(async () => { now = REQUEST_BUDGET_MS - 30_000 + 1; return result(candidateJson, 0.1); });
    expect(await writeNoteRequest({ ...late.deps, env: { ...env, COACH_REVIEW: "1" } })).toEqual({ status: 200, body: { kind: "written", proposal: "made" } });
    expect(late.calls.some((call) => call.system === REVISION_READER_SYSTEM)).toBe(false);
  });

  it("proposes nothing when the note proposes no change, or when there is nowhere to keep one", async () => {
    const quiet = await setup(null);
    expect(await writeNoteRequest(quiet.deps)).toEqual({ status: 200, body: { kind: "written" } });
    expect(quiet.calls).toHaveLength(1);
    const none = await setup("Ease the first phase.", { proposing: false });
    expect(await writeNoteRequest(none.deps)).toEqual({ status: 200, body: { kind: "written" } });
    expect(none.calls).toHaveLength(1);
    expect(none.tables["coach_proposals"]).toHaveLength(0);
  });

  it("DC-K4: a note's proposed change is not an accepted decision while pending or after decline", async () => {
    const { deps, store, replies } = await setup();
    expect((await writeNoteRequest(deps)).body.proposal).toBe("made");
    const state = (await store.state())!;
    const status = async () => (await conversationFor(store, replies, undefined, { state }))?.yourEarlierNotes.at(-1)?.changeStatus;
    expect(await status()).toBe("awaiting approval");
    const [proposal] = await replies.seasonProposals("1970-01-01", 1);
    await replies.decide(proposal!.id, "rejected");
    expect(await status()).toBe("declined");
  });

  it("keeps the note whatever comes of the proposal, and counts what the call cost when it failed", async () => {
    const { deps, tables, onPlan } = await setup();
    onPlan(async (_call, providerDeps) => { await providerDeps.ledger.addUsd("2027-01-24", 0.06); throw new Error("the model fell over"); });
    expect(await writeNoteRequest(deps)).toEqual({ status: 200, body: { kind: "written", proposal: "failed" } });
    expect(tables["coach_runs"]![0]).toMatchObject({ status: "done" });
    expect(tables["coach_proposals"]).toHaveLength(0);
    expect(tables["coach_memory"]!.map((entry) => entry["data"])).toContainEqual({ costUsd: 0.06, for: "season" });
  });

  it("counts what the call cost when keeping the proposal fails after it was paid for", async () => {
    const { deps, tables, onPlan, replies } = await setup();
    onPlan(async (_call, providerDeps) => { await providerDeps.ledger.addUsd("2027-01-24", 0.1); return result(candidateJson, 0.1); });
    const failing = { ...deps, proposing: { ...deps.proposing!, replies: { ...replies, keepSeason: async () => { throw new Error("database is down"); } } } };
    expect(await writeNoteRequest(failing)).toEqual({ status: 200, body: { kind: "written", proposal: "failed" } });
    expect(tables["coach_runs"]![0]).toMatchObject({ status: "done" });
    expect(tables["coach_memory"]!.map((entry) => entry["data"])).toContainEqual({ costUsd: 0.1, for: "season" });
  });

  it("says when the coach's change was refused or moved no week, and offers the athlete nothing", async () => {
    const refused = await setup();
    refused.onPlan(async () => result(JSON.stringify({ id: "c2", phases: [{ ...first, from: "2027-02-02" }], tradeoffs: [] }), 0.08));
    expect(await writeNoteRequest(refused.deps)).toEqual({ status: 200, body: { kind: "written", proposal: "refused" } });
    expect(refused.tables["coach_proposals"]).toHaveLength(0);
    expect(refused.tables["coach_memory"]!.map((entry) => entry["data"])).toContainEqual({ costUsd: 0.08, for: "season" });
    const unchanged = await setup();
    unchanged.onPlan(async () => result(JSON.stringify({ id: "c2", phases: [], tradeoffs: [] })));
    expect(await writeNoteRequest(unchanged.deps)).toEqual({ status: 200, body: { kind: "written", proposal: "none" } });
  });
  it("is not asked for when too little of the request is left for it, and is given what is left when there is", async () => {
    const clock = vi.spyOn(Date, "now");
    clock.mockReturnValueOnce(0).mockReturnValue(REQUEST_BUDGET_MS - MIN_PROPOSAL_MS + 1);
    const late = await setup();
    expect(await writeNoteRequest(late.deps)).toEqual({ status: 200, body: { kind: "written", proposal: "skipped" } });
    expect(late.calls).toHaveLength(1);
    expect(late.tables["coach_proposals"]).toHaveLength(0);

    clock.mockReset();
    clock.mockReturnValueOnce(0).mockReturnValue(REQUEST_BUDGET_MS - 90_000);
    const enough = await setup();
    expect((await writeNoteRequest(enough.deps)).body).toMatchObject({ proposal: "made" });
    expect(enough.calls[1]!.config.timeoutMs).toBe(90_000);
  });

  it("sends nothing a second time when the athlete turned sharing off after the note was kept", async () => {
    const { deps, store, calls, tables } = await setup();
    let kept = false;
    const turnsOff = {
      ...store,
      finish: async (...args: Parameters<typeof store.finish>) => { await store.finish(...args); kept = true; },
      state: async () => { const real = await store.state(); return real && kept ? { ...real, shared: false } : real; },
    };
    expect(await writeNoteRequest({ ...deps, store: turnsOff })).toEqual({ status: 200, body: { kind: "written", proposal: "none" } });
    expect(calls).toHaveLength(1);
    expect(tables["coach_proposals"]).toHaveLength(0);
  });

  it("records what a reply that was billed and then not used cost, so that the month's spend holds it, and records nothing for a call that was never billed", async () => {
    const { deps, tables, store } = await setup();
    const billedThenCut = (amount: number): NonNullable<NoteRequestDeps["ask"]> => async (_config, _call, providerDeps) => {
      if (amount > 0) await providerDeps.ledger.addUsd("2027-01-24", amount);
      throw new CoachProviderError("bad_response", "The reply was empty or cut short.");
    };
    expect(await writeNoteRequest({ ...deps, ask: billedThenCut(0.12) })).toEqual({ status: 200, body: { kind: "failed", code: "bad_response" } });
    expect(tables["coach_runs"]![0]).toMatchObject({ status: "failed", cost_usd: 0.12 });
    expect(await store.spentInMonth("2027-01-24")).toBeCloseTo(0.12, 4);
    // The same failure with nothing billed is recorded as it always was.
    const fresh = await setup();
    expect(await writeNoteRequest({ ...fresh.deps, ask: billedThenCut(0) })).toEqual({ status: 200, body: { kind: "failed", code: "bad_response" } });
    expect(fresh.tables["coach_runs"]![0]).toMatchObject({ status: "failed", cost_usd: 0 });
  });

  it("does not keep the note over a change the athlete made while it was being written, and asks for no proposal", async () => {
    const { deps, store, calls, tables } = await setup();
    const asking = deps.ask!;
    const turnsOff: NonNullable<NoteRequestDeps["ask"]> = async (config, call, providerDeps) => {
      const answered = await asking(config, call, providerDeps);
      if (call.system !== ROADMAP_SYSTEM) await store.saveState({ shared: false });
      return answered;
    };
    expect(await writeNoteRequest({ ...deps, ask: turnsOff })).toEqual({ status: 200, body: { kind: "failed", code: "state_changed" } });
    expect(calls).toHaveLength(1);
    expect(tables["coach_runs"]![0]).toMatchObject({ status: "failed", error: "state_changed" });
    expect(tables["coach_proposals"]).toHaveLength(0);
  });

  it("tells the coach of the last six answers within the last 120 days, oldest first", async () => {
    const { deps, replies, calls, tables } = await setup(null);
    const draft = JSON.parse(candidateJson).phases;
    const answers: string[] = [];
    for (let i = 1; i <= 8; i++) {
      const id = (await replies.keepSeason({ noteId: `n${i}`, proposal: { basis: `r1:${i}`, suggestion: `Change ${i}.`, because: {}, candidate: { id: "c", phases: draft }, preview: { title: "Proposed change", lines: [], blocked: null, ahead: null, fact: null } }, costUsd: 0 })).proposalId;
      await replies.decide(id, i % 2 === 0 ? "approved" : "rejected");
      answers.push(id);
    }
    // The first is older than the window.
    tables["coach_proposals"]!.find((row) => row["id"] === answers[0])!["created_at"] = new Date(Date.now() - 130 * 86_400_000).toISOString();
    await writeNoteRequest(deps);
    const told = JSON.parse(calls[0]!.body).brief.training.weekly.answeredChanges as { change: string; answer: string }[];
    expect(told.map((entry) => entry.change)).toEqual(["Change 3.", "Change 4.", "Change 5.", "Change 6.", "Change 7.", "Change 8."]);
    expect(told.map((entry) => entry.answer)).toEqual(["declined", "accepted", "declined", "accepted", "declined", "accepted"]);
    expect(JSON.parse(calls[0]!.body).brief.training.weekly.conversation.priorChoices)
      .toContainEqual(expect.objectContaining({ change: "Change 1.", answer: "declined" }));
  });

  it("DC-K4: recalls an earlier accepted change with its original dates and reason only when comparing that decision", async () => {
    const { store, replies } = await setup(null);
    const state = (await store.state())!;
    const head = headOf(state.roadmap!.roadmap);
    const decision = { modality: "bike", metric: "longRide", minimum: 90, timing: "weekly",
      why: "Check the finish.", expected: "Hold effort.", review: "Compare effort." } as const;
    const scope = { from: "2026-10-05", until: "2026-10-11" };
    for (let i = 0; i < 35; i++) {
      const suggestion = `Choice ${i}`;
      const { proposalId } = await replies.keepSeason({ noteId: `n${i}`, costUsd: 0, proposal: {
        suggestion, basis: `r:${i}`, because: {}, candidate: { id: "c", phases: JSON.parse(candidateJson).phases },
        preview: { title: "Change", lines: [], blocked: null, ahead: null, fact: null },
        ...(i === 0 && { adjustment: { summary: suggestion, commitments: [{ ...decision, ...scope }],
          followUps: [{ modality: "bike", weekStart: scope.from, criterion: "Check effort." }] } }),
      } });
      await replies.decide(proposalId, "approved");
    }
    const read = async () => (await conversationFor(store, replies, undefined, { state }))?.priorChoices;
    expect(await read()).not.toContainEqual(expect.objectContaining({ change: "Choice 0" }));
    head.intents[0]!.commitments = [decision];
    expect(await read()).toContainEqual(expect.objectContaining({ change: "Choice 0", answer: "accepted",
      coachReason: decision.why, scope: [{ modality: "bike", ...scope }] }));
  });

  it("DC-K4: keeps the corrected standing preference across six months and a busy chat, independently of recent decisions", async () => {
    const { deps, store, replies, calls, tables } = await setup(null);
    const original = "Prefer lifts before breakfast.";
    const current = "Prefer lifts after work.";
    const saved = applyTell(intake, { kind: "note", text: original }, "2026-06-01");
    await store.saveState({ intake: applyTell(saved, { kind: "replace-note", previous: original, text: current }, "2026-06-15") });
    for (let i = 0; i <= ATHLETE_WORDS; i++) {
      await replies.keep({ reading: "words", text: `Practice ${i}`, noteId: null, questionId: null, quote: null, costUsd: 0 });
    }
    const rows = tables.coach_memory!;
    rows.forEach((row, i) => { row.recorded_at = new Date(Date.parse("2027-01-20") + i * 1000).toISOString(); });
    await writeNoteRequest({ ...deps, now: new Date("2027-01-24T20:00:00Z") });
    const body = calls[0]!.body;
    expect(body).toContain(current);
    expect(body).not.toContain(original);
    expect(JSON.parse(body).brief.training.weekly.conversation.theyWrote).toHaveLength(ATHLETE_WORDS);
  });

  it("tells the coach what the athlete answered to the changes it proposed before, and not what is still open", async () => {
    const { deps, replies, calls, tables } = await setup(null);
    const keep = async (noteId: string, suggestion: string) => (await replies.keepSeason({ noteId, proposal: { basis: `r1:${noteId}`, suggestion, because: { coachSuggested: suggestion }, candidate: { id: "c", phases: JSON.parse(candidateJson).phases }, preview: { title: "Proposed change", lines: [], blocked: null, ahead: null, fact: null } }, costUsd: 0 })).proposalId;
    // A change still open when the next one is made is replaced by it, so each is answered before the next.
    await replies.decide(await keep("n1", "Hold the week."), "rejected");
    await replies.decide(await keep("n2", "Ease the first phase."), "approved");
    await keep("n3", "Still open.");
    await writeNoteRequest(deps);
    expect(JSON.parse(calls[0]!.body).brief.training.weekly.answeredChanges).toEqual([
      { proposedOn: expect.any(String), change: "Hold the week.", answer: "declined" },
      { proposedOn: expect.any(String), change: "Ease the first phase.", answer: "accepted" },
    ]);
    expect(tables["coach_proposals"]!.some((row) => row["status"] === "pending")).toBe(true);
    expect(calls[0]!.body).not.toContain("Still open.");
  });
  it("DC-K4: leaves a withdrawn change out of the history instead of inferring a refusal", async () => {
    const { deps, replies, calls } = await setup(null);
    const keep = async (noteId: string, suggestion: string) => (await replies.keepSeason({ noteId, proposal: { basis: `r1:${noteId}`, suggestion, because: { coachSuggested: suggestion }, candidate: { id: "c", phases: JSON.parse(candidateJson).phases }, preview: { title: "Proposed change", lines: [], blocked: null, ahead: null, fact: null } }, costUsd: 0 })).proposalId;
    const first = await keep("n1", "Ease the first phase.");
    await replies.decide(first, "approved");
    await replies.keepUndone({ proposalId: first, statementId: null, sessionId: null });
    const kept = await keep("n2", "Hold the week.");
    await replies.decide(kept, "approved");
    await writeNoteRequest(deps);
    expect(JSON.parse(calls[0]!.body).brief.training.weekly.answeredChanges).toEqual([
      { proposedOn: expect.any(String), change: "Hold the week.", answer: "accepted" },
    ]);
    expect(calls[0]!.body).not.toContain("Ease the first phase.");
  });
});

describe("the coach's record of the week it laid out, in the note that reviews it", () => {
  const SUNDAY = syntheticExport({ asOf: "2027-01-24" });
  const result = (text: string) => ({ text, inputTokens: 1, outputTokens: 1, costUsd: 0.05, requestId: null, manifest: {} as never });
  const note = JSON.stringify({ summary: "Summary.", questions: [], suggestion: null, change: null });
  const layout = (weekStart: string): WeekLayout => ({
    weekStart, reasons: ["PRIVATE REASON"],
    days: { Mon: [{ modality: "strength", title: "Lift", minutes: 60, intensity: "moderate" }], Tue: [], Wed: [], Thu: [], Fri: [{ modality: "run", title: "Long run", minutes: 90, intensity: "hard" }], Sat: [], Sun: [] },
  });
  /** What the note is given of the week gone by, as far as the tests read it. */
  type Weekly = { layout?: { weekStart: string; days: { day: string; date: string; layout: unknown[]; did: unknown; sessions?: unknown[] }[]; week: unknown } };

  async function setup(keep?: (replies: ReturnType<typeof replyStore>) => Promise<void>, over: (replies: ReturnType<typeof replyStore>) => ReturnType<typeof replyStore> = (replies) => replies) {
    const fake = fakeClient();
    const store = coachStore(fake.client, "user-a");
    await store.saveState({ intake, roadmap, shared: true });
    const replies = replyStore(fake.client, fake.client, "user-a");
    await keep?.(replies);
    const bodies: string[] = [];
    const ask: NonNullable<NoteRequestDeps["ask"]> = async (_config, call) => { bodies.push(call.prepared.body); return result(note); };
    const deps: NoteRequestDeps = { store, readExport: async () => ({ ok: true as const, payload: SUNDAY }), env, ask, proposing: { replies: over(replies), day: (ymd: string) => ymd } };
    const weekly = () => (JSON.parse(bodies[0]!) as { brief: { training: { weekly: Weekly } } }).brief.training.weekly;
    return { ...fake, deps, bodies, weekly };
  }
  const accepted = (weekStart: string, status: "approved" | "rejected" | "pending" = "approved") => async (replies: ReturnType<typeof replyStore>) => {
    const { proposalId } = await replies.keepWeek({ layout: layout(weekStart), basis: `r1:${weekStart}`, warnings: [], costUsd: 0 });
    if (status !== "pending") await replies.decide(proposalId, status);
  };

  it("is given the layout the athlete accepted for the week gone by, by day, against what they did, and not the coach's reasons", async () => {
    const { deps, weekly, bodies } = await setup(accepted("2027-01-18"));
    expect(await writeNoteRequest(deps)).toMatchObject({ body: { kind: "written" } });
    const given = weekly().layout!;
    expect(given.weekStart).toBe("2027-01-18");
    expect(given.days.find((entry) => entry.day === "Mon")).toEqual({
      day: "Mon", date: "2027-01-18", layout: [{ modality: "strength", title: "Lift", minutes: 60, intensity: "moderate" }], did: { strength: 65 },
      sessions: [{ modality: "strength", minutes: 65, exercises: expect.any(Array) }],
    });
    expect(given.days.find((entry) => entry.day === "Fri")!.layout).toEqual([{ modality: "run", title: "Long run", minutes: 90, intensity: "hard" }]);
    expect(given.week).toMatchObject({ strength: { layout: 60 }, run: { layout: 90 } });
    expect(bodies[0]).not.toContain("PRIVATE REASON");
  });

  it("DC-K4: a conditional brick not in the log stays a prescription, not an observed run", async () => {
    const condition = "Skip the run if the ride feels harder than usual.";
    const { deps, weekly, bodies } = await setup(async (replies) => {
      const week = layout("2027-01-18");
      week.days.Sun = [
        { modality: "bike", title: "Ride", minutes: 30, intensity: "easy",
          parts: [{ kind: "cardio", slug: "bike-outdoor-easy", intensity: "z2", intervals: [{ label: "Easy", effort: "easy", seconds: 1800 }] }] },
        { modality: "run", title: "Transition", minutes: 10, intensity: "easy", brick: true, note: condition,
          parts: [{ kind: "cardio", slug: "run-easy-z2", intensity: "z2", intervals: [{ label: "Easy", effort: "easy", seconds: 600 }] }] },
      ];
      const { proposalId } = await replies.keepWeek({ layout: week, basis: "r1:2027-01-18", warnings: [], costUsd: 0, detail: true });
      await replies.decide(proposalId, "approved");
    });
    expect((await writeNoteRequest(deps)).body.kind).toBe("written");
    const sunday = weekly().layout!.days.find((day) => day.day === "Sun");
    expect(sunday).toMatchObject({ did: {}, layout: [
      { modality: "bike", parts: [{ intervals: [{ seconds: 1800 }] }] },
      { modality: "run", brick: true, note: condition, parts: [{ intervals: [{ seconds: 600 }] }] },
    ] });
    expect(sunday?.sessions).toBeUndefined();
    expect(bodies[0]).not.toContain("PRIVATE REASON");
  });

  it("is given the latest layout accepted for the week when a late duplicate was accepted beside it", async () => {
    const duplicated = async (replies: ReturnType<typeof replyStore>) => { await accepted("2027-01-18")(replies); };
    const { deps, weekly, tables } = await setup(duplicated);
    const first = tables["coach_proposals"]![0]!;
    const items = (first["items"] as Record<string, unknown>[]).map((item) => ({ ...item, layout: { ...(item["layout"] as WeekLayout), days: { ...(item["layout"] as WeekLayout).days, Mon: [{ modality: "strength", title: "Later lift", minutes: 40, intensity: "easy" }] } } }));
    tables["coach_proposals"]!.push({ ...first, id: "late-duplicate", digest: "c".repeat(64), created_at: "2026-12-31T00:00:00.000Z", items });
    await writeNoteRequest(deps);
    expect(weekly().layout!.days.find((entry) => entry.day === "Mon")!.layout).toEqual([{ modality: "strength", title: "Later lift", minutes: 40, intensity: "easy" }]);
  });

  it("is given nothing when no layout was accepted for that week: one declined, one still open, one for another week, or none", async () => {
    for (const keep of [accepted("2027-01-18", "rejected"), accepted("2027-01-18", "pending"), accepted("2027-01-11"), undefined]) {
      const { deps, weekly } = await setup(keep);
      await writeNoteRequest(deps);
      expect(weekly()).not.toHaveProperty("layout");
    }
  });

  it("is not given to a request that cannot read the athlete's own proposals, and the note is written without it", async () => {
    const { deps, bodies } = await setup(accepted("2027-01-18"));
    const bare: NoteRequestDeps = { ...deps };
    delete bare.proposing;
    await writeNoteRequest(bare);
    expect(bodies[0]).not.toContain("Long run");
  });

  it("is written without it, and the note is kept, when the layouts cannot be read", async () => {
    const { deps, bodies, tables } = await setup(accepted("2027-01-18"), (replies) => ({ ...replies, weekProposals: async () => { throw new Error("database is down"); } }));
    expect(await writeNoteRequest(deps)).toMatchObject({ body: { kind: "written" } });
    expect(bodies[0]).not.toContain("Long run");
    expect(tables["coach_runs"]![0]).toMatchObject({ status: "done" });
  });
});