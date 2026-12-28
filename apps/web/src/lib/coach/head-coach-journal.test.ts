import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { addDaysISO } from "../../../../../packages/domain/src/swimming";
import { example, walkthrough } from "../../../../coach/src/sample";
import type { Command } from "../../../../coach/src/live";
import { CoachingDisabled, handleJournal, JournalConflict, snapshot } from "./head-coach-journal";
import { liveRecord } from "./head-coach-live";
import { comparisonBinding, trialBinding } from "./head-coach-trial";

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
  it("DC-K4: binds a single first proposal to the owner, evidence and journal without enabling chat or approval", async () => {
    const { store, submit, state } = fixture();
    const proposal = state.accepted!;
    state.accepted = state.pending = null;
    delete state.draft;
    const off = liveRecord(example, "fixture");
    const body = submit({ kind: "trial" });
    const approved = trialBinding(off.scope, off.revision, body.version);
    const model = vi.fn(async () => ({ message: "Draft", proposal }));
    const deadline = Date.now() + 10000;
    for (const binding of [undefined, trialBinding("different", off.revision, body.version),
      trialBinding(off.scope, "older", body.version)]) {
      await expect(handleJournal(store, off, body, model, deadline, binding)).rejects.toThrow(CoachingDisabled);
    }
    const chat = submit({ kind: "consult", action: "discuss", mode: "manual", question: "Why?", available: state.available });
    await expect(handleJournal(store, off, chat, model, deadline, approved)).rejects.toThrow(CoachingDisabled);
    expect(model).not.toHaveBeenCalled();
    const attempts = await Promise.allSettled([0, 1].map(() => handleJournal(store, off, body, model, deadline, approved)));
    expect(attempts.filter(a => a.status === "fulfilled")).toHaveLength(1);
    expect(model).toHaveBeenCalledOnce();
    expect(model).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: "plan", mode: "manual" }), true);
    const view = snapshot(off, await store.read(), Date.now());
    expect(view.state.pending?.sessions).toHaveLength(proposal.sessions.length);
    expect(view.state.accepted).toBeNull();
    expect(view.canConsult).toBe(false);
  });

  it("does not rearm a consumed trial when the provider fails and the journal reopens", async () => {
    const { store, submit, state } = fixture();
    state.accepted = state.pending = null;
    delete state.draft;
    const off = liveRecord(example, "fixture");
    const body = submit({ kind: "trial" });
    const approved = trialBinding(off.scope, off.revision, body.version);
    const failed = vi.fn(async () => { throw Error("timeout"); });
    const deadline = Date.now() + 10000;
    await expect(handleJournal(store, off, body, failed, deadline, approved)).rejects.toThrow("timeout");
    await expect(handleJournal(store, off, submit({ kind: "trial" }), failed, deadline, approved)).rejects.toThrow(CoachingDisabled);
    expect(failed).toHaveBeenCalledOnce();
  });

  async function superseded() {
    const { store, submit, state } = fixture();
    const proposal = state.accepted!;
    state.accepted = state.pending = null;
    delete state.draft;
    state.messages = [];
    state.decisions = [];
    state.results = [];
    state.answers = [];
    delete state.question;
    const off = liveRecord(example, "fixture");
    const first = submit({ kind: "trial" });
    const deadline = Date.now() + 10000;
    await handleJournal(store, off, first, async () => ({ message: "First advice", followUp: "First question?", proposal }),
      deadline, trialBinding(off.scope, off.revision, first.version));
    const changed = liveRecord({ ...example, weeklyLimit: 2000 }, "fixture");
    const now = async () => (await store.read())!;
    const body = async (command: Command) => ({ version: (await now()).version, revision: changed.revision, command });
    await handleJournal(store, changed, await body({ kind: "sync" }), vi.fn(), deadline);
    // New training evidence also leaves a review due; that alone must not block or run anything.
    const synced = (await now()).definition;
    await store.replace((await now()).version, { ...synced, state: { ...synced.state, reviewDue: true } });
    const trial = await body({ kind: "trial" });
    const approved = comparisonBinding(changed.scope, changed.revision, trial.version!);
    const run = (model: Parameters<typeof handleJournal>[3], binding: string | undefined = approved, request = trial) =>
      handleJournal(store, changed, request, model, deadline, undefined, binding);
    const answer = { message: "Second advice", followUp: "Second question?", proposal };
    return { store, now, body, run, trial, changed, deadline, answer };
  }

  it("DC-K4: compares once without the first advice, keeping the earlier journal as it was", async () => {
    const { store, now, body, run, changed, deadline, answer } = await superseded();
    const before = (await now()).definition.state;
    expect(before.decisions).toHaveLength(1);
    const model = vi.fn<Parameters<typeof handleJournal>[3]>(async () => answer);
    const attempts = await Promise.allSettled([run(model), run(model)]);
    expect(attempts.filter(a => a.status === "fulfilled")).toHaveLength(1);
    expect(model).toHaveBeenCalledOnce();
    expect(JSON.stringify(model.mock.calls[0])).not.toMatch(/First advice|First question/);
    expect(model.mock.calls[0]![0]).toMatchObject({ messages: [], decisions: [], reminders: before.reminders });
    const after = (await now()).definition.state;
    expect(before.reviewDue).toBe(true);
    expect(after).toEqual({ ...before, pending: after.pending, draft: after.draft, messages: after.messages,
      reviewDue: undefined });
    expect(after.messages.slice(0, 2)).toEqual(before.messages);
    expect(after.messages.slice(2).map(m => m.text)).toEqual([expect.any(String), "Second advice", "Second question?"]);
    expect(after.draft?.reason).toBe("Second advice");
    expect(after.accepted).toBeNull();

    // Superseding the replacement does not earn another.
    const newer = liveRecord({ ...example, weeklyLimit: 1900 }, "fixture");
    const at = async (command: Command) => ({ ...await body(command), revision: newer.revision });
    await handleJournal(store, newer, await at({ kind: "sync" }), model, deadline);
    const again = await at({ kind: "trial" });
    await expect(handleJournal(store, newer, again, model, deadline, undefined,
      comparisonBinding(changed.scope, newer.revision, again.version!))).rejects.toThrow(CoachingDisabled);
    expect(model).toHaveBeenCalledOnce();
  });

  it("keeps the journal after a failed comparison and refuses a fresh authorization", async () => {
    const { now, body, run, changed, answer } = await superseded();
    const before = (await now()).definition.state;
    const failed = vi.fn(async () => { throw Error("timeout"); });
    await expect(run(failed)).rejects.toThrow("timeout");
    expect((await now()).definition.state).toEqual(before);
    const model = vi.fn(async () => answer);
    await expect(run(model)).rejects.toThrow(JournalConflict);
    const retry = await body({ kind: "trial" });
    await expect(run(model, comparisonBinding(changed.scope, changed.revision, retry.version!), retry))
      .rejects.toThrow(CoachingDisabled);
    expect(model).not.toHaveBeenCalled();
  });

  it("refuses a comparison without its own current authorization or once the journal has moved on", async () => {
    const { store, now, body, run, trial, changed, deadline, answer } = await superseded();
    const model = vi.fn(async () => answer);
    const version = trial.version!;
    for (const binding of ["", trialBinding(changed.scope, changed.revision, version),
      comparisonBinding("other", changed.revision, version), comparisonBinding(changed.scope, "older", version)]) {
      await expect(run(model, binding)).rejects.toThrow(CoachingDisabled);
    }
    const original = (await now()).definition;
    const state = original.state;
    const extra = { role: "athlete" as const, text: "One more thing", week: state.week, action: "discuss" as const };
    for (const moved of [
      { messages: [...state.messages, extra] },
      { accepted: state.decisions[0]!.proposal },
      { pending: state.decisions[0]!.proposal },
      { decisions: [...state.decisions, state.decisions[0]!] },
      { decisions: [{ ...state.decisions[0]!, outcome: "declined" as const }] },
    ]) {
      const row = await store.replace((await now()).version, { ...original, state: { ...state, ...moved } });
      const request = await body({ kind: "trial" });
      await expect(run(model, comparisonBinding(changed.scope, changed.revision, row.version), request))
        .rejects.toThrow(CoachingDisabled);
    }
    await store.replace((await now()).version, original);
    const on = liveRecord({ ...example, weeklyLimit: 2000 }, "fixture", true);
    const request = await body({ kind: "trial" });
    await expect(handleJournal(store, on, request, model, deadline, undefined,
      comparisonBinding(on.scope, on.revision, request.version!))).rejects.toThrow(CoachingDisabled);
    const late = liveRecord({ ...example, weeklyLimit: 2000, asOf: addDaysISO(state.week, 1) }, "fixture");
    const stale = { ...await body({ kind: "trial" }), revision: late.revision };
    await expect(handleJournal(store, late, stale, model, deadline, undefined,
      comparisonBinding(late.scope, late.revision, stale.version!))).rejects.toThrow(CoachingDisabled);
    expect(model).not.toHaveBeenCalled();
  });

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
