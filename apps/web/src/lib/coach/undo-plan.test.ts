import { describe, expect, it, vi } from "vitest";
import { coachStore } from "./coach-store";
import { fakeClient } from "./fake-client";
import { replyStore } from "./reply-store";
import { storedSwimPlan } from "./swim-proposal-fixtures";
import type { SwimRemover } from "./swim-writer";
import { undoRequest, type UndoDeps } from "./undo-request";
import type { WeekLayout } from "./week-layout";
import type { WeekRemover } from "./week-write";

const A = "user-a";
const B = "user-b";
const KEY = "test-key";
const EVER = "1970-01-01T00:00:00Z";
const WEEK = "2027-01-18";
const layout: WeekLayout = {
  weekStart: WEEK, reasons: ["Two runs, one hard."],
  days: { Mon: [{ modality: "strength", title: "Strength", minutes: 60, intensity: "moderate" }], Tue: [], Wed: [{ modality: "run", title: "Run", minutes: 45, intensity: "hard", held: true }], Thu: [], Fri: [], Sat: [], Sun: [] },
};
const week = { layout, basis: `r1:${WEEK}`, warnings: ["A warning (a convention with no source)."], unmatched: ["40"], because: {}, lastDone: {}, detail: true, costUsd: 0 };
const undoneOf = (tables: Record<string, Record<string, unknown>[]>) => tables["coach_memory"]!.filter((row) => row["topic"] === "coach-undone").map((row) => (row["data"] as { proposalId: string }).proposalId);
/** The card a taken-back week or plan came back as. */
const returnedOf = (result: { body: unknown }): string => { const { returned } = result.body as { returned?: unknown }; if (typeof returned !== "string") throw new Error("no card came back"); return returned; };

function setup(user = A) {
  const fake = fakeClient();
  const replies = replyStore(fake.client, fake.client, user, KEY);
  const remove = vi.fn<WeekRemover["remove"]>(async () => ({ status: "removed", removed: 3, kept: 0 }));
  const removePlan = vi.fn<SwimRemover["remove"]>(async () => ({ status: "removed" }));
  const deps: UndoDeps = { store: coachStore(fake.client, user), replies, removeSession: async () => true, weeks: { remove }, swims: { remove: removePlan } };
  const accepted = async (over: Record<string, unknown> = {}) => {
    const { proposalId } = await replies.keepWeek({ ...week, ...over });
    await replies.decide(proposalId, "approved");
    return proposalId;
  };
  const acceptedSwim = async () => {
    const { proposalId } = await replies.keepSwim({ basis: "r1:swim", plan: await storedSwimPlan(), costUsd: 0 });
    await replies.decide(proposalId, "approved");
    return proposalId;
  };
  return { ...fake, replies, deps, remove, removePlan, accepted, acceptedSwim };
}

describe("taking an accepted week back out of the plan", () => {
  describe("with the swimming plan it was accepted with", () => {
    const linkedWeek = async () => {
      const context = setup();
      const swimId = await context.acceptedSwim();
      const weekId = await context.accepted({ swimProposalId: swimId });
      return { ...context, swimId, weekId };
    };

    it("takes the plan out of the calendar with the week, reads it as no longer accepted, and brings both back as the cards they were accepted from, the week around the plan", async () => {
      const { deps, removePlan, remove, replies, tables, swimId, weekId } = await linkedWeek();
      const result = await undoRequest(deps, { proposalId: weekId });
      expect((result.body as { kind: string }).kind).toBe("undone");
      expect(remove).toHaveBeenCalledTimes(1);
      expect(removePlan).toHaveBeenCalledWith({ plan: expect.objectContaining({ start: "2027-01-18", weeks: 3 }) });
      expect(undoneOf(tables).sort()).toEqual([swimId, weekId].sort());
      expect((await replies.swimProposal(swimId))!.status).toBe("superseded");
      const back = await replies.weekProposal(returnedOf(result));
      expect(back).toMatchObject({ status: "pending", layout });
      const plan = await replies.swimProposal(back!.swimProposalId!);
      expect(plan).toMatchObject({ status: "pending", basis: "r1:swim" });
      expect(plan!.id).not.toBe(swimId);
    });

    it("leaves the plan, and brings the week back without it, when a swim of it has been started or the plan could not be taken out", async () => {
      for (const status of ["changed", "off", "nothing", "failed"] as const) {
        const { deps, removePlan, replies, tables, swimId, weekId } = await linkedWeek();
        removePlan.mockResolvedValueOnce({ status });
        const result = await undoRequest(deps, { proposalId: weekId });
        expect((result.body as { kind: string }).kind, status).toBe("undone");
        expect(undoneOf(tables), status).toEqual([weekId]);
        expect((await replies.swimProposal(swimId))!.status, status).toBe("approved");
        expect((await replies.weekProposal(returnedOf(result)))!, status).not.toHaveProperty("swimProposalId");
      }
    });

    it("brings the week back without a plan that could not be marked as put back, and makes no second card for it", async () => {
      const { deps, replies, weekId, swimId } = await linkedWeek();
      const marking = { ...deps, replies: { ...replies, keepUndone: async (undone: Parameters<typeof replies.keepUndone>[0]) => { if (undone.proposalId === swimId) throw new Error("down"); return replies.keepUndone(undone); } } } as UndoDeps;
      const result = await undoRequest(marking, { proposalId: weekId });
      expect((result.body as { kind: string }).kind).toBe("undone");
      expect(await replies.weekProposal(returnedOf(result))).not.toHaveProperty("swimProposalId");
      expect((await replies.swimProposals(EVER, 10)).filter((entry) => entry.status === "pending")).toEqual([]);
    });

    it("takes nothing of the plan out for a week that was accepted around none, or for a plan that was not accepted, and asked again does not take it out twice", async () => {
      const plain = setup();
      await undoRequest(plain.deps, { proposalId: await plain.accepted() });
      expect(plain.removePlan).not.toHaveBeenCalled();
      const open = setup();
      const { proposalId } = await open.replies.keepSwim({ basis: "r1:swim", plan: await storedSwimPlan(), costUsd: 0 });
      const weekId = await open.accepted({ swimProposalId: proposalId });
      await undoRequest(open.deps, { proposalId: weekId });
      expect(open.removePlan).not.toHaveBeenCalled();
      const { deps, removePlan, weekId: linked } = await linkedWeek();
      await undoRequest(deps, { proposalId: linked });
      await undoRequest(deps, { proposalId: linked });
      expect(removePlan).toHaveBeenCalledTimes(1);
    });
  });

  it("removes what that layout wrote, reads the acceptance as no longer standing, and brings the week back as the card it was accepted from, with no model asked and no spend counted", async () => {
    const { deps, remove, accepted, replies, tables } = setup();
    const id = await accepted();
    const spent = tables["coach_memory"]!.length;
    const result = await undoRequest(deps, { proposalId: id });
    expect(result.status).toBe(200);
    expect((result.body as { kind: string }).kind).toBe("undone");
    const returned = returnedOf(result);
    expect(remove).toHaveBeenCalledWith({ proposalId: id, weekStart: WEEK });
    expect(undoneOf(tables)).toEqual([id]);
    expect(tables["coach_proposals"]![0]).toMatchObject({ id, status: "approved" });
    expect((await replies.weekProposal(id))!.status).toBe("superseded");
    expect(await replies.weekProposal(returned)).toMatchObject({ status: "pending", layout, basis: week.basis, warnings: week.warnings, unmatched: week.unmatched, detail: true });
    expect((await replies.weekProposals(EVER, 10, ["approved"]))).toEqual([]);
    expect(tables["coach_memory"]!.filter((row) => row["topic"] !== "coach-undone")).toHaveLength(spent);
  });

  it("brings the week back with everything the card was made with: the block it is one of, what was done on the days before it began, why, what was last done of each lift, and what the week is", async () => {
    const { deps, accepted, replies } = setup();
    const block = { weeks: [{ weekStart: WEEK, kind: "build" as const }, { weekStart: "2027-01-25", kind: "deload" as const }], levers: [{ modality: "strength" as const, lever: "Top sets rise." }], lifts: ["bench-press-flat"] };
    const done = { from: "2027-01-20", days: [{ date: "2027-01-18", sessions: [{ modality: "strength" as const, minutes: 63 }] }] };
    const lastDone = { "bench-press-flat": { on: "2027-01-11", sets: 4, reps: 5, topKg: 77.5, heaviestKg: 80 } };
    const because = { athleteSaid: "I'm away that week.", coachSuggested: "Keep it light." };
    const account = { kind: "taper" as const, race: false, total: 300, usual: 280, objective: "Ease off.", protect: [], event: null, lines: [{ modality: "strength" as const, minutes: 50, usual: 95, setElsewhere: 0, asked: 75, because: ["easier" as const] }] };
    const id = await accepted({ block, done, lastDone, because, account });
    const again = await replies.weekProposal(returnedOf(await undoRequest(deps, { proposalId: id })));
    expect(again).toMatchObject({ block, done, lastDone, because, account, detail: true, weekStart: WEEK });
  });

  it("is taken out once: asked again it is already out, nothing more is removed, and the card that stands in its place is the one named", async () => {
    const { deps, remove, accepted, tables } = setup();
    const id = await accepted();
    const first = returnedOf(await undoRequest(deps, { proposalId: id }));
    const again = await undoRequest(deps, { proposalId: id });
    expect(again).toEqual({ status: 200, body: { kind: "undone", returned: first } });
    expect(remove).toHaveBeenCalledTimes(1);
    expect(tables["coach_proposals"]).toHaveLength(2);
    expect(undoneOf(tables)).toEqual([id]);
  });

  it("puts back the layouts the week was accepted with before it too, so that the week stands for none", async () => {
    const { deps, accepted, replies, tables } = setup();
    const first = await accepted();
    const second = await accepted({ again: true });
    expect(second).not.toBe(first);
    expect((await undoRequest(deps, { proposalId: second })).status).toBe(200);
    expect(undoneOf(tables).sort()).toEqual([first, second].sort());
    expect(await replies.weekProposals(EVER, 10, ["approved"])).toEqual([]);
  });

  it("does not put back a layout of another week that was accepted", async () => {
    const { deps, accepted, replies } = setup();
    const other = await accepted({ layout: { ...layout, weekStart: "2027-01-25" }, basis: "r1:2027-01-25" });
    const mine = await accepted();
    await undoRequest(deps, { proposalId: mine });
    expect((await replies.weekProposals(EVER, 10, ["approved"])).map((entry) => entry.id)).toEqual([other]);
  });

  it("is not taken out, and nothing is marked, when what was written has changed since, and says so", async () => {
    const { deps, remove, accepted, replies, tables } = setup();
    const id = await accepted();
    remove.mockResolvedValueOnce({ status: "changed" });
    expect(await undoRequest(deps, { proposalId: id })).toEqual({ status: 200, body: { kind: "changed" } });
    expect(undoneOf(tables)).toEqual([]);
    expect((await replies.weekProposal(id))!.status).toBe("approved");
    expect(tables["coach_proposals"]).toHaveLength(1);
  });

  it("says it cannot be undone when the plan is not written to, and when there is nothing of it in the plan to take out", async () => {
    const { deps, remove, accepted } = setup();
    const id = await accepted();
    remove.mockResolvedValueOnce({ status: "off" });
    expect(await undoRequest(deps, { proposalId: id })).toEqual({ status: 200, body: { kind: "cannot" } });
    expect(await undoRequest({ ...deps, weeks: undefined }, { proposalId: id })).toEqual({ status: 200, body: { kind: "cannot" } });
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it("keeps the week accepted and says it could not be taken back when the plan could not be changed", async () => {
    const { deps, remove, accepted, replies, tables } = setup();
    const id = await accepted();
    remove.mockResolvedValueOnce({ status: "failed" });
    expect(await undoRequest(deps, { proposalId: id })).toEqual({ status: 503, body: { kind: "failed", code: "not_kept" } });
    expect(undoneOf(tables)).toEqual([]);
    expect((await replies.weekProposal(id))!.status).toBe("approved");
  });

  it("is not taken back for a layout that was not accepted: one still open, declined or replaced has nothing in the plan", async () => {
    const { deps, remove, replies } = setup();
    const open = (await replies.keepWeek({ ...week })).proposalId;
    expect(await undoRequest(deps, { proposalId: open })).toEqual({ status: 200, body: { kind: "cannot" } });
    await replies.decide(open, "rejected");
    expect(await undoRequest(deps, { proposalId: open })).toEqual({ status: 200, body: { kind: "cannot" } });
    expect(remove).not.toHaveBeenCalled();
  });

  it("is not taken back by another athlete: a layout that is not theirs is not found, and nothing is removed", async () => {
    const mine = setup();
    const id = await mine.accepted();
    const theirs = { ...mine.deps, replies: replyStore(mine.client, mine.client, B, KEY), store: coachStore(mine.client, B) };
    expect(await undoRequest(theirs, { proposalId: id })).toEqual({ status: 200, body: { kind: "cannot" } });
    expect(mine.remove).not.toHaveBeenCalled();
  });

  it("is taken out all the same when it could not be marked as put back, and brings no card: the layout still reads as accepted", async () => {
    const { deps, remove, accepted, replies } = setup();
    const id = await accepted();
    const lost = { ...deps, replies: { ...replies, keepUndone: async () => { throw new Error("database is down"); } } };
    expect(await undoRequest(lost, { proposalId: id })).toEqual({ status: 200, body: { kind: "undone" } });
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it("is taken out all the same when the card cannot be made, and asking again makes it", async () => {
    const { deps, accepted, replies, tables } = setup();
    const id = await accepted();
    const lost = { ...deps, replies: { ...replies, keepWeek: async () => { throw new Error("database is down"); } } };
    expect(await undoRequest(lost, { proposalId: id })).toEqual({ status: 200, body: { kind: "undone" } });
    expect(tables["coach_proposals"]).toHaveLength(1);
    const again = await undoRequest(deps, { proposalId: id });
    expect(again.body).toMatchObject({ kind: "undone", returned: expect.any(String) });
    expect(tables["coach_proposals"]).toHaveLength(2);
  });

  it("can be accepted again as the card it came back as, and taken back in turn", async () => {
    const { deps, remove, replies, tables } = setup();
    const first = await replies.keepWeek({ ...week });
    await replies.decide(first.proposalId, "approved");
    const returned = returnedOf(await undoRequest(deps, { proposalId: first.proposalId }));
    expect(await replies.decide(returned, "approved")).toBe(true);
    const next = returnedOf(await undoRequest(deps, { proposalId: returned }));
    expect(remove).toHaveBeenCalledTimes(2);
    expect(remove).toHaveBeenLastCalledWith({ proposalId: returned, weekStart: WEEK });
    expect(next).not.toBe(returned);
    expect(undoneOf(tables).sort()).toEqual([first.proposalId, returned].sort());
  });
});

describe("taking an accepted swimming plan back out of the calendar", () => {
  it("removes the plan with the swimming module's own action, reads it as no longer standing, and brings it back as the card it was accepted from", async () => {
    const { deps, removePlan, acceptedSwim, replies, tables } = setup();
    const id = await acceptedSwim();
    const plan = (await replies.swimProposal(id))!.plan!;
    const result = await undoRequest(deps, { proposalId: id });
    expect((result.body as { kind: string }).kind).toBe("undone");
    const returned = returnedOf(result);
    expect(removePlan).toHaveBeenCalledWith({ plan });
    expect(undoneOf(tables)).toEqual([id]);
    expect((await replies.swimProposal(id))!.status).toBe("superseded");
    expect(await replies.swimProposal(returned)).toMatchObject({ status: "pending", basis: "r1:swim", plan });
    expect(await replies.swimProposals(EVER, 10, ["approved"])).toEqual([]);
  });

  it("is taken out once, as a week is", async () => {
    const { deps, removePlan, acceptedSwim, tables } = setup();
    const id = await acceptedSwim();
    const first = returnedOf(await undoRequest(deps, { proposalId: id }));
    expect(await undoRequest(deps, { proposalId: id })).toEqual({ status: 200, body: { kind: "undone", returned: first } });
    expect(removePlan).toHaveBeenCalledTimes(1);
    expect(tables["coach_proposals"]).toHaveLength(2);
  });

  it("is not taken out when a swim of it has been started, or the plan is not written, and keeps the plan accepted when it could not be changed", async () => {
    const { deps, removePlan, acceptedSwim, replies, tables } = setup();
    const id = await acceptedSwim();
    removePlan.mockResolvedValueOnce({ status: "changed" });
    expect(await undoRequest(deps, { proposalId: id })).toEqual({ status: 200, body: { kind: "changed" } });
    removePlan.mockResolvedValueOnce({ status: "off" });
    expect(await undoRequest(deps, { proposalId: id })).toEqual({ status: 200, body: { kind: "cannot" } });
    expect(await undoRequest({ ...deps, swims: undefined }, { proposalId: id })).toEqual({ status: 200, body: { kind: "cannot" } });
    removePlan.mockResolvedValueOnce({ status: "failed" });
    expect(await undoRequest(deps, { proposalId: id })).toEqual({ status: 503, body: { kind: "failed", code: "not_kept" } });
    expect(undoneOf(tables)).toEqual([]);
    expect((await replies.swimProposal(id))!.status).toBe("approved");
  });

  it("is taken out all the same when it could not be marked as put back, and brings no card: the plan still reads as accepted", async () => {
    const { deps, removePlan, acceptedSwim, replies } = setup();
    const id = await acceptedSwim();
    const lost = { ...deps, replies: { ...replies, keepUndone: async () => { throw new Error("database is down"); } } };
    expect(await undoRequest(lost, { proposalId: id })).toEqual({ status: 200, body: { kind: "undone" } });
    expect(removePlan).toHaveBeenCalledTimes(1);
  });

  it("is taken out all the same when the card cannot be made, and asking again makes it", async () => {
    const { deps, acceptedSwim, replies, tables } = setup();
    const id = await acceptedSwim();
    const lost = { ...deps, replies: { ...replies, keepSwim: async () => { throw new Error("database is down"); } } };
    expect(await undoRequest(lost, { proposalId: id })).toEqual({ status: 200, body: { kind: "undone" } });
    expect(tables["coach_proposals"]).toHaveLength(1);
    expect((await undoRequest(deps, { proposalId: id })).body).toMatchObject({ kind: "undone", returned: expect.any(String) });
    expect(tables["coach_proposals"]).toHaveLength(2);
  });

  it("asks no model and counts no spend for the card it comes back as", async () => {
    const { deps, acceptedSwim, tables } = setup();
    const id = await acceptedSwim();
    const spent = tables["coach_memory"]!.filter((row) => row["topic"] !== "coach-undone");
    await undoRequest(deps, { proposalId: id });
    expect(tables["coach_memory"]!.filter((row) => row["topic"] !== "coach-undone")).toEqual(spent);
  });

  it("is not taken back for a plan that was not accepted, or for questions the coach asked in place of one", async () => {
    const { deps, removePlan, replies } = setup();
    const open = (await replies.keepSwim({ basis: "r1:swim", plan: await storedSwimPlan(), costUsd: 0 })).proposalId;
    expect(await undoRequest(deps, { proposalId: open })).toEqual({ status: 200, body: { kind: "cannot" } });
    const asked = (await replies.keepSwim({ basis: "r1:other", ask: ["How far can you swim without stopping?"], costUsd: 0 })).proposalId;
    await replies.decide(asked, "approved");
    expect(await undoRequest(deps, { proposalId: asked })).toEqual({ status: 200, body: { kind: "cannot" } });
    expect(removePlan).not.toHaveBeenCalled();
  });
});
