import { describe, expect, it } from "vitest";
import { conversationPage } from "./conversation-page";
import { fakeClient } from "./fake-client";
import { replyStore, REPLY_TOPIC } from "./reply-store";

describe("coach conversation history", () => {
  it("pages every message across weekly notes and tied timestamps without duplicates or another athlete's messages", async () => {
    const { client, tables } = fakeClient();
    for (let i = 0; i < 45; i++) tables["coach_memory"]!.push({
      id: `m-${String(i).padStart(3, "0")}`, user_id: "a", kind: "statement", topic: REPLY_TOPIC,
      recorded_at: "2027-01-17T12:00:00.000Z", data: { text: `request ${i}`, noteId: i < 25 ? "old-note" : "new-note" },
    });
    tables["coach_memory"]!.push(
      { id: "foreign", user_id: "b", kind: "statement", topic: REPLY_TOPIC, recorded_at: "2027-01-18T12:00:00.000Z", data: { text: "private" } },
      { id: "form", user_id: "a", kind: "statement", topic: REPLY_TOPIC, recorded_at: "2027-01-18T12:00:00.000Z", data: { text: "form", form: true } },
    );
    const store = replyStore(client, client, "a");
    const latest = await conversationPage(store);
    const middle = await conversationPage(store, latest.earlier!);
    const first = await conversationPage(store, middle.earlier!);
    expect([latest.replies.length, middle.replies.length, first.replies.length]).toEqual([20, 20, 5]);
    expect(first.earlier).toBeNull();
    expect([...first.replies, ...middle.replies, ...latest.replies].map((row) => row.text)).toEqual(Array.from({ length: 45 }, (_, i) => `request ${i}`));
    expect(await store.statement("foreign")).toBeNull();
    expect((await conversationPage(store, "foreign")).replies).toEqual(latest.replies);
  });

  it("loads the selected messages' results even when other results and a new note come between them", async () => {
    const { client, tables } = fakeClient();
    const store = replyStore(client, client, "a");
    const old = await store.keep({
      reading: "proposal", text: "Original plan request", noteId: "old-note", questionId: null, quote: null, costUsd: 0,
      basis: "old", tells: [{ kind: "note", text: "request" }],
      preview: { title: "Plan", lines: [{ tone: "ok", text: "Original explanation" }], blocked: null, ahead: null, fact: null },
      says: "The answer",
    });
    for (let i = 0; i < 25; i++) await store.keep({ reading: "nothing", text: `newer ${i}`, noteId: "new-note", questionId: null, quote: null, costUsd: 0, lines: [{ tone: "ask", text: `question ${i}` }] });
    const latest = await conversationPage(store);
    const earlier = await conversationPage(store, latest.earlier!);
    expect(earlier.replies.map((row) => row.id)).toContain(old.statementId);
    expect(earlier.proposals).toMatchObject([{ id: old.proposalId, statementId: old.statementId, preview: { title: "Plan" } }]);
    expect(earlier.says).toMatchObject([{ statementId: old.statementId, text: "The answer" }]);
    expect(earlier.nothings).toHaveLength(5);
    tables["coach_memory"]!.push({ id: "foreign-result", user_id: "b", kind: "observation", topic: "reply-says", recorded_at: "2027-01-01", data: { statementId: old.statementId, text: "foreign" } });
    expect(await store.says("1970-01-01", 1, [old.statementId])).toHaveLength(1);
  });

  it("surfaces read failures instead of returning an empty history", async () => {
    const { client, failing } = fakeClient();
    failing.add("coach_memory");
    await expect(conversationPage(replyStore(client, client, "a"))).rejects.toThrow();
  });
});
