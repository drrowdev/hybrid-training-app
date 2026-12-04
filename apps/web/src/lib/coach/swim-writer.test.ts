import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { scheduleRequestId } from "../schedule/storage";
import type { StoredSwimPlan } from "./reply-store";
import { formDataOf } from "./swim-choice";
import { offlinePreview } from "./swim-offline";
import { storedSwimPlan } from "./swim-proposal-fixtures";
import { swimPreviewer, swimWriter, type SwimActions } from "./swim-writer";

afterEach(() => vi.restoreAllMocks());

type ActivePlan = { id: string; status: string; definition: { schedule: { startDate: string; weeks: number; weekdays: number[] }; setup: { sessionBudgetMinutes: number } } };
const activePlan = (over: Partial<{ startDate: string; weeks: number; weekdays: number[]; minutes: number }> = {}): ActivePlan => ({
  id: "plan-1", status: "active", definition: { schedule: { startDate: over.startDate ?? "2027-01-18", weeks: over.weeks ?? 3, weekdays: over.weekdays ?? [5, 2] }, setup: { sessionBudgetMinutes: over.minutes ?? 45 } },
});
/** The athlete's own client, answering the read of their active swimming plans. */
const own = (plans: unknown[] | Error = []): SupabaseClient => ({
  from: () => ({ select: () => ({ eq: () => ({ eq: async () => (plans instanceof Error ? { data: null, error: { message: "boom" } } : { data: plans, error: null }) }) }) }),
}) as unknown as SupabaseClient;

/** The swimming module's actions, answering from its own generator: the preview the module would write for the form it is given, and a save that says it was written. */
function actions(over: { sameDay?: readonly { date: string; title: string }[]; preview?: SwimActions["preview"]; create?: SwimActions["create"] } = {}) {
  const preview = vi.fn<SwimActions["preview"]>(over.preview ?? (async (data) => {
    const form = Object.fromEntries([...data.keys()].map((key) => [key, data.getAll(key).length > 1 ? (data.getAll(key) as string[]) : String(data.get(key))]));
    const previewed = await offlinePreview(over.sameDay ?? [])(form as never);
    return previewed.ok ? { preview: { ...previewed.preview, id: "preview-1", overlaps: previewed.preview.overlaps } } : { errorCode: "validation", error: "invalid" };
  }));
  const create = vi.fn<SwimActions["create"]>(over.create ?? (async () => ({ ok: true, planId: "plan-new" })));
  return { preview, create, actions: { preview, create } satisfies SwimActions };
}
const fieldsOf = (call: FormData) => Object.fromEntries([...call.entries()].map(([key, value]) => [key, String(value)]));

describe("writing an accepted swimming plan with the swimming module", () => {
  it("previews again and saves with the module's own action, with the preview it was just given and a request id that belongs to the proposal", async () => {
    const plan = await storedSwimPlan();
    const swimModule = actions();
    const written = await swimWriter(own(), "user-a", swimModule.actions).write({ proposalId: "proposal-1", plan });
    expect(written).toEqual({ status: "written", swims: 6 });
    expect(swimModule.preview).toHaveBeenCalledTimes(1);
    expect(swimModule.create).toHaveBeenCalledTimes(1);
    const sent = fieldsOf(swimModule.create.mock.calls[0]![0]);
    expect(sent).toMatchObject({ requestId: scheduleRequestId({ kind: "coach-swim", proposalId: "proposal-1" }), previewId: "preview-1", pool: "25m", startDate: "2027-01-18", weeks: "3", timeBudgetMinutes: "45", comfortableDistance: "400" });
    expect(sent).not.toHaveProperty("acceptOverlap");
    // One request id to a proposal: the same proposal is the same request, and another is another.
    await swimWriter(own(), "user-a", swimModule.actions).write({ proposalId: "proposal-1", plan });
    expect(fieldsOf(swimModule.create.mock.calls[1]![0])["requestId"]).toBe(sent["requestId"]);
    await swimWriter(own(), "user-a", swimModule.actions).write({ proposalId: "proposal-2", plan });
    expect(fieldsOf(swimModule.create.mock.calls[2]![0])["requestId"]).not.toBe(sent["requestId"]);
  });

  it("says yes to the module's overlap question only when the preview has overlaps, which they were shown: varying only what is on the same days", async () => {
    const same = [{ date: "2027-01-19", title: "Strength" }];
    const overlapping = await storedSwimPlan({}, { sameDay: same });
    const withOverlap = actions({ sameDay: same });
    expect(await swimWriter(own(), "user-a", withOverlap.actions).write({ proposalId: "p", plan: overlapping })).toMatchObject({ status: "written" });
    expect(fieldsOf(withOverlap.create.mock.calls[0]![0])).toMatchObject({ acceptOverlap: "on" });
    const without = actions();
    expect(await swimWriter(own(), "user-a", without.actions).write({ proposalId: "p", plan: await storedSwimPlan() })).toMatchObject({ status: "written" });
    expect(fieldsOf(without.create.mock.calls[0]![0])).not.toHaveProperty("acceptOverlap");
  });

  it("writes nothing and says the plan changed when the module's plan for the form is no longer the one they were shown, whether it came to other swims or to other things on the same days", async () => {
    const plan = await storedSwimPlan();
    const longer = actions({ preview: async (data) => {
      const form = Object.fromEntries([...data.keys()].map((key) => [key, String(data.get(key))]));
      const previewed = await offlinePreview()({ ...form, timeBudgetMinutes: "60" } as never);
      return previewed.ok ? { preview: { ...previewed.preview, id: "preview-1", overlaps: [] } } : { errorCode: "validation" };
    } });
    expect(await swimWriter(own(), "user-a", longer.actions).write({ proposalId: "p", plan })).toEqual({ status: "changed" });
    expect(longer.create).not.toHaveBeenCalled();
    const busier = actions({ sameDay: [{ date: "2027-01-19", title: "Strength" }] });
    expect(await swimWriter(own(), "user-a", busier.actions).write({ proposalId: "p", plan })).toEqual({ status: "changed" });
    expect(busier.create).not.toHaveBeenCalled();
  });

  it("finds a plan already written from this proposal and does not write it again, as when the answer to the first accept was lost; another plan in its place is a change", async () => {
    const plan = await storedSwimPlan();
    const swimModule = actions();
    // The weekdays are the same set whatever their order.
    expect(await swimWriter(own([activePlan()]), "user-a", swimModule.actions).write({ proposalId: "p", plan })).toEqual({ status: "exists", swims: 6 });
    for (const other of [{ startDate: "2027-01-25" }, { weeks: 4 }, { weekdays: [1, 4] }, { minutes: 60 }]) {
      expect(await swimWriter(own([activePlan(other)]), "user-a", swimModule.actions).write({ proposalId: "p", plan }), JSON.stringify(other)).toEqual({ status: "changed" });
    }
    expect(swimModule.preview).not.toHaveBeenCalled();
    expect(swimModule.create).not.toHaveBeenCalled();
  });

  it("replaces the plan that is over and was never finished, with the module's own replacing: its id is in the form, the replacement is accepted with the plan they accepted, and that plan is not mistaken for one already written", async () => {
    const OLD = "00000000-0000-4000-8000-0000000000a1";
    const plan = await storedSwimPlan({}, { replaces: { id: OLD, endedOn: "2027-01-16" } });
    const overOnly = actions();
    const written = await swimWriter(own([{ ...activePlan({ startDate: "2027-01-04", weeks: 2 }), id: OLD, ends_on: "2027-01-16" }]), "user-a", overOnly.actions).write({ proposalId: "p", plan });
    expect(written).toEqual({ status: "written", swims: 6 });
    expect(fieldsOf(overOnly.preview.mock.calls[0]![0])).toMatchObject({ replacePlanId: OLD });
    expect(fieldsOf(overOnly.create.mock.calls[0]![0])).toMatchObject({ replacePlanId: OLD, acceptReplacement: "on" });
    // The plan to replace is the one they were shown: one that was paused, finished or taken up again with other dates since is the athlete's, and is not replaced.
    for (const rows of [[], [{ ...activePlan({ startDate: "2027-01-04", weeks: 2 }), id: OLD, ends_on: "2027-02-20" }]]) {
      const moved = actions();
      expect(await swimWriter(own(rows), "user-a", moved.actions).write({ proposalId: "p", plan })).toEqual({ status: "changed" });
      expect(moved.preview).not.toHaveBeenCalled();
      expect(moved.create).not.toHaveBeenCalled();
    }
    // Varying only the plan to replace: a plan that does not replace one asks for no replacing, and the plan that is there is the one written already.
    const plain = actions();
    expect(await swimWriter(own(), "user-a", plain.actions).write({ proposalId: "p", plan: await storedSwimPlan() })).toMatchObject({ status: "written" });
    expect(fieldsOf(plain.create.mock.calls[0]![0])).not.toHaveProperty("acceptReplacement");
    expect(fieldsOf(plain.create.mock.calls[0]![0])).not.toHaveProperty("replacePlanId");
    // A lost answer: the old plan is replaced and the new one is there with the same schedule.
    const retried = actions();
    expect(await swimWriter(own([activePlan()]), "user-a", retried.actions).write({ proposalId: "p", plan })).toEqual({ status: "exists", swims: 6 });
    expect(retried.create).not.toHaveBeenCalled();
    // Another active plan that is not the one to replace is the athlete's, and the plan is not written over it.
    const other = actions();
    expect(await swimWriter(own([{ ...activePlan({ startDate: "2027-01-25" }), id: "someone-elses-plan" }]), "user-a", other.actions).write({ proposalId: "p", plan })).toEqual({ status: "changed" });
    expect(other.create).not.toHaveBeenCalled();
  });

  it("is a change when the module says the plan it was to replace is not there to replace any more, even when it was there when the plan was read, and is no failure", async () => {
    const OLD = "00000000-0000-4000-8000-0000000000a1";
    const plan = await storedSwimPlan({}, { replaces: { id: OLD, endedOn: "2027-01-16" } });
    const rows = [{ ...activePlan({ startDate: "2027-01-04", weeks: 2 }), id: OLD, ends_on: "2027-01-16" }];
    const gone = actions({ preview: async () => ({ error: "This swimming plan is no longer available to replace.", errorCode: "transient" }) });
    expect(await swimWriter(own(rows), "user-a", gone.actions).write({ proposalId: "p", plan })).toEqual({ status: "changed" });
    expect(gone.create).not.toHaveBeenCalled();
    const failing = actions({ preview: async () => ({ error: "Something else.", errorCode: "transient" }) });
    expect(await swimWriter(own(rows), "user-a", failing.actions).write({ proposalId: "p", plan })).toEqual({ status: "failed" });
  });

  it("says swimming is off when the module is not available, from its answer or from its refusal", async () => {
    const plan = await storedSwimPlan();
    const answered = actions({ preview: async () => ({ error: "Pool swimming is not available." }) });
    expect(await swimWriter(own(), "user-a", answered.actions).write({ proposalId: "p", plan })).toEqual({ status: "off" });
    expect(answered.create).not.toHaveBeenCalled();
  });

  it("is a failure, and not a write, when the module cannot be read or does not save: nothing is said to be written", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const plan = await storedSwimPlan();
    const storing = actions({ create: async () => ({ error: "Could not save.", errorCode: "storage" }) });
    expect(await swimWriter(own(), "user-a", storing.actions).write({ proposalId: "p", plan })).toEqual({ status: "failed" });
    expect(await swimWriter(own(new Error("down")), "user-a", actions().actions).write({ proposalId: "p", plan })).toEqual({ status: "failed" });
    const throwing = actions({ preview: async () => { throw new Error("boom"); } });
    expect(await swimWriter(own(), "user-a", throwing.actions).write({ proposalId: "p", plan })).toEqual({ status: "failed" });
    const unknown = actions({ preview: async () => ({ error: "Something else." }) });
    expect(await swimWriter(own(), "user-a", unknown.actions).write({ proposalId: "p", plan })).toEqual({ status: "failed" });
    expect(logged).toHaveBeenCalledWith(expect.stringContaining("coach_swim_write_failed"));
  });

  it("is a change, and not a failure, when the module refuses the plan as a form it cannot write", async () => {
    const plan = await storedSwimPlan();
    for (const refused of [{ errorCode: "validation", error: "no" }, { guidance: "Start with shorter swims." }]) {
      const swimModule = actions({ preview: async () => refused });
      expect(await swimWriter(own(), "user-a", swimModule.actions).write({ proposalId: "p", plan }), JSON.stringify(refused)).toEqual({ status: "changed" });
    }
    const saving = actions({ create: async () => ({ error: "no", errorCode: "validation" }) });
    expect(await swimWriter(own(), "user-a", saving.actions).write({ proposalId: "p", plan })).toEqual({ status: "changed" });
  });
});

describe("the swimming module's preview as the request reads it", () => {
  const form = async () => (await storedSwimPlan() as StoredSwimPlan).form;
  const read = async (answer: Awaited<ReturnType<SwimActions["preview"]>> | Error) => {
    const preview = swimPreviewer({ preview: async () => { if (answer instanceof Error) throw answer; return answer; } });
    return preview(await form());
  };

  it("is the plan it would write, or why it would not: guidance, off, a form it refuses, or a failure", async () => {
    const swimModule = actions();
    const ok = await swimPreviewer(swimModule.actions)(await form());
    expect(ok).toMatchObject({ ok: true, preview: { weeks: expect.any(Array) } });
    expect(fieldsOf(swimModule.preview.mock.calls[0]![0])).toEqual(fieldsOf(formDataOf(await form())));
    expect(await read({ guidance: "Start with shorter swims." })).toEqual({ ok: false, reason: "guidance" });
    expect(await read({ error: "Pool swimming is not available." })).toEqual({ ok: false, reason: "off" });
    expect(await read(new Error("Pool swimming is not available."))).toEqual({ ok: false, reason: "off" });
    expect(await read({ error: "no", errorCode: "validation" })).toEqual({ ok: false, reason: "invalid" });
    expect(await read({ error: "no" })).toEqual({ ok: false, reason: "failed" });
    expect(await read(new Error("boom"))).toEqual({ ok: false, reason: "failed" });
  });
});
