import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { example } from "../../../../../coach/src/sample";
import { GET, POST } from "./route";

const owner = "11111111-1111-4111-8111-111111111111";
const mocks = vi.hoisted(() => ({
  user: vi.fn(), state: vi.fn(), read: vi.fn(), admin: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({
  getAuthUser: mocks.user, createClient: async () => ({ role: "signed-in" }), createAdmin: mocks.admin,
}));
vi.mock("@/lib/coach/coach-store", () => ({ coachStore: () => ({ state: mocks.state }) }));
vi.mock("@/lib/coach/head-coach-record", () => ({ readHeadCoachRecord: mocks.read }));
vi.mock("@/lib/coach/head-coach-journal", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/coach/head-coach-journal")>(),
  journalStore: () => ({ read: async () => null }),
}));

const post = (body: unknown, origin = "https://example.test") => POST(new Request("https://example.test/api/head-coach", {
  method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body),
}));

describe("Head Coach access", () => {
  beforeEach(() => {
    vi.stubEnv("HEAD_COACH_ENABLED", "1");
    vi.stubEnv("HEAD_COACH_AZURE_ENABLED", "0");
    vi.stubEnv("GARMIN_PERSONAL_USER_ID", owner);
    mocks.user.mockResolvedValue({ data: { user: { id: owner } } });
    mocks.state.mockResolvedValue({ shared: true, intake: {} });
    mocks.read.mockResolvedValue({ athlete: example, identity: ["Private name"] });
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });

  it("requires the feature, owner and sharing before reading history", async () => {
    vi.stubEnv("HEAD_COACH_ENABLED", "0");
    expect((await GET()).status).toBe(404);
    vi.stubEnv("HEAD_COACH_ENABLED", "1");
    mocks.user.mockResolvedValueOnce({ data: { user: null } });
    expect((await GET()).status).toBe(401);
    mocks.user.mockResolvedValueOnce({ data: { user: { id: "another" } } });
    expect((await GET()).status).toBe(403);
    mocks.state.mockResolvedValueOnce({ shared: false });
    expect((await post({})).status).toBe(403);
    expect((await post({}, "https://other.test")).status).toBe(403);
    expect(mocks.read).not.toHaveBeenCalled();
    expect(mocks.admin).not.toHaveBeenCalled();
  });

  it("reads with the signed-in client and keeps identity out of the uncached response", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(mocks.read).toHaveBeenCalledWith({ role: "signed-in" }, owner, {}, expect.any(Date));
    const data = await response.json();
    expect(data.canConsult).toBe(false);
    expect(data.athlete).toEqual({ ...example, live: true });
    expect(JSON.stringify(data)).not.toContain("Private name");
    expect(JSON.stringify(data)).not.toContain(owner);
    expect(mocks.admin).not.toHaveBeenCalled();
  });

  it("rejects consultations before claiming a journal when coaching is off, even for an older client", async () => {
    const { version, revision, state } = await (await GET()).json();
    const response = await post({ version, revision, command: {
      kind: "consult", mode: "manual", action: "discuss", question: "Review", available: state.available,
    } });
    expect(response.status).toBe(503);
    expect(mocks.admin).not.toHaveBeenCalled();
    vi.stubEnv("HEAD_COACH_AZURE_ENABLED", "1");
    vi.stubEnv("COACH_MONTHLY_CAP_USD", "2");
    vi.stubEnv("COACH_AZURE_API_KEY", "synthetic-only");
    vi.stubEnv("COACH_AZURE_BASE_URL", "https://hta-coach-eu.openai.azure.com/openai/v1");
    const enabled = await (await GET()).json();
    expect(enabled.canConsult).toBe(true);
    expect(JSON.stringify(enabled)).not.toContain("synthetic-only");
  });
});
