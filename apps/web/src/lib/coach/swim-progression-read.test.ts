import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { swimFixture } from "@/lib/swim/__tests__/fixtures";
import { fakeClient } from "./fake-client";
import { swimWeekKey } from "./reply-store";
import { effortsAsked, swimProgressionRead } from "./swim-progression-read";

const OTHER = "00000000-0000-4000-8000-0000000000aa";
const NOW = "2026-09-12T12:00:00Z";

type Row = Record<string, unknown>;
type Tables = { data: Record<string, Row[]>; plan: { id: string; user_id: string } };

/** The module's fixture as the tables hold it: the plan, its swims, and a session and a cardio log for each swim that was done, with the effort given (null: none). */
function tables(rpe: number | null, over: { status?: string; userId?: string } = {}): Tables {
  const { plan, workouts, history } = swimFixture();
  const sessions: Row[] = [];
  const cardio: Row[] = [];
  const rows = workouts.map((workout, index): Row => {
    const row = history[index]!;
    if (!row.result) return { ...workout, ...(over.userId ? { user_id: over.userId } : {}) };
    const id = `00000000-0000-4000-8000-0000000001${index}0`;
    sessions.push({ id, performed_at: row.performedAt, completed_at: row.completedAt, deleted_at: null, notes: null });
    cardio.push({ session_id: id, swim_result: { ...row.result, rpe } });
    return { ...workout, status: "completed", session_id: id, ...(over.userId ? { user_id: over.userId } : {}) };
  });
  const planRow: Row = { ...plan, ...(over.status ? { status: over.status } : {}), ...(over.userId ? { user_id: over.userId } : {}) };
  return { data: { swim_plans: [planRow], swim_workouts: rows, sessions, cardio_logs: cardio, profiles: [{ id: plan.user_id, timezone: "UTC" }] }, plan };
}

describe("reading the week of swims just ended with the athlete's own client", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(NOW)); });
  afterEach(() => { vi.useRealTimers(); });
  const read = (given: Tables, asked: string[] = []) => {
    const { client } = fakeClient(given.data);
    return swimProgressionRead(client, given.plan.user_id, async () => asked);
  };

  it("is the recommendation for the week ahead when the week was swum with an effort, and the question when it was not", async () => {
    expect((await read(tables(5)))?.facts).toMatchObject({ kind: "proposal", decision: "progress", week: 0, weekStart: "2026-09-07", nextStart: "2026-09-14" });
    const asking = await read(tables(null));
    expect(asking?.facts).toMatchObject({ kind: "effort", week: 0 });
    expect(asking?.rows).toHaveLength(2);
    expect(asking?.planRevision).toBe(1);
  });

  it("is nothing for a plan that is not active, a plan that is not theirs, or no plan", async () => {
    expect(await read(tables(5, { status: "paused" }))).toBeNull();
    expect(await read(tables(5, { userId: OTHER }))).toBeNull();
    const none = tables(5);
    expect(await read({ ...none, data: { ...none.data, swim_plans: [], swim_workouts: [] } })).toBeNull();
  });

  it("reads the athlete's active plan and not a newer one that is archived or another athlete's, and only their own swims of it", async () => {
    const given = tables(5);
    const own = given.data["swim_plans"]![0]!;
    const newer = { created_at: "2026-09-06T12:00:00Z" };
    const beside = { ...given, data: { ...given.data, swim_plans: [{ ...own, id: "00000000-0000-4000-8000-0000000000b1", status: "archived", ...newer }, { ...own, id: "00000000-0000-4000-8000-0000000000b2", user_id: OTHER, ...newer }, own] } };
    expect((await read(beside))?.facts).toMatchObject({ kind: "proposal", planId: given.plan.id });
    const stray = { ...given.data["swim_workouts"]![0]!, id: "00000000-0000-4000-8000-0000000000c1", user_id: OTHER, status: "scheduled", session_id: null };
    expect((await read({ ...given, data: { ...given.data, swim_workouts: [...given.data["swim_workouts"]!, stray] } }))?.facts.kind).toBe("proposal");
  });

  it("does not ask again for a week asked about, which is read from what the coach kept, and asks for the week it was not", async () => {
    const given = tables(null);
    expect(await read(given, [swimWeekKey(given.plan.id, 0)])).toBeNull();
    expect((await read(given, [swimWeekKey(given.plan.id, 1)]))?.facts.kind).toBe("effort");
  });

  it("fails when a table cannot be read, and not as nothing to show", async () => {
    const { client, failing } = fakeClient(tables(5).data);
    failing.add("swim_plans");
    await expect(swimProgressionRead(client, "00000000-0000-4000-8000-000000000001", async () => [])).rejects.toThrow();
  });
});

describe("the weeks asked about, as they are read", () => {
  it("reads the weeks kept since the days they are kept for before now, up to the limit", async () => {
    const seen: unknown[][] = [];
    const replies = { swimEffortsAsked: async (...args: unknown[]) => { seen.push(args); return ["k"]; } };
    expect(await effortsAsked(replies as never, new Date("2026-12-05T12:00:00Z"))()).toEqual(["k"]);
    expect(seen).toEqual([["2026-10-21T12:00:00.000Z", 200]]);
  });
});
