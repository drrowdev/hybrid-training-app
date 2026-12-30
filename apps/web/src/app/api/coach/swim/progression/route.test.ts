/**
 * /api/coach/swim/progression: signed-out callers are refused, and the effort or decision is for the signed-in athlete only: the week or recommendation is read again with their own client, and written with the swimming module's own actions.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const swimProgressionRequest = vi.fn();
const swimProgressionRead = vi.fn(async () => ({ marker: "read" }));
const effortsAsked = vi.fn(() => async () => []);
const replyStore = vi.fn<(client: unknown, admin: unknown, userId: string) => unknown>(() => ({ marker: "replies" }));
const editSwimResult = vi.fn(async () => ({ ok: true }));
const decideSwimProposal = vi.fn(async () => ({ ok: true }));
const revalidatePath = vi.fn();
const getAuthUser = vi.fn();
const admin = { marker: "admin" };
const own = { marker: "own" };

vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("@/lib/supabase/server", () => ({ createAdmin: () => admin, createClient: async () => own, getAuthUser }));
vi.mock("@/lib/coach/reply-store", () => ({ replyStore }));
vi.mock("@/lib/coach/swim-progression-read", () => ({ swimProgressionRead, effortsAsked }));
vi.mock("@/lib/coach/swim-progression-request", () => ({ swimProgressionRequest }));
vi.mock("@/lib/swim/actions", () => ({ editSwimResult, decideSwimProposal }));

const USER = "11111111-2222-3333-4444-555555555555";
const call = async (body: unknown = { action: "effort" }) => {
  const { POST } = await import("./route");
  const res = await POST(new Request("http://localhost/api/coach/swim/progression", { method: "POST", body: JSON.stringify(body) }));
  return { status: res.status, body: await res.json() };
};
const depsOf = () => swimProgressionRequest.mock.calls[0]![1] as { read: () => Promise<unknown>; actions: { edit: unknown; decide: (...args: unknown[]) => Promise<unknown> }; replies: unknown; env: unknown };

describe("POST /api/coach/swim/progression", () => {
  beforeEach(() => {
    swimProgressionRequest.mockReset();
    swimProgressionRead.mockClear();
    effortsAsked.mockClear();
    replyStore.mockClear();
    decideSwimProposal.mockClear();
    revalidatePath.mockClear();
  });

  it("refuses a caller who is not signed in and reads and writes nothing", async () => {
    getAuthUser.mockResolvedValue({ data: { user: null } });
    expect(await call()).toEqual({ status: 401, body: { kind: "signed_out" } });
    expect(swimProgressionRequest).not.toHaveBeenCalled();
    expect(replyStore).not.toHaveBeenCalled();
  });

  it("passes what was asked to the request as it was sent, and its answer back with its status", async () => {
    getAuthUser.mockResolvedValue({ data: { user: { id: USER } } });
    swimProgressionRequest.mockResolvedValue({ status: 409, body: { kind: "changed" } });
    expect(await call({ action: "effort", planId: "p", week: 1, rpe: 6 })).toEqual({ status: 409, body: { kind: "changed" } });
    expect(swimProgressionRequest.mock.calls[0]![0]).toEqual({ action: "effort", planId: "p", week: 1, rpe: 6 });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("passes on a body that is not json as nothing, to be refused by the request", async () => {
    getAuthUser.mockResolvedValue({ data: { user: { id: USER } } });
    swimProgressionRequest.mockResolvedValue({ status: 400, body: { kind: "failed" } });
    const { POST } = await import("./route");
    const res = await POST(new Request("http://localhost/api/coach/swim/progression", { method: "POST", body: "not json" }));
    expect(res.status).toBe(400);
    expect(swimProgressionRequest.mock.calls[0]![0]).toBeNull();
  });

  it("reads with the athlete's own client and the weeks already asked, writes with the module's own actions, and reads the Coach page again once something was written", async () => {
    getAuthUser.mockResolvedValue({ data: { user: { id: USER } } });
    swimProgressionRequest.mockResolvedValue({ status: 200, body: { kind: "applied" } });
    expect(await call()).toEqual({ status: 200, body: { kind: "applied" } });
    expect(replyStore).toHaveBeenCalledWith(own, admin, USER, process.env["SUPABASE_SERVICE_ROLE_KEY"]);
    const deps = depsOf();
    await deps.read();
    expect(swimProgressionRead).toHaveBeenCalledWith(own, USER, expect.any(Function));
    expect(effortsAsked).toHaveBeenCalledWith({ marker: "replies" }, expect.any(Date));
    expect(deps.actions.edit).toBe(editSwimResult);
    await deps.actions.decide("p", 3, "abc", "accepted");
    expect(decideSwimProposal).toHaveBeenCalledWith("p", 3, "abc", "accepted");
    expect(deps.env).toBe(process.env);
    expect(revalidatePath).toHaveBeenCalledWith("/app/coach");
  });
});

vi.mock("@/lib/coach/planner-gate", () => ({ legacyRoute: (_id: string, run: () => Promise<Response>) => run() }));
