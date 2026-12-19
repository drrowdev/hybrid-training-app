import { describe, expect, it } from "vitest";
import { APP_CALL_TIMEOUT_MS, DEFAULT_MONTHLY_CAP_USD, coachConfigForApp, monthlyCapUsd } from "./app-config";
import type { RoadmapState, StoredNote } from "./coach-state";
import { billingReplies, CoachStateChanged, coachStore, STALE_RUN_MS, storedLedger } from "./coach-store";
import { replyStore } from "./reply-store";
import { fakeClient } from "./fake-client";

const A = "user-a";
const B = "user-b";
const roadmap = (revisions: number): RoadmapState => ({ roadmap: { revisions: Array.from({ length: revisions }, (_, index) => ({ id: `r${index + 1}` })) } as unknown as RoadmapState["roadmap"], assumptions: ["x"], tradeoffs: ["y"] });
const note = (): StoredNote => ({ asOf: "2026-12-07", roadmap: { from: "r1", to: "r2" }, lived: ["a"], ahead: [], summary: "s", questions: [], suggestion: null, numbersNotGiven: [] });

describe("what the coach keeps for an athlete", () => {
  it("retains only the unpaid part across a partial write, an error and a successful retry", async () => {
    const { client, failing } = fakeClient();
    const store = coachStore(client, A);
    const day = "2026-12-01";
    const ledger = storedLedger(store);
    const other = storedLedger(store);
    const replies = billingReplies(replyStore(client, client, A), ledger);
    await ledger.addUsd(day, 0.25);
    await ledger.addUsd(day, 0.5);
    await replies.keepCost(0.25);
    failing.add("coach_memory");
    await expect(replies.keepCost(0.5)).rejects.toThrow();
    failing.clear();
    expect(await other.spentUsd(day)).toBe(0.75);
    expect(await other.spentUsd("2027-01-01")).toBe(0);
    await replies.keepCost(0.5);
    expect(await other.spentUsd(day)).toBe(0.75);
    expect(await store.spentInMonth(day)).toBe(0.75);
  });

  it("round trips a legacy chain, repeated extensions and a rewind without duplicating the prefix", async () => {
    const { client, tables } = fakeClient();
    const store = coachStore(client, A);
    const legacy = roadmap(3);
    Object.assign(legacy.roadmap.revisions[0]!, { warnings: ["earlier"], facts: { evidence: [1, 2] } });
    tables["coach_state"]!.push({ user_id: A, roadmap: legacy, updated_at: "original", revision_archive: [] });
    expect((await store.state())?.roadmap).toEqual(legacy);
    for (const count of [4, 5, 3]) {
      const current = (await store.state())!;
      const next = roadmap(count);
      next.roadmap.revisions[0] = current.roadmap!.roadmap.revisions[0]!;
      await store.saveState({ roadmap: next }, current.updatedAt!);
      expect(tables["coach_state"]![0]).toMatchObject({ roadmap: { roadmap: { revisions: [{ id: `r${count}` }] } }, revision_archive: next.roadmap.revisions.slice(0, -1) });
      expect((await store.state())?.roadmap).toEqual(next);
    }
    expect((await store.state())?.roadmap).toEqual(legacy);
  });

  it("reads pre-0178 state, and never retries a missing RPC with the legacy signature or a direct update", async () => {
    const { client, tables, failing } = fakeClient();
    const store = coachStore(client, A);
    const old = { user_id: A, roadmap: roadmap(3), updated_at: "original", shared: true };
    tables["coach_state"]!.push({ ...old });
    expect(await store.state()).toMatchObject({ storagePending: true, roadmap: old.roadmap, shared: true });
    const claim = await store.claim("2026-12-07");
    if (!claim.claimed) throw new Error("expected a claim");
    failing.add("rpc");
    await expect(store.finish(claim.id, note(), 1, roadmap(4), old.updated_at)).rejects.toThrow();
    await expect(store.saveState({ roadmap: roadmap(4) }, old.updated_at)).rejects.toThrow();
    expect(tables["coach_state"]).toEqual([old]);
    expect(tables["coach_runs"]![0]).toMatchObject({ status: "running" });
  });

  it("rejects a stale finish inside the RPC, leaving both the claim and the winning plan alone", async () => {
    const { client, tables } = fakeClient();
    const store = coachStore(client, A);
    await store.saveState({ roadmap: roadmap(2) });
    const expected = (await store.state())!.updatedAt!;
    const claim = await store.claim("2026-12-07");
    if (!claim.claimed) throw new Error("expected a claim");
    await store.saveState({ roadmap: roadmap(4) }, expected);
    await expect(store.finish(claim.id, note(), 1, roadmap(3), expected)).rejects.toBeInstanceOf(CoachStateChanged);
    expect((await store.state())?.roadmap).toEqual(roadmap(4));
    expect(tables["coach_runs"]![0]).toMatchObject({ status: "running", output: null });
  });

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
    // The stand-in's clock starts at midnight on 1 December 2026: a run is lost only after STALE_RUN_MS on that clock, not on the machine's.
    const now = new Date(Date.UTC(2026, 11, 1, 0, 10));
    const first = await store.claim("2026-12-07", now);
    expect(first.claimed).toBe(true);
    const second = await store.claim("2026-12-07", now);
    expect(second).toMatchObject({ claimed: false, run: { forDay: "2026-12-07", status: "running", note: null } });
    expect((await coachStore(client, B).claim("2026-12-07", now)).claimed).toBe(true);
    expect((await store.claim("2026-12-14", now)).claimed).toBe(true);
    if (!first.claimed) throw new Error("expected a claim");
    await store.fail(first.id, "timeout", 0);
    expect((await store.claim("2026-12-07", now)).claimed).toBe(true);
    expect(tables["coach_runs"]!.filter((row) => row["user_id"] === A && row["for_day"] === "2026-12-07").map((row) => row["status"])).toEqual(["failed", "running"]);
  });

  it("names the run that holds the day and not a failed one, even a newer failed one", async () => {
    const { client, tables } = fakeClient();
    const row = (id: string, status: string, created: string) => ({ id, user_id: A, kind: "week_note", for_day: "2026-12-07", status, output: null, cost_usd: 0, error: null, created_at: created });
    tables["coach_runs"]!.push(row("held", "running", "2026-12-07T05:00:00Z"), row("failed-later", "failed", "2026-12-07T06:00:00Z"));
    expect(await coachStore(client, A).claim("2026-12-07", new Date("2026-12-07T05:10:00Z"))).toMatchObject({ claimed: false, run: { id: "held", status: "running" } });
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
    await store.finish(claim.id, note(), 0.123456, roadmap(2), (await store.state())!.updatedAt!);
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
    await expect(store.fail(third.id, "late", 9)).rejects.toThrow();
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
    // What a request is billed is counted by its own ledger, and told to the request, but is not written to the store: the run records its own cost.
    const billed: number[] = [];
    const own = storedLedger(coachStore(client, A), (amount) => billed.push(amount));
    await own.addUsd("2026-12-15", 0.5);
    await own.addUsd("2026-12-15", 0.25);
    expect(await own.spentUsd("2026-12-15")).toBe(1.5);
    expect(billed).toEqual([0.5, 0.25]);
    expect(await storedLedger(coachStore(client, A)).spentUsd("2026-12-15")).toBe(1.5);
    expect(await coachStore(client, A).spentInMonth("2026-12-15")).toBe(0.75);
    own.persisted(0.75);
  });

  it("rechecks an overlapping spend read if the pending bill reached storage during the read", async () => {
    const day = "2027-03-31";
    let stored = 4.6;
    const first = storedLedger({ spentInMonth: async () => stored });
    const other = storedLedger({ spentInMonth: async () => stored });
    const release = await first.reserve!(day, 0.35, 5);
    await first.addUsd(day, 0.25);
    release!();
    expect(await other.reserve!(day, 0.3, 5)).toBeNull();
    const pending = other.reserve!(day, 0.3, 5);
    stored += 0.25;
    first.persisted(0.25);
    expect(await pending).toBeNull();
    expect(await other.spentUsd(day)).toBeCloseTo(4.85);
    const fits = await other.reserve!(day, 0.14, 5);
    expect(fits).toBeTypeOf("function");
    fits!();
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
    await expect(store.finish(claim.id, note(), 1, roadmap(1), "t1")).rejects.toThrow("The coach's note could not be read or kept.");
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
