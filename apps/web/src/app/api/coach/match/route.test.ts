/**
 * /api/coach/match: a signed-out caller is refused before anything is read; the pass is given the athlete's own client and the day in their own time zone; and a pass that linked something refreshes what the plan shows.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const runMatch = vi.fn();
const matchWriter = vi.fn<(client: unknown, userId: string, logger: unknown) => unknown>(() => ({ marker: "writer" }));
const workoutWriter = vi.fn<(client: unknown, userId: string, actions: unknown) => unknown>(() => ({ marker: "logger" }));
const revalidatePath = vi.fn();
const getAuthUser = vi.fn();
const own = { marker: "own", from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { timezone: "Pacific/Auckland" } }) }) }) }) };

vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("@/lib/supabase/server", () => ({ createAdmin: () => ({ marker: "admin" }), createClient: async () => own, getAuthUser }));
vi.mock("@/lib/coach/coach-store", () => ({ coachStore: () => ({ state: async () => null }) }));
vi.mock("@/lib/coach/watch-match-run", () => ({ runMatch }));
vi.mock("@/lib/coach/watch-match-writer", () => ({ matchWriter }));
vi.mock("@/lib/coach/workout-writer", () => ({ workoutWriter }));
vi.mock("@/lib/sessions/actions", () => ({ addCardioBlock: () => undefined, completeSessionResult: () => undefined }));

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
    revalidatePath.mockReset();
    getAuthUser.mockResolvedValue({ data: { user: { id: USER } } });
  });

  it("refuses a caller who is not signed in and reads nothing", async () => {
    getAuthUser.mockResolvedValue({ data: { user: null } });
    expect(await post()).toEqual({ status: 401, body: { kind: "signed_out" }, cache: "no-store" });
    expect(runMatch).not.toHaveBeenCalled();
  });

  it("runs the pass as the athlete, on their own day, and says nothing was planned", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-02T20:00:00Z"), toFake: ["Date"] });
    try {
      expect(await post()).toEqual({ status: 200, body: { kind: "none" }, cache: "no-store" });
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
    expect(await post()).toEqual({ status: 200, body: { kind: "matched", linked: 1, failed: 0 }, cache: "no-store" });
    expect(revalidatePath.mock.calls.map((call) => call[0])).toEqual(["/app", "/app/plan", "/app/programs", "/app/stats"]);
    revalidatePath.mockReset();
    runMatch.mockResolvedValue({ status: "matched", linked: [], failed: 1 });
    expect(await post()).toEqual({ status: 200, body: { kind: "matched", linked: 0, failed: 1 }, cache: "no-store" });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("answers 503 when the plan or the records could not be read", async () => {
    runMatch.mockResolvedValue({ status: "failed" });
    expect(await post()).toEqual({ status: 503, body: { kind: "failed" }, cache: "no-store" });
  });
});
