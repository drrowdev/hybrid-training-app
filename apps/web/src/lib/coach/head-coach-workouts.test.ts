import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { start, days, linkedWorkout, type Session } from "../../../../coach/src/training";
import { fakeClient } from "./fake-client";
import { approvedSessions, handleJournal, JournalConflict, journalStore, plannerOf, selectPlanner, snapshot, withLegacy } from "./head-coach-journal";
import { liveRecord } from "./head-coach-live";
import { headPrescription } from "./head-coach-prescription";
import { readHeadCoachRecord } from "./head-coach-record";
import { headWorkouts, startHeadWorkout, WorkoutUnavailable } from "./head-coach-workouts";
import { projectSchedule } from "../today/workouts";

const user = randomUUID(), movement = randomUUID(), id = randomUUID();
const now = new Date("2027-01-03T22:15:00Z");
const today = "2027-01-04";
const item: Session = {
  id, day: "Mon", sport: "strength", minutes: 45, title: "Upper body", purpose: "Controlled pressing",
  steps: ["Warm up", "Press", "Rows at two reps in reserve"], stepMinutes: [5, 25, 15],
  lifts: [{ exercise: "Bench press", setsMin: 3, setsMax: 5, repsMin: 3, repsMax: 5, maxKg: 97, percent: 75, kg: 72.5 }],
};
const plan = { phases: [{ through: "2027-03-15", focus: "Build", rationale: "Base" }], block: "Build", reassess: "Sunday", sessions: [item] };
const intake = { restrictions: { provenance: "reported", none: true, reportedOn: "2026-12-30" } };
function setup() {
  const { client, tables } = fakeClient({
    head_coach_journals: [], coach_state: [{ user_id: user, intake, shared: true }],
    profiles: [{ id: user, timezone: "Europe/Helsinki" }],
    training_maxes: [{ user_id: user, movement_id: movement, one_rm_kg: 97 }],
    movements: [{ id: movement, slug: "bench-press-flat", display_name: "Bench press", is_compound: true }],
    sessions: [], planned_sessions: [], set_logs: [], cardio_logs: [], limitations: [], priority_events: [],
    swim_plans: [], swim_workouts: [], garmin_activities: [],
  });
  const store = journalStore(client, () => client, user);
  const begin = () => startHeadWorkout(client, store, user, id, now);
  const record = async () => liveRecord((await readHeadCoachRecord(client, user, intake, now)).athlete, user, true);
  const approve = async () => {
    const row = await selectPlanner(store, null, "head", "2026-12-30");
    return store.replace(row.version, { ...row.definition, state: { ...row.definition.state, accepted: plan } });
  };
  return { store, client, tables, record, begin, approve };
}

describe("planner selection and native training", () => {
  it("DC-D5, DC-K4: a new independent booking prevents a start but not a validated resume", async () => {
    const { begin, approve, tables } = setup();
    await approve();
    const parent = randomUUID(), work = randomUUID();
    tables.training_blocks = [{ user_id: user, id: parent, program_id: "independent", program_kind: "hybrid",
      status: "active", deleted_at: null }];
    tables.planned_sessions = [{ user_id: user, id: work, block_id: parent, role: "strength", completed_session_id: null,
      skipped_at: null, slot: "single", prescription: { items: [{ movementId: movement, kind: "main", sets: 3 }] } }];
    tables.prescription_modifications = [];
    const booking = { id: work, source: "primary", programId: parent, date: today, state: "scheduled", title: "Private" };
    tables.training_schedule = [booking];
    await expect(begin()).rejects.toMatchObject({ code: "booking" });
    expect(tables.sessions).toHaveLength(0);
    tables.training_schedule = [];
    expect(await begin()).toBe(id);
    tables.training_schedule = [booking];
    expect(await begin()).toBe(id);
    expect(tables.sessions).toHaveLength(1);
    tables.limitations!.push({ user_id: user, region: "knee", severity: "moderate", resolved_at: null });
    await expect(begin()).rejects.toMatchObject({ code: "limited" });
    tables.limitations = [];
    const rx = tables.sessions![0]!.prescription as ReturnType<typeof headPrescription>;
    tables.sessions![0]!.prescription = { ...rx, meta: { ...rx.meta,
      headCoach: { ...rx.meta.headCoach, item: { ...rx.meta.headCoach.item, minutes: item.minutes + 1 } } } };
    await expect(begin()).rejects.toThrow(JournalConflict);
    expect(tables.sessions).toHaveLength(1);
  });

  it("DC-K4: defaults to S×C, excludes a switch during work, then refuses inactive or stale writes", async () => {
    const { store, tables } = setup();
    expect(plannerOf(await store.read())).toBe("sxc");
    await withLegacy(store, async () => {
      const busy = (await store.read())!;
      await expect(selectPlanner(store, busy.version, "head", today)).rejects.toThrow(JournalConflict);
    });
    const before = (await store.read())!;
    const on = await selectPlanner(store, before.version, "head", today);
    const run = vi.fn();
    expect(await withLegacy(store, run)).toBeNull();
    expect(run).not.toHaveBeenCalled();
    await expect(store.replace(before.version, before.definition)).rejects.toThrow(JournalConflict);
    const off = await selectPlanner(store, on.version, "sxc", today);
    expect(plannerOf(off)).toBe("sxc");
    await expect(store.replace(on.version, on.definition)).rejects.toThrow(JournalConflict);
    expect(tables.coach_state).toEqual([{ user_id: user, shared: true, intake }]);
  });

  it("retires an unstarted trial without losing its history or the athlete’s choices", async () => {
    const { store } = setup();
    const state = start({ asOf: "2026-12-23" });
    state.available = ["Sat"];
    state.regularDays = [...days];
    state.reminders = ["Keep Tuesdays short"];
    state.delegated = ["run"];
    state.messages.push({ role: "coach", text: "Prior advice" });
    state.pending = plan;
    const prior = await store.replace(null, { state, asOf: state.week, basis: "trial", training: "old" });
    const on = await selectPlanner(store, prior.version, "head", "2026-12-30");
    expect(on.definition.prior).toEqual(state);
    expect(on.definition.state).toMatchObject({ week: today, available: days, reminders: state.reminders,
      delegated: ["run"], pending: null, accepted: null, messages: [], decisions: [] });
  });

  it("keeps both approvals after accepting early, leaves booked swimming alone and never projects a draft", async () => {
    const { store, client, approve } = setup();
    const saved = await approve();
    const next = { ...plan, sessions: [{ ...item, id: randomUUID() }] };
    const state = { ...saved.definition.state, week: "2027-01-11", accepted: next, archive: [{ week: today, plan, results: [] }],
      pending: { ...plan, sessions: [{ ...item, id: randomUUID(), day: "Fri" as const }] } };
    await store.replace(saved.version, { ...saved.definition, state });
    const projected = await headWorkouts(client, user, today);
    expect(projected.map(w => w.date)).toEqual([today, "2027-01-11"]);
    const entries = projectSchedule([
      { id: "pool", source: "swim", state: "scheduled", date: today, title: "Pool", programId: "pool" },
      { id: "old", source: "primary", state: "scheduled", date: today, title: "Old", programId: "legacy" },
      { id: "done", source: "primary", state: "completed", date: today, title: "Done", programId: "legacy" },
      { id: "other", source: "primary", state: "scheduled", date: today, title: "Other", programId: "independent" },
      { id, source: "session", state: "started", date: today, title: item.title, programId: null },
    ], new Set(["legacy"]), [...projected, { ...projected[0]!, id: "superseded", headCoach: { ...item, sport: "swim" } }]);
    expect(entries.map(e => e.id)).toEqual(["pool", "done", "other", ...approvedSessions(state).map(s => s.id)]);
  });

  it("DC-K4: starts once on the local day, resumes, and links only the actual logged result on free sync", async () => {
    const { store, begin, approve, record, tables, client } = setup();
    await approve();
    expect(await begin()).toBe(id);
    expect(await begin()).toBe(id);
    expect(tables.planned_sessions).toEqual([]);
    expect(tables.sessions).toHaveLength(1);
    const log = tables.sessions![0]!;
    const sets = (log.prescription as ReturnType<typeof headPrescription>).items;
    expect(sets.map(s => [s.movementId, s.targetWeightKg, s.optional ?? false])).toEqual(
      [false, false, false, true, true].map(optional => [movement, 72.5, optional]));
    expect(sets[0]).toMatchObject({ setRange: { min: 3, max: 5 }, repRange: { min: 3, max: 5 }, isAmrap: false });
    expect((await record()).athlete.history).toHaveLength(0);
    Object.assign(log, { completed_at: now.toISOString(), duration_min: 33 });
    tables.set_logs!.push({ session_id: id, movement_id: movement, movement: tables.movements![0], reps: 4, weight_kg: 70, set_kind: "main" });
    await expect(begin()).rejects.toThrow(JournalConflict);
    const data = await record();
    const view = snapshot(data, await store.read(), Date.now());
    const model = vi.fn();
    await handleJournal(store, data, { version: view.version, revision: view.revision, command: { kind: "sync" } }, model, Date.now());
    expect(model).not.toHaveBeenCalled();
    const saved = (await store.read())!;
    expect(linkedWorkout(data.athlete, saved.definition.state, today, item)).toMatchObject({ minutes: 33, sets: [{ reps: 4, kg: 70 }] });
    expect(await headWorkouts(client, user, today)).toMatchObject([{ done: true, href: `/app/sessions/${id}` }]);
  });

  it("DC-K4: a short standalone log of the same sport doesn't stop the approved workout; a covering one does", async () => {
    const { approve, begin, tables } = setup();
    await approve();
    const extra = (minutes: number) => ({ id: randomUUID(), user_id: user, title: "Extra", deleted_at: null, prescription: {},
      performed_at: "2027-01-03T22:05:00Z", completed_at: now.toISOString(), duration_min: minutes });
    const set = (session: string) => ({ session_id: session, movement_id: movement, movement: tables.movements![0],
      reps: 5, weight_kg: 40, set_kind: "main" });
    const covering = extra(40);
    tables.sessions!.push(covering);
    tables.set_logs!.push(set(covering.id));
    await expect(begin()).rejects.toMatchObject({ code: "recorded" });
    const short = extra(8);
    tables.sessions!.splice(0, 1, short);
    tables.set_logs!.splice(0, 1, set(short.id));
    expect(await begin()).toBe(id);
    expect(tables.sessions).toHaveLength(2);
  });

  it("DC-D5: refuses limited, skipped, linked and inactive work before inserting", async () => {
    const { approve, begin, store, tables } = setup();
    const saved = await approve();
    tables.limitations!.push({ user_id: user, region: "knee", severity: "moderate", resolved_at: null });
    await expect(begin()).rejects.toThrow(WorkoutUnavailable);
    tables.limitations = [];
    let version = saved.version;
    for (const patch of [{ skips: [{ sessionId: id, reason: "Away" }] }, { links: [{ sessionId: id, refs: ["confirmed"] }] }]) {
      version = (await store.replace(version, { ...saved.definition, state: { ...saved.definition.state, ...patch } })).version;
      await expect(begin()).rejects.toThrow(JournalConflict);
    }
    await selectPlanner(store, version, "sxc", today);
    await expect(begin()).rejects.toThrow(JournalConflict);
    expect(tables.sessions).toEqual([]);
  });

  it.each(["bike", "run", "hyrox", "swim"] as const)("preserves the timed %s instructions without guessing exercises", sport => {
    const work = { ...item, sport, lifts: undefined, steps: ["Build", "Intervals with float", "Ease off"] };
    const rx = headPrescription(work, today, []);
    expect(rx.items).toMatchObject([{ movementId: "", durationMin: 45,
      cardioPlan: { segments: work.steps.map((detail, i) => ({ label: `${work.stepMinutes![i]} min`, detail })) } }]);
  });
});
