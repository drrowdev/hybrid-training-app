/**
 * /api/coach/match: a signed-out caller is refused before anything is read; the pass is given the athlete's own client and the day in their own time zone; and a pass that linked something refreshes what the plan shows.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const runMatch = vi.fn();
const legacy = vi.hoisted(() => vi.fn());
vi.mock("@/lib/coach/planner-gate", () => ({ legacyWork: legacy }));
const recordClearSwims = vi.fn();
const order: string[] = [];
const syncOwnerGarmin = vi.fn<(input: { env: unknown; userId: string; client: (apiKey: string) => unknown; store: unknown; minGapMs?: number; budgetMs?: number }) => Promise<unknown>>(async () => { order.push("sync"); return { ok: true, synced: true }; });
const garminStore = vi.fn<(client: unknown, userId: string) => unknown>(() => ({ marker: "garmin store" }));
const createGarminClient = vi.fn((options: { apiKey: string }) => ({ marker: "garmin client", ...options }));
const matchWriter = vi.fn<(client: unknown, userId: string, logger: unknown) => unknown>(() => ({ marker: "writer" }));
const workoutWriter = vi.fn<(client: unknown, userId: string, actions: unknown) => unknown>(() => ({ marker: "logger" }));
const swimResultWriter = vi.fn<(client: unknown, userId: string, actions: unknown) => unknown>(() => ({ marker: "swim-writer" }));
const swimResultFacts = vi.fn(async () => ({ marker: "facts" }));
const revalidatePath = vi.fn();
const getAuthUser = vi.fn();
const own = { marker: "own", from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { timezone: "Pacific/Auckland" } }) }) }) }) };

vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("@/lib/supabase/server", () => ({ createAdmin: () => ({ marker: "admin" }), createClient: async () => own, getAuthUser }));
vi.mock("@/lib/coach/coach-store", () => ({ coachStore: () => ({ state: async () => null }) }));
vi.mock("@/lib/coach/reply-store", () => ({ replyStore: () => ({ marker: "replies" }) }));
vi.mock("@/lib/coach/watch-match-run", () => ({ runMatch }));
vi.mock("@/lib/garmin/owner-sync", async (importActual) => ({ ...(await importActual<typeof import("@/lib/garmin/owner-sync")>()), syncOwnerGarmin }));
vi.mock("@/lib/garmin/store", () => ({ garminStore }));
vi.mock("@/lib/garmin/client", () => ({ createGarminClient }));
vi.mock("@/lib/coach/watch-match-writer", () => ({ matchWriter }));
vi.mock("@/lib/coach/workout-writer", () => ({ workoutWriter }));
vi.mock("@/lib/coach/swim-result-auto", () => ({ recordClearSwims }));
vi.mock("@/lib/coach/swim-result-read", () => ({ settledSwims: () => () => [], swimResultFacts }));
vi.mock("@/lib/coach/swim-result-writer", () => ({ swimResultWriter }));
vi.mock("@/lib/sessions/actions", () => ({ addCardioBlock: () => undefined, completeSessionResult: () => undefined }));
vi.mock("@/lib/swim/actions", () => ({ completeSwimWorkoutResult: () => undefined, startSwimWorkout: () => undefined }));

const USER = "11111111-2222-3333-4444-555555555555";
const { OPEN_SYNC_BUDGET_MS, OPEN_SYNC_GAP_MS } = await vi.importActual<typeof import("@/lib/garmin/owner-sync")>("@/lib/garmin/owner-sync");
const post = async () => {
  const { POST } = await import("./route");
  const res = await POST();
  return { status: res.status, body: await res.json(), cache: res.headers.get("Cache-Control") };
};

describe("POST /api/coach/match", () => {
  beforeEach(() => {
    order.length = 0;
    legacy.mockImplementation((_id, run) => run());
    syncOwnerGarmin.mockClear();
    garminStore.mockClear();
    runMatch.mockReset();
    runMatch.mockImplementation(async () => { order.push("match"); return { status: "none" }; });
    recordClearSwims.mockReset();
    recordClearSwims.mockResolvedValue({ recorded: 0 });
    revalidatePath.mockReset();
    getAuthUser.mockResolvedValue({ data: { user: { id: USER } } });
  });

  it("still syncs Garmin and records booked swims when the legacy planner is inactive", async () => {
    legacy.mockResolvedValueOnce(null);
    expect((await post()).status).toBe(200);
    expect(syncOwnerGarmin).toHaveBeenCalledOnce();
    expect(runMatch).not.toHaveBeenCalled();
    expect(recordClearSwims).toHaveBeenCalledOnce();
  });

  it("refuses a caller who is not signed in and reads nothing", async () => {
    getAuthUser.mockResolvedValue({ data: { user: null } });
    expect(await post()).toEqual({ status: 401, body: { kind: "signed_out" }, cache: "no-store" });
    expect(syncOwnerGarmin).not.toHaveBeenCalled();
    expect(runMatch).not.toHaveBeenCalled();
    expect(recordClearSwims).not.toHaveBeenCalled();
  });

  describe("the athlete's Garmin activities", () => {
    it("are brought up to date before the rides, runs and swims are matched, for the athlete, with the gap and the budget a sync made on opening the app has", async () => {
      await post();
      expect(order).toEqual(["sync", "match"]);
      const input = syncOwnerGarmin.mock.calls[0]![0];
      expect(input.userId).toBe(USER);
      expect(input.env).toBe(process.env);
      expect(input.minGapMs).toBe(OPEN_SYNC_GAP_MS);
      expect(input.budgetMs).toBe(OPEN_SYNC_BUDGET_MS);
      expect(garminStore).toHaveBeenCalledWith({ marker: "admin" }, USER);
      expect(input.client("the-key")).toEqual({ marker: "garmin client", apiKey: "the-key" });
    });

    it("are not a reason to leave the matching undone when they could not be", async () => {
      for (const failed of [{ ok: false, code: "rate_limited" }, { ok: false, code: "unavailable" }, { ok: true, synced: false }]) {
        syncOwnerGarmin.mockResolvedValueOnce(failed);
        runMatch.mockResolvedValueOnce({ status: "matched", linked: [{ plannedId: "p1", title: "Easy ride" }], failed: 0 });
        expect(await post(), JSON.stringify(failed)).toEqual({ status: 200, body: { kind: "matched", linked: 1, failed: 0, swims: 0 }, cache: "no-store" });
      }
      expect(recordClearSwims).toHaveBeenCalledTimes(3);
    });

    it("are said to have been asked for, and how that ended, when Garmin was asked in this request, with whatever the matching found", async () => {
      syncOwnerGarmin.mockResolvedValueOnce({ ok: true, synced: true, ran: true });
      expect(await post()).toEqual({ status: 200, body: { kind: "none", swims: 0, sync: "ok" }, cache: "no-store" });
      syncOwnerGarmin.mockResolvedValueOnce({ ok: false, code: "unavailable", ran: true });
      expect(await post()).toEqual({ status: 200, body: { kind: "none", swims: 0, sync: "failed" }, cache: "no-store" });
      syncOwnerGarmin.mockResolvedValueOnce({ ok: true, synced: true, ran: true });
      runMatch.mockResolvedValueOnce({ status: "matched", linked: [{ plannedId: "p1", title: "Easy ride" }], failed: 0 });
      expect(await post()).toEqual({ status: 200, body: { kind: "matched", linked: 1, failed: 0, swims: 0, sync: "ok" }, cache: "no-store" });
    });

    it("are not said to have been asked for when a run within the gap was taken as current, whether it went through or failed, or when there was nothing to sync", async () => {
      for (const left of [{ ok: true, synced: true }, { ok: false, code: "unavailable" }, { ok: true, synced: false }, { ok: false, code: "key_missing" }]) {
        syncOwnerGarmin.mockResolvedValueOnce(left);
        const answer = await post();
        expect(answer.body, JSON.stringify(left)).toEqual({ kind: "none", swims: 0 });
        expect(answer.body).not.toHaveProperty("sync");
      }
    });

    it("are said to have been asked for when the rest could not be read, so that the status is shown again", async () => {
      syncOwnerGarmin.mockResolvedValueOnce({ ok: false, code: "rate_limited", ran: true });
      runMatch.mockResolvedValueOnce({ status: "failed" });
      expect(await post()).toEqual({ status: 503, body: { kind: "failed", sync: "failed" }, cache: "no-store" });
    });
  });

  it("runs the pass as the athlete, on their own day, and says nothing was planned", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-02T20:00:00Z"), toFake: ["Date"] });
    try {
      expect(await post()).toEqual({ status: 200, body: { kind: "none", swims: 0 }, cache: "no-store" });
    } finally {
      vi.useRealTimers();
    }
    expect(matchWriter).toHaveBeenCalledWith(own, USER, { marker: "logger" });
    expect(workoutWriter.mock.calls[0]![0]).toBe(own);
    // It is already the 3rd where the athlete is (Pacific/Auckland).
    expect(runMatch.mock.calls[0]![0].today).toBe("2026-12-03");
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("refreshes what the plan shows when it linked something, and not when it linked nothing", async () => {
    runMatch.mockResolvedValue({ status: "matched", linked: [{ plannedId: "p1", title: "Easy ride" }], failed: 0 });
    expect(await post()).toEqual({ status: 200, body: { kind: "matched", linked: 1, failed: 0, swims: 0 }, cache: "no-store" });
    expect(revalidatePath.mock.calls.map((call) => call[0])).toEqual(["/app", "/app/plan", "/app/programs", "/app/stats"]);
    revalidatePath.mockReset();
    runMatch.mockResolvedValue({ status: "matched", linked: [], failed: 1 });
    expect(await post()).toEqual({ status: 200, body: { kind: "matched", linked: 0, failed: 1, swims: 0 }, cache: "no-store" });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("answers 503 when the plan or the records could not be read, and nothing was recorded", async () => {
    runMatch.mockResolvedValue({ status: "failed" });
    expect(await post()).toEqual({ status: 503, body: { kind: "failed" }, cache: "no-store" });
  });

  describe("the watch swims", () => {
    it("records the swims that can only be one swim of the plan as the athlete, on their own day, with the swimming module's own actions, and says how many", async () => {
      recordClearSwims.mockResolvedValue({ recorded: 2 });
      vi.useFakeTimers({ now: new Date("2026-12-02T20:00:00Z"), toFake: ["Date"] });
      try {
        expect(await post()).toEqual({ status: 200, body: { kind: "none", swims: 2 }, cache: "no-store" });
      } finally {
        vi.useRealTimers();
      }
      const deps = recordClearSwims.mock.calls[0]![0] as { today: string; writer: unknown; replies: unknown; env: unknown; facts: () => Promise<unknown> };
      expect(deps.today).toBe("2026-12-03");
      expect(deps.writer).toEqual({ marker: "swim-writer" });
      expect(deps.replies).toEqual({ marker: "replies" });
      expect(deps.env).toBe(process.env);
      await deps.facts();
      expect(swimResultFacts).toHaveBeenCalledWith(own, USER, "2026-12-03", "Pacific/Auckland", expect.any(Function));
      expect(swimResultWriter.mock.calls[0]![0]).toBe(own);
      expect(Object.keys(swimResultWriter.mock.calls[0]![2] as object).sort()).toEqual(["complete", "start"]);
    });

    it("refreshes what the plan and the Coach page show when a swim was recorded, with the rides and runs' answer beside it", async () => {
      runMatch.mockResolvedValue({ status: "matched", linked: [{ plannedId: "p1", title: "Easy ride" }], failed: 0 });
      recordClearSwims.mockResolvedValue({ recorded: 1 });
      expect(await post()).toEqual({ status: 200, body: { kind: "matched", linked: 1, failed: 0, swims: 1 }, cache: "no-store" });
      expect(revalidatePath.mock.calls.map((call) => call[0])).toEqual(["/app", "/app/plan", "/app/programs", "/app/stats", "/app/coach"]);
      revalidatePath.mockReset();
      recordClearSwims.mockResolvedValue({ recorded: 1 });
      runMatch.mockResolvedValue({ status: "none" });
      await post();
      expect(revalidatePath.mock.calls.map((call) => call[0])).toContain("/app/coach");
    });

    it("is said as done when the rides and runs could not be read but a swim was recorded, and is a 503 only when nothing was", async () => {
      runMatch.mockResolvedValue({ status: "failed" });
      recordClearSwims.mockResolvedValue({ recorded: 1 });
      expect(await post()).toEqual({ status: 200, body: { kind: "none", swims: 1 }, cache: "no-store" });
      recordClearSwims.mockResolvedValue({ recorded: 0 });
      expect((await post()).status).toBe(503);
    });

    it("does not let a swim that could not be recorded fail the rest", async () => {
      recordClearSwims.mockRejectedValue(new Error("down"));
      runMatch.mockResolvedValue({ status: "matched", linked: [{ plannedId: "p1", title: "Easy ride" }], failed: 0 });
      expect(await post()).toEqual({ status: 200, body: { kind: "matched", linked: 1, failed: 0, swims: 0 }, cache: "no-store" });
    });
  });
});
