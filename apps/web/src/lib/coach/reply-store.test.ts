import { describe, expect, it } from "vitest";
import type { RoadmapState } from "./coach-state";
import { coachStore } from "./coach-store";
import { fakeClient } from "./fake-client";
import { parseProposal, READING_TOPIC, replyStore, REPLY_TOPIC, swimWeekKey } from "./reply-store";
import type { PreviewRecord } from "./reply-view";
import type { Tell } from "./tell";

const A = "user-a";
const B = "user-b";
const SINCE = "2026-11-01T00:00:00.000Z";
const tell: Tell = { kind: "unavailable", modality: "strength", from: "2026-12-07", until: "2026-12-13" };
const preview: PreviewRecord = {
  title: "Plan change", lines: [{ tone: "ok", text: "No strength 7 Dec to 13 Dec" }], blocked: null, fact: { label: "Week of 7 Dec", value: "445 \u2192 295 min" },
  ahead: [{ weekStart: "2026-12-07", kind: "build", total: 295, was: 445, minutes: { run: 100 } }],
};
const proposal = { reading: "proposal" as const, basis: "r4:abc", tells: [tell], preview };
const redraw = {
  candidate: { id: "c2", phases: [{ id: "n1", role: "build" as const, from: "2026-12-07", until: "2026-12-20", objective: "Build.", basis: "assumed" as const, targets: { run: 100 } }], tradeoffs: ["Moved the taper."] },
  because: { athleteSaid: "The race is a week later" },
};
const base = { text: "I'm away 7 to 13 December", noteId: "run-1", questionId: "q0", quote: "Can you travel?", costUsd: 0.0123 };
const roadmap = { roadmap: { revisions: [{ id: "r5" }] }, assumptions: [], tradeoffs: [] } as unknown as RoadmapState;

function setup() {
  const fake = fakeClient();
  return { ...fake, store: replyStore(fake.client, fake.client, A) };
}

describe("what the coach keeps of the conversation", () => {
  it("round-trips a long follow-up and never presents partial or foreign reply fragments", async () => {
    const { store, tables } = setup();
    const question = `${"水泳 🏊 ".repeat(2300)}How did it feel?`;
    const followUp = { asked: [question], assessment: { scope: "season" as const, propose: true } };
    const { statementId } = await store.keep({ ...base, reading: "words", followUp, says: question, sections: [{ label: "Question", text: question }] });
    expect((await store.statement(statementId))?.followUp).toEqual(followUp);
    expect((await store.replies(SINCE, 1, { followUpsOnly: true }))[0]?.followUp).toEqual(followUp);
    expect((await store.says(SINCE, 1))[0]?.text).toBe(question);
    expect(await store.answered("run-1")).toEqual(["q0"]);
    const part = tables.coach_memory!.find((row) => row.kind === "observation" && row.topic === "reply-part")!;
    part.user_id = B;
    await expect(store.says(SINCE, 1)).rejects.toThrow();
  });

  it("keeps the words as what the athlete said and the changes as a proposal still to be decided, with what the call cost as what the app did", async () => {
    const { store, tables } = setup();
    const kept = await store.keep({ ...base, ...proposal });
    expect(tables["coach_memory"]!.map((row) => [row["kind"], row["source"], row["topic"]])).toEqual([["statement", "athlete", REPLY_TOPIC], ["action", "app", "model-call"]]);
    expect(tables["coach_memory"]![0]).toMatchObject({ id: kept.statementId, user_id: A, data: { text: base.text, noteId: "run-1", questionId: "q0", quote: "Can you travel?" } });
    expect(tables["coach_memory"]![1]!["data"]).toEqual({ costUsd: 0.0123, for: "reply" });
    expect(tables["coach_proposals"]).toHaveLength(1);
    expect(tables["coach_proposals"]![0]).toMatchObject({ user_id: A, basis: "r4:abc", status: "pending", items: [{ statementId: kept.statementId, tells: [tell], preview }] });
    expect(String(tables["coach_proposals"]![0]!["digest"])).toMatch(/^[a-f0-9]{64}$/);
    expect(kept.proposalId).toBe(tables["coach_proposals"]![0]!["id"]);
  });

  it("keeps what came to nothing as what the app recorded, with no proposal", async () => {
    const { store, tables } = setup();
    const kept = await store.keep({ ...base, reading: "nothing", lines: [{ tone: "ask", text: "When does it start?" }] });
    expect(kept.proposalId).toBeNull();
    expect(tables["coach_proposals"]).toHaveLength(0);
    expect(tables["coach_memory"]!.map((row) => [row["kind"], row["topic"]])).toEqual([["statement", REPLY_TOPIC], ["observation", READING_TOPIC], ["action", "model-call"]]);
    // What the athlete's side wrote on that topic is not what the app recorded.
    tables["coach_memory"]!.push({ id: "w", user_id: A, kind: "action", topic: READING_TOPIC, source: "app", recorded_at: "2026-11-02T00:00:00.000Z", data: { statementId: "s", lines: [] } });
    expect(await store.nothings(SINCE, 10)).toEqual([expect.objectContaining({ statementId: kept.statementId, lines: [{ tone: "ask", text: "When does it start?" }] })]);
  });

  it("keeps no cost when there was none, and the same words twice as two replies", async () => {
    const { store, tables } = setup();
    await store.keep({ ...base, ...proposal, costUsd: 0 });
    await store.keep({ ...base, ...proposal, costUsd: 0 });
    expect(tables["coach_memory"]!.filter((row) => row["kind"] === "action")).toHaveLength(0);
    expect(tables["coach_proposals"]).toHaveLength(2);
    expect(new Set(tables["coach_proposals"]!.map((row) => row["digest"])).size).toBe(2);
  });

  it("reads the conversation back in order, for the athlete it is for and since the day asked", async () => {
    const { client, tables } = fakeClient();
    const mine = replyStore(client, client, A);
    const theirs = replyStore(client, client, B);
    const first = await mine.keep({ ...base, text: "first", ...proposal });
    await mine.keep({ ...base, text: "second", questionId: null, noteId: null, quote: null, reading: "nothing", lines: [] });
    await theirs.keep({ ...base, text: "not mine", ...proposal });
    tables["coach_memory"]!.push({ id: "old", user_id: A, kind: "statement", topic: REPLY_TOPIC, source: "athlete", recorded_at: "2026-10-01T00:00:00.000Z", data: { text: "older" } });

    expect((await mine.replies(SINCE, 10)).map((reply) => reply.text)).toEqual(["first", "second"]);
    expect(await mine.replies(SINCE, 10)).toEqual([
      { id: first.statementId, recordedAt: expect.any(String), text: "first", noteId: "run-1", questionId: "q0", quote: "Can you travel?" },
      expect.objectContaining({ text: "second", noteId: null, questionId: null, quote: null }),
    ]);
    // Past the limit it is the oldest that drop, not the latest message.
    expect((await mine.replies(SINCE, 1)).map((reply) => reply.text)).toEqual(["second"]);
    expect((await mine.proposals(SINCE, 10)).map((entry) => entry.statementId)).toEqual([first.statementId]);
    expect((await theirs.proposals(SINCE, 10))).toHaveLength(1);
    expect(await mine.proposal(first.proposalId!)).toMatchObject({ id: first.proposalId, status: "pending", basis: "r4:abc", tells: [tell], preview });
    expect(await theirs.proposal(first.proposalId!)).toBeNull();
  });

  it("keeps the latest when there are more than the limit, whatever kind they are", async () => {
    const { store } = setup();
    const nothing = { ...base, questionId: null, noteId: null, quote: null, reading: "nothing" as const, lines: [] };
    const first = await store.keep({ ...base, text: "first", ...proposal });
    const second = await store.keep({ ...base, text: "second", ...proposal });
    await store.keep({ ...nothing, text: "third" });
    await store.keep({ ...nothing, text: "fourth" });
    expect((await store.proposals(SINCE, 1)).map((entry) => entry.statementId)).toEqual([second.statementId]);
    expect((await store.proposals(SINCE, 5)).map((entry) => entry.statementId)).toEqual([first.statementId, second.statementId]);
    expect(await store.nothings(SINCE, 1)).toHaveLength(1);
    expect((await store.nothings(SINCE, 1))[0]!.recordedAt > (await store.nothings(SINCE, 5))[0]!.recordedAt).toBe(true);
    expect((await store.replies(SINCE, 2)).map((reply) => reply.text)).toEqual(["third", "fourth"]);
  });

  it("leaves out what is damaged and never draws it", async () => {
    const { client, tables } = fakeClient();
    const store = replyStore(client, client, A);
    await store.keep({ ...base, ...proposal });
    const good = tables["coach_proposals"]![0]!;
    const bad = (items: unknown, status = "pending", basis: unknown = "r4:abc") => tables["coach_proposals"]!.push({ ...good, id: `bad-${tables["coach_proposals"]!.length}`, items, status, basis });
    bad([]); bad("x"); bad([{ tells: "x", preview }]); bad([{ tells: [], preview }]); bad([{ tells: [{ kind: "teleport" }], preview }]); bad([{ tells: [tell] }]); bad([{ tells: [tell], preview }], "approved?"); bad([{ tells: [tell], preview }], "pending", 3);
    expect(await store.proposals(SINCE, 20)).toHaveLength(1);
    tables["coach_memory"]!.push({ id: "x", user_id: A, kind: "statement", topic: REPLY_TOPIC, source: "athlete", recorded_at: "2026-11-02T00:00:00.000Z", data: { text: "  " } }, { id: "y", user_id: A, kind: "statement", topic: REPLY_TOPIC, source: "athlete", recorded_at: "2026-11-02T00:00:00.000Z", data: {} });
    expect(await store.replies(SINCE, 20)).toHaveLength(1);
    // Only what the athlete said is what they said: an entry the app made on the same topic is not.
    tables["coach_memory"]!.push({ id: "z", user_id: A, kind: "action", topic: REPLY_TOPIC, source: "app", recorded_at: "2026-11-02T00:00:00.000Z", data: { text: "app text" } });
    expect((await store.replies(SINCE, 20)).map((reply) => reply.text)).toEqual([base.text]);
  });

  it("keeps the season the coach drew again for the events with the proposal it belongs to, and reads it back with what it was asked for", async () => {
    const { store, tables } = setup();
    const { proposalId } = await store.keep({ ...base, ...proposal, redraw });
    expect((tables["coach_proposals"]![0]!["items"] as { redraw: unknown }[])[0]!.redraw).toEqual(redraw);
    expect(await store.proposal(proposalId!)).toMatchObject({ id: proposalId, tells: [tell], preview, redraw });
    // A proposal that needed none has none.
    const plain = await store.keep({ ...base, ...proposal });
    expect((await store.proposal(plain.proposalId!))).not.toHaveProperty("redraw");
    expect((tables["coach_proposals"]![1]!["items"] as Record<string, unknown>[])[0]).not.toHaveProperty("redraw");
  });

  it("refuses a proposal too large for the table before anything is written, and does not apply one whose season is damaged", async () => {
    const { store, tables } = setup();
    await expect(store.keep({ ...base, ...proposal, redraw: { ...redraw, candidate: { ...redraw.candidate, tradeoffs: ["x".repeat(70_000)] } } })).rejects.toThrow("could not be read or kept");
    expect(tables["coach_proposals"]).toHaveLength(0);
    expect(tables["coach_memory"]).toHaveLength(0);

    await store.keep({ ...base, ...proposal, redraw });
    const row = tables["coach_proposals"]![0]!;
    const item = (row["items"] as Record<string, unknown>[])[0]!;
    const read = (kept: unknown) => parseProposal({ ...row, items: [{ ...item, redraw: kept }] });
    expect(read(redraw)).toMatchObject({ redraw });
    expect(read({ ...redraw, because: { athleteSaid: "  ", coachSuggested: 5 } })).toMatchObject({ redraw: { candidate: redraw.candidate, because: {} } });
    for (const damaged of [{ candidate: { id: "c2", phases: [] } }, { candidate: { id: "c2" } }, { candidate: "x" }, {}, "x", null, 5]) expect(read(damaged), JSON.stringify(damaged)).toBeNull();
  });

  it("reads a kept redraw as it is shown: its phases are phases, what the coach said is a few short sentences, and what does not meet that is not applied", async () => {
    const { store, tables } = setup();
    await store.keep({ ...base, ...proposal, redraw });
    const row = tables["coach_proposals"]![0]!;
    const item = (row["items"] as Record<string, unknown>[])[0]!;
    const read = (kept: unknown) => parseProposal({ ...row, items: [{ ...item, redraw: kept }] });
    const phase = redraw.candidate.phases[0]!;
    const candidate = (over: Record<string, unknown>) => ({ ...redraw, candidate: { ...redraw.candidate, ...over } });
    // What is not a list of text is none, and what is too long or too many is cut to what is shown.
    for (const said of ["a sentence", { no: 1 }, 5, null]) expect(read(candidate({ tradeoffs: said, assumptions: said }))!.redraw!.candidate).toMatchObject({ tradeoffs: [], assumptions: [] });
    const wordy = read(candidate({ tradeoffs: [...Array.from({ length: 8 }, (_, index) => `${index}${"x".repeat(600)}`), 4, null], assumptions: ["Fine.", {}, "  "] }))!.redraw!.candidate;
    expect(wordy.tradeoffs).toHaveLength(6);
    expect(wordy.tradeoffs!.every((saying) => saying.length === 500)).toBe(true);
    expect(wordy.assumptions).toEqual(["Fine."]);
    const objective = `${"Continue the build. ".repeat(18)}Extend only if the previous ride felt comfortable.`;
    const long = read(candidate({ phases: [{ ...phase, id: "i".repeat(200), objective }] }))!.redraw!.candidate.phases[0]!;
    expect(long.id).toHaveLength(80);
    expect(long.objective).toBe(objective);
    // A phase that is nothing, has no targets or no day, or carries minutes that are not numbers is a season that is not applied, and so is a damaged digest read as none.
    const { targets: _dropped, ...noTargets } = phase;
    void _dropped;
    for (const damaged of [null, "x", [], { ...phase, targets: "x" }, { ...phase, targets: { run: "a lot" } }, { ...phase, until: "2027-13-01" }, { ...phase, from: 5 }, { ...phase, objective: 5 }, noTargets]) {
      expect(read(candidate({ phases: [phase, damaged] })), JSON.stringify(damaged)).toBeNull();
    }
    expect(read({ ...redraw, digest: "ab12" })!.redraw!.digest).toBe("ab12");
    expect(read({ ...redraw, digest: 5 })!.redraw).not.toHaveProperty("digest");
  });

  it("reads a kept preview with its weeks and figure only when they are what they should be", () => {
    const row = (item: unknown) => ({ id: "p", basis: "b", status: "pending", created_at: "2026-11-01T00:00:00Z", items: [item] });
    const read = parseProposal(row({ statementId: "s", tells: [tell], preview: { ...preview, ahead: [...preview.ahead!, { weekStart: 3 }, { weekStart: "x", kind: "party", total: 1, minutes: {} }], fact: { label: 1 }, blocked: "" } }));
    expect(read?.preview).toEqual({ ...preview, fact: null, blocked: null });
    const completed = { weekStart: "2026-12-07", minutes: { run: 40, swim: 10, strength: 30, bike: 0, mobility: 0, hyrox: 0 } };
    expect(parseProposal(row({ statementId: "s", tells: [tell], preview: { ...preview, completed } }))?.preview.completed).toEqual(completed);
  });

  it("keeps the weeks of a kept preview that are an outline as an outline, and no others", () => {
    const row = (ahead: unknown[]) => ({ id: "p", basis: "b", status: "pending", created_at: "2026-11-01T00:00:00Z", items: [{ statementId: "s", tells: [tell], preview: { ...preview, ahead } }] });
    const week = { weekStart: "2027-07-05", kind: "taper", total: 0, was: null, minutes: {} };
    expect(parseProposal(row([{ ...week, outline: true }, { ...week, weekStart: "2027-07-12", outline: "yes" }, { ...week, weekStart: "2027-07-19" }]))?.preview.ahead).toEqual([
      { ...week, outline: true }, { ...week, weekStart: "2027-07-12" }, { ...week, weekStart: "2027-07-19" },
    ]);
  });

  it("decides a proposal once, for its own athlete only", async () => {
    const { client, tables } = fakeClient();
    const mine = replyStore(client, client, A);
    const { proposalId } = await mine.keep({ ...base, ...proposal });
    expect(await replyStore(client, client, B).decide(proposalId!, "approved")).toBe(false);
    expect(tables["coach_proposals"]![0]!["status"]).toBe("pending");
    expect(await mine.decide(proposalId!, "approved")).toBe(true);
    expect(tables["coach_proposals"]![0]).toMatchObject({ status: "approved", decided_at: expect.any(String) });
    expect(await mine.decide(proposalId!, "rejected")).toBe(false);
    expect((await mine.proposal(proposalId!))?.status).toBe("approved");
  });

  it("says it could not keep it when the database fails, and keeps no proposal without the words", async () => {
    const { store, failing, tables } = setup();
    failing.add("coach_memory");
    await expect(store.keep({ ...base, ...proposal })).rejects.toThrow("could not be read or kept");
    expect(tables["coach_proposals"]).toHaveLength(0);
    await expect(store.replies(SINCE, 5)).rejects.toThrow("could not be read or kept");
  });
});

describe("keeping what the athlete told the coach", () => {
  async function stateOf() {
    const fake = fakeClient();
    const coach = coachStore(fake.client, A);
    await coach.saveState({ intake: { v: 1 }, roadmap, shared: true });
    const read = (await coach.state())!;
    fake.tables["coach_proposals"]!.push({ user_id: A, id: "p", status: "pending" });
    return { ...fake, coach, read, store: replyStore(fake.client, fake.client, A) };
  }

  it("keeps the intake and the season together when the state is still as it was read", async () => {
    const { store, read, coach } = await stateOf();
    const next = { roadmap: { revisions: [{ id: "r5" }, { id: "r6" }] }, assumptions: [], tradeoffs: [] } as unknown as RoadmapState;
    expect(await store.keepTold({ proposalId: "p", intake: { v: 2 }, roadmap: next, expectedUpdatedAt: read.updatedAt! })).toBe(true);
    const after = await coach.state();
    expect(after).toMatchObject({ intake: { v: 2 }, shared: true });
    expect(after?.roadmap?.roadmap.revisions).toHaveLength(2);
  });

  it("keeps only the intake, and leaves the season as it was, when the season does not change", async () => {
    const { store, read, coach } = await stateOf();
    expect(await store.keepTold({ proposalId: "p", intake: { v: 3 }, roadmap: null, expectedUpdatedAt: read.updatedAt! })).toBe(true);
    const after = await coach.state();
    expect(after?.intake).toEqual({ v: 3 });
    expect(after?.roadmap?.roadmap.revisions).toHaveLength(1);
  });

  it("keeps nothing when the state has changed since it was read, as when a week was carried forward in the meantime", async () => {
    const { store, read, tables } = await stateOf();
    tables["coach_state"]![0]!["updated_at"] = "2099-01-01T00:00:00.000Z";
    expect(await store.keepTold({ proposalId: "p", intake: { v: 9 }, roadmap: null, expectedUpdatedAt: read.updatedAt! })).toBe(false);
    expect(tables["coach_state"]![0]!["intake"]).toEqual({ v: 1 });
  });

  it("changes only its own athlete's state", async () => {
    const { client, tables, read } = await stateOf();
    await coachStore(client, B).saveState({ intake: { b: 1 } });
    tables["coach_state"]![1]!["updated_at"] = read.updatedAt;
    expect(await replyStore(client, client, A).keepTold({ proposalId: "p", intake: { v: 5 }, roadmap: null, expectedUpdatedAt: read.updatedAt! })).toBe(true);
    expect(tables["coach_state"]!.map((row) => JSON.stringify(row["intake"]))).toEqual(['{"v":5}', '{"b":1}']);
  });
});

describe("what the coach keeps of the watch swims it has settled", () => {
  it("keeps a swim recorded and a swim put aside as what the app recorded, and reads them back newest first for its own athlete since the day given", async () => {
    const { client, tables } = fakeClient();
    const store = replyStore(client, client, A);
    await store.keepSwimRecorded({ activityId: "a1", workoutId: "w1", sessionId: "s1" });
    await store.keepSwimDeclined({ activityId: "a2" });
    await replyStore(client, client, B).keepSwimDeclined({ activityId: "b1" });
    expect(await store.swimMarks(SINCE, 1)).toEqual([expect.objectContaining({ activityId: "a2" })]);
    tables["coach_memory"]!.push(
      { id: "old", user_id: A, kind: "observation", topic: "swim-declined", source: "app", recorded_at: "2026-10-01T00:00:00.000Z", data: { activityId: "old" } },
      { id: "wrong-kind", user_id: A, kind: "action", topic: "swim-declined", source: "app", recorded_at: "2026-12-02T00:00:00.000Z", data: { activityId: "wrong-kind" } },
      { id: "other-topic", user_id: A, kind: "observation", topic: "workout-saved", source: "app", recorded_at: "2026-12-02T00:00:00.000Z", data: { activityId: "other-topic" } },
      { id: "no-id", user_id: A, kind: "observation", topic: "swim-recorded", source: "app", recorded_at: "2026-12-02T00:00:00.000Z", data: { workoutId: "w9" } },
    );
    expect(tables["coach_memory"]!.slice(0, 2).map((row) => [row["kind"], row["source"], row["topic"]])).toEqual([["observation", "app", "swim-recorded"], ["observation", "app", "swim-declined"]]);
    expect(await store.swimMarks(SINCE, 10)).toEqual([
      { activityId: "a2", outcome: "declined", workoutId: null, sessionId: null, recordedAt: expect.any(String) },
      { activityId: "a1", outcome: "recorded", workoutId: "w1", sessionId: "s1", recordedAt: expect.any(String) },
    ]);
  });

  it("fails loudly when the database does, and not as nothing settled", async () => {
    const { client, failing } = fakeClient();
    const store = replyStore(client, client, A);
    failing.add("coach_memory");
    await expect(store.swimMarks(SINCE, 10)).rejects.toThrow();
    await expect(store.keepSwimRecorded({ activityId: "a1", workoutId: "w1", sessionId: "s1" })).rejects.toThrow();
    await expect(store.keepSwimDeclined({ activityId: "a1" })).rejects.toThrow();
  });
});

describe("what the coach keeps of the weeks of swims it asked the effort of", () => {
  it("keeps a week asked as what the app recorded, and reads the weeks back as keys for its own athlete since the day given", async () => {
    const { client, tables } = fakeClient();
    const store = replyStore(client, client, A);
    await store.keepSwimEffortAsked({ planId: "p1", week: 2 });
    await replyStore(client, client, B).keepSwimEffortAsked({ planId: "p9", week: 0 });
    tables["coach_memory"]!.push(
      { id: "old", user_id: A, kind: "observation", topic: "swim-effort-asked", source: "app", recorded_at: "2026-10-01T00:00:00.000Z", data: { planId: "p0", week: 1 } },
      { id: "wrong-kind", user_id: A, kind: "action", topic: "swim-effort-asked", source: "app", recorded_at: "2026-12-02T00:00:00.000Z", data: { planId: "p2", week: 1 } },
      { id: "other-topic", user_id: A, kind: "observation", topic: "swim-declined", source: "app", recorded_at: "2026-12-02T00:00:00.000Z", data: { planId: "p3", week: 1 } },
      { id: "no-week", user_id: A, kind: "observation", topic: "swim-effort-asked", source: "app", recorded_at: "2026-12-02T00:00:00.000Z", data: { planId: "p4" } },
    );
    expect(tables["coach_memory"]![0]).toMatchObject({ kind: "observation", source: "app", topic: "swim-effort-asked", data: { planId: "p1", week: 2 } });
    expect(await store.swimEffortsAsked(SINCE, 10)).toEqual([swimWeekKey("p1", 2)]);
  });

  it("fails loudly when the database does, and not as nothing asked", async () => {
    const { client, failing } = fakeClient();
    const store = replyStore(client, client, A);
    failing.add("coach_memory");
    await expect(store.swimEffortsAsked(SINCE, 10)).rejects.toThrow();
    await expect(store.keepSwimEffortAsked({ planId: "p1", week: 2 })).rejects.toThrow();
  });
});

describe("what a reply costs against the month", () => {
  it("is counted with the runs of the month it falls in, for its own athlete", async () => {
    const { client, tables } = fakeClient();
    const store = replyStore(client, client, A);
    await store.keep({ ...base, ...proposal, costUsd: 0.5 });
    await replyStore(client, client, B).keep({ ...base, ...proposal, costUsd: 7 });
    tables["coach_memory"]!.push({ id: "last-month", user_id: A, kind: "action", topic: "model-call", source: "app", recorded_at: "2026-11-30T23:59:00.000Z", data: { costUsd: 3 } });
    tables["coach_memory"]!.push({ id: "other", user_id: A, kind: "action", topic: "something-else", source: "app", recorded_at: "2026-12-02T00:00:00.000Z", data: { costUsd: 4 } });
    tables["coach_runs"]!.push({ id: "run", user_id: A, kind: "week_note", for_day: "2026-12-01", status: "done", cost_usd: 0.25 });
    expect(await coachStore(client, A).spentInMonth("2026-12-15")).toBe(0.75);
    expect(await coachStore(client, A).spentInMonth("2026-11-15")).toBe(3);
  });
});

describe("what the coach keeps of the runs and rides the athlete rated", () => {
  const effort = { activityId: "20111222333", rpe: 7, date: "2026-12-09", modality: "run" as const, minutes: 48 };

  it("keeps a rating, and a run or ride put aside, as what the app recorded, and reads them back newest first for its own athlete since the day given", async () => {
    const { client, tables } = fakeClient();
    const store = replyStore(client, client, A);
    await store.keepEffort(effort);
    await store.keepEffort({ ...effort, activityId: "20111222444", rpe: null, modality: "bike", minutes: 95 });
    await replyStore(client, client, B).keepEffort({ ...effort, activityId: "b1" });
    expect(tables["coach_memory"]!.slice(0, 2).map((row) => [row["kind"], row["source"], row["topic"]])).toEqual([["observation", "app", "effort-rated"], ["observation", "app", "effort-rated"]]);
    expect(tables["coach_memory"]![0]).toMatchObject({ user_id: A, data: { activityId: "20111222333", rpe: 7, date: "2026-12-09", modality: "run", minutes: 48 } });
    expect(await store.effortMarks(SINCE, 10)).toEqual([
      { activityId: "20111222444", rpe: null, date: "2026-12-09", modality: "bike", minutes: 95, recordedAt: expect.any(String) },
      { activityId: "20111222333", rpe: 7, date: "2026-12-09", modality: "run", minutes: 48, recordedAt: expect.any(String) },
    ]);
    expect(await store.effortMarks(SINCE, 1)).toHaveLength(1);
  });

  it("reads only what the app recorded as a rating of its own athlete since the day given, and leaves out a row that is damaged: varying only that", async () => {
    const { client, tables } = fakeClient();
    const store = replyStore(client, client, A);
    const row = (id: string, data: Record<string, unknown>, over: Record<string, unknown> = {}) => ({ id, user_id: A, kind: "observation", topic: "effort-rated", source: "app", recorded_at: "2026-12-02T00:00:00.000Z", data: { ...effort, activityId: id, ...data }, ...over });
    tables["coach_memory"]!.push(
      row("good", {}), row("old", {}, { recorded_at: "2026-10-01T00:00:00.000Z" }), row("wrong-kind", {}, { kind: "action" }), row("other-topic", {}, { topic: "swim-declined" }),
      row("no-id", { activityId: undefined }), row("zero", { rpe: 0 }), row("eleven", { rpe: 11 }), row("half", { rpe: 6.5 }), row("text", { rpe: "7" }), row("no-rpe", { rpe: undefined }),
      row("swim", { modality: "swim" }), row("no-modality", { modality: undefined }), row("bad-date", { date: "9 Dec" }), row("minutes", { minutes: "48" }), row("negative", { minutes: -1 }), row("no-data", {}, { data: null }),
    );
    expect((await store.effortMarks(SINCE, 50)).map((mark) => mark.activityId)).toEqual(["good"]);
  });

  it("fails loudly when the database does, and not as nothing rated", async () => {
    const { client, failing } = fakeClient();
    const store = replyStore(client, client, A);
    failing.add("coach_memory");
    await expect(store.effortMarks(SINCE, 10)).rejects.toThrow();
    await expect(store.keepEffort(effort)).rejects.toThrow();
  });
});
