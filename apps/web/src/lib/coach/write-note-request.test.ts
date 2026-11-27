import { afterEach, describe, expect, it, vi } from "vitest";
import { headOf, phasesFrom } from "./accepted-roadmap";
import type { CoachRunView, CoachState } from "./coach-state";
import { coachStore, type CoachStore } from "./coach-store";
import { fakeClient } from "./fake-client";
import { intake, raw, roadmap } from "./reply-fixtures";
import { replyStore } from "./reply-store";
import { ROADMAP_SYSTEM } from "./roadmap-ask";
import { syntheticExport } from "./synthetic-athlete";
import { describeOutcome, MIN_PROPOSAL_MS, REQUEST_BUDGET_MS, writeNoteRequest, type NoteRequestDeps } from "./write-note-request";

const env = { COACH_AZURE_BASE_URL: "https://example.openai.azure.com/openai/v1", COACH_AZURE_API_KEY: "secret-key" };
const state = (over: Partial<CoachState> = {}): CoachState => ({ intake: {}, roadmap: null, shared: true, ...over });
const storeOf = (kept: CoachState | null) => ({ state: vi.fn(async () => kept) }) as unknown as CoachStore;

describe("writing a note on request", () => {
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

  it("writes no note, and asks nothing, when the data could not be brought up to date, and says why", async () => {
    const ask = vi.fn();
    const stale = async () => ({ ok: false as const, code: "rate_limited" });
    const read = exportOf(OVER);
    expect(await writeNoteRequest({ store: storeOf(ready()), readExport: read, env, ask, freshen: stale })).toEqual({ status: 200, body: { kind: "stopped", reason: "data_not_fresh", code: "rate_limited" } });
    const throwing = async () => { throw new Error("boom"); };
    expect(await writeNoteRequest({ store: storeOf(ready()), readExport: read, env, ask, freshen: throwing })).toEqual({ status: 200, body: { kind: "stopped", reason: "data_not_fresh", code: "error" } });
    expect(ask).not.toHaveBeenCalled();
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

describe("a change the coach proposes in its note", () => {
  afterEach(() => vi.restoreAllMocks());

  const SUNDAY = syntheticExport({ asOf: "2027-01-24" });
  const result = (text: string, costUsd = 0.05) => ({ text, inputTokens: 1, outputTokens: 1, costUsd, requestId: null, manifest: {} as never });
  const noteJson = (change: string | null) => JSON.stringify({ summary: "Summary.", questions: [], suggestion: null, change });
  // The first phase from the Monday the plan starts on, written again with half its targets: a change that moves weeks.
  const first = phasesFrom(headOf(roadmap.roadmap).intents, "2027-01-25")[0]!;
  const candidateJson = JSON.stringify({ id: "c2", phases: [{ ...first, objective: "Ease in.", targets: { ...first.targets, strength: Math.round((first.targets.strength ?? 0) / 2), run: Math.round((first.targets.run ?? 0) / 2) } }], tradeoffs: ["I halved the first phase."] });

  async function setup(change: string | null = "Ease the first phase.", options: { proposing?: boolean } = {}) {
    const fake = fakeClient();
    const store = coachStore(fake.client, "user-a");
    await store.saveState({ intake, roadmap, shared: true });
    const replies = replyStore(fake.client, fake.client, "user-a");
    const calls: { system: string; config: { maxOutputTokens: number; timeoutMs: number; maxRetries?: number }; body: string }[] = [];
    let plan: (call: { system: string }, providerDeps: Parameters<NonNullable<NoteRequestDeps["ask"]>>[2]) => Promise<ReturnType<typeof result>> = async () => result(candidateJson, 0.1);
    const ask: NonNullable<NoteRequestDeps["ask"]> = async (config, call, providerDeps) => {
      calls.push({ system: call.system, config: { maxOutputTokens: config.maxOutputTokens, timeoutMs: config.timeoutMs, ...(config.maxRetries !== undefined ? { maxRetries: config.maxRetries } : {}) }, body: call.prepared.body });
      return call.system === ROADMAP_SYSTEM ? plan(call, providerDeps) : result(noteJson(change));
    };
    const deps: NoteRequestDeps = { store, readExport: async () => ({ ok: true as const, payload: SUNDAY }), env, ask, ...(options.proposing === false ? {} : { proposing: { replies, day: (ymd: string) => `d:${ymd.slice(5)}` } }) };
    return { ...fake, store, replies, calls, deps, onPlan: (next: typeof plan) => { plan = next; } };
  }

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

  it("proposes nothing when the note proposes no change, or when there is nowhere to keep one", async () => {
    const quiet = await setup(null);
    expect(await writeNoteRequest(quiet.deps)).toEqual({ status: 200, body: { kind: "written" } });
    expect(quiet.calls).toHaveLength(1);
    const none = await setup("Ease the first phase.", { proposing: false });
    expect(await writeNoteRequest(none.deps)).toEqual({ status: 200, body: { kind: "written" } });
    expect(none.calls).toHaveLength(1);
    expect(none.tables["coach_proposals"]).toHaveLength(0);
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
});