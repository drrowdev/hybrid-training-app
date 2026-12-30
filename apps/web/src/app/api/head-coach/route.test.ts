import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { example, sampleOutlook, walkthrough } from "../../../../../coach/src/sample";
import { days, start } from "../../../../../coach/src/training";
import { headOf } from "@/lib/coach/accepted-roadmap";
import { JournalConflict, trialQuestion } from "@/lib/coach/head-coach-journal";
import { projectEvidence } from "@/lib/coach/head-coach-projection";
import { AS_OF, events, intake, intakeOf, roadmap } from "@/lib/coach/reply-fixtures";
import { syntheticExport } from "@/lib/coach/synthetic-athlete";
import { addDaysToYmd } from "@/lib/dates";
import { swimPlanRows } from "@/lib/coach/swim-plan-fixtures";
import { forecastBinding, trialBinding } from "@/lib/coach/head-coach-trial";
import { GET as getRoute, POST } from "./route";

const owner = "11111111-1111-4111-8111-111111111111";
const mocks = vi.hoisted(() => ({
  user: vi.fn(), state: vi.fn(), read: vi.fn(), admin: vi.fn(), send: vi.fn(),
  journal: vi.fn(), replace: vi.fn(), rotate: vi.fn(), keepCost: vi.fn(), spent: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({
  getAuthUser: mocks.user, createClient: async () => ({ role: "signed-in" }), createAdmin: mocks.admin,
}));
vi.mock("@/lib/coach/coach-store", async load => ({
  ...await load<typeof import("@/lib/coach/coach-store")>(),
  coachStore: () => ({ state: mocks.state, spentInMonth: mocks.spent }),
}));
vi.mock("@/lib/coach/provider", async load => {
  const provider = await load<typeof import("@/lib/coach/provider")>();
  // The normal path falls back to a module-local sender; the trial supplies its own meter.
  const askUntil: typeof provider.askUntil = (deadline, ask) => (config, call, deps) =>
    provider.askUntil(deadline, ask)(config, call, { ...deps, send: deps.send ?? mocks.send });
  return { ...provider, nodeSend: mocks.send, askUntil };
});
vi.mock("@/lib/coach/reply-store", () => ({ replyStore: () => ({ keepCost: mocks.keepCost }) }));
vi.mock("@/lib/coach/head-coach-record", () => ({ readHeadCoachRecord: mocks.read }));
vi.mock("@/lib/coach/head-coach-journal", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/coach/head-coach-journal")>(),
  journalStore: () => ({ read: mocks.journal, replace: mocks.replace, rotate: mocks.rotate }),
}));

const GET = () => getRoute(new Request("https://example.test/api/head-coach"));
const post = (body: unknown, origin = "https://example.test") => POST(new Request("https://example.test/api/head-coach", {
  method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body),
}));

const url = "https://example.test/api/head-coach?comparison=1";
const ready = () => getRoute(new Request(url));
const compare = (body: unknown = {}, origin = "https://example.test") => POST(new Request(url, {
  method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body),
}));

function comparison(goals = intake, asOf = AS_OF) {
  vi.stubEnv("COACH_MONTHLY_CAP_USD", "3");
  vi.stubEnv("COACH_AZURE_API_KEY", "synthetic-only");
  vi.stubEnv("COACH_AZURE_BASE_URL", "https://hta-coach-eu.openai.azure.com/openai/v1");
  const week = start({ ...example, asOf }).week;
  const raw = syntheticExport({ asOf });
  const original = { ...goals, availability: { provenance: "reported", maxWeeklyMinutes: 420 },
    runSchedule: { provenance: "reported", source: "Private club", days: ["Wed", "Fri"] },
    restrictions: { provenance: "reported", none: true, reportedOn: asOf } };
  const sets = (raw.set_logs as { movement: { slug: string } }[]).map(s => ({ ...s, movement_id: s.movement.slug }));
  const activities = (raw.garmin_activities as { duration_s: number; started_at: string; sport: string; garmin_activity_id: number }[])
    .map(({ started_at, duration_s, sport, garmin_activity_id }) => ({ started_at, duration_s, sport, garmin_activity_id }));
  for (const [i, sport] of ["walking", "other", "running", "running"].entries())
    activities.push({ garmin_activity_id: i + 1, started_at: `${asOf}T0${i}:00:00Z`, sport, duration_s: 635 });
  const tables = {
    profiles: [{ timezone: "UTC" }], movements: [...new Set(sets.map(s => s.movement_id))].map(slug => ({
      id: slug, slug, display_name: slug, is_compound: true,
    })), sessions: raw.sessions as Record<string, unknown>[], set_logs: sets, garmin_activities: activities,
    training_maxes: [{ movement_id: "bench-press-flat", one_rm_kg: 100 }], cardio_logs: [], coach_memory: [],
    planned_sessions: [], limitations: [], priority_events: [], ...swimPlanRows({ start: week, weekdays: [2] }),
  };
  const read = (capturedAt = `${asOf}T18:00:00Z`) => {
    const project = (input: Record<string, unknown>) => projectEvidence(capturedAt, input, tables, key => `private:${key}`);
    return { athlete: project(original), identity: ["Private name"], source: { project, tables, capturedAt } };
  };
  const state = start(example);
  state.week = addDaysToYmd(week, -7);
  state.delegated = ["run"];
  const reason = "Private advice";
  state.decisions = [{ outcome: "superseded", week: state.week, reason, proposal: walkthrough().accepted! }];
  state.messages = [{ role: "athlete", week: state.week, action: "plan", text: trialQuestion },
    { role: "coach", week: state.week, action: "plan", text: reason }];
  const saved = { version: crypto.randomUUID(), definition: { state, basis: "old", training: "old", asOf: state.week } };
  mocks.journal.mockResolvedValue(saved);
  let version = saved.version;
  mocks.rotate.mockImplementation(async expected => {
    if (expected !== version) throw new JournalConflict();
    version = crypto.randomUUID();
    mocks.journal.mockResolvedValue({ ...saved, version });
  });
  mocks.state.mockResolvedValue({ shared: true, intake: original, roadmap: { ...roadmap, tradeoffs: ["Private roadmap"] } });
  mocks.read.mockImplementation(async () => read());
  const wire = (text: unknown, usage: unknown = { input_tokens: 1000, output_tokens: 500 }) => ({
    status: 200, headers: {}, text: JSON.stringify({ status: "completed", model: "gpt-6-2-sol", usage,
      output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(text) }] }] }),
  });
  const milestones = [...new Set(read().athlete.goals.flatMap(g => g.date ? [g.date] : []))].sort().map(through => ({
    through, focus: "Build", rationale: "Goal", outlook: { ...sampleOutlook, paused: [], restReason: null, bridge: null },
  }));
  const forecast = { message: { basedOn: [], why: "The booking takes priority.", tradeoff: "Keep the remaining days free." },
    followUp: null, proposal: { milestones, progression: "Steady", reassess: "Review",
    intent: [], paused: [], restReason: "Leave the remaining days free after the booking.",
    week: Object.fromEntries(days.map(day => [day, []])) } };
  const season = { id: "new", phases: headOf(roadmap.roadmap).intents, assumptions: [], tradeoffs: [] };
  const run = { modality: "run", title: "Easy run", minutes: 45, intensity: "easy",
    parts: [{ kind: "cardio", slug: "run-easy-z2", intensity: "z2", intervals: [{ label: "Steady", effort: "easy", seconds: 2700 }] }] };
  const layout = { days: { Wed: [run], Fri: [run] }, reasons: ["Run twice."] };
  mocks.send.mockImplementation(async ({ body }) => {
    const { max_output_tokens: max } = JSON.parse(body);
    return wire(max === 12000 ? forecast : max === 16000 ? season : layout);
  });
  return { tables, original, state, saved, week, read, wire, forecast };
}

const cutoff = `${AS_OF}T18:00:00.000Z`;
const revisionUrl = "https://example.test/api/head-coach?comparison=revision";
const adaptationUrl = "https://example.test/api/head-coach?comparison=adaptation";
const adaptationReady = () => getRoute(new Request(adaptationUrl));
const revisionReady = () => getRoute(new Request(revisionUrl));
const replayUrl = (at = cutoff) => `https://example.test/api/head-coach?comparison=historical&cutoff=${at}`;
const replay = (target = replayUrl(), body: unknown = {}) => POST(new Request(target, {
  method: "POST", headers: { origin: "https://example.test", "content-type": "application/json" }, body: JSON.stringify(body),
}));

function historicalComparison() {
  const fixture = comparison();
  const { state, week, read } = fixture;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-20T12:00:00.000Z"));
  // The first trial is valid today but its decision did not exist on the cutoff date.
  state.week = week;
  for (const item of [...state.decisions, ...state.messages]) item.week = week;
  mocks.read.mockImplementation(async (_own, _id, _intake, now: Date, mode) => {
    const result = read(now.toISOString());
    if (!mode) result.athlete.history.push({ date: week, sport: "run", minutes: 117 });
    return result;
  });
  return fixture;
}

function adaptation() {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-30T17:00:00Z"));
  const fixture = comparison(intake, "2026-12-30");
  Object.assign(fixture.tables.garmin_activities.at(-1)!, {
    duration_s: 1800, distance_m: 5000, summary: { directWorkoutRpe: 40 },
  });
  return fixture;
}

describe("Head Coach access", () => {
  beforeEach(() => {
    vi.stubEnv("HEAD_COACH_ENABLED", "1");
    vi.stubEnv("HEAD_COACH_AZURE_ENABLED", "0");
    vi.stubEnv("HEAD_COACH_TRIAL_BINDING", undefined);
    vi.stubEnv("GARMIN_PERSONAL_USER_ID", owner);
    mocks.user.mockResolvedValue({ data: { user: { id: owner } } });
    mocks.state.mockResolvedValue({ shared: true, intake: {} });
    mocks.spent.mockResolvedValue(0);
    mocks.read.mockResolvedValue({ athlete: example, identity: ["Private name"] });
    mocks.journal.mockResolvedValue(null);
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.resetAllMocks(); });

  it("DC-K4: binds only the current adaptation inputs, refuses extra parameters and expires without claiming", async () => {
    const { original, state, saved, tables } = adaptation();
    for (const extra of ["&comparison=adaptation", "&cutoff=", "&week=2027-01-04", "&"]) {
      expect((await getRoute(new Request(adaptationUrl + extra))).status).toBe(422);
      expect((await replay(adaptationUrl + extra)).status).toBe(422);
    }
    expect((await replay(adaptationUrl, { scenario: "normal" })).status).toBe(422);
    expect(mocks.read).not.toHaveBeenCalled();
    const { selector } = await (await adaptationReady()).json();
    expect(selector).toMatch(/^[a-f0-9]{64}$/);
    vi.stubEnv("HEAD_COACH_TRIAL_BINDING", (await (await revisionReady()).json()).selector);
    expect((await replay(adaptationUrl)).status).toBe(503);
    vi.stubEnv("HEAD_COACH_TRIAL_BINDING", selector);
    expect((await replay(revisionUrl)).status).toBe(503);
    mocks.user.mockResolvedValueOnce({ data: { user: { id: "other" } } });
    expect((await replay(adaptationUrl)).status).toBe(403);
    mocks.journal.mockResolvedValueOnce({ ...saved, version: crypto.randomUUID() });
    expect((await replay(adaptationUrl)).status).toBe(503);
    original.availability.maxWeeklyMinutes++;
    expect((await replay(adaptationUrl)).status).toBe(503);
    original.availability.maxWeeklyMinutes--;
    tables.garmin_activities[0]!.duration_s++;
    expect((await replay(adaptationUrl)).status).toBe(503);
    tables.garmin_activities[0]!.duration_s--;
    vi.stubEnv("HEAD_COACH_AZURE_ENABLED", "1");
    expect((await replay(adaptationUrl)).status).toBe(503);
    vi.stubEnv("HEAD_COACH_AZURE_ENABLED", "0");
    state.delegated = [];
    expect((await adaptationReady()).headers.get("X-Head-Coach-Comparison")).toBe("unbound");
    state.delegated = ["run"];
    expect((await adaptationReady()).headers.get("X-Head-Coach-Comparison")).toBe("bound");
    vi.setSystemTime(new Date("2026-12-30T18:06:10Z"));
    expect((await replay(adaptationUrl)).status).toBe(503);
    expect(mocks.rotate).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("DC-D5, DC-K4: compares independent next-week decisions on one measured workload; bills December, not January", async () => {
    const { read, saved, original, wire, forecast } = adaptation();
    const before = structuredClone({ saved, original, record: read().athlete });
    const probe = await adaptationReady();
    expect(probe.headers.get("cache-control")).toContain("no-store");
    const meta = await probe.json();
    expect(meta).toMatchObject({ eligible: true, count: before.record.history.length, benchmarkWeek: "2027-01-04", week: "2027-01-11",
      benchmark: { date: "2027-01-06", sport: "run", minutes: 30, metres: 5000, effort: 4 }, limitMicros: 3000000, armMicros: 600000 });
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.rotate).not.toHaveBeenCalled();
    vi.stubEnv("HEAD_COACH_TRIAL_BINDING", meta.selector);
    const question = { message: "Check the context.", proposal: null, followUp: "What else did you do?" };
    mocks.send.mockResolvedValue(wire(question)).mockResolvedValueOnce(wire({
      ...forecast, proposal: { ...forecast.proposal, restReason: null, intent: ["run"], week: {
        ...forecast.proposal.week, Wed: [{ sport: "run", purpose: "Easy", minutes: 25, steps: ["Conversational effort"], stepMinutes: null }],
      } },
    }));
    const receipt = await (await replay(adaptationUrl)).json();
    expect(receipt).toMatchObject({ status: "complete", attempts: 5, upperMicros: 45000, scenarios: meta.scenarios });
    expect(receipt.arms[0].reply.proposal.sessions).toMatchObject([{ day: "Wed", sport: "run", minutes: 25 }]);
    expect(receipt.arms[1].reply).toEqual(question);
    expect(mocks.rotate.mock.calls).toEqual([[saved.version]]);
    expect(mocks.rotate.mock.invocationCallOrder[0]).toBeLessThan(mocks.send.mock.invocationCallOrder[0]!);
    expect(mocks.spent.mock.calls).toEqual(Array(5).fill(["2026-12-30"]));
    expect(mocks.keepCost).toHaveBeenCalledTimes(5);
    const briefs = mocks.send.mock.calls.map(([request]) => {
      const { input, instructions } = JSON.parse(request.body);
      expect(instructions).toContain("hypothetical");
      expect(request.body).not.toMatch(/Private (club|advice|roadmap)|private:|\"refs\"/);
      return JSON.parse(input.split("Athlete context:\n")[1]).brief.garmin;
    });
    const [normal, missed, harder, better, reduced] = briefs;
    for (const brief of briefs) {
      expect(brief).toMatchObject({ asOf: meta.week, weekStartingMonday: meta.week, regularDays: days,
        delegatedToCoach: ["run"], externallyProgrammed: [], goals: normal.goals, fixedBookings: [{ sport: "swim" }],
        previousWeek: { week: meta.benchmarkWeek, unreportedBookings: [{ sport: "swim" }],
          sessions: [{ sport: "run", plannedMinutes: 30, steps: normal.previousWeek.sessions[0].steps }] } });
    }
    expect(normal.previousWeek.sessions[0]).toMatchObject({ status: "linked", effort: 4, actualMinutes: 30, metres: 5000 });
    expect(missed.previousWeek.sessions[0]).toMatchObject({ status: "skipped", actualMinutes: 0 });
    expect(missed.previousWeek.observed).toEqual([]);
    expect(harder.previousWeek.observed).toEqual([{ ...normal.previousWeek.observed[0], effort: 7 }]);
    expect(better.previousWeek.observed).toEqual([{ ...normal.previousWeek.observed[0], metres: 5250 }]);
    expect(reduced.previousWeek).toEqual(normal.previousWeek);
    expect(reduced.availableDays).toEqual(days.filter(day => day !== "Wed"));
    expect(normal.availableDays).toEqual(days);
    expect({ saved, original, record: read().athlete }).toEqual(before);
    expect(JSON.stringify([meta, receipt])).not.toMatch(/private:|Private |refs|previousWeek|history|identity/i);
    expect((await replay(adaptationUrl)).status).toBe(503);
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(mocks.send).toHaveBeenCalledTimes(5);
  });

  it("DC-K4: refuses to invent a measured effort and can instead repeat an eligible ride", async () => {
    const { tables, state } = adaptation();
    const activity = tables.garmin_activities.at(-1)!;
    Object.assign(activity, { summary: {} });
    expect((await (await adaptationReady()).json()).eligible).toBe(false);
    state.available = ["Tue", "Thu", "Sat"];
    Object.assign(activity, { sport: "cycling", distance_m: 12500, summary: { directWorkoutRpe: 50 } });
    const { benchmark, scenarios } = await (await adaptationReady()).json();
    expect(benchmark).toMatchObject({ date: "2027-01-07", sport: "bike", minutes: 30, metres: 12500, effort: 5 });
    expect(scenarios[4].available).toEqual(["Tue", "Sat"]);
    state.available = ["Tue", "Thu"];
    expect((await (await adaptationReady()).json()).eligible).toBe(false);
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("holds the real month's remaining dollars across concurrent sends and accounts for a bounded correction", async () => {
    const { wire } = adaptation();
    mocks.spent.mockResolvedValue(2.4);
    vi.stubEnv("HEAD_COACH_TRIAL_BINDING", (await (await adaptationReady()).json()).selector);
    mocks.send.mockResolvedValueOnce(wire({ invalid: "not echoed" }))
      .mockResolvedValueOnce(wire({ message: "Clarify.", followUp: "How did it feel?", proposal: null }));
    const receipt = await (await replay(adaptationUrl)).json();
    expect(receipt).toMatchObject({ status: "partial", attempts: 2, upperMicros: 18000 });
    expect(receipt.arms[0]).toMatchObject({ attempts: 2, validation: [{ attempt: 1 }], reply: { proposal: null } });
    for (const arm of receipt.arms.slice(1)) expect(arm).toMatchObject({ attempts: 0, failure: "over_budget" });
    expect(mocks.spent.mock.calls).toEqual(Array(6).fill(["2026-12-30"]));
    expect(mocks.keepCost).toHaveBeenCalledTimes(2);
  });

  it("settles all concurrent decisions but neither retries an uncertain send nor starts corrections afterwards", async () => {
    const { wire } = adaptation();
    vi.stubEnv("HEAD_COACH_TRIAL_BINDING", (await (await adaptationReady()).json()).selector);
    const pending = Promise.withResolvers<void>();
    mocks.send.mockImplementation(async () => {
      if (mocks.send.mock.calls.length === 5) pending.resolve();
      await pending.promise;
      return wire({ invalid: "private details" });
    }).mockImplementationOnce(async () => {
      await pending.promise;
      throw Error("private connection error");
    });
    const receipt = await (await replay(adaptationUrl)).json();
    expect(receipt).toMatchObject({ status: "failed", attempts: 5, upperMicros: null });
    expect(receipt.arms[0]).toMatchObject({ failure: "usage_unknown", reason: "connection" });
    expect(receipt.arms[1]).toMatchObject({ reason: "unconfirmed_usage", validation: [{ attempt: 1 }] });
    expect(JSON.stringify(receipt)).not.toContain("private");
    expect(mocks.keepCost).toHaveBeenCalledTimes(4);
    expect(mocks.send).toHaveBeenCalledTimes(5);
    expect((await replay(adaptationUrl)).status).toBe(503);
  });

  it("accepts only the exact revision mode and no client-supplied snapshot or time", async () => {
    for (const extra of ["&cutoff=2027-01-03T18:00:00.000Z", "&week=2027-01-04", "&comparison=revision",
      "&comparison=1", "&extra=", "&", "2"]) {
      expect((await getRoute(new Request(revisionUrl + extra))).status).toBe(422);
      expect((await replay(revisionUrl + extra)).status).toBe(422);
    }
    expect(mocks.user).not.toHaveBeenCalled();
    expect((await replay(revisionUrl, { week: "2027-01-04" })).status).toBe(422);
    expect(mocks.read).not.toHaveBeenCalled();
  });

  it.each(["2026-12-27", "2027-01-10"])("DC-K4: no revision selector outside the authorized planning window (%s)", async asOf => {
    comparison(intake, asOf);
    expect(await (await revisionReady()).json()).toEqual({ eligible: false, week: null, selector: null });
    expect((await replay(revisionUrl)).status).toBe(503);
    expect(mocks.rotate).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("DC-D5, DC-K4: isolates the new selector, checks the fresh owner record and consumes it before any inference", async () => {
    const { saved, original, tables, read, wire, forecast } = comparison(intake, "2027-01-03");
    const probe = await revisionReady();
    const { selector, week } = await probe.json();
    expect(week).toBe("2027-01-04");
    expect(selector).toMatch(/^[a-f0-9]{64}$/);
    expect(probe.headers.get("X-Head-Coach-Comparison")).toBe("unbound");
    const ordinary = await (await ready()).json();
    expect(ordinary.week).toBe(week);
    expect(ordinary.selector).not.toBe(selector);
    vi.stubEnv("HEAD_COACH_TRIAL_BINDING", ordinary.selector);
    expect((await replay(revisionUrl)).status).toBe(503);
    vi.stubEnv("HEAD_COACH_TRIAL_BINDING", selector);
    expect((await compare()).status).toBe(503);
    mocks.user.mockResolvedValueOnce({ data: { user: { id: "other" } } });
    expect((await replay(revisionUrl)).status).toBe(403);
    mocks.read.mockResolvedValueOnce({ ...read(), athlete: { ...read().athlete, limitations: ["Active restriction"] } });
    expect((await replay(revisionUrl)).status).toBe(503);
    mocks.journal.mockResolvedValueOnce({ ...saved, version: crypto.randomUUID() });
    expect((await replay(revisionUrl)).status).toBe(503);
    original.availability.maxWeeklyMinutes++;
    expect((await replay(revisionUrl)).status).toBe(503);
    original.availability.maxWeeklyMinutes--;
    tables.garmin_activities.at(-1)!.duration_s++;
    expect((await replay(revisionUrl)).status).toBe(503);
    tables.garmin_activities.at(-1)!.duration_s--;
    mocks.read.mockResolvedValueOnce(read("2027-01-04T00:00:00Z"));
    expect((await replay(revisionUrl)).status).toBe(503);
    vi.stubEnv("HEAD_COACH_AZURE_ENABLED", "1");
    expect((await replay(revisionUrl)).status).toBe(503);
    vi.stubEnv("HEAD_COACH_AZURE_ENABLED", "0");
    expect(mocks.rotate).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
    expect((await revisionReady()).headers.get("X-Head-Coach-Comparison")).toBe("bound");
    vi.stubEnv("COACH_ROUTINE_PRICE_OUT_PER_MTOK", "21");
    let sent = 0;
    mocks.send.mockImplementation(async ({ body }) => {
      if (JSON.parse(body).max_output_tokens !== 12000) return wire({ phases: [] });
      sent++;
      return wire(sent === 1 ? { ...forecast, invalid: true } : forecast, { input_tokens: 1000, output_tokens: 12000 });
    });
    const receipt = await (await replay(revisionUrl)).json();
    expect(receipt.head).toMatchObject({ attempts: 2, upperMicros: 510000, proposal: { proposal: { sessions: [] } } });
    expect((await replay(revisionUrl)).status).toBe(503);
    expect(mocks.rotate.mock.calls).toEqual([[saved.version]]);
    expect(mocks.rotate.mock.invocationCallOrder[0]).toBeLessThan(mocks.send.mock.invocationCallOrder[0]!);
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(sent).toBe(2);
  });

  it("DC-K4: claims the current journal once but plans both arms from the earlier instant without its decisions", async () => {
    const { week, saved } = historicalComparison();
    // The ordinary comparison's reservations would refuse these synthetic requests.
    vi.stubEnv("COACH_ROUTINE_PRICE_OUT_PER_MTOK", "36");
    const serialized = new URLSearchParams({ comparison: "historical", cutoff });
    const probe = await getRoute(new Request(`https://example.test/api/head-coach?${serialized}`));
    expect(probe.status).toBe(200);
    const data = await probe.json();
    expect(data).toEqual({ eligible: true, cutoff, week, fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
      selector: expect.stringMatching(/^[a-f0-9]{64}$/) });
    expect(mocks.read.mock.calls.map(c => [c[3].toISOString(), c[4]])).toEqual([
      [new Date().toISOString(), undefined], [cutoff, "historical"],
    ]);
    expect(probe.headers.get("X-Head-Coach-Comparison")).toBe("unbound");
    vi.stubEnv("HEAD_COACH_TRIAL_BINDING", data.selector);
    const moved = cutoff.replace(".000", ".001");
    expect((await replay(revisionUrl)).status).toBe(503);
    const other = await (await getRoute(new Request(replayUrl(moved)))).json();
    expect(other.fingerprint).not.toBe(data.fingerprint);
    expect(other.selector).not.toBe(data.selector);
    expect((await replay(replayUrl(moved))).status).toBe(503);
    expect((await compare()).status).toBe(503);
    expect((await replay(replayUrl(), { intake: {} })).status).toBe(422);
    expect(mocks.rotate).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
    expect((await getRoute(new Request(replayUrl()))).headers.get("X-Head-Coach-Comparison")).toBe("bound");
    const reordered = new URLSearchParams({ cutoff, comparison: "historical" });
    const receipt = await (await replay(`https://example.test/api/head-coach?${reordered}`)).json();
    expect(receipt).toMatchObject({ status: "complete", week, legacy: { proposal: { layout: {
      weekStart: week, days: { Tue: [{ setBy: "swim_plan" }] },
    } } } });
    const requests = mocks.send.mock.calls.map(([r]) => JSON.parse(r.body));
    expect(requests.map(r => r.max_output_tokens).sort()).toEqual([12000, 16000, 24000, 24000]);
    for (const r of requests) {
      expect(JSON.parse(r.instructions.split("\n").at(-1))).toMatchObject({ asOf: AS_OF, week });
      expect(r.input).not.toMatch(/Private advice|Private roadmap|Private name|2027-01-20T12:00:00/);
    }
    const briefs = requests.map(r => JSON.parse(r.input.split("Athlete context:\n")[1]).brief);
    expect(briefs.find(b => b.kind === "head-coach").garmin).toMatchObject({
      weekStartingMonday: week, decisions: [], conversation: [], fixedBookings: [{ date: "2027-01-19" }],
    });
    expect(briefs.find(b => b.training?.week).garmin.recent.weeklyMinutes.at(-1)).toBe(314);
    expect((await replay()).status).toBe(503);
    expect(mocks.rotate.mock.calls).toEqual([[saved.version]]);
    expect(mocks.rotate.mock.invocationCallOrder[0]).toBeLessThan(mocks.send.mock.invocationCallOrder[0]!);
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(mocks.send).toHaveBeenCalledTimes(requests.length);
  });

  it("DC-D5, DC-K4: rejects live guard failures and stale historical evidence before claiming", async () => {
    const { state, saved, original, read, tables } = historicalComparison();
    const { selector } = await (await getRoute(new Request(replayUrl()))).json();
    vi.stubEnv("HEAD_COACH_TRIAL_BINDING", selector);
    mocks.read.mockClear();
    mocks.journal.mockResolvedValueOnce({ ...saved, definition: { ...saved.definition, state: { ...state, accepted: walkthrough().accepted } } });
    expect((await replay()).status).toBe(503);
    expect(mocks.read).toHaveBeenCalledOnce();
    mocks.read.mockResolvedValueOnce(read(new Date().toISOString()));
    expect((await replay()).status).toBe(503);
    mocks.journal.mockResolvedValueOnce({ ...saved, version: crypto.randomUUID() });
    expect((await replay()).status).toBe(503);
    original.availability.maxWeeklyMinutes++;
    expect((await replay()).status).toBe(503);
    original.availability.maxWeeklyMinutes--;
    // Changes not shown in Head Coach's brief must still invalidate the historical selector.
    tables.garmin_activities.at(-1)!.duration_s++;
    expect((await replay()).status).toBe(503);
    tables.garmin_activities.at(-1)!.duration_s--;
    for (const at of ["2027-01-10T18:00:00.000Z", "2027-01-19T18:00:00.000Z"]) {
      expect(await (await getRoute(new Request(replayUrl(at)))).json()).toMatchObject({ eligible: false, selector: null });
      expect((await replay(replayUrl(at))).status).toBe(503);
    }
    expect(mocks.rotate).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("takes exactly one canonical past instant in the billing month, never a snapshot or date override", async () => {
    historicalComparison();
    const invalid = ["", new Date().toISOString(), "2027-01-21T00:00:00.000Z", "2026-12-31T23:59:59.999Z",
      "2027-01-32T18:00:00.000Z", AS_OF, cutoff.replace(".000", ""), cutoff.replace("Z", "+00:00"),
      encodeURIComponent(cutoff)].map(value => new URLSearchParams({ comparison: "historical", cutoff: value }));
    for (const query of [...invalid, "comparison=historical", `cutoff=${cutoff}`, `comparison=1&cutoff=${cutoff}`,
      `comparison=historical&cutoff=${cutoff}&cutoff=${cutoff}`, `cutoff=${cutoff}&comparison=historical&comparison=1`,
      `comparison=historical&cutoff=${cutoff}&week=2027-01-18`]) {
      const target = `https://example.test/api/head-coach?${query}`;
      expect((await getRoute(new Request(target))).status).toBe(422);
      expect((await replay(target)).status).toBe(422);
    }
    expect(mocks.user).not.toHaveBeenCalled();
    expect(mocks.read).not.toHaveBeenCalled();
    expect(mocks.rotate).not.toHaveBeenCalled();
  });

  it("DC-K4: matches one dated comparison from the signed-in record without keeping either proposal", async () => {
    const { week, original, saved, tables, read } = comparison();
    const before = structuredClone({ original, saved, tables });
    const probe = await ready();
    expect(probe.headers.get("X-Head-Coach-Comparison")).toBe("unbound");
    const data = await probe.json();
    expect(data).toEqual({ eligible: true, week, selector: expect.stringMatching(/^[a-f0-9]{64}$/) });
    expect((await compare()).status).toBe(503);
    vi.stubEnv("HEAD_COACH_TRIAL_BINDING", data.selector);
    mocks.read.mockResolvedValueOnce(read(`${AS_OF}T18:01:00Z`));
    expect((await ready()).headers.get("X-Head-Coach-Comparison")).toBe("bound");
    expect(mocks.admin).not.toHaveBeenCalled();
    expect(mocks.rotate).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
    const result = await (await compare()).json();
    expect(result).toMatchObject({ status: "complete", week, head: { attempts: 1, upperMicros: 9000,
      proposal: { message: expect.any(String), proposal: { sessions: [] } } }, legacy: { proposal: { layout: { weekStart: week, days: {
        Tue: [{ setBy: "swim_plan" }], Wed: [{ modality: "run" }],
      } } } } });
    expect(result.legacy.upperMicros).toBe(result.legacy.attempts * 9000);
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(mocks.rotate.mock.calls).toEqual([[saved.version]]);
    expect(mocks.rotate.mock.invocationCallOrder[0]).toBeLessThan(mocks.send.mock.invocationCallOrder[0]!);
    expect({ original, saved, tables }).toEqual(before);
    expect(mocks.keepCost).toHaveBeenCalledTimes(3);
    const requests = mocks.send.mock.calls.map(([r]) => JSON.parse(r.body));
    const common = requests.map(r => r.instructions.split("\n").at(-1));
    expect(new Set(common).size).toBe(1);
    expect(JSON.parse(common[0]).recent.at(-1)).toMatchObject({ training: 314, walk: 11, other: 11, partial: true });
    const briefs = requests.map(r => JSON.parse(r.input.split("Athlete context:\n")[1]).brief);
    const head = briefs.find(b => b.kind === "head-coach").garmin;
    const layout = briefs.find(b => b.training?.week);
    expect(head).toMatchObject({ weekStartingMonday: week, weeklyLimit: 420, externallyProgrammed: [], decisions: [], conversation: [] });
    expect(layout.training.week).toMatchObject({ weekStart: week, statedWeeklyMinutes: head.weeklyLimit,
      running: { plannedBy: "Coach", preferredDays: [{ day: "Wed" }, { day: "Fri" }] },
      swims: { sessions: [{ date: head.fixedBookings[0].date, minutes: head.fixedBookings[0].minutes }] },
      strengthLoading: { targets: { "bench-press-flat": { oneRmKg: 100 } } } });
    expect(layout.garmin.recent.weeklyMinutes.at(-1)).toBe(314);
    expect(JSON.stringify(requests)).not.toMatch(/Private (advice|name|club|roadmap)|private:|synthetic-only/);
    expect((await compare()).status).toBe(503);
    expect(mocks.send).toHaveBeenCalledTimes(requests.length);
  });

  it("DC-K4: keeps a past race in history without requiring the prospective season to cover it", async () => {
    const past = { name: "Winter 5 km", date: "2026-12-12", kind: "run", priority: "B", provenance: "reported" };
    const { week } = comparison(intakeOf([past, ...events]));
    vi.stubEnv("HEAD_COACH_TRIAL_BINDING", (await (await ready()).json()).selector);
    const result = await (await compare()).json();
    expect(result).toMatchObject({ status: "complete", legacy: { proposal: { layout: { weekStart: week } } } });
    const briefs = mocks.send.mock.calls.map(([r]) => JSON.parse(JSON.parse(r.body).input.split("Athlete context:\n")[1]).brief);
    expect(briefs.find(b => b.kind === "head-coach").garmin.recentEvents).toMatchObject([{ date: past.date }]);
    expect(briefs.find(b => b.training?.week).training.week.events.map((e: { date: string }) => e.date))
      .toEqual(events.map(e => e.date));
  });

  it("DC-D5, DC-K4: refuses unmatched inputs, accepted plans and stale comparison claims before spending", async () => {
    const { state, saved, original, read, tables } = comparison();
    const { selector } = await (await ready()).json();
    vi.stubEnv("HEAD_COACH_TRIAL_BINDING", selector);
    expect((await compare({ week: "2027-01-25" })).status).toBe(422);
    expect((await getRoute(new Request(`${url}&week=2027-01-25`))).status).toBe(422);
    expect((await compare({}, "https://other.test")).status).toBe(403);
    mocks.user.mockResolvedValueOnce({ data: { user: { id: "other" } } });
    expect((await ready()).status).toBe(403);
    mocks.state.mockResolvedValueOnce({ shared: false });
    expect((await compare()).status).toBe(403);
    for (const update of [{ delegated: [] }, { regularDays: ["Wed"] }, { reminders: ["New constraint"] },
      { accepted: walkthrough().accepted }]) {
      mocks.journal.mockResolvedValueOnce({ ...saved, definition: { ...saved.definition, state: { ...state, ...update } } });
      expect((await compare()).status).toBe(503);
    }
    mocks.read.mockResolvedValueOnce({ ...read(), athlete: { ...read().athlete, limitations: ["Active restriction"] } });
    expect(await (await ready()).json()).toEqual({ eligible: false, week: null, selector: null });
    original.availability.maxWeeklyMinutes++;
    expect((await compare()).status).toBe(503);
    original.availability.maxWeeklyMinutes--;
    tables.garmin_activities.at(-1)!.duration_s++;
    expect((await compare()).status).toBe(503);
    tables.garmin_activities.at(-1)!.duration_s--;
    mocks.journal.mockResolvedValueOnce({ ...saved, version: crypto.randomUUID() });
    expect((await compare()).status).toBe(503);
    vi.stubEnv("HEAD_COACH_AZURE_ENABLED", "1");
    expect((await compare()).status).toBe(503);
    vi.stubEnv("HEAD_COACH_AZURE_ENABLED", "0");
    expect(mocks.rotate).not.toHaveBeenCalled();
    mocks.rotate.mockRejectedValueOnce(new JournalConflict());
    expect((await compare()).status).toBe(409);
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.keepCost).not.toHaveBeenCalled();
  });

  it("retains the initial rejection when the correction is refused before transport", async () => {
    const { wire, forecast } = comparison();
    vi.stubEnv("COACH_ROUTINE_PRICE_OUT_PER_MTOK", "21");
    vi.stubEnv("HEAD_COACH_TRIAL_BINDING", (await (await ready()).json()).selector);
    const logs = vi.spyOn(console, "info").mockImplementation(() => {});
    const warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      let sent = 0;
      mocks.send.mockImplementation(async ({ body }) => {
        if (JSON.parse(body).max_output_tokens !== 12000) return wire({ phases: [] });
        sent++;
        return wire({ ...forecast, "private-field": "Private advice" }, { input_tokens: 1000, output_tokens: 12000 });
      });
      const receipt = await (await compare()).json();
      expect(sent).toBe(1);
      expect(receipt.head).toMatchObject({ attempts: 1, upperMicros: 255000,
        failure: "meter_refused", reason: "cost_limit",
        validation: [{ attempt: 1, count: 1, failures: [{ field: "reply", code: "unrecognized_keys" }] }] });
      expect(receipt.head).not.toHaveProperty("proposal");
      expect(logs.mock.calls.map(([line]) => JSON.parse(line))).toContainEqual(expect.objectContaining({
        stage: "correction", attempts: 0, outcome: "meter_refused", httpStatus: null,
      }));
      expect(JSON.stringify([receipt, logs.mock.calls, warnings.mock.calls])).not.toMatch(/private-field|Private advice|Private club|synthetic-only/);
    } finally {
      logs.mockRestore();
      warnings.mockRestore();
    }
  });

  it("honours the monthly ledger on both arms and reports a consumed, unpaid comparison", async () => {
    comparison();
    vi.stubEnv("COACH_MONTHLY_CAP_USD", "0.01");
    vi.stubEnv("HEAD_COACH_TRIAL_BINDING", (await (await ready()).json()).selector);
    expect(await (await compare()).json()).toMatchObject({ status: "failed",
      head: { attempts: 0, upperMicros: 0, failure: "over_budget" },
      legacy: { attempts: 0, upperMicros: 0, failure: "season_over_budget" } });
    expect(mocks.rotate).toHaveBeenCalledOnce();
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.keepCost).not.toHaveBeenCalled();
  });

  it.each(["transport", "usage", "invalid"] as const)("consumes one claim and never falls back to a baseline after %s failure", async issue => {
    const { saved, wire, forecast } = comparison();
    vi.stubEnv("HEAD_COACH_TRIAL_BINDING", (await (await ready()).json()).selector);
    mocks.send.mockImplementation(async ({ body }) => {
      if (JSON.parse(body).max_output_tokens === 12000) return wire(forecast);
      if (issue === "transport") throw Error("Private transport details");
      return issue === "usage" ? wire({}, { input_tokens: 1000, output_tokens: 500, total_tokens: 2 }) : wire({ phases: [] });
    });
    const receipt = await (await compare()).json();
    expect(receipt).toMatchObject({ status: "partial", head: { attempts: 1, upperMicros: 9000 },
      legacy: { attempts: 1, upperMicros: issue === "invalid" ? 9000 : null, failure: expect.any(String) } });
    expect(receipt.legacy).not.toHaveProperty("proposal");
    expect(JSON.stringify(receipt)).not.toContain("Private");
    expect((await compare()).status).toBe(503);
    expect(mocks.rotate.mock.calls).toEqual([[saved.version]]);
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(mocks.send).toHaveBeenCalledTimes(2);
    expect(mocks.keepCost).toHaveBeenCalledTimes(issue === "transport" ? 1 : 2);
  });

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
    const milestones = example.goals.flatMap(g => g.date ? [{ through: g.date, focus: g.title, rationale: "Goal",
      outlook: { ...sampleOutlook, paused: [], restReason: null, bridge: null } }] : []);
    const week = Object.fromEntries(view.state.available.map((day: string) => [day, []]));
    const proposal = { milestones, progression: "Steady", reassess: "Review", week, intent: [], paused: [], restReason: "Recover after travel." };
    mocks.send.mockResolvedValue({ status: 200, headers: {}, text: JSON.stringify({
      model: "gpt-6-2-sol", status: "completed", usage: { input_tokens: 1000, output_tokens: 500 },
      output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ message: {
        basedOn: [], why: "Allow time to recover after travel.", tradeoff: "Defer the harder work.",
      }, followUp: null, proposal }) }] }],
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
