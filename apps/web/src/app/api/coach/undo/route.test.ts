/**
 * /api/coach/undo: a signed-out caller is refused before anything is read, a saved workout is moved to the Trash with the app's own delete, for the signed-in athlete's own session, and an accepted week or swimming plan is taken back
 * only where the deployment has switched writing them on.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const undoRequest = vi.fn();
const deleteSession = vi.fn();
const coachStore = vi.fn<(client: unknown, userId: string) => unknown>(() => ({ marker: "store" }));
const replyStore = vi.fn<(client: unknown, admin: unknown, userId: string) => unknown>(() => ({ marker: "replies" }));
const weekWriter = vi.fn((_client: unknown, _userId: string) => ({ marker: "weeks" }));
const swimWriter = vi.fn((...args: unknown[]) => ({ marker: "swims", count: args.length }));
const changeSwimPlanStatus = vi.fn();
const revalidatePath = vi.fn();
const getAuthUser = vi.fn();
const admin = { marker: "admin" };
const own = { marker: "own" };

vi.mock("@/lib/supabase/server", () => ({ createAdmin: () => admin, createClient: async () => own, getAuthUser }));
vi.mock("@/lib/coach/undo-request", () => ({ undoRequest }));
vi.mock("@/lib/coach/coach-store", () => ({ coachStore }));
vi.mock("@/lib/coach/reply-store", () => ({ replyStore }));
vi.mock("@/lib/coach/week-writer", () => ({ weekWriter }));
vi.mock("@/lib/coach/swim-writer", () => ({ swimWriter, courseSwimActions: (actions: unknown) => actions }));
vi.mock("@/lib/swim/actions", () => ({ changeSwimPlanStatus }));
vi.mock("@/lib/swim/course-actions", () => ({ previewPrivateSwimCourse: vi.fn(), importPrivateSwimCourse: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("@/lib/sessions/actions", () => ({ deleteSession }));

const USER = "11111111-2222-3333-4444-555555555555";
const post = async (body: unknown) => {
  const { POST } = await import("./route");
  const res = await POST(new Request("http://localhost/api/coach/undo", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }));
  return { status: res.status, body: await res.json(), cache: res.headers.get("Cache-Control") };
};

describe("POST /api/coach/undo", () => {
  const switched = process.env["COACH_WRITE_WEEKS"];
  beforeEach(() => {
    undoRequest.mockReset();
    undoRequest.mockResolvedValue({ status: 200, body: { kind: "undone" } });
    deleteSession.mockReset();
    deleteSession.mockResolvedValue({ ok: true, sessionId: "s1", restoreUrl: "/api/sessions/s1/restore" });
    weekWriter.mockClear();
    swimWriter.mockClear();
    changeSwimPlanStatus.mockReset();
    changeSwimPlanStatus.mockResolvedValue({ ok: true });
    revalidatePath.mockClear();
    getAuthUser.mockResolvedValue({ data: { user: { id: USER } } });
    delete process.env["COACH_WRITE_WEEKS"];
  });
  afterEach(() => {
    if (switched === undefined) delete process.env["COACH_WRITE_WEEKS"];
    else process.env["COACH_WRITE_WEEKS"] = switched;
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

  it("gives no way to take a week or a swimming plan back unless the deployment has switched writing on, and the athlete's own client when it has", async () => {
    for (const off of [undefined, "0", "true", ""]) {
      if (off === undefined) delete process.env["COACH_WRITE_WEEKS"];
      else process.env["COACH_WRITE_WEEKS"] = off;
      await post({ proposalId: "p1" });
      expect(undoRequest.mock.calls.at(-1)![0]).not.toHaveProperty("weeks");
      expect(undoRequest.mock.calls.at(-1)![0]).not.toHaveProperty("swims");
    }
    expect(weekWriter).not.toHaveBeenCalled();
    expect(swimWriter).not.toHaveBeenCalled();
    process.env["COACH_WRITE_WEEKS"] = "1";
    await post({ proposalId: "p1" });
    expect(undoRequest.mock.calls.at(-1)![0]).toMatchObject({ weeks: { marker: "weeks" }, swims: { marker: "swims" } });
    expect(weekWriter).toHaveBeenCalledWith(own, USER);
    expect(swimWriter).toHaveBeenCalledWith(own, USER, { preview: expect.any(Function), import: expect.any(Function), archive: expect.any(Function) });
  });

  it("archives a swimming plan with the module's own status change, for the plan and revision it is given", async () => {
    process.env["COACH_WRITE_WEEKS"] = "1";
    await post({ proposalId: "p1" });
    const { archive } = swimWriter.mock.calls[0]![2] as { archive: (planId: string, revision: number) => Promise<unknown> };
    await archive("plan-1", 7);
    expect(changeSwimPlanStatus).toHaveBeenCalledWith("plan-1", 7, "archived");
  });

  it("has the pages that show the plan read again when a week or a swimming plan was taken out of it, and only then", async () => {
    await post({ proposalId: "p1" });
    expect(revalidatePath).not.toHaveBeenCalled();
    process.env["COACH_WRITE_WEEKS"] = "1";
    for (const body of [{ kind: "changed" }, { kind: "cannot" }, { kind: "failed", code: "not_kept" }]) {
      undoRequest.mockResolvedValue({ status: 200, body });
      await post({ proposalId: "p1" });
    }
    expect(revalidatePath).not.toHaveBeenCalled();
    undoRequest.mockResolvedValue({ status: 200, body: { kind: "undone" } });
    await post({ proposalId: "p1" });
    expect(revalidatePath.mock.calls.map(([path]) => path)).toEqual(["/app", "/app/plan", "/app/programs", "/app/swim", "/app/coach"]);
  });

  it("has the pages that read how they swim read again when what was put back was that, and only then", async () => {
    await post({ proposalId: "p1" });
    expect(revalidatePath).not.toHaveBeenCalled();
    undoRequest.mockResolvedValue({ status: 200, body: { kind: "undone", swimFacts: true } });
    await post({ proposalId: "p1" });
    expect(revalidatePath.mock.calls.map(([path]) => path)).toEqual(["/app/settings", "/app/settings/swim", "/app/swim/setup"]);
    expect(undoRequest.mock.calls.at(-1)![0]).toHaveProperty("swimFacts");
  });
});

vi.mock("@/lib/coach/planner-gate", () => ({ legacyRoute: (_id: string, run: () => Promise<Response>) => run() }));
