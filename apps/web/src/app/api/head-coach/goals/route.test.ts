import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { liveSnapshot } from "../../../../../../coach/src/live";
import { start } from "../../../../../../coach/src/training";
import { fakeClient } from "@/lib/coach/fake-client";
import { goalSnapshot, type GoalRow, type GoalSnapshot } from "@/lib/coach/head-coach-goals";
import { journalStore, selectPlanner } from "@/lib/coach/head-coach-journal";
import { GET as live } from "../route";
import { GET, POST } from "./route";

const server = vi.hoisted(() => ({ getAuthUser: vi.fn(), createClient: vi.fn(), createAdmin: vi.fn() }));
vi.mock("@/lib/supabase/server", () => server);
const owner = randomUUID();
const origin = "https://example.test";
const url = `${origin}/api/head-coach/goals`;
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
    expect(changed.goals[1]?.goal).toEqual({ sport: "bike", title: "Gravel ride — 64 km", date: fields.date });
    const removed = await read(post({ version: changed.version, change: { action: "remove", id } }));
    expect(removed.goals).toHaveLength(1);
    expect(state.intake).toEqual({ ...intake, goals: { ...intake.goals, events: [hidden, ride] } });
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

  it("DC-K4: requires confirmation for this exact pending proposal and evidence, preserving approved history", async () => {
    const { propose, state, tables, store } = await setup();
    const stale = await read();
    const pending = await propose();
    const { version } = await read();
    expect((await post({ version, change: create })).status).toBe(409);
    const save = (version: string) => post({ version, change: create, discardPending: true });
    expect((await save(stale.version)).status).toBe(409);
    tables.profiles![0]!.ai_notes = "A new instruction";
    expect((await save(version)).status).toBe(409);
    expect(state.intake).toEqual(intake);
    expect(await store.read()).toEqual(pending);
    const latest = await read();
    expect(latest.pending).toBe(true);
    const saved = await read(save(latest.version));
    expect(saved.pending).toBe(false);
    const journal = (await store.read())!.definition.state;
    expect(journal).toMatchObject({ accepted: plan, archive: pending.definition.state.archive,
      approvedGoals: pending.definition.state.approvedGoals, pending: null,
      decisions: [{ proposal: pending.definition.state.pending, outcome: "superseded" }] });
    expect(journal.draft).toBeUndefined();
    expect(journal.messages).toEqual([]);
    expect((await save(latest.version)).status).toBe(409);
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
