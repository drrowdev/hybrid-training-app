import { describe, expect, it, vi } from "vitest";
import { reviseRoadmap } from "./accepted-roadmap";
import { coachStore } from "./coach-store";
import { fakeClient } from "./fake-client";
import type { CoachResult } from "./provider";
import { consider, NOT_HELD, readReply, REDRAW_FAILED } from "./reply";
import { hyroxRedraw, intake, moveHyrox, AS_OF, raw, roadmap } from "./reply-fixtures";
import { applyRequest, tellRequest, type ReplyDeps } from "./reply-request";
import { replyStore } from "./reply-store";
import { redrawSeason } from "./season-redraw";
import { ROADMAP_SYSTEM } from "./roadmap-ask";
import type { Ask } from "./week-run";

// Everything passes through to the real working, and a test makes the next call to the season's revision fail.
vi.mock("./accepted-roadmap", async (importOriginal) => {
  const original = await importOriginal<typeof import("./accepted-roadmap")>();
  return { ...original, reviseRoadmap: vi.fn(original.reviseRoadmap) };
});
vi.mock("./season-redraw", async (importOriginal) => {
  const original = await importOriginal<typeof import("./season-redraw")>();
  return { ...original, redrawSeason: vi.fn(original.redrawSeason) };
});
const redrawFailsOnce = () => vi.mocked(redrawSeason).mockImplementationOnce(() => { throw new Error("something nobody planned for"); });
const failsOnce = () => vi.mocked(reviseRoadmap).mockImplementationOnce(() => { throw new Error("the season could not be worked out"); });

const A = "user-a";
const MOVED = "The HYROX is a week later";
const ENV = { COACH_AZURE_BASE_URL: "https://example.openai.azure.com/openai/v1", COACH_AZURE_API_KEY: "secret-key" };
const answer = (text: string, costUsd: number): CoachResult => ({ text, inputTokens: 1, outputTokens: 1, costUsd, requestId: null, manifest: {} as CoachResult["manifest"] });
const asking = (text: string, costUsd = 0.1) => vi.fn<Ask>(async () => answer(text, costUsd));
const reading = JSON.stringify({ changes: moveHyrox, unclear: [] });

async function setup() {
  const fake = fakeClient();
  const store = coachStore(fake.client, A);
  await store.saveState({ intake, roadmap, shared: true });
  const replies = replyStore(fake.client, fake.client, A);
  // Each call is billed as it is asked, the reading first and the season the coach draws second.
  const ask = vi.fn<NonNullable<ReplyDeps["ask"]>>(async (_config, call, providerDeps) => {
    const result = answer(call.system === ROADMAP_SYSTEM ? hyroxRedraw() : reading, call.system === ROADMAP_SYSTEM ? 0.1 : 0.02);
    await providerDeps.ledger.addUsd(call.day, result.costUsd);
    return result;
  });
  const deps: ReplyDeps = { store, replies, readExport: async () => ({ ok: true as const, payload: raw }), env: ENV, day: (ymd) => `d:${ymd.slice(5)}`, ask };
  return { ...fake, store, deps };
}

describe("a season that cannot be worked out from the coach's redraw", () => {
  it("is a reading blocked as the season could not be redrawn, with nothing to apply, and not an error", async () => {
    const drawn = await readReply({ raw, state: { intake, roadmap, shared: true }, said: MOVED, answering: null, ask: asking(reading, 0.01), askRedraw: asking(hyroxRedraw()) });
    if (drawn.status !== "read" || !drawn.redraw) throw new Error("not drawn");
    failsOnce();
    expect(consider({ raw, intake, roadmap, tells: moveHyrox, today: AS_OF, redraw: drawn.redraw })).toMatchObject({ effect: "blocked", blocked: REDRAW_FAILED, revised: null, ahead: [], digest: null });
  });

  it("says a week too large when a check of the weeks refused the season, and that it could not be redrawn when what was refused was not a check", async () => {
    const drawn = await readReply({ raw, state: { intake, roadmap, shared: true }, said: MOVED, answering: null, ask: asking(reading, 0.01), askRedraw: asking(hyroxRedraw()) });
    if (drawn.status !== "read" || !drawn.redraw) throw new Error("not drawn");
    vi.mocked(reviseRoadmap).mockImplementationOnce(() => ({ committed: false, reason: "failed", detail: ["progression/acute: week 2027-02-01 is 1.6 times the mean."] }));
    expect(consider({ raw, intake, roadmap, tells: moveHyrox, today: AS_OF, redraw: drawn.redraw })).toMatchObject({ effect: "blocked", blocked: NOT_HELD });
    vi.mocked(reviseRoadmap).mockImplementationOnce(() => ({ committed: false, reason: "failed", detail: ["a phase ends before it starts"] }));
    expect(consider({ raw, intake, roadmap, tells: moveHyrox, today: AS_OF, redraw: drawn.redraw })).toMatchObject({ effect: "blocked", blocked: REDRAW_FAILED });
  });

  it("is read as blocked, with the first call counted, when drawing the season again fails in a way nobody planned for", async () => {
    redrawFailsOnce();
    const outcome = await readReply({ raw, state: { intake, roadmap, shared: true }, said: MOVED, answering: null, ask: asking(reading, 0.01), askRedraw: asking(hyroxRedraw(), 0.1) });
    expect(outcome).toMatchObject({ status: "read", costUsd: 0.01, considered: { effect: "blocked", blocked: REDRAW_FAILED } });
  });

  it("is read, and both calls are counted, when working out what the coach drew fails", async () => {
    failsOnce();
    const outcome = await readReply({ raw, state: { intake, roadmap, shared: true }, said: MOVED, answering: null, ask: asking(reading, 0.01), askRedraw: asking(hyroxRedraw(), 0.1) });
    expect(outcome).toMatchObject({ status: "read", considered: { effect: "blocked", blocked: REDRAW_FAILED } });
    expect(outcome.status === "read" && outcome.costUsd).toBeCloseTo(0.11, 5);
    expect(outcome.status === "read" && outcome.redraw).toBeUndefined();
  });

  it("is kept as a change that cannot be applied, with what both calls cost, and is not a failure of the request", async () => {
    const { deps, tables } = await setup();
    failsOnce();
    const result = await tellRequest(deps, { text: MOVED });
    expect(result).toEqual({ status: 200, body: { kind: "previewed", proposalId: tables["coach_proposals"]![0]!["id"] } });
    expect((tables["coach_proposals"]![0]!["items"] as { preview: unknown; redraw?: unknown }[])[0]).toMatchObject({ preview: { title: "Can't apply yet", blocked: REDRAW_FAILED } });
    expect(tables["coach_memory"]!.filter((row) => row["kind"] === "action").map((row) => row["data"])).toEqual([{ costUsd: 0.12, for: "reply" }]);
  });

  it("is blocked when it is applied, and not an error, and keeps nothing", async () => {
    const { deps, tables } = await setup();
    const { proposalId } = (await tellRequest(deps, { text: MOVED })).body as unknown as { proposalId: string };
    const before = JSON.stringify(tables["coach_state"]);
    failsOnce();
    expect(await applyRequest(deps, { proposalId })).toEqual({ status: 200, body: { kind: "blocked", reason: REDRAW_FAILED } });
    expect(JSON.stringify(tables["coach_state"])).toBe(before);
    expect(tables["coach_proposals"]![0]!["status"]).toBe("pending");
  });
});
