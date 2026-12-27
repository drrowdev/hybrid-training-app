/**
 * /api/cron/coach-week: rejects callers without the cron secret, fails without the personal account, and returns a status and a code only, as a failure when the week is not as it should be.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SwimPlanDeps } from "@/lib/coach/swim-plan-request";
import type { preparePrivateSwimCourse as PreparePrivateSwimCourse } from "@/lib/swim/course-preview";

const runScheduledWeek = vi.fn();
const coachStore = vi.fn(() => ({ marker: "store" }));
const replyStore = vi.fn<(client: unknown, admin: unknown, userId: string) => unknown>(() => ({ marker: "replies" }));
const buildPersonalExport = vi.fn();
const syncOwnerGarmin = vi.fn<(input: { env: unknown; userId: string; client: (apiKey: string) => unknown; store: unknown }) => Promise<unknown>>(async () => ({ ok: true, synced: true }));
const createGarminClient = vi.fn((options: { apiKey: string }) => ({ marker: "garmin", ...options }));
const garminStore = vi.fn<(client: unknown, userId: string) => unknown>(() => ({ marker: "garmin store" }));
const verifyOtp = vi.fn();
const createSupabaseClient = vi.fn(() => ({ auth: { verifyOtp } }));
const insert = vi.fn(async () => ({ error: null }));
const admin = { auth: { admin: { marker: "admin" } }, from: () => ({ insert }) };
const privateSwimCourseAvailable = vi.fn();
const preparePrivateSwimCourse = vi.fn<typeof PreparePrivateSwimCourse>();

vi.mock("@/lib/supabase/server", () => ({ createAdmin: () => admin }));
vi.mock("@/lib/coach/coach-store", () => ({ coachStore }));
vi.mock("@/lib/coach/scheduled-week", () => ({ runScheduledWeek }));
vi.mock("@/lib/coach/reply-store", () => ({ replyStore }));
vi.mock("@/lib/export/personal-export", () => ({ buildPersonalExport }));
vi.mock("@/lib/garmin/owner-sync", () => ({ syncOwnerGarmin }));
vi.mock("@/lib/garmin/client", () => ({ createGarminClient }));
vi.mock("@/lib/garmin/store", () => ({ garminStore }));
vi.mock("@supabase/supabase-js", () => ({ createClient: createSupabaseClient }));
vi.mock("@/lib/swim/course-capability", () => ({ privateSwimCourseAvailable }));
vi.mock("@/lib/swim/course-preview", () => ({ preparePrivateSwimCourse }));

const USER = "11111111-2222-3333-4444-555555555555";
const call = async (headers: Record<string, string> = { authorization: "Bearer cron-secret" }) => {
  const { GET } = await import("./route");
  const res = await GET(new Request("https://app.test/api/cron/coach-week", { headers }));
  return { status: res.status, body: await res.json() };
};

describe("GET /api/cron/coach-week", () => {
  beforeEach(() => {
    vi.stubEnv("CRON_SECRET", "cron-secret");
    vi.stubEnv("GARMIN_PERSONAL_USER_ID", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.test");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
    runScheduledWeek.mockReset();
    coachStore.mockClear();
    replyStore.mockClear();
    buildPersonalExport.mockReset();
    verifyOtp.mockReset();
    createSupabaseClient.mockClear();
    privateSwimCourseAvailable.mockReset();
    preparePrivateSwimCourse.mockReset();
  });
  afterEach(() => vi.unstubAllEnvs());

  it("refuses a caller without the secret and starts nothing", async () => {
    vi.stubEnv("GARMIN_PERSONAL_USER_ID", USER);
    expect((await call({})).status).toBe(401);
    expect((await call({ authorization: "Bearer wrong" })).status).toBe(401);
    vi.stubEnv("CRON_SECRET", "");
    expect((await call({ authorization: "Bearer " })).status).toBe(401);
    expect(runScheduledWeek).not.toHaveBeenCalled();
  });

  it("runs nothing, and fails where Vercel shows it, when no personal account is named", async () => {
    expect(await call()).toEqual({ status: 500, body: { ok: false, status: "no_owner" } });
    vi.stubEnv("GARMIN_PERSONAL_USER_ID", "not-an-id");
    expect(await call()).toEqual({ status: 500, body: { ok: false, status: "no_owner" } });
    expect(runScheduledWeek).not.toHaveBeenCalled();
  });

  it("runs for the account the environment names, with that account's store, and returns the result as it is", async () => {
    vi.stubEnv("GARMIN_PERSONAL_USER_ID", USER);
    runScheduledWeek.mockResolvedValue({ ok: true, status: "made" });
    expect(await call()).toEqual({ status: 200, body: { ok: true, status: "made" } });
    expect(runScheduledWeek).toHaveBeenCalledWith(expect.objectContaining({ userId: USER }));
    expect(coachStore).toHaveBeenCalledWith(admin, USER);
  });

  it("returns a failure as one, with its code and the service's reason, and nothing else", async () => {
    vi.stubEnv("GARMIN_PERSONAL_USER_ID", USER);
    runScheduledWeek.mockResolvedValue({ ok: false, status: "no_session", code: "no_link", detail: "over_email_send_rate_limit" });
    expect(await call()).toEqual({ status: 500, body: { ok: false, status: "no_session", code: "no_link", detail: "over_email_send_rate_limit" } });
    expect(insert).toHaveBeenLastCalledWith(expect.objectContaining({ user_id: USER, topic: "scheduled-week", data: { ok: false, status: "no_session", code: "no_link" } }));
  });

  it("returns a week that is as it should be as a success, whatever it made", async () => {
    vi.stubEnv("GARMIN_PERSONAL_USER_ID", USER);
    for (const result of [{ ok: true, status: "nothing_new" }, { ok: true, status: "already" }, { ok: true, status: "swim_questions" }, { ok: true, status: "stopped", code: "not_shared" }]) {
      runScheduledWeek.mockResolvedValue(result);
      expect(await call()).toEqual({ status: 200, body: result });
    }
  });

  describe("the clients it gives the run", () => {
    const wired = async () => {
      vi.stubEnv("GARMIN_PERSONAL_USER_ID", USER);
      vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");
      runScheduledWeek.mockResolvedValue({ ok: true, status: "nothing_new" });
      await call();
      return runScheduledWeek.mock.calls[0]![0] as {
        session: { admin: unknown; exchange: (hash: string) => Promise<unknown>; clientFor: (token: string) => unknown };
        freshen: () => Promise<unknown>;
        readExport: (session: { client: unknown; user: unknown }) => Promise<unknown>;
        keeping: (session: { client: unknown; user: unknown }) => Promise<{ replies: unknown; timezone?: string; swim: Required<Pick<SwimPlanDeps, "swimAvailable" | "previewSwim">> }>;
      };
    };

    it("brings their Garmin activities up to date with the service role, for the account the environment names", async () => {
      vi.stubEnv("GARMIN_PERSONAL_API_KEY", "the-garmin-key");
      const deps = await wired();
      syncOwnerGarmin.mockResolvedValue({ ok: false, code: "rate_limited" });
      expect(await deps.freshen()).toEqual({ ok: false, code: "rate_limited" });
      const input = syncOwnerGarmin.mock.calls[0]![0];
      expect(input).toMatchObject({ env: process.env, userId: USER });
      expect(garminStore).toHaveBeenCalledWith(admin, USER);
      expect(input.client("the-garmin-key")).toMatchObject({ marker: "garmin", apiKey: "the-garmin-key" });
    });

    it("reads the export with the athlete's own client and not the service role's", async () => {
      buildPersonalExport.mockResolvedValue({ ok: true, payload: { a: 1 } });
      const deps = await wired();
      const own = { marker: "the athlete's client" };
      const user = { id: USER };
      expect(await deps.readExport({ client: own, user })).toEqual({ ok: true, payload: { a: 1 } });
      expect(buildPersonalExport).toHaveBeenCalledWith(own, user);
      expect(deps.session.admin).toBe(admin.auth.admin);
      buildPersonalExport.mockResolvedValue({ ok: false });
      expect(await deps.readExport({ client: own, user })).toEqual({ ok: false });
    });

    it("keeps the layout with the athlete's own session, and reads their timezone with it", async () => {
      const deps = await wired();
      const eq = vi.fn(() => ({ maybeSingle: async () => ({ data: { timezone: "Europe/Helsinki" } }) }));
      const client = { from: vi.fn(() => ({ select: () => ({ eq }) })) };
      const keeping = await deps.keeping({ client, user: { id: USER } });
      expect(client.from).toHaveBeenCalledWith("profiles");
      expect(eq).toHaveBeenCalledWith("id", USER);
      expect(replyStore).toHaveBeenCalledWith(client, admin, USER);
      expect(keeping.timezone).toBe("Europe/Helsinki");
    });

    it("checks swim capability and previews the course with the same athlete session", async () => {
      const deps = await wired();
      const client = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) }) };
      const session = { client, user: { id: USER } };
      const { swim } = await deps.keeping(session);
      privateSwimCourseAvailable.mockResolvedValue(true);
      expect(await swim.swimAvailable()).toBe(true);
      expect(privateSwimCourseAvailable).toHaveBeenCalledWith(client);
      preparePrivateSwimCourse.mockRejectedValue(new Error("Synthetic preview failure"));
      expect(await swim.previewSwim({ startDate: "2027-01-25", courseFile: "synthetic" })).toEqual({ ok: false, reason: "failed" });
      expect(preparePrivateSwimCourse).toHaveBeenCalledWith(expect.any(FormData), session);
      expect(preparePrivateSwimCourse.mock.calls[0]![0].get("startDate")).toBe("2027-01-25");
    });

    it("exchanges the sign-in with the public key, and gives a client that sends the token under the public key", async () => {
      const deps = await wired();
      verifyOtp.mockResolvedValue({ data: { session: { access_token: "the-token" } }, error: null });
      expect(await deps.session.exchange("the-hash")).toEqual({ token: "the-token" });
      expect(verifyOtp).toHaveBeenCalledWith({ token_hash: "the-hash", type: "email" });
      verifyOtp.mockResolvedValue({ data: { session: null }, error: { code: "otp_expired", message: "Token has expired for user@example.test" } });
      expect(await deps.session.exchange("the-hash")).toEqual({ detail: "otp_expired" });

      createSupabaseClient.mockClear();
      deps.session.clientFor("the-token");
      expect(createSupabaseClient).toHaveBeenCalledWith("https://project.supabase.test", "anon", expect.objectContaining({
        auth: { autoRefreshToken: false, persistSession: false },
        global: { headers: expect.objectContaining({ Authorization: "Bearer the-token" }) },
      }));
      expect(JSON.stringify(createSupabaseClient.mock.calls)).not.toContain("service-role-key");
    });
  });

  it("allows a full hour between the latest Sunday review start and the earliest week planner start", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const crons = (JSON.parse(readFileSync(resolve(process.cwd(), "vercel.json"), "utf8")) as { crons: { path: string; schedule: string }[] }).crons;
    const sundayHour = (job: string) => {
      const schedule = crons.find((entry) => entry.path === `/api/cron/coach-${job}`)?.schedule;
      expect(schedule).toMatch(/^\d+ \d+ \* \* 0$/);
      return Number(schedule?.split(" ")[1]);
    };
    expect(sundayHour("week") - sundayHour("note")).toBeGreaterThanOrEqual(2);
  });
});
