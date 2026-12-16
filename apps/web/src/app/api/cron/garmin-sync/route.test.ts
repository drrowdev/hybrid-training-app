/**
 * /api/cron/garmin-sync: rejects callers without the cron secret, does nothing without a key, and
 * returns counts and a status only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const saveState = vi.fn(async () => undefined);
const runGarminSync = vi.fn();
const createGarminClient = vi.fn(() => ({}));

vi.mock("@/lib/supabase/server", () => ({ createAdmin: () => ({}) }));
vi.mock("@/lib/garmin/store", () => ({ garminStore: () => ({ saveState }) }));
vi.mock("@/lib/garmin/client", () => ({ createGarminClient }));
vi.mock("@/lib/garmin/sync", () => ({ runGarminSync }));

const USER = "11111111-2222-3333-4444-555555555555";
const call = async (headers: Record<string, string> = { authorization: "Bearer cron-secret" }) => {
  const { GET } = await import("./route");
  const res = await GET(new Request("https://app.test/api/cron/garmin-sync", { headers }));
  return { status: res.status, body: await res.json() };
};

describe("GET /api/cron/garmin-sync", () => {
  beforeEach(() => {
    vi.stubEnv("CRON_SECRET", "cron-secret");
    vi.stubEnv("GARMIN_PERSONAL_API_KEY", "");
    vi.stubEnv("GARMIN_PERSONAL_USER_ID", "");
    vi.stubEnv("GARMIN_PERSONAL_KEY_EXPIRES_ON", "");
    saveState.mockClear();
    runGarminSync.mockReset();
    createGarminClient.mockClear();
  });
  afterEach(() => vi.unstubAllEnvs());

  it("refuses a caller without the secret and never reaches Garmin", async () => {
    expect((await call({})).status).toBe(401);
    expect((await call({ authorization: "Bearer wrong" })).status).toBe(401);
    vi.stubEnv("CRON_SECRET", "");
    expect((await call({ authorization: "Bearer " })).status).toBe(401);
    expect(createGarminClient).not.toHaveBeenCalled();
  });

  it("does nothing when no key is set", async () => {
    const { status, body } = await call();
    expect(status).toBe(200);
    expect(body).toEqual({ ok: true, status: "key_missing" });
    expect(createGarminClient).not.toHaveBeenCalled();
    expect(saveState).not.toHaveBeenCalled();
  });

  it("records a missing key against the account that has one configured", async () => {
    vi.stubEnv("GARMIN_PERSONAL_USER_ID", USER);
    const { body } = await call();
    expect(body).toEqual({ ok: true, status: "key_missing" });
    expect(saveState).toHaveBeenCalledWith(expect.objectContaining({ lastStatus: "key_missing" }));
  });

  it("does not call Garmin with an expired key and flags it", async () => {
    vi.stubEnv("GARMIN_PERSONAL_API_KEY", "k");
    vi.stubEnv("GARMIN_PERSONAL_USER_ID", USER);
    vi.stubEnv("GARMIN_PERSONAL_KEY_EXPIRES_ON", "2020-01-01");
    const { body } = await call();
    expect(body).toEqual({ ok: false, status: "key_rejected" });
    expect(createGarminClient).not.toHaveBeenCalled();
    expect(saveState).toHaveBeenCalledWith(expect.objectContaining({ lastStatus: "key_rejected" }));
  });

  it("runs the sync and returns counts only", async () => {
    vi.stubEnv("GARMIN_PERSONAL_API_KEY", "sentinel-key");
    vi.stubEnv("GARMIN_PERSONAL_USER_ID", USER);
    vi.stubEnv("GARMIN_PERSONAL_KEY_EXPIRES_ON", new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10));
    runGarminSync.mockResolvedValue({ status: "ok", activities: 12, lapsFetched: 12, workoutsFetched: 3, skipped: ["laps:404"] });
    const { status, body } = await call();
    expect(status).toBe(200);
    expect(body).toMatchObject({ ok: true, status: "ok", activities: 12, laps_fetched: 12, workouts_fetched: 3, skipped: ["laps:404"], key_expires_soon: true });
    expect(runGarminSync).toHaveBeenCalledWith(expect.objectContaining({ catchUp: true }));
    expect(body).not.toHaveProperty("health_days");
    expect(createGarminClient).toHaveBeenCalledWith({ apiKey: "sentinel-key" });
    expect(JSON.stringify(body)).not.toContain("sentinel-key");
  });

  it("reports a failed run as not ok", async () => {
    vi.stubEnv("GARMIN_PERSONAL_API_KEY", "k");
    vi.stubEnv("GARMIN_PERSONAL_USER_ID", USER);
    runGarminSync.mockResolvedValue({ status: "rate_limited", activities: 0, lapsFetched: 0, skipped: [] });
    const { body } = await call();
    expect(body).toMatchObject({ ok: false, status: "rate_limited", key_expires_soon: false, key_days_left: null });
    expect(body).not.toHaveProperty("failure");
  });

  it("says where a failed run failed, in the response and in the log line, so that an outage at Garmin can be told from a fault here", async () => {
    vi.stubEnv("GARMIN_PERSONAL_API_KEY", "sentinel-key");
    vi.stubEnv("GARMIN_PERSONAL_USER_ID", USER);
    const failure = { stage: "token", status: 500, ray: "a64b2c931f4556f1-DUB" };
    runGarminSync.mockResolvedValue({ status: "unavailable", activities: 0, lapsFetched: 0, skipped: [], failure });
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const { body } = await call();
    expect(body).toMatchObject({ ok: false, status: "unavailable", failure });
    expect(JSON.parse(String(info.mock.calls[0]![0]))).toMatchObject({ event: "garmin_sync", status: "unavailable", failure });
    expect(`${JSON.stringify(body)}${String(info.mock.calls[0]![0])}`).not.toContain("sentinel-key");
    info.mockRestore();
  });
});
