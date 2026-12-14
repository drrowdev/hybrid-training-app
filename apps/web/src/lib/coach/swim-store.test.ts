import { describe, expect, it } from "vitest";
import { fakeClient } from "./fake-client";
import { parseSwimProposal, replyStore } from "./reply-store";
import { storedSwimPlan } from "./swim-proposal-fixtures";

const A = "user-a";
const BASIS = "r4:abc";
const ASK = ["How far can you swim without stopping?"];
const EVER = "1970-01-01T00:00:00Z";

function setup() {
  const fake = fakeClient();
  return { ...fake, store: replyStore(fake.client, fake.client, A) };
}
const spent = (tables: Record<string, Record<string, unknown>[]>) => tables["coach_memory"]!.map((row) => row["data"]);

describe("what the coach keeps of a swimming plan", () => {
  it("keeps the plan as a proposal still to be decided, with its cost as what the app did, and reads it back as it was kept", async () => {
    const { store, tables } = setup();
    const plan = await storedSwimPlan();
    const kept = await store.keepSwim({ basis: BASIS, plan, costUsd: 0.0321 });
    expect(tables["coach_proposals"]).toHaveLength(1);
    expect(tables["coach_proposals"]![0]).toMatchObject({ user_id: A, basis: BASIS, status: "pending", items: [{ kind: "swim", basis: BASIS, ask: [], plan: { digest: plan.digest } }] });
    expect(spent(tables)).toEqual([{ costUsd: 0.0321, for: "swim" }]);
    expect(await store.swimProposal(kept.proposalId)).toEqual({ id: kept.proposalId, createdAt: expect.any(String), status: "pending", basis: BASIS, ask: [], plan });
    expect((await store.swimProposals(EVER, 10)).map((entry) => entry.id)).toEqual([kept.proposalId]);
  });

  it("is a plan that replaces another as it was kept, and one that replaces none as it was", async () => {
    const { store } = setup();
    const replacing = await storedSwimPlan({}, { replaces: { id: "00000000-0000-4000-8000-0000000000a1", endedOn: "2027-01-16" } });
    const kept = await store.keepSwim({ basis: BASIS, plan: replacing, costUsd: 0.01 });
    expect((await store.swimProposal(kept.proposalId))!.plan).toEqual(replacing);
    expect((await store.swimProposal(kept.proposalId))!.plan).toMatchObject({ replaces: { endedOn: "2027-01-16" }, form: { replacePlanId: "00000000-0000-4000-8000-0000000000a1" } });
    const plain = await storedSwimPlan();
    const other = await store.keepSwim({ basis: "r4:def", plan: plain, costUsd: 0.01 });
    expect((await store.swimProposal(other.proposalId))!.plan).not.toHaveProperty("replaces");
  });

  it("keeps the questions in place of a plan, and reads them back as questions with no plan", async () => {
    const { store } = setup();
    const kept = await store.keepSwim({ basis: BASIS, ask: ASK, costUsd: 0.01 });
    expect(await store.swimProposal(kept.proposalId)).toMatchObject({ status: "pending", basis: BASIS, ask: ASK, plan: null });
  });

  it("is the one still open for the basis when it is asked for again: not kept twice and not paid for as a new one, however many at once", async () => {
    const { store, tables } = setup();
    const plan = await storedSwimPlan();
    const first = await store.keepSwim({ basis: BASIS, plan, costUsd: 0.02 });
    expect(await store.keepSwim({ basis: BASIS, plan, costUsd: 0.02 })).toEqual({ proposalId: first.proposalId, already: true, status: "pending" });
    expect(tables["coach_proposals"]).toHaveLength(1);
    const racing = setup();
    const both = await Promise.all([racing.store.keepSwim({ basis: BASIS, plan, costUsd: 0.02 }), racing.store.keepSwim({ basis: BASIS, plan, costUsd: 0.02 })]);
    expect(racing.tables["coach_proposals"]).toHaveLength(1);
    expect(both.filter((made) => made.already)).toHaveLength(1);
    expect(new Set(both.map((made) => made.proposalId)).size).toBe(1);
  });

  it("supersedes the one still open for another basis: what they said since is a proposal of its own", async () => {
    const { store } = setup();
    const plan = await storedSwimPlan();
    const old = await store.keepSwim({ basis: BASIS, plan, costUsd: 0.02 });
    const next = await store.keepSwim({ basis: "r4:def", ask: ASK, costUsd: 0.02 });
    expect(next.already).toBeUndefined();
    expect((await store.swimProposal(old.proposalId))!.status).toBe("superseded");
    expect((await store.swimProposal(next.proposalId))!.status).toBe("pending");
  });

  it("is a proposal of its own again for the same basis once the athlete has declined, accepted or left it: what has become of the ones before it is part of what it is", async () => {
    const { store, tables } = setup();
    const plan = await storedSwimPlan();
    const first = await store.keepSwim({ basis: BASIS, plan, costUsd: 0.02 });
    expect(await store.decide(first.proposalId, "rejected")).toBe(true);
    const second = await store.keepSwim({ basis: BASIS, plan, costUsd: 0.02 });
    expect(second.proposalId).not.toBe(first.proposalId);
    expect(second.already).toBeUndefined();
    expect(await store.decide(second.proposalId, "stale")).toBe(true);
    const third = await store.keepSwim({ basis: BASIS, plan, costUsd: 0.02 });
    expect([first.proposalId, second.proposalId].includes(third.proposalId)).toBe(false);
    expect(tables["coach_proposals"]!.map((row) => row["digest"])).toHaveLength(3);
    expect(new Set(tables["coach_proposals"]!.map((row) => row["digest"])).size).toBe(3);
  });

  it("is a proposal of its own again after the athlete accepted it, and after another basis replaced it: every end a proposal came to is part of what the next one is", async () => {
    const { store } = setup();
    const plan = await storedSwimPlan();
    const first = await store.keepSwim({ basis: BASIS, plan, costUsd: 0.01 });
    expect(await store.decide(first.proposalId, "approved")).toBe(true);
    const second = await store.keepSwim({ basis: BASIS, plan, costUsd: 0.01 });
    expect(second.proposalId).not.toBe(first.proposalId);
    await store.keepSwim({ basis: "r4:def", ask: ASK, costUsd: 0.01 });
    expect((await store.swimProposal(second.proposalId))!.status).toBe("superseded");
    const third = await store.keepSwim({ basis: BASIS, plan, costUsd: 0.01 });
    expect([first.proposalId, second.proposalId].includes(third.proposalId)).toBe(false);
    expect(third.already).toBeUndefined();
  });

  it("is read as superseded once the athlete took the accepted plan back, whichever way it is read, while the proposal itself stays as it was decided, and a plan is kept for the same basis again", async () => {
    const { store, tables } = setup();
    const plan = await storedSwimPlan();
    const first = await store.keepSwim({ basis: BASIS, plan, costUsd: 0.01 });
    await store.decide(first.proposalId, "approved");
    expect((await store.swimProposal(first.proposalId))!.status).toBe("approved");
    await store.keepUndone({ proposalId: first.proposalId, statementId: null, sessionId: null });
    expect((await store.swimProposal(first.proposalId))!.status).toBe("superseded");
    expect((await store.swimProposals(EVER, 10)).map((entry) => entry.status)).toEqual(["superseded"]);
    expect(await store.swimProposals(EVER, 10, ["approved"])).toEqual([]);
    expect(tables["coach_proposals"]![0]).toMatchObject({ status: "approved" });
    const again = await store.keepSwim({ basis: BASIS, plan, costUsd: 0.01 });
    expect(again.already).toBeUndefined();
    expect((await store.swimProposal(again.proposalId))!.status).toBe("pending");
  });

  it("reads the newest ones when it is given a limit, oldest first", async () => {
    const { store } = setup();
    const plan = await storedSwimPlan();
    const older = await store.keepSwim({ basis: BASIS, plan, costUsd: 0.01 });
    const newer = await store.keepSwim({ basis: "r4:def", ask: ASK, costUsd: 0.01 });
    expect((await store.swimProposals(EVER, 1)).map((entry) => entry.id)).toEqual([newer.proposalId]);
    expect((await store.swimProposals(EVER, 2)).map((entry) => entry.id)).toEqual([older.proposalId, newer.proposalId]);
  });

  it("replaces the questions still open for the basis with the next request, whether it comes to a plan or to questions again, and is not asked twice at once", async () => {
    const { store } = setup();
    const plan = await storedSwimPlan();
    const asked = await store.keepSwim({ basis: BASIS, ask: ASK, costUsd: 0.01 });
    const made = await store.keepSwim({ basis: BASIS, plan, costUsd: 0.01 });
    expect(made.already).toBeUndefined();
    expect((await store.swimProposal(asked.proposalId))!.status).toBe("superseded");
    expect((await store.swimProposal(made.proposalId))!.status).toBe("pending");
    const again = setup();
    const first = await again.store.keepSwim({ basis: BASIS, ask: ASK, costUsd: 0.01 });
    const second = await again.store.keepSwim({ basis: BASIS, ask: ["Which strokes do you swim?"], costUsd: 0.01 });
    expect(second.proposalId).not.toBe(first.proposalId);
    expect((await again.store.swimProposal(first.proposalId))!.status).toBe("superseded");
    expect((await again.store.swimProposals(EVER, 10, ["pending"])).map((entry) => entry.ask)).toEqual([["Which strokes do you swim?"]]);
    const racing = setup();
    const both = await Promise.all([racing.store.keepSwim({ basis: BASIS, ask: ASK, costUsd: 0.01 }), racing.store.keepSwim({ basis: BASIS, ask: ASK, costUsd: 0.01 })]);
    expect(racing.tables["coach_proposals"]).toHaveLength(1);
    expect(both.filter((kept) => kept.already)).toHaveLength(1);
  });

  it("keeps nothing that is more than the table holds, and says so", async () => {
    const { store, tables } = setup();
    const plan = await storedSwimPlan();
    await expect(store.keepSwim({ basis: BASIS, plan: { ...plan, reasons: ["x".repeat(61_000)] }, costUsd: 0.01 })).rejects.toThrow(/could not be read or kept/);
    expect(tables["coach_proposals"]).toHaveLength(0);
  });

  it("reads only the swimming proposals, the status asked for and the days asked for, and leaves out a row that is not a swimming proposal", async () => {
    const { store, tables } = setup();
    const plan = await storedSwimPlan();
    const swim = await store.keepSwim({ basis: BASIS, plan, costUsd: 0.01 });
    const other = await store.keepSwim({ basis: "r4:def", ask: ASK, costUsd: 0.01 });
    tables["coach_proposals"]!.push({ id: "run-week", user_id: A, status: "pending", basis: "w", created_at: "2026-12-01T00:00:09.000Z", items: [{ kind: "week", weekStart: "2027-01-18" }] });
    tables["coach_proposals"]!.push({ id: "run-bad", user_id: A, status: "pending", basis: "b", created_at: "2026-12-01T00:00:10.000Z", items: [{ kind: "swim", plan: { form: {} } }] });
    expect((await store.swimProposals(EVER, 10)).map((entry) => entry.id)).toEqual([swim.proposalId, other.proposalId]);
    expect((await store.swimProposals(EVER, 10, ["superseded"])).map((entry) => entry.id)).toEqual([swim.proposalId]);
    expect(await store.swimProposals("2099-01-01T00:00:00Z", 10)).toEqual([]);
    expect(await store.swimProposal("run-week")).toBeNull();
    expect(await store.swimProposal("run-bad")).toBeNull();
    expect(await store.swimProposal("run-missing")).toBeNull();
  });

  it("is not crowded out of what it reads by the coach's other proposals, which are newer and share the table", async () => {
    const { store, tables } = setup();
    const swim = await store.keepSwim({ basis: BASIS, ask: ASK, costUsd: 0.01 });
    for (const index of [1, 2, 3]) tables["coach_proposals"]!.push({ id: `run-w${index}`, user_id: A, status: "pending", basis: "w", created_at: `2026-12-02T00:00:0${index}.000Z`, items: [{ kind: "week", weekStart: "2027-01-18" }] });
    expect((await store.swimProposals(EVER, 1)).map((entry) => entry.id)).toEqual([swim.proposalId]);
  });

  it("reads a swimming proposal of the athlete's own and no one else's", async () => {
    const mine = setup();
    const plan = await storedSwimPlan();
    const kept = await mine.store.keepSwim({ basis: BASIS, plan, costUsd: 0.01 });
    const theirs = replyStore(mine.client, mine.client, "user-b");
    expect(await theirs.swimProposal(kept.proposalId)).toBeNull();
    expect(await theirs.swimProposals(EVER, 10)).toEqual([]);
    // The same basis for another athlete is not what stands for this one.
    expect((await theirs.keepSwim({ basis: BASIS, plan, costUsd: 0.01 })).already).toBeUndefined();
  });
});

describe("reading a kept swimming proposal", () => {
  const rowOf = async (change: (item: Record<string, unknown>) => void = () => undefined) => {
    const plan = await storedSwimPlan();
    const item: Record<string, unknown> = { kind: "swim", basis: BASIS, ask: [], plan: JSON.parse(JSON.stringify(plan)) };
    change(item);
    return { id: "run-1", basis: BASIS, status: "pending", created_at: "2026-12-01T00:00:00.000Z", items: [item] };
  };
  const planOf = (item: Record<string, unknown>) => item["plan"] as Record<string, unknown>;

  it("reads what it was kept as, and a note's figures as they were", async () => {
    const row = await rowOf((item) => { planOf(item)["notes"] = { absentDates: ["2027-01-26"], firstWeek: { metres: 2300, recentMetres: 1700 }, roadmapSwimTargetShortfalls: [{ weekStart: "2027-01-18", targetMetres: 2000, proposedMetres: 1750 }], repeats: true }; planOf(item)["smaller"] = { plannedMetres: 650, recentMetres: 1250 }; });
    expect(parseSwimProposal(row)).toMatchObject({ plan: { notes: { absentDates: ["2027-01-26"], firstWeek: { metres: 2300, recentMetres: 1700 }, roadmapSwimTargetShortfalls: [{ weekStart: "2027-01-18", targetMetres: 2000, proposedMetres: 1750 }], repeats: true }, smaller: { plannedMetres: 650, recentMetres: 1250 } } });
    const damaged = await rowOf((item) => { planOf(item)["notes"] = { absentDates: [], firstWeek: { metres: "lots", recentMetres: 1700 } }; });
    expect(parseSwimProposal(damaged)).toMatchObject({ plan: { notes: { absentDates: [], firstWeek: null, roadmapSwimTargetShortfalls: [] } } });
  });

  it("is not a proposal when what the plan needs is not there: the days, the length, the weeks, what it is for, the digest, the generator or the preview", async () => {
    expect(parseSwimProposal(await rowOf())).not.toBeNull();
    for (const change of [
      (plan: Record<string, unknown>) => { plan["weekdays"] = []; }, (plan: Record<string, unknown>) => { plan["weekdays"] = ["Tue"]; },
      (plan: Record<string, unknown>) => { plan["sessionMinutes"] = "45"; }, (plan: Record<string, unknown>) => { plan["weeks"] = null; },
      (plan: Record<string, unknown>) => { plan["goal"] = "speed"; }, (plan: Record<string, unknown>) => { delete plan["digest"]; },
      (plan: Record<string, unknown>) => { delete plan["generator"]; }, (plan: Record<string, unknown>) => { plan["preview"] = {}; },
      (plan: Record<string, unknown>) => { delete plan["form"]; }, (plan: Record<string, unknown>) => { delete plan["start"]; },
    ]) expect(parseSwimProposal(await rowOf((item) => change(planOf(item)))), String(change)).toBeNull();
    for (const row of [null, "x", {}, { ...(await rowOf()), status: "gone" }, { ...(await rowOf()), items: [] }, { ...(await rowOf()), items: [{ kind: "week" }] }, { ...(await rowOf()), basis: 3 }]) expect(parseSwimProposal(row)).toBeNull();
  });

  it("is a question when it holds questions, whatever else it holds", async () => {
    expect(parseSwimProposal(await rowOf((item) => { item["ask"] = ASK; }))).toMatchObject({ ask: ASK, plan: null });
  });
});
