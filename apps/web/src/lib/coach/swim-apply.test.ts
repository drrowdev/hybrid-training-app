import { describe, expect, it, vi } from "vitest";
import { addDaysToYmd } from "../dates";
import { headOf } from "./accepted-roadmap";
import { coachStore } from "./coach-store";
import { fakeClient } from "./fake-client";
import { basisOf } from "./reply";
import { intake, raw, roadmap } from "./reply-fixtures";
import { applyRequest, type ApplyDeps } from "./reply-request";
import { replyStore } from "./reply-store";
import { storedSwimPlan } from "./swim-proposal-fixtures";
import type { SwimWriter, SwimWritten } from "./swim-writer";

const A = "user-a";
const START = "2027-01-18";
const basis = basisOf(headOf(roadmap.roadmap).id, intake);

async function setup(options: { written?: SwimWritten; plan?: Parameters<typeof storedSwimPlan>[0]; ask?: string[]; basis?: string; told?: typeof intake } = {}) {
  const fake = fakeClient();
  const store = coachStore(fake.client, A);
  const told = options.told ?? intake;
  await store.saveState({ intake: told, roadmap, shared: true });
  const replies = replyStore(fake.client, fake.client, A);
  const kept = options.ask
    ? await replies.keepSwim({ basis: options.basis ?? basis, ask: options.ask, costUsd: 0.01 })
    : await replies.keepSwim({ basis: options.basis ?? basisOf(headOf(roadmap.roadmap).id, told), plan: await storedSwimPlan(options.plan), costUsd: 0.01 });
  const write = vi.fn<SwimWriter["write"]>(async () => options.written ?? { status: "written", swims: 6 });
  const deps: ApplyDeps = { store, replies, readExport: async () => ({ ok: true, payload: raw }), swims: { write }, today: "2027-01-17" };
  const statusOf = async () => (await replies.swimProposal(kept.proposalId))!.status;
  return { ...fake, store, replies, deps, write, proposalId: kept.proposalId, statusOf };
}

describe("accepting a swimming plan the coach proposed", () => {
  it.each([120, 150])("DC-K4/SW9: rechecks completed training and counts overlapping bookings once at %i min", async (maxWeeklyMinutes) => {
    const told = { ...intake, availability: { maxWeeklyMinutes }, commitments: [
      { modality: "bike", minutesPerWeek: 45, held: true, provenance: "reported" },
      { modality: "swim", minutesPerWeek: 90, held: true, provenance: "reported" },
    ] };
    const { deps, proposalId, write } = await setup({ told });
    const payload = { ...raw, exported_at: `${START}T19:00:00Z`,
      garmin_activities: [{ garmin_activity_id: 12345, started_at: `${START}T08:00:00Z`, sport: "cycling", duration_s: 3600 }] };
    const readExport = vi.fn(async () => ({ ok: true as const, payload }));
    const applied = await applyRequest({ ...deps, today: START, readExport }, { proposalId });
    expect(readExport).toHaveBeenCalledOnce();
    expect(applied.body.kind).toBe(maxWeeklyMinutes === 150 ? "applied" : "stale");
    expect(write).toHaveBeenCalledTimes(maxWeeklyMinutes === 150 ? 1 : 0);
  });

  it("leaves a budgeted plan pending if the log cannot be read", async () => {
    const { deps, proposalId, write, statusOf } = await setup({ told: { ...intake, availability: { maxWeeklyMinutes: 150 } } });
    expect(await applyRequest({ ...deps, readExport: async () => ({ ok: false }) }, { proposalId }))
      .toMatchObject({ status: 503, body: { kind: "failed", code: "export" } });
    expect(await statusOf()).toBe("pending");
    expect(write).not.toHaveBeenCalled();
  });

  it.each([30, 31])("DC-K4: reserves an independent %i-minute run moved into the last swim week", async (durationMin) => {
    const { deps, proposalId, write } = await setup({ told: { ...intake, availability: { maxWeeklyMinutes: 120 } } });
    const payload = { ...raw, training_blocks: [{ id: "running", program_kind: "running", status: "active", started_on: START }],
      planned_sessions: [{ id: "00000000-0000-4000-8000-000000000001", block_id: "running", week_index: 5, day_index: 1,
        role: "training", slot: "single", completed_session_id: null, skipped_at: null, planned_at: "2027-02-04T08:00:00Z", notes: null,
        prescription: { items: [{ kind: "cardio_z2", durationMin }] } }] };
    const applied = await applyRequest({ ...deps, readExport: async () => ({ ok: true, payload }) }, { proposalId });
    expect(applied.body.kind).toBe(durationMin === 30 ? "applied" : "stale");
    expect(write).toHaveBeenCalledTimes(durationMin === 30 ? 1 : 0);
  });

  it("writes it with the swimming module, once, and marks it accepted, saying how many swims were written", async () => {
    const { deps, write, proposalId, statusOf } = await setup();
    expect(await applyRequest(deps, { proposalId })).toEqual({ status: 200, body: { kind: "applied", written: { swims: 6 }, undoable: true } });
    expect(write).toHaveBeenCalledTimes(1);
    expect(write.mock.calls[0]![0]).toMatchObject({ proposalId, plan: { start: START, weeks: 3, weekdays: [2, 5], sessionMinutes: 45 } });
    expect(await statusOf()).toBe("approved");
    // Accepting again writes nothing and says what became of it.
    expect(await applyRequest(deps, { proposalId })).toEqual({ status: 200, body: { kind: "decided", status: "approved" } });
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("is applied, and not written again, when a plan from this proposal is already there: the answer to the first accept was lost", async () => {
    const { deps, proposalId, statusOf } = await setup({ written: { status: "exists", swims: 6 } });
    expect(await applyRequest(deps, { proposalId })).toEqual({ status: 200, body: { kind: "applied", written: { swims: 6 }, undoable: true } });
    expect(await statusOf()).toBe("approved");
  });

  it("is not marked accepted when nothing was written: the athlete can accept again, and it says swimming is not set up or that it could not be written", async () => {
    const off = await setup({ written: { status: "off" } });
    expect(await applyRequest(off.deps, { proposalId: off.proposalId })).toEqual({ status: 503, body: { kind: "not_set_up" } });
    expect(await off.statusOf()).toBe("pending");
    const failed = await setup({ written: { status: "failed" } });
    expect(await applyRequest(failed.deps, { proposalId: failed.proposalId })).toEqual({ status: 503, body: { kind: "failed", code: "not_written" } });
    expect(await failed.statusOf()).toBe("pending");
    const without = await setup();
    expect(await applyRequest({ ...without.deps, swims: undefined }, { proposalId: without.proposalId })).toEqual({ status: 503, body: { kind: "not_set_up" } });
    expect(await without.statusOf()).toBe("pending");
  });

  it("is stale, and writes nothing, when the module's plan is no longer the one they were shown", async () => {
    const changed = await setup({ written: { status: "changed" } });
    expect(await applyRequest(changed.deps, { proposalId: changed.proposalId })).toEqual({ status: 200, body: { kind: "stale" } });
    expect(await changed.statusOf()).toBe("stale");
  });

  it("is stale when what the plan rests on is not what it was: the season or what the athlete told the coach, the module's generator, or a first day that has gone", async () => {
    const told = await setup();
    await told.store.saveState({ intake: { ...intake, goals: { ...(intake["goals"] as Record<string, unknown>), constraints: [{ text: "I swim on Mondays only.", provenance: "reported" }] } }, roadmap, shared: true });
    expect(await applyRequest(told.deps, { proposalId: told.proposalId })).toEqual({ status: 200, body: { kind: "stale" } });
    expect(told.write).not.toHaveBeenCalled();

    const regenerated = await setup({ plan: { generator: "an-older-generator" } });
    expect(await applyRequest(regenerated.deps, { proposalId: regenerated.proposalId })).toEqual({ status: 200, body: { kind: "stale" } });
    expect(regenerated.write).not.toHaveBeenCalled();

    // The module takes a start of today or later: on the plan's first day it can be written, and on the next it cannot.
    const late = await setup();
    expect(await applyRequest({ ...late.deps, today: addDaysToYmd(START, 1) }, { proposalId: late.proposalId })).toEqual({ status: 200, body: { kind: "stale" } });
    expect(late.write).not.toHaveBeenCalled();
    const lastDay = await setup();
    expect(await applyRequest({ ...lastDay.deps, today: START }, { proposalId: lastDay.proposalId })).toMatchObject({ status: 200, body: { kind: "applied" } });
  });

  it("is not a plan when it is a question: it is shown and not accepted, and writes nothing", async () => {
    const { deps, write, proposalId, statusOf } = await setup({ ask: ["How far can you swim without stopping?"] });
    expect(await applyRequest(deps, { proposalId })).toEqual({ status: 200, body: { kind: "blocked", reason: "This is a question, not a plan." } });
    expect(write).not.toHaveBeenCalled();
    expect(await statusOf()).toBe("pending");
  });

  it("says there is no coach when the athlete has none, and writes nothing", async () => {
    const { deps, write, proposalId, tables } = await setup();
    tables["coach_state"]!.length = 0;
    expect(await applyRequest(deps, { proposalId })).toEqual({ status: 404, body: { kind: "no_coach" } });
    expect(write).not.toHaveBeenCalled();
  });

  it("is what became of it when another accept decided it first, and is not applied twice", async () => {
    const { deps, replies, proposalId } = await setup();
    const decidedElsewhere = { ...replies, decide: async () => false } as unknown as typeof replies;
    const result = await applyRequest({ ...deps, replies: decidedElsewhere }, { proposalId });
    expect(result).toEqual({ status: 200, body: { kind: "decided", status: "pending" } });
  });
});
