/**
 * /api/coach/undo: a signed-out caller is refused before anything is read, and a saved workout is moved to the Trash with the app's own delete, for the signed-in athlete's own session.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const undoRequest = vi.fn();
const deleteSession = vi.fn();
const coachStore = vi.fn<(client: unknown, userId: string) => unknown>(() => ({ marker: "store" }));
const replyStore = vi.fn<(client: unknown, admin: unknown, userId: string) => unknown>(() => ({ marker: "replies" }));
const getAuthUser = vi.fn();
const admin = { marker: "admin" };
const own = { marker: "own" };

vi.mock("@/lib/supabase/server", () => ({ createAdmin: () => admin, createClient: async () => own, getAuthUser }));
vi.mock("@/lib/coach/undo-request", () => ({ undoRequest }));
vi.mock("@/lib/coach/coach-store", () => ({ coachStore }));
vi.mock("@/lib/coach/reply-store", () => ({ replyStore }));
vi.mock("@/lib/sessions/actions", () => ({ deleteSession }));

const USER = "11111111-2222-3333-4444-555555555555";
const post = async (body: unknown) => {
  const { POST } = await import("./route");
  const res = await POST(new Request("http://localhost/api/coach/undo", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }));
  return { status: res.status, body: await res.json(), cache: res.headers.get("Cache-Control") };
};

describe("POST /api/coach/undo", () => {
  beforeEach(() => {
    undoRequest.mockReset();
    undoRequest.mockResolvedValue({ status: 200, body: { kind: "undone" } });
    deleteSession.mockReset();
    deleteSession.mockResolvedValue({ ok: true, sessionId: "s1", restoreUrl: "/api/sessions/s1/restore" });
    getAuthUser.mockResolvedValue({ data: { user: { id: USER } } });
  });

  it("refuses a caller who is not signed in and reads nothing", async () => {
    getAuthUser.mockResolvedValue({ data: { user: null } });
    expect(await post({ proposalId: "p1" })).toEqual({ status: 401, body: { kind: "signed_out" }, cache: "no-store" });
    expect(undoRequest).not.toHaveBeenCalled();
  });

  it("gives the request the athlete's own stores and the body as sent, and returns the answer as it is, never cached", async () => {
    expect(await post({ proposalId: "p1" })).toEqual({ status: 200, body: { kind: "undone" }, cache: "no-store" });
    expect(coachStore).toHaveBeenCalledWith(admin, USER);
    expect(replyStore).toHaveBeenCalledWith(own, admin, USER, process.env["SUPABASE_SERVICE_ROLE_KEY"]);
    expect(undoRequest.mock.calls[0]![1]).toEqual({ proposalId: "p1" });
  });

  it("gives the request no body when what was sent is not json", async () => {
    await post("not json");
    expect(undoRequest.mock.calls[0]![1]).toBeNull();
  });

  it("removes a session through the app's own delete, and says whether it did", async () => {
    await post({ proposalId: "p1" });
    const { removeSession } = undoRequest.mock.calls[0]![0] as { removeSession: (id: string) => Promise<boolean> };
    expect(await removeSession("s1")).toBe(true);
    const form = deleteSession.mock.calls[0]![0] as FormData;
    expect(form.get("id")).toBe("s1");
    deleteSession.mockResolvedValue({ ok: false, error: "Not signed in." });
    expect(await removeSession("s1")).toBe(false);
  });
});
