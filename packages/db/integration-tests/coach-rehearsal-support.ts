/**
 * What the rehearsals of the coach's writes share: a throwaway Postgres database built from the repository's own migrations, and a stand-in for the supabase-js client that answers the calls the app makes with SQL.
 * Nothing here runs in CI. It refuses any host but 127.0.0.1.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { movements } from "../src/schema/movements";
import { SEED_MOVEMENTS } from "../seeds/movements";

const json = JSON.stringify;
type Row = Record<string, unknown>;

function bind(params: unknown[], value: unknown): string {
  const placeholder = `$${params.length + 1}`;
  if (value !== null && typeof value === "object") {
    // Bind encoded JSON as text so the driver does not infer a second JSON encoding.
    params.push(json(value));
    return `${placeholder}::text::jsonb`;
  }
  params.push(value);
  return placeholder;
}

/** A database with the app's own schema: synthetic Supabase auth, every migration in journal order, and the seeded movements. It is dropped and made again on the server named by `adminUrl`. */
export async function prepare(adminUrl: string, name: string): Promise<string> {
  const admin = new URL(adminUrl);
  assert.equal(admin.hostname, "127.0.0.1", "the rehearsal only runs against a local database");
  const root = postgres(adminUrl, { max: 1, onnotice: () => {} });
  // The roles the migrations make belong to the server and not to the database: a rehearsal's database that still holds objects of them keeps the role from being dropped, so every rehearsal's database is dropped first.
  for (const { datname } of await root<{ datname: string }[]>`SELECT datname FROM pg_database WHERE datname LIKE 'coach\_%\_rehearsal'`) await root.unsafe(`DROP DATABASE IF EXISTS ${datname} WITH (FORCE)`);
  await root.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await root.unsafe("DROP ROLE IF EXISTS swim_writer");
  await root.unsafe(`CREATE DATABASE ${name} ENCODING 'UTF8' TEMPLATE template0 LC_COLLATE 'C' LC_CTYPE 'C'`);
  await root.end();
  admin.pathname = `/${name}`;
  const url = admin.toString();
  const database = postgres(url, { max: 2, onnotice: () => {} });
  try { await migrateRehearsal(database); }
  finally { await database.end(); }
  return url;
}

/** Provision one uniquely named database without deleting existing databases or roles. */
export async function freshCoachRehearsal(adminUrl: string, expectedDataDirectory?: string) {
  const admin = new URL(adminUrl);
  assert.equal(admin.hostname, "127.0.0.1", "the rehearsal only runs against a local database");
  assert.equal(admin.pathname, "/postgres", "use the maintenance database of a fresh cluster");
  const root = postgres(adminUrl, { max: 1, onnotice: () => {} });
  const name = `coach_sim_${randomUUID().replaceAll("-", "")}`;
  let created = false;
  const close = async () => {
    try { if (created) await root`DROP DATABASE ${root(name)} WITH (FORCE)`; }
    finally { await root.end(); }
  };
  try {
    if (expectedDataDirectory !== undefined) {
      const [identity] = await root`SELECT current_setting('data_directory') AS directory, inet_server_addr()::text AS address`;
      assert.equal(identity?.directory, expectedDataDirectory, "unexpected rehearsal data directory");
      assert.equal(identity?.address, "127.0.0.1/32", "the rehearsal database must be on loopback");
    }
    const [existing] = await root`SELECT EXISTS (SELECT 1 FROM pg_database
      WHERE datname NOT IN ('postgres','template0','template1')) OR
      EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'swim_writer') AS present`;
    assert.equal(existing?.present, false, "use a dedicated, freshly initialized rehearsal cluster");
    await root`CREATE DATABASE ${root(name)} ENCODING 'UTF8' TEMPLATE template0 LC_COLLATE 'C' LC_CTYPE 'C'`;
    created = true;
    admin.pathname = `/${name}`;
    const database = postgres(admin.toString(), {
      max: 4, onnotice: () => {},
      types: { date: { to: 1082, from: [1082], serialize: String, parse: (value: string) => value } },
    });
    try {
      await migrateRehearsal(database);
      // Supabase's service role has table privileges in addition to its RLS bypass.
      await database`GRANT SELECT, INSERT, UPDATE, DELETE ON public.coach_state, public.coach_runs, public.coach_memory TO service_role`;
      return { database, close: async () => { try { await database.end(); } finally { await close(); } } };
    } catch (error) {
      await database.end();
      throw error;
    }
  } catch (error) {
    await close();
    throw error;
  }
}

async function migrateRehearsal(database: postgres.Sql) {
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
}

/** What PostgREST does for a request, in a transaction: the role of the athlete, and their id where `auth.uid()` reads it. */
export function asClient(database: postgres.Sql, userId: string | null, options: { service?: boolean; now?: () => Date } = {}): SupabaseClient {
  const role = options.service ? "service_role" : userId ? "authenticated" : "anon";
  const run = async (query: string, params: unknown[]): Promise<{ rows: Row[]; error: { message: string; code?: string } | null }> => {
    try {
      const rows = await database.begin(async (tx) => {
        await tx.unsafe(`SET LOCAL ROLE ${role}`);
        await tx`SELECT set_config('request.jwt.claims', ${json({ ...(userId ? { sub: userId } : {}), role })}, true)`;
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
    let op: "select" | "insert" | "update" | "delete" = "select";
    let columns = "*";
    let returning: string | null = null;
    let payload: Row = {};
    let shape: "many" | "maybe" | "single" = "many";
    let conflict: string | undefined;
    const order: string[] = [];
    let limit = "";
    let offset = "";
    const where: string[] = [];
    const params: unknown[] = [];
    const param = (value: unknown) => bind(params, value);
    const field = (column: string) => {
      assert.match(column, /^[a-z_]\w*(?:->\d+)?(?:->>[a-zA-Z_]\w*)?$/);
      return column.replace(/->>(\w+)$/, "->>'$1'");
    };
    const execute = async () => {
      let query: string;
      const keys = Object.keys(payload);
      const filter = where.length ? ` WHERE ${where.join(" AND ")}` : "";
      if (op === "update") {
        query = `UPDATE public.${table} SET ${keys.map((key) => `${key} = ${param(payload[key])}`).join(", ")}${filter}${returning ? ` RETURNING ${returning}` : ""}`;
      } else if (op === "insert") {
        const upsert = conflict ? ` ON CONFLICT (${conflict}) DO UPDATE SET ${keys.filter((key) => key !== conflict).map((key) => `${key} = EXCLUDED.${key}`).join(", ")}` : "";
        query = `INSERT INTO public.${table} (${keys.join(", ")}) VALUES (${keys.map((key) => param(payload[key])).join(", ")})${upsert}${returning ? ` RETURNING ${returning}` : ""}`;
      } else if (op === "delete") {
        assert.ok(filter, "unfiltered rehearsal delete");
        query = `DELETE FROM public.${table}${filter}${returning ? ` RETURNING ${returning}` : ""}`;
      } else {
        const movementJoin = columns.includes("movement:movements(");
        const selected = columns
          .replace("*, movement:movements(slug, display_name)", "base.*, (SELECT jsonb_build_object('slug', m.slug, 'display_name', m.display_name) FROM public.movements m WHERE m.id = base.movement_id) AS movement")
          .replace("movement:movements(id, slug, display_name)", "(SELECT jsonb_build_object('id', m.id, 'slug', m.slug, 'display_name', m.display_name) FROM public.movements m WHERE m.id = base.movement_id) AS movement")
          .replace("movement:movements(id, slug, display_name, is_compound)", "(SELECT jsonb_build_object('id', m.id, 'slug', m.slug, 'display_name', m.display_name, 'is_compound', m.is_compound) FROM public.movements m WHERE m.id = base.movement_id) AS movement")
          .replace(/\b(lap(\d+)(splitType|noOfSplits|duration|distance)):summary->laps->\2->\3\b/g, `summary->'laps'->$2->'$3' AS "$1"`)
          .replace(/\b([a-zA-Z]+):summary->\1\b/g, `summary->'$1' AS "$1"`)
          .replace(/\b([a-zA-Z]+):target_performance->\1\b/g, `target_performance->'$1' AS "$1"`)
          .replace(/\b([a-zA-Z]+):target_performance->lifts->\1\b/g, `target_performance->'lifts'->'$1' AS "$1"`)
          .replace("budget:definition->issued->budget->minutes", `definition->'issued'->'budget'->'minutes' AS "budget"`)
          .replace("quickFormat:prescription->meta->hyroxQuickFormat", `prescription->'meta'->'hyroxQuickFormat' AS "quickFormat"`)
          .replace(/\bhead(Sport|Lifts):prescription->meta->headCoach->item->(sport|lifts)\b/g, `prescription->'meta'->'headCoach'->'item'->'$2' AS "head$1"`);
        query = `SELECT ${selected} FROM public.${table}${movementJoin ? " base" : ""}${filter}${order.length ? ` ORDER BY ${order.join(", ")}` : ""}${limit}${offset}`;
      }
      const { rows, error } = await run(query, params);
      if (error) return { data: null, error };
      if (shape === "maybe") return rows.length <= 1 ? { data: rows[0] ?? null, error: null } : { data: null, error: { message: "more than one row", code: "PGRST116" } };
      if (shape === "single") return rows.length === 1 ? { data: rows[0], error: null } : { data: null, error: { message: "not exactly one row", code: "PGRST116" } };
      return { data: op === "select" || returning ? rows : null, error: null };
    };
    const api = {
      select(cols = "*") { if (op === "select") columns = cols; else returning = cols; return api; },
      insert(row: Row) {
        op = "insert";
        const dateField = table === "coach_memory" ? "recorded_at" : ["coach_proposals", "coach_runs"].includes(table) ? "created_at" : undefined;
        payload = options.now && dateField ? { [dateField]: options.now().toISOString(), ...row } : row;
        return api;
      },
      upsert(row: Row, opts: { onConflict: string }) { conflict = field(opts.onConflict); return api.insert(row); },
      update(row: Row) { op = "update"; payload = row; return api; },
      delete() { op = "delete"; return api; },
      is(column: string, value: null) { assert.equal(value, null); where.push(`${field(column)} IS NULL`); return api; },
      contains(column: string, value: Row) { where.push(`${field(column)} @> ${param(value)}`); return api; },
      not(column: string, operator: string, value: null) {
        assert.ok(operator === "is" && value === null, "the stand-in answers not(column, 'is', null) only");
        where.push(`${column.replace(/^summary->laps->(\d+)$/, "summary->'laps'->$1")} IS NOT NULL`);
        return api;
      },
      in(column: string, values: unknown[]) { where.push(`(${field(column)})::text = ANY(ARRAY[${values.map((value) => param(value === null ? null : String(value))).join(", ")}]::text[])`); return api; },
      eq(column: string, value: unknown) { where.push(`${field(column)} = ${param(value)}`); return api; },
      neq(column: string, value: unknown) { where.push(`${field(column)} <> ${param(value)}`); return api; },
      gte(column: string, value: unknown) { where.push(`${column} >= ${param(value)}`); return api; },
      lt(column: string, value: unknown) { where.push(`${column} < ${param(value)}`); return api; },
      lte(column: string, value: unknown) { where.push(`${column} <= ${param(value)}`); return api; },
      order(column: string, options: { ascending?: boolean } = {}) { order.push(`${field(column)} ${options.ascending === false ? "DESC" : "ASC"}`); return api; },
      limit(count: number) { limit = ` LIMIT ${Number(count)}`; return api; },
      range(from: number, to: number) {
        assert.ok(Number.isSafeInteger(from) && Number.isSafeInteger(to) && from >= 0 && to >= from, "invalid page");
        limit = ` LIMIT ${to - from + 1}`;
        offset = ` OFFSET ${from}`;
        return api;
      },
      abortSignal(signal: AbortSignal) { signal.throwIfAborted(); return api; },
      maybeSingle: () => { shape = "maybe"; return execute(); },
      single: () => { shape = "single"; return execute(); },
      then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => execute().then(resolve, reject),
    };
    return api;
  };
  // What PostgREST answers for a function that returns one value is that value.
  const rpc = (name: string, args: Row = {}) => {
    const execute = async () => {
      const params: unknown[] = [];
      const bindings = Object.entries(args).map(([key, value]) => `${key} => ${bind(params, value)}`);
      const { rows, error } = await run(`SELECT public.${name}(${bindings.join(", ")}) AS value`, params);
      return { data: error ? null : rows[0]?.["value"] ?? null, error };
    };
    return {
      abortSignal(signal: AbortSignal) { signal.throwIfAborted(); return this; },
      then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => execute().then(resolve, reject),
    };
  };
  return { from, rpc } as unknown as SupabaseClient;
}
