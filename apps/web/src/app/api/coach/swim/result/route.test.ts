/**
 * /api/coach/swim/result: signed-out callers are refused, and a watch swim is recorded for the signed-in athlete only: what was swum is read again with their own client, and the swim is recorded with the swimming module's own actions.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const swimResultRequest = vi.fn();
const swimResultFacts = vi.fn(async () => ({ marker: "facts" }));
const settledSwims = vi.fn(() => async () => []);
const swimResultWriter = vi.fn(() => ({ marker: "writer" }));
const replyStore = vi.fn<(client: unknown, admin: unknown, userId: string) => unknown>(() => ({ marker: "replies" }));
const startSwimWorkout = vi.fn();
const completeSwimWorkoutResult = vi.fn();
const getAuthUser = vi.fn();
const admin = { marker: "admin" };
const own = { marker: "own", from: vi.fn(() => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { timezone: "Europe/Helsinki" } }) }) }) })) };

vi.mock("@/lib/supabase/server", () => ({ createAdmin: () => admin, createClient: async () => own, getAuthUser }));
vi.mock("@/lib/coach/reply-store", () => ({ replyStore }));
vi.mock("@/lib/coach/swim-result-read", () => ({ swimResultFacts, settledSwims }));
vi.mock("@/lib/coach/swim-result-request", () => ({ swimResultRequest }));
vi.mock("@/lib/coach/swim-result-writer", () => ({ swimResultWriter }));
vi.mock("@/lib/swim/actions", () => ({ startSwimWorkout, completeSwimWorkoutResult }));

const USER = "11111111-2222-3333-4444-555555555555";
const call = async (body: unknown = { action: "record" }) => {
  const { POST } = await import("./route");
  const res = await POST(new Request("http://localhost/api/coach/swim/result", { method: "POST", body: JSON.stringify(body) }));
  return { status: res.status, body: await res.json() };
};
const depsOf = () => swimResultRequest.mock.calls[0]![1] as { facts: () => Promise<unknown>; today: string; writer: unknown; replies: unknown; env: unknown };

describe("POST /api/coach/swim/result", () => {
  beforeEach(() => {
    swimResultRequest.mockReset();
    swimResultFacts.mockClear();
    swimResultWriter.mockClear();
    replyStore.mockClear();
  });

  it("refuses a caller who is not signed in and reads and writes nothing", async () => {
    getAuthUser.mockResolvedValue({ data: { user: null } });
    expect(await call()).toEqual({ status: 401, body: { kind: "signed_out" } });
    expect(swimResultRequest).not.toHaveBeenCalled();
    expect(swimResultWriter).not.toHaveBeenCalled();
  });

  it("passes what was asked to the request as it was sent, and its answer back with its status", async () => {
    getAuthUser.mockResolvedValue({ data: { user: { id: USER } } });
    swimResultRequest.mockResolvedValue({ status: 409, body: { kind: "changed" } });
    expect(await call({ action: "record", activityId: "1", workoutId: "w", rpe: 6 })).toEqual({ status: 409, body: { kind: "changed" } });
    expect(swimResultRequest.mock.calls[0]![0]).toEqual({ action: "record", activityId: "1", workoutId: "w", rpe: 6 });
  });

  it("passes on a body that is not json as nothing, to be refused by the request", async () => {
    getAuthUser.mockResolvedValue({ data: { user: { id: USER } } });
    swimResultRequest.mockResolvedValue({ status: 400, body: { kind: "failed" } });
    const { POST } = await import("./route");
    const res = await POST(new Request("http://localhost/api/coach/swim/result", { method: "POST", body: "not json" }));
    expect(res.status).toBe(400);
    expect(swimResultRequest.mock.calls[0]![0]).toBeNull();
  });

  it("reads and records with the athlete's own client, on the day it is for them, with the module's own actions", async () => {
    getAuthUser.mockResolvedValue({ data: { user: { id: USER } } });
    swimResultRequest.mockResolvedValue({ status: 200, body: { kind: "recorded" } });
    await call();
    expect(replyStore).toHaveBeenCalledWith(own, admin, USER, process.env["SUPABASE_SERVICE_ROLE_KEY"]);
    expect(swimResultWriter).toHaveBeenCalledWith(own, USER, { start: startSwimWorkout, complete: completeSwimWorkoutResult });
    const deps = depsOf();
    expect(deps.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    await deps.facts();
    expect(swimResultFacts).toHaveBeenCalledWith(own, USER, deps.today, "Europe/Helsinki", expect.any(Function));
    expect(deps.env).toBe(process.env);
  });
});

vi.mock("@/lib/coach/planner-gate", () => ({ legacyRoute: (_id: string, run: () => Promise<Response>) => run() }));
