/**
 * /api/coach/effort: signed-out callers are refused, and an effort is kept for the signed-in athlete only: what can be rated is read again with their own client, on their own day, and the coach must be on for them.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const effortRequest = vi.fn();
const askedEfforts = vi.fn<(...args: unknown[]) => Promise<unknown[]>>(async () => [{ marker: "asked" }]);
const watchRulesFromIntake = vi.fn<(intake: unknown) => unknown[]>(() => [{ marker: "rules" }]);
const replyStore = vi.fn<(client: unknown, admin: unknown, userId: string) => unknown>(() => ({ marker: "replies" }));
const state = vi.fn<() => Promise<unknown>>(async () => ({ shared: true, intake: { marker: "intake" } }));
const coachStore = vi.fn<(client: unknown, userId: string) => unknown>(() => ({ state }));
const revalidatePath = vi.fn();
const getAuthUser = vi.fn();
const admin = { marker: "admin" };
const own = { marker: "own", from: vi.fn(() => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { timezone: "Europe/Helsinki" } }) }) }) })) };

vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("@/lib/supabase/server", () => ({ createAdmin: () => admin, createClient: async () => own, getAuthUser }));
vi.mock("@/lib/coach/reply-store", () => ({ replyStore }));
vi.mock("@/lib/coach/coach-store", () => ({ coachStore }));
vi.mock("@/lib/coach/intake", () => ({ watchRulesFromIntake }));
vi.mock("@/lib/coach/effort-read", () => ({ askedEfforts }));
vi.mock("@/lib/coach/effort-request", () => ({ effortRequest }));

const USER = "11111111-2222-3333-4444-555555555555";
const call = async (body: unknown = { action: "rate" }) => {
  const { POST } = await import("./route");
  const res = await POST(new Request("http://localhost/api/coach/effort", { method: "POST", body: JSON.stringify(body) }));
  return { status: res.status, body: await res.json() };
};
const depsOf = () => effortRequest.mock.calls[0]![1] as { shared: boolean; asked: () => Promise<unknown>; replies: unknown };

describe("POST /api/coach/effort", () => {
  beforeEach(() => {
    effortRequest.mockReset();
    askedEfforts.mockClear();
    replyStore.mockClear();
    revalidatePath.mockClear();
    state.mockClear();
    state.mockResolvedValue({ shared: true, intake: { marker: "intake" } });
  });

  it("refuses a caller who is not signed in and reads and writes nothing", async () => {
    getAuthUser.mockResolvedValue({ data: { user: null } });
    expect(await call()).toEqual({ status: 401, body: { kind: "signed_out" } });
    expect(effortRequest).not.toHaveBeenCalled();
    expect(replyStore).not.toHaveBeenCalled();
  });

  it("passes what was asked to the request as it was sent, and its answer back with its status, and has the page read again only when something was kept", async () => {
    getAuthUser.mockResolvedValue({ data: { user: { id: USER } } });
    effortRequest.mockResolvedValue({ status: 409, body: { kind: "changed" } });
    expect(await call({ action: "rate", activityId: "1", rpe: 6 })).toEqual({ status: 409, body: { kind: "changed" } });
    expect(effortRequest.mock.calls[0]![0]).toEqual({ action: "rate", activityId: "1", rpe: 6 });
    expect(revalidatePath).not.toHaveBeenCalled();
    effortRequest.mockResolvedValue({ status: 200, body: { kind: "rated" } });
    expect(await call({ action: "rate", activityId: "1", rpe: 6 })).toEqual({ status: 200, body: { kind: "rated" } });
    expect(revalidatePath).toHaveBeenCalledWith("/app/coach");
  });

  it("passes on a body that is not json as nothing, to be refused by the request", async () => {
    getAuthUser.mockResolvedValue({ data: { user: { id: USER } } });
    effortRequest.mockResolvedValue({ status: 400, body: { kind: "failed" } });
    const { POST } = await import("./route");
    const res = await POST(new Request("http://localhost/api/coach/effort", { method: "POST", body: "not json" }));
    expect(res.status).toBe(400);
    expect(effortRequest.mock.calls[0]![0]).toBeNull();
  });

  it("reads and keeps with the athlete's own client, on the day it is for them, with their own watch rules, whatever can be rated and not only the few shown", async () => {
    getAuthUser.mockResolvedValue({ data: { user: { id: USER } } });
    effortRequest.mockResolvedValue({ status: 200, body: { kind: "rated" } });
    await call();
    expect(replyStore).toHaveBeenCalledWith(own, admin, USER, process.env["SUPABASE_SERVICE_ROLE_KEY"]);
    expect(coachStore).toHaveBeenCalledWith(own, USER);
    const deps = depsOf();
    expect(deps.shared).toBe(true);
    await deps.asked();
    expect(askedEfforts).toHaveBeenCalledWith(own, USER, expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), "Europe/Helsinki", [{ marker: "rules" }], deps.replies, Infinity);
    expect(watchRulesFromIntake).toHaveBeenCalledWith({ marker: "intake" });
  });

  it("has the coach off for an athlete with no coach, one who has not chosen to share, and one whose state cannot be read", async () => {
    getAuthUser.mockResolvedValue({ data: { user: { id: USER } } });
    effortRequest.mockResolvedValue({ status: 503, body: { kind: "not_set_up" } });
    for (const read of [async () => null, async () => ({ shared: false, intake: {} }), async () => { throw new Error("down"); }]) {
      state.mockImplementation(read);
      effortRequest.mockClear();
      await call();
      expect(depsOf().shared).toBe(false);
    }
  });
});

vi.mock("@/lib/coach/planner-gate", () => ({ legacyRoute: (_id: string, run: () => Promise<Response>) => run() }));
