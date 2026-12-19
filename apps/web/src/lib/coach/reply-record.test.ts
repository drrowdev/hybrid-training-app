import { describe, expect, it, vi } from "vitest";
import { headOf } from "./accepted-roadmap";
import { athleteSkeleton } from "./athlete-skeleton";
import { coachStore } from "./coach-store";
import { fakeClient } from "./fake-client";
import { activeInjuriesOf } from "./injuries";
import { injuryIdFor } from "./injury-writes";
import { injuryWriter } from "./injury-writer";
import type { CoachResult } from "./provider";
import { applyReply, basisOf, consider, readReply } from "./reply";
import { intake, moveHyrox, raw, roadmap } from "./reply-fixtures";
import { applyRequest, tellRequest, type ReplyDeps } from "./reply-request";
import { replyStore } from "./reply-store";
import { syntheticExport } from "./synthetic-athlete";
import type { Tell } from "./tell";
import { undoRequest } from "./undo-request";
import type { Ask } from "./week-run";

const A = "user-a";
const KEY = "test-key";
const ENV = { COACH_AZURE_BASE_URL: "https://example.openai.azure.com/openai/v1", COACH_AZURE_API_KEY: "secret-key" };
const ID = "6f1c2a40-5d9e-4a51-9c7e-0b8a1f2d3c4e";
const knee: Tell = { kind: "injury", what: "strain", region: "knee", muscles: ["quads"], severity: "moderate", side: "left" };
const answer = (text: string): CoachResult => ({ text, inputTokens: 1, outputTokens: 1, costUsd: 0.02, requestId: null, manifest: {} as CoachResult["manifest"] });
const reading = (changes: unknown[], unclear: string[] = []) => JSON.stringify({ changes, unclear });
const row = (over: Record<string, unknown> = {}) => ({ id: ID, user_id: A, region: "adductor_groin", kind: "Adductor strain", severity: "moderate", affected_side: "right", affected_muscles: ["adductors"], started_at: "2027-01-05T10:00:00Z", resolved_at: null, ...over });
const idOf = (result: { body: unknown }): string => (result.body as { proposalId: string }).proposalId;

async function setup(options: { rows?: Record<string, unknown>[]; reply?: unknown[]; export?: Record<string, unknown>; writer?: boolean } = {}) {
  const fake = fakeClient({ limitations: options.rows ?? [], limitation_events: [] });
  const store = coachStore(fake.client, A);
  await store.saveState({ intake, roadmap, shared: true });
  const replies = replyStore(fake.client, fake.client, A, KEY);
  const ask = vi.fn<NonNullable<ReplyDeps["ask"]>>(async () => answer(reading(options.reply ?? [knee])));
  // The export is read as the list stands now, as it is when the athlete applies.
  const deps: ReplyDeps & { injuries?: ReturnType<typeof injuryWriter> } = {
    store, replies, env: ENV, day: (ymd) => `d:${ymd.slice(5)}`, ask,
    readExport: async () => ({ ok: true as const, payload: { ...(options.export ?? raw), limitations: fake.tables["limitations"] } }),
    ...(options.writer === false ? {} : { injuries: injuryWriter(fake.client, A) }),
  };
  return { ...fake, store, replies, ask, deps };
}
const previewOf = (tables: Record<string, Record<string, unknown>[]>) => (tables["coach_proposals"]![0]!["items"] as { preview: { title: string; lines: { tone: string; text: string }[]; ahead: unknown } }[])[0]!.preview;

describe("telling the coach of an injury, and of where they swim", () => {
  it("shows the injury, the movements it leaves out and nothing of the season, and writes nothing until they apply it", async () => {
    const { deps, tables, store } = await setup();
    const before = JSON.stringify(await store.state());
    const made = await tellRequest(deps, { text: "I hurt my left knee, moderate" });
    expect(made.body.kind).toBe("previewed");
    const preview = previewOf(tables);
    expect(preview.title).toBe("Injury");
    expect(preview.lines.map((line) => line.text)).toEqual(["Left knee strain, moderate", expect.stringMatching(/^Left out: .+ and \d+ more$/)]);
    expect(preview.ahead).toBeNull();
    expect(tables["limitations"]).toEqual([]);
    expect(JSON.stringify(await store.state())).toBe(before);
  });

  it("puts it on the list when they apply it, once, and leaves what the coach holds and the season as they were; and takes it off the list when they undo it", async () => {
    const { deps, tables, store, replies } = await setup();
    const before = (await store.state())!;
    const proposalId = idOf(await tellRequest(deps, { text: "I hurt my left knee, moderate" }));
    expect(await applyRequest(deps, { proposalId })).toEqual({ status: 200, body: { kind: "applied", undoable: true } });
    expect(tables["limitations"]).toEqual([expect.objectContaining({ id: injuryIdFor(proposalId, 0), user_id: A, kind: "Knee strain", severity: "moderate", region: "knee", affected_muscles: ["quads"], affected_side: "left" })]);
    expect(tables["limitation_events"]).toHaveLength(1);
    const after = (await store.state())!;
    expect(after.intake).toEqual(before.intake);
    expect(JSON.stringify(after.roadmap)).toBe(JSON.stringify(before.roadmap));
    expect(await applyRequest(deps, { proposalId })).toEqual({ status: 200, body: { kind: "decided", status: "approved" } });
    expect(tables["limitations"]).toHaveLength(1);

    const undoDeps = { store, replies, removeSession: async () => true, injuries: deps.injuries! };
    expect(await undoRequest(undoDeps, { proposalId })).toEqual({ status: 200, body: { kind: "undone" } });
    expect(tables["limitations"]).toEqual([]);
    expect(await undoRequest(undoDeps, { proposalId })).toEqual({ status: 200, body: { kind: "undone" } });
  });

  it("is taken off the list whatever they have told the coach since: it does not hang on what the coach holds", async () => {
    const { deps, tables, store, replies } = await setup();
    const proposalId = idOf(await tellRequest(deps, { text: "I hurt my left knee, moderate" }));
    await applyRequest(deps, { proposalId });
    const state = (await store.state())!;
    await store.saveState({ intake: { ...state.intake, toldRuns: [{ date: "2027-01-20", text: "5 km" }] } });
    expect(await undoRequest({ store, replies, removeSession: async () => true, injuries: deps.injuries! }, { proposalId })).toEqual({ status: 200, body: { kind: "undone" } });
    expect(tables["limitations"]).toEqual([]);
    expect((await store.state())!.intake).toMatchObject({ toldRuns: [{ date: "2027-01-20" }] });
  });

  it("is not taken off the list once they have resolved it themselves, and says it has changed", async () => {
    const { deps, tables, store, replies } = await setup();
    const proposalId = idOf(await tellRequest(deps, { text: "I hurt my left knee, moderate" }));
    await applyRequest(deps, { proposalId });
    tables["limitations"]![0]!["resolved_at"] = "2027-01-18T00:00:00Z";
    expect(await undoRequest({ store, replies, removeSession: async () => true, injuries: deps.injuries! }, { proposalId })).toEqual({ status: 200, body: { kind: "changed" } });
    expect(tables["limitations"]).toHaveLength(1);
  });

  it("is applied to the list only where the coach can write to it: without a writer nothing is applied and the proposal stays open", async () => {
    const { deps, tables } = await setup({ writer: false });
    const proposalId = idOf(await tellRequest(deps, { text: "I hurt my left knee, moderate" }));
    expect(await applyRequest(deps, { proposalId })).toEqual({ status: 503, body: { kind: "failed", code: "not_kept" } });
    expect(tables["limitations"]).toEqual([]);
    expect(tables["coach_proposals"]![0]).toMatchObject({ status: "pending" });
  });

  it("keeps nothing of what the coach holds either when the list cannot be written, and applying it again keeps both and puts the injury there once", async () => {
    const { deps, tables, failing, store } = await setup({ reply: [knee, { kind: "note", text: "long runs are on Sundays" }] });
    const before = JSON.stringify((await store.state())!.intake);
    const proposalId = idOf(await tellRequest(deps, { text: "I hurt my left knee, and long runs are on Sundays" }));
    failing.add("limitations");
    expect(await applyRequest(deps, { proposalId })).toEqual({ status: 503, body: { kind: "failed", code: "not_kept" } });
    expect(JSON.stringify((await store.state())!.intake)).toBe(before);
    failing.delete("limitations");
    expect(await applyRequest(deps, { proposalId })).toEqual({ status: 200, body: { kind: "applied", undoable: true } });
    expect(tables["limitations"]).toHaveLength(1);
    expect(JSON.stringify((await store.state())!.intake)).toContain("long runs are on Sundays");
  });

  it("takes the injury off the list again when what the coach holds could not be kept because it changed meanwhile", async () => {
    const { deps, tables } = await setup();
    const proposalId = idOf(await tellRequest(deps, { text: "I hurt my left knee, moderate" }));
    const racing = { ...deps, replies: { ...deps.replies, keepTold: async () => false } } as typeof deps;
    expect(await applyRequest(racing, { proposalId })).toEqual({ status: 200, body: { kind: "stale" } });
    expect(tables["limitations"]).toEqual([]);
    expect(tables["coach_proposals"]![0]).toMatchObject({ status: "pending" });
  });

  it("refuses before writing an injury while the server is ahead of the database migration", async () => {
    const { deps, tables } = await setup();
    const proposalId = idOf(await tellRequest(deps, { text: "I hurt my left knee, moderate" }));
    delete tables["coach_state"]![0]!["revision_archive"];
    expect(await applyRequest(deps, { proposalId })).toEqual({ status: 503, body: { kind: "failed", code: "not_kept" } });
    expect(tables["limitations"]).toEqual([]);
    expect(tables["limitation_events"]).toEqual([]);
    expect(tables["coach_proposals"]![0]).toMatchObject({ status: "pending" });
  });

  it("does not compensate away the winning tab's injury when both applied the same proposal", async () => {
    const { deps, tables, replies } = await setup();
    const proposalId = idOf(await tellRequest(deps, { text: "I hurt my left knee, moderate" }));
    const racing = { ...deps, replies: { ...replies, keepTold: async () => {
      await replies.decide(proposalId, "approved");
      return false;
    } } };
    expect((await applyRequest(racing, { proposalId })).body.kind).toBe("stale");
    expect(tables["limitations"]).toHaveLength(1);
  });

  it("is applied again, and put there once, when the first try could not write to the list", async () => {
    const { deps, tables, failing } = await setup();
    const proposalId = idOf(await tellRequest(deps, { text: "I hurt my left knee, moderate" }));
    failing.add("limitations");
    expect(await applyRequest(deps, { proposalId })).toEqual({ status: 503, body: { kind: "failed", code: "not_kept" } });
    failing.delete("limitations");
    expect(await applyRequest(deps, { proposalId })).toEqual({ status: 200, body: { kind: "applied", undoable: true } });
    expect(tables["limitations"]).toHaveLength(1);
  });

  it("says an injury is healed or better for the injury on their list, by name, and resolves it and puts it back", async () => {
    const { deps, tables, store, replies } = await setup({ rows: [row()],     reply: [{ kind: "injury-resolved", id: "L1" }] });
    const proposalId = idOf(await tellRequest(deps, { text: "my groin is fine now" }));
    expect(previewOf(tables).lines.map((line) => line.text)).toEqual(["Right adductor strain: healed"]);
    expect(await applyRequest(deps, { proposalId })).toEqual({ status: 200, body: { kind: "applied", undoable: true } });
    expect(tables["limitations"]![0]).toMatchObject({ resolved_at: expect.any(String) });
    expect(tables["limitation_events"]).toEqual([expect.objectContaining({ kind: "resolved" })]);
    expect(await undoRequest({ store, replies, removeSession: async () => true, injuries: deps.injuries! }, { proposalId })).toEqual({ status: 200, body: { kind: "undone" } });
    expect(tables["limitations"]![0]).toMatchObject({ resolved_at: null });
  });

  it("changes how bad an injury is, and is refused, with what to say, for an injury that is not on their list", async () => {
    const better = await setup({ rows: [row()], reply: [{ kind: "injury-change", id: "L1", severity: "mild" }] });
    const proposalId = idOf(await tellRequest(better.deps, { text: "my groin is better, mild now" }));
    expect(previewOf(better.tables).lines.map((line) => line.text)).toEqual(["Right adductor strain: now mild"]);
    await applyRequest(better.deps, { proposalId });
    expect(better.tables["limitations"]![0]).toMatchObject({ severity: "mild" });

    const missing = await setup({ reply: [{ kind: "injury-resolved", id: "L1" }] });
    expect((await tellRequest(missing.deps, { text: "my groin is fine now" })).body.kind).toBe("nothing");
    expect(missing.tables["coach_memory"]!.some((entry) => JSON.stringify(entry["data"]).includes("That injury isn't on your list."))).toBe(true);
  });

  it("keeps where they swim in what the coach holds, and puts it back as it was", async () => {
    const { deps, store, replies, tables } = await setup({ reply: [{ kind: "pool", lengthM: 25, from: "2027-01-20" }] });
    const before = (await store.state())!;
    const proposalId = idOf(await tellRequest(deps, { text: "I'm moving to a 25 m pool on the 20th" }));
    expect(previewOf(tables)).toMatchObject({ title: "Pool", lines: [{ tone: "ok", text: "25 m pool from d:01-20" }] });
    expect(await applyRequest(deps, { proposalId })).toEqual({ status: 200, body: { kind: "applied", undoable: true } });
    expect((await store.state())!.intake["swimming"]).toEqual({ pool: { value: "25 m", lengthM: 25, from: "2027-01-20", provenance: "reported", reportedOn: "2027-01-17" } });
    expect(await undoRequest({ store, replies, removeSession: async () => true }, { proposalId })).toEqual({ status: 200, body: { kind: "undone" } });
    expect((await store.state())!.intake).toEqual(before.intake);
  });
});

describe("what the athlete's skeleton holds back for an injury on their list", () => {
  it("is the injuries on the list as the coach reads them beside what they told it: one input, the list", () => {
    const listed = { id: ID, region: "knee", kind: "Knee strain", severity: "moderate", affected_side: "left", affected_muscles: ["quads"], started_at: "2027-01-10T00:00:00Z", resolved_at: null };
    const labels = (limitations: Record<string, unknown>[]) => athleteSkeleton({ ...raw, limitations }, intake, { asOf: "2027-01-17" }).avoid.map((trigger) => trigger.label);
    expect(labels([])).toEqual([]);
    expect(labels([listed])).toEqual(["left knee strain"]);
    expect(labels([{ ...listed, resolved_at: "2027-01-12T00:00:00Z" }])).toEqual([]);
  });
});

describe("what a reading of them comes to (DC-K4: the athlete's word is taken, in the open)", () => {
  const behind = syntheticExport({ asOf: "2027-01-24" });
  const state = { intake, roadmap, shared: true };

  it("is taken when the season is a week behind, which holds a change to the season: one input, the kind of change", () => {
    const trip: Tell = { kind: "unavailable", modality: "strength", from: "2027-01-26", until: "2027-01-27" };
    expect(consider({ raw: behind, intake, roadmap, tells: [trip], today: "2027-01-24" })).toMatchObject({ effect: "blocked" });
    for (const tell of [knee, { kind: "pool", lengthM: 25 } as Tell]) {
      const considered = consider({ raw: behind, intake, roadmap, tells: [tell], today: "2027-01-24" });
      expect(considered).toMatchObject({ effect: "intake", taken: [tell], refused: [], revised: null, ahead: [], blocked: null });
    }
    expect(consider({ raw: behind, intake, roadmap, tells: [knee], today: "2027-01-24" }).told).toEqual(intake);
  });

  it("takes the injury and explicit restriction even when a weekly note blocks the season change", async () => {
    const trip = { kind: "unavailable", modality: "strength", from: "2027-01-26", until: "2027-01-27" };
    const ask = (changes: unknown[]): Ask => vi.fn<Ask>(async () => answer(reading(changes)));
    const read = (changes: unknown[]) => readReply({ raw: behind, state, said: "words", answering: null, ask: ask(changes) });
    expect(await read([knee])).toMatchObject({ status: "read", considered: { effect: "intake" } });
    expect(await read([knee, trip])).toMatchObject({ status: "read", considered: { effect: "intake", taken: [expect.objectContaining({ kind: "injury" }), trip], revised: null } });
  });

  it.each([behind, { exported_at: raw["exported_at"] }])("accepts and undoes a mixed health update without rewriting the season (DC-V1)", async (data) => {
    const stop = { kind: "unavailable", modality: "run", from: "2027-01-24", until: "2027-02-01" };
    const { deps, tables, store, replies } = await setup({ export: data, reply: [knee, stop] });
    const before = await store.state();
    const proposalId = idOf(await tellRequest(deps, { text: "Moderate left knee strain, no running from Jan 24 through Feb 1." }));
    expect(tables["limitations"]).toEqual([]);
    expect((await applyRequest(deps, { proposalId })).body.kind).toBe("applied");
    expect(tables["limitations"]).toHaveLength(1);
    expect((await store.state())?.intake.unavailable).toMatchObject([{ modality: "run", until: stop.until }]);
    expect((await store.state())?.roadmap).toEqual(before?.roadmap);
    expect((await undoRequest({ store, replies, removeSession: async () => true, injuries: deps.injuries! }, { proposalId })).body.kind).toBe("undone");
    expect(tables["limitations"]).toEqual([]);
    expect((await store.state())?.intake).toEqual(before?.intake);
  });

  it("keeps an explicit restriction even when an unrelated event redraw fails", async () => {
    const stop = { kind: "unavailable", modality: "run", from: "2027-01-18", until: "2027-02-01" };
    const { deps, ask, store, replies } = await setup({ reply: [knee, stop, ...moveHyrox] });
    const proposalId = idOf(await tellRequest(deps, { text: "Moderate knee strain. No running through Feb 1. Move the race." }));
    expect(ask).toHaveBeenCalledTimes(2);
    const proposal = await replies.proposal(proposalId);
    expect(proposal?.tells.map((tell) => tell.kind)).toEqual(["injury", "unavailable"]);
    expect(proposal?.preview.lines.some((line) => line.tone === "warn")).toBe(true);
    expect((await applyRequest(deps, { proposalId })).body.kind).toBe("applied");
    expect((await store.state())?.intake).toMatchObject({ goals: intake["goals"], unavailable: [{ modality: "run" }] });
  });

  it("works out again from the list as it is, so an injury they put on it meanwhile is not put on twice", () => {
    const considered = consider({ raw, intake, roadmap, tells: [knee], today: "2027-01-17" });
    const basis = basisOf(headOf(roadmap.roadmap).id, intake);
    expect(applyReply({ raw, state, tells: considered.taken, basis })).toMatchObject({ status: "ready" });
    const onList = { ...raw, limitations: [row({ region: "knee", kind: "Knee strain", affected_muscles: ["quads"], affected_side: "left" })] };
    expect(consider({ raw: onList, intake, roadmap, tells: [knee], today: "2027-01-17" })).toMatchObject({ effect: "none", refused: [{ reason: "left knee strain is already on your list." }] });
    expect(activeInjuriesOf(onList)).toHaveLength(1);
  });
});
