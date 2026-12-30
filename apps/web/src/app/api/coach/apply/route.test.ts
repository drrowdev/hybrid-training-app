/**
 * /api/coach/apply: a signed-out caller is refused before anything is read, and an accepted week is written into the athlete's plan only where the deployment has switched that on.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const applyRequest = vi.fn();
const getAuthUser = vi.fn();
const weekWriter = vi.fn((_client: unknown, _userId: string) => ({ marker: "weeks" }));
const swimWriter = vi.fn((...args: unknown[]) => ({ marker: "swims", count: args.length }));
const previewPrivateSwimCourse = vi.fn();
const importPrivateSwimCourse = vi.fn();
const admin = { marker: "admin" };
const own = { marker: "own", from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { timezone: "UTC" } }) }) }) }) };

vi.mock("@/lib/supabase/server", () => ({ createAdmin: () => admin, createClient: async () => own, getAuthUser }));
vi.mock("@/lib/coach/reply-request", () => ({ applyRequest }));
vi.mock("@/lib/coach/week-writer", () => ({ weekWriter }));
vi.mock("@/lib/coach/swim-writer", () => ({ swimWriter, courseSwimActions: (actions: unknown) => actions }));
vi.mock("@/lib/swim/course-actions", () => ({ previewPrivateSwimCourse, importPrivateSwimCourse }));
vi.mock("@/lib/coach/coach-store", () => ({ coachStore: () => ({ marker: "store" }) }));
vi.mock("@/lib/coach/reply-store", () => ({ replyStore: () => ({ marker: "replies" }) }));
vi.mock("@/lib/coach/workout-writer", () => ({ workoutWriter: () => ({ marker: "workouts" }) }));
vi.mock("@/lib/export/personal-export", () => ({ buildPersonalExport: vi.fn() }));
vi.mock("@/lib/sessions/actions", () => ({ addCardioBlock: vi.fn(), completeSessionResult: vi.fn() }));
const revalidatePath = vi.fn();
vi.mock("next/cache", () => ({ revalidatePath }));
const runMatch = vi.fn();
vi.mock("@/lib/coach/watch-match-run", () => ({ runMatch }));
vi.mock("@/lib/coach/watch-match-writer", () => ({ matchWriter: () => ({ marker: "match" }) }));

const USER = "11111111-2222-3333-4444-555555555555";
const post = async (body: unknown) => {
  const { POST } = await import("./route");
  const res = await POST(new Request("http://localhost/api/coach/apply", { method: "POST", body: JSON.stringify(body) }));
  return { status: res.status, body: await res.json(), cache: res.headers.get("Cache-Control") };
};

describe("POST /api/coach/apply", () => {
  const switched = process.env["COACH_WRITE_WEEKS"];
  beforeEach(() => {
    applyRequest.mockReset();
    applyRequest.mockResolvedValue({ status: 200, body: { kind: "applied" } });
    runMatch.mockReset();
    runMatch.mockResolvedValue({ status: "none" });
    weekWriter.mockClear();
    swimWriter.mockClear();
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
    expect(await post({ proposalId: "p1" })).toMatchObject({ status: 401, body: { kind: "signed_out" } });
    expect(applyRequest).not.toHaveBeenCalled();
  });

  it("has the pages that show the plan read again when a week was added to it, and only then", async () => {
    process.env["COACH_WRITE_WEEKS"] = "1";
    await post({ proposalId: "p1" });
    expect(revalidatePath).not.toHaveBeenCalled();
    applyRequest.mockResolvedValue({ status: 200, body: { kind: "review", revision: "a".repeat(32) } });
    await post({ proposalId: "p1" });
    expect(revalidatePath).not.toHaveBeenCalled();
    applyRequest.mockResolvedValue({ status: 200, body: { kind: "applied", written: { added: [], notAdded: [] } } });
    await post({ proposalId: "p1" });
    expect(revalidatePath.mock.calls.map(([path]) => path)).toEqual(["/app", "/app/plan", "/app/programs"]);
  });

  it("marks the recorded runs and rides done by the watch right after a week was added, and still answers when that fails", async () => {
    process.env["COACH_WRITE_WEEKS"] = "1";
    await post({ proposalId: "p1" });
    applyRequest.mockResolvedValue({ status: 200, body: { kind: "review", revision: "a".repeat(32) } });
    await post({ proposalId: "p1" });
    expect(runMatch).not.toHaveBeenCalled();
    applyRequest.mockResolvedValue({ status: 200, body: { kind: "applied", written: { added: [], notAdded: [] } } });
    runMatch.mockRejectedValue(new Error("down"));
    expect(await post({ proposalId: "p1" })).toMatchObject({ status: 200, body: { kind: "applied" } });
    expect(runMatch).toHaveBeenCalledTimes(1);
    expect(revalidatePath.mock.calls.map(([path]) => path)).toEqual(["/app", "/app/plan", "/app/programs"]);
  });

  it("gives no writer for the athlete's plan unless the deployment has switched it on, and the athlete's own client when it has", async () => {
    await post({ proposalId: "p1" });
    expect(applyRequest.mock.calls[0]![0]).not.toHaveProperty("weeks");
    expect(weekWriter).not.toHaveBeenCalled();
    for (const off of ["0", "true", ""]) {
      process.env["COACH_WRITE_WEEKS"] = off;
      await post({ proposalId: "p1" });
      expect(applyRequest.mock.calls.at(-1)![0]).not.toHaveProperty("weeks");
    }
    process.env["COACH_WRITE_WEEKS"] = "1";
    expect(await post({ proposalId: "p1", confirm: { acceptOverlap: true } })).toEqual({ status: 200, body: { kind: "applied" }, cache: "no-store" });
    expect(applyRequest.mock.calls.at(-1)![0]).toMatchObject({ weeks: { marker: "weeks" } });
    expect(weekWriter).toHaveBeenCalledWith(own, USER);
    expect(applyRequest.mock.calls.at(-1)![1]).toEqual({ proposalId: "p1", confirm: { acceptOverlap: true } });
  });

  it("gives no writer for a swimming plan unless the deployment has switched writing on, and the swimming module's own actions and the athlete's own client when it has", async () => {
    await post({ proposalId: "p1" });
    expect(applyRequest.mock.calls[0]![0]).not.toHaveProperty("swims");
    expect(swimWriter).not.toHaveBeenCalled();
    process.env["COACH_WRITE_WEEKS"] = "1";
    await post({ proposalId: "p1" });
    expect(applyRequest.mock.calls.at(-1)![0]).toMatchObject({ swims: { marker: "swims" } });
    expect(swimWriter).toHaveBeenCalledWith(own, USER, { preview: previewPrivateSwimCourse, import: importPrivateSwimCourse }, expect.any(Function));
  });

  it("has the pages that read how they swim read again when it was changed, and only then", async () => {
    await post({ proposalId: "p1" });
    expect(revalidatePath).not.toHaveBeenCalled();
    applyRequest.mockResolvedValue({ status: 200, body: { kind: "applied", swimFacts: true } });
    await post({ proposalId: "p1" });
    expect(revalidatePath.mock.calls.map(([path]) => path)).toEqual(["/app/settings", "/app/settings/swim", "/app/swim/setup"]);
    expect(applyRequest.mock.calls.at(-1)![0]).toHaveProperty("swimFacts");
  });
});

vi.mock("@/lib/coach/planner-gate", () => ({ legacyRoute: (_id: string, run: () => Promise<Response>) => run() }));
