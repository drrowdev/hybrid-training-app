import { describe, expect, it, vi } from "vitest";
import { coachStore } from "./coach-store";
import { fakeClient } from "./fake-client";
import { CoachProviderError, type CoachResult } from "./provider";
import { ownerDeps } from "./owner-fixtures";
import { intake, raw, roadmap } from "./reply-fixtures";
import { replyStore } from "./reply-store";
import { ROADMAP_SYSTEM } from "./roadmap-ask";
import { runScheduledNote, type ScheduledNoteDeps } from "./scheduled-note";
import { syntheticExport } from "./synthetic-athlete";

const env = { COACH_AZURE_BASE_URL: "https://example.openai.azure.com/openai/v1", COACH_AZURE_API_KEY: "secret-key" };
const NOTE = JSON.stringify({ summary: "You did what the weeks had in them.", questions: [], suggestion: null });
const answered = (text = NOTE): CoachResult => ({ text, inputTokens: 1, outputTokens: 1, costUsd: 0.3, requestId: null, manifest: {} as CoachResult["manifest"] });

async function setup(over: { shared?: boolean; export?: Record<string, unknown> } = {}) {
  const fake = fakeClient();
  const store = coachStore(fake.client, "user-a");
  await store.saveState({ intake, roadmap, shared: over.shared ?? true });
  const owner = ownerDeps();
  const payload = over.export ?? syntheticExport({ asOf: "2027-01-24" });
  const readExport = vi.fn<ScheduledNoteDeps["readExport"]>(async () => ({ ok: true as const, payload }));
  const ask = vi.fn(async () => answered());
  const run = () => runScheduledNote({ userId: "user-a", session: owner.deps, store, readExport, env, ask });
  return { fake, owner, readExport, ask, run };
}

describe("writing the week's note on a schedule", () => {
  it("does not signal a cron error for a concluded season", async () => {
    const { run } = await setup({ export: syntheticExport({ asOf: "2027-06-07" }) });
    expect(await run()).toMatchObject({ ok: true });
  });
  it("reads the athlete's export with the client made for them, writes the note and ends the session", async () => {
    const { run, owner, readExport, ask, fake } = await setup();
    expect(await run()).toEqual({ ok: true, status: "written" });
    expect(readExport).toHaveBeenCalledWith(expect.objectContaining({ client: owner.client }));
    expect(ask).toHaveBeenCalledTimes(1);
    expect(fake.tables["coach_runs"]).toMatchObject([{ user_id: "user-a", for_day: "2027-01-24", status: "done" }]);
    expect(owner.signOut).toHaveBeenCalledTimes(1);
  });

  it("finds a day's note done when the athlete has written it themselves, and asks nothing", async () => {
    const { run, ask } = await setup();
    await run();
    ask.mockClear();
    expect(await run()).toEqual({ ok: true, status: "already" });
    expect(ask).not.toHaveBeenCalled();
  });

  it("asks nothing before a week of the plan is over", async () => {
    const { run, ask, fake, owner } = await setup({ export: raw });
    expect(await run()).toEqual({ ok: true, status: "nothing_new" });
    expect(ask).not.toHaveBeenCalled();
    expect(fake.tables["coach_runs"]).toHaveLength(0);
    expect(owner.signOut).toHaveBeenCalledTimes(1);
  });

  it("reads and asks nothing until the athlete has chosen to share, and that is not a failure", async () => {
    const { run, readExport, ask, owner } = await setup({ shared: false });
    expect(await run()).toEqual({ ok: true, status: "stopped", code: "not_shared" });
    expect(readExport).not.toHaveBeenCalled();
    expect(ask).not.toHaveBeenCalled();
    expect(owner.signOut).toHaveBeenCalledTimes(1);
  });

  it("is not ok, and says why, when no session could be made, and reads and asks nothing", async () => {
    const { fake, readExport, ask } = await setup();
    const refused = ownerDeps({}, { detail: "otp_expired" });
    const store = coachStore(fake.client, "user-a");
    expect(await runScheduledNote({ userId: "user-a", session: refused.deps, store, readExport, env, ask })).toEqual({ ok: false, status: "no_session", code: "no_session", detail: "otp_expired" });
    expect(readExport).not.toHaveBeenCalled();
    expect(ask).not.toHaveBeenCalled();
  });

  it("says when the session could not be ended, and still gives what happened", async () => {
    const { fake, readExport, ask } = await setup();
    const stuck = ownerDeps({ signOut: async () => ({ error: { code: "session_not_found" } }) });
    const store = coachStore(fake.client, "user-a");
    expect(await runScheduledNote({ userId: "user-a", session: stuck.deps, store, readExport, env, ask })).toEqual({ ok: false, status: "written", sessionEnded: false });
  });

  it("is not ok when the model's call fails, names its code, and ends the session", async () => {
    const { fake, owner, readExport } = await setup();
    const ask = vi.fn(async () => { throw new CoachProviderError("over_budget", "The daily spend cap would be exceeded."); });
    const store = coachStore(fake.client, "user-a");
    expect(await runScheduledNote({ userId: "user-a", session: owner.deps, store, readExport, env, ask })).toEqual({ ok: false, status: "failed", code: "over_budget" });
    expect(owner.signOut).toHaveBeenCalledTimes(1);
  });

  it("ends the session when the run throws, and reports it without what threw", async () => {
    const { fake, owner, ask } = await setup();
    const readExport = vi.fn(async () => { throw new Error("SECRET DETAIL"); });
    const store = coachStore(fake.client, "user-a");
    const result = await runScheduledNote({ userId: "user-a", session: owner.deps, store, readExport, env, ask });
    expect(result).toEqual({ ok: false, status: "failed", code: "error" });
    expect(owner.signOut).toHaveBeenCalledTimes(1);
  });

  it("is not ok when the export could not be read, or the model is not set up", async () => {
    const { fake, owner, ask } = await setup();
    const store = coachStore(fake.client, "user-a");
    const unread = vi.fn(async () => ({ ok: false as const }));
    expect(await runScheduledNote({ userId: "user-a", session: owner.deps, store, readExport: unread, env, ask })).toEqual({ ok: false, status: "failed", code: "export" });
    expect(await runScheduledNote({ userId: "user-a", session: owner.deps, store, readExport: unread, env: {}, ask })).toEqual({ ok: false, status: "not_set_up" });
    expect(ask).not.toHaveBeenCalled();
  });

  it("keeps a change the coach proposes where the session says, and reports what came of it", async () => {
    const { fake, owner, readExport } = await setup();
    const store = coachStore(fake.client, "user-a");
    const proposing = vi.fn(async () => ({ replies: replyStore(fake.client, fake.client, "user-a"), day: (ymd: string) => ymd }));
    const note = JSON.stringify({ summary: "S.", questions: [], suggestion: null, change: "Ease it." });
    const ask = vi.fn(async (_config: unknown, call: { system: string }) => answered(call.system === ROADMAP_SYSTEM ? JSON.stringify({ id: "c", phases: [], tradeoffs: [] }) : note));
    expect(await runScheduledNote({ userId: "user-a", session: owner.deps, store, readExport, env, ask, proposing })).toEqual({ ok: true, status: "written", proposal: "none" });
    expect(proposing).toHaveBeenCalledWith(expect.objectContaining({ client: owner.client }));
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it("is not ok, and still ends the session, when the place to keep a proposal cannot be made", async () => {
    const { fake, owner, readExport, ask } = await setup();
    const store = coachStore(fake.client, "user-a");
    const proposing = vi.fn(async () => { throw new Error("no profile"); });
    expect(await runScheduledNote({ userId: "user-a", session: owner.deps, store, readExport, env, ask, proposing })).toEqual({ ok: false, status: "failed", code: "error" });
    expect(owner.signOut).toHaveBeenCalledTimes(1);
  });

  it("is not ok, and says why, when the data could not be brought up to date, and writes nothing", async () => {
    const { fake, owner, readExport, ask } = await setup();
    const store = coachStore(fake.client, "user-a");
    const freshen = vi.fn(async () => ({ ok: false as const, code: "key_rejected" }));
    expect(await runScheduledNote({ userId: "user-a", session: owner.deps, store, readExport, env, ask, freshen })).toEqual({ ok: false, status: "stopped", code: "data_not_fresh", detail: "key_rejected" });
    expect(readExport).toHaveBeenCalledTimes(1);
    expect(ask).not.toHaveBeenCalled();
    expect(fake.tables["coach_runs"] ?? []).toHaveLength(0);
    expect(owner.signOut).toHaveBeenCalledTimes(1);
  });

  it("writes the note once the data is up to date", async () => {
    const { fake, owner, readExport, ask } = await setup();
    const store = coachStore(fake.client, "user-a");
    const freshen = vi.fn(async () => ({ ok: true as const }));
    expect(await runScheduledNote({ userId: "user-a", session: owner.deps, store, readExport, env, ask, freshen })).toEqual({ ok: true, status: "written" });
    expect(freshen).toHaveBeenCalledTimes(1);
  });

  it("is not ok when the run stops for any other reason, and says which", async () => {
    const { fake, owner, readExport, ask } = await setup();
    const empty = coachStore(fakeClient().client, "user-a");
    await empty.saveState({ intake, shared: true });
    const result = await runScheduledNote({ userId: "user-a", session: owner.deps, store: empty, readExport, env, ask });
    expect(result).toMatchObject({ ok: false, status: "stopped" });
    expect(result.code).not.toBe("not_shared");
    expect(ask).not.toHaveBeenCalled();
    expect(fake.tables["coach_runs"]).toHaveLength(0);
  });
});
