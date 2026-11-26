import { describe, expect, it, vi } from "vitest";
import type { CoachRunView, CoachState } from "./coach-state";
import { coachStore, type CoachStore } from "./coach-store";
import { fakeClient } from "./fake-client";
import { intake, raw, roadmap } from "./reply-fixtures";
import { describeOutcome, writeNoteRequest } from "./write-note-request";

const env = { COACH_AZURE_BASE_URL: "https://example.openai.azure.com/openai/v1", COACH_AZURE_API_KEY: "secret-key" };
const state = (over: Partial<CoachState> = {}): CoachState => ({ intake: {}, roadmap: null, shared: true, ...over });
const storeOf = (kept: CoachState | null) => ({ state: vi.fn(async () => kept) }) as unknown as CoachStore;

describe("writing a note on request", () => {
  it("says there is no coach, and reads and asks nothing, when the athlete has none", async () => {
    const readExport = vi.fn();
    const ask = vi.fn();
    expect(await writeNoteRequest({ store: storeOf(null), readExport, env, ask })).toEqual({ status: 404, body: { kind: "no_coach" } });
    expect(readExport).not.toHaveBeenCalled();
    expect(ask).not.toHaveBeenCalled();
  });

  it("reads and asks nothing until the athlete has chosen to share", async () => {
    const readExport = vi.fn();
    const ask = vi.fn();
    expect(await writeNoteRequest({ store: storeOf(state({ shared: false })), readExport, env, ask })).toEqual({ status: 200, body: { kind: "stopped", reason: "not_shared" } });
    expect(readExport).not.toHaveBeenCalled();
    expect(ask).not.toHaveBeenCalled();
  });

  it("says the model is not set up before it reads anything, and names no variable or value", async () => {
    const readExport = vi.fn();
    const result = await writeNoteRequest({ store: storeOf(state()), readExport, env: { COACH_AZURE_API_KEY: "secret-key" } });
    expect(result).toEqual({ status: 503, body: { kind: "not_set_up" } });
    expect(JSON.stringify(result)).not.toMatch(/COACH_|secret-key/);
    expect(readExport).not.toHaveBeenCalled();
  });

  it("says the export could not be read, and asks nothing", async () => {
    const ask = vi.fn();
    const result = await writeNoteRequest({ store: storeOf(state()), readExport: async () => ({ ok: false }), env, ask });
    expect(result).toEqual({ status: 503, body: { kind: "failed", code: "export" } });
    expect(ask).not.toHaveBeenCalled();
  });

  it("says which day a note can be written when no week of the plan is over, asks nothing and keeps nothing", async () => {
    const fake = fakeClient();
    const store = coachStore(fake.client, "user-a");
    await store.saveState({ intake, roadmap, shared: true });
    const ask = vi.fn();
    const deps = { store, readExport: async () => ({ ok: true as const, payload: raw }), env, ask, weekday: (ymd: string) => `day ${ymd}` };
    // The plan starts on Monday the 18th and the export is of Sunday the 17th: its first week is over on the 24th.
    expect(await writeNoteRequest(deps)).toEqual({ status: 200, body: { kind: "nothing_new", readyOn: "day 2027-01-24" } });
    expect(ask).not.toHaveBeenCalled();
    expect(fake.tables["coach_runs"] ?? []).toHaveLength(0);
    // Without a way to say the day, it says only that there is nothing new.
    expect(await writeNoteRequest({ ...deps, weekday: undefined })).toEqual({ status: 200, body: { kind: "nothing_new" } });
  });
});

describe("what the browser is told of a run", () => {
  const view: CoachRunView = { id: "r1", forDay: "2027-01-26", status: "done", note: null, costUsd: 0.05, error: null, createdAt: "2027-01-26T18:00:00Z" };
  const note = { asOf: "2027-01-26", roadmap: { from: "a", to: "b" }, lived: [], ahead: [], summary: "PRIVATE SUMMARY", questions: ["PRIVATE QUESTION"], suggestion: null, numbersNotGiven: [] };

  it("is what happened and, for a failure, its code", () => {
    expect(describeOutcome({ kind: "already", run: view })).toEqual({ kind: "already", status: "done" });
    expect(describeOutcome({ kind: "already", run: { ...view, status: "running" } })).toEqual({ kind: "already", status: "running" });
    expect(describeOutcome({ kind: "nothing_new" })).toEqual({ kind: "nothing_new" });
    expect(describeOutcome({ kind: "stopped", reason: "carry_forward", detail: ["a detail"] })).toEqual({ kind: "stopped", reason: "carry_forward" });
    expect(describeOutcome({ kind: "failed", code: "over_budget", costUsd: 0 })).toEqual({ kind: "failed", code: "over_budget" });
  });

  it("is never the note, which is read from where it is kept", () => {
    const body = describeOutcome({ kind: "written", note, costUsd: 0.05 });
    expect(body).toEqual({ kind: "written" });
    expect(JSON.stringify(body)).not.toContain("PRIVATE");
  });
});
