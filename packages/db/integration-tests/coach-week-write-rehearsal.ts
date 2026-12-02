/**
 * Rehearsal: accepting the coach's layout of a week, against real tables.
 *
 * Nothing else proves the write: the unit tests use a stand-in for the database. This builds a throwaway Postgres database from the repository's own migrations in journal order and the app's seeded movements, then runs
 * the app's own `weekWriter` (apps/web/src/lib/coach/week-writer.ts) against it as a signed-in athlete, and reads the rows back. It checks what the first accepted week does to a finished program of another kind of the
 * athlete's (a review, and only on their word the program is replaced), that the week lands as the coach's program with the sessions the app can run and the dates they fall on, that a request made twice is made once, that
 * a later week is added to the same program, that a week accepted again replaces only what the athlete has not touched, that sessions already planned on a day are asked about first, that a schedule that changed between the read
 * and the write is refused and writes nothing, that a limitation keeps a session out, and that another athlete cannot read or write it.
 *
 * What it runs, and what it does not. Run for real: `weekWriter` and `planWeekWrite` and the schedule functions it calls (`loadTrainingSchedule`, `commitTrainingSchedule`), the app's catalog and limitation checks, and the
 * database's own `independent_program_schedule_commit`, triggers and policies. The writer takes a supabase-js client; here that is a small stand-in (`asClient`) that answers the calls the writer makes with SQL, inside a
 * transaction that does what PostgREST does for a request: `SET LOCAL ROLE authenticated` and the athlete's id in `request.jwt.claims`, so that row-level security and `auth.uid()` are the real ones. Not run: the Next
 * runtime, the coach's page, and the work Next runs after a request.
 *
 * It is not part of CI and is not wired into any workflow. It refuses any host but 127.0.0.1, and it drops and rebuilds the database `coach_week_rehearsal` on that server every run.
 *
 * To run it without Docker (what was done): in a directory outside the repository run `npm i embedded-postgres`, and start a server from a short script:
 *     const pg = new EmbeddedPostgres({ databaseDir, user: "postgres", password: "rehearsal", port: 54329, persistent: false }); await pg.initialise(); await pg.start();
 * then, from packages/db:
 *     COACH_WEEK_ADMIN_URL=postgres://postgres:rehearsal@127.0.0.1:54329/postgres npx tsx --tsconfig ../../apps/web/tsconfig.json integration-tests/coach-week-write-rehearsal.ts
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { movements } from "../src/schema/movements.ts";
import { SEED_MOVEMENTS } from "../seeds/movements.ts";
import type { WeekLayout } from "../../../apps/web/src/lib/coach/week-layout.ts";
import type { CoachPart } from "../../../apps/web/src/lib/coach/session-parts.ts";

// The app's modules are CommonJS to Node, whose named imports do not see through to what they export: they are read from the module itself.
const app = async <T>(path: string): Promise<T> => { const loaded = (await import(path)) as { default?: T } & T; return loaded.default ?? loaded; };
const { weekWriter } = await app<typeof import("../../../apps/web/src/lib/coach/week-writer.ts")>("../../../apps/web/src/lib/coach/week-writer.ts");
const { scheduleRequestId } = await app<typeof import("../../../apps/web/src/lib/schedule/storage.ts")>("../../../apps/web/src/lib/schedule/storage.ts");
const { programDaysFromExport } = await app<typeof import("../../../apps/web/src/lib/coach/layout-lived.ts")>("../../../apps/web/src/lib/coach/layout-lived.ts");
const { programFactsFromExport } = await app<typeof import("../../../apps/web/src/lib/coach/program-facts.ts")>("../../../apps/web/src/lib/coach/program-facts.ts");

const DATABASE = "coach_week_rehearsal";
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
    GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
  `);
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
      // What PostgREST sends is JSON.
      return { rows: JSON.parse(json(rows)) as Row[], error: null };
    } catch (error) {
      const failure = error as { message: string; code?: string };
      if (process.env.COACH_WEEK_VERBOSE) console.error(`  sql error (${userId ? "athlete" : "signed out"}): ${failure.code ?? ""} ${failure.message}`);
      return { rows: [], error: { message: failure.message, ...(failure.code ? { code: failure.code } : {}) } };
    }
  };
  const from = (table: string) => {
    let op: "select" | "update" = "select";
    let columns = "*";
    let returning: string | null = null;
    let payload: Row = {};
    let shape: "many" | "maybe" = "many";
    const where: string[] = [];
    const params: unknown[] = [];
    const bind = (value: unknown): string => { params.push(value); return `$${params.length}`; };
    const execute = async () => {
      let query: string;
      if (op === "update") {
        const keys = Object.keys(payload);
        query = `UPDATE public.${table} SET ${keys.map((key) => `${key} = ${bind(payload[key])}`).join(", ")}${where.length ? ` WHERE ${where.join(" AND ")}` : ""}${returning ? ` RETURNING ${returning}` : ""}`;
      } else {
        query = `SELECT ${columns} FROM public.${table}${where.length ? ` WHERE ${where.join(" AND ")}` : ""}`;
      }
      const { rows, error } = await run(query, params);
      if (error) return { data: null, error };
      if (shape === "maybe") return rows.length <= 1 ? { data: rows[0] ?? null, error: null } : { data: null, error: { message: "more than one row", code: "PGRST116" } };
      return { data: op === "select" || returning ? rows : null, error: null };
    };
    const api = {
      select(cols = "*") { if (op === "select") columns = cols; else returning = cols; return api; },
      update(row: Row) { op = "update"; payload = row; return api; },
      is(column: string, value: null) { where.push(`${column} IS ${value === null ? "NULL" : String(value)}`); return api; },
      in(column: string, values: unknown[]) { where.push(`${column} = ANY(${bind(values)}::text[])`); return api; },
      eq(column: string, value: unknown) { where.push(`${column} = ${bind(value)}`); return api; },
      maybeSingle: () => { shape = "maybe"; return execute(); },
      then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => execute().then(resolve, reject),
    };
    return api;
  };
  // What PostgREST answers for a function that returns one value is that value.
  const rpc = async (name: string, args: Row = {}) => {
    const keys = Object.keys(args);
    const { rows, error } = await run(`SELECT public.${name}(${keys.map((key, i) => `${key} => $${i + 1}`).join(", ")}) AS value`, keys.map((key) => args[key]));
    return { data: error ? null : rows[0]?.["value"] ?? null, error };
  };
  return { from, rpc } as unknown as SupabaseClient;
}

const lift = (slug: string, extra: Partial<Extract<CoachPart, { kind: "movement" }>> = {}): CoachPart => ({ kind: "movement", slug, role: "accessory", sets: 3, reps: "8", ...extra });
const BENCH: CoachPart[] = [lift("bench-press-flat", { role: "main", reps: "5", load: "75%", restSeconds: 150 }), lift("leg-press-45", { load: "RIR 2" })];
const LOWER: CoachPart[] = [lift("back-squat-high-bar", { role: "main", reps: "5", load: "80%" }), lift("pull-up-overhand")];
const STATIONS: CoachPart[] = [{ kind: "circuit", name: "Carry", rounds: 4, movements: [{ slug: "sled-drag-light", metres: 10 }, { slug: "farmer-carry-db", metres: 30, load: "24 kg" }] }];
const empty = { Mon: [], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [] };
const session = (modality: WeekLayout["days"]["Mon"][number]["modality"], title: string, extra: Partial<WeekLayout["days"]["Mon"][number]> = {}) => ({ modality, title, minutes: 45, intensity: "moderate" as const, ...extra });
const weekOf = (weekStart: string, days: Partial<WeekLayout["days"]>): WeekLayout => ({ weekStart, reasons: [], days: { ...empty, ...days } });

// The athlete's week of 30 November, laid out on Wednesday 2 December: a run someone else sets, strength and HYROX sessions, a ride, a swim, and mobility.
const WEEK1 = "2026-11-30";
const LAYOUT1 = weekOf(WEEK1, {
  Mon: [session("run", "Runna run", { held: true })], Tue: [session("strength", "Upper", { parts: BENCH })], Wed: [session("bike", "Easy ride", { steps: ["60 min easy"] })],
  Thu: [session("hyrox", "Stations", { parts: STATIONS })], Fri: [session("swim", "Easy swim", { steps: ["30 min easy"] })],
  Sat: [session("strength", "Lower", { parts: LOWER }), session("hyrox", "Stations again", { parts: STATIONS })], Sun: [session("mobility", "Mobility", { steps: ["20 min"] })],
});
const TODAY = "2026-12-02";

const url = await prepare(process.env.COACH_WEEK_ADMIN_URL ?? "");
// Dates are text, as PostgREST sends them.
const database = postgres(url, { max: 6, onnotice: () => {}, types: { date: { to: 1082, from: [1082], serialize: (value: unknown) => String(value), parse: (value: string) => value } } });
const say = (line: string) => console.log(line);

try {
  const [a, b] = [randomUUID(), randomUUID()];
  await database`INSERT INTO auth.users(id) VALUES (${a}), (${b})`;
  const [{ version }] = await database<{ version: string }[]>`SELECT version()`;
  say(`server: ${version.split(",")[0]}`);

  // The athlete's program from before: a finished program of the builder, the only active one of its kind.
  // The block and its instance are made in one transaction: the database defers its check that a program has exactly one instance to the end of it.
  const old = await database.begin(async (tx) => {
    const [made] = await tx<{ id: string }[]>`
      INSERT INTO public.training_blocks(user_id, program_id, program_family, program_kind, started_on, weeks, status, days_per_week, day_index_overrides, cardio_source, allows_two_a_days, accessory_volume, notes)
      VALUES (${a}, 'authored', 'hybrid', 'hybrid', '2026-10-19', 6, 'active', 4, ${tx.json({ days: [0, 2, 4, 5], twoADay: false })}, 'internal', false, 'medium', 'Hybrid block') RETURNING id`;
    await tx`INSERT INTO public.program_instances(user_id, program_id, program_family, display_name, customization_version, instance, setup_input, block_id, status)
      VALUES (${a}, 'authored', 'hybrid', 'Hybrid block', 1, ${tx.json({ activity: "hybrid", name: "Hybrid block" })}, '{}'::jsonb, ${made!.id}, 'active')`;
    await tx`INSERT INTO public.planned_sessions(block_id, user_id, week_index, day_index, slot, title, role, prescription, session_modality, effective_stress_load)
      VALUES (${made!.id}, ${a}, 5, 5, 'single', 'Last session', 'strength', ${tx.json({ items: [] })}, 'strength', 1)`;
    return made!;
  });

  const plain = <T>(value: T): T => JSON.parse(json(value)) as T;
  const coachBlock = async (user: string) => plain(await database`SELECT id, program_id, program_family, program_kind, started_on, weeks, days_per_week, day_index_overrides, status::text AS status, allows_two_a_days, notes FROM public.training_blocks WHERE user_id = ${user} AND program_id = 'coach' ORDER BY created_at`) as unknown as Row[];
  const rowsOf = async (blockId: string) => plain(await database`SELECT id, week_index, day_index, slot::text AS slot, title, role, session_modality, prescription, notes, completed_session_id, skipped_at FROM public.planned_sessions WHERE block_id = ${blockId} ORDER BY week_index, day_index, slot`) as unknown as Row[];
  const brief = (rows: Row[]) => rows.map((row) => `${row["week_index"]}.${row["day_index"]}.${row["slot"]} ${row["title"]}`);
  const writer = (user: string, wrap?: (client: SupabaseClient) => SupabaseClient) => { const client = asClient(database, user); return weekWriter(wrap ? wrap(client) : client, user); };

  // 1. The first accepted week finds a program of the same kind that is not the coach's: it asks, and writes nothing.
  const first = randomUUID();
  const asked = await writer(a).write({ proposalId: first, layout: LAYOUT1, today: TODAY });
  assert.equal(asked.status, "review");
  assert.ok(asked.status === "review");
  assert.equal(asked.replaces, "Hybrid block");
  assert.equal(asked.replacesBlockId, old.id);
  assert.deepEqual(asked.overlaps, []);
  assert.deepEqual(await coachBlock(a), []);
  assert.equal((await database`SELECT status::text AS status FROM public.training_blocks WHERE id = ${old.id}`)[0]!["status"], "active");
  say("review: replaces 'Hybrid block', nothing written");

  // Without the athlete's word for the replacement, or on a schedule that is not the one they were shown, it asks again.
  const stillAsks = async (confirm: Parameters<ReturnType<typeof writer>["write"]>[0]["confirm"]) => (await writer(a).write({ proposalId: first, layout: LAYOUT1, today: TODAY, ...(confirm ? { confirm } : {}) })).status;
  assert.equal(await stillAsks({ revision: asked.revision }), "review");
  assert.equal(await stillAsks({ replaceBlockId: old.id }), "review");
  assert.equal(await stillAsks({ replaceBlockId: old.id, revision: "0".repeat(32) }), "review");
  assert.equal(await stillAsks({ replaceBlockId: randomUUID(), revision: asked.revision }), "review");
  assert.deepEqual(await coachBlock(a), []);

  // 2. Confirmed, it replaces the finished program and writes the week: Monday's run is set elsewhere, Tuesday has gone, and the ride, swim and mobility have steps and no exercises.
  const confirm = { replaceBlockId: old.id, revision: asked.revision };
  const written = await writer(a).write({ proposalId: first, layout: LAYOUT1, today: TODAY, confirm });
  assert.equal(written.status, "written");
  assert.ok(written.status === "written");
  assert.deepEqual(written.added, [{ date: "2026-12-03", title: "Stations" }, { date: "2026-12-05", title: "Lower" }, { date: "2026-12-05", title: "Stations again" }]);
  assert.deepEqual(written.notAdded, [{ modality: "bike", count: 1 }, { modality: "mobility", count: 1 }, { modality: "run", count: 1 }, { modality: "swim", count: 1 }]);
  const [block] = await coachBlock(a);
  assert.ok(block);
  assert.deepEqual({ program_id: block!["program_id"], family: block!["program_family"], kind: block!["program_kind"], started_on: block!["started_on"], weeks: block!["weeks"], status: block!["status"], two: block!["allows_two_a_days"], notes: block!["notes"] },
    { program_id: "coach", family: "coach", kind: "hybrid", started_on: "2026-11-30", weeks: 1, status: "active", two: true, notes: "Coach plan" });
  assert.deepEqual(block!["day_index_overrides"], { days: [3, 5], twoADay: true });
  assert.equal(block!["days_per_week"], 2);
  assert.equal((await database`SELECT status::text AS status, ended_at IS NOT NULL AS ended FROM public.training_blocks WHERE id = ${old.id}`)[0]!["status"], "archived");
  const week1 = await rowsOf(block!["id"] as string);
  assert.deepEqual(brief(week1), ["0.3.single Stations", "0.5.am Lower", "0.5.pm Stations again"]);
  assert.deepEqual(week1.map((row) => row["role"]), ["strength", "strength", "strength"]);
  const lower = week1[1]!["prescription"] as { programRef: string; items: { percentTm?: number; movementSlug?: string; meta?: { programLoadBasis?: unknown } }[]; meta: { coachSession: Row } };
  assert.equal(lower.programRef, `coach:${WEEK1}:Sat:am`);
  assert.deepEqual(lower.meta.coachSession, { weekStart: WEEK1, day: "Sat", minutes: 45, intensity: "moderate", modality: "strength", proposalId: first });
  const squat = lower.items.find((item) => item.movementSlug === "back-squat-high-bar");
  assert.equal(squat?.percentTm, 80);
  assert.ok(squat?.meta?.programLoadBasis, "a percentage load carries the basis the database requires");
  const [instance] = await database`SELECT program_id, instance, status::text AS status FROM public.program_instances WHERE block_id = ${block!["id"] as string}`;
  assert.deepEqual({ program_id: instance!["program_id"], status: instance!["status"] }, { program_id: "coach", status: "active" });
  assert.deepEqual(instance!["instance"], { version: 2, source: "coach-weeks" });
  assert.equal((await database`SELECT count(*)::int AS n FROM public.engine_override_events WHERE id = ${scheduleRequestId({ kind: "coach-week", proposalId: first })}`)[0]!["n"], 1);
  say(`written: ${brief(week1).join("; ")}; old program archived; instance ${json(instance!["instance"])}`);

  // 3. The same proposal again writes nothing twice, and says it was written.
  assert.deepEqual(await writer(a).write({ proposalId: first, layout: LAYOUT1, today: TODAY }), { status: "written", added: null, notAdded: [] });
  assert.equal((await coachBlock(a)).length, 1);
  assert.equal((await rowsOf(block!["id"] as string)).length, 3);
  say("replay: one block, three rows, receipt found");

  // 4. A later week is added to the same program, in its own week, with no question: it is the coach's own.
  const WEEK2 = "2026-12-07";
  const second = randomUUID();
  const next = await writer(a).write({ proposalId: second, layout: weekOf(WEEK2, { Tue: [session("strength", "Upper", { parts: BENCH })], Thu: [session("strength", "Lower", { parts: LOWER })] }), today: TODAY });
  assert.equal(next.status, "written");
  assert.deepEqual((await coachBlock(a)).map((row) => [row["id"], row["weeks"], row["days_per_week"]]), [[block!["id"], 2, 3]]);
  assert.deepEqual(brief(await rowsOf(block!["id"] as string)), ["0.3.single Stations", "0.5.am Lower", "0.5.pm Stations again", "1.1.single Upper", "1.3.single Lower"]);
  say("later week: same block, weeks 2, rows added at week 1");

  // 5. A week accepted again: what the athlete has not touched is replaced, what they have is kept, and the other week is left alone.
  const before = await rowsOf(block!["id"] as string);
  const thursday = before.find((row) => row["title"] === "Stations")!;
  const mine = asClient(database, a);
  assert.equal(((await mine.from("planned_sessions").update({ notes: "Felt the grip" }).eq("id", thursday["id"]).select("id")) as unknown as { data: Row[] }).data.length, 1);
  const third = randomUUID();
  const again = await writer(a).write({
    proposalId: third, today: TODAY,
    layout: weekOf(WEEK1, { Thu: [session("hyrox", "Stations, changed", { parts: STATIONS })], Fri: [session("strength", "Upper two", { parts: BENCH })], Sat: [session("strength", "Lower again", { parts: LOWER })] }),
  });
  assert.equal(again.status, "written");
  const after = await rowsOf(block!["id"] as string);
  assert.deepEqual(brief(after), ["0.3.single Stations", "0.4.single Upper two", "0.5.single Lower again", "1.1.single Upper", "1.3.single Lower"]);
  assert.equal(after.find((row) => row["title"] === "Stations")!["id"], thursday["id"], "the session they wrote on is the same row");
  assert.equal(after.find((row) => row["title"] === "Stations")!["notes"], "Felt the grip");
  assert.deepEqual(after.filter((row) => row["week_index"] === 1).map((row) => row["id"]), before.filter((row) => row["week_index"] === 1).map((row) => row["id"]));
  assert.deepEqual((await coachBlock(a)).map((row) => row["weeks"]), [2]);
  say(`accepted again: ${brief(after).join("; ")}`);

  // 6. Sessions already on a day are asked about first, and only the athlete's word lets the week go on them.
  await database`INSERT INTO public.sessions(user_id, title, performed_at) VALUES (${a}, 'Gym', '2026-12-14T08:00:00Z')`;
  const WEEK3 = "2026-12-14";
  const LAYOUT3 = weekOf(WEEK3, { Mon: [session("strength", "Upper", { parts: BENCH })], Wed: [session("strength", "Lower", { parts: LOWER })] });
  const fourth = randomUUID();
  const overlapping = await writer(a).write({ proposalId: fourth, layout: LAYOUT3, today: TODAY });
  assert.ok(overlapping.status === "review");
  assert.equal(overlapping.replaces, null);
  assert.deepEqual(overlapping.overlaps, [{ date: "2026-12-14", title: "Gym" }]);
  assert.equal((await writer(a).write({ proposalId: fourth, layout: LAYOUT3, today: TODAY, confirm: { revision: overlapping.revision } })).status, "review");
  assert.equal((await rowsOf(block!["id"] as string)).length, 5);
  const accepted = await writer(a).write({ proposalId: fourth, layout: LAYOUT3, today: TODAY, confirm: { revision: overlapping.revision, acceptOverlap: true } });
  assert.equal(accepted.status, "written");
  assert.deepEqual(brief(await rowsOf(block!["id"] as string)).slice(-2), ["2.0.single Upper", "2.2.single Lower"]);
  say("overlap: asked, refused without the athlete's word, written with it");

  // 7. A schedule that changes between the read and the write is refused by the database, and nothing is written; the week can then be accepted again.
  const WEEK4 = "2026-12-21";
  const LAYOUT4 = weekOf(WEEK4, { Tue: [session("strength", "Upper", { parts: BENCH })] });
  const racing = (client: SupabaseClient): SupabaseClient => ({
    ...client,
    from: client.from.bind(client),
    rpc: async (name: string, args?: Row) => {
      if (name === "independent_program_schedule_commit") await database`INSERT INTO public.sessions(user_id, title, performed_at) VALUES (${a}, 'Raced in', '2027-02-01T08:00:00Z')`;
      return client.rpc(name, args);
    },
  }) as unknown as SupabaseClient;
  const fifth = randomUUID();
  const rowsBefore = (await rowsOf(block!["id"] as string)).length;
  assert.deepEqual(await writer(a, racing).write({ proposalId: fifth, layout: LAYOUT4, today: TODAY }), { status: "failed" });
  assert.equal((await rowsOf(block!["id"] as string)).length, rowsBefore);
  assert.equal((await database`SELECT count(*)::int AS n FROM public.engine_override_events WHERE id = ${scheduleRequestId({ kind: "coach-week", proposalId: fifth })}`)[0]!["n"], 0);
  assert.equal((await writer(a).write({ proposalId: fifth, layout: LAYOUT4, today: TODAY })).status, "written");
  assert.equal((await rowsOf(block!["id"] as string)).length, rowsBefore + 1);
  say("schedule changed under the write: refused, nothing written; accepted again, written");

  // 8. A limitation keeps a session out, and the rest of the week goes in.
  const [legPress] = await database<{ id: string }[]>`SELECT id FROM public.movements WHERE user_id IS NULL AND slug = 'leg-press-45'`;
  await database`INSERT INTO public.limitations(user_id, severity, kind, affected_movement_ids) VALUES (${a}, 'moderate', 'knee', ${[legPress!.id]}::uuid[])`;
  const WEEK5 = "2026-12-28";
  const limited = await writer(a).write({ proposalId: randomUUID(), today: TODAY, layout: weekOf(WEEK5, { Mon: [session("strength", "Upper", { parts: BENCH })], Wed: [session("strength", "Lower", { parts: LOWER })] }) });
  assert.ok(limited.status === "written");
  assert.deepEqual(limited.added.map((entry) => entry.title), ["Lower"]);
  assert.deepEqual(limited.notAdded, [{ modality: "strength", count: 1 }]);
  say("limitation: the session with the blocked movement is left out and counted");

  // 9. What the coach reads of the athlete's programs does not include its own, and the program is not another athlete's to see or write.
  const raw = {
    exported_at: "2026-12-02T10:00:00Z", profile: {}, sessions: [],
    training_blocks: plain(await database`SELECT * FROM public.training_blocks WHERE user_id = ${a}`) as unknown as Row[],
    planned_sessions: plain(await database`SELECT * FROM public.planned_sessions WHERE user_id = ${a}`) as unknown as Row[],
    program_instances: plain(await database`SELECT * FROM public.program_instances WHERE user_id = ${a}`) as unknown as Row[],
  };
  assert.deepEqual(programFactsFromExport(raw), []);
  assert.deepEqual(programDaysFromExport(raw, WEEK2), []);
  const theirs = asClient(database, b);
  for (const table of ["training_blocks", "planned_sessions", "program_instances", "engine_override_events"]) {
    assert.deepEqual(((await theirs.from(table).select("id")) as unknown as { data: Row[] }).data, [], `${table} is not readable by another athlete`);
  }
  const signedOut = ((await asClient(database, null).from("planned_sessions").select("id")) as unknown as { data: Row[] | null }).data;
  assert.ok(signedOut === null || signedOut.length === 0, "nothing is readable signed out");
  const others = await writer(b).write({ proposalId: randomUUID(), layout: LAYOUT1, today: TODAY });
  assert.ok(others.status === "written");
  assert.equal((await coachBlock(b)).length, 1);
  assert.equal((await coachBlock(a)).length, 1);
  assert.equal((await rowsOf((await coachBlock(a))[0]!["id"] as string)).filter((row) => row["week_index"] === 0).length, 3);
  say("isolation: nothing of A's is visible to B or signed out; B's own week is its own block");

  // 10. A program settles when every session in it is done or skipped, as any program does: the next accepted week then starts a new coach program, with no question, since nothing is active to replace.
  await database`UPDATE public.training_blocks SET status = 'completed', completed_at = now(), ended_at = now() WHERE user_id = ${b} AND program_id = 'coach'`;
  const settled = await writer(b).write({ proposalId: randomUUID(), layout: weekOf(WEEK2, { Tue: [session("strength", "Upper", { parts: BENCH })] }), today: TODAY });
  assert.ok(settled.status === "written");
  assert.deepEqual((await coachBlock(b)).map((row) => [row["status"], row["started_on"], row["weeks"]]), [["completed", WEEK1, 1], ["active", WEEK2, 1]]);
  // A single training day is no figure the database takes for days a week: it is left unsaid.
  assert.equal((await coachBlock(b))[1]!["days_per_week"], null);
  say("settled program: the next week starts a new coach program, no question");

  say("PASS");
} finally {
  await database.end();
}
