import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { example, walkthrough } from "../../../../coach/src/sample";
import type { Command } from "../../../../coach/src/live";
import { handleJournal, JournalConflict, snapshot } from "./head-coach-journal";
import { liveRecord } from "./head-coach-live";

const record = liveRecord(example, "fixture", true);
type Storage = Parameters<typeof handleJournal>[0];
function fixture() {
  const state = walkthrough();
  state.pending = state.accepted;
  state.draft = { week: state.week, available: state.available, reason: "Change the plan" };
  let row = { version: randomUUID() as string, definition: { state, basis: record.basis, training: record.training, asOf: example.asOf } };
  const store: Storage = {
    async read() { return structuredClone(row); },
    async replace(version, definition) {
      if (version !== row.version) throw new JournalConflict();
      row = { version: randomUUID(), definition };
      return row;
    },
  };
  const submit = (command: Command) => ({ version: row.version, revision: record.revision, command });
  return { store, submit, state };
}

describe("server-owned Head Coach commands", () => {
  it("rejects client-authored state and approvals based on older training without calling the model", async () => {
    const { store, submit, state } = fixture();
    const approve = submit({ kind: "decide", accept: true });
    const model = vi.fn();
    await expect(handleJournal(store, record, { ...approve, state }, model, Date.now())).rejects.toThrow();
    const changed = liveRecord({ ...example, weeklyLimit: 100 }, "fixture");
    await expect(handleJournal(store, changed, approve, model, Date.now())).rejects.toThrow(JournalConflict);
    const fresh = snapshot(changed, await store.read(), Date.now());
    expect(fresh.state.pending).toBeNull();
    expect(fresh.state.accepted).toEqual(state.accepted);
    expect(model).not.toHaveBeenCalled();
  });

  it("keeps a still-current proposal across midnight but expires it once its first session has passed", async () => {
    const { store } = fixture();
    const row = await store.read();
    const on = (asOf: string) => snapshot(liveRecord({ ...example, asOf }, "fixture"), row, Date.now());
    expect(on("2027-02-08").state.pending).not.toBeNull();
    expect(on("2027-02-09").state.pending).toBeNull();
  });

  it("releases failed review claims without losing logs, pending decisions or enabling a duplicate send", async () => {
    const { store, submit, state } = fixture();
    const attempt = submit({ kind: "consult", mode: "manual", action: "discuss", question: "Why?", available: state.available });
    const failed = vi.fn(async () => { throw Error("Provider unavailable"); });
    await expect(handleJournal(store, record, attempt, failed, Date.now() + 10000)).rejects.toThrow("Provider unavailable");
    const reopened = snapshot(record, await store.read(), Date.now());
    expect(reopened.reviewing).toBe(false);
    expect(reopened.state).toEqual(state);
    await expect(handleJournal(store, record, attempt, failed, Date.now() + 10000)).rejects.toThrow(JournalConflict);
    expect(failed).toHaveBeenCalledOnce();
  });
});
