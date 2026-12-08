import { describe, expect, it } from "vitest";
import { editRequest, type EditDeps } from "./edit-request";
import { fakeClient } from "./fake-client";
import { replyStore, type ReplyStore } from "./reply-store";
import type { EditedSet, WorkoutEdit } from "./workout-edit";
import type { WorkoutLog } from "./workout-log";

const USER = "user-a";
const TODAY = "2026-11-24";
const SQUAT = "back-squat-high-bar";
const set = (over: Partial<EditedSet> = {}): EditedSet => ({ reps: 5, kg: 100, seconds: null, metres: null, rpe: null, ...over });
const log = (over: Partial<WorkoutLog> = {}): WorkoutLog => ({
  date: TODAY, time: null, title: "Lower body", notes: "Not in the movement library: zercher squat 3 \u00d7 5.",
  exercises: [{ slug: SQUAT, sets: [0, 1, 2].map(() => ({ reps: 5, kg: 100, seconds: null, metres: null, rpe: null })) }],
  cardio: [{ slug: "bike-outdoor-easy", modality: "bike", minutes: 20, km: 7.4 }], ...over,
});
const same = (): WorkoutEdit => ({ date: TODAY, exercises: [[set(), set(), set()]], cardio: [{ minutes: 20, km: 7.4 }] });
/** A record of squats at 100 kg two weeks ago, to hold a load against. */
const RECORD = {
  sessions: [{ id: "s1", performed_at: "2026-11-10T10:00:00Z", completed_at: "2026-11-10T11:00:00Z", deleted_at: null }],
  set_logs: [{ session_id: "s1", movement: { slug: SQUAT }, weight_kg: 100, reps: 5 }],
};

function setup(options: { payload?: Record<string, unknown>; today?: string | null } = {}) {
  const fake = fakeClient();
  const store = replyStore(fake.client, fake.client, USER);
  const deps = (over: Partial<EditDeps> = {}): EditDeps => ({
    replies: store, readExport: async () => ({ ok: true, payload: options.payload ?? RECORD }), ...(options.today === null ? {} : { today: options.today ?? TODAY }), ...over,
  });
  const keep = (over: Partial<WorkoutLog> = {}, statementId: string | null = "statement-1") => store.keepLog({ log: log(over), unmatched: ["zercher squat 3 \u00d7 5"], incomplete: ["face pulls"], warnings: [], statementId, costUsd: 0.04 });
  return { ...fake, store, deps, keep };
}
const rows = (tables: Record<string, Record<string, unknown>[]>) => tables["coach_proposals"]!.map((row) => ({ id: row["id"] as string, status: row["status"] as string, item: (row["items"] as Record<string, unknown>[])[0]! }));

describe("changing a workout card before it is saved", () => {
  it("makes the changed workout a card of its own in the same place, keeps what was said of what is not saved, and marks the first as replaced", async () => {
    const { store, tables, deps, keep } = setup();
    const first = await keep();
    const change: WorkoutEdit = { date: "2026-11-23", exercises: [[set({ reps: 6, kg: 105 }), set({ reps: 6, kg: 105 }), set({ reps: 4, kg: 105 })]], cardio: [{ minutes: 25, km: null }] };
    const result = await editRequest(deps(), { proposalId: first.proposalId, edit: change });

    expect(result.status).toBe(200);
    expect(result.body.kind).toBe("edited");
    const [old, made] = rows(tables);
    expect(result.body).toEqual({ kind: "edited", proposalId: made!.id });
    expect(old).toMatchObject({ id: first.proposalId, status: "superseded" });
    expect(made).toMatchObject({ status: "pending", item: {
      kind: "log", statementId: "statement-1", unmatched: ["zercher squat 3 \u00d7 5"], incomplete: ["face pulls"],
      log: { date: "2026-11-23", time: null, title: "Lower body", notes: "Not in the movement library: zercher squat 3 \u00d7 5.", cardio: [{ slug: "bike-outdoor-easy", minutes: 25, km: null }] },
    } });
    expect((made!.item["log"] as WorkoutLog).exercises[0]!.sets.map((one) => [one.reps, one.kg])).toEqual([[6, 105], [6, 105], [4, 105]]);
    expect(String(tables["coach_proposals"]![1]!["basis"])).toBe("log:2026-11-23");
    expect((await store.logProposals("1970-01-01T00:00:00Z", 10)).map((entry) => [entry.status, entry.statementId])).toEqual([["superseded", "statement-1"], ["pending", "statement-1"]]);
  });

  it("asks no model and counts no cost, and writes nothing to the athlete's sessions or to what they told the coach", async () => {
    const { tables, deps, keep } = setup();
    const first = await keep();
    const before = JSON.stringify({ memory: tables["coach_memory"], state: tables["coach_state"], sessions: tables["sessions"] });
    await editRequest(deps(), { proposalId: first.proposalId, edit: { ...same(), date: "2026-11-23" } });
    expect(JSON.stringify({ memory: tables["coach_memory"], state: tables["coach_state"], sessions: tables["sessions"] })).toBe(before);
  });

  it("works the load warnings out again for the new figures, so a slip of the keys is warned of and a corrected one is not", async () => {
    const { store, deps, keep } = setup();
    const first = await keep();
    const slip = await editRequest(deps(), { proposalId: first.proposalId, edit: { ...same(), exercises: [[set({ kg: 1000 }), set(), set()]] } });
    const shown = await store.logProposal(String(slip.body["proposalId"]));
    expect(shown?.warnings).toHaveLength(1);
    expect(shown?.warnings[0]).toMatch(/1000 kg is more than double the heaviest you've logged in the last 10 weeks \(100 kg\)/);
    const fixed = await editRequest(deps(), { proposalId: String(slip.body["proposalId"]), edit: { ...same(), exercises: [[set({ kg: 105 }), set(), set()]] } });
    expect((await store.logProposal(String(fixed.body["proposalId"])))?.warnings).toEqual([]);
  });

  it("is changed again from the changed card, which is the one that stands, and a change back is a card of its own", async () => {
    const { store, tables, deps, keep } = setup();
    const first = await keep();
    const second = await editRequest(deps(), { proposalId: first.proposalId, edit: { ...same(), cardio: [{ minutes: 30, km: 7.4 }] } });
    const third = await editRequest(deps(), { proposalId: String(second.body["proposalId"]), edit: { ...same(), cardio: [null] } });
    // The third has no cardio left, so a change to it is made against that.
    expect((await editRequest(deps(), { proposalId: String(third.body["proposalId"]), edit: { ...same(), exercises: [[set({ reps: 6 }), set(), set()]], cardio: [] } })).body.kind).toBe("edited");
    expect((await editRequest(deps(), { proposalId: String(third.body["proposalId"]), edit: same() })).body).toEqual({ kind: "decided", status: "superseded" });
    expect(rows(tables).map((row) => row.status)).toEqual(["superseded", "superseded", "superseded", "pending"]);
    expect(await store.logProposals("1970-01-01T00:00:00Z", 10)).toHaveLength(4);

    const again = setup();
    const a = await again.keep();
    const b = await editRequest(again.deps(), { proposalId: a.proposalId, edit: { ...same(), cardio: [{ minutes: 30, km: 7.4 }] } });
    const back = await editRequest(again.deps(), { proposalId: String(b.body["proposalId"]), edit: same() });
    expect(back.body.kind).toBe("edited");
    expect(back.body["proposalId"]).not.toBe(a.proposalId);
    expect(rows(again.tables).map((row) => row.status)).toEqual(["superseded", "superseded", "pending"]);
  });

  it("is made against the stored workout: a change for more or fewer entries than it has is refused", async () => {
    const { tables, deps, keep } = setup();
    const first = await keep();
    expect((await editRequest(deps(), { proposalId: first.proposalId, edit: { ...same(), cardio: [] } })).body).toEqual({ kind: "refused" });
    expect((await editRequest(deps(), { proposalId: first.proposalId, edit: { ...same(), exercises: [] } })).body).toEqual({ kind: "refused" });
    expect(rows(tables)).toHaveLength(1);
  });

  it("makes no card when the figures are as they were, and says so", async () => {
    const { tables, deps, keep } = setup();
    const first = await keep();
    expect(await editRequest(deps(), { proposalId: first.proposalId, edit: same() })).toEqual({ status: 200, body: { kind: "unchanged" } });
    expect(rows(tables).map((row) => row.status)).toEqual(["pending"]);
  });

  it("refuses a figure outside the bounds, a day outside the window and a workout with nothing in it, and keeps nothing", async () => {
    const { tables, deps, keep } = setup();
    const first = await keep();
    const refused = async (edit: unknown) => (await editRequest(deps(), { proposalId: first.proposalId, edit })).body;
    expect(await refused({ ...same(), exercises: [[set({ reps: 501 }), set(), set()]] })).toEqual({ kind: "refused" });
    expect(await refused({ ...same(), exercises: [[set({ kg: 1001 }), set(), set()]] })).toEqual({ kind: "refused" });
    expect(await refused({ ...same(), date: "2026-11-09" })).toEqual({ kind: "refused" });
    expect(await refused({ ...same(), date: "2026-11-25" })).toEqual({ kind: "refused" });
    expect(await refused({ ...same(), exercises: [null], cardio: [null] })).toEqual({ kind: "refused" });
    expect(await refused({ ...same(), exercises: [] })).toEqual({ kind: "refused" });
    expect(rows(tables).map((row) => row.status)).toEqual(["pending"]);
  });

  it("is held to the athlete's own day: the same workout is in the window for a day and outside it for another", async () => {
    const { deps, keep } = setup();
    const first = await keep();
    const edit = { ...same(), date: "2026-11-10", cardio: [{ minutes: 21, km: 7.4 }] };
    expect((await editRequest(deps({ today: "2026-11-24" }), { proposalId: first.proposalId, edit })).body.kind).toBe("edited");
    const other = await keep({ date: "2026-12-01" }, "statement-2");
    expect((await editRequest(deps({ today: "2026-12-01" }), { proposalId: other.proposalId, edit: { ...same(), date: "2026-11-10" } })).body.kind).toBe("refused");
  });

  it("takes the athlete's day from their record when it is not given, and says it cannot when it holds none", async () => {
    const withDay = setup({ today: null, payload: { ...RECORD, exported_at: "2026-11-24T18:00:00Z" } });
    const first = await withDay.keep();
    expect((await editRequest(withDay.deps(), { proposalId: first.proposalId, edit: { ...same(), cardio: [{ minutes: 21, km: 7.4 }] } })).body.kind).toBe("edited");
    const without = setup({ today: null, payload: {} });
    const lone = await without.keep();
    expect(await editRequest(without.deps(), { proposalId: lone.proposalId, edit: { ...same(), cardio: [{ minutes: 21, km: 7.4 }] } })).toEqual({ status: 503, body: { kind: "failed", code: "no_date" } });
  });

  it("leaves a card that was decided alone, whatever it was decided as", async () => {
    for (const status of ["approved", "rejected", "stale"] as const) {
      const { store, tables, deps, keep } = setup();
      const first = await keep();
      await store.decide(first.proposalId, status);
      expect(await editRequest(deps(), { proposalId: first.proposalId, edit: { ...same(), cardio: [{ minutes: 21, km: 7.4 }] } }), status).toEqual({ status: 200, body: { kind: "decided", status } });
      expect(rows(tables)).toHaveLength(1);
    }
  });

  it("is not a card that is there, a change that is not of the shape, or an id that is not one", async () => {
    const { tables, deps, keep } = setup();
    const first = await keep();
    expect(await editRequest(deps(), { proposalId: "no-such-card", edit: same() })).toEqual({ status: 404, body: { kind: "gone" } });
    for (const body of [null, "x", {}, { proposalId: first.proposalId }, { edit: same() }, { proposalId: 5, edit: same() }, { proposalId: "a b", edit: same() }, { proposalId: first.proposalId, edit: { date: TODAY } }, { proposalId: first.proposalId, edit: { ...same(), exercises: [[set({ reps: 5.5 })]] } }]) {
      expect(await editRequest(deps(), body), JSON.stringify(body)).toEqual({ status: 400, body: { kind: "invalid" } });
    }
    expect(rows(tables)).toHaveLength(1);
  });

  it("shows the workout it comes to when it is the same as one already saved, and the card it was changed from goes", async () => {
    const { tables, deps, keep, store } = setup();
    const saved = await keep();
    await store.decide(saved.proposalId, "approved");
    const other = await keep({ cardio: [{ slug: "bike-outdoor-easy", modality: "bike", minutes: 30, km: 7.4 }] }, "statement-2");
    const result = await editRequest(deps(), { proposalId: other.proposalId, edit: { ...same(), cardio: [{ minutes: 20, km: 7.4 }] } });
    expect(result.body).toEqual({ kind: "edited", proposalId: saved.proposalId, already: true, status: "approved" });
    expect(rows(tables).map((row) => row.status)).toEqual(["approved", "superseded"]);
  });

  it("leaves no second open card when the first was decided from another tab while the change was made", async () => {
    const { store, tables, deps, keep } = setup();
    const first = await keep();
    const racing: ReplyStore = { ...store, decide: async (id, status) => { if (id === first.proposalId && status === "superseded") { await store.decide(id, "approved"); return false; } return store.decide(id, status); } };
    const result = await editRequest(deps({ replies: racing }), { proposalId: first.proposalId, edit: { ...same(), cardio: [{ minutes: 21, km: 7.4 }] } });
    expect(result).toEqual({ status: 200, body: { kind: "decided", status: "approved" } });
    expect(rows(tables).map((row) => row.status)).toEqual(["approved", "superseded"]);
  });

  it("can be tried again when the old card could not be marked: the changed card that was made stands and the old one goes", async () => {
    const { tables, deps, keep, store } = setup();
    const first = await keep();
    const edit = { ...same(), cardio: [{ minutes: 21, km: 7.4 }] };
    let failing = true;
    const flaky: ReplyStore = { ...store, decide: async (id, status) => { if (failing) throw new Error("down"); return store.decide(id, status); } };
    expect((await editRequest(deps({ replies: flaky }), { proposalId: first.proposalId, edit })).status).toBe(503);
    expect(rows(tables).map((row) => row.status)).toEqual(["pending", "pending"]);
    failing = false;
    const again = await editRequest(deps({ replies: flaky }), { proposalId: first.proposalId, edit });
    expect(again.body).toMatchObject({ kind: "edited", already: true, status: "pending" });
    expect(rows(tables).map((row) => row.status)).toEqual(["superseded", "pending"]);
  });

  it("says it could not read the record, and keeps nothing, when the export cannot be built", async () => {
    const { tables, deps, keep } = setup();
    const first = await keep();
    expect(await editRequest(deps({ readExport: async () => ({ ok: false }) }), { proposalId: first.proposalId, edit: { ...same(), cardio: [{ minutes: 21, km: 7.4 }] } })).toEqual({ status: 503, body: { kind: "failed", code: "export" } });
    expect(rows(tables)).toHaveLength(1);
  });
});
