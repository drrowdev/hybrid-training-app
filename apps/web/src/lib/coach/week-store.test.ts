import { describe, expect, it } from "vitest";
import { fakeClient } from "./fake-client";
import { parseProposal, parseSeasonProposal, parseWeekProposal, replyStore } from "./reply-store";
import type { PreviewRecord } from "./reply-view";
import type { Tell } from "./tell";
import type { WeekLayout } from "./week-layout";

const A = "user-a";
const B = "user-b";
const SINCE = "2026-11-01T00:00:00.000Z";
const layout = (weekStart = "2027-01-18"): WeekLayout => ({
  weekStart, reasons: ["Two runs, one hard."],
  days: { Mon: [{ modality: "strength", title: "Strength", minutes: 60, intensity: "moderate" }], Tue: [], Wed: [{ modality: "run", title: "Run", minutes: 45, intensity: "hard", held: true }], Thu: [], Fri: [], Sat: [], Sun: [] },
});
const kept = (weekStart = "2027-01-18", over: Record<string, unknown> = {}) => ({ layout: layout(weekStart), basis: `r1:${weekStart}`, warnings: ["A warning (a convention with no source)."], unmatched: ["40"], costUsd: 0.07, ...over });
const tell: Tell = { kind: "unavailable", modality: "strength", from: "2026-12-07", until: "2026-12-13" };
const preview: PreviewRecord = { title: "Plan change", lines: [], blocked: null, fact: null, ahead: null };
const seasonRow = { id: "s1", user_id: A, digest: "a".repeat(64), basis: "r1:x", status: "pending", created_at: "2027-01-10T00:00:00.000Z", decided_at: null, items: [{ kind: "season", noteId: "n1", suggestion: "Ease it.", because: {}, candidate: { id: "c", phases: [{ id: "p" }] }, preview }] };

function setup() {
  const fake = fakeClient();
  return { ...fake, store: replyStore(fake.client, fake.client, A) };
}

describe("the coach's layout of a week as it is kept", () => {
  it("is a proposal still to be decided, with the week it is for, the plan it was made against, what the conventions said of it and what asking for it cost", async () => {
    const { store, tables } = setup();
    const made = await store.keepWeek(kept());
    expect(tables["coach_proposals"]).toHaveLength(1);
    expect(tables["coach_proposals"]![0]).toMatchObject({ user_id: A, basis: "r1:2027-01-18", status: "pending", items: [{ kind: "week", weekStart: "2027-01-18", layout: layout(), warnings: ["A warning (a convention with no source)."], unmatched: ["40"], because: {} }] });
    expect(String(tables["coach_proposals"]![0]!["digest"])).toMatch(/^[a-f0-9]{64}$/);
    expect(made.proposalId).toBe(tables["coach_proposals"]![0]!["id"]);
    expect(tables["coach_memory"]!.map((row) => [row["kind"], row["source"], row["data"]])).toEqual([["action", "app", { costUsd: 0.07, for: "week" }]]);
    expect(await store.weekProposals(SINCE, 10)).toEqual([expect.objectContaining({ id: made.proposalId, status: "pending", basis: "r1:2027-01-18", weekStart: "2027-01-18", layout: layout(), warnings: ["A warning (a convention with no source)."], unmatched: ["40"] })]);
    expect((await store.weekProposal(made.proposalId))?.layout).toEqual(layout());
  });

  it("is kept with what each of its sessions is, with the record it was made against and that it says what its sessions are, and is read back whole", async () => {
    const { store, tables } = setup();
    const detailed = layout();
    detailed.days.Mon = [{ ...detailed.days.Mon[0]!, parts: [{ kind: "movement", slug: "bench-press-flat", role: "main", sets: 4, reps: "5", load: "80 kg", restSeconds: 180 }] }];
    detailed.days.Tue = [{ modality: "swim", title: "Swim", minutes: 40, intensity: "easy", steps: ["200 m easy", "6 × 50 m, 20 s rest"] }];
    const lastDone = { "bench-press-flat": { on: "2027-01-11", sets: 4, reps: 5, topKg: 77.5, heaviestKg: 80 } };
    const made = await store.keepWeek({ ...kept(), layout: detailed, lastDone, detail: true });
    expect(tables["coach_proposals"]![0]).toMatchObject({ items: [{ kind: "week", layout: detailed, lastDone, detail: true }] });
    expect(await store.weekProposal(made.proposalId)).toMatchObject({ layout: detailed, lastDone, detail: true });
  });

  it("is kept with what the athlete had done on the days of the week before it began, and read back with it; one kept without has none, and one with what is not that has none", async () => {
    const { store, tables } = setup();
    const done = { from: "2027-01-20", days: [{ date: "2027-01-18", sessions: [{ modality: "strength" as const, minutes: 63 }] }] };
    const made = await store.keepWeek({ ...kept(), done });
    expect(tables["coach_proposals"]![0]).toMatchObject({ items: [{ kind: "week", done }] });
    expect(await store.weekProposal(made.proposalId)).toMatchObject({ done });
    const item = (tables["coach_proposals"]![0]!["items"] as Record<string, unknown>[])[0]!;
    item["done"] = { from: "soon", days: [] };
    expect((await store.weekProposals(SINCE, 10))[0]!.done).toBeUndefined();
    delete item["done"];
    expect(await store.weekProposals(SINCE, 10)).toEqual([expect.not.objectContaining({ done: expect.anything() })]);
  });

  it("is kept with the block it is one of, and read back with it; one kept without has none, and one with what is not a block has none", async () => {
    const { store, tables } = setup();
    const block = { weeks: [{ weekStart: "2027-01-18", kind: "build" as const }, { weekStart: "2027-01-25", kind: "deload" as const }], levers: [{ modality: "strength" as const, lever: "Top sets rise." }], lifts: ["bench-press-flat"] };
    const made = await store.keepWeek({ ...kept(), block });
    expect(tables["coach_proposals"]![0]).toMatchObject({ items: [{ kind: "week", block }] });
    expect(await store.weekProposal(made.proposalId)).toMatchObject({ block });
    const item = (tables["coach_proposals"]![0]!["items"] as Record<string, unknown>[])[0]!;
    item["block"] = { ...block, weeks: [] };
    expect((await store.weekProposals(SINCE, 10))[0]!.block).toBeUndefined();
    delete item["block"];
    expect(await store.weekProposals(SINCE, 10)).toEqual([expect.not.objectContaining({ block: expect.anything() })]);
  });

  it("is kept with what the week is and what became of what the coach asked for it, and read back with it; one kept without has none, and one with what is not an account has none", async () => {
    const { store, tables } = setup();
    const account = {
      kind: "taper" as const, race: true, total: 335, usual: 255, objective: "Keep a brief reminder of station pace.", protect: ["hyrox" as const],
      event: { name: "Doubles", date: "2027-01-24", priority: "B" as const, inWeek: true },
      lines: [{ modality: "strength" as const, minutes: 50, usual: 95, setElsewhere: 0, asked: 75, because: ["easier" as const] }],
    };
    const made = await store.keepWeek({ ...kept(), account });
    expect(tables["coach_proposals"]![0]).toMatchObject({ items: [{ kind: "week", account }] });
    expect(await store.weekProposal(made.proposalId)).toMatchObject({ account });
    const item = (tables["coach_proposals"]![0]!["items"] as Record<string, unknown>[])[0]!;
    item["account"] = { ...account, kind: "peak" };
    expect((await store.weekProposals(SINCE, 10))[0]).not.toHaveProperty("account");
    delete item["account"];
    expect((await store.weekProposals(SINCE, 10))[0]).not.toHaveProperty("account");
  });

  it("is kept with the swimming plan its swims are the plan's of, and read back with it; one kept without has none, and one with what is not an id has none", async () => {
    const { store, tables } = setup();
    const made = await store.keepWeek({ ...kept(), swimProposalId: "5f6c1f1e-8a52-4c4e-9b0e-1f0f2d3f9b11" });
    expect(tables["coach_proposals"]![0]).toMatchObject({ items: [{ kind: "week", swimProposalId: "5f6c1f1e-8a52-4c4e-9b0e-1f0f2d3f9b11" }] });
    expect(await store.weekProposal(made.proposalId)).toMatchObject({ swimProposalId: "5f6c1f1e-8a52-4c4e-9b0e-1f0f2d3f9b11" });
    const item = (tables["coach_proposals"]![0]!["items"] as Record<string, unknown>[])[0]!;
    item["swimProposalId"] = 7;
    expect((await store.weekProposals(SINCE, 10))[0]).not.toHaveProperty("swimProposalId");
    delete item["swimProposalId"];
    expect((await store.weekProposals(SINCE, 10))[0]).not.toHaveProperty("swimProposalId");
  });

  it("is read as one that says nothing of what its sessions are, with no record, when it was kept before they did", async () => {
    const { store, tables } = setup();
    await store.keepWeek(kept());
    const [old] = await store.weekProposals(SINCE, 10);
    expect(old).toMatchObject({ detail: false, lastDone: {} });
    const item = (tables["coach_proposals"]![0]!["items"] as Record<string, unknown>[])[0]!;
    delete item["detail"];
    delete item["lastDone"];
    expect(await store.weekProposals(SINCE, 10)).toEqual([expect.objectContaining({ detail: false, lastDone: {}, layout: layout() })]);
    // A marker that is not true is not one, and a record that is not one is none.
    item["detail"] = "yes";
    item["lastDone"] = "x";
    expect(await store.weekProposals(SINCE, 10)).toEqual([expect.objectContaining({ detail: false, lastDone: {} })]);
  });

  it("drops the detail of a session whose detail is damaged and keeps the rest of the layout, and leaves out an entry of the record that is not one", async () => {
    const { store, tables } = setup();
    const detailed = layout();
    detailed.days.Mon = [{ ...detailed.days.Mon[0]!, parts: [{ kind: "movement", slug: "bench-press-flat", sets: 4, reps: "5" }] }];
    detailed.days.Tue = [{ modality: "swim", title: "Swim", minutes: 40, intensity: "easy", steps: ["200 m easy", "6 × 50 m"] }];
    await store.keepWeek({ ...kept(), layout: detailed, detail: true, lastDone: { "bench-press-flat": { on: "2027-01-11", sets: 4, reps: 5, topKg: 77.5, heaviestKg: 80 } } });
    const item = (tables["coach_proposals"]![0]!["items"] as { layout: { days: Record<string, Record<string, unknown>[]> }; lastDone: Record<string, unknown> }[])[0]!;
    (item.layout.days["Mon"]![0]!["parts"] as Record<string, unknown>[])[0]!["sets"] = { many: true };
    item.layout.days["Tue"]![0]!["steps"] = ["200 m easy", 6];
    item.lastDone["face-pull"] = { on: "never", sets: 3, topKg: 20, heaviestKg: 20 };
    const [read] = await store.weekProposals(SINCE, 10);
    expect(read!.layout.days.Mon).toEqual([{ modality: "strength", title: "Strength", minutes: 60, intensity: "moderate" }]);
    expect(read!.layout.days.Tue).toEqual([{ modality: "swim", title: "Swim", minutes: 40, intensity: "easy" }]);
    expect(read!.layout.days.Wed).toEqual(layout().days.Wed);
    expect(Object.keys(read!.lastDone)).toEqual(["bench-press-flat"]);
  });

  it("is kept again as a proposal of its own when the athlete declined it and the coach is asked for the week again", async () => {
    const { store, tables } = setup();
    const first = await store.keepWeek(kept());
    await store.decide(first.proposalId, "rejected");
    await store.keepWeek(kept());
    expect(tables["coach_proposals"]).toHaveLength(2);
    expect(new Set(tables["coach_proposals"]!.map((row) => row["digest"])).size).toBe(2);
    expect((await store.weekProposals(SINCE, 10)).map((entry) => entry.status)).toEqual(["rejected", "pending"]);
  });

  it("is read as superseded once the athlete took the accepted layout back, whichever way it is read, while the proposal itself stays as it was decided; one put back for another athlete is not", async () => {
    const { store, client, tables } = setup();
    const accepted = await store.keepWeek(kept("2027-01-11"));
    await store.decide(accepted.proposalId, "approved");
    const other = await store.keepWeek(kept("2027-01-18"));
    await store.decide(other.proposalId, "approved");
    await replyStore(client, client, B).keepUndone({ proposalId: other.proposalId, statementId: null, sessionId: null });
    expect((await store.weekProposal(other.proposalId))!.status).toBe("approved");
    await store.keepUndone({ proposalId: accepted.proposalId, statementId: null, sessionId: null });
    expect((await store.weekProposal(accepted.proposalId))!.status).toBe("superseded");
    expect((await store.weekProposals(SINCE, 10)).map((entry) => [entry.id, entry.status])).toEqual([[accepted.proposalId, "superseded"], [other.proposalId, "approved"]]);
    expect((await store.weekProposals(SINCE, 10, ["approved"])).map((entry) => entry.id)).toEqual([other.proposalId]);
    expect(tables["coach_proposals"]!.map((row) => row["status"])).toEqual(["approved", "approved"]);
    // The week is asked for as it was never accepted: a layout of its own is kept, and the one put back is among what has become of it.
    const again = await store.keepWeek(kept("2027-01-11"));
    expect(again.already).toBeUndefined();
    expect(again.proposalId).not.toBe(accepted.proposalId);
    expect((await store.weekProposal(again.proposalId))!.status).toBe("pending");
  });

  it("replaces one the athlete has not answered, for another week or for another plan, and leaves what was decided", async () => {
    const { store } = setup();
    const accepted = await store.keepWeek(kept("2027-01-11"));
    await store.decide(accepted.proposalId, "approved");
    const other = await store.keepWeek(kept("2027-01-18"));
    const same = await store.keepWeek(kept("2027-01-25"));
    const moved = await store.keepWeek(kept("2027-01-25", { basis: "r2:2027-01-25" }));
    expect((await store.weekProposals(SINCE, 10)).map((entry) => [entry.id, entry.status])).toEqual([
      [accepted.proposalId, "approved"], [other.proposalId, "superseded"], [same.proposalId, "superseded"], [moved.proposalId, "pending"],
    ]);
    expect((await store.weekProposals(SINCE, 10, ["pending"])).map((entry) => entry.id)).toEqual([moved.proposalId]);
  });

  describe("asked for twice, at once or one after the other", () => {
    const costs = (tables: Record<string, Record<string, unknown>[]>) => tables["coach_memory"]!.map((row) => row["data"]);

    it("is kept once for the same week on the same plan: the second request is told which one stands, and what it cost is counted", async () => {
      const { store, tables } = setup();
      const first = await store.keepWeek(kept());
      const second = await store.keepWeek(kept("2027-01-18", { costUsd: 0.05 }));
      expect(first.already).toBeUndefined();
      expect(second).toEqual({ proposalId: first.proposalId, already: true, status: "pending" });
      expect(tables["coach_proposals"]).toHaveLength(1);
      expect(costs(tables)).toEqual([{ costUsd: 0.07, for: "week" }, { costUsd: 0.05, for: "week" }]);
    });

    it("is kept once when two requests meet the table at the same time: one row, the other request told it stands, and both costs counted", async () => {
      const { client, tables } = setup();
      const [one, other] = await Promise.all([replyStore(client, client, A).keepWeek(kept()), replyStore(client, client, A).keepWeek(kept("2027-01-18", { costUsd: 0.05 }))]);
      expect(tables["coach_proposals"]).toHaveLength(1);
      const standing = [one, other].filter((made) => made.already);
      expect(standing).toHaveLength(1);
      expect(standing[0]).toMatchObject({ proposalId: tables["coach_proposals"]![0]!["id"], already: true, status: "pending" });
      expect(costs(tables)).toHaveLength(2);
    });

    it("keeps nothing beside the layout the athlete accepted in between, and says so, with the cost counted", async () => {
      const { store, tables } = setup();
      const first = await store.keepWeek(kept());
      await store.decide(first.proposalId, "approved");
      const late = await store.keepWeek(kept());
      expect(late).toEqual({ proposalId: first.proposalId, already: true, status: "approved" });
      // Not a late one for another plan of the same week either: the athlete has their week.
      expect(await store.keepWeek(kept("2027-01-18", { basis: "r2:2027-01-18" }))).toMatchObject({ proposalId: first.proposalId, already: true, status: "approved" });
      expect(tables["coach_proposals"]).toHaveLength(1);
      expect(costs(tables)).toHaveLength(3);
      expect((await store.weekProposals(SINCE, 10)).map((entry) => entry.status)).toEqual(["approved"]);
    });

    it("is kept beside the layout the athlete accepted when they ask for the week again, as a proposal of its own, and only then; the cost is counted either way", async () => {
      const { store, tables } = setup();
      const first = await store.keepWeek(kept());
      await store.decide(first.proposalId, "approved");
      // Not asked for again: the accepted layout stands.
      expect(await store.keepWeek(kept())).toEqual({ proposalId: first.proposalId, already: true, status: "approved" });
      expect(tables["coach_proposals"]).toHaveLength(1);
      // Asked for again.
      const second = await store.keepWeek({ ...kept(), again: true });
      expect(second.already).toBeUndefined();
      expect(second.proposalId).not.toBe(first.proposalId);
      expect(new Set(tables["coach_proposals"]!.map((row) => row["digest"])).size).toBe(2);
      expect((await store.weekProposals(SINCE, 10)).map((entry) => entry.status)).toEqual(["approved", "pending"]);
      // With the new one open, asking again finds it, and the accepted one is not superseded.
      expect(await store.keepWeek({ ...kept(), again: true })).toEqual({ proposalId: second.proposalId, already: true, status: "pending" });
      expect(tables["coach_proposals"]).toHaveLength(2);
      expect(costs(tables)).toHaveLength(4);
    });

    it("is kept once when the athlete's two requests to ask again meet the table at the same time, and can be asked for again after each is answered", async () => {
      const { client, store, tables } = setup();
      const first = await store.keepWeek(kept());
      await store.decide(first.proposalId, "approved");
      const [one, other] = await Promise.all([replyStore(client, client, A).keepWeek({ ...kept(), again: true }), replyStore(client, client, A).keepWeek({ ...kept(), again: true })]);
      expect(tables["coach_proposals"]).toHaveLength(2);
      expect([one, other].filter((made) => made.already)).toHaveLength(1);
      const asked = (await store.weekProposals(SINCE, 10)).at(-1)!;
      await store.decide(asked.id, "approved");
      const third = await store.keepWeek({ ...kept(), again: true });
      expect(third.already).toBeUndefined();
      expect(new Set(tables["coach_proposals"]!.map((row) => row["digest"])).size).toBe(3);
      expect((await store.weekProposals(SINCE, 10)).map((entry) => entry.status)).toEqual(["approved", "approved", "pending"]);
    });

    it("is asked for again after the athlete declined it, and that is a proposal of its own whatever else was asked for before", async () => {
      const { store, tables } = setup();
      const first = await store.keepWeek(kept());
      await store.decide(first.proposalId, "rejected");
      const second = await store.keepWeek(kept());
      expect(second.already).toBeUndefined();
      await store.decide(second.proposalId, "rejected");
      const third = await store.keepWeek(kept());
      expect(third.already).toBeUndefined();
      expect(new Set(tables["coach_proposals"]!.map((row) => row["digest"])).size).toBe(3);
    });

    it("is the same digest for the same state, whoever asks, and another for another athlete, another plan or another week", async () => {
      const { client, tables } = setup();
      await replyStore(client, client, A).keepWeek(kept());
      await replyStore(client, client, B).keepWeek(kept());
      await replyStore(client, client, A).keepWeek(kept("2027-01-25"));
      expect(tables["coach_proposals"]!.map((row) => [row["user_id"], row["digest"]])[0]![1]).toBe(tables["coach_proposals"]![1]!["digest"]);
      expect(new Set(tables["coach_proposals"]!.map((row) => row["digest"])).size).toBe(2);
    });
  });

  it("is chosen by what the row is in the query, so that the athlete's replies and the coach's other proposals cannot crowd it out of the limit", async () => {
    const { store, tables } = setup();
    const made = await store.keepWeek(kept());
    for (let index = 0; index < 12; index++) await store.keep({ text: `Reply ${index}`, noteId: null, questionId: null, quote: null, costUsd: 0, reading: "proposal", basis: `b${index}`, tells: [tell], preview });
    tables["coach_proposals"]!.push(seasonRow);
    expect((await store.weekProposals(SINCE, 2)).map((entry) => entry.id)).toEqual([made.proposalId]);
    expect(await store.proposals(SINCE, 50)).toHaveLength(12);
    expect(await store.seasonProposals(SINCE, 50)).toHaveLength(1);
  });

  it("is not read as a change to the season or as what the athlete told the coach, and they are not read as it", async () => {
    const { store, tables } = setup();
    await store.keepWeek(kept());
    await store.keep({ text: "Away", noteId: null, questionId: null, quote: null, costUsd: 0, reading: "proposal", basis: "b", tells: [tell], preview });
    tables["coach_proposals"]!.push(seasonRow);
    const [week, told] = tables["coach_proposals"]!;
    expect(parseProposal(week)).toBeNull();
    expect(parseSeasonProposal(week)).toBeNull();
    expect(parseWeekProposal(told)).toBeNull();
    expect(parseWeekProposal(seasonRow)).toBeNull();
    expect((await store.proposals(SINCE, 10)).map((entry) => entry.basis)).toEqual(["b"]);
    expect(await store.seasonProposal(String(week!["id"]))).toBeNull();
    expect(await store.proposal(String(week!["id"]))).toBeNull();
    expect(await store.weekProposal(String(told!["id"]))).toBeNull();
  });

  it("leaves out a row that is damaged and never offers it", async () => {
    const { store, tables } = setup();
    await store.keepWeek(kept());
    const row = tables["coach_proposals"]![0]!;
    const items = row["items"] as { layout: { days: { Mon: { minutes: number }[] } }; weekStart: string }[];
    items[0]!.layout.days.Mon[0]!.minutes = 3;
    expect(await store.weekProposals(SINCE, 10)).toEqual([]);
    items[0]!.layout.days.Mon[0]!.minutes = 60;
    items[0]!.weekStart = "2027-01-25";
    expect(await store.weekProposals(SINCE, 10)).toEqual([]);
    items[0]!.weekStart = "2027-01-18";
    expect(await store.weekProposals(SINCE, 10)).toHaveLength(1);
  });

  it("reads back no warning or figure that is not text, and only the athlete's own", async () => {
    const { client, store, tables } = setup();
    await store.keepWeek(kept());
    await replyStore(client, client, B).keepWeek(kept("2027-01-25"));
    (tables["coach_proposals"]![0]!["items"] as Record<string, unknown>[])[0]!["warnings"] = ["ok", 5, "", null];
    const [mine] = await store.weekProposals(SINCE, 10);
    expect(mine!.warnings).toEqual(["ok"]);
    expect(await store.weekProposals(SINCE, 10)).toHaveLength(1);
    expect(await replyStore(client, client, B).weekProposal(mine!.id)).toBeNull();
  });

  it("is decided once, for its own athlete only", async () => {
    const { client, store, tables } = setup();
    const { proposalId } = await store.keepWeek(kept());
    expect(await replyStore(client, client, B).decide(proposalId, "approved")).toBe(false);
    expect(tables["coach_proposals"]![0]!["status"]).toBe("pending");
    expect(await store.decide(proposalId, "approved")).toBe(true);
    expect(await store.decide(proposalId, "rejected")).toBe(false);
    expect((await store.weekProposal(proposalId))?.status).toBe("approved");
  });

  it("is refused here, before anything is written, when it is too large for the table, and counts no cost", async () => {
    const { store, tables } = setup();
    const long = layout();
    long.days.Mon = Array.from({ length: 1500 }, () => ({ modality: "strength" as const, title: "x".repeat(80), minutes: 30, intensity: "easy" as const, note: "y".repeat(100) }));
    await expect(store.keepWeek({ ...kept(), layout: long })).rejects.toThrow("could not be read or kept");
    expect(tables["coach_proposals"]).toHaveLength(0);
    expect(tables["coach_memory"]).toHaveLength(0);
  });

  it("says it could not keep it when the database fails, and keeps no cost without the proposal", async () => {
    const { store, failing, tables } = setup();
    failing.add("coach_proposals");
    await expect(store.keepWeek(kept())).rejects.toThrow("could not be read or kept");
    expect(tables["coach_memory"]).toHaveLength(0);
    await expect(store.weekProposals(SINCE, 5)).rejects.toThrow("could not be read or kept");
  });

  it("counts what a call cost that came to no layout, as a layout's own, with the month's", async () => {
    const { store, tables } = setup();
    await store.keepCost(0.04, "week");
    await store.keepCost(0, "week");
    expect(tables["coach_memory"]!.map((row) => row["data"])).toEqual([{ costUsd: 0.04, for: "week" }]);
  });
});
