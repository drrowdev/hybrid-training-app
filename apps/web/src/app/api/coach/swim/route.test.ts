/**
 * /api/coach/swim: signed-out callers are refused, and the plan is set up for the signed-in athlete only: their export is read with their own client, the swimming module is asked for a preview and nothing is written to it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const swimPlanRequest = vi.fn();
const coachStore = vi.fn<(client: unknown, userId: string) => unknown>(() => ({ marker: "store" }));
const replyStore = vi.fn<(client: unknown, admin: unknown, userId: string) => unknown>(() => ({ marker: "replies" }));
const buildPersonalExport = vi.fn();
const syncOwnerGarmin = vi.fn<(input: { env: unknown; userId: string; client: (apiKey: string) => unknown; store: unknown }) => Promise<unknown>>(async () => ({ ok: true, synced: true }));
const createGarminClient = vi.fn((options: { apiKey: string }) => ({ marker: "garmin", ...options }));
const garminStore = vi.fn<(client: unknown, userId: string) => unknown>(() => ({ marker: "garmin store" }));
const previewPrivateSwimCourse = vi.fn();
const importPrivateSwimCourse = vi.fn();
const getAuthUser = vi.fn();
const admin = { marker: "admin" };
const own = { marker: "own", from: vi.fn(() => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { timezone: "Europe/Helsinki" } }) }) }) })) };

vi.mock("@/lib/supabase/server", () => ({ createAdmin: () => admin, createClient: async () => own, getAuthUser }));
vi.mock("@/lib/coach/swim-plan-request", () => ({ swimPlanRequest }));
vi.mock("@/lib/coach/coach-store", () => ({ coachStore }));
vi.mock("@/lib/coach/reply-store", () => ({ replyStore }));
vi.mock("@/lib/export/personal-export", () => ({ buildPersonalExport }));
vi.mock("@/lib/garmin/owner-sync", () => ({ syncOwnerGarmin }));
vi.mock("@/lib/garmin/client", () => ({ createGarminClient }));
vi.mock("@/lib/garmin/store", () => ({ garminStore }));
vi.mock("@/lib/swim/course-actions", () => ({ previewPrivateSwimCourse, importPrivateSwimCourse }));

const USER = "11111111-2222-3333-4444-555555555555";
const call = async () => {
  const { POST } = await import("./route");
  const res = await POST();
  return { status: res.status, body: await res.json() };
};
const depsOf = () => swimPlanRequest.mock.calls[0]![0] as {
  readExport: () => Promise<unknown>; freshen: () => Promise<unknown>; previewSwim: (form: Record<string, string>) => Promise<unknown>; timezone?: string;
};

describe("POST /api/coach/swim", () => {
  const switched = process.env["COACH_WRITE_WEEKS"];
  beforeEach(() => {
    process.env["COACH_WRITE_WEEKS"] = "1";
    swimPlanRequest.mockReset();
    syncOwnerGarmin.mockClear();
    garminStore.mockClear();
    coachStore.mockClear();
    replyStore.mockClear();
    previewPrivateSwimCourse.mockReset();
    importPrivateSwimCourse.mockReset();
    buildPersonalExport.mockReset();
  });
  afterEach(() => {
    if (switched === undefined) delete process.env["COACH_WRITE_WEEKS"];
    else process.env["COACH_WRITE_WEEKS"] = switched;
  });

  it("refuses a caller who is not signed in and makes nothing", async () => {
    getAuthUser.mockResolvedValue({ data: { user: null } });
    expect(await call()).toEqual({ status: 401, body: { kind: "signed_out" } });
    expect(swimPlanRequest).not.toHaveBeenCalled();
  });

  it("asks for no plan where writing is not switched on, since an accepted plan could not be written: it is not set up, and nothing is read or paid for", async () => {
    getAuthUser.mockResolvedValue({ data: { user: { id: USER } } });
    swimPlanRequest.mockResolvedValue({ status: 200, body: { kind: "made" } });
    for (const off of [undefined, "0", "true", ""]) {
      if (off === undefined) delete process.env["COACH_WRITE_WEEKS"]; else process.env["COACH_WRITE_WEEKS"] = off;
      expect(await call(), String(off)).toEqual({ status: 503, body: { kind: "not_set_up" } });
    }
    expect(swimPlanRequest).not.toHaveBeenCalled();
    expect(buildPersonalExport).not.toHaveBeenCalled();
    process.env["COACH_WRITE_WEEKS"] = "1";
    expect(await call()).toEqual({ status: 200, body: { kind: "made" } });
  });

  it("sets up the plan for the signed-in athlete, with their store and their own client for what is kept, and returns the answer as it is", async () => {
    getAuthUser.mockResolvedValue({ data: { user: { id: USER } } });
    swimPlanRequest.mockResolvedValue({ status: 200, body: { kind: "made" } });
    expect(await call()).toEqual({ status: 200, body: { kind: "made" } });
    expect(coachStore).toHaveBeenCalledWith(admin, USER);
    expect(replyStore).toHaveBeenCalledWith(own, admin, USER);
    expect(depsOf().timezone).toBe("Europe/Helsinki");
  });

  it("passes a refusal or a failure on with its status", async () => {
    getAuthUser.mockResolvedValue({ data: { user: { id: USER } } });
    swimPlanRequest.mockResolvedValue({ status: 503, body: { kind: "not_set_up" } });
    expect(await call()).toEqual({ status: 503, body: { kind: "not_set_up" } });
  });

  it("reads the export with the athlete's own client and not the service role's", async () => {
    getAuthUser.mockResolvedValue({ data: { user: { id: USER } } });
    swimPlanRequest.mockResolvedValue({ status: 200, body: { kind: "made" } });
    await call();
    buildPersonalExport.mockResolvedValue({ ok: true, payload: { a: 1 } });
    expect(await depsOf().readExport()).toEqual({ ok: true, payload: { a: 1 } });
    expect(buildPersonalExport).toHaveBeenCalledWith(own, { id: USER });
    buildPersonalExport.mockResolvedValue({ ok: false });
    expect(await depsOf().readExport()).toEqual({ ok: false });
  });

  it("brings the Garmin activities up to date for the signed-in athlete only, with the service role", async () => {
    getAuthUser.mockResolvedValue({ data: { user: { id: USER } } });
    swimPlanRequest.mockResolvedValue({ status: 200, body: { kind: "made" } });
    await call();
    syncOwnerGarmin.mockResolvedValue({ ok: false, code: "rate_limited" });
    expect(await depsOf().freshen()).toEqual({ ok: false, code: "rate_limited" });
    const input = syncOwnerGarmin.mock.calls[0]![0];
    expect(input.userId).toBe(USER);
    expect(garminStore).toHaveBeenCalledWith(admin, USER);
  });

  it("asks the swimming module for a preview and for nothing else: the plan is never saved from this route", async () => {
    getAuthUser.mockResolvedValue({ data: { user: { id: USER } } });
    swimPlanRequest.mockResolvedValue({ status: 200, body: { kind: "made" } });
    await call();
    previewPrivateSwimCourse.mockResolvedValue({ guidance: "Start with shorter swims." });
    expect(await depsOf().previewSwim({ pool: "25m", weeks: "4" })).toEqual({ ok: false, reason: "guidance" });
    const sent = previewPrivateSwimCourse.mock.calls[0]![0] as FormData;
    expect([sent.get("pool"), sent.get("weeks")]).toEqual(["25m", "4"]);
    expect(importPrivateSwimCourse).not.toHaveBeenCalled();
  });
});

vi.mock("@/lib/coach/planner-gate", () => ({ legacyRoute: (_id: string, run: () => Promise<Response>) => run() }));
