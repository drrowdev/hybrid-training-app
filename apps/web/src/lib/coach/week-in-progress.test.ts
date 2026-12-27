import { describe, expect, it, vi } from "vitest";
import { headOf } from "./accepted-roadmap";
import { coachStore } from "./coach-store";
import { fakeClient } from "./fake-client";
import { intake, roadmap } from "./reply-fixtures";
import { syntheticExport } from "./synthetic-athlete";
import { carriedToThisWeek, planIsPastThisWeek } from "./week-in-progress";
import { planMovedPastTheWeek } from "./week-in-progress-fixtures";
import { writeWeekNote } from "./week-run";

const TODAY = "2027-01-27";
type Row = Record<string, unknown>;

async function stateOf(kept = planMovedPastTheWeek()) {
  const fake = fakeClient();
  const store = coachStore(fake.client, "user-a");
  await store.saveState({ intake, roadmap: kept, shared: true });
  return { store, state: (await store.state())! };
}
const read = (payload: Row) => vi.fn(async () => ({ ok: true as const, payload }));
const ask = async () => ({ text: JSON.stringify({ summary: "Summary.", questions: [], suggestion: null, change: null }), inputTokens: 1, outputTokens: 1, costUsd: 0.1, requestId: null, manifest: {} as never });
const weeksOf = (state: { roadmap: { roadmap: Parameters<typeof headOf>[0] } | null }) => headOf(state.roadmap!.roadmap).skeleton.weeks;

describe("a plan an earlier note moved past the week in progress", () => {
  it("is one whose last revision is a carry-forward that starts after the week in progress, on the days of that week and not on the Sunday that ends it", async () => {
    const { state } = await stateOf();
    expect(headOf(state.roadmap!.roadmap).facts.start).toBe("2027-02-01");
    expect(planIsPastThisWeek(state, TODAY)).toBe(true);
    expect(planIsPastThisWeek(state, "2027-01-25")).toBe(true);
    // The Sunday that ends the week is when the plan is meant to start on the Monday after.
    expect(planIsPastThisWeek(state, "2027-01-31")).toBe(false);
    const whole = await stateOf(roadmap);
    expect(planIsPastThisWeek(whole.state, TODAY)).toBe(false);
    expect(planIsPastThisWeek({ ...state, roadmap: null }, TODAY)).toBe(false);
  });
});

describe("bringing the plan back to the week in progress", () => {
  it("starts it on that week's Monday, keeps it, and gives what the week's note gives: the same weeks from the same data", async () => {
    const payload = syntheticExport({ asOf: TODAY });
    const { store, state } = await stateOf();
    const carried = await carriedToThisWeek({ store, state, raw: payload, today: TODAY, readExport: read(payload) });
    if (!carried || typeof carried === "string") throw new Error("Not carried");
    expect(carried.updatedAt).toBe((await store.state())?.updatedAt);
    const head = headOf(carried!.roadmap!.roadmap);
    expect(head.facts.start).toBe("2027-01-25");
    expect(head.skeleton.weeks[0]!.weekStart).toBe("2027-01-25");
    expect(headOf((await store.state())!.roadmap!.roadmap).id).toBe(head.id);
    // What the note would have carried forward is the same plan.
    const note = await writeWeekNote({ raw: payload, state, ask });
    if (note.status !== "done") throw new Error(`no note: ${note.status}`);
    const noted = headOf(note.roadmap.roadmap);
    expect({ start: head.facts.start, weeks: head.skeleton.weeks }).toEqual({ start: noted.facts.start, weeks: noted.skeleton.weeks });
  });

  it("DC-K4: a failed sync affects the comparison basis, not the accepted weeks", async () => {
    // The watch's record ends on the 23rd: nothing after it is stored.
    const week = syntheticExport({ asOf: TODAY });
    const stored = { ...week, garmin_activities: (week["garmin_activities"] as Row[]).filter((row) => String(row["started_at"]).slice(0, 10) <= "2027-01-22").map((row) => ({ ...row, fetched_at: "2027-01-23T10:00:00Z" })) };
    const { store, state } = await stateOf();
    const freshen = vi.fn(async () => ({ ok: false as const, code: "unavailable" }));
    const carried = await carriedToThisWeek({ store, state, raw: stored, today: TODAY, readExport: read(stored), freshen });
    if (typeof carried === "string") throw new Error("Unexpected carry failure");
    expect(freshen).toHaveBeenCalledTimes(1);
    const note = await writeWeekNote({ raw: stored, state, ask, record: { endsOn: "2027-01-23" } });
    if (note.status !== "done") throw new Error(`no note: ${note.status}`);
    expect(weeksOf(carried!)).toEqual(headOf(note.roadmap.roadmap).skeleton.weeks);
    const plain = await stateOf();
    const whole = await carriedToThisWeek({ store: plain.store, state: plain.state, raw: stored, today: TODAY, readExport: read(stored) });
    if (typeof whole === "string") throw new Error("Unexpected carry failure");
    expect(headOf(whole!.roadmap!.roadmap).facts.recent).not.toEqual(headOf(carried!.roadmap!.roadmap).facts.recent);
    expect(weeksOf(whole!)).toEqual(weeksOf(carried!));
  });

  it("reads the export again and keeps the refreshed evidence without rewriting the plan", async () => {
    const before = syntheticExport({ asOf: TODAY });
    // What the sync brought is a record without the last days.
    const after = { ...before, garmin_activities: (before["garmin_activities"] as Row[]).filter((row) => String(row["started_at"]).slice(0, 10) <= "2027-01-22") };
    const { store, state } = await stateOf();
    const reread = read(after);
    const carried = await carriedToThisWeek({ store, state, raw: before, today: TODAY, readExport: reread, freshen: async () => ({ ok: true }) });
    if (typeof carried === "string") throw new Error("Unexpected carry failure");
    expect(reread).toHaveBeenCalledTimes(1);
    const noted = async (payload: Row) => {
      const note = await writeWeekNote({ raw: payload, state, ask });
      if (note.status !== "done") throw new Error(`no note: ${note.status}`);
      return headOf(note.roadmap.roadmap);
    };
    const refreshed = await noted(after);
    const original = await noted(before);
    expect(headOf(carried!.roadmap!.roadmap).facts.recent).toEqual(refreshed.facts.recent);
    expect(refreshed.facts.recent).not.toEqual(original.facts.recent);
    expect(weeksOf(carried!)).toEqual(refreshed.skeleton.weeks);
    expect(weeksOf(carried!)).toEqual(original.skeleton.weeks);
    const stale = await stateOf();
    expect(await carriedToThisWeek({ store: stale.store, state: stale.state, raw: before, today: TODAY, readExport: async () => ({ ok: false }), freshen: async () => ({ ok: true }) })).toBeNull();
  });

  it("stops before planning from a stale carry when sharing changed during the refresh", async () => {
    const payload = syntheticExport({ asOf: TODAY });
    const { store, state } = await stateOf();
    await store.saveState({ shared: false });
    expect(await carriedToThisWeek({ store, state, raw: payload, today: TODAY, readExport: read(payload) })).toBe("changed");
    expect(await store.state()).toMatchObject({ shared: false, roadmap: state.roadmap });
  });

  it("does nothing for a plan that holds the week in progress, and leaves it as it was", async () => {
    const payload = syntheticExport({ asOf: TODAY });
    const { store, state } = await stateOf(roadmap);
    const freshen = vi.fn(async () => ({ ok: true as const }));
    expect(await carriedToThisWeek({ store, state, raw: payload, today: TODAY, readExport: read(payload), freshen })).toBeNull();
    expect(freshen).not.toHaveBeenCalled();
    expect((await store.state())!.roadmap).toEqual(state.roadmap);
  });

  it("stops instead of falling back to an unguarded write when the guarded RPC is unavailable", async () => {
    const payload = syntheticExport({ asOf: TODAY });
    const { store, state } = await stateOf();
    const before = JSON.stringify((await store.state())!.roadmap);
    const broken = { ...store, saveState: async () => { throw new Error("down"); } };
    expect(await carriedToThisWeek({ store: broken, state, raw: payload, today: TODAY, readExport: read(payload) })).toBe("failed");
    expect(JSON.stringify((await store.state())!.roadmap)).toBe(before);
  });
});
