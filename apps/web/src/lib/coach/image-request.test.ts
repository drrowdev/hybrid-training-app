import { afterEach, describe, expect, it, vi } from "vitest";
import { coachStore } from "./coach-store";
import { fakeClient } from "./fake-client";
import { MAX_IMAGE_BYTES } from "./image-read";
import { imageRequest, type ImageDeps } from "./image-request";
import { CoachProviderError, askCoach, type CoachResult } from "./provider";
import { intake, roadmap } from "./reply-fixtures";
import { replyStore } from "./reply-store";

const A = "user-a";
const ENV = { COACH_AZURE_BASE_URL: "https://example.openai.azure.com/openai/v1", COACH_AZURE_API_KEY: "secret-key" };
const LIST = "Back squat 3x5 at 100 kg\nLying leg curl 3x12 at 40 kg";
const answer = (text: string, costUsd = 0.02): CoachResult => ({ text, inputTokens: 1, outputTokens: 1, costUsd, requestId: null, manifest: {} as CoachResult["manifest"] });
const png = (extra = 8) => Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array<number>(extra).fill(7)]);
const upload = (bytes: Uint8Array = png()) => ({ bytes });

async function setup(options: { shared?: boolean; hasState?: boolean } = {}) {
  const fake = fakeClient();
  const store = coachStore(fake.client, A);
  if (options.hasState !== false) await store.saveState({ intake, roadmap, shared: options.shared ?? true });
  const replies = replyStore(fake.client, fake.client, A);
  const keepCost = vi.fn(replies.keepCost);
  const ask = vi.fn<NonNullable<ImageDeps["ask"]>>(async () => answer(LIST));
  const deps: ImageDeps = { store, replies: { keepCost }, env: ENV, ask };
  return { ...fake, store, keepCost, ask, deps };
}

const kept = (tables: Record<string, Record<string, unknown>[]>) => tables["coach_memory"]!.map((row) => row["data"]);

afterEach(() => vi.restoreAllMocks());

describe("reading an image the athlete attached", () => {
  it("gives back the text the model read and keeps nothing of it: only what the call cost, against the month", async () => {
    const { deps, tables, ask } = await setup();
    const result = await imageRequest(deps, upload());
    expect(result).toEqual({ status: 200, body: { kind: "read", text: LIST } });
    expect(ask).toHaveBeenCalledTimes(1);
    const [config, call, providerDeps] = ask.mock.calls[0]!;
    expect(config).toMatchObject({ deployment: "gpt-6-2-sol", reasoningEffort: "low", maxOutputTokens: 2500, timeoutMs: 50_000, maxRetries: 1 });
    expect(call.image).toMatchObject({ mime: "image/png" });
    expect(kept(tables)).toEqual([{ costUsd: 0.02, for: "reply" }]);
    expect(tables["coach_runs"]).toHaveLength(0);
    expect(tables["coach_proposals"]).toHaveLength(0);
    expect(JSON.stringify(tables)).not.toContain("Back squat");
    // The spend the provider holds a call against is the month's, with this reading in it once it is kept.
    expect(await providerDeps.ledger.spentUsd("2026-12-15")).toBe(0.02);
  });

  it("says there is no coach, and does not ask, when the athlete has none", async () => {
    const { deps, ask, keepCost } = await setup({ hasState: false });
    expect(await imageRequest(deps, upload())).toEqual({ status: 404, body: { kind: "no_coach" } });
    expect(ask).not.toHaveBeenCalled();
    expect(keepCost).not.toHaveBeenCalled();
  });

  it("asks the model only when the athlete has chosen to share, and for nothing else the same way", async () => {
    const stopped = await setup({ shared: false });
    expect(await imageRequest(stopped.deps, upload())).toEqual({ status: 200, body: { kind: "stopped", reason: "not_shared" } });
    expect(stopped.ask).not.toHaveBeenCalled();
    expect(stopped.keepCost).not.toHaveBeenCalled();
    const sharing = await setup({ shared: true });
    expect((await imageRequest(sharing.deps, upload())).body.kind).toBe("read");
    expect(sharing.ask).toHaveBeenCalledTimes(1);
  });

  it("says the coach is not set up when the model is not configured, before asking", async () => {
    const { deps, ask } = await setup();
    expect(await imageRequest({ ...deps, env: {} }, upload())).toEqual({ status: 503, body: { kind: "not_set_up" } });
    expect(ask).not.toHaveBeenCalled();
  });

  it("refuses what is not a PNG, a JPEG or a WebP by its bytes, and no file at all, before the model or the coach is asked about", async () => {
    const { deps, ask, store } = await setup({ hasState: false });
    const state = vi.spyOn(store, "state");
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await imageRequest(deps, null)).toEqual({ status: 400, body: { kind: "invalid" } });
    expect(await imageRequest(deps, upload(new Uint8Array()))).toEqual({ status: 400, body: { kind: "invalid" } });
    expect(await imageRequest(deps, upload(Uint8Array.from(Buffer.from("Back squat 3x5 at 100 kg"))))).toEqual({ status: 400, body: { kind: "invalid" } });
    // The one input that differs from an image taken is its first byte.
    expect(await imageRequest(deps, upload(Uint8Array.from([0x88, ...png().slice(1)])))).toEqual({ status: 400, body: { kind: "invalid" } });
    expect((await imageRequest(deps, upload(png()))).status).toBe(404);
    expect(ask).not.toHaveBeenCalled();
    expect(state).toHaveBeenCalledTimes(1);
    // The log says what kind of refusal and how many bytes, and nothing of what was sent.
    const lines = log.mock.calls.map((call) => JSON.parse(String(call[0])) as Record<string, unknown>);
    expect(lines).toEqual([
      { event: "coach_image_refused", kind: "invalid", bytes: 0 }, { event: "coach_image_refused", kind: "invalid", bytes: 0 },
      { event: "coach_image_refused", kind: "invalid", bytes: 24 }, { event: "coach_image_refused", kind: "invalid", bytes: 16 },
    ]);
  });

  it("takes an image of the most it allows and refuses one a byte over, as too large", async () => {
    const { deps, ask } = await setup();
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const sized = (size: number) => Uint8Array.from({ length: size }, (_, index) => (index < 8 ? png()[index]! : 1));
    expect((await imageRequest(deps, upload(sized(MAX_IMAGE_BYTES)))).body.kind).toBe("read");
    expect(await imageRequest(deps, upload(sized(MAX_IMAGE_BYTES + 1)))).toEqual({ status: 413, body: { kind: "too_large" } });
    expect(ask).toHaveBeenCalledTimes(1);
    expect(log.mock.calls.map((call) => JSON.parse(String(call[0])))).toEqual([{ event: "coach_image_refused", kind: "too_large", bytes: MAX_IMAGE_BYTES + 1 }]);
    // The limit is about three and a half megabytes: a screenshot of three is taken and a photo of four is not.
    expect((await imageRequest(deps, upload(sized(3_000_000)))).body.kind).toBe("read");
    expect((await imageRequest(deps, upload(sized(4 * 1024 * 1024)))).status).toBe(413);
  });

  it("says there is no training in the image, and that it is more than a message takes, and neither is cut or changed to a reading", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const empty = await setup();
    empty.ask.mockResolvedValue(answer("NOTHING", 0.01));
    expect(await imageRequest(empty.deps, upload())).toEqual({ status: 200, body: { kind: "nothing" } });
    const long = await setup();
    long.ask.mockResolvedValue(answer("x".repeat(2001), 0.03));
    expect(await imageRequest(long.deps, upload())).toEqual({ status: 200, body: { kind: "too_long" } });
    // The log has the kind and the size, and not a word of what was read.
    expect(log.mock.calls.map((call) => JSON.parse(String(call[0])))).toEqual([{ event: "coach_image_refused", kind: "nothing", bytes: 16 }, { event: "coach_image_refused", kind: "too_long", bytes: 16 }]);
  });

  it("sends the largest image it takes to the model whole, as one request that stores nothing, and keeps what the provider billed", async () => {
    const { deps, tables } = await setup();
    const sent: Record<string, unknown>[] = [];
    deps.ask = (config, call, providerDeps) => askCoach(config, call, {
      ...providerDeps,
      send: async (request) => {
        sent.push(JSON.parse(request.body) as Record<string, unknown>);
        return { status: 200, headers: {}, text: JSON.stringify({ status: "completed", output: [{ content: [{ type: "output_text", text: LIST }] }], usage: { input_tokens: 3000, output_tokens: 100 } }) };
      },
    });
    const largest = Uint8Array.from({ length: MAX_IMAGE_BYTES }, (_, index) => (index < 8 ? png()[index]! : 1));
    expect(await imageRequest(deps, upload(largest))).toEqual({ status: 200, body: { kind: "read", text: LIST } });
    expect(sent).toHaveLength(1);
    const part = (sent[0]!["input"] as { content: { type: string; image_url?: string }[] }[])[0]!.content[1]!;
    expect(part.image_url).toBe(`data:image/png;base64,${Buffer.from(largest).toString("base64")}`);
    expect(sent[0]).toMatchObject({ store: false, max_output_tokens: 2500, reasoning: { effort: "low" } });
    expect(kept(tables)).toEqual([{ costUsd: (3000 * 2.4 + 100 * 12) / 1_000_000, for: "reply" }]);
  });

  it("keeps what the call cost whichever way it came out", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const outcomes: [string, (billing: Parameters<NonNullable<ImageDeps["ask"]>>[2]) => Promise<CoachResult>, string, number][] = [
      ["read", async () => answer(LIST, 0.02), "read", 0.02],
      ["no training", async () => answer("NOTHING", 0.011), "nothing", 0.011],
      ["too long", async () => answer("y".repeat(2500), 0.033), "too_long", 0.033],
      // The provider bills a reply it then refuses, and throws: what was billed is what is kept.
      ["an empty reply", async (billing) => { await billing.ledger.addUsd("2026-12-01", 0.015); throw new CoachProviderError("bad_response", "empty"); }, "failed", 0.015],
      ["an unexpected error after billing", async (billing) => { await billing.ledger.addUsd("2026-12-01", 0.012); throw new Error("boom"); }, "failed", 0.012],
    ];
    for (const [label, reply, kind, cost] of outcomes) {
      const { deps, ask, keepCost } = await setup();
      ask.mockImplementation(async (_config, _call, providerDeps) => reply(providerDeps));
      expect((await imageRequest(deps, upload())).body.kind, label).toBe(kind);
      expect(keepCost.mock.calls, label).toEqual([[cost]]);
    }
  });

  it("keeps the larger of what was billed and what came back, and nothing when nothing was billed", async () => {
    const billedMore = await setup();
    billedMore.ask.mockImplementation(async (_config, _call, providerDeps) => { await providerDeps.ledger.addUsd("2026-12-01", 0.05); return answer(LIST, 0.02); });
    await imageRequest(billedMore.deps, upload());
    expect(billedMore.keepCost.mock.calls).toEqual([[0.05]]);
    const reported = await setup();
    reported.ask.mockResolvedValue(answer(LIST, 0.03));
    await imageRequest(reported.deps, upload());
    expect(reported.keepCost.mock.calls).toEqual([[0.03]]);
    const refused = await setup();
    refused.ask.mockRejectedValue(new CoachProviderError("over_budget", "cap"));
    expect(await imageRequest(refused.deps, upload())).toEqual({ status: 200, body: { kind: "failed", code: "over_budget" } });
    expect(refused.keepCost).not.toHaveBeenCalled();
  });

  it("says why it failed with the provider's code, and a cost it could not keep does not lose the reading", async () => {
    const slow = await setup();
    slow.ask.mockRejectedValue(new CoachProviderError("timeout", "slow"));
    expect(await imageRequest(slow.deps, upload())).toEqual({ status: 200, body: { kind: "failed", code: "timeout" } });
    const broken = await setup();
    broken.keepCost.mockRejectedValue(new Error("db down"));
    expect(await imageRequest(broken.deps, upload())).toEqual({ status: 200, body: { kind: "read", text: LIST } });
  });

  it("counts the spend against the day in the athlete's own timezone, and the UTC day without one or when it cannot be read", async () => {
    const dayOfCall = async (extra: Partial<ImageDeps>) => {
      const { deps, ask } = await setup();
      await imageRequest({ ...deps, now: new Date("2026-12-31T23:30:00Z"), ...extra }, upload());
      return ask.mock.calls[0]![1].day;
    };
    expect(await dayOfCall({ timezone: "Europe/Helsinki" })).toBe("2027-01-01");
    expect(await dayOfCall({})).toBe("2026-12-31");
    expect(await dayOfCall({ timezone: "Nowhere/Land" })).toBe("2026-12-31");
  });
});
