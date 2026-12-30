/**
 * /api/coach/note: signed-out callers are refused, and the note is written for the signed-in athlete only, so that the sync of the personal Garmin account that precedes it is theirs and no one else's.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const writeNoteRequest = vi.fn();
const coachStore = vi.fn<(client: unknown, userId: string) => unknown>(() => ({ marker: "store" }));
const replyStore = vi.fn<(client: unknown, admin: unknown, userId: string) => unknown>(() => ({ marker: "replies" }));
const coachLabels = vi.fn<(profile: unknown) => { day: (ymd: string) => string; weekday: (ymd: string) => string }>(() => ({ day: (ymd) => `D:${ymd}`, weekday: (ymd) => `W:${ymd}` }));
const buildPersonalExport = vi.fn();
const syncOwnerGarmin = vi.fn<(input: { env: unknown; userId: string; client: (apiKey: string) => unknown; store: unknown }) => Promise<unknown>>(async () => ({ ok: true, synced: true }));
const createGarminClient = vi.fn((options: { apiKey: string }) => ({ marker: "garmin", ...options }));
const garminStore = vi.fn<(client: unknown, userId: string) => unknown>(() => ({ marker: "garmin store" }));
const getAuthUser = vi.fn();
const admin = { marker: "admin" };
const own = { marker: "own", from: vi.fn(() => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { timezone: "Europe/Helsinki" } }) }) }) })) };

vi.mock("@/lib/supabase/server", () => ({ createAdmin: () => admin, createClient: async () => own, getAuthUser }));
vi.mock("@/lib/coach/write-note-request", () => ({ writeNoteRequest }));
vi.mock("@/lib/coach/coach-store", () => ({ coachStore }));
vi.mock("@/lib/coach/labels", () => ({ coachLabels }));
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

describe("POST /api/coach/note", () => {
  beforeEach(() => {
    writeNoteRequest.mockReset();
    syncOwnerGarmin.mockClear();
    garminStore.mockClear();
    coachStore.mockClear();
  });

  it("refuses a caller who is not signed in and writes nothing", async () => {
    getAuthUser.mockResolvedValue({ data: { user: null } });
    expect(await call()).toEqual({ status: 401, body: { kind: "signed_out" } });
    expect(writeNoteRequest).not.toHaveBeenCalled();
  });

  it("writes the note for the signed-in athlete, with their store, and returns the answer as it is", async () => {
    getAuthUser.mockResolvedValue({ data: { user: { id: USER } } });
    writeNoteRequest.mockResolvedValue({ status: 200, body: { kind: "written" } });
    expect(await call()).toEqual({ status: 200, body: { kind: "written" } });
    expect(coachStore).toHaveBeenCalledWith(admin, USER);
    // Replies are dated in the athlete's own timezone.
    expect((writeNoteRequest.mock.calls[0]![0] as { proposing: { timezone?: string } }).proposing.timezone).toBe("Europe/Helsinki");
  });

  it("brings the Garmin activities up to date for the signed-in athlete only, with the service role", async () => {
    getAuthUser.mockResolvedValue({ data: { user: { id: USER } } });
    writeNoteRequest.mockResolvedValue({ status: 200, body: { kind: "written" } });
    await call();
    const deps = writeNoteRequest.mock.calls[0]![0] as { freshen: () => Promise<unknown> };
    syncOwnerGarmin.mockResolvedValue({ ok: false, code: "rate_limited" });
    expect(await deps.freshen()).toEqual({ ok: false, code: "rate_limited" });
    const input = syncOwnerGarmin.mock.calls[0]![0];
    expect(input.userId).toBe(USER);
    expect(garminStore).toHaveBeenCalledWith(admin, USER);
    expect(input.client("the-garmin-key")).toMatchObject({ marker: "garmin", apiKey: "the-garmin-key" });
  });
});

vi.mock("@/lib/coach/planner-gate", () => ({ legacyRoute: (_id: string, run: () => Promise<Response>) => run() }));
