import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fakeClient } from "./fake-client";
import { parseActualForm } from "@/lib/swim/forms";
import type { SwimResultCandidate } from "./swim-result-match";
import { resultReceiptOf, swimResultWriter, WATCH_NOTE, type SwimResultActions } from "./swim-result-writer";

const USER = "user-a";
const SESSION = "11111111-1111-4111-8111-111111111111";
const WORKOUT = "22222222-2222-4222-8222-222222222222";
const candidate: SwimResultCandidate = {
  activityId: "20111222333", workoutId: WORKOUT, workoutRevision: 3, startedAt: "2026-12-08T07:00:00Z", swumOn: "2026-12-08", plannedOn: "2026-12-08",
  lengths: 14, metres: 350, plannedLengths: 16, timeMs: 520_000, clear: true,
};
const row = (over: Record<string, unknown> = {}) => ({
  id: WORKOUT, user_id: USER, status: "scheduled", revision: 3, session_id: null, definition: { issued: { totalLengths: 16, snapshot: { equipment: ["fins", "pull_buoy"] } } }, ...over,
});

/** The module's own actions as far as the writer reads them: starting a swim opens its session, and completing a started swim keeps the result against the receipt it was given. */
function setup(workout: Record<string, unknown> = row(), answers: { start?: { error?: string; errorCode?: string }; complete?: { error?: string; errorCode?: string; ok?: boolean } } = {}) {
  const fake = fakeClient({ swim_workouts: [workout], sessions: [{ id: SESSION, user_id: USER, performed_at: "2026-12-10T09:00:00Z" }], cardio_logs: [] });
  const calls: { start: [string, number][]; complete: Record<string, string>[] } = { start: [], complete: [] };
  const stored = () => fake.tables["swim_workouts"]![0]!;
  const actions: SwimResultActions = {
    async start(id, revision) {
      calls.start.push([id, revision]);
      if (answers.start) return answers.start;
      Object.assign(stored(), { status: "started", session_id: SESSION, revision: revision + 1 });
      return { ok: true };
    },
    async complete(form) {
      calls.complete.push(Object.fromEntries([...form.entries()].map(([key, value]) => [key, String(value)])));
      if (answers.complete) return answers.complete;
      Object.assign(stored(), { status: "completed", revision: Number(form.get("expectedRevision")) + 1 });
      fake.tables["cardio_logs"]!.push({ session_id: form.get("sessionId"), client_log_id: form.get("clientLogId") });
      return { ok: true };
    },
  };
  return { ...fake, calls, stored, writer: swimResultWriter(fake.client as SupabaseClient, USER, actions) };
}

describe("recording a watch swim as a swim of the plan", () => {
  it("starts the swim, dates it as the watch swim is, and completes it with what the watch recorded: the lengths, the time spent swimming, and the plan's own equipment, stroke and pool", async () => {
    const { writer, calls, tables } = setup();
    expect(await writer.record({ candidate, rpe: null })).toEqual({ status: "recorded", sessionId: SESSION });
    expect(calls.start).toEqual([[WORKOUT, 3]]);
    expect(tables["sessions"]![0]!["performed_at"]).toBe("2026-12-08T07:00:00Z");
    expect(calls.complete).toEqual([{
      workoutId: WORKOUT, sessionId: SESSION, expectedRevision: "4", lengths: "14", timeMs: "520000", rpe: "", notes: WATCH_NOTE, reason: "", stroke: "planned", pool: "planned",
      equipment: JSON.stringify(["fins", "pull_buoy"]), clientLogId: resultReceiptOf(WORKOUT, "20111222333"),
    }]);
  });

  it("gives the form the swimming module's own form reads, with the effort it was given and with none", async () => {
    for (const rpe of [7, null]) {
      const { writer, calls } = setup();
      await writer.record({ candidate, rpe });
      const form = new FormData();
      for (const [key, value] of Object.entries(calls.complete[0]!)) form.set(key, value);
      expect(parseActualForm(form)).toMatchObject({
        workoutId: WORKOUT, sessionId: SESSION, expectedRevision: 4, lengths: 14, timeMs: 520_000, rpe, notes: WATCH_NOTE, reason: "", stroke: "planned", pool: "planned", equipment: ["fins", "pull_buoy"],
        course: null, splits: [], clientLogId: resultReceiptOf(WORKOUT, "20111222333"),
      });
    }
  });

  it("gives the effort they reported, and none when they reported none", async () => {
    const reported = setup();
    await reported.writer.record({ candidate, rpe: 7 });
    expect(reported.calls.complete[0]!["rpe"]).toBe("7");
    const unreported = setup();
    await unreported.writer.record({ candidate, rpe: null });
    expect(unreported.calls.complete[0]!["rpe"]).toBe("");
  });

  it("does not start a swim that is started, and completes it against the session it has", async () => {
    const { writer, calls } = setup(row({ status: "started", session_id: SESSION }));
    expect((await writer.record({ candidate, rpe: null })).status).toBe("recorded");
    expect(calls.start).toEqual([]);
    expect(calls.complete[0]).toMatchObject({ sessionId: SESSION, expectedRevision: "3" });
  });

  it("is not recorded when the swim of the plan is not as it was offered: gone, done, skipped, or changed since", async () => {
    expect(await setup(row({ status: "completed", session_id: SESSION })).writer.record({ candidate, rpe: null })).toEqual({ status: "changed" });
    expect(await setup(row({ status: "skipped" })).writer.record({ candidate, rpe: null })).toEqual({ status: "changed" });
    expect(await setup(row({ revision: 4 })).writer.record({ candidate, rpe: null })).toEqual({ status: "changed" });
    expect(await setup(row({ user_id: "user-b" })).writer.record({ candidate, rpe: null })).toEqual({ status: "changed" });
    const gone = setup();
    gone.tables["swim_workouts"]!.length = 0;
    expect(await gone.writer.record({ candidate, rpe: null })).toEqual({ status: "changed" });
    expect((await setup().writer.record({ candidate, rpe: null })).status).toBe("recorded");
  });

  it("says what the module's checks say when it refuses to start or complete the swim, and writes nothing more", async () => {
    const refused = setup(row(), { start: { error: "Clear your active limitation first.", errorCode: "validation" } });
    expect(await refused.writer.record({ candidate, rpe: null })).toEqual({ status: "refused", message: "Clear your active limitation first." });
    expect(refused.calls.complete).toEqual([]);
    expect(refused.tables["sessions"]![0]!["performed_at"]).toBe("2026-12-10T09:00:00Z");
    const incomplete = setup(row(), { complete: { error: "Check your swim entries and try again.", errorCode: "validation" } });
    expect(await incomplete.writer.record({ candidate, rpe: null })).toEqual({ status: "refused", message: "Check your swim entries and try again." });
    const named = setup(row(), { start: { error: "Swimming: Review your active limitations before starting this swim.", errorCode: "validation" } });
    expect(await named.writer.record({ candidate, rpe: null })).toEqual({ status: "refused", message: "Review your active limitations before starting this swim." });
  });

  it("is changed when the module says the swim changed, off when swimming is not available, and failed on any other answer", async () => {
    expect(await setup(row(), { complete: { error: "Swimming workout changed. Reload before continuing.", errorCode: "validation" } }).writer.record({ candidate, rpe: null })).toEqual({ status: "changed" });
    expect(await setup(row(), { start: { error: "Swimming is not available.", errorCode: "validation" } }).writer.record({ candidate, rpe: null })).toEqual({ status: "off" });
    expect(await setup(row(), { start: { error: "Could not save your swim. Try again.", errorCode: "transient" } }).writer.record({ candidate, rpe: null })).toEqual({ status: "failed" });
    expect(await setup(row(), { complete: { error: "You cannot change this swim.", errorCode: "forbidden" } }).writer.record({ candidate, rpe: null })).toEqual({ status: "failed" });
    expect(await setup(row(), { complete: { ok: false } }).writer.record({ candidate, rpe: null })).toEqual({ status: "failed" });
  });

  it("fails, and does not complete a swim, when the swim cannot be read or dated", async () => {
    const unread = setup();
    unread.failing.add("swim_workouts");
    expect(await unread.writer.record({ candidate, rpe: null })).toEqual({ status: "failed" });
    const undated = setup();
    undated.failing.add("sessions");
    expect(await undated.writer.record({ candidate, rpe: null })).toEqual({ status: "failed" });
    expect(undated.calls.complete).toEqual([]);
  });

  it("fails when starting the swim did not open a session for it, or left it as it was", async () => {
    const { client, calls, tables } = setup();
    const unopened = swimResultWriter(client as SupabaseClient, USER, { start: async () => ({ ok: true }), complete: async () => { calls.complete.push({}); return { ok: true }; } });
    expect(await unopened.record({ candidate, rpe: null })).toEqual({ status: "failed" });
    const unstarted = swimResultWriter(client as SupabaseClient, USER, { start: async () => { Object.assign(tables["swim_workouts"]![0]!, { session_id: SESSION }); return { ok: true }; }, complete: async () => { calls.complete.push({}); return { ok: true }; } });
    expect(await unstarted.record({ candidate, rpe: null })).toEqual({ status: "failed" });
    expect(calls.complete).toEqual([]);
  });
});

describe("a swim that was recorded already", () => {
  it("is found by its receipt, with the session it was recorded as, and not by another watch swim's", async () => {
    const { writer } = setup();
    expect(await writer.recorded(WORKOUT, "20111222333")).toBeNull();
    await writer.record({ candidate, rpe: null });
    expect(await writer.recorded(WORKOUT, "20111222333")).toBe(SESSION);
    expect(await writer.recorded(WORKOUT, "999")).toBeNull();
  });

  it("is not found while the swim is only started, or when it cannot be read", async () => {
    const started = setup(row({ status: "started", session_id: SESSION }));
    started.tables["cardio_logs"]!.push({ session_id: SESSION, client_log_id: resultReceiptOf(WORKOUT, "20111222333") });
    expect(await started.writer.recorded(WORKOUT, "20111222333")).toBeNull();
    const down = setup(row({ status: "completed", session_id: SESSION }));
    down.tables["cardio_logs"]!.push({ session_id: SESSION, client_log_id: resultReceiptOf(WORKOUT, "20111222333") });
    expect(await down.writer.recorded(WORKOUT, "20111222333")).toBe(SESSION);
    down.failing.add("cardio_logs");
    expect(await down.writer.recorded(WORKOUT, "20111222333")).toBeNull();
  });
});

describe("the receipt of a recorded swim", () => {
  it("is a uuid that is the same for the same watch swim and swim of the plan, and not for another of either", () => {
    const receipt = resultReceiptOf(WORKOUT, "1");
    expect(receipt).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(resultReceiptOf(WORKOUT, "1")).toBe(receipt);
    expect(resultReceiptOf(WORKOUT, "2")).not.toBe(receipt);
    expect(resultReceiptOf("33333333-3333-4333-8333-333333333333", "1")).not.toBe(receipt);
  });
});
