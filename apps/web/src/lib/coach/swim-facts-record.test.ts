import { describe, expect, it, vi } from "vitest";
import { coachStore } from "./coach-store";
import { fakeClient } from "./fake-client";
import type { CoachResult } from "./provider";
import { intake, raw, roadmap } from "./reply-fixtures";
import { applyRequest, tellRequest, type ReplyDeps } from "./reply-request";
import { replyStore } from "./reply-store";
import { swimFactsWriter } from "./swim-facts-writer";
import { undoRequest } from "./undo-request";
import { EQUIPMENT_QUESTION } from "./swim-questions";
import type { ProfileClient } from "../settings/swim-profile-store";

const A = "user-a";
const KEY = "test-key";
const ENV = { COACH_AZURE_BASE_URL: "https://example.openai.azure.com/openai/v1", COACH_AZURE_API_KEY: "secret-key" };
const TODAY = "2027-01-17";
const answer = (text: string): CoachResult => ({ text, inputTokens: 1, outputTokens: 1, costUsd: 0.02, requestId: null, manifest: {} as CoachResult["manifest"] });
const idOf = (result: { body: unknown }): string => (result.body as { proposalId: string }).proposalId;
const FINS = { kind: "swim-facts", equipment: { value: ["fins", "paddles"], from: "I have fins and paddles." } };

async function setup(options: { held?: unknown; reply?: unknown[]; column?: boolean; writer?: boolean } = {}) {
  const fake = fakeClient({ profiles: [{ id: A, ...(options.column === false ? {} : { swim_profile: options.held ?? null }) }] });
  const store = coachStore(fake.client, A);
  await store.saveState({ intake, roadmap, shared: true });
  const replies = replyStore(fake.client, fake.client, A, KEY);
  const ask = vi.fn<NonNullable<ReplyDeps["ask"]>>(async () => answer(JSON.stringify({ changes: options.reply ?? [FINS], unclear: [] })));
  const deps: ReplyDeps & { swimFacts?: ReturnType<typeof swimFactsWriter> } = {
    store, replies, env: ENV, day: (ymd) => `d:${ymd.slice(5)}`, ask,
    readExport: async () => ({ ok: true as const, payload: { ...raw, profile: { ...(raw["profile"] as object), ...fake.tables["profiles"]![0] } } }),
    ...(options.writer === false ? {} : { swimFacts: swimFactsWriter(fake.client as unknown as ProfileClient, A) }),
  };
  return { ...fake, store, replies, ask, deps };
}
const profileOf = (tables: Record<string, Record<string, unknown>[]>) => tables["profiles"]![0]!["swim_profile"];
const previewOf = (tables: Record<string, Record<string, unknown>[]>) => (tables["coach_proposals"]![0]!["items"] as { preview: { title: string; lines: { tone: string; text: string }[] } }[])[0]!.preview;
/** The lines kept for a reading that holds nothing to apply. */
const readingOf = (tables: Record<string, Record<string, unknown>[]>) => (tables["coach_memory"]!.find((row) => row["topic"] === "reply-reading")!["data"] as { lines: { tone: string; text: string }[] }).lines;

describe("telling the coach how they swim", () => {
  it("shows what it would keep in their profile and keeps nothing until they apply it, then keeps it once and leaves what the coach holds as it was", async () => {
    const { deps, tables, store } = await setup();
    const before = JSON.stringify(await store.state());
    const made = await tellRequest(deps, { text: "I have fins and paddles." });
    expect(made.body.kind).toBe("previewed");
    expect(previewOf(tables)).toMatchObject({ title: "Swimming", lines: [{ tone: "ok", text: "Equipment: Fins, Paddles" }] });
    expect(profileOf(tables)).toBeNull();

    const proposalId = idOf(made);
    expect(await applyRequest(deps, { proposalId })).toEqual({ status: 200, body: { kind: "applied", undoable: true, swimFacts: true } });
    expect(profileOf(tables)).toEqual({ version: 1, equipment: { value: ["fins", "paddles"], on: TODAY } });
    expect(JSON.stringify((await store.state())!.intake)).toBe(JSON.stringify(JSON.parse(before).intake));
    expect(await applyRequest(deps, { proposalId })).toEqual({ status: 200, body: { kind: "decided", status: "approved" } });
  });

  it("adds the equipment they name to what the profile holds, and does not take the rest away: varying only what the profile holds", async () => {
    const held = { version: 1, equipment: { value: ["fins"], on: "2027-01-02" }, strokes: { value: ["freestyle"], on: "2027-01-02" } };
    const said = [{ kind: "swim-facts", equipment: { value: ["paddles"], from: "I have paddles." } }];
    const withHeld = await setup({ held, reply: said });
    await tellRequest(withHeld.deps, { text: "I have paddles." });
    expect(previewOf(withHeld.tables).lines.map((line) => line.text)).toEqual(["Equipment: Fins, Paddles"]);
    await applyRequest(withHeld.deps, { proposalId: idOf({ body: { proposalId: withHeld.tables["coach_proposals"]![0]!["id"] } }) });
    expect(profileOf(withHeld.tables)).toEqual({ version: 1, equipment: { value: ["fins", "paddles"], on: TODAY }, strokes: { value: ["freestyle"], on: "2027-01-02" } });
    const none = await setup({ reply: said });
    await tellRequest(none.deps, { text: "I have paddles." });
    expect(previewOf(none.tables).lines.map((line) => line.text)).toEqual(["Equipment: Paddles"]);
  });

  it("keeps a detail only where their words say it, and asks again for the one they did not: a quote that is not theirs, or that says what they wished or used to have, keeps nothing", async () => {
    const cases = [
      { said: "I swim every week.", quote: "I have fins and paddles." },
      { said: "I would like fins and paddles.", quote: "I would like fins and paddles." },
      { said: "I used to have fins and paddles.", quote: "I used to have fins and paddles." },
    ];
    for (const { said, quote } of cases) {
      const { deps, tables } = await setup({ reply: [{ kind: "swim-facts", equipment: { value: ["fins", "paddles"], from: quote } }] });
      expect((await tellRequest(deps, { text: said })).body.kind, said).toBe("nothing");
      expect(profileOf(tables), said).toBeNull();
      expect(readingOf(tables), said).toContainEqual({ tone: "ask", text: EQUIPMENT_QUESTION });
    }
  });

  it("takes away what they say they no longer have, from what the profile holds, only where their words say so and name it: varying only the words", async () => {
    const held = { version: 1, equipment: { value: ["fins", "paddles"], on: "2027-01-02" }, strokes: { value: ["freestyle", "butterfly"], on: "2027-01-02" } };
    const sold = { kind: "swim-facts", without: { equipment: ["fins"], from: "I sold my fins." } };
    const made = await setup({ held, reply: [sold] });
    await tellRequest(made.deps, { text: "I sold my fins." });
    expect(previewOf(made.tables).lines.map((line) => line.text)).toEqual(["Equipment: Paddles", "No longer have: Fins"]);
    expect(profileOf(made.tables)).toEqual(held);
    await applyRequest(made.deps, { proposalId: String(made.tables["coach_proposals"]![0]!["id"]) });
    expect(profileOf(made.tables)).toEqual({ version: 1, equipment: { value: ["paddles"], on: TODAY }, strokes: { value: ["freestyle", "butterfly"], on: "2027-01-02" } });

    const stroke = await setup({ held, reply: [{ kind: "swim-facts", without: { strokes: ["butterfly"], from: "I don't swim butterfly any more." } }] });
    await tellRequest(stroke.deps, { text: "I don't swim butterfly any more." });
    expect(previewOf(stroke.tables).lines.map((line) => line.text)).toEqual(["Strokes: Freestyle", "No longer swimming: Butterfly"]);
    // A thing they never held is not shown as taken away.
    const more = await setup({ held, reply: [{ kind: "swim-facts", without: { equipment: ["fins", "snorkel"], from: "I sold my fins and my snorkel." } }] });
    await tellRequest(more.deps, { text: "I sold my fins and my snorkel." });
    expect(previewOf(more.tables).lines.map((line) => line.text)).toEqual(["Equipment: Paddles", "No longer have: Fins"]);

    // The same change from words that do not say it, say a wish or a plan, name another thing, or are not theirs, keeps nothing and asks.
    const refused: { said: string; reply: unknown; held?: unknown }[] = [
      { said: "I'm thinking of selling my fins.", reply: { ...sold.without, from: "I'm thinking of selling my fins." } },
      { said: "I have fins and paddles.", reply: { ...sold.without, from: "I sold my fins." } },
      { said: "I sold my paddles.", reply: { ...sold.without, from: "I sold my paddles." } },
      { said: "I sold my fins and bought new fins.", reply: sold.without },
      { said: "I don't swim freestyle or butterfly any more.", reply: { strokes: ["freestyle", "butterfly"], from: "I don't swim freestyle or butterfly any more." } },
      { said: "I sold my fins.", reply: sold.without, held: null },
    ];
    for (const { said, reply, held: given } of refused) {
      const change = { kind: "swim-facts", without: reply, ...(said.includes("bought") ? { equipment: { value: ["fins"], from: "bought new fins" } } : {}) };
      const { deps, tables } = await setup({ held: given === undefined ? held : given, reply: [change] });
      expect((await tellRequest(deps, { text: said })).body.kind, said).toBe("nothing");
      expect(profileOf(tables), said).toEqual(given === undefined ? held : given);
      expect(readingOf(tables), said).toContainEqual({ tone: "ask", text: expect.stringMatching(/stopped using/) });
    }
  });

  it("does not take a stroke or kit away through a form: what they no longer have is read from their words", async () => {
    const { deps, tables, ask } = await setup({ held: { version: 1, equipment: { value: ["fins"], on: "2027-01-02" } } });
    const made = await tellRequest(deps, { tells: [{ kind: "swim-facts", without: { equipment: ["fins"] } }] });
    expect(made.status).not.toBe(200);
    expect(ask).not.toHaveBeenCalled();
    expect(profileOf(tables)).toEqual({ version: 1, equipment: { value: ["fins"], on: "2027-01-02" } });
  });

  it("puts the pool they say in their profile as well, from the day they gave when it has come, and holds one for a day to come with the coach until then", async () => {
    const now = await setup({ reply: [{ kind: "pool", lengthM: 25 }] });
    const proposalId = idOf(await tellRequest(now.deps, { text: "I swim in a 25 m pool" }));
    await applyRequest(now.deps, { proposalId });
    expect(profileOf(now.tables)).toEqual({ version: 1, pool: { numerator: 25, denominator: 1, unit: "m", on: TODAY } });
    expect((await now.store.state())!.intake).toMatchObject({ swimming: { pool: { lengthM: 25 } } });

    const earlier = await setup({ reply: [{ kind: "pool", lengthM: 33.3, from: "2027-01-12" }] });
    await applyRequest(earlier.deps, { proposalId: idOf(await tellRequest(earlier.deps, { text: "I swim in a 33.3 m pool since the 12th" })) });
    expect(profileOf(earlier.tables)).toEqual({ version: 1, pool: { numerator: 333, denominator: 10, unit: "m", on: "2027-01-12" } });

    const later = await setup({ reply: [{ kind: "pool", lengthM: 50, from: "2027-02-01" }] });
    await applyRequest(later.deps, { proposalId: idOf(await tellRequest(later.deps, { text: "I move to a 50 m pool on 1 February" })) });
    expect(profileOf(later.tables)).toBeNull();
    expect((await later.store.state())!.intake).toMatchObject({ swimming: { pool: { lengthM: 50, from: "2027-02-01" } } });
  });

  it("is put back from the profile when they undo it, and is not once they have changed it themselves", async () => {
    const { deps, tables, store, replies } = await setup();
    const proposalId = idOf(await tellRequest(deps, { text: "I have fins and paddles." }));
    await applyRequest(deps, { proposalId });
    const undo = { store, replies, removeSession: async () => true, swimFacts: deps.swimFacts! };
    expect(await undoRequest(undo, { proposalId })).toEqual({ status: 200, body: { kind: "undone", swimFacts: true } });
    expect(profileOf(tables)).toBeNull();
    expect(await undoRequest(undo, { proposalId })).toEqual({ status: 200, body: { kind: "undone" } });

    const edited = await setup();
    const again = idOf(await tellRequest(edited.deps, { text: "I have fins and paddles." }));
    await applyRequest(edited.deps, { proposalId: again });
    edited.tables["profiles"]![0]!["swim_profile"] = { version: 1, equipment: { value: ["fins"], on: "2027-01-18" } };
    expect(await undoRequest({ store: edited.store, replies: edited.replies, removeSession: async () => true, swimFacts: edited.deps.swimFacts! }, { proposalId: again })).toEqual({ status: 200, body: { kind: "changed" } });
    expect(profileOf(edited.tables)).toEqual({ version: 1, equipment: { value: ["fins"], on: "2027-01-18" } });
  });

  it("is refused where the database has no place for it yet, and where what they say is what is saved already", async () => {
    const nowhere = await setup({ column: false });
    expect((await tellRequest(nowhere.deps, { text: "I have fins and paddles." })).body.kind).toBe("nothing");
    expect(readingOf(nowhere.tables)).toEqual([{ tone: "warn", text: "Fins, Paddles: Swimming details can't be saved yet." }]);

    const kept = await setup({ held: { version: 1, equipment: { value: ["fins", "paddles"], on: "2027-01-02" } } });
    expect((await tellRequest(kept.deps, { text: "I have fins and paddles." })).body.kind).toBe("nothing");
    expect(readingOf(kept.tables)).toEqual([{ tone: "warn", text: "Fins, Paddles: That's already saved." }]);
  });

  it("is not applied where the coach cannot write to the profile, or when the write fails, and keeps nothing of what the coach holds either", async () => {
    const without = await setup({ writer: false });
    const proposalId = idOf(await tellRequest(without.deps, { text: "I have fins and paddles." }));
    expect(await applyRequest(without.deps, { proposalId })).toEqual({ status: 503, body: { kind: "failed", code: "not_kept" } });
    expect(profileOf(without.tables)).toBeNull();

    const failing = await setup();
    const made = idOf(await tellRequest(failing.deps, { text: "I have fins and paddles." }));
    failing.failing.add("profiles");
    expect(await applyRequest(failing.deps, { proposalId: made })).toEqual({ status: 503, body: { kind: "failed", code: "not_kept" } });
    failing.failing.delete("profiles");
    expect(await applyRequest(failing.deps, { proposalId: made })).toEqual({ status: 200, body: { kind: "applied", undoable: true, swimFacts: true } });
    expect(profileOf(failing.tables)).toMatchObject({ equipment: { value: ["fins", "paddles"] } });
  });

  it("is put back in the profile when what the coach holds could not be kept because it changed meanwhile", async () => {
    const { deps, tables } = await setup();
    const proposalId = idOf(await tellRequest(deps, { text: "I have fins and paddles." }));
    const racing = { ...deps, replies: { ...deps.replies, keepTold: async () => false } } as typeof deps;
    expect(await applyRequest(racing, { proposalId })).toEqual({ status: 200, body: { kind: "stale" } });
    expect(profileOf(tables)).toBeNull();
  });

  it("is made with a form too, from what they chose, with no model asked and no words to hold it to", async () => {
    const { deps, tables, ask } = await setup();
    const made = await tellRequest(deps, { tells: [{ kind: "swim-facts", strokes: ["freestyle", "backstroke"], equipment: [], experience: "regular", comfortableMetres: 800 }] });
    expect(made.body.kind).toBe("previewed");
    expect(ask).not.toHaveBeenCalled();
    expect(previewOf(tables).lines.map((line) => line.text)).toEqual(["Strokes: Freestyle, Backstroke", "Equipment: None", "Level: Regular swimmer", "Without stopping: 800 m"]);
    await applyRequest(deps, { proposalId: idOf(made) });
    expect(profileOf(tables)).toEqual({
      version: 1, strokes: { value: ["freestyle", "backstroke"], on: TODAY }, equipment: { value: [], on: TODAY }, experience: { value: "regular", on: TODAY }, comfortableMetres: { value: 800, on: TODAY },
    });
  });
});
