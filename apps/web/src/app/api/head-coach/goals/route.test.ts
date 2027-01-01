import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { liveSnapshot } from "../../../../../../coach/src/live";
import { committedTime, planningBlocker, start } from "../../../../../../coach/src/training";
import { fakeClient } from "@/lib/coach/fake-client";
import { goalSnapshot, type GoalRow, type GoalSnapshot } from "@/lib/coach/head-coach-goals";
import { journalStore, selectPlanner } from "@/lib/coach/head-coach-journal";
import { externalProgramsFromIntake, runScheduleFromIntake } from "@/lib/coach/intake";
import { limitSnapshot, type LimitRequest } from "@/lib/coach/head-coach-limits";
import { GET as live, POST as send } from "../route";
import { GET as limits, POST as saveLimit } from "../limits/route";
import { GET, POST } from "./route";

const server = vi.hoisted(() => ({ getAuthUser: vi.fn(), createClient: vi.fn(), createAdmin: vi.fn() }));
vi.mock("@/lib/supabase/server", () => server);
const owner = randomUUID();
const origin = "https://example.test";
const url = `${origin}/api/head-coach/goals`;
const limitPath = `${origin}/api/head-coach/limits`;
const loadLimits = async () => limitSnapshot.parse(await (await limits(new Request(limitPath))).json());
const postLimit = (version: string, change: unknown) => saveLimit(new Request(limitPath, {
  method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ version, change }),
}));
const readLive = async () => liveSnapshot.parse(await (await live(new Request(`${origin}/api/head-coach`,
  { headers: { "X-Head-Coach": "2" } }))).json());
const get = () => GET(new Request(url));
const post = (input: unknown, from = origin) => POST(new Request(url, {
  method: "POST", headers: { origin: from, "content-type": "application/json" }, body: JSON.stringify(input),
}));
async function read(response: Promise<Response> = get()) {
  const result = await response;
  expect(result.status).toBe(200);
  expect(result.headers.get("cache-control")).toContain("no-store");
  return goalSnapshot.parse(await result.json());
}
function coach(view: GoalSnapshot, index: number): Extract<GoalRow, { source: "coach" }> {
  const row = view.goals[index];
  if (row?.source !== "coach") throw Error("Expected an editable goal.");
  return row;
}

const today = "2027-01-04";
const reported = { provenance: "reported", reportedOn: "2026-12-21" };
const block = { ...reported, id: "first", name: "Three sports", goal: true, horizon: true, from: "2026-12-28",
  date: "2027-03-07", kind: "triathlon", triDistance: "sprint", swimM: 710, extra: { keep: "PRIVATE" } };
const race = { ...reported, name: "Spring — 5 km", priority: "A", date: "2027-04-11", kind: "run", buildTo: "minimum" };
const ride = { ...reported, id: "third", name: "Tour", date: "2027-05-16", kind: "ride", distanceKm: 73.2,
  target: "Finish — with friends", expectedHours: 3.125 };
const intake = { goals: { events: [block, race, ride], constraints: [{ text: "PRIVATE" }] }, other: { notes: "PRIVATE" } };
const create = { action: "create", fields: { type: "target", name: "Endurance", kind: "swim", date: "2027-06-12" } };
const plan = { phases: [{ through: "2027-05-16", focus: "Build", rationale: "Base" }], block: "Build", reassess: "Sunday",
  sessions: [{ id: randomUUID(), day: "Mon" as const, sport: "run" as const, title: "Park", purpose: "Easy",
    minutes: 30, steps: ["Steady"] }] };

async function setup(events: unknown[] = intake.goals.events) {
  const db = fakeClient({
    coach_state: [{ user_id: owner, shared: true, updated_at: "2027-01-01T01:00:00.000001Z",
      intake: { ...intake, goals: { ...intake.goals, events } }, revision_archive: [{ keep: "PRIVATE" }] }],
    profiles: [{ id: owner, timezone: "Europe/Helsinki", display_name: "PRIVATE" }],
    head_coach_journals: [], priority_events: [], sessions: [], limitations: [], training_maxes: [],
    swim_plans: [], garmin_activities: [],
  });
  const { client, tables } = db;
  server.createClient.mockResolvedValue(client);
  server.createAdmin.mockReturnValue(client);
  const store = journalStore(client, () => client, owner);
  const selected = await selectPlanner(store, null, "head", today);
  async function propose() {
    const state = start({ asOf: today });
    return store.replace(selected.version, { ...selected.definition, state: {
      ...state, accepted: plan, pending: { ...plan, block: "Change" },
      approvedGoals: [{ title: "Earlier goal", date: null, sport: "run" }],
      archive: [{ week: today, plan, results: [] }], draft: { week: state.week, reason: "New plan", available: state.available },
    } });
  }
  return { ...db, store, selected, propose, state: tables.coach_state![0]! };
}

describe("Head Coach goals", () => {
  it("DC-D5, DC-K4: saves and corrects scoped workout minutes through availability while preserving old snapshots", async () => {
    const db = await setup();
    const { tables } = db;
    const id = randomUUID(), parent = randomUUID();
    tables.training_blocks = [{ user_id: owner, id: parent, program_id: "authored", program_kind: "running",
      status: "active", deleted_at: null }];
    tables.planned_sessions = [{ user_id: owner, id, block_id: parent, role: "cardio", completed_session_id: null,
      skipped_at: null, prescription: { items: [{ movementId: "run", kind: "cardio_external" }] } }];
    tables.training_schedule = [{ id, source: "primary", programId: parent, date: "2027-01-05", state: "scheduled", title: "PRIVATE" }];
    tables.prescription_modifications = [];
    const approved = await db.propose();
    tables.coach_state![0]!.intake = { ...tables.coach_state![0]!.intake as object,
      availability: { ...reported, maxWeeklyMinutes: 180 }, restrictions: { ...reported, none: true } };
    const getWorkouts = async () => {
      const response = await limits(new Request(limitPath, { headers: { "X-Head-Coach": "3" } }));
      expect(response.status).toBe(200);
      return limitSnapshot.parse(await response.json());
    };
    expect(await loadLimits()).not.toHaveProperty("workouts");
    let view = await getWorkouts();
    const key = view.workouts![0]!.key;
    expect(view.workouts![0]).toMatchObject({ minutes: null, date: "2027-01-05" });
    expect(JSON.stringify(view)).not.toContain("PRIVATE");
    for (const value of [35, 45, null]) {
      const response = await postLimit(view.version, { action: "bookingTime", key, value });
      expect(response.status).toBe(200);
      expect(await response.json()).not.toHaveProperty("workouts");
      view = await getWorkouts();
      expect(view.workouts![0]!.minutes).toBe(value);
    }
    expect((await db.store.read())!.definition.state.accepted).toEqual(approved.definition.state.accepted);
    expect((await db.store.read())!.definition.state.draft?.stale).toBe(true);
    expect((await postLimit(view.version, { action: "bookingTime", key, value: 1441 })).status).toBe(422);
    tables.training_schedule[0]!.date = "2027-01-06";
    expect((await postLimit(view.version, { action: "bookingTime", key, value: 30 })).status).toBe(409);
    view = await getWorkouts();
    expect(view.workouts![0]!.key).not.toBe(key);
    expect((await postLimit(view.version, { action: "bookingTime", key, value: 30 })).status).toBe(422);
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-01-03T22:15:00Z"));
    vi.stubEnv("HEAD_COACH_ENABLED", "1");
    vi.stubEnv("HEAD_COACH_AZURE_ENABLED", "0");
    vi.stubEnv("GARMIN_PERSONAL_USER_ID", owner);
    server.getAuthUser.mockResolvedValue({ data: { user: { id: owner } } });
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.resetAllMocks(); });

  it("edits only stated fields by identity and uses the same goals on the next strict live read", async () => {
    const { state } = await setup();
    const view = await read();
    expect(view.asOf).toBe(today);
    expect(JSON.stringify(view)).not.toMatch(/PRIVATE|provenance|reportedOn|revision_archive/);
    expect(coach(view, 0).fields).toEqual({ type: "block", name: block.name, kind: "triathlon", date: block.date,
      from: block.from, triDistance: "sprint", swimM: 710 });
    expect(coach(view, 2).fields).toMatchObject({ target: ride.target, distanceKm: 73.2, expectedHours: 3.125 });
    const patch = { triDistance: "custom", bikeKm: 24, runKm: 5.3, date: "2027-03-21" };
    const changed = await read(post({ version: view.version, change: { action: "edit", id: block.id, patch } }));
    expect(changed.goals[0]?.goal).toMatchObject({ date: null, blockThrough: patch.date, startsOn: block.from,
      course: { swimMetres: 710, rideKm: 24, runKm: 5.3 } });
    const id = coach(changed, 1).id;
    const move = { name: "New — route", date: "2027-04-18" };
    const moved = await read(post({ version: changed.version, change: { action: "edit", id, patch: move } }));
    expect(coach(moved, 1).id).toBe(id);
    expect(coach(moved, 1).fields.name).toBe(move.name);
    expect(state.intake).toEqual({ ...intake, goals: { ...intake.goals, events: [
      { ...block, ...patch }, { ...race, id, ...move }, ride,
    ] } });
    expect(state.revision_archive).toEqual([{ keep: "PRIVATE" }]);
    expect(await read()).toEqual(moved);
    const reopened = liveSnapshot.parse(await (await live(new Request(`${origin}/api/head-coach`))).json());
    expect(reopened.athlete.goals).toEqual(moved.goals.map(row => row.goal));
    expect(reopened.state.pending).toBeNull();
  });

  it("creates, converts, clears and removes a goal without guessing from its name or dropping unrelated entries", async () => {
    const hidden = { date: "2027-08-01", name: "PRIVATE" };
    const { state } = await setup([hidden, ride]);
    const fields = { ...create.fields, name: "Gravel ride", from: "2027-03-01", priority: "B", target: "Swim 2 km" };
    const added = await read(post({ version: (await read()).version, change: { action: "create", fields } }));
    const { id } = coach(added, 1);
    expect(added.goals[1]?.goal).toMatchObject({ sport: "swim", targetOnly: true, statedPriority: "B" });
    expect(state.intake).toMatchObject({ goals: { events: [hidden, ride, { id, goal: true, reportedOn: today, provenance: "reported" }] } });
    const patch = { type: "event", kind: "ride", priority: null, from: null, target: null, distanceKm: 64 };
    const changed = await read(post({ version: added.version, change: { action: "edit", id, patch } }));
    expect(coach(changed, 1).fields).toEqual({ type: "event", name: fields.name, date: fields.date, kind: "ride", distanceKm: 64 });
    expect(changed.goals[1]?.goal).toEqual({ sport: "bike", title: "Gravel ride — 64 km", date: fields.date, distanceKm: 64 });
    const removed = await read(post({ version: changed.version, change: { action: "remove", id } }));
    expect(removed.goals).toHaveLength(1);
    expect(state.intake).toEqual({ ...intake, goals: { ...intake.goals, events: [hidden, ride] } });
  });

  it("retains only a stated goal distance through the editor, journal and later removal", async () => {
    await setup([]);
    const fields = { ...create.fields, name: "Open water 5 km", target: "1500 m without stopping", distanceKm: 1.5 };
    const result = await read(post({ version: (await read()).version, change: { action: "create", fields } }));
    expect((await readLive()).athlete.goals[0]).toMatchObject({ sport: "swim", targetOnly: true, distanceKm: 1.5 });
    await read(post({ version: result.version, change: { action: "edit", id: coach(result, 0).id, patch: { distanceKm: null } } }));
    expect((await readLive()).athlete.goals[0]).not.toHaveProperty("distanceKm");
  });

  it("DC-D5, DC-V3: only the versioned unknown status can be confirmed and the report uses the athlete’s day", async () => {
    const { state, tables } = await setup();
    const request = { action: "confirmNone" };
    const { version } = await loadLimits();
    const getV3 = async () => liveSnapshot.parse(await (await live(new Request(`${origin}/api/head-coach`,
      { headers: { "X-Head-Coach": "3" } }))).json());
    expect((await getV3()).profileDetails?.limitationStatus).toBe("unknown");
    expect(await readLive()).not.toHaveProperty("profileDetails");
    const before = structuredClone(tables);
    expect((await postLimit("0".repeat(64), request)).status).toBe(409);
    expect(tables).toEqual(before);
    expect((await postLimit(version, request)).status).toBe(200);
    expect(state.intake).toEqual({ ...intake, restrictions: { provenance: "reported", reportedOn: today, none: true } });
    const after = await getV3();
    expect(after.profileDetails?.limitationStatus).toBe("none");
    expect(after.athlete.limitations).toEqual([]);
    expect((await postLimit((await loadLimits()).version, request)).status).toBe(422);
  });

  it.each(["injury", "avoid", "reported", "unreadable"])("DC-D5, DC-V3: refuses a no-limitations write over %s", async kind => {
    const { state, tables } = await setup();
    const { version } = await loadLimits();
    if (kind === "injury") tables.limitations!.push({ user_id: owner, region: "knee", severity: "mild" });
    else if (kind === "avoid") state.intake = { ...intake, avoid: [{ ...reported, label: "Jumping" }] };
    else if (kind === "reported") state.intake = { ...intake, restrictions: { ...reported, none: false } };
    else state.intake = { ...intake, limitations: "unreadable" };
    const before = structuredClone(tables);
    expect((await postLimit(version, { action: "confirmNone" })).status).toBe(409);
    expect((await postLimit((await loadLimits()).version, { action: "confirmNone" })).status).toBe(422);
    expect(tables).toEqual(before);
  });

  it("keeps Settings, mixed, ambiguous and reported text goals visible but read-only", async () => {
    const { tables, state } = await setup();
    state.intake = { goals: { ...reported, main: "Move well", events: [block, race, ride,
      { ...ride, id: "duplicate" }, { ...ride, date: "2027-05-19" }] } };
    tables.priority_events!.push({ user_id: owner, event_date: race.date, name: race.name, modality: "run" },
      { user_id: owner, event_date: "2027-07-11", name: "Summer", modality: "bike", priority: "A" });
    const before = structuredClone(tables);
    const { goals, version } = await read();
    expect(goals.map(row => row.source)).toEqual(["coach", "both", "ambiguous", "ambiguous", "ambiguous", "settings", "note"]);
    expect(goals.slice(1).some(row => "fields" in row || "id" in row)).toBe(false);
    for (const change of [
      { action: "remove", id: ride.id }, { action: "edit", id: "duplicate", patch: { name: "Other" } },
      { action: "edit", id: block.id, patch: { date: "2027-07-11" } }, { ...create, fields: { ...create.fields, date: race.date } },
    ]) expect((await post({ version, change })).status).toBe(422);
    expect(tables).toEqual(before);
  });

  it("preserves long legacy text, missing priority and expired first-block dates on an ongoing goal", async () => {
    const ongoing = { ...block, name: "An ongoing goal ".repeat(10), priority: null, date: "2027-01-03" };
    const { state } = await setup([ongoing]);
    const view = await read();
    expect(coach(view, 0).fields.name).toBe(ongoing.name);
    expect(coach(view, 0).fields.priority).toBeUndefined();
    const target = "A stated target ".repeat(18).trim();
    const next = await read(post({ version: view.version, change: { action: "edit", id: block.id, patch: { target } } }));
    expect(coach(next, 0).fields.target).toBe(target);
    expect(state.intake).toEqual({ ...intake, goals: { ...intake.goals, events: [{ ...ongoing, target }] } });
  });

  it("refuses invalid, empty and full-record commands before any claim", async () => {
    const { state } = await setup();
    const { version } = await read();
    for (const patch of [
      {}, { intake }, { name: "x".repeat(81) }, { name: block.name }, { date: "2027-02-29" }, { date: "2027-01-03" },
      { from: block.date }, { priority: "C" }, { expectedHours: 0 }, { distanceKm: 10 }, { kind: "run" },
      { triDistance: "custom" }, { bikeKm: -1 }, { swimM: 1 }, { target: " " }, { provenance: "reported" },
    ]) expect((await post({ version, change: { action: "edit", id: block.id, patch } })).status).toBe(422);
    expect((await post({ version, change: create, intake })).status).toBe(422);
    expect(state.intake).toEqual(intake);
    expect(server.createAdmin).not.toHaveBeenCalled();
  });

  it.each([true, undefined])("DC-K4: keeps stale drafts after goal edits even from older clients (discardPending: %s)", async discardPending => {
    const { propose, state, tables, store } = await setup();
    const stale = await read();
    const pending = await propose();
    const { version } = await read();
    const save = (version: string) => post({ version, change: create, discardPending });
    expect((await save(stale.version)).status).toBe(409);
    tables.profiles![0]!.ai_notes = "A new instruction";
    expect((await save(version)).status).toBe(409);
    expect(state.intake).toEqual(intake);
    expect(await store.read()).toEqual(pending);
    const latest = await read();
    expect(latest.pending).toBe(true);
    const saved = await read(save(latest.version));
    expect(saved.pending).toBe(true);
    const journal = (await store.read())!.definition.state;
    expect(journal).toMatchObject({ accepted: plan, archive: pending.definition.state.archive,
      approvedGoals: pending.definition.state.approvedGoals, pending: pending.definition.state.pending, decisions: [] });
    expect(journal.draft).toEqual({ ...pending.definition.state.draft, stale: true });
    expect(journal.messages).toEqual([]);
    expect((await save(latest.version)).status).toBe(409);
    const path = `${origin}/api/head-coach`;
    const modern = liveSnapshot.parse(await (await live(new Request(path, { headers: { "X-Head-Coach": "2" } }))).json());
    expect(modern.state.pending).toEqual(journal.pending);
    expect(modern.state.draft?.stale).toBe(true);
    const legacy = await (await live(new Request(path))).json();
    expect(legacy.state.pending).toBeNull();
    expect(legacy.state.draft).toBeUndefined();
    for (const headers of [new Headers(), new Headers({ "X-Head-Coach": "2" })]) {
      headers.set("origin", origin);
      headers.set("content-type", "application/json");
      const body = JSON.stringify({ version: modern.version, revision: modern.revision, command: { kind: "decide", accept: true } });
      expect((await send(new Request(path, { method: "POST", headers, body }))).status).toBe(409);
    }
    expect((await store.read())!.definition.state).toEqual(journal);
  });

  it("DC-K4: edits the same reported limits used by the Coach without disturbing other intake rows or approvals", async () => {
    const { state, propose, store } = await setup();
    const saved = (await propose()).definition.state;
    const expired = { ...reported, from: "2026-12-01", until: "2026-12-02" };
    const other = { ...reported, modality: "run", minutesPerWeek: 15, what: "Jog" };
    const hidden = { provenance: "suggested", modality: "bike", maxMinutes: 150 };
    state.intake = { ...intake, unavailable: [expired], sessionLimits: [hidden], commitments: [other],
      sameDayTraining: { ...reported, allowsTwoADays: true, athleteStatement: "Doubles are fine", extra: "PRIVATE" } };
    const initial = await loadLimits();
    expect(initial).toMatchObject({ asOf: today, weeklyLimit: null, allowsDoubles: true, limits: [], absences: [], reserved: [] });
    expect(JSON.stringify(initial)).not.toContain("PRIVATE");
    let view = initial;
    const change = async (change: LimitRequest["change"]) => {
      const result = await postLimit(view.version, change);
      expect(result.status).toBe(200);
      view = limitSnapshot.parse(await result.json());
      expect(await loadLimits()).toEqual(view);
    };
    await change({ action: "weeklyLimit", value: 255 });
    expect((await postLimit(initial.version, { action: "weeklyLimit", value: 90 })).status).toBe(409);
    await change({ action: "allowsDoubles", value: false });
    await change({ action: "absences", value: { from: today, until: "2027-01-13", modality: "run" } });
    await change({ action: "limits", value: { modality: "bike", maxMinutes: 50, days: ["Fri"] } });
    await change({ action: "reserved", value: { modality: "swim", minutesPerWeek: 45, what: "Class" } });
    const current = await readLive();
    expect(current.athlete).toMatchObject({ weeklyLimit: 255, allowsDoubles: false, absences: view.absences,
      limits: view.limits, fixedMinutes: { swim: 45 } });
    expect(current.athlete.preferences).not.toContain("Doubles are fine");
    expect(current.state).toMatchObject({ pending: saved.pending, accepted: saved.accepted, archive: saved.archive, draft: { stale: true } });
    expect(view.reserved).toEqual([{ modality: "swim", minutesPerWeek: 45, what: "Class" }]);
    const before = await store.read();
    for (const invalid of [
      { action: "weeklyLimit", value: 2401 }, { action: "limits", value: view.limits[0] },
      { action: "absences", value: { modality: "run", from: today, until: today } },
      { action: "reserved", value: { modality: "run", minutesPerWeek: 30, what: "Jog" } },
      { action: "reserved", index: 1, value: null }, { action: "limits", value: { modality: "run", maxMinutes: 2 } },
      { action: "allowsDoubles", value: "false" }, { action: "reserved", value: null },
    ]) expect((await postLimit(view.version, invalid)).status).toBe(422);
    expect(await store.read()).toEqual(before);
    await change({ action: "limits", index: 0, value: { modality: "bike", maxMinutes: 120 } });
    await change({ action: "absences", index: 0, value: { from: today, until: today } });
    await change({ action: "reserved", index: 0, value: { modality: "mobility", minutesPerWeek: 30, what: null } });
    expect(view).toMatchObject({ limits: [{ modality: "bike", maxMinutes: 120 }], absences: [{ from: today, until: today }],
      reserved: [{ modality: "mobility", minutesPerWeek: 30, what: null }] });
    expect(view.limits[0]).not.toHaveProperty("days");
    expect(view.absences[0]).not.toHaveProperty("modality");
    for (const action of ["limits", "absences", "reserved"] as const) await change({ action, index: 0, value: null });
    await change({ action: "weeklyLimit", value: null });
    await change({ action: "allowsDoubles", value: null });
    expect((await readLive()).athlete).toMatchObject({ weeklyLimit: null, allowsDoubles: null, absences: [], limits: [] });
    expect(state.intake).toMatchObject({ ...intake, unavailable: [expired], sessionLimits: [hidden], commitments: [other],
      sameDayTraining: { extra: "PRIVATE" } });
  });

  it.each(["run", "bike"] as const)("DC-K4: resolves unknown %s time without delegating, changing the cap or counting a reservation twice", async modality => {
    const { state, propose, store } = await setup();
    const pending = (await propose()).definition.state;
    const legacy = { ...reported, source: "Track club", days: [{ day: "Thu", kind: "long" }] };
    const current = { ...reported, source: "Cycling club", modality, days: ["Tue", "Sat"], extra: "PRIVATE" };
    const hidden = { provenance: "suggested", modality, minutesPerWeek: 70 };
    const schedule = modality === "run" ? { runSchedule: legacy, externalPrograms: [hidden] } : { externalPrograms: [hidden, current] };
    const commitments = [{ ...reported, modality, held: true, minutesPerWeek: 45 }];
    const availability = { ...reported, maxWeeklyMinutes: 150 };
    const facts = { ...intake, ...schedule, commitments, availability, restrictions: { ...reported, none: true } };
    state.intake = facts;
    const [before] = externalProgramsFromIntake(facts);
    const original = await readLive();
    expect(planningBlocker(original.athlete, original.state)?.untimed?.sport).toBe(modality);
    const initial = await loadLimits();
    expect(initial.external).toEqual([{ modality, minutesPerWeek: null }]);
    const save = (version: string, value: number | null) => postLimit(version, { action: "external", modality, value });
    for (const value of [0, 1.5, 3001]) expect((await save(initial.version, value)).status).toBe(422);
    const written = await save(initial.version, 90);
    expect(written.status).toBe(200);
    const saved = limitSnapshot.parse(await written.json());
    expect(saved.external).toEqual([{ modality, minutesPerWeek: 90 }]);
    expect(saved).toEqual(await loadLimits());
    expect((await save(initial.version, 30)).status).toBe(409);
    const stored = state.intake as typeof facts;
    expect(stored).toMatchObject({ commitments, availability });
    expect(stored.externalPrograms[0]).toEqual(hidden);
    expect(externalProgramsFromIntake(stored)).toEqual([{ ...before, minutesPerWeek: 90 }]);
    if (modality === "run") {
      expect(stored).toMatchObject({ runSchedule: legacy });
      expect(runScheduleFromIntake(stored)).toEqual(legacy.days);
    } else expect(stored.externalPrograms[1]).toEqual({ ...current, minutesPerWeek: 90, reportedOn: today });
    const latest = await readLive();
    expect(latest.state).toMatchObject({ pending: pending.pending, draft: { stale: true }, delegated: [], accepted: plan });
    expect(latest.athlete.weeklyLimit).toBe(150);
    expect(committedTime(latest.athlete, latest.state)).toMatchObject({ minutes: 90, unknown: false });
    expect(planningBlocker(latest.athlete, latest.state)).toBeNull();
    expect((await save(saved.version, 180)).status).toBe(200);
    const over = await readLive();
    expect(committedTime(over.athlete, over.state).aboveLimit).toBe(true);
    expect((await save((await loadLimits()).version, null)).status).toBe(200);
    const cleared = await readLive();
    expect(cleared.athlete.external).toEqual(original.athlete.external);
    expect(committedTime(cleared.athlete, cleared.state).unknown).toBe(true);
    expect((await store.read())!.definition.state.archive).toEqual(pending.archive);
  });

  it("DC-K4: rejects a stale handoff, delegated sports, native swims and ambiguous external sources", async () => {
    const { state, store, selected, tables } = await setup();
    const program = { ...reported, modality: "bike", days: ["Fri"] };
    state.intake = { ...intake, externalPrograms: [program] };
    tables.swim_plans!.push({ user_id: owner, id: "plan", status: "active", started_on: today, ends_on: "2027-03-01" });
    tables.swim_workouts = [{ user_id: owner, id: randomUUID(), plan_id: "plan", status: "scheduled",
      scheduled_date: "2027-01-12", definition: { title: "Booked swim" } }];
    const initial = await loadLimits();
    expect((await readLive()).athlete.bookings).toMatchObject([{ sport: "swim" }]);
    expect(initial.external).toEqual([{ modality: "bike", minutesPerWeek: null }]);
    const delegated = await store.replace(selected.version, { ...selected.definition, state: { ...selected.definition.state, delegated: ["bike"] } });
    const current = await loadLimits();
    expect(current.external ?? []).toEqual([]);
    const save = (version: string, modality: string) => postLimit(version, { action: "external", modality, value: 45 });
    expect((await save(initial.version, "bike")).status).toBe(409);
    for (const sport of ["bike", "swim", "run"]) expect((await save(current.version, sport)).status).toBe(422);
    expect(await store.read()).toEqual(delegated);
    await store.replace(delegated.version, selected.definition);
    state.intake = { ...intake, externalPrograms: [program, { ...program, source: "Another club" }] };
    const before = structuredClone(tables);
    expect((await save((await loadLimits()).version, "bike")).status).toBe(422);
    expect(tables).toEqual(before);
  });

  it("allows one competing edit and rejects a stale intake version even if the visible record is unchanged", async () => {
    const { state } = await setup();
    const { version } = await read();
    state.updated_at = "2027-01-01T01:00:00.000002Z";
    expect((await post({ version, change: create })).status).toBe(409);
    const current = await read();
    const compete = (target: string) => post({ version: current.version, change: { action: "edit", id: ride.id, patch: { target } } });
    const results = await Promise.all([compete("First"), compete("Second")]);
    expect(results.map(result => result.status).sort()).toEqual([200, 409]);
    expect(await read()).toEqual(await results.find(result => result.ok)!.json());
  });

  it("releases the lease without retiring a proposal if a sharing change wins the intake CAS", async () => {
    const { store, client, propose, state } = await setup();
    const pending = await propose();
    const { version } = await read();
    server.createAdmin.mockReturnValueOnce(client).mockImplementationOnce(() => {
      state.shared = false;
      return client;
    });
    expect((await post({ version, change: create, discardPending: true })).status).toBe(409);
    expect(state.intake).toEqual(intake);
    expect((await store.read())!.definition).toEqual(pending.definition);
  });

  it("reports an uncertain outcome if the journal release fails after a successful write", async () => {
    const { client, failing } = await setup();
    const { version } = await read();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    server.createAdmin.mockReturnValueOnce(client).mockReturnValueOnce(client).mockImplementationOnce(() => {
      failing.add("head_coach_journals");
      return client;
    });
    expect((await post({ version, change: create })).status).toBe(503);
    expect(log).toHaveBeenCalledOnce();
    failing.clear();
    vi.setSystemTime(Date.now() + 121_000);
    expect((await read()).goals).toHaveLength(4);
    expect((await post({ version, change: create })).status).toBe(409);
  });

  it("enforces feature, owner, origin, sharing, planner selection and in-flight claims", async () => {
    const { state, store, selected } = await setup();
    vi.stubEnv("HEAD_COACH_ENABLED", "0");
    expect((await get()).status).toBe(404);
    vi.stubEnv("HEAD_COACH_ENABLED", "1");
    server.getAuthUser.mockResolvedValueOnce({ data: { user: null } });
    expect((await get()).status).toBe(401);
    server.getAuthUser.mockResolvedValueOnce({ data: { user: { id: randomUUID() } } });
    expect((await get()).status).toBe(403);
    expect((await post({}, "https://other.test")).status).toBe(403);
    expect((await GET(new Request(`${url}?anything`))).status).toBe(422);
    expect(server.createClient).not.toHaveBeenCalled();
    const input = { version: (await read()).version, change: create };
    state.shared = false;
    expect((await post(input)).status).toBe(403);
    state.shared = true;
    const claimed = await store.replace(selected.version, { ...selected.definition, leaseUntil: Date.now() + 1000 });
    expect((await post(input)).status).toBe(409);
    vi.setSystemTime(Date.now() + 1001);
    await selectPlanner(store, claimed.version, "sxc", today);
    expect((await get()).status).toBe(409);
    expect((await post(input)).status).toBe(409);
    expect(server.createAdmin).not.toHaveBeenCalled();
  });
});
