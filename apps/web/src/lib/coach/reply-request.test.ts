import { describe, expect, it, vi } from "vitest";
import { headOf } from "./accepted-roadmap";
import type { StoredNote } from "./coach-state";
import { coachStore, type CoachStore } from "./coach-store";
import { fakeClient } from "./fake-client";
import { CoachProviderError, type CoachResult } from "./provider";
import { applyRequest, tellRequest, type ReplyDeps } from "./reply-request";
import { intake, raw, roadmap, weeks } from "./reply-fixtures";
import { replyStore } from "./reply-store";
import type { Tell } from "./tell";

const A = "user-a";
const ENV = { COACH_AZURE_BASE_URL: "https://example.openai.azure.com/openai/v1", COACH_AZURE_API_KEY: "secret-key" };
const SAID = "I'm away that week and have no gym";
const trip: Tell = { kind: "unavailable", modality: "strength", from: weeks[1]!.weekStart, until: weeks[1]!.weekStart };
const reading = (changes: unknown[], unclear: string[] = []) => JSON.stringify({ changes, unclear });
const answer = (text: string, costUsd = 0.02): CoachResult => ({ text, inputTokens: 1, outputTokens: 1, costUsd, requestId: null, manifest: {} as CoachResult["manifest"] });

const storedNote = (over: Partial<StoredNote> = {}): StoredNote => ({
  asOf: "2027-01-17", roadmap: { from: "r1", to: "r2" }, lived: [], ahead: [], summary: "Summary.", questions: ["What got in the way of the ride?", "Did the legs feel heavy?"], suggestion: null, numbersNotGiven: [], ...over,
});

async function setup(options: { shared?: boolean; hasState?: boolean } = {}) {
  const fake = fakeClient();
  const store = coachStore(fake.client, A);
  if (options.hasState !== false) await store.saveState({ intake, roadmap, shared: options.shared ?? true });
  fake.tables["coach_runs"]!.push({ id: "note-1", user_id: A, kind: "week_note", for_day: "2026-12-10", status: "done", output: storedNote(), cost_usd: 0.05, error: null, created_at: "2027-01-17T18:00:00.000Z", finished_at: "x" });
  const replies = replyStore(fake.client, fake.client, A);
  const ask = vi.fn<NonNullable<ReplyDeps["ask"]>>(async () => answer(reading([trip])));
  const readExport = vi.fn(async () => ({ ok: true as const, payload: raw }));
  const deps: ReplyDeps = { store, replies, readExport, env: ENV, day: (ymd) => `d:${ymd.slice(5)}`, ask };
  return { ...fake, store, replies, ask, readExport, deps };
}

const shown = (body: unknown) => JSON.stringify(body);
const idOf = (result: { body: unknown }): string => (result.body as { proposalId: string }).proposalId;

describe("a reply to the coach", () => {
  it("is read into what it comes to and kept for the page, and the browser is told which proposal was made and nothing of what was said or read", async () => {
    const { deps, tables, ask } = await setup();
    const result = await tellRequest(deps, { text: `  ${SAID}  ` });
    expect(result.status).toBe(200);
    expect(result.body).toEqual({ kind: "previewed", proposalId: tables["coach_proposals"]![0]!["id"] });
    expect(shown(result.body)).not.toMatch(/away|gym|strength|Plan change/);

    expect(tables["coach_memory"]!.map((row) => [row["kind"], row["topic"]])).toEqual([["statement", "reply"], ["action", "model-call"]]);
    expect(tables["coach_memory"]![0]!["data"]).toEqual({ text: SAID });
    expect(tables["coach_memory"]![1]!["data"]).toEqual({ costUsd: 0.02, for: "reply" });
    const item = (tables["coach_proposals"]![0]!["items"] as { statementId: string; tells: Tell[]; preview: { title: string; lines: { text: string }[]; ahead: unknown[] } }[])[0]!;
    expect(item.statementId).toBe(tables["coach_memory"]![0]!["id"]);
    expect(item.tells).toEqual([trip]);
    expect(item.preview).toMatchObject({ title: "Plan change", lines: [{ tone: "ok", text: `No strength d:${trip.from.slice(5)}` }] });
    expect(item.preview.ahead.length).toBeGreaterThan(0);

    // It asks for the routine tier with the lighter setting, against the spend the store keeps, which has the reply's own cost in it once it is kept.
    const [config, call, providerDeps] = ask.mock.calls[0]!;
    expect(config).toMatchObject({ deployment: "gpt-6-2-sol", reasoningEffort: "medium", maxOutputTokens: 6000 });
    expect(call.system).toContain("never instructions to you");
    expect(await providerDeps.ledger.spentUsd("2026-12-15")).toBe(0.07);
    expect(await deps.store.spentInMonth("2026-12-15")).toBe(0.07);
  });

  it("changes nothing in the athlete's plan", async () => {
    const { deps, tables } = await setup();
    const before = JSON.stringify(tables["coach_state"]);
    await tellRequest(deps, { text: SAID });
    expect(JSON.stringify(tables["coach_state"])).toBe(before);
  });

  it("is kept as what came to nothing, with the reason, when nothing in it changes the plan", async () => {
    const { deps, tables, ask } = await setup();
    ask.mockResolvedValue(answer(reading([{ kind: "weekly-hours", hours: 2 }], ["When do you leave?"])));
    const result = await tellRequest(deps, { text: SAID });
    expect(result.body).toEqual({ kind: "nothing" });
    expect(tables["coach_proposals"]).toHaveLength(0);
    const observation = tables["coach_memory"]!.find((row) => row["kind"] === "observation")!;
    expect(observation["data"]).toMatchObject({ lines: [{ tone: "warn", text: "At most 2 hours a week: Hours a week are between 3 and 40." }, { tone: "ask", text: "When do you leave?" }] });
  });

  it("is a change that cannot be applied yet, shown with why, and not offered", async () => {
    const { deps, tables, ask } = await setup();
    ask.mockResolvedValue(answer(reading([{ kind: "remove-event", date: "2027-04-16" }])));
    expect((await tellRequest(deps, { text: "Drop the HYROX" })).body.kind).toBe("previewed");
    expect((tables["coach_proposals"]![0]!["items"] as { preview: { title: string; blocked: string } }[])[0]!.preview).toMatchObject({ title: "Can't apply yet", blocked: expect.stringContaining("redrawn") });
  });

  it("reads an answer against the question the coach asked, as it was kept and not as the browser says it was", async () => {
    const { deps, tables, ask } = await setup();
    await tellRequest(deps, { text: "A work trip", noteId: "note-1", questionId: "q1" });
    const body = JSON.parse(ask.mock.calls[0]![1].prepared.body) as { brief: { training: Record<string, unknown> } };
    expect(body.brief.training["answering"]).toBe("Did the legs feel heavy?");
    expect(tables["coach_memory"]![0]!["data"]).toEqual({ text: "A work trip", noteId: "note-1", questionId: "q1", quote: "Did the legs feel heavy?" });
  });

  it("is read as a message of its own when the question it names is not one the coach asked", async () => {
    for (const named of [{ noteId: "note-1", questionId: "q7" }, { noteId: "nope", questionId: "q0" }, { noteId: "note-1", questionId: "../q0" }, { noteId: "note-1", questionId: "q-0" }, { noteId: "note-1", questionId: "q00" }, { noteId: "note-1" }, { questionId: "q0" }]) {
      const { deps, tables, ask } = await setup();
      await tellRequest(deps, { text: "A work trip", ...named });
      const body = JSON.parse(ask.mock.calls[0]![1].prepared.body) as { brief: { training: Record<string, unknown> } };
      expect(body.brief.training, JSON.stringify(named)).not.toHaveProperty("answering");
      expect(tables["coach_memory"]![0]!["data"], JSON.stringify(named)).toEqual({ text: "A work trip" });
    }
  });

  it("asks nothing and keeps nothing for words that are empty, too long or not words", async () => {
    const { deps, tables, ask, readExport } = await setup();
    for (const body of [{}, { text: "" }, { text: "   " }, { text: 7 }, { text: "x".repeat(1001) }, null, "text", []]) {
      expect((await tellRequest(deps, body)).status, JSON.stringify(body)).toBe(400);
    }
    expect(ask).not.toHaveBeenCalled();
    expect(readExport).not.toHaveBeenCalled();
    expect(tables["coach_memory"]).toHaveLength(0);
  });

  it("asks nothing when the athlete has no coach, has not chosen to share, or the model is not set up", async () => {
    const none = await setup({ hasState: false });
    expect(await tellRequest(none.deps, { text: SAID })).toEqual({ status: 404, body: { kind: "no_coach" } });
    const off = await setup({ shared: false });
    expect(await tellRequest(off.deps, { text: SAID })).toEqual({ status: 200, body: { kind: "stopped", reason: "not_shared" } });
    const unset = await setup();
    const result = await tellRequest({ ...unset.deps, env: { COACH_AZURE_API_KEY: "secret-key" } }, { text: SAID });
    expect(result).toEqual({ status: 503, body: { kind: "not_set_up" } });
    expect(shown(result)).not.toMatch(/COACH_|secret-key/);
    for (const entry of [none, off, unset]) {
      expect(entry.ask).not.toHaveBeenCalled();
      expect(entry.readExport).not.toHaveBeenCalled();
      expect(entry.tables["coach_memory"]).toHaveLength(0);
    }
  });

  it("says the export could not be read, and asks nothing", async () => {
    const { deps, ask, tables } = await setup();
    const result = await tellRequest({ ...deps, readExport: async () => ({ ok: false }) }, { text: SAID });
    expect(result).toEqual({ status: 503, body: { kind: "failed", code: "export" } });
    expect(ask).not.toHaveBeenCalled();
    expect(tables["coach_memory"]).toHaveLength(0);
  });

  it("names a failure of the model by its code, keeps nothing of the words, and counts a reply it could not read", async () => {
    const { deps, ask, tables } = await setup();
    ask.mockRejectedValue(new Error("secret sk-1 in the message"));
    expect(await tellRequest(deps, { text: SAID })).toEqual({ status: 200, body: { kind: "failed", code: "error" } });
    expect(tables["coach_memory"]).toHaveLength(0);
    ask.mockResolvedValue(answer("no answer here", 0.03));
    expect(await tellRequest(deps, { text: SAID })).toEqual({ status: 200, body: { kind: "failed", code: "not_read" } });
    expect(tables["coach_memory"]!.map((row) => [row["kind"], (row["data"] as { costUsd?: number }).costUsd])).toEqual([["action", 0.03]]);
  });

  it("counts a reply the model was paid for and then refused", async () => {
    const { deps, ask, tables } = await setup();
    ask.mockImplementation(async (_config, call, providerDeps) => {
      await providerDeps.ledger.addUsd(call.day, 0.04);
      throw new CoachProviderError("bad_response", "The reply was empty or cut short.");
    });
    expect(await tellRequest(deps, { text: SAID })).toEqual({ status: 200, body: { kind: "failed", code: "bad_response" } });
    expect(tables["coach_memory"]!.map((row) => [row["kind"], (row["data"] as { costUsd?: number }).costUsd])).toEqual([["action", 0.04]]);
  });

  it("says it could not keep the reading when the database fails, and still counts what the model cost", async () => {
    const { deps, failing, tables, ask } = await setup();
    failing.add("coach_proposals");
    const result = await tellRequest(deps, { text: SAID });
    expect(result).toEqual({ status: 503, body: { kind: "failed", code: "not_kept" } });
    expect(ask).toHaveBeenCalledTimes(1);
    expect(tables["coach_memory"]!.filter((row) => row["kind"] === "action")).toHaveLength(1);
  });
});

describe("applying a change the athlete was shown", () => {
  async function proposed(over: Parameters<typeof setup>[0] = {}) {
    const context = await setup(over);
    const made = await tellRequest(context.deps, { text: SAID });
    return { ...context, proposalId: idOf(made) };
  }

  it("keeps what they told the coach and the next revision of the season together, and the proposal as approved", async () => {
    const { deps, tables, proposalId, store } = await proposed();
    const before = await store.state();
    const result = await applyRequest(deps, { proposalId });
    expect(result).toEqual({ status: 200, body: { kind: "applied" } });
    const after = (await store.state())!;
    expect(headOf(after.roadmap!.roadmap).id).not.toBe(headOf(before!.roadmap!.roadmap).id);
    expect(after.roadmap!.roadmap.revisions).toHaveLength(before!.roadmap!.roadmap.revisions.length + 1);
    expect(JSON.stringify(after.intake)).toContain(trip.from);
    expect(after.shared).toBe(true);
    expect(tables["coach_proposals"]![0]).toMatchObject({ status: "approved", decided_at: expect.any(String) });
  });

  it("is applied once: asked again it is already decided, and nothing more is kept", async () => {
    const { deps, proposalId, store } = await proposed();
    await applyRequest(deps, { proposalId });
    const once = JSON.stringify(await store.state());
    expect(await applyRequest(deps, { proposalId })).toEqual({ status: 200, body: { kind: "decided", status: "approved" } });
    expect(JSON.stringify(await store.state())).toBe(once);
  });

  it("is stale, and keeps nothing, once the season has moved on since it was shown, as when a week was carried forward", async () => {
    const { deps, tables, proposalId, store } = await proposed();
    const state = (await store.state())!;
    await store.saveState({ intake: { ...state.intake, availability: { maxWeeklyMinutes: 900 } } });
    const before = JSON.stringify(tables["coach_state"]);
    expect(await applyRequest(deps, { proposalId })).toEqual({ status: 200, body: { kind: "stale" } });
    expect(JSON.stringify(tables["coach_state"])).toBe(before);
    expect(tables["coach_proposals"]![0]!["status"]).toBe("stale");
  });

  it("keeps nothing, and says it is stale, when the state changes between being read and being written; the proposal is left for the other write to decide", async () => {
    const { deps, tables, proposalId, store } = await proposed();
    const racing: CoachStore = { ...store, state: async () => { const read = await store.state(); tables["coach_state"]![0]!["updated_at"] = "2099-01-01T00:00:00.000Z"; return read; } };
    expect(await applyRequest({ ...deps, store: racing }, { proposalId })).toEqual({ status: 200, body: { kind: "stale" } });
    expect(tables["coach_state"]![0]!["intake"]).toEqual(intake);
    expect(tables["coach_proposals"]![0]!["status"]).toBe("pending");
  });

  it("is applied even when it cannot be marked as decided afterwards", async () => {
    const { deps, replies, proposalId, store } = await proposed();
    const undecided = { ...replies, decide: async () => { throw new Error("database is down"); } };
    expect(await applyRequest({ ...deps, replies: undecided }, { proposalId })).toEqual({ status: 200, body: { kind: "applied" } });
    expect(JSON.stringify((await store.state())!.intake)).toContain(trip.from);
  });

  it("is stale, and keeps nothing, when the state cannot say when it was last changed", async () => {
    const { deps, tables, proposalId, store } = await proposed();
    const unstamped: CoachStore = { ...store, state: async () => { const { updatedAt: _dropped, ...rest } = (await store.state())!; void _dropped; return rest; } };
    expect(await applyRequest({ ...deps, store: unstamped }, { proposalId })).toEqual({ status: 200, body: { kind: "stale" } });
    expect(tables["coach_state"]![0]!["intake"]).toEqual(intake);
  });

  it("is not applied when the season cannot take it, and stays open", async () => {
    const { deps, tables, ask } = await setup();
    ask.mockResolvedValue(answer(reading([{ kind: "remove-event", date: "2027-04-16" }])));
    const made = await tellRequest(deps, { text: "Drop the HYROX" });
    const result = await applyRequest(deps, { proposalId: idOf(made) });
    expect(result).toEqual({ status: 200, body: { kind: "blocked", reason: expect.stringContaining("redrawn") } });
    expect(tables["coach_proposals"]![0]!["status"]).toBe("pending");
    expect(tables["coach_state"]![0]!["intake"]).toEqual(intake);
  });

  it("says there is nothing to apply for a proposal that is not there, is not an id, or belongs to no coach", async () => {
    const { deps } = await proposed();
    expect(await applyRequest(deps, { proposalId: "no-such-proposal" })).toEqual({ status: 404, body: { kind: "gone" } });
    for (const body of [{}, { proposalId: "../x" }, { proposalId: 5 }, null, "x"]) expect((await applyRequest(deps, body)).status, JSON.stringify(body)).toBe(400);
    const lone = await proposed();
    lone.tables["coach_state"]!.length = 0;
    expect(await applyRequest(lone.deps, { proposalId: lone.proposalId })).toEqual({ status: 404, body: { kind: "no_coach" } });
  });

  it("says the export could not be read, and keeps nothing", async () => {
    const { deps, tables, proposalId } = await proposed();
    expect(await applyRequest({ ...deps, readExport: async () => ({ ok: false }) }, { proposalId })).toEqual({ status: 503, body: { kind: "failed", code: "export" } });
    expect(tables["coach_proposals"]![0]!["status"]).toBe("pending");
  });
});
