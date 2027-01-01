import type { SupabaseClient } from "@supabase/supabase-js";

type Row = Record<string, unknown>;

function contains(value: unknown, subset: unknown): boolean {
  if (Array.isArray(subset)) return Array.isArray(value) && subset.every((part) => value.some((row) => contains(row, part)));
  if (subset && typeof subset === "object") return !!value && typeof value === "object" &&
    Object.entries(subset).every(([key, part]) => contains((value as Row)[key], part));
  return value === subset;
}

/** A column, or a path into a json column as PostgREST reads it: `items->0->>kind` is the `kind` of the first item, as text. */
function valueAt(row: Row, column: string): unknown {
  const [name, ...rest] = column.split(/(->>|->)/);
  let value: unknown = row[name!];
  for (let i = 0; i + 1 < rest.length; i += 2) {
    const key = rest[i + 1]!;
    value = value !== null && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined;
    if (rest[i] === "->>" && value !== undefined && value !== null) value = String(value);
  }
  return value;
}

/**
 * A stand-in for the database client that holds rows in memory and answers the calls the store makes, with the unique index and the finish function the migration has. What the SQL does is
 * proved against a real Postgres where it is written; this pins what the store asks of it.
 */
export function fakeClient(extra: Record<string, Row[]> = {}) {
  const tables: Record<string, Row[]> = { coach_state: [], coach_runs: [], coach_memory: [], coach_proposals: [], ...extra };
  let counter = 0;
  let version = 0;
  const stamp = () => new Date(Date.UTC(2026, 11, 1) + ++version).toISOString();
  for (const row of [...tables["profiles"] ?? [], ...tables["limitations"] ?? []]) row["updated_at"] ??= stamp();
  const failing = new Set<string>();
  const builder = (table: string) => {
    let op: "select" | "insert" | "update" | "upsert" | "delete" = "select";
    let payload: Row = {};
    let batch: Row[] | undefined;
    let upsertKey = "";
    const filters: ((row: Row) => boolean)[] = [];
    const orders: { column: string; ascending: boolean }[] = [];
    let limit = Infinity;
    let one: "single" | "maybe" | null = null;
    let wantsRows = false;
    let projection: string | undefined;
    const run = () => {
      if (failing.has(table)) return { data: null, error: { message: "boom", code: "XX000" } };
      const rows = tables[table]!;
      const matching = () => rows.filter((row) => filters.every((test) => test(row)));
      let out: Row[] = [];
      if (op === "insert" && batch) {
        const at = new Date(Date.UTC(2026, 11, 1, 0, ++counter)).toISOString();
        rows.push(...batch.map((row) => ({ ...(table === "movements" ? { id: `movement-${++counter}` } :
          { recorded_at: at, standing: false }), ...structuredClone(row) })));
        return { data: null, error: null };
      }
      if (op === "insert") {
        if ((table === "coach_reviews" || table === "head_coach_journals") && rows.some((row) => row.user_id === payload.user_id)) {
          return { data: null, error: { message: "duplicate", code: "23505" } };
        }
        if (table === "coach_runs" && rows.some((row) => row["user_id"] === payload["user_id"] && row["kind"] === payload["kind"] && row["for_day"] === payload["for_day"] && ["running", "done"].includes(String(row["status"])))) {
          return { data: null, error: { message: "duplicate", code: "23505" } };
        }
        if (table === "coach_proposals" && rows.some((row) => row["user_id"] === payload["user_id"] && row["digest"] === payload["digest"])) {
          return { data: null, error: { message: "duplicate", code: "23505" } };
        }
        const at = new Date(Date.UTC(2026, 11, 1, 0, ++counter)).toISOString();
        const defaults: Row = table === "coach_runs" ? { status: "running", output: null, cost_usd: 0, error: null, created_at: at, finished_at: null }
          : table === "coach_proposals" ? { status: "pending", created_at: at, decided_at: null }
          : table === "coach_memory" ? { recorded_at: at, standing: false, data: {} }
          : table === "sessions" ? { created_at: at, completed_at: null, deleted_at: null } : { created_at: at };
        const row = { id: `run-${counter}`, ...defaults, ...payload, updated_at: payload.updated_at ?? stamp() };
        rows.push(row); out = [row];
      } else if (op === "update") {
        out = matching();
        // A decided proposal is final, as the migration's trigger makes it.
        if (table === "coach_proposals" && out.some((row) => row["status"] !== "pending")) return { data: null, error: { message: "A decided proposal cannot change.", code: "55000" } };
        for (const row of out) Object.assign(row, payload, { updated_at: payload.updated_at ?? stamp() });
      }
      else if (op === "upsert") {
        const existing = rows.find((row) => row[upsertKey] === payload[upsertKey]);
        if (existing) Object.assign(existing, payload, { updated_at: stamp() }); else rows.push({ intake: {}, roadmap: null, revision_archive: [], shared: false, ...payload, updated_at: stamp() });
        out = [];
      } else if (op === "delete") { out = matching(); for (const row of out) rows.splice(rows.indexOf(row), 1); }
      else {
        out = matching().map((row) => ({ ...row }));
        if (orders.length) out = [...out].sort((a, b) => {
          for (const order of orders) {
            const compared = String(a[order.column]).localeCompare(String(b[order.column])) * (order.ascending ? 1 : -1);
            if (compared) return compared;
          }
          return 0;
        });
        out = out.slice(0, limit);
        if (projection === "statementId:items->0->>statementId") out = out.map((row) => ({ statementId: valueAt(row, "items->0->>statementId") }));
        if (projection === "version,definition") out = out.map(({ version, definition }) => ({ version, definition }));
      }
      if (one === "single") return out.length === 1 ? { data: out[0], error: null } : { data: null, error: { message: "no row", code: "PGRST116" } };
      if (one === "maybe") return { data: out[0] ?? null, error: null };
      return { data: op === "select" || wantsRows ? out : null, error: null };
    };
    const api = {
      select(columns?: string) { projection = columns; if (op !== "select") wantsRows = true; return api; },
      insert(row: Row | Row[]) { op = "insert"; if (Array.isArray(row)) batch = row; else payload = row; return api; },
      update(patch: Row) { op = "update"; payload = patch; return api; },
      upsert(row: Row, options: { onConflict: string }) { op = "upsert"; payload = row; upsertKey = options.onConflict; return api; },
      delete() { op = "delete"; return api; },
      eq(column: string, value: unknown) { filters.push((row) => valueAt(row, column) === value); return api; },
      contains(column: string, subset: unknown) { filters.push((row) => contains(valueAt(row, column), subset)); return api; },
      neq(column: string, value: unknown) { filters.push((row) => valueAt(row, column) !== value); return api; },
      lt(column: string, value: string) { filters.push((row) => String(row[column]) < value); return api; },
      is(column: string, value: null) { filters.push((row) => (value === null ? valueAt(row, column) == null : valueAt(row, column) === value)); return api; },
      not(column: string, operator: string, value: null) { filters.push((row) => (operator === "is" && value === null ? valueAt(row, column) != null : true)); return api; },
      gte(column: string, value: string) { filters.push((row) => String(row[column]) >= value); return api; },
      in(column: string, values: unknown[]) { filters.push((row) => values.includes(valueAt(row, column))); return api; },
      or(expression: string) {
        const cursor = /^recorded_at\.lt\.([^,]+),and\(recorded_at\.eq\.([^,]+),id\.lt\.([A-Za-z0-9-]+)\)$/.exec(expression);
        if (!cursor) throw new Error(`Unsupported fake query: ${expression}`);
        filters.push((row) => String(row["recorded_at"]) < cursor[1]! || row["recorded_at"] === cursor[2] && String(row["id"]) < cursor[3]!);
        return api;
      },
      order(column: string, options: { ascending: boolean } = { ascending: true }) { orders.push({ column, ascending: options.ascending }); return api; },
      limit(n: number) { limit = n; return api; },
      range(first: number, last: number) { if (first !== 0) throw Error("Unexpected extra fixture page"); limit = last + 1; return api; },
      single() { one = "single"; return api; },
      maybeSingle() { one = "maybe"; return api; },
      then(resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) { return Promise.resolve(run()).then(resolve, reject); },
    };
    return api;
  };
  const client = {
    from: (table: string) => builder(table),
    rpc: async (name: string, args: Row = {}) => {
      if (failing.has("rpc")) return { data: null, error: { message: "boom" } };
      if (name === "training_schedule_read" || name === "training_schedule_snapshot") {
        if (failing.has(name)) return { data: null, error: { message: "boom", code: "XX000" } };
        return { data: { revision: "fixture", entries: tables.training_schedule ?? [] }, error: null };
      }
      const state = tables["coach_state"]!.find((row) => row["user_id"] === args["p_user"]);
      if (!state || !args["p_expected"] || state["updated_at"] !== args["p_expected"]) return { data: name === "coach_replace_plan" ? null : false, error: null };
      const plan = args["p_roadmap"] ? { roadmap: args["p_roadmap"], revision_archive: args["p_archive"] } : {};
      if (name === "coach_replace_plan") {
        Object.assign(state, plan, { intake: args["p_intake"] ?? state["intake"], updated_at: stamp() });
        return { data: state["updated_at"], error: null };
      }
      if (name === "coach_keep_change") {
        const proposal = tables["coach_proposals"]!.find((row) => row["user_id"] === args["p_user"] && row["id"] === args["p_proposal"]);
        if (!proposal || proposal["status"] !== (args["p_undo"] ? "approved" : "pending")) return { data: false, error: null };
        if (args["p_undo"]) {
          if (tables["coach_memory"]!.some((row) => row["user_id"] === args["p_user"] && row["topic"] === "coach-undone" && valueAt(row, "data->>proposalId") === args["p_proposal"])) return { data: false, error: null };
          if (failing.has("coach_memory")) return { data: null, error: { message: "boom" } };
          await builder("coach_memory").insert({ user_id: args["p_user"], kind: "observation", source: "app", topic: "coach-undone", data: { proposalId: args["p_proposal"], statementId: args["p_statement"], sessionId: null } }).single();
        } else Object.assign(proposal, { status: "approved", decided_at: stamp() });
        Object.assign(state, plan, { intake: args["p_intake"], updated_at: stamp() });
        return { data: true, error: null };
      }
      if (name !== "coach_finish_note") return { data: null, error: { message: "no such function" } };
      const run = tables["coach_runs"]!.find((row) => row["id"] === args["p_run"] && row["user_id"] === args["p_user"] && row["status"] === "running");
      if (!run) return { data: null, error: { message: "not running" } };
      Object.assign(run, { status: "done", output: args["p_output"], cost_usd: args["p_cost"], finished_at: "now" });
      Object.assign(state, plan, { updated_at: stamp() });
      return { data: true, error: null };
    },
  };
  return { client: client as unknown as SupabaseClient, tables, failing };
}
