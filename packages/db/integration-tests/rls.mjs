/**
 * Multi-user RLS verification — Phase 0 definition-of-done item.
 *
 * Proves user A cannot read user B's data. Uses the service-role key to
 * provision two temp users + their data, then uses anon clients
 * authenticated as each user to verify isolation.
 *
 * Run with:
 *   pnpm -F @hta/db node integration-tests/rls.mjs
 *
 * The script is idempotent — it cleans up its temp users at the end (and
 * also at the start, in case a previous run crashed).
 */
import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { strict as assert } from "node:assert";

config({ path: "../../apps/web/.env.local" });

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !anonKey || !serviceKey) {
  console.error("Missing env: NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const admin = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const EMAIL_A = `rls-test-a-${Date.now()}@example.test`;
const EMAIL_B = `rls-test-b-${Date.now()}@example.test`;
const PASS = "Pass-w0rd-for-test-only";

async function cleanup() {
  const { data } = await admin.auth.admin.listUsers({ perPage: 200 });
  for (const u of data.users) {
    if (u.email?.startsWith("rls-test-")) {
      await admin.auth.admin.deleteUser(u.id);
    }
  }
}

async function provision(email) {
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: PASS,
    email_confirm: true,
  });
  if (error) throw error;
  return data.user;
}

async function asUser(email) {
  const c = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await c.auth.signInWithPassword({ email, password: PASS });
  if (error) throw error;
  return c;
}

let passed = 0;
let failed = 0;
function test(name, fn) {
  return fn().then(
    () => { passed++; console.log(`  PASS  ${name}`); },
    (e) => { failed++; console.error(`  FAIL  ${name}\n        ${e.message ?? e}`); },
  );
}

console.log("RLS multi-user verification\n");
await cleanup();

const userA = await provision(EMAIL_A);
const userB = await provision(EMAIL_B);
const clientA = await asUser(EMAIL_A);
const clientB = await asUser(EMAIL_B);

console.log(`  user A: ${userA.id}`);
console.log(`  user B: ${userB.id}\n`);

console.log("profiles");
await test("trigger auto-created profile for A", async () => {
  const { data } = await clientA.from("profiles").select("id").eq("id", userA.id).maybeSingle();
  assert.equal(data?.id, userA.id);
});

await test("A cannot SELECT B's profile (RLS isolates)", async () => {
  const { data } = await clientA.from("profiles").select("id").eq("id", userB.id);
  assert.deepEqual(data, [], "A saw B's profile row");
});

await test("A cannot UPDATE B's profile", async () => {
  const { data, error } = await clientA.from("profiles").update({ display_name: "pwned" }).eq("id", userB.id).select();
  assert.equal(error, null, "update raised unexpectedly");
  assert.deepEqual(data, [], "A's update touched B's row");
});

console.log("\nlimitations");
await test("A can insert their own limitation", async () => {
  const { error } = await clientA.from("limitations").insert({
    user_id: userA.id, region: "knee", severity: "mild",
  });
  assert.equal(error, null, `insert failed: ${error?.message}`);
});

await test("A cannot insert a limitation for B (RLS blocks)", async () => {
  const { error } = await clientA.from("limitations").insert({
    user_id: userB.id, region: "shoulder_scapular", severity: "severe",
  });
  assert.notEqual(error, null, "RLS should have blocked the insert");
});

await test("B sees zero limitations (none of their own, A's isolated)", async () => {
  const { data } = await clientB.from("limitations").select("id");
  assert.deepEqual(data, []);
});

await test("A sees exactly their own limitation", async () => {
  const { data } = await clientA.from("limitations").select("region");
  assert.equal(data.length, 1);
  assert.equal(data[0].region, "knee");
});

console.log("\nmovements");
await test("anon can read global seeds (empty in Phase 0, query succeeds)", async () => {
  const anon = createClient(url, anonKey);
  const { error } = await anon.from("movements").select("id").is("user_id", null);
  assert.equal(error, null);
});

await test("A can insert their own custom movement", async () => {
  const { error } = await clientA.from("movements").insert({
    user_id: userA.id,
    slug: "custom-test-squat",
    display_name: "My Squat",
    pattern: "squat",
    primary_region: "knee",
  });
  assert.equal(error, null, `insert failed: ${error?.message}`);
});

await test("B cannot see A's custom movement", async () => {
  const { data } = await clientB.from("movements").select("id, slug").eq("slug", "custom-test-squat");
  assert.deepEqual(data, [], "B saw A's custom movement");
});

console.log("\naccount deletion (DC-V1 + plan §4.4 GDPR Article 17)");
await test("admin deletes user A, FK cascades remove profile + limitation + movement", async () => {
  const { error } = await admin.auth.admin.deleteUser(userA.id);
  assert.equal(error, null);
  const { data: profA } = await admin.from("profiles").select("id").eq("id", userA.id);
  assert.equal((profA ?? []).length, 0, "profile not cascaded");
  const { data: limA } = await admin.from("limitations").select("id").eq("user_id", userA.id);
  assert.equal((limA ?? []).length, 0, "limitation not cascaded");
  const { data: movA } = await admin.from("movements").select("id").eq("user_id", userA.id);
  assert.equal((movA ?? []).length, 0, "movement not cascaded");
});

console.log("\nsessions + set_logs + cardio_logs (logged work, scoped via parent session)");

// Pick a global movement we can reuse across test rows.
const { data: pickMov, error: pickErr } = await admin
  .from("movements")
  .select("id, user_id")
  .limit(5);
if (pickErr) {
  console.error("FAIL: movement query errored:", pickErr.message);
  process.exit(4);
}
const movementId = pickMov?.find((m) => m.user_id === null)?.id ?? pickMov?.[0]?.id;
if (!movementId) {
  console.error(`FAIL: no movements at all. Got: ${JSON.stringify(pickMov)}`);
  process.exit(4);
}

// Re-provision B (A was just deleted above) and add a fresh user A for the next batch.
const userA2 = await provision(`rls-test-a2-${Date.now()}@example.test`);
const clientA2 = await asUser(userA2.email);

let sessionAId = null;
await test("A can create a session", async () => {
  const { data, error } = await clientA2.from("sessions").insert({
    user_id: userA2.id, title: "RLS test session",
  }).select("id").single();
  assert.equal(error, null, `insert failed: ${error?.message}`);
  sessionAId = data.id;
});

await test("B cannot see A's session", async () => {
  const { data } = await clientB.from("sessions").select("id").eq("id", sessionAId);
  assert.equal((data ?? []).length, 0, "B saw A's session");
});

await test("B cannot insert a session as A (RLS WITH CHECK blocks)", async () => {
  const { error } = await clientB.from("sessions").insert({
    user_id: userA2.id, title: "hijack",
  });
  assert.notEqual(error, null, "RLS should have blocked");
});

await test("A can add a set to their own session", async () => {
  const { error } = await clientA2.from("set_logs").insert({
    session_id: sessionAId, movement_id: movementId, set_index: 0,
    set_kind: "main", weight_kg: 100, reps: 5,
  });
  assert.equal(error, null, `set insert failed: ${error?.message}`);
});

await test("B cannot add a set to A's session (scoped via parent)", async () => {
  const { error } = await clientB.from("set_logs").insert({
    session_id: sessionAId, movement_id: movementId, set_index: 99,
    set_kind: "main", weight_kg: 999, reps: 1,
  });
  assert.notEqual(error, null, "RLS should have blocked the set insert");
});

await test("B sees zero sets (A's are isolated through the session RLS chain)", async () => {
  const { data } = await clientB.from("set_logs").select("id");
  assert.equal((data ?? []).length, 0);
});

await test("A can add a cardio block to their own session", async () => {
  const { error } = await clientA2.from("cardio_logs").insert({
    session_id: sessionAId, modality: "cycling", duration_sec: 1800,
  });
  assert.equal(error, null, `cardio insert failed: ${error?.message}`);
});

await test("B cannot add cardio to A's session", async () => {
  const { error } = await clientB.from("cardio_logs").insert({
    session_id: sessionAId, modality: "cycling", duration_sec: 1800,
  });
  assert.notEqual(error, null, "RLS should have blocked the cardio insert");
});

await test("B sees zero cardio blocks", async () => {
  const { data } = await clientB.from("cardio_logs").select("id");
  assert.equal((data ?? []).length, 0);
});

console.log("\nwellness");

await test("A can log their own bodyweight", async () => {
  const today = new Date().toISOString().slice(0, 10);
  const { error } = await clientA2.from("wellness").upsert({
    user_id: userA2.id, date: today, bodyweight_kg: 80.5,
  }, { onConflict: "user_id,date" });
  assert.equal(error, null, `wellness insert failed: ${error?.message}`);
});

await test("B cannot read A's bodyweight history", async () => {
  const { data } = await clientB.from("wellness").select("bodyweight_kg").eq("user_id", userA2.id);
  assert.equal((data ?? []).length, 0);
});

await test("B cannot upsert wellness as A", async () => {
  const today = new Date().toISOString().slice(0, 10);
  const { error } = await clientB.from("wellness").upsert({
    user_id: userA2.id, date: today, bodyweight_kg: 200,
  }, { onConflict: "user_id,date" });
  assert.notEqual(error, null, "RLS should have blocked");
});

console.log("\nregion_state (read after engine recompute would write)");

// Insert a stub region_state row as A to simulate a recompute.
await test("A can upsert their own region_state row", async () => {
  const { error } = await clientA2.from("region_state").upsert({
    user_id: userA2.id, region: "knee", atl: 50, ctl: 60, baseline_tolerance: 60,
  }, { onConflict: "user_id,region" });
  assert.equal(error, null, `region_state upsert failed: ${error?.message}`);
});

await test("B cannot see A's region_state", async () => {
  const { data } = await clientB.from("region_state").select("region").eq("user_id", userA2.id);
  assert.equal((data ?? []).length, 0, "B saw A's region_state");
});

await test("B cannot insert region_state as A", async () => {
  const { error } = await clientB.from("region_state").upsert({
    user_id: userA2.id, region: "knee", atl: 0, ctl: 0, baseline_tolerance: 0,
  }, { onConflict: "user_id,region" });
  assert.notEqual(error, null, "RLS should have blocked");
});

console.log("\ncoach_memory + coach_proposals (ADR 0088)");

const memoryRow = (userId, overrides = {}) => ({
  user_id: userId, kind: "statement", source: "athlete", topic: "pool-availability",
  valid_from: "2026-11-23", valid_until: "2026-12-06", data: { weekday: 2 }, ...overrides,
});
const digestOf = (n) => n.toString(16).padStart(64, "0");

let memoryId = null;
await test("A can record their own statement", async () => {
  const { data, error } = await clientA2.from("coach_memory").insert(memoryRow(userA2.id)).select("id").single();
  assert.equal(error, null, `insert failed: ${error?.message}`);
  memoryId = data.id;
});

await test("A cannot record a statement as B (WITH CHECK blocks)", async () => {
  const { error } = await clientA2.from("coach_memory").insert(memoryRow(userB.id));
  assert.notEqual(error, null, "RLS should have blocked");
});

await test("B sees none of A's memory", async () => {
  const { data } = await clientB.from("coach_memory").select("id").eq("user_id", userA2.id);
  assert.deepEqual(data ?? [], []);
});

await test("memory is append-only: A cannot edit their own entry", async () => {
  const { error } = await clientA2.from("coach_memory").update({ data: { weekday: 3 } }).eq("id", memoryId);
  assert.notEqual(error, null, "an authenticated edit should be refused");
  const { data } = await clientA2.from("coach_memory").select("data").eq("id", memoryId).single();
  assert.deepEqual(data.data, { weekday: 2 });
});

await test("memory is append-only even for the service role", async () => {
  const { error } = await admin.from("coach_memory").update({ data: { weekday: 4 } }).eq("id", memoryId);
  assert.notEqual(error, null, "the guard should refuse every role");
  assert.equal(error.code, "55000");
});

await test("B cannot erase A's memory", async () => {
  const { data } = await clientB.from("coach_memory").delete().eq("id", memoryId).select("id");
  assert.deepEqual(data ?? [], []);
  const { data: still } = await clientA2.from("coach_memory").select("id").eq("id", memoryId);
  assert.equal(still.length, 1);
});

await test("a coach inference cannot be stored as a statement or a decision", async () => {
  for (const kind of ["statement", "decision"]) {
    const { error } = await clientA2.from("coach_memory").insert(memoryRow(userA2.id, { kind, source: "coach" }));
    assert.notEqual(error, null, `${kind} by the coach should be refused`);
  }
  const { error } = await clientA2.from("coach_memory").insert(memoryRow(userA2.id, { kind: "proposal", source: "athlete" }));
  assert.notEqual(error, null, "an athlete proposal should be refused");
});

await test("only the athlete can write under the authority topic", async () => {
  const { error } = await clientA2.from("coach_memory").insert(
    memoryRow(userA2.id, { kind: "proposal", source: "coach", topic: "authority" }));
  assert.notEqual(error, null, "a coach entry under authority should be refused");
  const { error: ok } = await clientA2.from("coach_memory").insert(
    memoryRow(userA2.id, { topic: "authority", valid_from: null, valid_until: null, standing: true, data: { auto: [] } }));
  assert.equal(ok, null, `the athlete's grant failed: ${ok?.message}`);
});

await test("a standing entry cannot expire and a window cannot end before it starts", async () => {
  const standing = await clientA2.from("coach_memory").insert(memoryRow(userA2.id, { standing: true }));
  assert.notEqual(standing.error, null, "standing with an end date should be refused");
  const inverted = await clientA2.from("coach_memory").insert(
    memoryRow(userA2.id, { valid_from: "2026-12-06", valid_until: "2026-11-23" }));
  assert.notEqual(inverted.error, null, "an inverted window should be refused");
});

let correctionId = null;
await test("a correction on the same topic is accepted", async () => {
  const { data, error } = await clientA2.from("coach_memory")
    .insert(memoryRow(userA2.id, { supersedes: memoryId, data: { weekday: 0 } })).select("id").single();
  assert.equal(error, null, `correction failed: ${error?.message}`);
  correctionId = data.id;
});

await test("a correction cannot cross topics or users", async () => {
  const otherTopic = await clientA2.from("coach_memory").insert(
    memoryRow(userA2.id, { topic: "something-else", supersedes: memoryId }));
  assert.notEqual(otherTopic.error, null, "a cross-topic correction should be refused");
  const otherUser = await clientB.from("coach_memory").insert(memoryRow(userB.id, { supersedes: memoryId }));
  assert.notEqual(otherUser.error, null, "B correcting A's entry should be refused");
});

await test("erasing the original keeps the correction and clears its pointer", async () => {
  const { error } = await clientA2.from("coach_memory").delete().eq("id", memoryId);
  assert.equal(error, null, `erasure failed: ${error?.message}`);
  const { data } = await clientA2.from("coach_memory").select("id, supersedes").eq("id", correctionId).single();
  assert.equal(data.supersedes, null);
});

let proposalId = null;
const proposalRow = (userId, n, overrides = {}) => ({
  user_id: userId, digest: digestOf(n), basis: "r1", items: [{ id: "a", verdict: "ask" }], ...overrides,
});
await test("A can record a pending proposal, once per digest", async () => {
  const { data, error } = await clientA2.from("coach_proposals").insert(proposalRow(userA2.id, 1)).select("id, status").single();
  assert.equal(error, null, `insert failed: ${error?.message}`);
  assert.equal(data.status, "pending");
  proposalId = data.id;
  const again = await clientA2.from("coach_proposals").insert(proposalRow(userA2.id, 1));
  assert.notEqual(again.error, null, "a duplicate digest should be refused");
});

await test("B cannot see, decide or record proposals as A", async () => {
  const { data } = await clientB.from("coach_proposals").select("id").eq("user_id", userA2.id);
  assert.deepEqual(data ?? [], []);
  const { data: touched } = await clientB.from("coach_proposals")
    .update({ status: "approved", decided_at: new Date().toISOString() }).eq("id", proposalId).select("id");
  assert.deepEqual(touched ?? [], []);
  const { error } = await clientB.from("coach_proposals").insert(proposalRow(userA2.id, 2));
  assert.notEqual(error, null, "RLS should have blocked");
});

await test("a proposal's content cannot change while pending", async () => {
  const { error } = await clientA2.from("coach_proposals")
    .update({ items: [{ id: "a", verdict: "auto" }] }).eq("id", proposalId);
  assert.notEqual(error, null, "editing items should be refused");
});

await test("a proposal is decided once and is then final", async () => {
  const { error } = await clientA2.from("coach_proposals")
    .update({ status: "approved", decided_at: new Date().toISOString() }).eq("id", proposalId);
  assert.equal(error, null, `approval failed: ${error?.message}`);
  const again = await clientA2.from("coach_proposals").update({ status: "rejected", decided_at: new Date().toISOString() }).eq("id", proposalId);
  assert.notEqual(again.error, null, "a decided proposal should not change");
  const reopen = await clientA2.from("coach_proposals").update({ status: "pending", decided_at: null }).eq("id", proposalId);
  assert.notEqual(reopen.error, null, "a decided proposal should not reopen");
});

await test("a decision needs a time and a pending proposal has none", async () => {
  const noTime = await clientA2.from("coach_proposals").insert(proposalRow(userA2.id, 3, { status: "approved" }));
  assert.notEqual(noTime.error, null, "approved without decided_at should be refused");
  const early = await clientA2.from("coach_proposals").insert(
    proposalRow(userA2.id, 4, { decided_at: new Date().toISOString() }));
  assert.notEqual(early.error, null, "pending with decided_at should be refused");
  const badDigest = await clientA2.from("coach_proposals").insert(proposalRow(userA2.id, 5, { digest: "not-a-digest" }));
  assert.notEqual(badDigest.error, null, "a malformed digest should be refused");
});

console.log("\ngarmin_activities + garmin_sync_state (ADR 0090)");

const garminActivity = (userId, garminId, overrides = {}) => ({
  user_id: userId, garmin_activity_id: garminId, started_at: "2026-11-20T06:30:00Z", sport: "running",
  duration_s: 3000, distance_m: 10000, summary: { averageHR: 148 }, ...overrides,
});
const GARMIN_TABLES = ["garmin_activities", "garmin_sync_state"];
const garminSeed = {
  garmin_activities: (userId) => garminActivity(userId, 9001),
  garmin_sync_state: (userId) => ({ user_id: userId, last_status: "ok" }),
};

await test("the service role writes Garmin rows, and a repeated pull updates rather than adds", async () => {
  for (const table of GARMIN_TABLES) {
    const { error } = await admin.from(table).upsert(garminSeed[table](userA2.id));
    assert.equal(error, null, `${table} upsert failed: ${error?.message}`);
  }
  const again = await admin.from("garmin_activities")
    .upsert(garminActivity(userA2.id, 9001, { duration_s: 3100 }), { onConflict: "user_id,garmin_activity_id" });
  assert.equal(again.error, null, `repeat upsert failed: ${again.error?.message}`);
  const { data } = await admin.from("garmin_activities").select("duration_s").eq("user_id", userA2.id);
  assert.deepEqual(data, [{ duration_s: 3100 }]);
});

await test("A reads their own Garmin rows and B sees none of them", async () => {
  for (const table of GARMIN_TABLES) {
    const mine = await clientA2.from(table).select("user_id").eq("user_id", userA2.id);
    assert.equal((mine.data ?? []).length, 1, `A cannot read ${table}`);
    const theirs = await clientB.from(table).select("user_id").eq("user_id", userA2.id);
    assert.deepEqual(theirs.data ?? [], [], `B saw A's ${table}`);
  }
});

await test("no signed-in user can plant or change Garmin rows, their own included", async () => {
  for (const table of GARMIN_TABLES) {
    const own = await clientA2.from(table).insert(garminSeed[table](userA2.id));
    assert.notEqual(own.error, null, `A inserted into ${table}`);
    const foreign = await clientB.from(table).insert(garminSeed[table](userA2.id));
    assert.notEqual(foreign.error, null, `B inserted into ${table} as A`);
  }
  const edit = await clientA2.from("garmin_activities").update({ duration_s: 1 }).eq("user_id", userA2.id);
  assert.notEqual(edit.error, null, "an update should be refused");
  const { data } = await admin.from("garmin_activities").select("duration_s").eq("user_id", userA2.id);
  assert.deepEqual(data, [{ duration_s: 3100 }]);
});

await test("anon reads no Garmin rows", async () => {
  const anon = createClient(url, anonKey);
  for (const table of GARMIN_TABLES) {
    const { data, error } = await anon.from(table).select("user_id");
    assert.ok(error !== null || (data ?? []).length === 0, `anon read ${table}`);
  }
});

await test("B cannot erase A's Garmin rows, and A can erase their own", async () => {
  for (const table of GARMIN_TABLES) {
    const { data: foreign } = await clientB.from(table).delete().eq("user_id", userA2.id).select("user_id");
    assert.deepEqual(foreign ?? [], [], `B erased A's ${table}`);
  }
  await admin.from("garmin_activities").upsert(garminActivity(userA2.id, 9002));
  const { data: gone, error } = await clientA2.from("garmin_activities").delete().eq("garmin_activity_id", 9002).select("garmin_activity_id");
  assert.equal(error, null, `erasure failed: ${error?.message}`);
  assert.equal((gone ?? []).length, 1);
});

await test("the database refuses malformed Garmin rows", async () => {
  const cases = [
    admin.from("garmin_activities").insert(garminActivity(userA2.id, 9003, { duration_s: -1 })),
    admin.from("garmin_activities").insert(garminActivity(userA2.id, 9004, { sport: "" })),
    admin.from("garmin_activities").insert(garminActivity(userA2.id, 9005, { summary: [1] })),
    admin.from("garmin_activities").insert(garminActivity(userA2.id, 9006, { summary: { blob: "x".repeat(70000) } })),
    admin.from("garmin_sync_state").update({ last_status: "whatever" }).eq("user_id", userA2.id),
  ];
  for (const [index, pending] of cases.entries()) {
    const { error } = await pending;
    assert.notEqual(error, null, `malformed case ${index} was accepted`);
  }
});

console.log("\ncoach_state + coach_runs (ADR 0096)");

const COACH_TABLES = ["coach_state", "coach_runs"];
const coachRun = (userId, day, overrides = {}) => ({ user_id: userId, kind: "week_note", for_day: day, ...overrides });
const coachSeed = {
  coach_state: (userId) => ({ user_id: userId, intake: { goals: {} }, roadmap: { revisions: [] }, shared: true }),
  coach_runs: (userId) => coachRun(userId, "2026-11-30"),
};
let coachRunId = null;
let coachVersion = null;

await test("the service role writes the coach's state and runs, and finishes a note with its roadmap in one call", async () => {
  for (const table of COACH_TABLES) {
    const { data, error } = await admin.from(table).insert(coachSeed[table](userA2.id)).select().single();
    assert.equal(error, null, `${table} insert failed: ${error?.message}`);
    if (table === "coach_runs") coachRunId = data.id;
    if (table === "coach_state") coachVersion = data.updated_at;
  }
  const finished = await admin.rpc("coach_finish_note", {
    p_run: coachRunId, p_user: userA2.id, p_output: { summary: "ok" }, p_cost: 0.29, p_roadmap: { revisions: [1] }, p_expected: coachVersion, p_archive: [],
  });
  assert.equal(finished.error, null, `finish failed: ${finished.error?.message}`);
  const { data: run } = await admin.from("coach_runs").select("status, cost_usd").eq("id", coachRunId).single();
  assert.equal(run.status, "done");
  assert.equal(Number(run.cost_usd), 0.29);
  const { data: state } = await admin.from("coach_state").select("roadmap, updated_at").eq("user_id", userA2.id).single();
  assert.deepEqual(state.roadmap, { revisions: [1] });
  coachVersion = state.updated_at;
  const again = await admin.rpc("coach_finish_note", { p_run: coachRunId, p_user: userA2.id, p_output: { summary: "x" }, p_cost: 0, p_roadmap: { revisions: [9] }, p_expected: coachVersion, p_archive: [] });
  assert.notEqual(again.error, null, "a finished run was finished again");
});

await test("A reads their own coach rows and B sees none of them", async () => {
  for (const table of COACH_TABLES) {
    const mine = await clientA2.from(table).select("user_id").eq("user_id", userA2.id);
    assert.ok((mine.data ?? []).length >= 1, `A cannot read ${table}`);
    const theirs = await clientB.from(table).select("user_id").eq("user_id", userA2.id);
    assert.deepEqual(theirs.data ?? [], [], `B saw A's ${table}`);
  }
});

await test("no signed-in user can write the coach's rows or call the finish function, their own included", async () => {
  for (const table of COACH_TABLES) {
    const foreign = await clientB.from(table).insert(coachSeed[table](userA2.id));
    assert.notEqual(foreign.error, null, `B inserted into ${table} as A`);
  }
  const own = await clientA2.from("coach_runs").insert(coachRun(userA2.id, "2026-12-07"));
  assert.notEqual(own.error, null, "A inserted into coach_runs");
  const stateEdit = await clientA2.from("coach_state").update({ shared: false }).eq("user_id", userA2.id);
  const runEdit = await clientA2.from("coach_runs").update({ cost_usd: 0 }).eq("id", coachRunId);
  assert.ok(stateEdit.error !== null && runEdit.error !== null, "an update was accepted");
  const { data } = await admin.from("coach_runs").select("cost_usd").eq("id", coachRunId).single();
  assert.equal(Number(data.cost_usd), 0.29);
  const call = await clientA2.rpc("coach_finish_note", { p_run: coachRunId, p_user: userA2.id, p_output: {}, p_cost: 0, p_roadmap: {}, p_expected: coachVersion, p_archive: [] });
  assert.notEqual(call.error, null, "A called coach_finish_note");
});

await test("anon reads no coach rows", async () => {
  const anon = createClient(url, anonKey);
  for (const table of COACH_TABLES) {
    const { data, error } = await anon.from(table).select("user_id");
    assert.ok(error !== null || (data ?? []).length === 0, `anon read ${table}`);
  }
});

await test("the database allows one running or done note a day and refuses malformed runs", async () => {
  const twice = await admin.from("coach_runs").insert(coachRun(userA2.id, "2026-11-30"));
  assert.notEqual(twice.error, null, "a second note for the day was accepted");
  const failedOne = await admin.from("coach_runs").insert(coachRun(userA2.id, "2026-12-01", { status: "failed", error: "timeout", finished_at: "2026-12-01T06:00:00Z" }));
  assert.equal(failedOne.error, null, `a failed run was refused: ${failedOne.error?.message}`);
  const retry = await admin.from("coach_runs").insert(coachRun(userA2.id, "2026-12-01"));
  assert.equal(retry.error, null, `a retry after a failure was refused: ${retry.error?.message}`);
  const cases = [
    admin.from("coach_runs").insert(coachRun(userA2.id, "2026-12-02", { cost_usd: -1 })),
    admin.from("coach_runs").insert(coachRun(userA2.id, "2026-12-03", { kind: "plan" })),
    admin.from("coach_runs").insert(coachRun(userA2.id, "2026-12-04", { status: "done", finished_at: "2026-12-04T06:00:00Z" })),
    admin.from("coach_runs").insert(coachRun(userA2.id, "2026-12-05", { status: "failed", error: "x".repeat(81), finished_at: "2026-12-05T06:00:00Z" })),
    admin.from("coach_state").update({ intake: [1] }).eq("user_id", userA2.id),
  ];
  for (const [index, pending] of cases.entries()) {
    const { error } = await pending;
    assert.notEqual(error, null, `malformed coach case ${index} was accepted`);
  }
});

await test("B cannot erase A's coach rows, and A can erase their own runs", async () => {
  for (const table of COACH_TABLES) {
    const { data: foreign } = await clientB.from(table).delete().eq("user_id", userA2.id).select("user_id");
    assert.deepEqual(foreign ?? [], [], `B erased A's ${table}`);
  }
  const { data: gone, error } = await clientA2.from("coach_runs").delete().eq("id", coachRunId).select("id");
  assert.equal(error, null, `erasure failed: ${error?.message}`);
  assert.equal((gone ?? []).length, 1);
});
console.log("\nfull-cascade verification (delete userA2 → everything goes)");

await test("deleting userA2 cascades through sessions / sets / cardio / wellness / region_state / coach tables", async () => {
  const { error } = await admin.auth.admin.deleteUser(userA2.id);
  assert.equal(error, null);

  // Use the admin client because RLS is now meaningless (user gone).
  const tables = [
    "sessions", "set_logs", "cardio_logs", "wellness", "region_state", "limitations",
    "coach_memory", "coach_proposals", "garmin_activities", "garmin_sync_state", "coach_state", "coach_runs",
  ];
  for (const t of tables) {
    const col = t === "set_logs" || t === "cardio_logs" ? "session_id" : "user_id";
    const keyless = t === "garmin_sync_state" || t === "coach_state";
    let q = admin.from(t).select(keyless ? col : "id, " + col);
    if (col === "user_id") q = q.eq("user_id", userA2.id);
    else q = q.eq("session_id", sessionAId);
    const { data } = await q;
    assert.equal((data ?? []).length, 0, `${t} not cascaded`);
  }
});

await cleanup();
console.log(`\nResults: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
