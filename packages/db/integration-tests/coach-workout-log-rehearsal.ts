/**
 * Rehearsal: saving a workout the coach read from the athlete's words, against real tables.
 *
 * Nothing else proves the write: the unit tests use a stand-in for the app's logger. This builds a throwaway Postgres database from the repository's own migrations in journal order and the app's seeded movements,
 * then runs the app's own `workoutWriter` and `saveWorkout` (apps/web/src/lib/coach) against it as a signed-in athlete. It reads the rows back and checks that a coach-saved workout is the rows a logged one is, that a retry
 * writes nothing twice, that a save that failed part of the way is finished by the next, and that another athlete cannot read or write it.
 *
 * What it runs, and what it does not. Run for real: `workoutWriter` and `saveWorkout` (apps/web/src/lib/coach), and the app's catalog and bounds checks. The writer takes a supabase-js client; here that is a small stand-in (`asClient`)
 * that answers the calls the writer makes with SQL, inside a transaction that does what PostgREST does for a request: `SET LOCAL ROLE authenticated` and the athlete's id in `request.jwt.claims`, so that row-level security and
 * `auth.uid()` are the real ones. Ported, because they are server actions that need the Next runtime: `addCardioBlock` and `completeSessionResult` (`loggerActions`: what they send to the database, the same statements and RPCs), and, for
 * the reference session, what `addStrengthSet` sends for a set of a free session as `SessionLogClient` posts it (`addStrengthSetPayload`). The reference is read from those actions' rules and never from the writer's. The work Next runs
 * after a completed session (`after()`: recompute of the region ledger and actual stress load, training-max suggestions, program reconciliation) is TypeScript over a PostgREST client and is not run here.
 *
 * It is not part of CI and is not wired into any workflow. It refuses any host but 127.0.0.1, and it drops and rebuilds the database `coach_log_rehearsal` on that server every run.
 *
 * To run it without Docker (what was done): in a directory outside the repository run `npm i embedded-postgres`, and start a server from a short script:
 *     const pg = new EmbeddedPostgres({ databaseDir, user: "postgres", password: "rehearsal", port: 54329, persistent: false }); await pg.initialise(); await pg.start();
 * then, from packages/db:
 *     COACH_LOG_ADMIN_URL=postgres://postgres:rehearsal@127.0.0.1:54329/postgres npx tsx integration-tests/coach-workout-log-rehearsal.ts
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { movements } from "../src/schema/movements.ts";
import { SEED_MOVEMENTS } from "../seeds/movements.ts";
import type { WorkoutLog } from "../../../apps/web/src/lib/coach/workout-log.ts";
import type { WorkoutWriter } from "../../../apps/web/src/lib/coach/workout-save.ts";
import type { LoggerActions } from "../../../apps/web/src/lib/coach/workout-writer.ts";

// The app's modules are CommonJS to Node, whose named imports do not see through to what they export: they are read from the module itself.
const app = async <T>(path: string): Promise<T> => { const loaded = (await import(path)) as { default?: T } & T; return loaded.default ?? loaded; };
const { seedCatalog } = await app<typeof import("../../../apps/web/src/lib/coach/seed-catalog.ts")>("../../../apps/web/src/lib/coach/seed-catalog.ts");
const { logProblems } = await app<typeof import("../../../apps/web/src/lib/coach/workout-log.ts")>("../../../apps/web/src/lib/coach/workout-log.ts");
const { saveWorkout, sessionIdOf, setClientIdOf } = await app<typeof import("../../../apps/web/src/lib/coach/workout-save.ts")>("../../../apps/web/src/lib/coach/workout-save.ts");
const { workoutWriter } = await app<typeof import("../../../apps/web/src/lib/coach/workout-writer.ts")>("../../../apps/web/src/lib/coach/workout-writer.ts");
const { MODALITY_REGION } = await app<typeof import("../../../apps/web/src/lib/cardio/modality-region.ts")>("../../../apps/web/src/lib/cardio/modality-region.ts");

const DATABASE = "coach_log_rehearsal";
const json = JSON.stringify;
type Row = Record<string, unknown>;

/** A database with the app's own schema: synthetic Supabase auth, every migration in journal order, and the seeded movements. */
async function prepare(adminUrl: string): Promise<string> {
  const admin = new URL(adminUrl);
  assert.equal(admin.hostname, "127.0.0.1", "the rehearsal only runs against a local database");
  const root = postgres(adminUrl, { max: 1, onnotice: () => {} });
  await root.unsafe(`DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`);
  // The roles the migrations make belong to the server and not to the database: a second run starts from none.
  await root.unsafe("DROP ROLE IF EXISTS swim_writer");
  await root.unsafe(`CREATE DATABASE ${DATABASE} ENCODING 'UTF8' TEMPLATE template0 LC_COLLATE 'C' LC_CTYPE 'C'`);
  await root.end();
  admin.pathname = `/${DATABASE}`;
  const url = admin.toString();
  const database = postgres(url, { max: 2, onnotice: () => {} });
  await database.unsafe(`
    DO $roles$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
    END $roles$;
    CREATE SCHEMA auth;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated;
    CREATE TABLE auth.users (id uuid PRIMARY KEY);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT (NULLIF(current_setting('request.jwt.claims', true),'')::jsonb->>'sub')::uuid
    $$;
    GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
    GRANT EXECUTE ON FUNCTIONS auth.uid() TO anon, authenticated, service_role;
  `.replace("GRANT EXECUTE ON FUNCTIONS auth.uid()", "GRANT EXECUTE ON FUNCTION auth.uid()"));
  const journal: { entries: { tag: string }[] } = JSON.parse(readFileSync(new URL("../drizzle/meta/_journal.json", import.meta.url), "utf8"));
  // Each migration is run whole, in one transaction, as the repository's own rehearsals run them.
  for (const entry of journal.entries) {
    const source = readFileSync(new URL(`../drizzle/${entry.tag}.sql`, import.meta.url), "utf8");
    try {
      await database.begin((tx) => tx.unsafe(source));
    } catch (error) {
      throw new Error(`migration ${entry.tag} did not apply: ${(error as Error).message}`);
    }
  }
  // Some migrations seed movements of their own: what is there stays, and the rest of the catalog is added to it.
  await drizzle(database).insert(movements).values(SEED_MOVEMENTS).onConflictDoNothing();
  await database.end();
  return url;
}

/** What PostgREST does for a request, in a transaction: the role of the athlete, and their id where `auth.uid()` reads it. */
function asClient(database: postgres.Sql, userId: string | null): SupabaseClient {
  const run = async (query: string, params: unknown[]): Promise<{ rows: Row[]; error: { message: string; code?: string } | null }> => {
    try {
      const rows = await database.begin(async (tx) => {
        await tx.unsafe(`SET LOCAL ROLE ${userId ? "authenticated" : "anon"}`);
        await tx`SELECT set_config('request.jwt.claims', ${json(userId ? { sub: userId, role: "authenticated" } : { role: "anon" })}, true)`;
        return tx.unsafe(query, params as never[]);
      });
      // What PostgREST sends is JSON: dates are text.
      return { rows: JSON.parse(json(rows)) as Row[], error: null };
    } catch (error) {
      const failure = error as { message: string; code?: string };
      if (process.env.COACH_LOG_VERBOSE) console.error(`  sql error (${userId ? "athlete" : "signed out"}): ${failure.code ?? ""} ${failure.message}`);
      return { rows: [], error: { message: failure.message, ...(failure.code ? { code: failure.code } : {}) } };
    }
  };
  const from = (table: string) => {
    let op: "select" | "insert" | "update" = "select";
    let columns = "*";
    let returning: string | null = null;
    let payload: Row = {};
    let shape: "many" | "single" | "maybe" = "many";
    const where: string[] = [];
    const params: unknown[] = [];
    const bind = (value: unknown): string => { params.push(value); return `$${params.length}`; };
    const execute = async () => {
      let query: string;
      if (op === "insert") {
        const keys = Object.keys(payload);
        query = `INSERT INTO public.${table} (${keys.join(", ")}) VALUES (${keys.map((key) => bind(payload[key])).join(", ")})${returning ? ` RETURNING ${returning}` : ""}`;
      } else if (op === "update") {
        const keys = Object.keys(payload);
        query = `UPDATE public.${table} SET ${keys.map((key) => `${key} = ${bind(payload[key])}`).join(", ")}${where.length ? ` WHERE ${where.join(" AND ")}` : ""}${returning ? ` RETURNING ${returning}` : ""}`;
      } else {
        query = `SELECT ${columns} FROM public.${table}${where.length ? ` WHERE ${where.join(" AND ")}` : ""}`;
      }
      const { rows, error } = await run(query, params);
      if (error) return { data: null, error };
      if (shape === "single") return rows.length === 1 ? { data: rows[0], error: null } : { data: null, error: { message: "no single row", code: "PGRST116" } };
      if (shape === "maybe") return rows.length <= 1 ? { data: rows[0] ?? null, error: null } : { data: null, error: { message: "more than one row", code: "PGRST116" } };
      return { data: op === "select" || returning ? rows : null, error: null };
    };
    const api = {
      select(cols = "*") { if (op === "select") columns = cols; else returning = cols; return api; },
      insert(row: Row) { op = "insert"; payload = row; return api; },
      update(row: Row) { op = "update"; payload = row; return api; },
      is(column: string, value: null) { where.push(`${column} IS ${value === null ? "NULL" : String(value)}`); return api; },
      in(column: string, values: unknown[]) { where.push(`${column} = ANY(${bind(values)}::text[])`); return api; },
      eq(column: string, value: unknown) { where.push(`${column} = ${bind(value)}`); return api; },
      single: () => { shape = "single"; return execute(); },
      maybeSingle: () => { shape = "maybe"; return execute(); },
      then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => execute().then(resolve, reject),
    };
    return api;
  };
  const rpc = async (name: string, args: Row) => {
    const keys = Object.keys(args);
    const { rows, error } = await run(`SELECT * FROM public.${name}(${keys.map((key, i) => `${key} => $${i + 1}`).join(", ")})`, keys.map((key) => args[key]));
    return { data: error ? null : rows, error };
  };
  return { from, rpc } as unknown as SupabaseClient;
}

/**
 * lib/sessions/actions.ts addStrengthSet for a free session (no prescription, so no snapshot and no bodyweight key): the form fields read as the action reads them (`value || undefined`, then the schema's coercion), and the row it
 * sends to `insert_set_log_with_bw_progress`. The reference session is written through this, from the form the logger's cards post, and not through the coach's writer.
 */
function addStrengthSetPayload(form: FormData): Row {
  const field = (key: string): number | null => { const value = form.get(key) || undefined; return value === undefined ? null : Number(value); };
  return {
    session_id: String(form.get("sessionId")), movement_id: String(form.get("movementId")), set_kind: String(form.get("setKind") || "main"),
    weight_kg: field("weightKg"), reps: field("reps"), duration_sec: field("durationSec"), distance_m: field("distanceM"), rpe: field("rpe"), notes: null,
    prescription_item_index: null, skipped: false, skip_reason: null, client_log_id: form.get("clientLogId") || null, target_weight_kg: null, target_reps: null, prescribed: null,
  };
}

/** The two calls of the logger's server actions that the writer makes, as what they send to the database. */
function loggerActions(client: SupabaseClient): LoggerActions {
  return {
    // lib/sessions/actions.ts addCardioBlock: the next block index, the block with its key, and a replayed key is a block that is there.
    async addCardioBlock(form) {
      const sessionId = String(form.get("sessionId"));
      const clientLogId = String(form.get("clientLogId"));
      const existing = (await client.from("cardio_logs").select("id").eq("session_id", sessionId)) as unknown as { data: Row[] | null; error: { message: string } | null };
      if (existing.error) return { error: existing.error.message };
      const made = await client.from("cardio_logs").insert({
        session_id: sessionId, movement_id: form.get("movementId") ?? null, block_index: existing.data?.length ?? 0, modality: String(form.get("modality")), duration_sec: Number(form.get("durationSec")),
        distance_km: form.get("distanceKm") ? Number(form.get("distanceKm")) : null, avg_hr_bpm: null, avg_pace_sec_per_km: null, rpe: null, notes: null, client_log_id: clientLogId,
      }) as unknown as { error: { message: string; code?: string } | null };
      if (!made.error) return { ok: true };
      if (made.error.code === "23505") {
        const replay = (await client.from("cardio_logs").select("id").eq("session_id", sessionId).eq("client_log_id", clientLogId).maybeSingle()) as unknown as { data: Row | null };
        if (replay.data) return { ok: true };
      }
      return { error: made.error.message };
    },
    // lib/sessions/actions.ts completeSessionResult: the transition RPC. The work that follows it in `after()` is not run.
    async completeSessionResult(sessionId, notes, completionEntryId) {
      const done = (await client.rpc("complete_training_session_with_transition", { p_session_id: sessionId, p_notes: notes, p_completion_entry_id: completionEntryId ?? null })) as unknown as { data: Row[] | null; error: { message: string } | null };
      if (done.error) return { error: done.error.message };
      return done.data?.[0]?.["user_id"] ? { ok: true } : { error: "Session not found." };
    },
  };
}

const LOG: WorkoutLog = {
  date: "2026-11-24", time: "17:30", title: "Lower body and a ride", notes: "Felt strong",
  exercises: [
    { slug: "back-squat-high-bar", sets: [1, 2, 3].map(() => ({ reps: 5, kg: 100, seconds: null, metres: null, rpe: 8 })) },
    { slug: "pull-up-overhand", sets: [5, 5, 4].map((reps) => ({ reps, kg: 10, seconds: null, metres: null, rpe: null })) },
    { slug: "plank", sets: [1, 2].map(() => ({ reps: null, kg: null, seconds: 45, metres: null, rpe: null })) },
    { slug: "sled-push-heavy", sets: [{ reps: null, kg: 60, seconds: null, metres: 20, rpe: null }] },
  ],
  cardio: [{ slug: "bike-outdoor-easy", modality: "bike", minutes: 20, km: 7.4 }],
};
// A ride told with no time, and a watch activity of the same kind on the same day that the app has no session for.
const RIDE: WorkoutLog = { date: "2026-11-24", time: null, title: "Easy ride", notes: null, exercises: [], cardio: [{ slug: "bike-outdoor-easy", modality: "bike", minutes: 20, km: 7.4 }] };
const RIDE_STARTED = "2026-11-24T15:10:00.000Z";
// A swim told with no time, and the watch's swim of the same day. It has no catalog movement and is no swim workout of a plan.
const SWIM: WorkoutLog = { date: "2026-11-24", time: null, title: "Swim", notes: null, exercises: [], cardio: [{ slug: null, modality: "swim", minutes: 32, km: 1.5 }] };
const SWIM_STARTED = "2026-11-24T07:30:00.000Z";
const RAW = { exported_at: "2026-11-24T20:00:00Z", profile: { timezone: "UTC" }, garmin_activities: [], sessions: [] };
const RAW_WATCH = { ...RAW, garmin_activities: [{ garmin_activity_id: "a1", started_at: RIDE_STARTED, sport: "cycling", duration_s: 25 * 60 }] };
const RAW_SWIM = { ...RAW, garmin_activities: [{ garmin_activity_id: "a2", started_at: SWIM_STARTED, sport: "lap_swimming", duration_s: 40 * 60 }] };
const NOW = new Date("2026-11-24T18:00:00.000Z");

const url = await prepare(process.env.COACH_LOG_ADMIN_URL ?? "");
const database = postgres(url, { max: 6, onnotice: () => {} });
const report: string[] = [];
const said = (line: string) => { report.push(line); console.log(line); };

try {
  const [a, b] = [randomUUID(), randomUUID()];
  await database`INSERT INTO auth.users(id) VALUES (${a}), (${b})`;
  const catalog = seedCatalog();
  assert.deepEqual(logProblems(LOG, catalog), []);

  const counts = async (): Promise<Record<string, number>> => {
    const tables = await database<{ table_name: string }[]>`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1`;
    const out: Record<string, number> = {};
    for (const { table_name } of tables) out[table_name] = (await database.unsafe(`SELECT count(*)::int AS n FROM public."${table_name}"`))[0]!["n"] as number;
    return out;
  };
  const plain = <T>(value: T): T => JSON.parse(json(value)) as T;
  const snapshot = async (sessionId: string) => plain({
    session: (await database`SELECT title, completed_at IS NOT NULL AS completed, session_rpe::float AS session_rpe, slot::text AS slot, deleted_at IS NOT NULL AS deleted, prescription IS NULL AS free, bucket_coeffs, region_coeffs
      FROM public.sessions WHERE id = ${sessionId}`)[0]!,
    movements: await database`SELECT m.slug, sm.sort_order FROM public.session_movements sm JOIN public.movements m ON m.id = sm.movement_id WHERE sm.session_id = ${sessionId} ORDER BY sm.sort_order`,
    sets: await database`SELECT m.slug, s.set_index, s.set_kind::text AS set_kind, s.weight_kg::float AS weight_kg, s.reps, s.duration_sec, s.distance_m, s.rpe::float AS rpe, s.skipped, s.skip_reason,
      s.external_load_kg::float AS external_load_kg, s.prescription_item_index, s.target_weight_kg, s.target_reps, s.prescribed
      FROM public.set_logs s JOIN public.movements m ON m.id = s.movement_id WHERE s.session_id = ${sessionId} ORDER BY m.slug, s.set_index`,
    cardio: await database`SELECT m.slug, c.block_index, c.modality, c.duration_sec, c.distance_km::float AS distance_km, c.avg_hr_bpm, c.rpe, c.notes
      FROM public.cardio_logs c LEFT JOIN public.movements m ON m.id = c.movement_id WHERE c.session_id = ${sessionId} ORDER BY c.block_index`,
  });
  const writerOf = (userId: string): WorkoutWriter => { const client = asClient(database, userId); return workoutWriter(client, userId, loggerActions(client)); };
  const save = (proposalId: string, writer: WorkoutWriter, log: WorkoutLog = LOG, raw: Record<string, unknown> = RAW) => saveWorkout({ proposalId, log, catalog, writer, raw, now: NOW });

  // 1. A coach-saved workout.
  const [{ version }] = await database<{ version: string }[]>`SELECT version()`;
  said(`server: ${version.split(",")[0]}`);
  const before = await counts();
  const proposal = randomUUID();
  const saved = await save(proposal, writerOf(a));
  assert.deepEqual(saved, { status: "saved", sessionId: sessionIdOf(proposal), watch: null });
  const coach = await snapshot(sessionIdOf(proposal));
  const [row] = await database`SELECT user_id, title, performed_at, completed_at, completion_outbox_entry_id, duration_min, notes, session_rpe::float AS session_rpe FROM public.sessions WHERE id = ${sessionIdOf(proposal)}`;
  assert.equal(row!.user_id, a);
  assert.equal(new Date(row!.performed_at as string).toISOString(), "2026-11-24T17:30:00.000Z");
  assert.ok(row!.completed_at);
  assert.equal(row!.completion_outbox_entry_id, proposal);
  assert.equal(row!.notes, "Felt strong");
  assert.equal(coach.session.completed, true);
  assert.equal(coach.session.free, true);
  assert.equal(coach.sets.length, 3 + 3 + 2 + 1);
  assert.deepEqual(coach.movements.map((entry) => entry.slug), ["back-squat-high-bar", "pull-up-overhand", "plank", "sled-push-heavy"]);
  assert.deepEqual(coach.cardio, [{ slug: "bike-outdoor-easy", block_index: 0, modality: "bike", duration_sec: 1200, distance_km: 7.4, avg_hr_bpm: null, rpe: null, notes: null }]);
  // A load they stated is the weight of the set, also on a bodyweight movement, and no external load is set (the free-session card posts the weight only); a hold of their own weight is 0 kg.
  assert.deepEqual(coach.sets.filter((set) => set.slug === "pull-up-overhand").map((set) => [set.weight_kg, set.external_load_kg]), [[10, null], [10, null], [10, null]]);
  assert.deepEqual(coach.sets.filter((set) => set.slug === "plank").map((set) => [set.weight_kg, set.duration_sec, set.reps]), [[0, 45, null], [0, 45, null]]);
  const keyed = plain(await database`SELECT m.slug, s.set_index, s.client_log_id FROM public.set_logs s JOIN public.movements m ON m.id = s.movement_id WHERE s.session_id = ${sessionIdOf(proposal)} ORDER BY m.slug, s.set_index`);
  // Each set takes the next index of the session, in the order the sets were written.
  let next = 0;
  assert.deepEqual(keyed, LOG.exercises.flatMap((exercise, i) => exercise.sets.map((_, j) => ({ slug: exercise.slug, set_index: next++, client_log_id: setClientIdOf(proposal, i, j) }))).sort((x, y) => (x.slug < y.slug ? -1 : x.slug > y.slug ? 1 : x.set_index - y.set_index)));
  said(`saved: session ${row!.title}, ${coach.sets.length} sets, ${coach.cardio.length} cardio block, ${coach.movements.length} session movements, completed, receipt = proposal id, session_rpe ${row!.session_rpe}, duration_min ${row!.duration_min}`);

  // 2. The same workout logged the way the logger logs it: the same rows, but for the keys that make a retry safe. Each set is posted as the logger's cards post it (`SessionLogClient`: the weight and the reps, whatever is not typed is 0 kg;
  // a hold and a carry the way `MovementFocusView` posts them, without the reps) and goes through the port of `addStrengthSet`, so that what is compared is the app's rule and not the coach's writer's.
  const client = asClient(database, a);
  const logger = loggerActions(client);
  const made = (await client.from("sessions").insert({ user_id: a, title: LOG.title }).select("id").single()) as unknown as { data: { id: string } };
  const loggedId = made.data.id;
  const movementIds = Object.fromEntries((await database`SELECT slug, id FROM public.movements WHERE user_id IS NULL AND slug = ANY(${LOG.exercises.map((entry) => entry.slug)}::text[])`).map((entry) => [entry.slug, entry]));
  for (const exercise of LOG.exercises) {
    await client.rpc("add_session_movement", { p_session_id: loggedId, p_movement_id: movementIds[exercise.slug].id, p_user_id: a });
    for (const set of exercise.sets) {
      const card = new FormData();
      card.set("sessionId", loggedId); card.set("movementId", movementIds[exercise.slug].id); card.set("setKind", "main"); card.set("weightKg", String(set.kg ?? 0));
      if (set.reps !== null) card.set("reps", String(set.reps));
      if (set.seconds !== null) card.set("durationSec", String(set.seconds));
      if (set.metres !== null) card.set("distanceM", String(set.metres));
      if (set.rpe !== null) card.set("rpe", String(set.rpe));
      const inserted = (await client.rpc("insert_set_log_with_bw_progress", { p_set_log: addStrengthSetPayload(card) })) as unknown as { error: { message: string } | null };
      assert.equal(inserted.error, null);
    }
  }
  const bike = (await database`SELECT id FROM public.movements WHERE user_id IS NULL AND slug = 'bike-outdoor-easy'`)[0]!.id as string;
  const cardio = new FormData();
  for (const [key, value] of Object.entries({ sessionId: loggedId, movementId: bike, modality: "bike", durationSec: "1200", distanceKm: "7.4", clientLogId: randomUUID() })) cardio.set(key, value);
  assert.deepEqual(await logger.addCardioBlock(cardio), { ok: true });
  assert.deepEqual(await logger.completeSessionResult(loggedId, "Felt strong", null), { ok: true });
  const logged = await snapshot(loggedId);
  assert.deepEqual(coach, logged);
  said("same rows as a logged one: sessions (free, completed, session_rpe, slot), session_movements, set_logs (kind, set_index, weight, external load, reps, time, distance, rpe, no prescription or snapshot), cardio_logs");

  // 3. Saved again, from another tab or after a retry: nothing is written twice.
  const afterFirst = await counts();
  assert.deepEqual(await save(proposal, writerOf(a)), saved);
  assert.deepEqual(await counts(), afterFirst);
  assert.deepEqual(await snapshot(sessionIdOf(proposal)), coach);
  said("saved again: same session, no row more in any table");

  // 4. A save that failed part of the way is finished by the next one.
  for (const step of ["addSets", "addCardio", "complete"] as const) {
    const proposalId = randomUUID();
    const real = writerOf(a);
    let failed = false;
    const flaky: WorkoutWriter = { ...real, [step]: async (...args: unknown[]) => { if (!failed) { failed = true; return false; } return (real[step] as (...rest: unknown[]) => Promise<boolean>)(...args); } } as WorkoutWriter;
    const first = await save(proposalId, flaky);
    assert.equal(first.status, "failed", step);
    const partial = await snapshot(sessionIdOf(proposalId));
    assert.equal(partial.session.completed, false, step);
    assert.deepEqual(await save(proposalId, flaky), { status: "saved", sessionId: sessionIdOf(proposalId), watch: null }, step);
    assert.deepEqual(await snapshot(sessionIdOf(proposalId)), coach, step);
    said(`failed at ${step}, then finished: the session is written once and is the same rows`);
  }

  // 5. Two Saves at once, as from two tabs.
  const raced = randomUUID();
  const both = await Promise.all([save(raced, writerOf(a)), save(raced, writerOf(a))]);
  const statuses = both.map((result) => result.status);
  // A save that lost the race may say it failed (the athlete taps again and it is "already saved"); neither may leave a second session or a second row.
  for (const result of both) assert.ok(result.status === "saved" || result.status === "failed", JSON.stringify(result));
  assert.ok(statuses.includes("saved"), `neither save ended saved: ${statuses.join(", ")}`);
  assert.deepEqual(await save(raced, writerOf(a)), { status: "saved", sessionId: sessionIdOf(raced), watch: null });
  assert.equal((await database`SELECT count(*)::int AS n FROM public.sessions WHERE id = ${sessionIdOf(raced)}`)[0]!.n, 1);
  assert.deepEqual(await snapshot(sessionIdOf(raced)), coach);
  said(`two saves at once: ${statuses.join(" and ")}, then a third: saved; one session, the same rows, no row twice`);

  // 5b. A cardio-only workout with a watch activity of its kind that day: the session is at the activity's start, with its length, and a retry says the same.
  const ridden = randomUUID();
  const ride = await save(ridden, writerOf(a), RIDE, RAW_WATCH);
  assert.deepEqual(ride, { status: "saved", sessionId: sessionIdOf(ridden), watch: { modality: "bike", startedAt: RIDE_STARTED, minutes: 25 } });
  const [rideRow] = await database`SELECT performed_at, duration_min, completed_at IS NOT NULL AS completed FROM public.sessions WHERE id = ${sessionIdOf(ridden)}`;
  assert.equal(new Date(rideRow!.performed_at as string).toISOString(), RIDE_STARTED);
  assert.equal(rideRow!.duration_min, 25);
  assert.equal(rideRow!.completed, true);
  assert.equal((await snapshot(sessionIdOf(ridden))).sets.length, 0);
  const rideRows = await snapshot(sessionIdOf(ridden));
  assert.deepEqual(await save(ridden, writerOf(a), RIDE, RAW_WATCH), ride);
  assert.deepEqual(await snapshot(sessionIdOf(ridden)), rideRows);
  // A save that failed at the completion is finished with the link and the length the stored session has.
  const resumedRide = randomUUID();
  const realRide = writerOf(a);
  let failedRide = false;
  const flakyRide: WorkoutWriter = { ...realRide, complete: async (...args: Parameters<WorkoutWriter["complete"]>) => { if (!failedRide) { failedRide = true; return false; } return realRide.complete(...args); } };
  assert.equal((await save(resumedRide, flakyRide, RIDE, RAW_WATCH)).status, "failed");
  assert.deepEqual(await save(resumedRide, flakyRide, RIDE, RAW_WATCH), { ...ride, sessionId: sessionIdOf(resumedRide) });
  assert.equal((await database`SELECT duration_min FROM public.sessions WHERE id = ${sessionIdOf(resumedRide)}`)[0]!.duration_min, 25);
  // Without the activity the session has the minutes of the ride and is at the time it was told.
  const unlinked = randomUUID();
  assert.deepEqual(await save(unlinked, writerOf(a), RIDE, RAW), { status: "saved", sessionId: sessionIdOf(unlinked), watch: null });
  const [plainRow] = await database`SELECT performed_at, duration_min FROM public.sessions WHERE id = ${sessionIdOf(unlinked)}`;
  assert.equal(new Date(plainRow!.performed_at as string).toISOString(), NOW.toISOString());
  assert.equal(plainRow!.duration_min, 20);
  said("cardio only with a watch activity: performed_at = the activity's start, duration_min = its length, linked; a retry is the same; without the activity: now, the ride's own 20 minutes");

  // 5c. A swim: a free session with one cardio block of modality swim and no movement. The database's own swim guard (`swim_guard_cardio`, migration 0146) runs on that insert.
  const swum = randomUUID();
  const swam = await save(swum, writerOf(a), SWIM, RAW_SWIM);
  assert.deepEqual(swam, { status: "saved", sessionId: sessionIdOf(swum), watch: { modality: "swim", startedAt: SWIM_STARTED, minutes: 40 } });
  const swimSnapshot = await snapshot(sessionIdOf(swum));
  assert.deepEqual(swimSnapshot.cardio, [{ slug: null, block_index: 0, modality: "swim", duration_sec: 1920, distance_km: 1.5, avg_hr_bpm: null, rpe: null, notes: null }]);
  assert.deepEqual([swimSnapshot.session.completed, swimSnapshot.session.free, swimSnapshot.sets.length, swimSnapshot.movements.length], [true, true, 0, 0]);
  const [swimRow] = await database`SELECT performed_at, duration_min, (SELECT count(*)::int FROM public.swim_workouts WHERE session_id = ${sessionIdOf(swum)}) AS planned, (SELECT swim_result IS NULL FROM public.cardio_logs WHERE session_id = ${sessionIdOf(swum)}) AS no_result FROM public.sessions WHERE id = ${sessionIdOf(swum)}`;
  assert.equal(new Date(swimRow!.performed_at as string).toISOString(), SWIM_STARTED);
  assert.deepEqual([swimRow!.duration_min, swimRow!.planned, swimRow!.no_result], [40, 0, true]);
  assert.deepEqual(await save(swum, writerOf(a), SWIM, RAW_SWIM), swam);
  assert.deepEqual(await snapshot(sessionIdOf(swum)), swimSnapshot);
  // The guard stays in force for what it guards: a swimming result on this session, which has no swim workout, is refused.
  const guarded = await asClient(database, a).from("cardio_logs").insert({ session_id: sessionIdOf(swum), block_index: 1, modality: "swimming", duration_sec: 60, swim_result: { not: "a result" } }) as unknown as { error: { message: string } | null };
  assert.ok(guarded.error, "a swimming result on a session with no swim workout was accepted");
  // The row as the region ledger reads it (`cardioLoadQuery`: the columns it selects, as the athlete): no movement and no swim result, so its regions are the modality's.
  const ledgerRows = plain(await database.begin(async (tx) => {
    await tx.unsafe("SET LOCAL ROLE authenticated");
    await tx`SELECT set_config('request.jwt.claims', ${json({ sub: a, role: "authenticated" })}, true)`;
    return tx`SELECT c.session_id, c.duration_sec, c.rpe, c.modality, c.hr_zones, c.swim_result, row_to_json(m) AS movement FROM public.cardio_logs c LEFT JOIN public.movements m ON m.id = c.movement_id WHERE c.session_id = ${sessionIdOf(swum)}`;
  }));
  assert.equal(ledgerRows.length, 1);
  assert.deepEqual([ledgerRows[0].modality, ledgerRows[0].movement, ledgerRows[0].swim_result, ledgerRows[0].duration_sec], ["swim", null, null, 1920]);
  assert.deepEqual(MODALITY_REGION[ledgerRows[0].modality as string], { primaryRegion: "shoulder_scapular", secondaryRegions: ["lumbar_trunk"] });
  said("a swim: one cardio block of modality swim with no movement, the minutes and kilometres, the watch swim's start and length, no swim workout, completed; a retry the same; the swim guard still refuses a swimming result on it; read as the region ledger reads it, its regions are the swim's");

  // 6. Another athlete. The athlete who saved it sees it through the same client, so that what the other cannot see is not an empty database.
  const mine = (await asClient(database, a).from("sessions").select("id").eq("id", sessionIdOf(proposal))) as unknown as { data: Row[] };
  assert.equal(mine.data.length, 1);
  const other = asClient(database, b);
  const theirs = (await other.from("sessions").select("id").eq("id", sessionIdOf(proposal))) as unknown as { data: Row[] };
  assert.equal(theirs.data.length, 0);
  for (const table of ["set_logs", "cardio_logs", "session_movements"]) {
    const seen = (await other.from(table).select("session_id").eq("session_id", sessionIdOf(proposal))) as unknown as { data: Row[] };
    assert.equal(seen.data.length, 0, table);
  }
  const write = (await other.rpc("insert_set_logs_with_bw_progress", { p_set_logs: [{ session_id: sessionIdOf(proposal), movement_id: movementIds["plank"].id, set_kind: "main", reps: 5, weight_kg: 1 }] })) as unknown as { error: { message: string } | null };
  assert.match(write.error?.message ?? "", /Session not found/);
  assert.deepEqual(await loggerActions(other).completeSessionResult(sessionIdOf(proposal), null, null), { error: "Session not found." });
  const anonymous = (await asClient(database, null).from("sessions").select("id")) as unknown as { data: Row[] | null; error: unknown };
  assert.ok(anonymous.error !== null || (anonymous.data ?? []).length === 0);
  said("another athlete: cannot read the session, its sets, cardio or movements, cannot add a set to it or complete it; signed out reads nothing");

  // 7. What was written, table by table, and what completion did at the database.
  const grown = Object.entries(await counts()).filter(([table, n]) => n !== before[table]).map(([table, n]) => `${table} +${n - before[table]!}`);
  said(`tables that grew over the whole rehearsal: ${grown.join(", ")}`);
  const after = await counts();
  for (const table of ["planned_sessions", "region_state", "training_max_suggestions", "training_maxes", "tm_history", "bw_progress", "engine_override_events"]) {
    if (table in after) said(`  ${table}: ${before[table]} -> ${after[table]}`);
  }
  console.log("\nREHEARSAL PASSED");
} finally {
  await database.end();
}
