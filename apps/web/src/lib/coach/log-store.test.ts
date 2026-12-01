import { describe, expect, it } from "vitest";
import { fakeClient } from "./fake-client";
import { parseLogProposal, replyStore } from "./reply-store";
import type { PreviewRecord } from "./reply-view";
import type { Tell } from "./tell";
import { type WorkoutLog } from "./workout-log";
import { workoutHashOf } from "./workout-hash";

const A = "user-a";
const SINCE = "2026-11-01T00:00:00.000Z";
const log = (over: Partial<WorkoutLog> = {}): WorkoutLog => ({
  date: "2026-11-24", time: null, title: "Lower body",
  exercises: [{ slug: "back-squat-high-bar", sets: [1, 2, 3].map(() => ({ reps: 5, kg: 100, seconds: null, metres: null, rpe: null })) }], cardio: [], notes: null, ...over,
});
const kept = (over: Record<string, unknown> = {}) => ({ log: log(), unmatched: ["zercher squats 3 \u00d7 5"], incomplete: ["face pulls"], warnings: ["A warning."], statementId: "statement-1", costUsd: 0.04, ...over });
const tell: Tell = { kind: "unavailable", modality: "strength", from: "2026-12-07", until: "2026-12-13" };
const preview: PreviewRecord = { title: "Plan change", lines: [], blocked: null, fact: null, ahead: null };

function setup() {
  const fake = fakeClient();
  return { ...fake, store: replyStore(fake.client, fake.client, A) };
}

describe("a workout the athlete told the coach, as it is kept", () => {
  it("is a proposal still to be decided, with the day it was done, what is not saved of it and what the checks said, and what reading it cost", async () => {
    const { store, tables } = setup();
    const made = await store.keepLog(kept());
    expect(tables["coach_proposals"]).toHaveLength(1);
    expect(tables["coach_proposals"]![0]).toMatchObject({ user_id: A, basis: "log:2026-11-24", status: "pending", items: [{ kind: "log", statementId: "statement-1", hash: workoutHashOf(log()), log: log(), unmatched: ["zercher squats 3 \u00d7 5"], incomplete: ["face pulls"], warnings: ["A warning."] }] });
    expect(String(tables["coach_proposals"]![0]!["digest"])).toMatch(/^[a-f0-9]{64}$/);
    expect(tables["coach_memory"]!.map((row) => [row["kind"], row["source"], row["data"]])).toEqual([["action", "app", { costUsd: 0.04, for: "reply" }]]);
    expect(made).toEqual({ proposalId: tables["coach_proposals"]![0]!["id"] });
    expect(await store.logProposals(SINCE, 10)).toEqual([expect.objectContaining({ id: made.proposalId, status: "pending", statementId: "statement-1", basis: "log:2026-11-24", log: log(), unmatched: ["zercher squats 3 \u00d7 5"], incomplete: ["face pulls"], warnings: ["A warning."] })]);
    expect((await store.logProposal(made.proposalId))?.log).toEqual(log());
  });

  it("is the same row when the same workout is told twice, whatever it is called, and what reading it cost is counted both times", async () => {
    const { store, tables } = setup();
    const first = await store.keepLog(kept());
    const again = await store.keepLog(kept({ log: log({ title: "Legs", notes: "felt good" }), statementId: "statement-2", costUsd: 0.05 }));
    expect(again).toEqual({ proposalId: first.proposalId, already: true, status: "pending" });
    expect(tables["coach_proposals"]).toHaveLength(1);
    expect(tables["coach_memory"]!.map((row) => (row["data"] as { costUsd: number }).costUsd)).toEqual([0.04, 0.05]);
    // A workout that was saved is already saved.
    await store.decide(first.proposalId, "approved");
    expect(await store.keepLog(kept({ statementId: "statement-3" }))).toEqual({ proposalId: first.proposalId, already: true, status: "approved" });
    expect(tables["coach_proposals"]).toHaveLength(1);
  });

  it("is a row of its own when it is the same session at another time of the same day, and the same row when it is told again at the same time", async () => {
    const { store, tables } = setup();
    const morning = await store.keepLog(kept({ log: log({ time: "08:00" }) }));
    expect((await store.keepLog(kept({ log: log({ time: "18:00" }), statementId: "statement-2" }))).already).toBeUndefined();
    expect(await store.keepLog(kept({ log: log({ time: "08:00", title: "Legs" }), statementId: "statement-3" }))).toEqual({ proposalId: morning.proposalId, already: true, status: "pending" });
    expect(tables["coach_proposals"]).toHaveLength(2);
  });

  it("is a row of its own when it is another workout the same day, or the same one told again after the athlete declined it", async () => {
    const { store, tables } = setup();
    const first = await store.keepLog(kept());
    const other = await store.keepLog(kept({ log: log({ exercises: [{ slug: "back-squat-high-bar", sets: [{ reps: 3, kg: 120, seconds: null, metres: null, rpe: null }] }] }), statementId: "statement-2" }));
    expect(other.already).toBeUndefined();
    expect(tables["coach_proposals"]).toHaveLength(2);
    await store.decide(first.proposalId, "rejected");
    const told = await store.keepLog(kept({ statementId: "statement-3" }));
    expect(told.already).toBeUndefined();
    expect(tables["coach_proposals"]).toHaveLength(3);
    expect(new Set(tables["coach_proposals"]!.map((row) => row["digest"])).size).toBe(3);
    expect((await store.logProposals(SINCE, 10)).map((entry) => entry.status)).toEqual(["rejected", "pending", "pending"]);
    expect((await store.logProposals(SINCE, 10, ["rejected"])).map((entry) => entry.id)).toEqual([first.proposalId]);
  });

  it("is a row of its own when it is told again after a card for it went stale", async () => {
    const { store, tables } = setup();
    const first = await store.keepLog(kept());
    await store.decide(first.proposalId, "stale");
    expect((await store.keepLog(kept({ statementId: "statement-2" }))).already).toBeUndefined();
    expect(tables["coach_proposals"]).toHaveLength(2);
  });

  it("is the card another request made for the same workout at the same moment, and is not kept twice", async () => {
    const { store, tables } = setup();
    const first = await store.keepLog(kept());
    let reads = 0;
    const racing = { ...store, logProposals: async (...args: Parameters<typeof store.logProposals>) => (reads++ === 0 ? [] : store.logProposals(...args)) };
    expect(await racing.keepLog(kept({ statementId: "statement-2" }))).toEqual({ proposalId: first.proposalId, already: true, status: "pending" });
    expect(tables["coach_proposals"]).toHaveLength(1);
  });

  it("is not kept when it is larger than a proposal can be, and nothing is counted for it", async () => {
    const { store, tables } = setup();
    await expect(store.keepLog(kept({ warnings: ["x".repeat(70_000)] }))).rejects.toThrow();
    expect(tables["coach_proposals"]).toHaveLength(0);
    expect(tables["coach_memory"]).toHaveLength(0);
  });

  it("is left out when it is damaged, and is never read as a change of the plan or a layout", async () => {
    const { store, tables } = setup();
    await store.keepLog(kept());
    const item = (tables["coach_proposals"]![0]!["items"] as Record<string, unknown>[])[0]!;
    (item["log"] as Record<string, unknown>)["exercises"] = [{ slug: "Bad Slug", sets: [] }];
    expect(await store.logProposals(SINCE, 10)).toEqual([]);
    expect(parseLogProposal(tables["coach_proposals"]![0])).toBeNull();
    item["log"] = log();
    item["hash"] = 5;
    expect(await store.logProposals(SINCE, 10)).toEqual([]);
    item["hash"] = workoutHashOf(log());
    item["kind"] = "week";
    expect(parseLogProposal(tables["coach_proposals"]![0])).toBeNull();
    expect(await store.logProposals(SINCE, 10)).toEqual([]);
    expect(await store.weekProposals(SINCE, 10)).toEqual([]);
    expect(await store.proposals(SINCE, 10)).toEqual([]);
  });

  it("is read with nothing left out when it was kept before there was a line for what has no sets", async () => {
    const { store, tables } = setup();
    await store.keepLog(kept());
    const item = (tables["coach_proposals"]![0]!["items"] as Record<string, unknown>[])[0]!;
    delete item["incomplete"];
    expect(parseLogProposal(tables["coach_proposals"]![0])).toMatchObject({ unmatched: ["zercher squats 3 \u00d7 5"], incomplete: [] });
    expect(await store.logProposals(SINCE, 10)).toEqual([expect.objectContaining({ incomplete: [] })]);
  });

  it("does not crowd out the changes the athlete's words came to", async () => {
    const { store } = setup();
    const made = await store.keep({ text: "away that week", noteId: null, questionId: null, quote: null, costUsd: 0, reading: "proposal", basis: "r1:x", tells: [tell], preview });
    for (let i = 0; i < 25; i++) await store.keepLog(kept({ log: log({ exercises: [{ slug: "back-squat-high-bar", sets: [{ reps: i + 1, kg: 100, seconds: null, metres: null, rpe: null }] }] }), statementId: `s-${i}` }));
    expect((await store.proposals(SINCE, 5)).map((entry) => entry.id)).toEqual([made.proposalId]);
    expect(await store.logProposals(SINCE, 20)).toHaveLength(20);
  });

  it("keeps only the words, and what reading them cost, when a workout is kept with them", async () => {
    const { store, tables } = setup();
    const made = await store.keep({ text: "squats 3x5 at 100", noteId: null, questionId: null, quote: null, costUsd: 0.02, reading: "words" });
    expect(made.proposalId).toBeNull();
    expect(tables["coach_memory"]!.map((row) => [row["kind"], row["topic"], row["data"]])).toEqual([["statement", "reply", { text: "squats 3x5 at 100" }], ["action", "model-call", { costUsd: 0.02, for: "reply" }]]);
    expect(tables["coach_proposals"]).toHaveLength(0);
    expect(await store.replies(SINCE, 10)).toEqual([expect.objectContaining({ id: made.statementId, text: "squats 3x5 at 100" })]);
  });

  it("keeps what came of saving it, with the watch activity it was taken to be, and leaves out what is damaged", async () => {
    const { store, tables } = setup();
    await store.keepSaved({ proposalId: "p1", sessionId: "s1", watch: { modality: "strength", startedAt: "2026-11-24T17:32:00.000Z", minutes: 58 } });
    await store.keepSaved({ proposalId: "p2", sessionId: "s2", watch: null });
    expect(tables["coach_memory"]!.map((row) => [row["kind"], row["source"], row["topic"]])).toEqual([["observation", "app", "workout-saved"], ["observation", "app", "workout-saved"]]);
    expect(await store.saved(SINCE, 10)).toEqual([
      { proposalId: "p2", sessionId: "s2", watch: null }, { proposalId: "p1", sessionId: "s1", watch: { modality: "strength", startedAt: "2026-11-24T17:32:00.000Z", minutes: 58 } },
    ]);
    (tables["coach_memory"]![0]!["data"] as Record<string, unknown>)["watch"] = { modality: "strength", minutes: "58" };
    expect((await store.saved(SINCE, 10)).find((entry) => entry.proposalId === "p1")).toEqual({ proposalId: "p1", sessionId: "s1", watch: null });
    (tables["coach_memory"]![1]!["data"] as Record<string, unknown>)["sessionId"] = 4;
    expect((await store.saved(SINCE, 10)).map((entry) => entry.proposalId)).toEqual(["p1"]);
  });
});
