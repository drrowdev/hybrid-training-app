/**
 * /api/coach/week: signed-out callers are refused, and the layout is made for the signed-in athlete only: their export is read with their own client, and the sync that precedes it is theirs and no one else's.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const weekLayoutRequest = vi.fn();
const coachStore = vi.fn<(client: unknown, userId: string) => unknown>(() => ({ marker: "store" }));
const replyStore = vi.fn<(client: unknown, admin: unknown, userId: string) => unknown>(() => ({ marker: "replies" }));
const buildPersonalExport = vi.fn();
const syncOwnerGarmin = vi.fn<(input: { env: unknown; userId: string; client: (apiKey: string) => unknown; store: unknown }) => Promise<unknown>>(async () => ({ ok: true, synced: true }));
const createGarminClient = vi.fn((options: { apiKey: string }) => ({ marker: "garmin", ...options }));
const garminStore = vi.fn<(client: unknown, userId: string) => unknown>(() => ({ marker: "garmin store" }));
const getAuthUser = vi.fn();
const admin = { marker: "admin" };
const own = { marker: "own", from: vi.fn(() => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { timezone: "Europe/Helsinki" } }) }) }) })) };

vi.mock("@/lib/supabase/server", () => ({ createAdmin: () => admin, createClient: async () => own, getAuthUser }));
vi.mock("@/lib/coach/week-layout-request", () => ({ weekLayoutRequest }));
vi.mock("@/lib/coach/coach-store", () => ({ coachStore }));
vi.mock("@/lib/coach/reply-store", () => ({ replyStore }));
vi.mock("@/lib/export/personal-export", () => ({ buildPersonalExport }));
vi.mock("@/lib/garmin/owner-sync", () => ({ syncOwnerGarmin }));
vi.mock("@/lib/garmin/client", () => ({ createGarminClient }));
vi.mock("@/lib/garmin/store", () => ({ garminStore }));

const USER = "11111111-2222-3333-4444-555555555555";
const call = async () => {
  const { POST } = await import("./route");
  const res = await POST();
  return { status: res.status, body: await res.json() };
};

describe("POST /api/coach/week", () => {
  beforeEach(() => {
    weekLayoutRequest.mockReset();
    syncOwnerGarmin.mockClear();
    garminStore.mockClear();
    coachStore.mockClear();
    replyStore.mockClear();
    buildPersonalExport.mockReset();
  });

  it("refuses a caller who is not signed in and makes nothing", async () => {
    getAuthUser.mockResolvedValue({ data: { user: null } });
    expect(await call()).toEqual({ status: 401, body: { kind: "signed_out" } });
    expect(weekLayoutRequest).not.toHaveBeenCalled();
  });

  it("lays out the week for the signed-in athlete, with their store and their own client for what is kept, and returns the answer as it is", async () => {
    getAuthUser.mockResolvedValue({ data: { user: { id: USER } } });
    weekLayoutRequest.mockResolvedValue({ status: 200, body: { kind: "made" } });
    expect(await call()).toEqual({ status: 200, body: { kind: "made" } });
    expect(coachStore).toHaveBeenCalledWith(admin, USER);
    expect(replyStore).toHaveBeenCalledWith(own, admin, USER);
    expect((weekLayoutRequest.mock.calls[0]![0] as { timezone?: string; scheduled?: boolean }).timezone).toBe("Europe/Helsinki");
    // A request from the button is not a scheduled one.
    expect((weekLayoutRequest.mock.calls[0]![0] as { scheduled?: boolean }).scheduled).toBeUndefined();
    expect((weekLayoutRequest.mock.calls[0]![0] as { again?: boolean }).again).toBe(true);
  });

  it("passes a refusal or a failure on with its status", async () => {
    getAuthUser.mockResolvedValue({ data: { user: { id: USER } } });
    weekLayoutRequest.mockResolvedValue({ status: 503, body: { kind: "not_set_up" } });
    expect(await call()).toEqual({ status: 503, body: { kind: "not_set_up" } });
  });

  it("reads the export with the athlete's own client and not the service role's", async () => {
    getAuthUser.mockResolvedValue({ data: { user: { id: USER } } });
    weekLayoutRequest.mockResolvedValue({ status: 200, body: { kind: "made" } });
    await call();
    const deps = weekLayoutRequest.mock.calls[0]![0] as { readExport: () => Promise<unknown> };
    buildPersonalExport.mockResolvedValue({ ok: true, payload: { a: 1 } });
    expect(await deps.readExport()).toEqual({ ok: true, payload: { a: 1 } });
    expect(buildPersonalExport).toHaveBeenCalledWith(own, { id: USER });
    buildPersonalExport.mockResolvedValue({ ok: false });
    expect(await deps.readExport()).toEqual({ ok: false });
  });

  it("brings the Garmin activities up to date for the signed-in athlete only, with the service role", async () => {
    getAuthUser.mockResolvedValue({ data: { user: { id: USER } } });
    weekLayoutRequest.mockResolvedValue({ status: 200, body: { kind: "made" } });
    await call();
    const deps = weekLayoutRequest.mock.calls[0]![0] as { freshen: () => Promise<unknown> };
    syncOwnerGarmin.mockResolvedValue({ ok: false, code: "rate_limited" });
    expect(await deps.freshen()).toEqual({ ok: false, code: "rate_limited" });
    const input = syncOwnerGarmin.mock.calls[0]![0];
    expect(input.userId).toBe(USER);
    expect(garminStore).toHaveBeenCalledWith(admin, USER);
    expect(input.client("the-garmin-key")).toMatchObject({ marker: "garmin", apiKey: "the-garmin-key" });
  });
});

vi.mock("@/lib/coach/planner-gate", () => ({ legacyRoute: (_id: string, run: () => Promise<Response>) => run() }));
