import { describe, expect, it, vi } from "vitest";
import { headOf } from "./accepted-roadmap";
import type { StoredNote } from "./coach-state";
import { coachStore, type CoachStore } from "./coach-store";
import { fakeClient } from "./fake-client";
import type { CoachResult } from "./provider";
import { applyRequest, tellRequest, type ReplyDeps } from "./reply-request";
import { hyroxRedraw, intake, moveHyrox, raw, roadmap, weeks } from "./reply-fixtures";
import { replyStore } from "./reply-store";
import { ROADMAP_SYSTEM } from "./roadmap-ask";
import type { Tell } from "./tell";
import { undoRequest, type UndoDeps } from "./undo-request";
import { heldKey, sealOf, type UndoPlan } from "./undo";
import { fakeWorkoutWriter } from "./workout-fake";
import { WORKOUT_LOG_SYSTEM } from "./workout-log";
import { conversationFor } from "./write-note-request";

const A = "user-a";
const KEY = "test-key";
const ENV = { COACH_AZURE_BASE_URL: "https://example.openai.azure.com/openai/v1", COACH_AZURE_API_KEY: "secret-key" };
const trip: Tell = { kind: "unavailable", modality: "strength", from: weeks[1]!.weekStart, until: weeks[1]!.weekStart };
const answer = (text: string): CoachResult => ({ text, inputTokens: 1, outputTokens: 1, costUsd: 0.02, requestId: null, manifest: {} as CoachResult["manifest"] });
const reading = (changes: unknown[]) => JSON.stringify({ changes, unclear: [] });
const note = (): StoredNote => ({ asOf: "2027-01-17", roadmap: { from: "r1", to: "r2" }, lived: [], ahead: [], summary: "Summary.", questions: [], suggestion: null, numbersNotGiven: [] });
const idOf = (result: { body: unknown }): string => (result.body as { proposalId: string }).proposalId;
/** The card a workout put back came back as. */
const returnedBy = (result: { body: unknown }): string => { const { returned } = result.body as { returned?: unknown }; if (typeof returned !== "string") throw new Error("no card came back"); return returned; };

async function setup() {
  const fake = fakeClient();
  const store = coachStore(fake.client, A);
  await store.saveState({ intake, roadmap, shared: true });
  fake.tables["coach_runs"]!.push({ id: "note-1", user_id: A, kind: "week_note", for_day: "2026-12-10", status: "done", output: note(), cost_usd: 0.05, error: null, created_at: "2026-11-01T18:00:00.000Z", finished_at: "x" });
  const replies = replyStore(fake.client, fake.client, A, KEY);
  const ask = vi.fn<NonNullable<ReplyDeps["ask"]>>(async () => answer(reading([trip])));
  const writer = fakeWorkoutWriter();
  const deps: ReplyDeps & { workouts: typeof writer.writer; now: () => Date } = { store, replies, readExport: async () => ({ ok: true as const, payload: raw }), env: ENV, day: (ymd) => `d:${ymd.slice(5)}`, ask, workouts: writer.writer, now: () => new Date("2027-01-17T16:00:00.000Z") };
  const removed: string[] = [];
  const undoDeps: UndoDeps = { store, replies, removeSession: async (id) => { removed.push(id); const session = writer.db.sessions.get(id); if (session) session.deleted = true; return true; } };
  return { ...fake, store, replies, ask, deps, undoDeps, removed, ...writer };
}

describe("putting back what the athlete applied", () => {
  async function applied() {
    const context = await setup();
    const proposalId = idOf(await tellRequest(context.deps, { text: "I'm away that week and have no gym" }));
    const before = (await context.store.state())!;
    expect(await applyRequest(context.deps, { proposalId })).toEqual({ status: 200, body: { kind: "applied", undoable: true } });
    return { ...context, proposalId, before };
  }

  it("takes what they told the coach and the season back to exactly what they were, keeps the proposal as it was decided, and asks no model", async () => {
    const { undoDeps, store, tables, proposalId, before, ask } = await applied();
    const calls = ask.mock.calls.length;
    expect((await store.state())!.roadmap!.roadmap.revisions).toHaveLength(before.roadmap!.roadmap.revisions.length + 1);
    expect(await undoRequest(undoDeps, { proposalId })).toEqual({ status: 200, body: { kind: "undone" } });
    const after = (await store.state())!;
    expect(after.intake).toEqual(before.intake);
    expect(JSON.stringify(after.roadmap)).toBe(JSON.stringify(before.roadmap));
    expect(after.shared).toBe(true);
    expect(tables["coach_proposals"]![0]).toMatchObject({ status: "approved" });
    expect(tables["coach_memory"]!.filter((row) => row["topic"] === "coach-undone").map((row) => row["data"])).toEqual([{ proposalId, statementId: expect.any(String), sessionId: null }]);
    expect(ask.mock.calls.length).toBe(calls);
  });

  it("is undone once: asked again it is already undone, and nothing more is written", async () => {
    const { undoDeps, store, proposalId, tables } = await applied();
    await undoRequest(undoDeps, { proposalId });
    const once = JSON.stringify(await store.state());
    expect(await undoRequest(undoDeps, { proposalId })).toEqual({ status: 200, body: { kind: "undone" } });
    expect(JSON.stringify(await store.state())).toBe(once);
    expect(tables["coach_memory"]!.filter((row) => row["topic"] === "coach-undone")).toHaveLength(1);
  });

  it("is not put back, and nothing is written, once anything has been told since", async () => {
    const { undoDeps, store, proposalId, tables } = await applied();
    const state = (await store.state())!;
    await store.saveState({ intake: { ...state.intake, toldRuns: [{ date: "2027-01-20", text: "5 km" }] } });
    const kept = JSON.stringify(tables["coach_state"]);
    expect(await undoRequest(undoDeps, { proposalId })).toEqual({ status: 200, body: { kind: "changed" } });
    expect(JSON.stringify(tables["coach_state"])).toBe(kept);
    expect(tables["coach_memory"]!.filter((row) => row["topic"] === "coach-undone")).toEqual([]);
  });

  it("is not put back once the season has a revision it did not have when the change was applied", async () => {
    const { undoDeps, store, proposalId } = await applied();
    const state = (await store.state())!;
    const head = headOf(state.roadmap!.roadmap);
    await store.saveState({ intake: state.intake, roadmap: { ...state.roadmap!, roadmap: { revisions: [...state.roadmap!.roadmap.revisions, { ...head, id: "r77", parent: head.id }] } } });
    expect(await undoRequest(undoDeps, { proposalId })).toEqual({ status: 200, body: { kind: "changed" } });
  });

  it("keeps nothing, and says it has changed, when the state changes between being read and being written", async () => {
    const { undoDeps, store, tables, proposalId } = await applied();
    const racing: CoachStore = { ...store, state: async () => { const read = await store.state(); tables["coach_state"]![0]!["updated_at"] = "2099-01-01T00:00:00.000Z"; return read; } };
    const kept = JSON.stringify(tables["coach_state"]![0]!["intake"]);
    expect(await undoRequest({ ...undoDeps, store: racing }, { proposalId })).toEqual({ status: 200, body: { kind: "changed" } });
    expect(JSON.stringify(tables["coach_state"]![0]!["intake"])).toBe(kept);
    expect(tables["coach_memory"]!.filter((row) => row["topic"] === "coach-undone")).toEqual([]);
  });

  it("is put back all the same when it cannot be marked as undone, and the next ask finds it changed", async () => {
    const { undoDeps, replies, store, proposalId, before } = await applied();
    const lost = { ...undoDeps, replies: { ...replies, keepUndone: async () => { throw new Error("database is down"); } } };
    expect(await undoRequest(lost, { proposalId })).toEqual({ status: 200, body: { kind: "undone" } });
    expect((await store.state())!.intake).toEqual(before.intake);
    expect(await undoRequest(undoDeps, { proposalId })).toEqual({ status: 200, body: { kind: "changed" } });
  });

  it("is applied without a way back when how to put it back could not be kept, and says so", async () => {
    const context = await setup();
    const proposalId = idOf(await tellRequest(context.deps, { text: "I'm away that week and have no gym" }));
    const lost = { ...context.deps, replies: { ...context.replies, keepUndo: async () => { throw new Error("database is down"); } } };
    expect(await applyRequest(lost, { proposalId })).toEqual({ status: 200, body: { kind: "applied", undoable: false } });
    expect(await undoRequest(context.undoDeps, { proposalId })).toEqual({ status: 200, body: { kind: "cannot" } });
    expect(await context.replies.undoable("1970-01-01T00:00:00Z", 10)).toEqual([]);
  });

  it("puts back an event that was moved, with the season the coach drew for it", async () => {
    const context = await setup();
    const billed = async (result: CoachResult) => result;
    context.ask.mockImplementation(async (_config, call) => billed(answer(call.system === ROADMAP_SYSTEM ? hyroxRedraw() : reading(moveHyrox))));
    const proposalId = idOf(await tellRequest(context.deps, { text: "The HYROX is a week later" }));
    const before = (await context.store.state())!;
    expect((await applyRequest(context.deps, { proposalId })).body).toEqual({ kind: "applied", undoable: true });
    expect(JSON.stringify((await context.store.state())!.intake)).toContain("2027-04-23");
    expect(await undoRequest(context.undoDeps, { proposalId })).toEqual({ status: 200, body: { kind: "undone" } });
    const after = (await context.store.state())!;
    expect(after.intake).toEqual(before.intake);
    expect(JSON.stringify(after.roadmap)).toBe(JSON.stringify(before.roadmap));
  });

  it("is applied without a way back when what it would put back is more than the ledger takes, and says so", async () => {
    const context = await setup();
    const state = (await context.store.state())!;
    await context.store.saveState({ intake: { ...state.intake, goals: { ...(state.intake["goals"] as object), main: "x".repeat(13_000) } } });
    const billed = async (result: CoachResult) => result;
    context.ask.mockImplementation(async (_config, call) => billed(answer(call.system === ROADMAP_SYSTEM ? hyroxRedraw() : reading(moveHyrox))));
    const proposalId = idOf(await tellRequest(context.deps, { text: "The HYROX is a week later" }));
    expect((await applyRequest(context.deps, { proposalId })).body).toEqual({ kind: "applied", undoable: false });
    expect(context.tables["coach_memory"]!.filter((row) => row["topic"] === "coach-undo")).toEqual([]);
    expect(await undoRequest(context.undoDeps, { proposalId })).toEqual({ status: 200, body: { kind: "cannot" } });
  });

  it("says there is nothing to put back for a proposal that is not there, is not an id, or was never applied", async () => {
    const { undoDeps } = await applied();
    const open = await setup();
    const openId = idOf(await tellRequest(open.deps, { text: "I'm away that week and have no gym" }));
    expect(await undoRequest(open.undoDeps, { proposalId: openId })).toEqual({ status: 200, body: { kind: "cannot" } });
    expect(await undoRequest(undoDeps, { proposalId: "no-such-proposal" })).toEqual({ status: 200, body: { kind: "cannot" } });
    for (const body of [{}, { proposalId: "../x" }, { proposalId: 5 }, null, "x"]) expect((await undoRequest(undoDeps, body)).status, JSON.stringify(body)).toBe(400);
  });

  it("is put back in turn: the latest change first, then the one before it, each from its own record", async () => {
    const context = await setup();
    const start = (await context.store.state())!;
    context.ask.mockResolvedValueOnce(answer(reading([{ kind: "runs", runs: [{ date: "2027-01-20", text: "2 km conversational" }] }])));
    const first = idOf(await tellRequest(context.deps, { text: "My run on Wednesday is 2 km conversational" }));
    expect((await applyRequest(context.deps, { proposalId: first })).body).toEqual({ kind: "applied", undoable: true });
    const middle = (await context.store.state())!;
    const second = idOf(await tellRequest(context.deps, { text: "I'm away that week and have no gym" }));
    expect((await applyRequest(context.deps, { proposalId: second })).body).toEqual({ kind: "applied", undoable: true });

    expect(await undoRequest(context.undoDeps, { proposalId: first })).toEqual({ status: 200, body: { kind: "changed" } });
    expect(await undoRequest(context.undoDeps, { proposalId: second })).toEqual({ status: 200, body: { kind: "undone" } });
    expect((await context.store.state())!.intake).toEqual(middle.intake);
    expect(JSON.stringify((await context.store.state())!.roadmap)).toBe(JSON.stringify(middle.roadmap));
    expect(await undoRequest(context.undoDeps, { proposalId: first })).toEqual({ status: 200, body: { kind: "undone" } });
    expect((await context.store.state())!.intake).toEqual(start.intake);
    expect(JSON.stringify((await context.store.state())!.roadmap)).toBe(JSON.stringify(start.roadmap));
  });

  it("says there is no coach when the state is gone, and keeps nothing", async () => {
    const { undoDeps, tables, proposalId } = await applied();
    tables["coach_state"]!.length = 0;
    expect(await undoRequest(undoDeps, { proposalId })).toEqual({ status: 404, body: { kind: "no_coach" } });
    expect(tables["coach_memory"]!.filter((row) => row["topic"] === "coach-undone")).toEqual([]);
  });

  it("is not carried into the next note: what they said of a change they put back is left out, and what they said of the rest stays", async () => {
    const { undoDeps, replies, store, proposalId, deps } = await applied();
    await tellRequest(deps, { text: "Tuesdays are best for me" });
    const said = async () => (await conversationFor(store, replies, undefined))?.theyWrote.map((entry) => entry.text) ?? [];
    expect(await said()).toEqual(["I'm away that week and have no gym", "Tuesdays are best for me"]);
    await undoRequest(undoDeps, { proposalId });
    expect(await said()).toEqual(["Tuesdays are best for me"]);
  });

  it("is left in the next note while anything applied from the same message stands, and left out once all of it was put back", async () => {
    const context = await setup();
    const workout = JSON.stringify({ date: "2027-01-17", time: null, title: "Chest", cardio: [], notes: null, exercises: [{ name: "bench", slug: "bench-press-flat", sets: [{ count: 3, reps: 5, kg: 80, seconds: null, metres: null, rpe: null }] }] });
    context.ask.mockImplementation(async (_config, call) => answer(call.system === WORKOUT_LOG_SYSTEM ? workout : JSON.stringify({ changes: [trip], unclear: [], did: true })));
    await tellRequest(context.deps, { text: "Did bench 3x5 at 80, and I'm away that week" });
    const kind = (row: Record<string, unknown>) => (row["items"] as { kind?: string }[])[0]?.kind;
    const [plan, log] = [context.tables["coach_proposals"]!.find((row) => kind(row) === undefined)!["id"] as string, context.tables["coach_proposals"]!.find((row) => kind(row) === "log")!["id"] as string];
    await applyRequest(context.deps, { proposalId: plan });
    await applyRequest(context.deps, { proposalId: log });
    const said = async () => (await conversationFor(context.store, context.replies, undefined))?.theyWrote.map((entry) => entry.text) ?? [];
    expect(await said()).toEqual(["Did bench 3x5 at 80, and I'm away that week"]);
    await undoRequest(context.undoDeps, { proposalId: log });
    expect(await said()).toEqual(["Did bench 3x5 at 80, and I'm away that week"]);
    await undoRequest(context.undoDeps, { proposalId: plan });
    expect(await said()).toEqual([]);
  });

  it("is left out of the next note when the only change applied from the message was put back, and comes back when the workout it came to is saved", async () => {
    const context = await setup();
    const workout = JSON.stringify({ date: "2027-01-17", time: null, title: "Chest", cardio: [], notes: null, exercises: [{ name: "bench", slug: "bench-press-flat", sets: [{ count: 3, reps: 5, kg: 80, seconds: null, metres: null, rpe: null }] }] });
    context.ask.mockImplementation(async (_config, call) => answer(call.system === WORKOUT_LOG_SYSTEM ? workout : JSON.stringify({ changes: [trip], unclear: [], did: true })));
    await tellRequest(context.deps, { text: "Did bench 3x5 at 80, and I'm away that week" });
    const kind = (row: Record<string, unknown>) => (row["items"] as { kind?: string }[])[0]?.kind;
    const [plan, log] = [context.tables["coach_proposals"]!.find((row) => kind(row) === undefined)!["id"] as string, context.tables["coach_proposals"]!.find((row) => kind(row) === "log")!["id"] as string];
    const said = async () => (await conversationFor(context.store, context.replies, undefined))?.theyWrote.map((entry) => entry.text) ?? [];
    await applyRequest(context.deps, { proposalId: plan });
    await undoRequest(context.undoDeps, { proposalId: plan });
    expect(await said()).toEqual([]);
    await applyRequest(context.deps, { proposalId: log });
    expect(await said()).toEqual(["Did bench 3x5 at 80, and I'm away that week"]);
  });

  it("is left in the next note when what was put back cannot be read, which is better than a note written with no conversation", async () => {
    const { undoDeps, replies, store, proposalId } = await applied();
    await undoRequest(undoDeps, { proposalId });
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const unread = { ...replies, undone: async () => { throw new Error("boom"); } };
    expect((await conversationFor(store, unread, undefined))?.theyWrote.map((entry) => entry.text)).toEqual(["I'm away that week and have no gym"]);
    vi.restoreAllMocks();
  });
});

describe("removing a workout the athlete saved", () => {
  const DAY = "2027-01-17";
  const TOLD = "Bench 3 sets of 5 at 80";
  const told = JSON.stringify({ date: DAY, time: null, title: "Chest", cardio: [], notes: null, exercises: [{ name: "bench", slug: "bench-press-flat", sets: [{ count: 3, reps: 5, kg: 80, seconds: null, metres: null, rpe: null }] }] });

  async function shown() {
    const context = await setup();
    context.ask.mockImplementation(async (_config, call) => answer(call.system === WORKOUT_LOG_SYSTEM ? told : JSON.stringify({ changes: [], unclear: [], did: true })));
    await tellRequest(context.deps, { text: TOLD });
    return { ...context, proposalId: context.tables["coach_proposals"]![0]!["id"] as string };
  }

  async function saved() {
    const context = await shown();
    expect(await applyRequest(context.deps, { proposalId: context.proposalId })).toEqual({ status: 200, body: { kind: "applied", undoable: true } });
    return context;
  }

  it("is saved without a way to remove it when the session it was saved as could not be kept, and then cannot be removed from the card", async () => {
    const { deps, replies, undoDeps, removed, proposalId } = await shown();
    const unrecorded = { ...deps, replies: { ...replies, keepSaved: async () => { throw new Error("database is down"); } } };
    expect(await applyRequest(unrecorded, { proposalId })).toEqual({ status: 200, body: { kind: "applied", undoable: false } });
    expect(await undoRequest(undoDeps, { proposalId })).toEqual({ status: 200, body: { kind: "cannot" } });
    expect(removed).toEqual([]);
  });

  it("is not removed from a card that was never marked saved, though its session was written", async () => {
    const { deps, replies, undoDeps, removed, proposalId } = await shown();
    const undecided = { ...deps, replies: { ...replies, decide: async () => { throw new Error("database is down"); } } };
    expect((await applyRequest(undecided, { proposalId })).body).toEqual({ kind: "applied", undoable: true });
    expect(await undoRequest(undoDeps, { proposalId })).toEqual({ status: 200, body: { kind: "cannot" } });
    expect(removed).toEqual([]);
  });

  const logCards = (tables: Record<string, Record<string, unknown>[]>) => tables["coach_proposals"]!.filter((row) => (row["items"] as { kind?: string }[])[0]?.kind === "log");

  it("moves its session to the Trash, keeps that it was put back, and leaves the plan and what they told the coach as they are", async () => {
    const { undoDeps, removed, db, tables, proposalId } = await saved();
    const [sessionId] = [...db.sessions.keys()];
    const state = JSON.stringify(tables["coach_state"]);
    const answered = await undoRequest(undoDeps, { proposalId });
    expect(answered).toEqual({ status: 200, body: { kind: "undone", returned: expect.any(String) } });
    expect(removed).toEqual([sessionId]);
    expect(db.sessions.get(sessionId!)!.deleted).toBe(true);
    expect(tables["coach_memory"]!.filter((row) => row["topic"] === "coach-undone").map((row) => row["data"])).toEqual([{ proposalId, statementId: expect.any(String), sessionId }]);
    expect(JSON.stringify(tables["coach_state"])).toBe(state);
    expect(tables["coach_proposals"]![0]).toMatchObject({ status: "approved" });
  });

  it("brings the workout back as a card to save, from the same words and figures, and asks no model and counts no spend", async () => {
    const { undoDeps, ask, tables, replies, proposalId } = await saved();
    const calls = ask.mock.calls.length;
    const spend = () => JSON.stringify(tables["coach_memory"]!.filter((row) => row["kind"] === "action"));
    const before = spend();
    const returned = returnedBy(await undoRequest(undoDeps, { proposalId }));
    expect(returned).not.toBe(proposalId);
    expect(ask.mock.calls.length).toBe(calls);
    expect(spend()).toBe(before);
    const [first, card] = [await replies.logProposal(proposalId), await replies.logProposal(returned)];
    expect(card).toMatchObject({ status: "pending", statementId: first!.statementId, hash: first!.hash, log: first!.log, unmatched: first!.unmatched, incomplete: first!.incomplete, warnings: first!.warnings });
    expect(logCards(tables)).toHaveLength(2);
    expect(await replies.savedFor(returned)).toBeNull();
  });

  it("keeps on the card what the reading left out and what the checks said, as the first had them", async () => {
    const context = await setup();
    const { deps, undoDeps, replies } = context;
    const log = { date: DAY, time: null, title: "Chest", notes: null, cardio: [], exercises: [{ slug: "bench-press-flat", sets: [{ reps: 5, kg: 80, seconds: null, metres: null, rpe: null }] }] };
    const made = await replies.keepLog({ log, unmatched: ["Bar muscle-ups 5 \u00d7 3"], incomplete: ["Face pulls"], warnings: ["The last set is heavier than the record backs."], statementId: "statement-1", costUsd: 0 });
    expect(await applyRequest(deps, { proposalId: made.proposalId })).toMatchObject({ body: { kind: "applied", undoable: true } });
    const returned = returnedBy(await undoRequest(undoDeps, { proposalId: made.proposalId }));
    expect(await replies.logProposal(returned)).toMatchObject({
      status: "pending", statementId: "statement-1", unmatched: ["Bar muscle-ups 5 \u00d7 3"], incomplete: ["Face pulls"], warnings: ["The last set is heavier than the record backs."],
    });
  });

  it("saves the card it came back as as a workout of its own, leaving the removed one in the Trash, and can be put back in turn", async () => {
    const { undoDeps, deps, db, tables, proposalId } = await saved();
    const returned = returnedBy(await undoRequest(undoDeps, { proposalId }));
    expect(await applyRequest(deps, { proposalId: returned })).toEqual({ status: 200, body: { kind: "applied", undoable: true } });
    expect([...db.sessions.values()].map((session) => session.deleted)).toEqual([true, false]);
    const again = returnedBy(await undoRequest(undoDeps, { proposalId: returned }));
    expect(new Set([proposalId, returned, again]).size).toBe(3);
    expect(logCards(tables)).toHaveLength(3);
    expect([...db.sessions.values()].map((session) => session.deleted)).toEqual([true, true]);
  });

  it("is removed once: asked again it is already removed, says which card stands in its place, and nothing more is done", async () => {
    const { undoDeps, removed, tables, proposalId } = await saved();
    const first = await undoRequest(undoDeps, { proposalId });
    expect(await undoRequest(undoDeps, { proposalId })).toEqual(first);
    expect(removed).toHaveLength(1);
    expect(logCards(tables)).toHaveLength(2);
  });

  it("is removed all the same when the card cannot be made, and the card put back can be shown again by asking again", async () => {
    const { undoDeps, replies, removed, tables, db, proposalId } = await saved();
    const keeping = { ...undoDeps, replies: { ...replies, keepLog: async () => { throw new Error("database is down"); } } };
    expect(await undoRequest(keeping, { proposalId })).toEqual({ status: 200, body: { kind: "undone" } });
    expect(removed).toHaveLength(1);
    expect([...db.sessions.values()].filter((session) => !session.deleted)).toHaveLength(0);
    expect(logCards(tables)).toHaveLength(1);
    // Asked again with the store working, it is a card to save, and nothing is removed twice.
    const shown = await undoRequest(undoDeps, { proposalId });
    expect(shown).toEqual({ status: 200, body: { kind: "undone", returned: expect.any(String) } });
    expect(removed).toHaveLength(1);
    expect(logCards(tables)).toHaveLength(2);
    // A card that cannot be made when asked to show it again is an answer that failed, and nothing is changed.
    const none = await undoRequest({ ...undoDeps, replies: { ...replies, keepLog: async () => { throw new Error("database is down"); } } }, { proposalId });
    expect(none).toEqual({ status: 503, body: { kind: "failed", code: "not_kept" } });
  });

  it("makes no card when it could not be marked as put back, which would stand beside the saved one", async () => {
    const { undoDeps, replies, tables, proposalId } = await saved();
    const unmarked = { ...undoDeps, replies: { ...replies, keepUndone: async () => { throw new Error("database is down"); } } };
    expect(await undoRequest(unmarked, { proposalId })).toEqual({ status: 200, body: { kind: "undone" } });
    expect(logCards(tables)).toHaveLength(1);
  });

  it("is left saved, and says so, when the session could not be moved", async () => {
    const { undoDeps, tables, proposalId } = await saved();
    expect(await undoRequest({ ...undoDeps, removeSession: async () => false }, { proposalId })).toEqual({ status: 503, body: { kind: "failed", code: "not_kept" } });
    expect(tables["coach_memory"]!.filter((row) => row["topic"] === "coach-undone")).toEqual([]);
  });

  it("says it could not be put back when a read throws", async () => {
    const { undoDeps, replies, proposalId } = await saved();
    const broken = { ...undoDeps, replies: { ...replies, savedFor: async () => { throw new Error("boom"); } } };
    expect(await undoRequest(broken, { proposalId })).toEqual({ status: 503, body: { kind: "failed", code: "not_kept" } });
  });

  it("is not removed when it was never saved: a card still open, or one they declined, has no session", async () => {
    const context = await setup();
    context.ask.mockImplementation(async (_config, call) => answer(call.system === WORKOUT_LOG_SYSTEM ? told : JSON.stringify({ changes: [], unclear: [], did: true })));
    await tellRequest(context.deps, { text: TOLD });
    const proposalId = context.tables["coach_proposals"]![0]!["id"] as string;
    expect(await undoRequest(context.undoDeps, { proposalId })).toEqual({ status: 200, body: { kind: "cannot" } });
    await context.replies.decide(proposalId, "rejected");
    expect(await undoRequest(context.undoDeps, { proposalId })).toEqual({ status: 200, body: { kind: "cannot" } });
    expect(context.removed).toEqual([]);
  });

  it("is the card it came back as when told again after it was removed, and not a third, nor said to be saved already", async () => {
    const { undoDeps, deps, db, tables, proposalId } = await saved();
    const returned = returnedBy(await undoRequest(undoDeps, { proposalId }));
    const again = await tellRequest(deps, { text: TOLD });
    expect(again.body).toEqual({ kind: "log", already: true, status: "pending" });
    const cards = tables["coach_proposals"]!.filter((row) => (row["items"] as { kind?: string }[])[0]?.kind === "log");
    expect(cards).toHaveLength(2);
    expect(cards.find((row) => row["id"] !== proposalId)!["id"]).toBe(returned);
    expect(await applyRequest(deps, { proposalId: returned })).toEqual({ status: 200, body: { kind: "applied", undoable: true } });
    expect([...db.sessions.values()].filter((session) => !session.deleted)).toHaveLength(1);
  });

  it("removes the session of the card it is on, and not another workout's", async () => {
    const { undoDeps, deps, ask, removed, db, tables, proposalId } = await saved();
    const other = JSON.stringify({ date: DAY, time: null, title: "Legs", cardio: [], notes: null, exercises: [{ name: "squat", slug: "back-squat-high-bar", sets: [{ count: 3, reps: 5, kg: 100, seconds: null, metres: null, rpe: null }] }] });
    ask.mockImplementation(async (_config, call) => answer(call.system === WORKOUT_LOG_SYSTEM ? other : JSON.stringify({ changes: [], unclear: [], did: true })));
    await tellRequest(deps, { text: "Squat 3x5 at 100" });
    const second = tables["coach_proposals"]!.find((row) => row["id"] !== proposalId)!["id"] as string;
    await applyRequest(deps, { proposalId: second });
    const sessions = [...db.sessions.keys()];
    expect(sessions).toHaveLength(2);
    await undoRequest(undoDeps, { proposalId });
    const firstSession = (await deps.replies.savedFor(proposalId))!.sessionId;
    const secondSession = (await deps.replies.savedFor(second))!.sessionId;
    expect(firstSession).not.toBe(secondSession);
    expect(removed).toEqual([firstSession]);
    expect(await deps.replies.wasUndone(second)).toBe(false);
    expect([...db.sessions.values()].filter((session) => session.deleted)).toHaveLength(1);
    expect(db.sessions.get(secondSession)!.deleted).toBe(false);
  });

  it("is told again while it stands as the one workout already saved", async () => {
    const { deps } = await saved();
    expect((await tellRequest(deps, { text: TOLD })).body).toEqual({ kind: "log", already: true, status: "approved" });
  });
});

describe("what is kept to put things back", () => {
  it("is read back for the proposal it was kept for, and listed for the page", async () => {
    const context = await setup();
    const proposalId = idOf(await tellRequest(context.deps, { text: "I'm away that week and have no gym" }));
    await applyRequest(context.deps, { proposalId });
    expect(await context.replies.undoFor(proposalId)).toMatchObject({ proposalId, statementId: expect.any(String), plan: { set: {}, remove: expect.any(Array), season: { head: headOf(roadmap.roadmap).id } } });
    expect(await context.replies.undoFor("other")).toBeNull();
    expect(await context.replies.undoable("1970-01-01T00:00:00Z", 10)).toEqual([proposalId]);
    expect(await context.replies.undone("1970-01-01T00:00:00Z", 10)).toEqual([]);
    expect(await context.replies.wasUndone(proposalId)).toBe(false);
    await undoRequest(context.undoDeps, { proposalId });
    expect(await context.replies.undone("1970-01-01T00:00:00Z", 10)).toEqual([{ proposalId, statementId: expect.any(String), sessionId: null, recordedAt: expect.any(String) }]);
    expect(await context.replies.wasUndone(proposalId)).toBe(true);
  });

  it("is read from the newest entry kept for a proposal, and not from an entry of another kind", async () => {
    const context = await setup();
    const proposalId = idOf(await tellRequest(context.deps, { text: "I'm away that week and have no gym" }));
    await applyRequest(context.deps, { proposalId });
    const [row] = context.tables["coach_memory"]!.filter((entry) => entry["topic"] === "coach-undo");
    const { seal: _seal, proposalId: _id, statementId, ...plan } = row!["data"] as Record<string, unknown> & UndoPlan;
    void _seal; void _id;
    const sealedWith = (after: string) => ({ proposalId, statementId, ...plan, after, seal: sealOf(KEY, proposalId, { ...plan, after }) });
    context.tables["coach_memory"]!.push({ ...row!, id: "newer", recorded_at: "2099-01-01T00:00:00.000Z", data: sealedWith("newer:key") });
    context.tables["coach_memory"]!.push({ ...row!, id: "older", recorded_at: "2000-01-01T00:00:00.000Z", data: sealedWith("older:key") });
    expect((await context.replies.undoFor(proposalId))!.plan.after).toBe("newer:key");
    context.tables["coach_memory"]!.push({ ...row!, id: "foreign", kind: "statement", data: { ...sealedWith("x"), proposalId: "other-proposal", seal: sealOf(KEY, "other-proposal", { ...plan, after: "x" }) } });
    expect(await context.replies.undoable("1970-01-01T00:00:00Z", 10)).toEqual([proposalId, proposalId, proposalId]);
    expect(await context.replies.undoFor("other-proposal")).toBeNull();
  });

  it("is not read from an entry that is damaged", async () => {
    const context = await setup();
    const proposalId = idOf(await tellRequest(context.deps, { text: "I'm away that week and have no gym" }));
    await applyRequest(context.deps, { proposalId });
    const row = context.tables["coach_memory"]!.find((entry) => entry["topic"] === "coach-undo")!;
    (row["data"] as Record<string, unknown>)["after"] = 7;
    expect(await context.replies.undoFor(proposalId)).toBeNull();
    expect(await context.replies.undoable("1970-01-01T00:00:00Z", 10)).toEqual([]);
  });

  it("is refused when the ledger cannot be read or written", async () => {
    const context = await setup();
    context.failing.add("coach_memory");
    await expect(context.replies.undoFor("x")).rejects.toThrow("could not be read or kept");
    await expect(context.replies.undone("1970-01-01T00:00:00Z", 5)).rejects.toThrow("could not be read or kept");
    await expect(context.replies.wasUndone("x")).rejects.toThrow("could not be read or kept");
    await expect(context.replies.savedFor("x")).rejects.toThrow("could not be read or kept");
    await expect(context.replies.keepUndone({ proposalId: "x", statementId: null, sessionId: null })).rejects.toThrow("could not be read or kept");
  });
});

describe("a record of how to put a change back that the athlete wrote themselves", () => {
  async function applied() {
    const context = await setup();
    const proposalId = idOf(await tellRequest(context.deps, { text: "I'm away that week and have no gym" }));
    await applyRequest(context.deps, { proposalId });
    const row = context.tables["coach_memory"]!.find((entry) => entry["topic"] === "coach-undo")!;
    return { ...context, proposalId, row, data: row["data"] as Record<string, unknown> };
  }
  const forged = (data: Record<string, unknown>, over: Record<string, unknown> = {}) => ({ ...data, ...over });

  it("is sealed by the server when it is kept, and what the seal covers is the proposal and the plan", async () => {
    const { data, proposalId } = await applied();
    const { seal, proposalId: _id, statementId: _statement, ...plan } = data;
    void _id; void _statement;
    expect(seal).toBe(sealOf(KEY, proposalId, plan as unknown as UndoPlan));
    expect(seal).not.toBe(sealOf("another-key", proposalId, plan as unknown as UndoPlan));
    expect(seal).not.toBe(sealOf(KEY, "another-proposal", plan as unknown as UndoPlan));
  });

  it("is not read, and puts nothing back, when it has no seal, a seal from another key, or a plan that is not the one sealed", async () => {
    for (const change of [{ seal: undefined }, { seal: sealOf("another-key", "x", { set: {}, remove: [], season: null, after: "a" }) }, { seal: 5 }, { set: { goals: { main: "anything" } } }] as Record<string, unknown>[]) {
      const { undoDeps, replies, row, data, proposalId, store, tables } = await applied();
      row["data"] = forged(data, change);
      const kept = JSON.stringify(tables["coach_state"]);
      expect(await replies.undoFor(proposalId), JSON.stringify(change)).toBeNull();
      expect(await replies.undoable("1970-01-01T00:00:00Z", 10)).toEqual([]);
      expect(await undoRequest(undoDeps, { proposalId })).toEqual({ status: 200, body: { kind: "cannot" } });
      expect(JSON.stringify(tables["coach_state"])).toBe(kept);
      expect((await store.state())!.intake).toEqual((JSON.parse(kept)[0] as { intake: unknown }).intake);
    }
  });

  it("is not made to put anything back by a plan the athlete wrote for the state as it is, with no change of the server's behind it", async () => {
    const context = await setup();
    const state = (await context.store.state())!;
    const plan = { set: { goals: { main: "anything" } }, remove: [], season: null, after: heldKey({ intake: state.intake, roadmap: state.roadmap }) };
    context.tables["coach_memory"]!.push({ id: "forged", user_id: A, kind: "observation", topic: "coach-undo", source: "app", recorded_at: "2099-01-01T00:00:00.000Z", data: { proposalId: "made-up", statementId: null, ...plan, seal: "0".repeat(64) } });
    const kept = JSON.stringify(context.tables["coach_state"]);
    expect(await undoRequest(context.undoDeps, { proposalId: "made-up" })).toEqual({ status: 200, body: { kind: "cannot" } });
    expect(JSON.stringify(context.tables["coach_state"])).toBe(kept);
  });

  it("does not hide the one that is sealed: a newer row that is not does not stand in front of it", async () => {
    const { undoDeps, replies, row, data, proposalId, tables } = await applied();
    tables["coach_memory"]!.push({ ...row, id: "forged", recorded_at: "2099-01-01T00:00:00.000Z", data: { ...data, seal: "0".repeat(64) } });
    expect((await replies.undoFor(proposalId))!.plan.after).toBe(data["after"]);
    expect(await replies.undoable("1970-01-01T00:00:00Z", 10)).toEqual([proposalId]);
    expect(await undoRequest(undoDeps, { proposalId })).toEqual({ status: 200, body: { kind: "undone" } });
  });

  it("is applied without a way back when the server has no key to seal it with, and what was sealed is not read without one", async () => {
    const context = await setup();
    const keyless = { ...context.deps, replies: replyStore(context.client, context.client, A) };
    const proposalId = idOf(await tellRequest(context.deps, { text: "I'm away that week and have no gym" }));
    expect(await applyRequest(keyless, { proposalId })).toEqual({ status: 200, body: { kind: "applied", undoable: false } });
    expect(context.tables["coach_memory"]!.filter((row) => row["topic"] === "coach-undo")).toEqual([]);
    context.ask.mockResolvedValueOnce(answer(reading([{ kind: "runs", runs: [{ date: "2027-01-20", text: "2 km conversational" }] }])));
    const other = idOf(await tellRequest(context.deps, { text: "My run on Wednesday is 2 km conversational" }));
    await applyRequest(context.deps, { proposalId: other });
    expect(await context.replies.undoFor(other)).not.toBeNull();
    expect(await keyless.replies.undoFor(other)).toBeNull();
    expect(await keyless.replies.undoable("1970-01-01T00:00:00Z", 10)).toEqual([]);
  });
});
