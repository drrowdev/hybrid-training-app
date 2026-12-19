import { describe, expect, it, vi } from "vitest";
import { coachStore } from "./coach-store";
import { fakeClient } from "./fake-client";
import { ownerDeps } from "./owner-fixtures";
import { CoachProviderError, type CoachResult } from "./provider";
import { intake, raw, roadmap } from "./reply-fixtures";
import { replyStore } from "./reply-store";
import { runScheduledWeek, type ScheduledWeekDeps } from "./scheduled-week";
import { syntheticExport } from "./synthetic-athlete";

const env = { COACH_AZURE_BASE_URL: "https://example.openai.azure.com/openai/v1", COACH_AZURE_API_KEY: "secret-key" };
const detail = (modality: string, minutes: number) => modality === "strength"
  ? { parts: Array.from({ length: Math.ceil((minutes * 0.9 * 60) / (4 * 160)) }, () => ({ kind: "movement", slug: "bench-press-flat", sets: 4, reps: "8", load: "RIR 2", restSeconds: 120 })) }
  : modality === "run" ? { parts: [{ kind: "cardio", slug: "run-easy-z2", intensity: "z2", intervals: [{ label: "Steady", effort: "easy", seconds: minutes * 60 }] }] }
    : { steps: ["10 min easy", "Steady in the middle", "10 min easy"] };
const session = (modality: string, minutes: number, intensity = "moderate") => ({ modality, title: `${modality} session`, minutes, intensity, ...detail(modality, minutes) });
const LAYOUT = JSON.stringify({ days: { Mon: [session("strength", 60)], Tue: [session("swim", 40, "easy")], Wed: [session("run", 45)], Thu: [session("strength", 65)], Fri: [session("run", 45, "hard")], Sat: [session("swim", 40, "easy")], Sun: [] }, reasons: [] });
const answered = (text = LAYOUT): CoachResult => ({ text, inputTokens: 1, outputTokens: 1, costUsd: 0.1, requestId: null, manifest: {} as CoachResult["manifest"] });

// The plan's first week starts on Monday 18 January: the export of Sunday the 17th is made the evening before it.
async function setup(over: { shared?: boolean; export?: Record<string, unknown> } = {}) {
  const fake = fakeClient();
  const store = coachStore(fake.client, "user-a");
  await store.saveState({ intake, roadmap, shared: over.shared ?? true });
  const owner = ownerDeps();
  const replies = replyStore(fake.client, fake.client, "user-a");
  const payload = over.export ?? raw;
  const readExport = vi.fn<ScheduledWeekDeps["readExport"]>(async () => ({ ok: true as const, payload }));
  const keeping = vi.fn<ScheduledWeekDeps["keeping"]>(async () => ({ replies, timezone: "Europe/Helsinki" }));
  const ask = vi.fn(async () => answered());
  const run = () => runScheduledWeek({ userId: "user-a", session: owner.deps, store, readExport, env, ask, keeping });
  return { fake, store, owner, replies, readExport, keeping, ask, run };
}

describe("laying out the week on a schedule", () => {
  it("reads the athlete's export with the client made for them, keeps the layout with their session and ends it", async () => {
    const { run, owner, readExport, keeping, ask, fake } = await setup();
    expect(await run()).toEqual({ ok: true, status: "made" });
    expect(readExport).toHaveBeenCalledWith(expect.objectContaining({ client: owner.client }));
    expect(keeping).toHaveBeenCalledWith(expect.objectContaining({ client: owner.client }));
    expect(ask).toHaveBeenCalledTimes(1);
    expect(fake.tables["coach_proposals"]).toMatchObject([{ user_id: "user-a", status: "pending" }]);
    expect(owner.signOut).toHaveBeenCalledTimes(1);
  });

  it("finds a week laid out done, whoever asked for it, and asks nothing", async () => {
    const { run, ask } = await setup();
    await run();
    ask.mockClear();
    expect(await run()).toEqual({ ok: true, status: "already" });
    expect(ask).not.toHaveBeenCalled();
  });

  it("finds a layout the athlete declined done, and does not ask again", async () => {
    const { run, ask, replies, fake } = await setup();
    await run();
    await replies.decide(String(fake.tables["coach_proposals"]![0]!["id"]), "rejected");
    ask.mockClear();
    expect(await run()).toEqual({ ok: true, status: "already" });
    expect(ask).not.toHaveBeenCalled();
    expect(fake.tables["coach_proposals"]).toHaveLength(1);
  });

  it("asks nothing when the plan has no week that has not begun, and that is not a failure", async () => {
    for (const asOf of ["2027-01-18", "2027-01-21", "2027-06-07"]) {
      const { run, ask, fake, owner } = await setup({ export: syntheticExport({ asOf }) });
      expect(await run(), asOf).toEqual({ ok: true, status: "nothing_new" });
      expect(ask).not.toHaveBeenCalled();
      expect(fake.tables["coach_proposals"]).toHaveLength(0);
      expect(owner.signOut).toHaveBeenCalledTimes(1);
    }
  });

  it("reports a blocked layout on Sunday and after a missed note instead of losing the week silently", async () => {
    for (const asOf of ["2027-01-24", "2027-01-25"]) {
      const { run, ask } = await setup({ export: syntheticExport({ asOf }) });
      expect(await run()).toEqual({ ok: false, status: "failed", code: "note_due" });
      expect(ask).not.toHaveBeenCalled();
    }
  });

  it("reads and asks nothing until the athlete has chosen to share, and that is not a failure", async () => {
    const { run, readExport, ask, owner } = await setup({ shared: false });
    expect(await run()).toEqual({ ok: true, status: "stopped", code: "not_shared" });
    expect(readExport).not.toHaveBeenCalled();
    expect(ask).not.toHaveBeenCalled();
    expect(owner.signOut).toHaveBeenCalledTimes(1);
  });

  it("is not ok, and says why, when no session could be made, and reads and asks nothing", async () => {
    const { fake, readExport, ask, keeping } = await setup();
    const refused = ownerDeps({}, { detail: "otp_expired" });
    const store = coachStore(fake.client, "user-a");
    expect(await runScheduledWeek({ userId: "user-a", session: refused.deps, store, readExport, env, ask, keeping })).toEqual({ ok: false, status: "no_session", code: "no_session", detail: "otp_expired" });
    expect(readExport).not.toHaveBeenCalled();
    expect(ask).not.toHaveBeenCalled();
    expect(keeping).not.toHaveBeenCalled();
  });

  it("says when the session could not be ended, and still gives what happened", async () => {
    const { fake, readExport, ask, keeping } = await setup();
    const stuck = ownerDeps({ signOut: async () => ({ error: { code: "session_not_found" } }) });
    const store = coachStore(fake.client, "user-a");
    expect(await runScheduledWeek({ userId: "user-a", session: stuck.deps, store, readExport, env, ask, keeping })).toEqual({ ok: false, status: "made", sessionEnded: false });
  });

  it("is not ok when the model's call fails, names its code, and ends the session", async () => {
    const { fake, owner, readExport, keeping } = await setup();
    const ask = vi.fn(async () => { throw new CoachProviderError("over_budget", "The daily spend cap would be exceeded."); });
    const store = coachStore(fake.client, "user-a");
    expect(await runScheduledWeek({ userId: "user-a", session: owner.deps, store, readExport, env, ask, keeping })).toEqual({ ok: false, status: "failed", code: "over_budget" });
    expect(owner.signOut).toHaveBeenCalledTimes(1);
  });

  it("is not ok when the layout is refused or could not be read, keeps nothing, and says which", async () => {
    const { fake, owner, readExport, keeping } = await setup();
    const store = coachStore(fake.client, "user-a");
    const refused = vi.fn(async () => answered(JSON.stringify({ days: { Mon: [session("yoga", 30)] }, reasons: [] })));
    expect(await runScheduledWeek({ userId: "user-a", session: owner.deps, store, readExport, env, ask: refused, keeping })).toEqual({ ok: false, status: "refused" });
    const unread = vi.fn(async () => answered("no layout"));
    expect(await runScheduledWeek({ userId: "user-a", session: owner.deps, store, readExport, env, ask: unread, keeping })).toEqual({ ok: false, status: "failed", code: "not_read" });
    expect(fake.tables["coach_proposals"]).toHaveLength(0);
    expect(owner.signOut).toHaveBeenCalledTimes(2);
  });

  it("ends the session when the run throws, and reports it without what threw", async () => {
    const { fake, owner, ask, keeping } = await setup();
    const readExport = vi.fn(async () => { throw new Error("SECRET DETAIL"); });
    const store = coachStore(fake.client, "user-a");
    const result = await runScheduledWeek({ userId: "user-a", session: owner.deps, store, readExport, env, ask, keeping });
    expect(result).toEqual({ ok: false, status: "failed", code: "error" });
    expect(JSON.stringify(result)).not.toContain("SECRET");
    expect(owner.signOut).toHaveBeenCalledTimes(1);
  });

  it("is not ok, and still ends the session, when the place to keep a layout cannot be made", async () => {
    const { fake, owner, readExport, ask } = await setup();
    const store = coachStore(fake.client, "user-a");
    const keeping = vi.fn(async () => { throw new Error("no profile"); });
    expect(await runScheduledWeek({ userId: "user-a", session: owner.deps, store, readExport, env, ask, keeping })).toEqual({ ok: false, status: "failed", code: "error" });
    expect(ask).not.toHaveBeenCalled();
    expect(owner.signOut).toHaveBeenCalledTimes(1);
  });

  it("is not ok when the export could not be read, or the model is not set up, or the athlete has no season", async () => {
    const { fake, owner, ask, keeping } = await setup();
    const store = coachStore(fake.client, "user-a");
    const unread = vi.fn(async () => ({ ok: false as const }));
    expect(await runScheduledWeek({ userId: "user-a", session: owner.deps, store, readExport: unread, env, ask, keeping })).toEqual({ ok: false, status: "failed", code: "export" });
    expect(await runScheduledWeek({ userId: "user-a", session: owner.deps, store, readExport: unread, env: {}, ask, keeping })).toEqual({ ok: false, status: "not_set_up" });
    const empty = coachStore(fakeClient().client, "user-a");
    await empty.saveState({ intake, shared: true });
    const result = await runScheduledWeek({ userId: "user-a", session: owner.deps, store: empty, readExport: unread, env, ask, keeping });
    expect(result).toEqual({ ok: false, status: "stopped", code: "no_roadmap" });
    expect(ask).not.toHaveBeenCalled();
  });

  it("makes the layout from what is stored, and is ok, when the data could not be brought up to date", async () => {
    const { fake, owner, readExport, ask, keeping } = await setup();
    const store = coachStore(fake.client, "user-a");
    const freshen = vi.fn(async () => ({ ok: false as const, code: "key_rejected" }));
    expect(await runScheduledWeek({ userId: "user-a", session: owner.deps, store, readExport, env, ask, keeping, freshen })).toEqual({ ok: true, status: "made" });
    expect(ask).toHaveBeenCalledTimes(1);
    expect(owner.signOut).toHaveBeenCalledTimes(1);
  });

  it("makes the layout once the data is up to date", async () => {
    const { fake, owner, readExport, ask, keeping } = await setup();
    const store = coachStore(fake.client, "user-a");
    const freshen = vi.fn(async () => ({ ok: true as const }));
    expect(await runScheduledWeek({ userId: "user-a", session: owner.deps, store, readExport, env, ask, keeping, freshen })).toEqual({ ok: true, status: "made" });
    expect(freshen).toHaveBeenCalledTimes(1);
  });
});
