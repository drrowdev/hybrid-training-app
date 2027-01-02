import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canRetryWorkout, changeWorkout, InterruptedConsultation, liveSnapshot, workoutRevision, workoutTargets } from "../../../../../coach/src/live";
import { standingOf } from "@/lib/coach/head-coach-journal";
import { liveRecord } from "@/lib/coach/head-coach-live";
import { example, walkthrough } from "../../../../../coach/src/sample";
import { start } from "../../../../../coach/src/training";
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
const post = (body: unknown, origin = "https://example.test", v2: boolean | "3" | "4" = false) => POST(new Request("https://example.test/api/head-coach", {
  method: "POST", headers: { origin, "content-type": "application/json", ...(v2 && { "X-Head-Coach": v2 === true ? "2" : v2 }) }, body: JSON.stringify(body),
}));

describe("Head Coach access", () => {
  beforeEach(() => {
    vi.stubEnv("HEAD_COACH_ENABLED", "1");
    vi.stubEnv("HEAD_COACH_AZURE_ENABLED", "0");
    vi.stubEnv("HEAD_COACH_TRIAL_BINDING", undefined);
    vi.stubEnv("GARMIN_PERSONAL_USER_ID", owner);
    mocks.user.mockResolvedValue({ data: { user: { id: owner } } });
    mocks.state.mockResolvedValue({ shared: true, intake: {} });
    mocks.spent.mockResolvedValue(0);
    mocks.read.mockResolvedValue({ athlete: example, identity: ["Private name"], source: { tables: { sessions: [] } } });
    mocks.journal.mockResolvedValue({ version: crypto.randomUUID(), definition: {
      planner: "head", state: start(example), asOf: example.asOf, basis: "", training: "",
    } });
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.resetAllMocks(); });

  it("refuses a stale tab after a planner change before reading training or buying a review", async () => {
    const view = await (await GET()).json();
    mocks.read.mockClear();
    for (const saved of [null, { version: view.version, definition: {} }, { version: view.version, definition: { planner: "sxc" } }]) {
      mocks.journal.mockResolvedValue(saved);
      expect((await GET()).status).toBe(409);
      expect((await post({ version: view.version, revision: view.revision, command: { kind: "sync" } })).status).toBe(409);
    }
    expect(mocks.read).not.toHaveBeenCalled();
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("DC-D5: opening and syncing cannot consult, including older automatic requests and retired trials", async () => {
    vi.stubEnv("HEAD_COACH_TRIAL_BINDING", "old");
    const view = await (await GET()).json();
    mocks.replace.mockImplementation(async (_, definition) => ({ version: crypto.randomUUID(), definition }));
    const submit = (command: unknown) => post({ version: view.version, revision: view.revision, command });
    expect((await submit({ kind: "sync" })).status).toBe(200);
    for (const kind of ["trial", "forecast"]) expect((await submit({ kind })).status).toBe(503);
    expect((await submit({ kind: "consult", mode: "automatic", question: "Review", action: "adjust", available: view.state.available })).status).toBe(503);
    for (const comparison of ["adaptation", "1", "revision", "historical"]) {
      expect((await POST(new Request(`https://example.test/api/head-coach?comparison=${comparison}`))).status).toBe(422);
    }
    expect(mocks.replace).toHaveBeenCalledOnce();
    expect(mocks.send).not.toHaveBeenCalled();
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

  it("DC-K4: serves native swims from v3 and exact lift matches from v4 without changing the revision", async () => {
    const nativeSwims = [{ id: crypto.randomUUID(), sport: "swim", date: example.asOf,
      status: "completed", ref: "a".repeat(64), minutes: 40, title: "Pool swim" }];
    const before = await (await GET()).json();
    const liftTargets = [{ workout: 1, set: 0, lift: "squat" }];
    mocks.read.mockResolvedValue({ athlete: example, identity: [], nativeSwims, liftTargets, source: { tables: { sessions: [] } } });
    for (const version of ["2", "3", "4"]) {
      const response = await getRoute(new Request("https://example.test/api/head-coach", { headers: { "X-Head-Coach": version } }));
      const view = liveSnapshot.parse(await response.json());
      expect(view.revision).toBe(before.revision);
      expect(view.nativeSwims).toEqual(version !== "2" ? nativeSwims : undefined);
      expect(view.liftTargets).toEqual(version === "4" ? liftTargets : undefined);
      expect(view.startedWorkouts).toEqual(version === "4" ? [] : undefined);
      expect(view.athlete.bookings).toEqual([]);
    }
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("keeps an open tab's interval format on reads and writes but reviews the full recording", async () => {
    vi.stubEnv("HEAD_COACH_AZURE_ENABLED", "1");
    vi.stubEnv("COACH_MONTHLY_CAP_USD", "2");
    vi.stubEnv("COACH_AZURE_API_KEY", "synthetic-only");
    vi.stubEnv("COACH_AZURE_BASE_URL", "https://hta-coach-eu.openai.azure.com/openai/v1");
    const work = { repeats: 4, workSeconds: 900, workMetres: 3400 };
    const load = (recoverySeconds: number) => mocks.read.mockResolvedValue({ identity: [], source: { tables: { sessions: [] } }, athlete: { ...example,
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
    const legacy = liveSnapshot.omit({ suggestedAction: true }).parse(await response.json());
    expect(legacy.athlete.history[0]!.watch!.intervals).toEqual(work);
    expect(JSON.parse(mocks.send.mock.calls[0]![0].body).text.format.schema.properties).not.toHaveProperty("suggestedAction");
    const input = JSON.parse(mocks.send.mock.calls[0]![0].body).input;
    expect(JSON.parse(input.split("Athlete context:\n")[1]).brief.garmin.last[0].watch.intervals)
      .toEqual({ ...work, recoverySeconds: 240 });
    load(480);
    expect((await (await GET()).json()).revision).not.toBe(before.revision);
  });

  it("DC-K4: offers a change in the same reply and uses the original request only on a current, explicit confirmation", async () => {
    vi.stubEnv("HEAD_COACH_AZURE_ENABLED", "1");
    vi.stubEnv("COACH_MONTHLY_CAP_USD", "2");
    vi.stubEnv("COACH_AZURE_API_KEY", "synthetic-only");
    vi.stubEnv("COACH_AZURE_BASE_URL", "https://hta-coach-eu.openai.azure.com/openai/v1");
    const state = walkthrough();
    state.delegated = ["run"];
    const id = crypto.randomUUID();
    const swim = { date: "2027-02-10", sport: "swim", minutes: 35, title: "Pool", plannedMain: [{ effort: "easy", distance: "500 m" }] };
    mocks.read.mockResolvedValue({ identity: [], source: { tables: { sessions: [] } }, athlete: { ...example, fixedMinutes: { swim: 35 },
      bookings: [{ ...swim, id }], external: [{ sport: "run", days: [], minutes: null }] } });
    mocks.journal.mockResolvedValue({ version: crypto.randomUUID(), definition: {
      planner: "head", state, asOf: example.asOf, basis: "", training: "",
    } });
    mocks.replace.mockImplementation(async (_, definition) => {
      const row = { version: crypto.randomUUID(), definition };
      mocks.journal.mockResolvedValue(row);
      return row;
    });
    const transport = (output: unknown) => mocks.send.mockResolvedValueOnce({ status: 200, headers: {}, text: JSON.stringify({
      status: "completed", usage: { input_tokens: 1000, output_tokens: 500 },
      output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(output) }] }],
    }) });
    const read = async () => liveSnapshot.omit({ suggestedAction: true }).parse(await (await GET()).json());
    const { version, revision } = await read();
    const question = "The gym is closed on Tuesday. Could my strength session share Monday with the intervals?";
    const manual = { kind: "consult", mode: "manual", question, available: state.available } as const;
    transport({ message: "I'd pair them and keep the rest of the week intact.", followUp: null, suggestedAction: "adjust" });
    const offered = liveSnapshot.parse(await (await post({ version, revision,
      command: { ...manual, action: "discuss", suggestActions: true } })).json());
    expect(offered.suggestedAction).toBe("adjust");
    expect(offered.state).toMatchObject({ accepted: state.accepted, pending: null, decisions: [] });
    expect((await read()).state).toEqual(offered.state);
    const command = { ...manual, action: "adjust", fromDiscussion: true } as const;
    const confirm = { revision, version: offered.version, command };
    for (const invalid of [{ ...confirm, version }, { ...confirm, revision: "0".repeat(64) },
      { ...confirm, command: { ...command, question: "Different request" } },
      { ...confirm, command: { ...command, available: ["Mon"] } }]) {
      expect((await post(invalid)).status).toBe(409);
    }
    expect(mocks.send).toHaveBeenCalledOnce();
    expect(mocks.keepCost).toHaveBeenCalledOnce();
    const tradeoff = "Pair strength with the run to keep the other sessions apart.";
    const why = "Your usual gym day is unavailable.";
    transport({ seasonReview: { comparison: "Same work.", path: "Keep the block.", decision: "retain" },
      message: { tradeoff, why, basedOn: [] }, followUp: null, proposal: { moves: [{ ref: "S2", day: "Mon" }], reassess: "Check the paired workouts." } });
    const after = liveSnapshot.parse(await (await post(confirm)).json());
    expect(after.state.messages.map(m => m.role)).toEqual(["athlete", "coach", "coach"]);
    expect(after.state.messages.at(-1)?.text.startsWith(`${tradeoff} ${why}`)).toBe(true);
    expect(after.state.pending?.sessions.map(s => s.day)).toEqual(["Mon", "Mon", "Thu", "Sat"]);
    expect(after.state.accepted).toEqual(state.accepted);
    expect(new InterruptedConsultation(offered, command).answeredBy(await read())).toBe(true);
    expect((await post(confirm)).status).toBe(409);
    expect(mocks.send).toHaveBeenCalledTimes(2);
    expect(mocks.keepCost.mock.calls.map(([cost]) => cost)).toEqual([expect.closeTo(0.0084, 6), expect.closeTo(0.0084, 6)]);
    const [discussion, draft] = mocks.send.mock.calls.map(([req]) => JSON.parse(req.body));
    expect(discussion.text.format.schema.properties).not.toHaveProperty("proposal");
    expect(discussion.text.format.schema.properties.suggestedAction.anyOf[0].enum).toContain("adjust");
    expect(draft.text.format.schema.properties).not.toHaveProperty("suggestedAction");
    for (const wire of [discussion, draft]) {
      expect(wire.input).not.toContain(id);
      const brief = JSON.parse(wire.input.split("Athlete context:\n")[1]).brief.garmin;
      expect(brief).toMatchObject({ question, committedMinutes: 35, remainingMinutes: 325,
        externallyProgrammed: [], delegatedToCoach: ["run"], fixedBookings: [swim] });
      expect(brief.last).toContainEqual(example.history[1]);
    }
  });

  it.each(["approved", "proposed"])("DC-K4: binds both request and response to the selected %s workout", async source => {
    vi.stubEnv("HEAD_COACH_AZURE_ENABLED", "1");
    vi.stubEnv("COACH_MONTHLY_CAP_USD", "2");
    vi.stubEnv("COACH_AZURE_API_KEY", "synthetic-only");
    vi.stubEnv("COACH_AZURE_BASE_URL", "https://hta-coach-eu.openai.azure.com/openai/v1");
    const state = walkthrough();
    const runs = state.accepted!.sessions.filter(s => s.sport === "run");
    for (const item of state.accepted!.sessions) item.id = crypto.randomUUID();
    for (const run of runs) run.title = "Easy run";
    if (source === "proposed") {
      state.pending = state.accepted;
      state.accepted = null;
      state.draft = { week: state.week, available: state.available, reason: "First week" };
    }
    const { basis, training, revision, athlete } = liveRecord(example, owner, true);
    const version = crypto.randomUUID();
    mocks.journal.mockResolvedValue({ version, definition: { planner: "head", state, asOf: example.asOf, basis, training,
      standing: standingOf(athlete) } });
    const sessions: { id: string }[] = [{ id: crypto.randomUUID() }];
    mocks.read.mockResolvedValue({ athlete: example, identity: [], source: { tables: { sessions } } });
    const read = async () => liveSnapshot.parse(await (await getRoute(new Request("https://example.test/api/head-coach",
      { headers: { "X-Head-Coach": "4" } }))).json());
    const before = await read();
    expect(before.startedWorkouts).toEqual([]);
    const target = workoutTargets(before).find(w => w.date === "2027-02-11")!;
    const command = changeWorkout(target, "  Move to Tuesday.  ");
    expect(command.question).toBe("Change Easy run (Run, Thu 11 Feb 2027, 30 min): Move to Tuesday.");
    const body = { version, revision, command };
    expect((await post(body, undefined, "3")).status).toBe(409);
    for (const patch of [{ workout: { ...command.workout, sessionId: runs[0]!.id } },
      { workout: { ...command.workout, date: "2027-02-18" } }, { action: "next" },
      { available: ["Tue"] }, { question: "Not the selected workout" }]) {
      expect((await post({ ...body, command: { ...command, ...patch } }, undefined, "4")).status).toBe(409);
    }
    sessions.push({ id: target.sessionId });
    const open = source === "approved" ? [target.sessionId] : [];
    expect(await read()).toMatchObject({ startedWorkouts: [target.sessionId], activeWorkouts: open });
    for (const closed of [{ completed_at: "2027-02-11T08:00:00Z" }, { deleted_at: "2027-02-11T08:00:00Z" }]) {
      Object.assign(sessions.at(-1)!, { completed_at: null, deleted_at: null }, closed);
      expect(await read()).toMatchObject({ startedWorkouts: [target.sessionId], activeWorkouts: [] });
    }
    expect(await (await GET()).json()).not.toHaveProperty("startedWorkouts");
    expect((await post(body, undefined, "4")).status).toBe(409);
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
    sessions.pop();
    mocks.replace.mockImplementation(async (_, definition) => {
      const saved = { version: crypto.randomUUID(), definition };
      mocks.journal.mockResolvedValue(saved);
      return saved;
    });
    const move = (ref: string) => mocks.send.mockResolvedValueOnce({ status: 200, headers: {}, text: JSON.stringify({
      status: "completed", usage: { input_tokens: 1000, output_tokens: 500 },
      output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({
        ...(state.accepted && { seasonReview: { comparison: "Same work.", path: "Keep the block.", decision: "retain" } }),
        message: { tradeoff: "Pair the workouts.", why: "You asked for an earlier run.", basedOn: [] }, followUp: null,
        proposal: { moves: [{ ref, day: "Tue" }], reassess: "Check the paired workouts." },
      }) }] }],
    }) });
    move("S1");
    const refused = await post(body, undefined, "4");
    expect(refused.status).toBe(422);
    expect(await refused.json()).toMatchObject({ code: "workout_rejected" });
    expect(mocks.send).toHaveBeenCalledOnce();
    const restored = await read();
    expect(canRetryWorkout(before, restored, target)).toBe(true);
    expect(restored.state).toEqual(before.state);
    expect(restored.reviewing).toBe(false);
    expect(restored.version).not.toBe(version);
    expect((await post(body, undefined, "4")).status).toBe(409);
    move("S3");
    const after = liveSnapshot.parse(await (await post({ ...body, version: restored.version }, undefined, "4")).json());
    expect(mocks.send).toHaveBeenCalledTimes(2);
    const { input } = JSON.parse(mocks.send.mock.calls[0]![0].body);
    expect(input).not.toContain(target.sessionId);
    expect(JSON.parse(input.split("Athlete context:\n")[1]).brief.garmin).toMatchObject({
      requestedWorkout: "S3", question: command.question,
    });
    expect(after.state.accepted).toEqual(state.accepted);
    expect(after.state.pending?.sessions.filter(s => s.sport === "run").map(s => s.day)).toEqual(["Mon", "Tue"]);
    if (source === "proposed") {
      expect(workoutRevision(restored, after, target)).toMatchObject({
        old: { id: target.sessionId, day: "Thu" }, replacement: { day: "Tue" },
      });
      expect(workoutRevision(restored, after, workoutTargets(restored)[0]!)).toBeUndefined();
      const ambiguous = structuredClone(after);
      ambiguous.state.pending!.sessions[0]!.id = crypto.randomUUID();
      expect(workoutRevision(restored, ambiguous, target)).toBeUndefined();
    } else expect(workoutRevision(restored, after, target)).toBeUndefined();
    expect(new InterruptedConsultation(before, command).answeredBy(after)).toBe(true);
    expect(new InterruptedConsultation(before, changeWorkout(workoutTargets(before)[0]!, "Move to Tuesday.")).answeredBy(after)).toBe(false);
  });

  it("DC-K4: returns an unsaved goal only to opted-in discussions, with verified distance on v3 only", async () => {
    vi.stubEnv("HEAD_COACH_AZURE_ENABLED", "1");
    vi.stubEnv("COACH_MONTHLY_CAP_USD", "2");
    vi.stubEnv("COACH_AZURE_API_KEY", "synthetic-only");
    vi.stubEnv("COACH_AZURE_BASE_URL", "https://hta-coach-eu.openai.azure.com/openai/v1");
    mocks.replace.mockImplementation(async (_, definition) => {
      const row = { version: crypto.randomUUID(), definition };
      mocks.journal.mockResolvedValue(row);
      return row;
    });
    const goal = { name: "Lake swim", date: "2027-09-18", type: "target", kind: "swim", target: "1500 m continuously" };
    for (const [v2, optIn] of [[false, true], [true, false], [true, true], ["3", true]] as const) {
      const { state, version, revision } = await (await GET()).json();
      const command = { kind: "consult", mode: "manual", action: "discuss", available: state.available,
        suggestActions: true, ...(optIn && { suggestGoal: true }), question: "Add Lake swim as a target by 2027-09-18: 1500 m continuously" };
      const offered = v2 && optIn;
      const reply = { message: "Review your goal.", suggestedAction: null, followUp: null, ...(offered && { suggestedGoal: { ...goal, distanceKm: 1.5 } }) };
      mocks.send.mockResolvedValueOnce({ status: 200, headers: {}, text: JSON.stringify({
        status: "completed", usage: { input_tokens: 1000, output_tokens: 100 },
        output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(reply) }] }],
      }) });
      const view = liveSnapshot.parse(await (await post({ version, revision, command }, undefined, v2)).json());
      const wire = JSON.parse(mocks.send.mock.calls.at(-1)![0].body);
      const schema = wire.text.format.schema;
      expect(schema.required.includes("suggestedGoal")).toBe(offered);
      expect(view.suggestedGoal).toEqual(v2 === "3" ? { ...goal, distanceKm: 1.5 } : offered ? goal : undefined);
      expect(view.state.pending).toBeNull();
      expect(view.athlete.goals).toEqual(example.goals);
      expect(view.state).not.toHaveProperty("suggestedGoal");
      const again = await getRoute(new Request("https://example.test/api/head-coach", { headers: { "X-Head-Coach": "2" } }));
      expect(await again.json()).not.toHaveProperty("suggestedGoal");
    }
    expect(mocks.send).toHaveBeenCalledTimes(4);
    expect(mocks.keepCost).toHaveBeenCalledTimes(4);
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
      mocks.read.mockResolvedValue({ athlete: { ...example, ...update }, identity: [], source: { tables: { sessions: [] } } });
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

});
