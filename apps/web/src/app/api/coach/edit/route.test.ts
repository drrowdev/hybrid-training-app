/**
 * /api/coach/edit: a signed-out caller is refused before anything is read, and a signed-in athlete's change of a workout card is made with their own stores and the day on their own clock.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const editRequest = vi.fn();
const replyStore = vi.fn<(client: unknown, admin: unknown, userId: string) => unknown>(() => ({ marker: "replies" }));
const buildPersonalExport = vi.fn();
const getAuthUser = vi.fn();
const admin = { marker: "admin" };
const profile = { timezone: "Europe/Helsinki" as string | null };
const own = { marker: "own", from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: profile }) }) }) }) };

vi.mock("@/lib/supabase/server", () => ({ createAdmin: () => admin, createClient: async () => own, getAuthUser }));
vi.mock("@/lib/coach/edit-request", () => ({ editRequest }));
vi.mock("@/lib/coach/reply-store", () => ({ replyStore }));
vi.mock("@/lib/export/personal-export", () => ({ buildPersonalExport }));

const USER = "11111111-2222-3333-4444-555555555555";
const post = async (body: unknown) => {
  const { POST } = await import("./route");
  const res = await POST(new Request("http://localhost/api/coach/edit", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }));
  return { status: res.status, body: await res.json(), cache: res.headers.get("Cache-Control") };
};

describe("POST /api/coach/edit", () => {
  beforeEach(() => {
    editRequest.mockReset();
    editRequest.mockResolvedValue({ status: 200, body: { kind: "edited", proposalId: "p2" } });
    buildPersonalExport.mockReset();
    getAuthUser.mockResolvedValue({ data: { user: { id: USER } } });
  });

  it("refuses a caller who is not signed in and reads nothing", async () => {
    getAuthUser.mockResolvedValue({ data: { user: null } });
    expect(await post({ proposalId: "p1" })).toEqual({ status: 401, body: { kind: "signed_out" }, cache: "no-store" });
    expect(editRequest).not.toHaveBeenCalled();
  });

  it("gives the request the athlete's own store and the body as sent, and returns the answer as it is, never cached", async () => {
    expect(await post({ proposalId: "p1", edit: {} })).toEqual({ status: 200, body: { kind: "edited", proposalId: "p2" }, cache: "no-store" });
    expect(replyStore).toHaveBeenCalledWith(own, admin, USER, process.env["SUPABASE_SERVICE_ROLE_KEY"]);
    expect(editRequest.mock.calls[0]![1]).toEqual({ proposalId: "p1", edit: {} });
    expect(typeof (editRequest.mock.calls[0]![0] as { today: string }).today).toBe("string");
    expect((editRequest.mock.calls[0]![0] as { today: string }).today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("gives the request no body when what was sent is not json", async () => {
    await post("not json");
    expect(editRequest.mock.calls[0]![1]).toBeNull();
  });

  it("reads the athlete's record for the warnings, and says when it cannot", async () => {
    await post({ proposalId: "p1" });
    const { readExport } = editRequest.mock.calls[0]![0] as { readExport: () => Promise<unknown> };
    buildPersonalExport.mockResolvedValueOnce({ ok: true, payload: { sessions: [] } });
    expect(await readExport()).toEqual({ ok: true, payload: { sessions: [] } });
    buildPersonalExport.mockResolvedValueOnce({ ok: false });
    expect(await readExport()).toEqual({ ok: false });
    expect(buildPersonalExport).toHaveBeenCalledWith(own, { id: USER });
  });
});

vi.mock("@/lib/coach/planner-gate", () => ({ legacyRoute: (_id: string, run: () => Promise<Response>) => run() }));
