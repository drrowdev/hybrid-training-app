import { describe, expect, it } from "vitest";
import { fakeClient } from "./fake-client";
import { replyStore, type StoredSwimProposal } from "./reply-store";
import { swimAskAnswered } from "./swim-ask";

const A = "user-a";
const asked = (over: Partial<StoredSwimProposal> = {}): StoredSwimProposal => ({ id: "sw1", createdAt: "2026-12-01T00:00:00.000Z", status: "pending", basis: "r1:x", ask: ["How far can you swim without stopping?"], plan: null, ...over });

function setup() {
  const fake = fakeClient();
  return { ...fake, store: replyStore(fake.client, fake.client, A) };
}
const wrote = (store: ReturnType<typeof setup>["store"], text = "About 400 m.") => store.keep({ text, noteId: null, questionId: null, quote: null, costUsd: 0, reading: "words" });

describe("whether the athlete has answered the questions the coach has open for a swimming plan", () => {
  it("is so once they have written to the coach since the questions were kept, and not before", async () => {
    const { store, tables } = setup();
    expect(await swimAskAnswered(store, [asked()])).toBe(false);
    const kept = await wrote(store);
    const row = tables["coach_memory"]!.find((entry) => entry["id"] === kept.statementId)!;
    row["recorded_at"] = "2026-11-30T23:59:59.000Z";
    expect(await swimAskAnswered(store, [asked()])).toBe(false);
    row["recorded_at"] = "2026-12-01T00:00:01.000Z";
    expect(await swimAskAnswered(store, [asked()])).toBe(true);
  });

  it("is read from when the questions were kept, whatever else was written since: the newest message is the one looked for", async () => {
    const { store, tables } = setup();
    for (const text of ["First.", "Second.", "Third."]) await wrote(store, text);
    expect(tables["coach_memory"]!.filter((row) => row["kind"] === "statement")).toHaveLength(3);
    expect(await swimAskAnswered(store, [asked({ createdAt: "2020-01-01T00:00:00.000Z" })])).toBe(true);
  });

  it("is about the questions still open only: a plan, questions that were replaced or answered, and no proposal at all, are not asked of", async () => {
    const { store } = setup();
    await wrote(store);
    const plan = { form: {} } as unknown as NonNullable<StoredSwimProposal["plan"]>;
    expect(await swimAskAnswered(store, [])).toBe(false);
    expect(await swimAskAnswered(store, [asked({ plan })])).toBe(false);
    expect(await swimAskAnswered(store, [asked({ status: "superseded" })])).toBe(false);
    expect(await swimAskAnswered(store, [asked({ status: "approved" })])).toBe(false);
    // The newest of those still open is the one that is read.
    expect(await swimAskAnswered(store, [asked({ id: "old", createdAt: "2020-01-01T00:00:00.000Z" }), asked({ id: "new", createdAt: "2099-01-01T00:00:00.000Z" })])).toBe(false);
  });

  it("is not so when what they wrote cannot be read", async () => {
    const { store } = setup();
    await wrote(store);
    const broken = { replies: async () => { throw new Error("down"); } };
    expect(await swimAskAnswered(broken, [asked({ createdAt: "2020-01-01T00:00:00.000Z" })])).toBe(false);
    expect(await swimAskAnswered(store, [asked({ createdAt: "2020-01-01T00:00:00.000Z" })])).toBe(true);
  });
});
