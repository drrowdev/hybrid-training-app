import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { example, sampleOutlook } from "../../../../../coach/src/sample";
import { forecastBinding, trialBinding } from "@/lib/coach/head-coach-trial";
import { GET, POST } from "./route";

const owner = "11111111-1111-4111-8111-111111111111";
const mocks = vi.hoisted(() => ({
  user: vi.fn(), state: vi.fn(), read: vi.fn(), admin: vi.fn(), send: vi.fn(),
  journal: vi.fn(), replace: vi.fn(), keepCost: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({
  getAuthUser: mocks.user, createClient: async () => ({ role: "signed-in" }), createAdmin: mocks.admin,
}));
vi.mock("@/lib/coach/coach-store", async load => ({
  ...await load<typeof import("@/lib/coach/coach-store")>(),
  coachStore: () => ({ state: mocks.state, spentInMonth: async () => 0 }),
}));
vi.mock("@/lib/coach/provider", async load => {
  const provider = await load<typeof import("@/lib/coach/provider")>();
  // The normal path falls back to a module-local sender; the trial supplies its own meter.
  const askUntil: typeof provider.askUntil = deadline => (config, call, deps) =>
    provider.askUntil(deadline)(config, call, { ...deps, send: deps.send ?? mocks.send });
  return { ...provider, nodeSend: mocks.send, askUntil };
});
vi.mock("@/lib/coach/reply-store", () => ({ replyStore: () => ({ keepCost: mocks.keepCost }) }));
vi.mock("@/lib/coach/head-coach-record", () => ({ readHeadCoachRecord: mocks.read }));
vi.mock("@/lib/coach/head-coach-journal", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/coach/head-coach-journal")>(),
  journalStore: () => ({ read: mocks.journal, replace: mocks.replace }),
}));

const post = (body: unknown, origin = "https://example.test") => POST(new Request("https://example.test/api/head-coach", {
  method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body),
}));

describe("Head Coach access", () => {
  beforeEach(() => {
    vi.stubEnv("HEAD_COACH_ENABLED", "1");
    vi.stubEnv("HEAD_COACH_AZURE_ENABLED", "0");
    vi.stubEnv("HEAD_COACH_TRIAL_BINDING", undefined);
    vi.stubEnv("GARMIN_PERSONAL_USER_ID", owner);
    mocks.user.mockResolvedValue({ data: { user: { id: owner } } });
    mocks.state.mockResolvedValue({ shared: true, intake: {} });
    mocks.read.mockResolvedValue({ athlete: example, identity: ["Private name"] });
    mocks.journal.mockResolvedValue(null);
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

  it("keeps an open tab's interval format on reads and writes but reviews the full recording", async () => {
    vi.stubEnv("HEAD_COACH_AZURE_ENABLED", "1");
    vi.stubEnv("COACH_MONTHLY_CAP_USD", "2");
    vi.stubEnv("COACH_AZURE_API_KEY", "synthetic-only");
    vi.stubEnv("COACH_AZURE_BASE_URL", "https://hta-coach-eu.openai.azure.com/openai/v1");
    const work = { repeats: 4, workSeconds: 900, workMetres: 3400 };
    const load = (recoverySeconds: number) => mocks.read.mockResolvedValue({ identity: [], athlete: { ...example,
      history: [{ date: example.asOf, sport: "run", minutes: 40, watch: { intervals: { ...work, recoverySeconds } } }],
    } });
    load(240);
    const before = await (await GET()).json();
    expect(before.athlete.history[0].watch.intervals).toEqual(work);
    mocks.replace.mockImplementation(async (_, definition) => ({ version: crypto.randomUUID(), definition }));
    mocks.send.mockResolvedValue({ status: 200, headers: {}, text: JSON.stringify({
      status: "completed", usage: { input_tokens: 1000, output_tokens: 100 },
      output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ message: "Review", followUp: null }) }] }],
    }) });
    const response = await post({ version: before.version, revision: before.revision, command: {
      kind: "consult", mode: "manual", action: "discuss", question: "Review", available: before.state.available,
    } });
    expect((await response.json()).athlete.history[0].watch.intervals).toEqual(work);
    const input = JSON.parse(mocks.send.mock.calls[0]![0].body).input;
    expect(JSON.parse(input.split("Athlete context:\n")[1]).brief.garmin.last[0].watch.intervals)
      .toEqual({ ...work, recoverySeconds: 240 });
    load(480);
    expect((await (await GET()).json()).revision).not.toBe(before.revision);
  });

  it("rejects consultations before claiming a journal when coaching is off, even for an older client", async () => {
    const { version, revision, state } = await (await GET()).json();
    const response = await post({ version, revision, command: {
      kind: "consult", mode: "manual", action: "discuss", question: "Review", available: state.available,
    } });
    expect(response.status).toBe(503);
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(mocks.admin).not.toHaveBeenCalled();
    vi.stubEnv("HEAD_COACH_AZURE_ENABLED", "1");
    vi.stubEnv("COACH_MONTHLY_CAP_USD", "2");
    vi.stubEnv("COACH_AZURE_API_KEY", "synthetic-only");
    vi.stubEnv("COACH_AZURE_BASE_URL", "https://hta-coach-eu.openai.azure.com/openai/v1");
    const enabled = await (await GET()).json();
    expect(enabled.canConsult).toBe(true);
    expect(JSON.stringify(enabled)).not.toContain("synthetic-only");
  });

  it("DC-D5: identifies a blocked plan before claiming the journal and keeps discussion available", async () => {
    vi.stubEnv("HEAD_COACH_AZURE_ENABLED", "1");
    vi.stubEnv("COACH_MONTHLY_CAP_USD", "2");
    vi.stubEnv("COACH_AZURE_API_KEY", "synthetic-only");
    vi.stubEnv("COACH_AZURE_BASE_URL", "https://hta-coach-eu.openai.azure.com/openai/v1");
    mocks.replace.mockImplementation(async (_, definition) => {
      const row = { version: crypto.randomUUID(), definition };
      mocks.journal.mockResolvedValue(row);
      return row;
    });
    const request = async (action: "plan" | "discuss") => {
      const { version, revision, state } = await (await GET()).json();
      return post({ version, revision, command: { kind: "consult", mode: "manual", action,
        question: "What can I change?", available: state.available } });
    };
    for (const update of [{ limitations: ["PRIVATE LIMITATION"] },
      { bookings: [{ sport: "swim", date: "2027-02-11", title: "PRIVATE BOOKING", minutes: null }] }]) {
      mocks.read.mockResolvedValue({ athlete: { ...example, ...update }, identity: [] });
      const response = await request("plan");
      expect(response.status).toBe(422);
      expect((await response.json()).error).not.toContain("PRIVATE");
    }
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
    mocks.send.mockResolvedValue({ status: 200, headers: {}, text: JSON.stringify({
      status: "completed", usage: { input_tokens: 1000, output_tokens: 100 },
      output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ message: "Check the booking", followUp: null }) }] }],
    }) });
    expect((await request("discuss")).status).toBe(200);
    expect(mocks.send).toHaveBeenCalledOnce();
  });

  it("issues a metered first proposal, then a separately authorized future forecast outside the journal", async () => {
    vi.stubEnv("COACH_MONTHLY_CAP_USD", "2");
    vi.stubEnv("COACH_AZURE_API_KEY", "synthetic-only");
    vi.stubEnv("COACH_AZURE_BASE_URL", "https://hta-coach-eu.cognitiveservices.azure.com/openai/v1/");
    const { scope, revision, version } = await (await GET()).json();
    mocks.replace.mockImplementation(async (_, value) => {
      const row = { version: crypto.randomUUID(), definition: value };
      mocks.journal.mockResolvedValue(row);
      return row;
    });
    const view = await (await post({ version, revision, command: { kind: "sync" } })).json();
    const trial = { version: view.version, revision, command: { kind: "trial" } };
    expect((await post(trial)).status).toBe(503);
    expect(mocks.send).not.toHaveBeenCalled();
    vi.stubEnv("HEAD_COACH_TRIAL_BINDING", trialBinding(scope, revision, view.version));
    const milestones = Object.fromEntries(example.goals.flatMap(g => g.date ? [[g.date, { focus: g.title, rationale: "Goal", outlook: sampleOutlook, buildUp: [] }]] : []));
    const week = Object.fromEntries(view.state.available.map((day: string) => [day, []]));
    const proposal = { milestones, progression: "Steady", reassess: "Review", week };
    mocks.send.mockResolvedValue({ status: 200, headers: {}, text: JSON.stringify({
      model: "gpt-6-2-sol", status: "completed", usage: { input_tokens: 1000, output_tokens: 500 },
      output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ message: "Review", followUp: null, proposal }) }] }],
    }) });
    const result = await post(trial);
    expect(result.status).toBe(200);
    expect(JSON.parse(result.headers.get("X-Head-Coach-Trial")!)).toEqual({ attempts: 1, upperMicros: 9000 });
    const draft = await result.json();
    expect(draft.canConsult).toBe(false);
    expect(draft.state.pending).not.toBeNull();
    expect(draft.state.accepted).toBeNull();
    expect((await post(trial)).status).toBe(409);
    expect(mocks.send).toHaveBeenCalledOnce();
    expect(mocks.keepCost).toHaveBeenCalledOnce();

    mocks.read.mockResolvedValue({ identity: [], athlete: { ...example, asOf: "2027-02-10",
      history: [...example.history, { date: "2027-02-09", sport: "bike", minutes: 45 }] } });
    const forecastHeader = "X-Head-Coach-Forecast";
    mocks.replace.mockClear();
    const original = await GET();
    expect(original.headers.get(forecastHeader)).toBe("unbound");
    const prior = await original.json();
    expect(prior.state.decisions[0].outcome).toBe("superseded");
    const forecast = { version: prior.version, revision: prior.revision, command: { kind: "forecast" } };
    expect((await post(forecast)).status).toBe(503);
    vi.stubEnv("HEAD_COACH_TRIAL_BINDING", undefined);
    expect((await GET()).headers.get(forecastHeader)).toBe("unbound");
    vi.stubEnv("HEAD_COACH_TRIAL_BINDING", forecastBinding(scope, prior.revision, prior.version, "2027-02-15"));
    mocks.read.mockResolvedValueOnce({ identity: [], athlete: { ...example, asOf: "2027-02-10", limitations: ["No impact"] } });
    expect((await GET()).headers.has(forecastHeader)).toBe(false);
    vi.stubEnv("COACH_AZURE_API_KEY", undefined);
    expect((await GET()).headers.has(forecastHeader)).toBe(false);
    vi.stubEnv("COACH_AZURE_API_KEY", "synthetic-only");
    const check = await GET();
    expect(check.headers.get(forecastHeader)).toBe("bound");
    expect(await check.json()).toEqual(prior);
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(mocks.keepCost).toHaveBeenCalledOnce();
    expect((await post({ ...forecast, command: { kind: "forecast", week: "2027-02-08" } })).status).toBe(422);
    expect((await post({ ...forecast, command: { kind: "trial" } })).status).toBe(503);
    expect(mocks.send).toHaveBeenCalledOnce();
    const result2 = await post(forecast);
    expect(result2.status).toBe(200);
    expect(JSON.parse(result2.headers.get("X-Head-Coach-Trial")!)).toEqual({ attempts: 1, upperMicros: 9000 });
    const preview = await result2.json();
    expect(preview).toMatchObject({ week: "2027-02-15", proposal: { sessions: [] } });
    expect(preview).not.toHaveProperty("state");
    expect(preview).not.toHaveProperty("athlete");
    const input = JSON.parse(mocks.send.mock.calls[1]![0].body).input;
    const brief = JSON.parse(input.split("Athlete context:\n")[1]).brief.garmin;
    expect(brief).toMatchObject({ weekStartingMonday: preview.week, accepted: null,
      proposedNotAccepted: null, decisions: [], conversation: [] });
    expect(brief.last.at(-1)).toMatchObject({ minutes: 45, sport: "bike" });
    const after = await GET();
    expect(after.headers.get(forecastHeader)).toBe("unbound");
    const reopened = await after.json();
    expect(reopened.state).toEqual(prior.state);
    expect(reopened.sync).toBe(prior.sync);
    expect(reopened.canConsult).toBe(false);
    expect((await post(forecast)).status).toBe(409);
    expect((await post({ ...forecast, version: reopened.version })).status).toBe(503);
    expect(mocks.send).toHaveBeenCalledTimes(2);
    expect(mocks.keepCost).toHaveBeenCalledTimes(2);
  });
});
