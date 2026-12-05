/**
 * /api/coach/match: a signed-out caller is refused before anything is read; the pass is given the athlete's own client and the day in their own time zone; and a pass that linked something refreshes what the plan shows.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const runMatch = vi.fn();
const recordClearSwims = vi.fn();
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
vi.mock("@/lib/coach/watch-match-writer", () => ({ matchWriter }));
vi.mock("@/lib/coach/workout-writer", () => ({ workoutWriter }));
vi.mock("@/lib/coach/swim-result-auto", () => ({ recordClearSwims }));
vi.mock("@/lib/coach/swim-result-read", () => ({ settledSwims: () => () => [], swimResultFacts }));
vi.mock("@/lib/coach/swim-result-writer", () => ({ swimResultWriter }));
vi.mock("@/lib/sessions/actions", () => ({ addCardioBlock: () => undefined, completeSessionResult: () => undefined }));
vi.mock("@/lib/swim/actions", () => ({ completeSwimWorkoutResult: () => undefined, startSwimWorkout: () => undefined }));

const USER = "11111111-2222-3333-4444-555555555555";
const post = async () => {
  const { POST } = await import("./route");
  const res = await POST();
  return { status: res.status, body: await res.json(), cache: res.headers.get("Cache-Control") };
};

describe("POST /api/coach/match", () => {
  beforeEach(() => {
    runMatch.mockReset();
    runMatch.mockResolvedValue({ status: "none" });
    recordClearSwims.mockReset();
    recordClearSwims.mockResolvedValue({ recorded: 0 });
    revalidatePath.mockReset();
    getAuthUser.mockResolvedValue({ data: { user: { id: USER } } });
  });

  it("refuses a caller who is not signed in and reads nothing", async () => {
    getAuthUser.mockResolvedValue({ data: { user: null } });
    expect(await post()).toEqual({ status: 401, body: { kind: "signed_out" }, cache: "no-store" });
    expect(runMatch).not.toHaveBeenCalled();
    expect(recordClearSwims).not.toHaveBeenCalled();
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
