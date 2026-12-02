/**
 * What the rehearsals of the coach's writes share: a throwaway Postgres database built from the repository's own migrations, and a stand-in for the supabase-js client that answers the calls the app makes with SQL.
 * Nothing here runs in CI. It refuses any host but 127.0.0.1.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { movements } from "../src/schema/movements.ts";
import { SEED_MOVEMENTS } from "../seeds/movements.ts";

const json = JSON.stringify;
type Row = Record<string, unknown>;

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
export function asClient(database: postgres.Sql, userId: string | null): SupabaseClient {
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
    let op: "select" | "insert" | "update" = "select";
    let columns = "*";
    let returning: string | null = null;
    let payload: Row = {};
    let shape: "many" | "maybe" | "single" = "many";
    let order = "";
    let limit = "";
    const where: string[] = [];
    const params: unknown[] = [];
    const bind = (value: unknown): string => { params.push(value); return `$${params.length}`; };
    const execute = async () => {
      let query: string;
      const keys = Object.keys(payload);
      if (op === "update") {
        query = `UPDATE public.${table} SET ${keys.map((key) => `${key} = ${bind(payload[key])}`).join(", ")}${where.length ? ` WHERE ${where.join(" AND ")}` : ""}${returning ? ` RETURNING ${returning}` : ""}`;
      } else if (op === "insert") {
        query = `INSERT INTO public.${table} (${keys.join(", ")}) VALUES (${keys.map((key) => bind(payload[key])).join(", ")})${returning ? ` RETURNING ${returning}` : ""}`;
      } else {
        query = `SELECT ${columns} FROM public.${table}${where.length ? ` WHERE ${where.join(" AND ")}` : ""}${order}${limit}`;
      }
      const { rows, error } = await run(query, params);
      if (error) return { data: null, error };
      if (shape === "maybe") return rows.length <= 1 ? { data: rows[0] ?? null, error: null } : { data: null, error: { message: "more than one row", code: "PGRST116" } };
      if (shape === "single") return rows.length === 1 ? { data: rows[0], error: null } : { data: null, error: { message: "not exactly one row", code: "PGRST116" } };
      return { data: op === "select" || returning ? rows : null, error: null };
    };
    const api = {
      select(cols = "*") { if (op === "select") columns = cols; else returning = cols; return api; },
      insert(row: Row) { op = "insert"; payload = row; return api; },
      update(row: Row) { op = "update"; payload = row; return api; },
      is(column: string, value: null) { where.push(`${column} IS ${value === null ? "NULL" : String(value)}`); return api; },
      not(column: string, operator: string, value: null) { assert.ok(operator === "is" && value === null, "the stand-in answers not(column, 'is', null) only"); where.push(`${column} IS NOT NULL`); return api; },
      in(column: string, values: unknown[]) { where.push(`${column}::text = ANY(${bind(values)}::text[])`); return api; },
      eq(column: string, value: unknown) { where.push(`${column} = ${bind(value)}`); return api; },
      gte(column: string, value: unknown) { where.push(`${column} >= ${bind(value)}`); return api; },
      lte(column: string, value: unknown) { where.push(`${column} <= ${bind(value)}`); return api; },
      order(column: string, options: { ascending?: boolean } = {}) { order = ` ORDER BY ${column} ${options.ascending === false ? "DESC" : "ASC"}`; return api; },
      limit(count: number) { limit = ` LIMIT ${Number(count)}`; return api; },
      maybeSingle: () => { shape = "maybe"; return execute(); },
      single: () => { shape = "single"; return execute(); },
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
