import { describe, expect, it, vi } from "vitest";
import { example, walkthrough } from "../../../../coach/src/sample";
import { liveConsult, liveRecord } from "./head-coach-live";
import type { Send } from "./provider";

function fixture() {
  const record = liveRecord(example, "synthetic");
  const env = { HEAD_COACH_AZURE_ENABLED: "1", COACH_MONTHLY_CAP_USD: "2",
    COACH_AZURE_API_KEY: "unused-test-only", COACH_AZURE_BASE_URL: "https://hta-coach-eu.openai.azure.com/openai/v1" };
  const send = vi.fn<Send>(async () => ({
    status: 200, headers: {}, text: JSON.stringify({
      status: "completed", usage: { input_tokens: 1000, output_tokens: 500 },
      output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ message: "Review", followUp: null }) }] }],
    }),
  }));
  const keepCost = vi.fn<(amount: number) => Promise<void>>(async () => {});
  const deps = { record, env, send, identity: ["Synthetic Name"], deadline: Date.now() + 30000,
    intake: { restrictions: { provenance: "reported", none: true, reportedOn: "2027-01-31" } },
    store: { spentInMonth: async () => 0 }, replies: { keepCost } };
  const body = { revision: record.revision, state: walkthrough(), action: "discuss", mode: "manual",
    question: "Synthetic Name, example@example.com asks about the ride." };
  return { deps, body, keepCost, send };
}

describe("live Head Coach provider boundary", () => {
  it("sends server training only, scrubs identity and records the cost once", async () => {
    const { deps, body, send, keepCost } = fixture();
    expect(await liveConsult(deps, body)).toMatchObject({ reply: { proposal: null } });
    expect(send).toHaveBeenCalledTimes(1);
    const request = JSON.parse(send.mock.calls[0]![0].body);
    expect(request).toMatchObject({ store: false, model: "gpt-6-2-sol" });
    expect(request.input).toContain("Spring 10 km");
    expect(request.input).not.toContain("confirm_limitations");
    expect(request.input).not.toMatch(/Synthetic Name|example@example\.com|unused-test-only/);
    expect(keepCost).toHaveBeenCalledTimes(1);
    expect(keepCost.mock.calls[0]![0]).toBeCloseTo(0.0084);
  });
  it("does not send a client-supplied record, stale revision, disabled integration or over-budget request", async () => {
    const { deps, body, send } = fixture();
    await expect(liveConsult(deps, { ...body, athlete: example })).rejects.toThrow();
    expect(await liveConsult(deps, { ...body, revision: "x".repeat(64) })).toEqual({ stale: true });
    expect(await liveConsult({ ...deps, env: {} }, body)).toEqual({ disabled: true });
    await expect(liveConsult({ ...deps, store: { spentInMonth: async () => 2 } }, body)).rejects.toMatchObject({ code: "over_budget" });
    expect(send).not.toHaveBeenCalled();
  });
  it("still accounts for a billed response that cannot be used", async () => {
    const { deps, body, send, keepCost } = fixture();
    send.mockResolvedValueOnce({ status: 200, headers: {}, text: JSON.stringify({
      status: "incomplete", usage: { input_tokens: 100, output_tokens: 200 },
    }) });
    await expect(liveConsult(deps, body)).rejects.toMatchObject({ code: "bad_response" });
    expect(keepCost).toHaveBeenCalledTimes(1);
  });
});
