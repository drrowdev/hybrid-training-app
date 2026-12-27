import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeClient } from "./fake-client";
import { scheduleInputHash, scheduleRequestId } from "../schedule/storage";
import type { StoredSwimPlan } from "./reply-store";
import { formDataOf, previewDigestOf, storedPreviewOf } from "./swim-choice";
import { offlinePreview } from "./swim-offline";
import { COACH_SWIM_WRITER } from "./swim-block";
import { fixtureCourse, jsonbReordered, storedSwimPlan } from "./swim-proposal-fixtures";
import { courseSwimActions, replacementScope, swimPreviewer, swimWriter, type CourseActions, type SwimActions } from "./swim-writer";

afterEach(() => vi.restoreAllMocks());

type ActivePlan = { id: string; status: string; definition: { generatorVersion: string; schedule: { startDate: string; weeks: number; weekdays: number[] } } };
const activePlan = (over: Partial<{ startDate: string; weeks: number; weekdays: number[]; generatorVersion: string }> = {}): ActivePlan => ({
  id: "plan-1", status: "active", definition: { generatorVersion: over.generatorVersion ?? COACH_SWIM_WRITER, schedule: { startDate: over.startDate ?? "2027-01-18", weeks: over.weeks ?? 3, weekdays: over.weekdays ?? [5, 2] } },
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
  it("DC-SW5/SW7: replay requires the same reviewed elapsed times even on a recurring course", async () => {
    const plan = await storedSwimPlan();
    const source = fixtureCourse();
    const timed = (minutes: number) => JSON.stringify({ ...source, weeks: source.weeks.map((week) => ({
      workouts: week.workouts.map((workout) => ({ ...workout, elapsed: { minutes, basis: "coach" } })),
    })) });
    plan.form.courseFile = timed(35);
    const preview = await offlinePreview()(plan.form);
    if (!preview.ok) throw new Error("Course not previewed");
    plan.preview = storedPreviewOf(preview.preview);
    plan.digest = previewDigestOf(plan.preview);
    const swimModule = actions();
    const replay = (courseHash?: string) => {
      const row = activePlan();
      const active = { ...row, definition: { ...row.definition, schedule: { ...row.definition.schedule, courseHash } } };
      return swimWriter(own([active]), "user-a", swimModule.actions).write({ proposalId: "p", plan });
    };
    expect(await replay(scheduleInputHash(timed(35)))).toMatchObject({ status: "exists" });
    expect(await replay(scheduleInputHash(timed(30)))).toEqual({ status: "changed" });
    expect(await replay()).toEqual({ status: "changed" });
    plan.form.courseFile = timed(30);
    expect(await swimWriter(own(), "user-a", swimModule.actions).write({ proposalId: "p", plan })).toEqual({ status: "changed" });
    expect(swimModule.create).not.toHaveBeenCalled();
  });
  it("accepts an unchanged preview after JSONB reordered its object keys", async () => {
    const plan = await storedSwimPlan({}, { sameDay: [{ date: "2027-01-19", title: "Strength" }] });
    const reordered = { ...plan, preview: jsonbReordered(plan.preview) as StoredSwimPlan["preview"] };
    const swimModule = actions({ sameDay: [{ date: "2027-01-19", title: "Strength" }] });
    expect(await swimWriter(own(), "user-a", swimModule.actions).write({ proposalId: "p", plan: reordered })).toEqual({ status: "written", swims: 6 });
    expect(swimModule.create).toHaveBeenCalledOnce();
  });

  it("previews again and saves with the module's own action, with the preview it was just given and a request id that belongs to the proposal", async () => {
    const plan = await storedSwimPlan();
    const swimModule = actions();
    const written = await swimWriter(own(), "user-a", swimModule.actions).write({ proposalId: "proposal-1", plan });
    expect(written).toEqual({ status: "written", swims: 6 });
    expect(swimModule.preview).toHaveBeenCalledTimes(1);
    expect(swimModule.create).toHaveBeenCalledTimes(1);
    const sent = fieldsOf(swimModule.create.mock.calls[0]![0]);
    expect(sent).toMatchObject({ requestId: scheduleRequestId({ kind: "coach-swim", proposalId: "proposal-1" }), previewId: "preview-1", pool: "25m", startDate: "2027-01-18", weeks: "3", courseFile: expect.stringContaining("Easy technique with drills"), comfortableDistance: "400" });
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
      const previewed = await offlinePreview()({ ...form, courseFile: JSON.stringify(fixtureCourse(2)) } as never);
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
    for (const other of [{ startDate: "2027-01-25" }, { weeks: 4 }, { weekdays: [1, 4] }, { generatorVersion: "swim-gen-1" }]) {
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

  it("DC-SW5: an edit since the replacement preview protects the current workouts even when the end date is unchanged", async () => {
    const replaces = { id: "old-plan", endedOn: "2027-01-31", poolM: 25 };
    const plan = await storedSwimPlan({}, { replaces });
    plan.form.replacePlanRevision = "4";
    const swimModule = actions();
    const writer = swimWriter(own([{ ...activePlan(), id: replaces.id, revision: 5, ends_on: replaces.endedOn }]), "user-a", swimModule.actions);
    expect(await writer.write({ proposalId: "p", plan })).toEqual({ status: "changed" });
    expect(swimModule.create).not.toHaveBeenCalled();
  });

  it.each(["past result", "future move", "future edit", "started", "new booking before the replacement"])("DC-SW5: rechecks the remaining visits after a %s", async (change) => {
    const replaces = { id: "old-plan", endedOn: "2027-01-31", poolM: 25 };
    const plan = await storedSwimPlan({}, { replaces });
    const old = { ...activePlan({ startDate: "2027-01-04" }), user_id: "user-a", id: replaces.id, revision: 6, ends_on: replaces.endedOn };
    const future = { user_id: "user-a", id: "next", plan_id: replaces.id, scheduled_date: "2027-01-19",
      revision: 1, status: "scheduled", slot: "single", session_id: null };
    const past = { ...future, id: "prior", scheduled_date: "2027-01-15" };
    plan.form.replacePlanRevision = "4";
    plan.form.replaceScope = replacementScope(old.definition, [past, future], old.id, plan.start)!;
    const { client } = fakeClient({ swim_plans: [old], swim_workouts: [
      { ...past, status: "completed", revision: 3, session_id: "done" },
      ...(change === "new booking before the replacement" ? [{ ...future, id: "extra", scheduled_date: "2027-01-17" }] : []),
      { ...future, ...(change === "future move" && { scheduled_date: "2027-01-20" }),
        ...(change === "future edit" && { revision: 2 }), ...(change === "started" && { status: "started", session_id: "open" }) },
    ] });
    const swimModule = actions();
    const outcome = await swimWriter(client, "user-a", swimModule.actions, () => "2027-01-17").write({ proposalId: "p", plan });
    const ok = change === "past result";
    expect(outcome.status).toBe(ok ? "written" : "changed");
    expect(swimModule.create).toHaveBeenCalledTimes(ok ? 1 : 0);
    if (ok) for (const action of [swimModule.preview, swimModule.create]) {
      expect(action.mock.calls[0]![0].get("replacePlanRevision")).toBe("6");
    }
    expect(plan.form.replacePlanRevision).toBe("4");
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

  describe("what the plan was written from that they said", () => {
    const kept = (profile: unknown = null) => fakeClient({ swim_plans: [], profiles: [{ id: "user-a", swim_profile: profile }] });
    const profileOf = (fake: ReturnType<typeof kept>) => fake.tables["profiles"]![0]!["swim_profile"];

    it("is kept in their profile on the day the plan was accepted, so that the next plan and Settings have it: the facts that rest on their words, and not the pool", async () => {
      const fake = kept();
      expect(await swimWriter(fake.client, "user-a", actions().actions, () => "2027-01-17").write({ proposalId: "p", plan: await storedSwimPlan() })).toEqual({ status: "written", swims: 6 });
      expect(profileOf(fake)).toEqual({
        version: 1, strokes: { value: ["freestyle", "backstroke"], on: "2027-01-17" }, equipment: { value: ["pull_buoy", "fins"], on: "2027-01-17" },
        experience: { value: "regular", on: "2027-01-17" }, comfortableMetres: { value: 400, on: "2027-01-17" },
      });
    });

    it("leaves what the profile holds as it is, and does not fail the plan when it cannot be written: varying only the plan's facts being theirs words", async () => {
      const held = { version: 1, strokes: { value: ["freestyle", "backstroke"], on: "2027-01-02" } };
      const fake = kept(held);
      const plan = await storedSwimPlan();
      const fromProfile = { ...plan, setup: plan.setup.map((fact) => ({ ...fact, basis: "profile" as const })) };
      expect(await swimWriter(fake.client, "user-a", actions().actions, () => "2027-01-17").write({ proposalId: "p", plan: fromProfile })).toMatchObject({ status: "written" });
      expect(profileOf(fake)).toEqual(held);
      fake.failing.add("profiles");
      expect(await swimWriter(fake.client, "user-a", actions().actions, () => "2027-01-17").write({ proposalId: "q", plan })).toEqual({ status: "written", swims: 6 });
      fake.failing.delete("profiles");
      expect(profileOf(fake)).toEqual(held);
    });
  });
});

describe("taking an accepted swimming plan back with the swimming module's own archive", () => {
  const withRevision = (over: Parameters<typeof activePlan>[0] = {}) => ({ ...activePlan(over), revision: 7 });
  /** The athlete's own client, answering the read of their active plans and the read of a started swim in the plan, and noting what each read was filtered by. */
  const client = (plans: unknown[] | Error, begun: unknown[] | Error = [], filters: string[] = []): SupabaseClient => {
    const answer = (rows: unknown[] | Error) => (rows instanceof Error ? { data: null, error: { message: "boom" } } : { data: rows, error: null });
    const workouts = { eq: (column: string, value: unknown) => { filters.push(`swim_workouts.${column}=${String(value)}`); return { eq: (next: string, other: unknown) => { filters.push(`swim_workouts.${next}=${String(other)}`); return { neq: (not: string, unwanted: unknown) => { filters.push(`swim_workouts.${not}!=${String(unwanted)}`); return { limit: async () => answer(begun) }; } }; } }; } };
    const planRows = { eq: (column: string, value: unknown) => { filters.push(`swim_plans.${column}=${String(value)}`); return { eq: async (next: string, other: unknown) => { filters.push(`swim_plans.${next}=${String(other)}`); return answer(plans); } }; } };
    return { from: (table: string) => ({ select: () => (table === "swim_workouts" ? workouts : planRows) }) } as unknown as SupabaseClient;
  };
  const archive = (over: Awaited<ReturnType<NonNullable<SwimActions["archive"]>>> = { ok: true }) => vi.fn<NonNullable<SwimActions["archive"]>>(async () => over);
  const swimming = (archived: ReturnType<typeof archive>): SwimActions => ({ ...actions().actions, archive: archived });

  it("archives the plan that was written from the proposal, with the revision it has, and says it was removed", async () => {
    const plan = await storedSwimPlan();
    const archived = archive();
    const filters: string[] = [];
    expect(await swimWriter(client([withRevision()], [], filters), "user-a", swimming(archived)).remove({ plan })).toEqual({ status: "removed" });
    expect(archived).toHaveBeenCalledWith("plan-1", 7);
    // Only the athlete's own active plans are read, and only the swims of the plan found that were started.
    expect(filters).toEqual(["swim_plans.user_id=user-a", "swim_plans.status=active", "swim_workouts.user_id=user-a", "swim_workouts.plan_id=plan-1", "swim_workouts.status!=scheduled"]);
  });

  it("archives no plan that is not the one written: another plan in its place, or none, is not theirs to take back with this", async () => {
    const plan = await storedSwimPlan();
    const archived = archive();
    expect(await swimWriter(client([withRevision({ weeks: 6 })]), "user-a", swimming(archived)).remove({ plan })).toEqual({ status: "nothing" });
    expect(await swimWriter(client([withRevision({ generatorVersion: "swim-gen-1" })]), "user-a", swimming(archived)).remove({ plan })).toEqual({ status: "nothing" });
    expect(await swimWriter(client([]), "user-a", swimming(archived)).remove({ plan })).toEqual({ status: "nothing" });
    expect(await swimWriter(client([activePlan()]), "user-a", swimming(archived)).remove({ plan })).toEqual({ status: "nothing" });
    expect(archived).not.toHaveBeenCalled();
  });

  it("finds the plan among others that are active, whatever order its weekdays are kept in", async () => {
    const plan = await storedSwimPlan();
    const archived = archive();
    const other = { ...withRevision({ weeks: 8 }), id: "plan-0" };
    const mine = { ...withRevision({ weekdays: [2, 5] }), id: "plan-2", revision: 3 };
    expect(await swimWriter(client([other, mine]), "user-a", swimming(archived)).remove({ plan })).toEqual({ status: "removed" });
    expect(archived).toHaveBeenCalledWith("plan-2", 3);
  });

  it("leaves the plan, and says it has changed, once a swim of it has been started, recorded or skipped: that is the athlete's now", async () => {
    const plan = await storedSwimPlan();
    const archived = archive();
    expect(await swimWriter(client([withRevision()], [{ id: "w1" }]), "user-a", swimming(archived)).remove({ plan })).toEqual({ status: "changed" });
    expect(archived).not.toHaveBeenCalled();
  });

  it("says it is off where the module's archive is not given or says swimming is not available, and changed when the module says the plan can no longer be archived", async () => {
    const plan = await storedSwimPlan();
    expect(await swimWriter(client([withRevision()]), "user-a", actions().actions).remove({ plan })).toEqual({ status: "off" });
    expect(await swimWriter(client([withRevision()]), "user-a", swimming(archive({ error: "Pool swimming is not available." }))).remove({ plan })).toEqual({ status: "off" });
    expect(await swimWriter(client([withRevision()]), "user-a", swimming(archive({ error: "The plan changed.", errorCode: "validation" }))).remove({ plan })).toEqual({ status: "changed" });
  });

  it("is a failure, and not a removal, when the plans or the swims cannot be read, the module does not archive, or it throws", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const plan = await storedSwimPlan();
    expect(await swimWriter(client(new Error("down")), "user-a", swimming(archive())).remove({ plan })).toEqual({ status: "failed" });
    expect(await swimWriter(client([withRevision()], new Error("down")), "user-a", swimming(archive())).remove({ plan })).toEqual({ status: "failed" });
    expect(await swimWriter(client([withRevision()]), "user-a", swimming(archive({ ok: false }))).remove({ plan })).toEqual({ status: "failed" });
    expect(await swimWriter(client([withRevision()]), "user-a", swimming(archive({ error: "Could not save.", errorCode: "storage" }))).remove({ plan })).toEqual({ status: "failed" });
    const throwing: SwimActions = { ...actions().actions, archive: async () => { throw new Error("boom"); } };
    expect(await swimWriter(client([withRevision()]), "user-a", throwing).remove({ plan })).toEqual({ status: "failed" });
    expect(logged).toHaveBeenCalledWith(expect.stringContaining("coach_swim_remove_failed"));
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
    expect(await read({ error: "Plan imports are unavailable.", errorCode: "validation" })).toEqual({ ok: false, reason: "off" });
    expect(await read(new Error("Pool swimming is not available."))).toEqual({ ok: false, reason: "off" });
    expect(await read({ error: "no", errorCode: "validation" })).toEqual({ ok: false, reason: "invalid" });
    expect(await read({ error: "no" })).toEqual({ ok: false, reason: "failed" });
    expect(await read(new Error("boom"))).toEqual({ ok: false, reason: "failed" });
  });
});

describe("the swimming module's course actions as the coach's swims are previewed and written", () => {
  const course = async () => (await storedSwimPlan()).form;
  const preview = { id: "preview-9", title: "Swim block", totals: [], strengthDays: [], replaces: null, scheduleRevision: 1, plan: { course: "25 m", workoutCount: 1, weeks: [] }, overlaps: [{ date: "2027-01-19", title: "Strength" }] };

  it("reads the module's preview of the course as the plan it would write, with what is on the same days, and its id", async () => {
    const previewCourse = vi.fn(async () => ({ ok: true, preview }));
    const read = await swimPreviewer(courseSwimActions({ preview: previewCourse as never, import: async () => ({ ok: true }) }))(await course());
    expect(read).toEqual({ ok: true, preview: { id: "preview-9", course: "25 m", weeks: [], overlaps: [{ date: "2027-01-19", title: "Strength" }] } });
    const unavailable = swimPreviewer(courseSwimActions({ preview: async () => ({ ok: false, error: "Plan imports are unavailable.", errorCode: "validation" }), import: async () => ({ ok: true }) }));
    expect(await unavailable(await course())).toEqual({ ok: false, reason: "off" });
  });

  it("imports the course with the preview the athlete was shown, which they have reviewed, and the module's own plan, and says when it is the plan that is there", async () => {
    const same = [{ date: "2027-01-19", title: "Strength" }];
    const imported = vi.fn<CourseActions["import"]>(async () => ({ ok: true, planId: "plan-new" }));
    const swimModule = courseSwimActions({
      preview: (async (data: FormData) => {
        const previewed = await offlinePreview(same)(Object.fromEntries([...data.keys()].map((key) => [key, data.getAll(key).length > 1 ? (data.getAll(key) as string[]) : String(data.get(key))])) as never);
        return previewed.ok ? { ok: true, preview: { id: "preview-9", plan: previewed.preview, overlaps: previewed.preview.overlaps } } : { ok: false, errorCode: "validation", error: "no" };
      }) as never,
      import: imported,
    });
    const plan = await storedSwimPlan({}, { sameDay: same });
    expect(await swimWriter(own(), "user-a", swimModule).write({ proposalId: "p", plan })).toMatchObject({ status: "written" });
    expect(imported).toHaveBeenCalledTimes(1);
    const [form, expected] = imported.mock.calls[0]!;
    expect(expected).toBe("preview-9");
    expect(fieldsOf(form)).toMatchObject({ reviewed: "on", requestId: scheduleRequestId({ kind: "coach-swim", proposalId: "p" }), acceptOverlap: "on", courseFile: expect.stringContaining("Easy technique with drills") });
    // The plan the coach wrote is found by its writer: a plan of another writer on the same days is not the one that was written.
    expect(await swimWriter(own([activePlan()]), "user-a", swimModule).write({ proposalId: "p", plan })).toEqual({ status: "exists", swims: 6 });
    expect(await swimWriter(own([activePlan({ generatorVersion: "swim-gen-1" })]), "user-a", swimModule).write({ proposalId: "p", plan })).toEqual({ status: "changed" });
  });
});
