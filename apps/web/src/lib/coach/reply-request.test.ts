import { describe, expect, it, vi } from "vitest";
import { headOf } from "./accepted-roadmap";
import type { StoredNote } from "./coach-state";
import { coachStore, type CoachStore } from "./coach-store";
import { fakeClient } from "./fake-client";
import { CoachProviderError, type CoachResult, type ProviderDeps } from "./provider";
import { REDRAW_FAILED } from "./reply";
import { applyRequest, tellRequest, type ReplyDeps } from "./reply-request";
import { hyroxRedraw, intake, moveHyrox, raw, REASON, roadmap, unusableRedraws, weeks } from "./reply-fixtures";
import { WEEK_GONE_BY } from "./reply-text";
import { replyStore } from "./reply-store";
import { ROADMAP_SYSTEM } from "./roadmap-ask";
import { syntheticExport } from "./synthetic-athlete";
import type { Tell } from "./tell";
import type { WeekLayout } from "./week-layout";
import { MIN_PROPOSAL_MS, REQUEST_BUDGET_MS } from "./write-note-request";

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
    expect((tables["coach_proposals"]![0]!["items"] as { preview: { title: string; blocked: string } }[])[0]!.preview).toMatchObject({ title: "Can't apply yet", blocked: REDRAW_FAILED });
    // The season was asked for once and the coach's answer was not one, and both calls are counted.
    expect(ask).toHaveBeenCalledTimes(2);
    expect(tables["coach_memory"]!.filter((row) => row["kind"] === "action").map((row) => row["data"])).toEqual([{ costUsd: 0.04, for: "reply" }]);
    expect(tables["coach_proposals"]![0]!["items"]).not.toContainEqual(expect.objectContaining({ redraw: expect.anything() }));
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
    expect(result).toEqual({ status: 200, body: { kind: "blocked", reason: REDRAW_FAILED } });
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

describe("a reply that moves an event", () => {
  const MOVED = "The HYROX is a week later";
  type Second = (call: Parameters<NonNullable<ReplyDeps["ask"]>>[1], providerDeps: ProviderDeps) => Promise<CoachResult>;
  const billing = async (call: { day: string }, providerDeps: ProviderDeps, result: CoachResult) => { await providerDeps.ledger.addUsd(call.day, result.costUsd); return result; };

  /** The athlete's reading of the words is the first call and the coach's drawing of the season the second, and each is billed as it is asked. */
  async function moving(second: Second = (call, providerDeps) => billing(call, providerDeps, answer(hyroxRedraw(), 0.1))) {
    const context = await setup();
    context.ask.mockImplementation(async (_config, call, providerDeps) => (call.system === ROADMAP_SYSTEM ? second(call, providerDeps) : billing(call, providerDeps, answer(reading(moveHyrox)))));
    return context;
  }
  const costs = (tables: Record<string, Record<string, unknown>[]>) => tables["coach_memory"]!.filter((row) => row["kind"] === "action").map((row) => row["data"]);
  const itemOf = (tables: Record<string, Record<string, unknown>[]>) => (tables["coach_proposals"]![0]!["items"] as { redraw?: { candidate: { phases: { id: string }[] }; because: unknown }; preview: { title: string; lines: { tone: string; text: string }[]; blocked: string | null; ahead: unknown[] | null } }[])[0]!;

  it("is drawn again by the coach, kept with the weeks it comes to and the coach's reason, and both calls are counted", async () => {
    const { deps, tables, ask } = await moving();
    const result = await tellRequest(deps, { text: MOVED });
    expect(result.body).toEqual({ kind: "previewed", proposalId: tables["coach_proposals"]![0]!["id"] });
    expect(shown(result.body)).not.toContain(REASON);
    const item = itemOf(tables);
    expect(item.preview).toMatchObject({ title: "Plan change", blocked: null });
    expect(item.preview.lines.map((line) => line.text)).toEqual(["Remove the event on d:04-16", "Add HYROX Open on d:04-23", REASON, expect.stringMatching(/^\d+ weeks change, through d:\d\d-\d\d\.$/)]);
    expect(item.preview.ahead!.length).toBeGreaterThan(0);
    expect(item.redraw).toMatchObject({ because: { athleteSaid: MOVED } });
    expect(item.redraw!.candidate.phases.map((phase) => phase.id)).toContain("n2");
    // The reading is the routine tier's short answer, and the season gets the output a revision needs and no more time than the request has, asked once.
    expect(ask).toHaveBeenCalledTimes(2);
    expect(ask.mock.calls[1]![0]).toMatchObject({ maxOutputTokens: 16_000, maxRetries: 0 });
    expect(ask.mock.calls[1]![0].timeoutMs).toBeLessThanOrEqual(120_000);
    expect(costs(tables)).toEqual([{ costUsd: 0.12, for: "reply" }]);
  });

  it("keeps what they told the coach and the season drawn for it together when it is applied, and asks no model", async () => {
    const { deps, tables, ask, store } = await moving();
    const proposalId = idOf(await tellRequest(deps, { text: MOVED }));
    const before = (await store.state())!;
    expect(await applyRequest(deps, { proposalId })).toEqual({ status: 200, body: { kind: "applied" } });
    const after = (await store.state())!;
    expect(ask).toHaveBeenCalledTimes(2);
    expect(((after.intake["goals"] as { events: { date: string }[] }).events).map((event) => event.date)).toEqual(["2027-04-23", "2027-06-06"]);
    const head = headOf(after.roadmap!.roadmap);
    expect(after.roadmap!.roadmap.revisions).toHaveLength(before.roadmap!.roadmap.revisions.length + 1);
    expect(head).toMatchObject({ parent: headOf(before.roadmap!.roadmap).id, because: { athleteSaid: MOVED } });
    expect(head.facts.events.map((event) => event.date)).toEqual(["2027-04-23", "2027-06-06"]);
    expect(head.intents.map((phase) => phase.id)).toContain("n1");
    expect(after.roadmap!.tradeoffs).toEqual([REASON]);
    expect(after.shared).toBe(true);
    expect(tables["coach_proposals"]![0]).toMatchObject({ status: "approved", decided_at: expect.any(String) });
  });

  it("is stale, and keeps nothing, when what they had told the coach or the season has changed since it was drawn", async () => {
    for (const change of ["intake", "season"] as const) {
      const { deps, tables, store } = await moving();
      const proposalId = idOf(await tellRequest(deps, { text: MOVED }));
      const state = (await store.state())!;
      if (change === "intake") await store.saveState({ intake: { ...state.intake, availability: { maxWeeklyMinutes: 900 } } });
      else {
        const head = headOf(state.roadmap!.roadmap);
        await store.saveState({ roadmap: { ...state.roadmap!, roadmap: { revisions: [...state.roadmap!.roadmap.revisions, { ...head, id: "r99", parent: head.id }] } } });
      }
      const kept = JSON.stringify(tables["coach_state"]);
      expect(await applyRequest(deps, { proposalId }), change).toEqual({ status: 200, body: { kind: "stale" } });
      expect(JSON.stringify(tables["coach_state"]), change).toBe(kept);
      expect(tables["coach_proposals"]![0]!["status"], change).toBe("stale");
    }
  });

  it("is not applied once the first week of the season is over, and stays open for the week's note to carry the season forward", async () => {
    const { deps, tables } = await moving();
    const proposalId = idOf(await tellRequest(deps, { text: MOVED }));
    const before = JSON.stringify(tables["coach_state"]);
    const later = { ...deps, readExport: async () => ({ ok: true as const, payload: syntheticExport({ asOf: "2027-01-24" }) }) };
    expect(await applyRequest(later, { proposalId })).toEqual({ status: 200, body: { kind: "blocked", reason: WEEK_GONE_BY } });
    expect(JSON.stringify(tables["coach_state"])).toBe(before);
    expect(tables["coach_proposals"]![0]!["status"]).toBe("pending");
  });

  it("is shown as one the season could not be redrawn for, with nothing to apply, and still counts both calls, when the coach's answer is refused or its call fails after it was billed", async () => {
    const outside = JSON.parse(hyroxRedraw()) as { phases: { from: string }[] };
    outside.phases[0]!.from = "2027-04-07";
    const refused = await moving((call, providerDeps) => billing(call, providerDeps, answer(hyroxRedraw({ phases: outside.phases }), 0.05)));
    expect((await tellRequest(refused.deps, { text: MOVED })).body.kind).toBe("previewed");
    expect(itemOf(refused.tables)).toMatchObject({ preview: { title: "Can't apply yet", blocked: REDRAW_FAILED } });
    expect(itemOf(refused.tables).redraw).toBeUndefined();
    expect(costs(refused.tables)).toEqual([{ costUsd: 0.07, for: "reply" }]);

    const failed = await moving(async (call, providerDeps) => { await providerDeps.ledger.addUsd(call.day, 0.04); throw new CoachProviderError("bad_response", "The reply was empty or cut short."); });
    expect((await tellRequest(failed.deps, { text: MOVED })).body.kind).toBe("previewed");
    expect(itemOf(failed.tables).preview).toMatchObject({ title: "Can't apply yet", blocked: REDRAW_FAILED });
    expect(costs(failed.tables)).toEqual([{ costUsd: 0.06, for: "reply" }]);
    expect(await applyRequest(failed.deps, { proposalId: failed.tables["coach_proposals"]![0]!["id"] })).toEqual({ status: 200, body: { kind: "blocked", reason: REDRAW_FAILED } });
  });

  it("is not drawn again when too little of the request is left, and is given what is left when there is", async () => {
    const clock = vi.spyOn(Date, "now");
    try {
      clock.mockReturnValueOnce(0).mockReturnValue(REQUEST_BUDGET_MS - MIN_PROPOSAL_MS + 1);
      const late = await moving();
      expect((await tellRequest(late.deps, { text: MOVED })).body.kind).toBe("previewed");
      expect(late.ask).toHaveBeenCalledTimes(1);
      expect(itemOf(late.tables).preview).toMatchObject({ blocked: REDRAW_FAILED });
      expect(costs(late.tables)).toEqual([{ costUsd: 0.02, for: "reply" }]);

      clock.mockReset();
      clock.mockReturnValueOnce(0).mockReturnValue(REQUEST_BUDGET_MS - 90_000);
      const enough = await moving();
      await tellRequest(enough.deps, { text: MOVED });
      expect(enough.ask.mock.calls[1]![0].timeoutMs).toBe(90_000);
    } finally {
      clock.mockRestore();
    }
  });

  it("is shown as one the season could not be redrawn for, and still counts both calls, when the coach's answer is well shaped and is not a season; nothing is thrown", async () => {
    for (const [what, text] of unusableRedraws()) {
      const { deps, tables } = await moving((call, providerDeps) => billing(call, providerDeps, answer(text, 0.05)));
      expect((await tellRequest(deps, { text: MOVED })).body.kind, what).toBe("previewed");
      expect(itemOf(tables).preview, what).toMatchObject({ title: "Can't apply yet", blocked: REDRAW_FAILED });
      expect(itemOf(tables).redraw, what).toBeUndefined();
      expect(costs(tables), what).toEqual([{ costUsd: 0.07, for: "reply" }]);
    }
  });

  it("says it failed, keeps nothing of the words, and counts what the model was billed, when the reading is lost to an error", async () => {
    // The only event left is one they are not racing, which the planner cannot build a season for: an error the reading does not meet.
    const lost: Tell[] = [{ kind: "remove-event", date: "2027-04-16" }, { kind: "remove-event", date: "2027-06-06" }, { kind: "add-event", name: "Fun run", date: "2027-05-01", priority: "C" }];
    const { deps, tables, ask } = await setup();
    ask.mockImplementation(async (_config, call, providerDeps) => { await providerDeps.ledger.addUsd(call.day, 0.03); return answer(reading(lost), 0.03); });
    expect(await tellRequest(deps, { text: "Only the fun run is left" })).toEqual({ status: 200, body: { kind: "failed", code: "error" } });
    expect(tables["coach_proposals"]).toHaveLength(0);
    expect(tables["coach_memory"]!.map((row) => [row["kind"], row["data"]])).toEqual([["action", { costUsd: 0.03, for: "reply" }]]);
    // Nor does a failure to keep what it cost turn into one.
    const failing = await setup();
    failing.ask.mockImplementation(async (_config, call, providerDeps) => { await providerDeps.ledger.addUsd(call.day, 0.03); return answer(reading(lost), 0.03); });
    failing.failing.add("coach_memory");
    expect(await tellRequest(failing.deps, { text: "Only the fun run is left" })).toEqual({ status: 200, body: { kind: "failed", code: "error" } });
  });

  it("keeps nothing of a season too large for the table, says it could not keep it, and counts both calls", async () => {
    const huge = { event: "2027-04-23", modality: "hyrox", minimum: { longestSessionMinutes: 60 }, recommended: { longestSessionMinutes: 90 }, basis: "assumed", why: "x".repeat(70_000) };
    const { deps, tables } = await moving((call, providerDeps) => billing(call, providerDeps, answer(hyroxRedraw({ doses: [huge] }), 0.1)));
    expect(await tellRequest(deps, { text: MOVED })).toEqual({ status: 503, body: { kind: "failed", code: "not_kept" } });
    expect(tables["coach_proposals"]).toHaveLength(0);
    expect(costs(tables)).toEqual([{ costUsd: 0.12, for: "reply" }]);
  });
});

describe("accepting the coach's layout of a week", () => {
  const WEEK = "2027-01-18";
  const day = (modality: "strength" | "run" | "swim", minutes: number, intensity: "easy" | "moderate" | "hard" = "moderate") => [{ modality, title: `${modality} session`, minutes, intensity }];
  const layout: WeekLayout = { weekStart: WEEK, reasons: [], days: { Mon: day("strength", 60), Tue: day("swim", 40, "easy"), Wed: day("run", 45), Thu: day("strength", 60), Fri: [], Sat: [], Sun: [] } };

  async function laidOut(over: { basis?: string; today?: string } = {}) {
    const context = await setup();
    const head = headOf((await context.store.state())!.roadmap!.roadmap).id;
    const { proposalId } = await context.replies.keepWeek({ layout, basis: over.basis ?? `${head}:${WEEK}`, warnings: [], costUsd: 0 });
    return { ...context, proposalId, head, deps: { ...context.deps, today: over.today ?? "2027-01-17" } };
  }

  it("marks it approved, and writes nothing else: the plan, what the athlete told the coach and the programs are as they were, and no model is asked", async () => {
    const { deps, tables, proposalId, ask, readExport } = await laidOut();
    const before = JSON.stringify([tables["coach_state"], tables["coach_runs"], tables["coach_memory"]]);
    expect(await applyRequest(deps, { proposalId })).toEqual({ status: 200, body: { kind: "applied" } });
    expect(tables["coach_proposals"]![0]).toMatchObject({ status: "approved", decided_at: expect.any(String) });
    expect(JSON.stringify([tables["coach_state"], tables["coach_runs"], tables["coach_memory"]])).toBe(before);
    expect(Object.keys(tables).sort()).toEqual(["coach_memory", "coach_proposals", "coach_runs", "coach_state"]);
    expect(ask).not.toHaveBeenCalled();
    expect(readExport).not.toHaveBeenCalled();
  });

  it("is accepted once: asked again it is already decided", async () => {
    const { deps, proposalId } = await laidOut();
    await applyRequest(deps, { proposalId });
    expect(await applyRequest(deps, { proposalId })).toEqual({ status: 200, body: { kind: "decided", status: "approved" } });
  });

  it("is not accepted when the athlete declined it, and stays declined", async () => {
    const { deps, replies, proposalId, tables } = await laidOut();
    await replies.decide(proposalId, "rejected");
    expect(await applyRequest(deps, { proposalId })).toEqual({ status: 200, body: { kind: "decided", status: "rejected" } });
    expect(tables["coach_proposals"]![0]!["status"]).toBe("rejected");
  });

  it("is stale, and nothing is kept, when the plan has moved on since: another revision, or another first week", async () => {
    const moved = await laidOut();
    const revisions = (moved.tables["coach_state"]![0]!["roadmap"] as { roadmap: { revisions: { id: string }[] } }).roadmap.revisions;
    revisions.push({ ...revisions.at(-1)!, id: "r2" });
    expect(await applyRequest(moved.deps, { proposalId: moved.proposalId })).toEqual({ status: 200, body: { kind: "stale" } });
    expect(moved.tables["coach_proposals"]![0]!["status"]).toBe("stale");

    const another = await laidOut({ basis: "r1:2027-01-25" });
    expect(await applyRequest(another.deps, { proposalId: another.proposalId })).toEqual({ status: 200, body: { kind: "stale" } });
  });

  it("is accepted until the week is over, and stale after it, and the days that have gone by are not held against it", async () => {
    const over = await laidOut({ today: "2027-01-25" });
    expect(await applyRequest(over.deps, { proposalId: over.proposalId })).toEqual({ status: 200, body: { kind: "stale" } });
    expect(over.tables["coach_proposals"]![0]!["status"]).toBe("stale");
    const last = await laidOut({ today: "2027-01-24" });
    expect(await applyRequest(last.deps, { proposalId: last.proposalId })).toEqual({ status: 200, body: { kind: "applied" } });
  });

  it("is stale, in its own reason, when what the athlete has stated since contradicts it, and not when it does not (DC-K4)", async () => {
    const reported = (entry: Record<string, unknown>) => ({ ...entry, provenance: "reported" });
    const contradicted = { status: 200, body: { kind: "stale", reason: "stated" } };
    const absent = await laidOut();
    await absent.store.saveState({ intake: { ...intake, unavailable: [reported({ from: "2027-01-21", until: "2027-01-21" })] } });
    expect(await applyRequest(absent.deps, { proposalId: absent.proposalId })).toEqual(contradicted);
    expect(absent.tables["coach_proposals"]![0]!["status"]).toBe("stale");

    const limited = await laidOut();
    await limited.store.saveState({ intake: { ...intake, sessionLimits: [reported({ modality: "strength", maxMinutes: 45 })] } });
    expect(await applyRequest(limited.deps, { proposalId: limited.proposalId })).toEqual(contradicted);

    const elsewhere = await laidOut();
    await elsewhere.store.saveState({ intake: { ...intake, runSchedule: reported({ source: "the club", days: ["Wed"] }) } });
    expect(await applyRequest(elsewhere.deps, { proposalId: elsewhere.proposalId })).toEqual(contradicted);

    const harmless = await laidOut();
    await harmless.store.saveState({ intake: { ...intake, unavailable: [reported({ from: "2027-01-23", until: "2027-01-24" })], sessionLimits: [reported({ modality: "strength", maxMinutes: 90 })] } });
    expect(await applyRequest(harmless.deps, { proposalId: harmless.proposalId })).toEqual({ status: 200, body: { kind: "applied" } });
  });

  it("is stale when an exercise in it is now something they said they cannot do, which only the catalog can tell, and is accepted when they said nothing", async () => {
    const squatting: WeekLayout = { ...layout, days: { ...layout.days, Mon: [{ modality: "strength", title: "strength session", minutes: 60, intensity: "moderate", parts: [{ kind: "movement", slug: "back-squat-high-bar", role: "main", sets: 3, reps: "5", load: "RIR 2", restSeconds: 150 }] }] } };
    const laidOutSquatting = async () => {
      const context = await setup();
      const head = headOf((await context.store.state())!.roadmap!.roadmap).id;
      const { proposalId } = await context.replies.keepWeek({ layout: squatting, basis: `${head}:${WEEK}`, warnings: [], detail: true, costUsd: 0 });
      return { ...context, proposalId, deps: { ...context.deps, today: "2027-01-17" } };
    };
    const told = await laidOutSquatting();
    await told.store.saveState({ intake: { ...intake, avoid: [{ label: "squats", patterns: ["squat"], provenance: "reported" }] } });
    expect(await applyRequest(told.deps, { proposalId: told.proposalId })).toEqual({ status: 200, body: { kind: "stale", reason: "stated" } });
    const untold = await laidOutSquatting();
    expect(await applyRequest(untold.deps, { proposalId: untold.proposalId })).toEqual({ status: 200, body: { kind: "applied" } });
  });

  it("is not stale for the plan's reason when the plan moved and the athlete's words changed as well: the plan's is the one said", async () => {
    const moved = await laidOut();
    await moved.store.saveState({ intake: { ...intake, unavailable: [{ from: "2027-01-21", until: "2027-01-21", provenance: "reported" }] } });
    const revisions = (moved.tables["coach_state"]![0]!["roadmap"] as { roadmap: { revisions: { id: string }[] } }).roadmap.revisions;
    revisions.push({ ...revisions.at(-1)!, id: `moved-${revisions.length}` });
    expect(await applyRequest(moved.deps, { proposalId: moved.proposalId })).toEqual({ status: 200, body: { kind: "stale" } });
  });

  it("says it is already decided when another request decided it first", async () => {
    const { deps, replies, proposalId } = await laidOut();
    const raced = { ...deps, replies: { ...replies, decide: async () => false } };
    expect(await applyRequest(raced, { proposalId })).toEqual({ status: 200, body: { kind: "decided", status: "pending" } });
  });

  it("says there is no coach when the athlete has none", async () => {
    const { deps, tables, proposalId } = await laidOut();
    tables["coach_state"]!.length = 0;
    expect(await applyRequest(deps, { proposalId })).toEqual({ status: 404, body: { kind: "no_coach" } });
    expect(tables["coach_proposals"]![0]!["status"]).toBe("pending");
  });

  it("is not found by another athlete's request, which reads its own athlete's rows", async () => {
    const { client, proposalId, tables } = await laidOut();
    expect(tables["coach_proposals"]![0]!["user_id"]).toBe(A);
    const theirs = { store: coachStore(client, "user-b"), replies: replyStore(client, client, "user-b"), readExport: async () => ({ ok: true as const, payload: raw }) };
    expect(await applyRequest(theirs, { proposalId })).toEqual({ status: 404, body: { kind: "gone" } });
    expect(tables["coach_proposals"]![0]!["status"]).toBe("pending");
  });
});
