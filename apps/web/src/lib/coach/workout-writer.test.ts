import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { setPayload, workoutWriter, type LoggerActions } from "./workout-writer";

type Result = { data?: unknown; error?: { message: string; code?: string } | null };

/** A stand-in for the athlete's own client that answers each call with what a test says and records what was asked. */
function stub(answers: Record<string, Result> = {}) {
  const asked: { call: string; args: unknown }[] = [];
  const builder = (table: string) => {
    let op = "select";
    const filters: unknown[][] = [];
    let payload: unknown;
    const run = () => {
      asked.push({ call: `${table}.${op}`, args: { payload, filters } });
      return { data: null, error: null, ...(answers[`${table}.${op}`] ?? {}) };
    };
    const api: Record<string, unknown> = {
      select: () => api, insert: (row: unknown) => { op = "insert"; payload = row; return api; }, update: (row: unknown) => { op = "update"; payload = row; return api; },
      is: (...args: unknown[]) => { filters.push(["is", ...args]); return api; }, in: (...args: unknown[]) => { filters.push(["in", ...args]); return api; }, eq: (...args: unknown[]) => { filters.push(["eq", ...args]); return api; },
      single: async () => run(), maybeSingle: async () => run(),
      then: (resolve: (value: unknown) => unknown) => Promise.resolve(run()).then(resolve),
    };
    return api;
  };
  const client = {
    from: builder,
    rpc: async (name: string, args: unknown) => { asked.push({ call: `rpc.${name}`, args }); return { data: null, error: null, ...(answers[`rpc.${name}`] ?? {}) }; },
  };
  return { own: client as unknown as SupabaseClient, asked };
}

const actions = (): LoggerActions & { forms: FormData[] } => {
  const forms: FormData[] = [];
  return {
    forms,
    addCardioBlock: vi.fn(async (form: FormData) => { forms.push(form); return { ok: true as const }; }),
    completeSessionResult: vi.fn(async () => ({ ok: true as const })),
  };
};

const SESSION = "s-1";
const set = { clientLogId: "c-1", movementId: "m-1", weightKg: 100, reps: 5, durationSec: null, distanceM: null, rpe: 8 };

describe("what is written when a coach-saved workout is written as the logger writes", () => {
  it("makes a set of a free session a main set with its idempotency key, and adds a load to the athlete's own weight only when the movement has them lift with it", () => {
    expect(setPayload(SESSION, set)).toEqual({ session_id: SESSION, movement_id: "m-1", set_kind: "main", weight_kg: 100, reps: 5, duration_sec: null, distance_m: null, rpe: 8, client_log_id: "c-1" });
    expect(setPayload(SESSION, { ...set, weightKg: 24 })).toMatchObject({ weight_kg: 24 });
    expect(setPayload(SESSION, set)).not.toHaveProperty("external_load_kg");
    expect(setPayload(SESSION, set)).not.toHaveProperty("set_index");
  });

  it("writes every set as main whatever the movement is, as the logger's free-session cards do, and warm-up, accessory and tendon are the athlete's to choose there", async () => {
    const { own, asked } = stub();
    const curl = { ...set, clientLogId: "c-3", movementId: "m-curl", weightKg: 14 };
    await workoutWriter(own, "u1", actions()).addSets(SESSION, [set, curl, { ...set, clientLogId: "c-4", movementId: "m-pull-up", weightKg: 10 }]);
    const sent = (asked[0]!.args as { p_set_logs: { movement_id: string; set_kind: string }[] }).p_set_logs;
    expect(sent.map((row) => [row.movement_id, row.set_kind])).toEqual([["m-1", "main"], ["m-curl", "main"], ["m-pull-up", "main"]]);
  });

  it("finds the app's own movements by exact slug, and says which of them are lifted with the athlete's own weight", async () => {
    const { own, asked } = stub({ "movements.select": { data: [
      { id: "m1", slug: "back-squat-high-bar", body_weight_loaded: false, equipment: "barbell" }, { id: "m2", slug: "weighted-pull-up", body_weight_loaded: true, equipment: "bar-belt" },
      { id: "m3", slug: "plank", body_weight_loaded: false, equipment: "bodyweight" }, { id: "m4", slug: "bench-press-flat", body_weight_loaded: false, equipment: "barbell-bench" },
    ] } });
    const found = await workoutWriter(own, "u1", actions()).movements(["back-squat-high-bar", "weighted-pull-up", "plank", "bench-press-flat"]);
    expect(found).toEqual({ "back-squat-high-bar": { id: "m1", bodyweight: false }, "weighted-pull-up": { id: "m2", bodyweight: true }, plank: { id: "m3", bodyweight: true }, "bench-press-flat": { id: "m4", bodyweight: false } });
    expect(asked[0]).toMatchObject({ call: "movements.select", args: { filters: [["is", "user_id", null], ["in", "slug", ["back-squat-high-bar", "weighted-pull-up", "plank", "bench-press-flat"]]] } });
    expect(await workoutWriter(stub({ "movements.select": { error: { message: "boom" } } }).own, "u1", actions()).movements(["plank"])).toBeNull();
  });

  it("makes the session with the id the proposal names, and finds the one a first attempt made, which may have been deleted since", async () => {
    const made = stub();
    expect(await workoutWriter(made.own, "u1", actions()).startSession({ id: SESSION, title: "Chest", performedAt: "2026-11-24T15:00:00.000Z" })).toEqual({ status: "created", performedAt: "2026-11-24T15:00:00.000Z" });
    expect(made.asked[0]).toMatchObject({ call: "sessions.insert", args: { payload: { id: SESSION, user_id: "u1", title: "Chest", performed_at: "2026-11-24T15:00:00.000Z" } } });
    const duplicate = { "sessions.insert": { error: { message: "dup", code: "23505" } } };
    const session = { id: SESSION, title: "Chest", performedAt: "x" };
    expect(await workoutWriter(stub({ ...duplicate, "sessions.select": { data: { id: SESSION, deleted_at: null, performed_at: "2026-11-24T15:30:00+00:00" } } }).own, "u1", actions()).startSession(session)).toEqual({ status: "found", performedAt: "2026-11-24T15:30:00.000Z" });
    expect(await workoutWriter(stub({ ...duplicate, "sessions.select": { data: { id: SESSION, deleted_at: "2026-11-25T00:00:00Z" } } }).own, "u1", actions()).startSession(session)).toEqual({ status: "gone" });
    expect(await workoutWriter(stub({ ...duplicate, "sessions.select": { data: null } }).own, "u1", actions()).startSession(session)).toEqual({ status: "failed" });
    expect(await workoutWriter(stub({ "sessions.insert": { error: { message: "boom", code: "XX000" } } }).own, "u1", actions()).startSession(session)).toEqual({ status: "failed" });
    // A refusal that is not a taken id is not a session found: whatever else is at that id is not the one this made.
    expect(await workoutWriter(stub({ "sessions.insert": { error: { message: "denied", code: "42501" } }, "sessions.select": { data: { id: SESSION, deleted_at: null, performed_at: "2026-11-24T15:30:00+00:00" } } }).own, "u1", actions()).startSession(session)).toEqual({ status: "failed" });
  });

  it("adds the movements and the sets through the logger's own database calls, all of the sets in one", async () => {
    const { own, asked } = stub();
    const writer = workoutWriter(own, "u1", actions());
    expect(await writer.addMovement(SESSION, "m-1")).toBe(true);
    expect(await writer.addSets(SESSION, [set, { ...set, clientLogId: "c-2" }])).toBe(true);
    expect(asked).toEqual([
      { call: "session_movements.select", args: { payload: undefined, filters: [["eq", "session_id", SESSION], ["eq", "movement_id", "m-1"]] } },
      { call: "rpc.add_session_movement", args: { p_session_id: SESSION, p_movement_id: "m-1", p_user_id: "u1" } },
      { call: "rpc.insert_set_logs_with_bw_progress", args: { p_set_logs: [setPayload(SESSION, set), setPayload(SESSION, { ...set, clientLogId: "c-2" })] } },
    ]);
    expect(await workoutWriter(stub({ "rpc.insert_set_logs_with_bw_progress": { error: { message: "boom" } } }).own, "u1", actions()).addSets(SESSION, [set])).toBe(false);
    expect(await workoutWriter(stub({ "rpc.add_session_movement": { error: { message: "boom" } } }).own, "u1", actions()).addMovement(SESSION, "m-1")).toBe(false);
  });

  it("does not add a movement the session already has, since the logger's call would be refused, and takes one that another save added at the same moment as added", async () => {
    const there = stub({ "session_movements.select": { data: { movement_id: "m-1" } } });
    expect(await workoutWriter(there.own, "u1", actions()).addMovement(SESSION, "m-1")).toBe(true);
    expect(there.asked.map((entry) => entry.call)).toEqual(["session_movements.select"]);
    expect(await workoutWriter(stub({ "session_movements.select": { error: { message: "boom" } } }).own, "u1", actions()).addMovement(SESSION, "m-1")).toBe(false);
    let reads = 0;
    const raced = stub({ "rpc.add_session_movement": { error: { message: "row-level security", code: "42501" } } });
    const answers = raced.own.from.bind(raced.own);
    (raced.own as unknown as { from: unknown }).from = (table: string) => { const builder = answers(table) as unknown as Record<string, unknown>; if (table === "session_movements") builder.maybeSingle = async () => ({ data: reads++ === 0 ? null : { movement_id: "m-1" }, error: null }); return builder; };
    expect(await workoutWriter(raced.own, "u1", actions()).addMovement(SESSION, "m-1")).toBe(true);
  });

  it("adds a cardio block through the logger's own action with the key that makes it once, and says whether it was added", async () => {
    const logger = actions();
    const writer = workoutWriter(stub().own, "u1", logger);
    expect(await writer.addCardio({ sessionId: SESSION, clientLogId: "c-9", movementId: "m-9", modality: "bike", durationSec: 1200, distanceKm: 7.4 })).toBe(true);
    expect(Object.fromEntries(logger.forms[0]!.entries())).toEqual({ sessionId: SESSION, movementId: "m-9", modality: "bike", durationSec: "1200", distanceKm: "7.4", clientLogId: "c-9" });
    await writer.addCardio({ sessionId: SESSION, clientLogId: "c-10", movementId: "m-9", modality: "run", durationSec: 600, distanceKm: null });
    expect(logger.forms[1]!.has("distanceKm")).toBe(false);
    await writer.addCardio({ sessionId: SESSION, clientLogId: "c-11", movementId: "m-9", modality: "run", durationSec: 600, distanceKm: 0 });
    expect(logger.forms[2]!.has("distanceKm")).toBe(false);
    // A swim has no movement, and the form says none.
    await writer.addCardio({ sessionId: SESSION, clientLogId: "c-12", movementId: null, modality: "swim", durationSec: 1920, distanceKm: 1.5 });
    expect(Object.fromEntries(logger.forms[3]!.entries())).toEqual({ sessionId: SESSION, modality: "swim", durationSec: "1920", distanceKm: "1.5", clientLogId: "c-12" });
    logger.addCardioBlock = vi.fn(async () => ({ error: "nope" }));
    expect(await writer.addCardio({ sessionId: SESSION, clientLogId: "c-9", movementId: "m-9", modality: "bike", durationSec: 1200, distanceKm: null })).toBe(false);
  });

  it("completes the session through the logger's own completion with the proposal as the receipt, and takes a saved workout whose program could not be reconciled as complete", async () => {
    const logger = actions();
    expect(await workoutWriter(stub().own, "u1", logger).complete(SESSION, "Felt strong", "p-1")).toBe(true);
    expect(logger.completeSessionResult).toHaveBeenCalledWith(SESSION, "Felt strong", "p-1");
    logger.completeSessionResult = vi.fn(async () => ({ error: "Try again.", workoutSaved: true as const }));
    expect(await workoutWriter(stub().own, "u1", logger).complete(SESSION, null, "p-1")).toBe(true);
    logger.completeSessionResult = vi.fn(async () => ({ error: "transient" }));
    expect(await workoutWriter(stub().own, "u1", logger).complete(SESSION, null, "p-1")).toBe(false);
  });

  it("sets the minutes of its own session once it is complete", async () => {
    const { own, asked } = stub();
    expect(await workoutWriter(own, "u1", actions()).setDuration(SESSION, 58)).toBe(true);
    expect(asked[0]).toMatchObject({ call: "sessions.update", args: { payload: { duration_min: 58 }, filters: [["eq", "id", SESSION], ["eq", "user_id", "u1"]] } });
    expect(await workoutWriter(stub({ "sessions.update": { error: { message: "boom" } } }).own, "u1", actions()).setDuration(SESSION, 58)).toBe(false);
  });
});
