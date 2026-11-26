import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { APP_CALL_TIMEOUT_MS, DEFAULT_MONTHLY_CAP_USD, coachConfigForApp, monthlyCapUsd } from "./app-config";
import type { RoadmapState, StoredNote } from "./coach-state";
import { coachStore, STALE_RUN_MS, storedLedger } from "./coach-store";

type Row = Record<string, unknown>;

/**
 * A stand-in for the database client that holds rows in memory and answers the calls the store makes, with the unique index and the finish function the migration has. What the SQL does is
 * proved against a real Postgres where it is written; this pins what the store asks of it.
 */
function fakeClient() {
  const tables: Record<string, Row[]> = { coach_state: [], coach_runs: [] };
  let counter = 0;
  const failing = new Set<string>();
  const builder = (table: string) => {
    let op: "select" | "insert" | "update" | "upsert" | "delete" = "select";
    let payload: Row = {};
    let upsertKey = "";
    const filters: ((row: Row) => boolean)[] = [];
    let order: { column: string; ascending: boolean } | null = null;
    let limit = Infinity;
    let one: "single" | "maybe" | null = null;
    let wantsRows = false;
    const run = () => {
      if (failing.has(table)) return { data: null, error: { message: "boom", code: "XX000" } };
      const rows = tables[table]!;
      const matching = () => rows.filter((row) => filters.every((test) => test(row)));
      let out: Row[] = [];
      if (op === "insert") {
        if (table === "coach_runs" && rows.some((row) => row["user_id"] === payload["user_id"] && row["kind"] === payload["kind"] && row["for_day"] === payload["for_day"] && ["running", "done"].includes(String(row["status"])))) {
          return { data: null, error: { message: "duplicate", code: "23505" } };
        }
        const row = { id: `run-${++counter}`, status: "running", output: null, cost_usd: 0, error: null, created_at: new Date(Date.UTC(2026, 11, 1, 0, counter)).toISOString(), finished_at: null, ...payload };
        rows.push(row); out = [row];
      } else if (op === "update") { out = matching(); for (const row of out) Object.assign(row, payload); }
      else if (op === "upsert") {
        const existing = rows.find((row) => row[upsertKey] === payload[upsertKey]);
        if (existing) Object.assign(existing, payload); else rows.push({ intake: {}, roadmap: null, shared: false, ...payload });
        out = [];
      } else if (op === "delete") { out = matching(); for (const row of out) rows.splice(rows.indexOf(row), 1); }
      else {
        out = matching();
        if (order) out = [...out].sort((a, b) => String(a[order!.column]).localeCompare(String(b[order!.column])) * (order!.ascending ? 1 : -1));
        out = out.slice(0, limit);
      }
      if (one === "single") return out.length === 1 ? { data: out[0], error: null } : { data: null, error: { message: "no row", code: "PGRST116" } };
      if (one === "maybe") return { data: out[0] ?? null, error: null };
      return { data: op === "select" || wantsRows ? out : null, error: null };
    };
    const api = {
      select() { if (op !== "select") wantsRows = true; return api; },
      insert(row: Row) { op = "insert"; payload = row; return api; },
      update(patch: Row) { op = "update"; payload = patch; return api; },
      upsert(row: Row, options: { onConflict: string }) { op = "upsert"; payload = row; upsertKey = options.onConflict; return api; },
      delete() { op = "delete"; return api; },
      eq(column: string, value: unknown) { filters.push((row) => row[column] === value); return api; },
      lt(column: string, value: string) { filters.push((row) => String(row[column]) < value); return api; },
      gte(column: string, value: string) { filters.push((row) => String(row[column]) >= value); return api; },
      in(column: string, values: unknown[]) { filters.push((row) => values.includes(row[column])); return api; },
      order(column: string, options: { ascending: boolean }) { order = { column, ascending: options.ascending }; return api; },
      limit(n: number) { limit = n; return api; },
      single() { one = "single"; return api; },
      maybeSingle() { one = "maybe"; return api; },
      then(resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) { return Promise.resolve(run()).then(resolve, reject); },
    };
    return api;
  };
  const client = {
    from: (table: string) => builder(table),
    rpc: async (name: string, args: Row) => {
      if (failing.has("rpc")) return { data: null, error: { message: "boom" } };
      if (name !== "coach_finish_note") return { data: null, error: { message: "no such function" } };
      const run = tables["coach_runs"]!.find((row) => row["id"] === args["p_run"] && row["user_id"] === args["p_user"] && row["status"] === "running");
      const state = tables["coach_state"]!.find((row) => row["user_id"] === args["p_user"]);
      if (!run || !state) return { data: null, error: { message: "not running" } };
      Object.assign(run, { status: "done", output: args["p_output"], cost_usd: args["p_cost"], finished_at: "now" });
      state["roadmap"] = args["p_roadmap"];
      return { data: null, error: null };
    },
  };
  return { client: client as unknown as SupabaseClient, tables, failing };
}

const A = "user-a";
const B = "user-b";
const roadmap = (revisions: number): RoadmapState => ({ roadmap: { revisions: Array.from({ length: revisions }, (_, index) => ({ id: `r${index + 1}` })) } as unknown as RoadmapState["roadmap"], assumptions: ["x"], tradeoffs: ["y"] });
const note = (): StoredNote => ({ asOf: "2026-12-07", roadmap: { from: "r1", to: "r2" }, lived: ["a"], ahead: [], summary: "s", questions: [], suggestion: null, numbersNotGiven: [] });

describe("what the coach keeps for an athlete", () => {
  it("has no state until it is given some, and reads the roadmap back only when it is one", async () => {
    const { client, tables } = fakeClient();
    const store = coachStore(client, A);
    expect(await store.state()).toBeNull();
    await store.saveState({ intake: { goals: {} }, roadmap: roadmap(2), shared: true });
    expect(await store.state()).toMatchObject({ intake: { goals: {} }, shared: true, roadmap: { assumptions: ["x"], tradeoffs: ["y"] } });
    // Whatever else is stored is no roadmap to carry forward.
    for (const junk of [null, [], { roadmap: {} }, { roadmap: { revisions: [] } }, "x"]) {
      tables["coach_state"]![0]!["roadmap"] = junk;
      expect((await store.state())?.roadmap).toBeNull();
    }
  });

  it("keeps what it is given and leaves the rest as it was, for the athlete it is made for", async () => {
    const { client, tables } = fakeClient();
    await coachStore(client, A).saveState({ intake: { a: 1 }, roadmap: roadmap(1), shared: false });
    await coachStore(client, A).saveState({ shared: true });
    await coachStore(client, B).saveState({ intake: { b: 1 } });
    expect(tables["coach_state"]!.map((row) => [row["user_id"], row["shared"], JSON.stringify(row["intake"])])).toEqual([[A, true, '{"a":1}'], [B, false, '{"b":1}']]);
    expect((await coachStore(client, A).state())?.roadmap?.roadmap.revisions).toHaveLength(1);
    expect(await coachStore(client, B).state()).toMatchObject({ shared: false, roadmap: null });
  });

  it("gives the day to one request: a second finds the run that has it, running or done, and a failed run does not hold the day", async () => {
    const { client, tables } = fakeClient();
    const store = coachStore(client, A);
    const first = await store.claim("2026-12-07");
    expect(first.claimed).toBe(true);
    const second = await store.claim("2026-12-07");
    expect(second).toMatchObject({ claimed: false, run: { forDay: "2026-12-07", status: "running", note: null } });
    expect((await coachStore(client, B).claim("2026-12-07")).claimed).toBe(true);
    expect((await store.claim("2026-12-14")).claimed).toBe(true);
    if (!first.claimed) throw new Error("expected a claim");
    await store.fail(first.id, "timeout", 0);
    expect((await store.claim("2026-12-07")).claimed).toBe(true);
    expect(tables["coach_runs"]!.filter((row) => row["user_id"] === A && row["for_day"] === "2026-12-07").map((row) => row["status"])).toEqual(["failed", "running"]);
  });

  it("names the run that holds the day and not a failed one, even a newer failed one", async () => {
    const { client, tables } = fakeClient();
    const row = (id: string, status: string, created: string) => ({ id, user_id: A, kind: "week_note", for_day: "2026-12-07", status, output: null, cost_usd: 0, error: null, created_at: created });
    tables["coach_runs"]!.push(row("held", "running", "2026-12-07T05:00:00Z"), row("failed-later", "failed", "2026-12-07T06:00:00Z"));
    expect(await coachStore(client, A).claim("2026-12-07")).toMatchObject({ claimed: false, run: { id: "held", status: "running" } });
  });

  it("fails a run lost with its function after a while, so that the day can be tried again, and leaves a recent one alone", async () => {
    const { client, tables } = fakeClient();
    const store = coachStore(client, A);
    await store.claim("2026-12-07");
    const created = Date.parse(String(tables["coach_runs"]![0]!["created_at"]));
    expect((await store.claim("2026-12-07", new Date(created + STALE_RUN_MS - 60_000))).claimed).toBe(false);
    expect((await store.claim("2026-12-07", new Date(created + STALE_RUN_MS + 60_000))).claimed).toBe(true);
    expect(tables["coach_runs"]![0]).toMatchObject({ status: "failed", error: "abandoned" });
    // Another athlete's run is not touched.
    await coachStore(client, B).claim("2026-12-08");
    await store.claim("2026-12-09", new Date(created + STALE_RUN_MS * 10));
    expect(tables["coach_runs"]!.find((row) => row["user_id"] === B)).toMatchObject({ status: "running" });
  });

  it("keeps a note with the roadmap it was written with, rounds what it cost, and reads the note back", async () => {
    const { client, tables } = fakeClient();
    const store = coachStore(client, A);
    await store.saveState({ intake: {}, roadmap: roadmap(1) });
    const claim = await store.claim("2026-12-07");
    if (!claim.claimed) throw new Error("expected a claim");
    await store.finish(claim.id, note(), 0.123456, roadmap(2));
    expect(tables["coach_runs"]![0]).toMatchObject({ status: "done", cost_usd: 0.1235 });
    expect((await store.state())?.roadmap?.roadmap.revisions).toHaveLength(2);
    expect(await store.latest()).toMatchObject({ forDay: "2026-12-07", status: "done", costUsd: 0.1235, note: { summary: "s" }, error: null });
    expect(await store.claim("2026-12-07")).toMatchObject({ claimed: false, run: { status: "done", note: { summary: "s" } } });
  });

  it("names a failure by a short code, whatever it is given, and gives up a claim that came to nothing", async () => {
    const { client, tables } = fakeClient();
    const store = coachStore(client, A);
    const claim = await store.claim("2026-12-07");
    if (!claim.claimed) throw new Error("expected a claim");
    await store.fail(claim.id, "the model said: my secret prompt text", 0.4);
    expect(tables["coach_runs"]![0]).toMatchObject({ status: "failed", error: "error", cost_usd: 0.4 });
    const again = await store.claim("2026-12-07");
    if (!again.claimed) throw new Error("expected a claim");
    await store.release(again.id);
    expect(tables["coach_runs"]!.map((row) => row["status"])).toEqual(["failed"]);
    // A run that is done is not given up, and not failed.
    const third = await store.claim("2026-12-07");
    if (!third.claimed) throw new Error("expected a claim");
    tables["coach_runs"]!.find((row) => row["id"] === third.id)!["status"] = "done";
    await store.release(third.id);
    await store.fail(third.id, "late", 9);
    expect(tables["coach_runs"]!.map((row) => [row["status"], row["cost_usd"]])).toEqual([["failed", 0.4], ["done", 0]]);
  });

  it("counts the month's spend of this athlete only, failed runs included, across the turn of the year", async () => {
    const { client, tables } = fakeClient();
    const runs = (user: string, day: string, cost: number) => tables["coach_runs"]!.push({ id: `${user}${day}`, user_id: user, kind: "week_note", for_day: day, status: "done", output: null, cost_usd: cost, error: null, created_at: "2026-12-01T00:00:00Z" });
    runs(A, "2026-12-01", 0.5); runs(A, "2026-12-31", 0.25); runs(A, "2026-11-30", 7); runs(A, "2027-01-01", 9); runs(B, "2026-12-15", 100);
    expect(await coachStore(client, A).spentInMonth("2026-12-15")).toBe(0.75);
    expect(await coachStore(client, A).spentInMonth("2027-01-20")).toBe(9);
    expect(await coachStore(client, A).spentInMonth("2026-10-02")).toBe(0);
    expect(await storedLedger(coachStore(client, A)).spentUsd("2026-12-15")).toBe(0.75);
    await storedLedger(coachStore(client, A)).addUsd("2026-12-15", 5);
    expect(await coachStore(client, A).spentInMonth("2026-12-15")).toBe(0.75);
  });

  it("reads the latest run, and none for an athlete who has had none", async () => {
    const { client } = fakeClient();
    const store = coachStore(client, A);
    expect(await store.latest()).toBeNull();
    await store.claim("2026-12-07");
    await store.claim("2026-12-14");
    expect(await store.latest()).toMatchObject({ forDay: "2026-12-14" });
    expect(await coachStore(client, B).latest()).toBeNull();
  });

  it("reads this athlete's finished notes, newest first and as many as asked for, and leaves out a run that is not a note", async () => {
    const { client, tables } = fakeClient();
    const row = (user: string, id: string, status: string, created: string, output: unknown) => tables["coach_runs"]!.push({ id, user_id: user, kind: "week_note", for_day: created.slice(0, 10), status, output, cost_usd: 0, error: null, created_at: created });
    row(A, "old", "done", "2026-12-01T10:00:00Z", note());
    row(A, "new", "done", "2026-12-08T10:00:00Z", note());
    row(A, "failed", "failed", "2026-12-09T10:00:00Z", null);
    row(A, "running", "running", "2026-12-10T10:00:00Z", null);
    row(A, "damaged", "done", "2026-12-05T10:00:00Z", { summary: 5 });
    row(B, "theirs", "done", "2026-12-08T10:00:00Z", note());
    const store = coachStore(client, A);
    expect((await store.notes(5)).map((run) => run.id)).toEqual(["new", "old"]);
    expect((await store.notes(1)).map((run) => run.id)).toEqual(["new"]);
    expect(await coachStore(client, B).notes(5)).toHaveLength(1);
    expect(await coachStore(client, "nobody").notes(5)).toEqual([]);
  });

  it("says what could not be kept and not what was in it", async () => {
    const { client, failing } = fakeClient();
    const store = coachStore(client, A);
    failing.add("coach_state");
    await expect(store.state()).rejects.toThrow("The coach's state could not be read or kept.");
    await expect(store.saveState({ shared: true })).rejects.toThrow("The coach's state could not be read or kept.");
    failing.clear();
    const claim = await store.claim("2026-12-07");
    if (!claim.claimed) throw new Error("expected a claim");
    failing.add("rpc");
    await expect(store.finish(claim.id, note(), 1, roadmap(1))).rejects.toThrow("The coach's note could not be read or kept.");
    failing.clear(); failing.add("coach_runs");
    await expect(store.claim("2026-12-08")).rejects.toThrow("The coach's run could not be read or kept.");
    await expect(store.spentInMonth("2026-12-08")).rejects.toThrow("The coach's spend could not be read or kept.");
    await expect(store.latest()).rejects.toThrow("The coach's run could not be read or kept.");
    await expect(store.notes(3)).rejects.toThrow("The coach's run could not be read or kept.");
  });
});

describe("the model configuration inside the application", () => {
  const env = { COACH_AZURE_BASE_URL: "https://example.openai.azure.com/openai/v1", COACH_AZURE_API_KEY: "key" };
  it("is the routine tier with a month's cap, five dollars unless the environment names another", () => {
    const config = coachConfigForApp(env);
    expect(config).toMatchObject({ deployment: "gpt-6-2-sol", dailyCapUsd: DEFAULT_MONTHLY_CAP_USD });
    expect(coachConfigForApp({ ...env, COACH_MONTHLY_CAP_USD: "2.5" }).dailyCapUsd).toBe(2.5);
    // The scripts' daily cap is not the application's monthly one.
    expect(coachConfigForApp({ ...env, COACH_DAILY_CAP_USD: "90" }).dailyCapUsd).toBe(DEFAULT_MONTHLY_CAP_USD);
  });

  it("gives the model less time than the route has, unless the environment names another", () => {
    expect(coachConfigForApp(env).timeoutMs).toBe(APP_CALL_TIMEOUT_MS);
    expect(APP_CALL_TIMEOUT_MS).toBeLessThan(300_000);
    expect(coachConfigForApp({ ...env, COACH_ROUTINE_TIMEOUT_MS: "45000" }).timeoutMs).toBe(45_000);
  });

  it("shows the month's limit as the environment names it, and the default for anything that is not a positive number", () => {
    expect(monthlyCapUsd({ COACH_MONTHLY_CAP_USD: " 2.5 " })).toBe(2.5);
    for (const named of [undefined, "", "lots", "0", "-3", "NaN", "Infinity"]) expect(monthlyCapUsd({ COACH_MONTHLY_CAP_USD: named })).toBe(DEFAULT_MONTHLY_CAP_USD);
  });

  it("names what is missing or invalid and never a value", () => {
    expect(() => coachConfigForApp({})).toThrow(/COACH_AZURE_BASE_URL is missing, COACH_AZURE_API_KEY is missing/);
    expect(() => coachConfigForApp({ ...env, COACH_MONTHLY_CAP_USD: "lots" })).toThrow("COACH_DAILY_CAP_USD is invalid");
    try { coachConfigForApp({ ...env, COACH_MONTHLY_CAP_USD: "lots" }); } catch (error) { expect(String(error)).not.toContain("key"); }
  });
});
