import { describe, expect, it, vi } from "vitest";
import { assembleCoachContext } from "./context";
import { storedLedger } from "./coach-store";
import { prepareModelPayload, type ModelInput } from "./outbound";
import { weeklyNotePrompt } from "./weekly-note";
import {
  askCoach, askUntil, CoachProviderError, MAX_IMAGE_BASE64_CHARS, MAX_TASK_CHARS, memoryLedger, type AzureConfig, type CoachCall, type ProviderErrorCode, type Send, type SendResponse,
} from "./provider";

const context = assembleCoachContext({
  today: "2026-11-22",
  limitations: { read: "ok", active: 1 },
  goals: { priorityEvents: 1, seasons: 1, unstructuredNotes: false },
  programs: [{ endsOn: "2027-01-10" }],
  upcoming: [], sessions: [], sessionsWithLoggedWork: new Set(), loggedRows: 0, rowCap: 1000,
  swim: { plans: 1 },
});
const input: ModelInput = {
  today: "2026-11-22", context, memory: [], limitations: [{ label: "deep squat", patterns: ["squat"] }],
  identity: ["Sam Example"],
};

const config: AzureConfig = {
  baseUrl: "https://coach.openai.azure.com/openai/v1", deployment: "gpt-6-2-astra", apiKey: "secret-key-123",
  price: { inputPerMTok: 2.4, outputPerMTok: 12 }, dailyCapUsd: 1, maxOutputTokens: 4000, timeoutMs: 5000,
  reasoningEffort: "xhigh",
};

const ok = (text = '{"ok":true}', usage = { input_tokens: 2000, output_tokens: 500 }): SendResponse => ({
  status: 200, headers: { "x-request-id": "req-1" },
  text: JSON.stringify({ status: "completed", output: [{ content: [{ type: "output_text", text }] }], usage }),
});
const status = (code: number, headers: Record<string, string> = {}, body: unknown = {}): SendResponse =>
  ({ status: code, headers, text: JSON.stringify(body) });

type Seen = { url: string; headers: Record<string, string>; body: Record<string, unknown>; timeoutMs: number };
function fakeSend(...responses: (SendResponse | Error)[]) {
  const seen: Seen[] = [];
  const queue = [...responses];
  const send: Send = async (request) => {
    seen.push({ url: request.url, headers: request.headers, body: JSON.parse(request.body) as Record<string, unknown>, timeoutMs: request.timeoutMs });
    const next = queue.shift() ?? ok();
    if (next instanceof Error) throw next;
    return next;
  };
  return { send, seen };
}

const callWith = (overrides: Partial<CoachCall> = {}): CoachCall =>
  ({ system: "You are the coach.", task: "Review the week.", prepared: prepareModelPayload(input, { granted: true }), day: "2026-11-22", ...overrides });
const failure = async (promise: Promise<unknown>): Promise<CoachProviderError> => {
  try { await promise; } catch (error) { if (error instanceof CoachProviderError) return error; throw error; }
  throw new Error("expected a provider error");
};
const code = async (promise: Promise<unknown>): Promise<ProviderErrorCode> => (await failure(promise)).code;
const noSleep = async () => {};

describe("coach provider", () => {
  it.each([
    ["assessment", "phases"], ["commitment_repair", "repairs"], ["minimum_repair", "repairs"], ["athlete", "strengths"],
    ["strategy", "direction"], ["strategy_page", "prescriptions"], ["programme", "phases"], ["programme_correction", "assessment"], ["overlap_repair", "omit"],
  ] as const)("sends a closed %s schema to Responses without enabling retention", async (format, field) => {
    const { send, seen } = fakeSend(ok());
    await askCoach(config, callWith({ format }), { ledger: memoryLedger(), send });
    expect(seen[0]!.body).toMatchObject({ store: false, text: { format: { type: "json_schema", name: format, strict: true,
      schema: { additionalProperties: false, required: expect.arrayContaining([field]) } } } });
    expect(seen[0]!.body).not.toHaveProperty("background");
  });

  it.each(["strategy", "strategy_page"] as const)("uses one complete grouped check contract in %s without a pagination flag", async (format) => {
    const { send, seen } = fakeSend(ok());
    await askCoach(config, callWith({ format }), { ledger: memoryLedger(), send });
    const { schema } = JSON.parse(JSON.stringify(seen[0]!.body.text)).format;
    expect(schema.properties.prescriptions.items.$ref).toBe("#/$defs/prescription");
    const groups = schema.$defs.prescription.anyOf;
    const firstKeys = new Set<string>();
    const sports = new Set<string>();
    for (const { properties, required } of groups) {
      firstKeys.add(Object.keys(properties)[0]!);
      if (properties.mode) continue;
      const metrics = new Set<string>();
      const leading = new Set<string>();
      const frequencies: (string[] | undefined)[] = [];
      for (const variant of properties.checks.items.anyOf) {
        const fields = (variant.$ref ? schema.$defs[variant.$ref.split("/").at(-1)] : variant).properties;
        leading.add(Object.keys(fields)[0]!);
        if (fields.metric.enum.includes("trainingDays") || fields.metric.enum.includes("sessions")) frequencies.push(fields.coverage?.enum);
        for (const metric of fields.metric.enum) metrics.add(metric);
      }
      expect(leading.size).toBe(properties.checks.items.anyOf.length);
      for (const sport of properties.modality.enum) {
        expect(sports.has(sport)).toBe(false);
        sports.add(sport);
        expect(metrics.has("longestMetres")).toBe(sport === "swim");
        if (sport === "strength") {
          expect(frequencies).toEqual([]);
          expect(required).toContain("frequency");
          expect(properties.frequency.anyOf[0].properties.coverage.enum).toEqual(["fullBody", "unrestricted"]);
          expect(properties.frequency.anyOf[0].properties.metric.enum).toContain("trainingDays");
          expect(properties.frequency.anyOf[1].required).toEqual(["defer"]);
        } else {
          expect(frequencies).toEqual([undefined]);
          expect(metrics.has("trainingDays")).toBe(true);
        }
        expect(metrics.has("longRide")).toBe(sport === "bike");
      }
    }
    expect(firstKeys.size).toBe(groups.length);
    expect(sports.size).toBe(6);
    expect(schema.properties).not.toHaveProperty("more");
    expect(schema.properties).not.toHaveProperty("weeklyDecisions");
    if (format === "strategy") {
      expect(schema.required).toEqual(expect.arrayContaining(["bySport", "prescriptions"]));
      expect(schema.required.indexOf("prescriptions")).toBeLessThan(schema.required.indexOf("recommendation"));
    }
  });

  it.each(["assessment", "strategy", "strategy_page", "commitment_repair", "programme", "programme_correction"] as const)("limits %s rest prescriptions to named movements and sequences", async (format) => {
    const { send, seen } = fakeSend(ok());
    await askCoach(config, callWith({ format }), { ledger: memoryLedger(), send });
    const variants: string[] = [];
    let count = 0;
    JSON.stringify(seen[0]!.body.text, (key, value) => {
      if (key === "properties") {
        count += Object.keys(value).length;
        if (value.restSeconds) {
          expect(value.slug).toEqual({ type: "string" });
          variants.push(...value.metric.enum);
        }
      }
      return value;
    });
    expect(variants).toEqual(["movement", "sequence"]);
    expect(count).toBeLessThanOrEqual(100);
  });

  it("falls back only for an explicit unsupported format, not schema errors or timeouts", async () => {
    const call = callWith({ format: "assessment" });
    const rejection = (code: string) => status(400, {}, { error: { code, param: "text.format" } });
    const supported = fakeSend(rejection("unsupported_parameter"), ok());
    const one = { ...config, maxRetries: 0 };
    await askCoach(one, call, { ledger: memoryLedger(), send: supported.send });
    expect(supported.seen).toHaveLength(2);
    expect(supported.seen[1]!.body).not.toHaveProperty("text");
    expect(supported.seen[1]!.body.input).toEqual(supported.seen[0]!.body.input);
    for (const response of [rejection("invalid_json_schema"), Object.assign(new Error(), { name: "TimeoutError" })]) {
      const { send, seen } = fakeSend(response);
      await expect(askCoach(one, call, { ledger: memoryLedger(), send })).rejects.toBeInstanceOf(CoachProviderError);
      expect(seen).toHaveLength(1);
    }
  });

  it("records bounded operational data for successful and cut-off calls without logging content or identifiers", async () => {
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    try {
      const ledger = memoryLedger();
      const { send, seen } = fakeSend(ok("private response"), status(200, {}, {
        status: "incomplete", incomplete_details: { reason: "max_output_tokens" },
        usage: { input_tokens: 3100, output_tokens: 4000, output_tokens_details: { reasoning_tokens: 3200 } },
      }));
      const call = callWith({ stage: "assessment", task: "private question" });
      await askCoach(config, call, { ledger, send });
      const error = await failure(askCoach(config, { ...call, stage: "correction", correction: "removed_training" }, { ledger, send }));
      expect(error.failure).toBe("output_limit");
      const events = log.mock.calls.map(([line]) => JSON.parse(line));
      expect(events).toMatchObject([
        { outcome: "success", stage: "assessment", httpStatus: 200, inputTokens: 2000, outputTokens: 500, durationMs: expect.any(Number) },
        { outcome: "output_limit", stage: "correction", correction: "removed_training", httpStatus: 200,
          inputTokens: 3100, outputTokens: 4000, reasoningTokens: 3200, attempts: 1, requestBytes: expect.any(Number) },
      ]);
      expect(events[0].costUsd + events[1].costUsd).toBeCloseTo(await ledger.spentUsd(call.day));
      expect(JSON.stringify(events)).not.toMatch(/private|squat|Sam Example|req-1|secret-key|openai.azure|2026-11/);
      expect(seen[1]!.body).not.toHaveProperty("correction");
    } finally { log.mockRestore(); }
  });

  it.each([
    [status(429), "rate_limited", 429],
    [status(400, {}, { error: { code: "context_length_exceeded" } }), "context_limit", 400],
    [status(503, {}, { error: { code: "PRIVATE_CODE" } }), "unavailable", 503],
    [new Error("PRIVATE_CODE"), "connection", null],
    [{ ...ok(), text: "PRIVATE_CODE" }, "malformed", 200],
  ] as const)("reports a safe failure category without inventing usage: %s", async (response, category, httpStatus) => {
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    try {
      const { send } = fakeSend(response);
      const error = await failure(askCoach({ ...config, maxRetries: 0 }, callWith(), { ledger: memoryLedger(), send }));
      expect(error.failure).toBe(category);
      expect(log).toHaveBeenCalledOnce();
      expect(JSON.parse(log.mock.calls[0]![0])).toMatchObject({
        httpStatus, outcome: category, inputTokens: null, outputTokens: null, costUsd: null, estimatedInputTokens: expect.any(Number),
      });
      expect(JSON.stringify(log.mock.calls)).not.toContain("PRIVATE_CODE");
    } finally { log.mockRestore(); }
  });

  it("sends a fully populated weekly note with static definitions in instructions and athlete text only in the payload", async () => {
    const brief = {
      kind: "weekly-note",
      training: { weekly: { layout: {}, progress: {}, effortRatings: {}, program: [{ name: "PRIVATE PROGRAM" }] } },
      garmin: { progress: { swim: {}, bestEfforts: [] } },
      health: { progress: { watchEffort: [], efficiency: [] } },
    };
    const prepared = prepareModelPayload({ ...input, brief }, { granted: true, garmin: true });
    const prompt = weeklyNotePrompt(prepared.payload.brief);
    const { send, seen } = fakeSend(ok());
    await askCoach(config, { ...prompt, prepared, day: input.today }, { send, ledger: memoryLedger() });
    expect(prompt.task).toBe(weeklyNotePrompt(undefined).task);
    expect(prompt.task.length).toBeLessThanOrEqual(MAX_TASK_CHARS);
    const body = seen[0]!.body;
    expect(body["input"]).toBe(`${prompt.task}\n\nAthlete context:\n${prepared.body}`);
    expect(body["input"]).toContain("PRIVATE PROGRAM");
    expect(body["instructions"]).not.toContain("PRIVATE PROGRAM");
    for (const field of ["weekly.layout", "weekly.progress", "watchEffort", "efficiency", "bestEfforts", "weekly.effortRatings", "weekly.program", "progress.swim"]) {
      expect(body["instructions"]).toContain(field);
    }
  });

  it("sends the prepared body with nothing stored and the configured effort, and reports usage and cost", async () => {
    const { send, seen } = fakeSend(ok());
    const call = callWith();
    const result = await askCoach(config, call, { send, ledger: memoryLedger() });
    expect(seen).toHaveLength(1);
    expect(seen[0]!.url).toBe("https://coach.openai.azure.com/openai/v1/responses");
    expect(seen[0]!.headers["api-key"]).toBe("secret-key-123");
    expect(seen[0]!.timeoutMs).toBe(5000);
    expect(seen[0]!.body).toMatchObject({
      model: "gpt-6-2-astra", store: false, max_output_tokens: 4000, instructions: "You are the coach.", reasoning: { effort: "xhigh" },
    });
    expect(seen[0]!.body["input"]).toContain(call.prepared.body);
    expect(result.text).toBe('{"ok":true}');
    expect(result.requestId).toBe("req-1");
    expect(result.costUsd).toBeCloseTo((2000 * 2.4 + 500 * 12) / 1_000_000, 10);
    expect(result.manifest.sha256).toBe(call.prepared.manifest.sha256);
  });

  it("leaves reasoning out of the request when no effort is configured", async () => {
    const { send, seen } = fakeSend(ok());
    const plain: AzureConfig = { ...config };
    delete plain.reasoningEffort;
    await askCoach(plain, callWith(), { send, ledger: memoryLedger() });
    expect(seen[0]!.body).not.toHaveProperty("reasoning");
  });

  it("DC-K4 refuses a payload that was not built by the outbound policy or was edited afterwards", async () => {
    const { send, seen } = fakeSend();
    const built = prepareModelPayload(input, { granted: false });
    const forged = { ...built };
    expect(await code(askCoach(config, callWith({ prepared: forged }), { send, ledger: memoryLedger() }))).toBe("not_prepared");
    const edited = prepareModelPayload(input, { granted: false });
    edited.body = edited.body.replace("2026-11-22", "2026-11-23 sam@example.com");
    expect(await code(askCoach(config, callWith({ prepared: edited }), { send, ledger: memoryLedger() }))).toBe("payload_changed");
    expect(seen).toHaveLength(0);
  });

  it("refuses an endpoint that is not https", async () => {
    const { send, seen } = fakeSend();
    const insecure = { ...config, baseUrl: "http://coach.openai.azure.com/openai/v1" };
    expect(await code(askCoach(insecure, callWith(), { send, ledger: memoryLedger() }))).toBe("insecure_endpoint");
    expect(seen).toHaveLength(0);
  });

  it("scrubs contact details and the athlete's names from the typed question", async () => {
    const { send, seen } = fakeSend(ok());
    await askCoach(config, callWith({ task: "Sam Example here, mail sam@example.com or +358 40 123 4567: can I swim Friday?", identity: ["Sam Example"] }), { send, ledger: memoryLedger() });
    expect(String(seen[0]!.body["input"])).not.toMatch(/Sam Example|sam@example|358/);
    expect(String(seen[0]!.body["input"])).toContain("can I swim Friday?");
  });

  it("refuses a task too long to send whole, rather than cutting off the end of its instructions", async () => {
    const { send, seen } = fakeSend(ok());
    expect(await code(askCoach(config, callWith({ task: `Rules first. ${"x".repeat(MAX_TASK_CHARS)} Rules last.` }), { send, ledger: memoryLedger() }))).toBe("task_too_long");
    expect(seen).toHaveLength(0);
  });

  it("stops before calling when the day's cap would be passed, and counts what each call cost", async () => {
    const { send, seen } = fakeSend(ok(), ok());
    const ledger = memoryLedger();
    const tight = { ...config, dailyCapUsd: 0.055 };
    await askCoach(tight, callWith(), { send, ledger });
    expect(await ledger.spentUsd("2026-11-22")).toBeCloseTo((2000 * 2.4 + 500 * 12) / 1_000_000, 10);
    expect(await code(askCoach(tight, callWith(), { send, ledger }))).toBe("over_budget");
    expect(seen).toHaveLength(1);
    await askCoach(tight, callWith({ day: "2026-11-23" }), { send, ledger });
    expect(seen).toHaveLength(2);
  });

  it("holds a billed call against other requests until persistence", async () => {
    const { send, seen } = fakeSend(ok(), ok());
    const ledger = storedLedger({ spentInMonth: async () => 0 });
    const tight = { ...config, dailyCapUsd: 0.055 };
    await askCoach(tight, callWith(), { send, ledger });
    expect(await code(askCoach(tight, callWith(), { send, ledger }))).toBe("over_budget");
    expect(seen).toHaveLength(1);
    expect(await code(askCoach(tight, callWith(), { send, ledger: storedLedger({ spentInMonth: async () => 0 }) }))).toBe("over_budget");
    ledger.persisted(await ledger.spentUsd(callWith().day));
    await askCoach(tight, callWith(), { send, ledger: memoryLedger() });
    expect(seen).toHaveLength(2);
  });

  it("holds two requests that overlap to the cap together, with the worst case of the one under way in it, and gives the room back when it is done or has failed", async () => {
    // The first call is still waiting for the model when the second starts: a cap that leaves room for one worst case leaves none for two.
    const hold: { release: () => void } = { release: () => undefined };
    const first: Send = () => new Promise<SendResponse>((resolve) => { hold.release = () => resolve(ok()); });
    const worst = (2000 * 2.4 + 4000 * 12) / 1_000_000;
    const tight = { ...config, dailyCapUsd: worst * 1.5 };
    const store = { spentInMonth: async () => 0 };
    const ledger = storedLedger(store);
    const running = askCoach(tight, callWith(), { send: first, ledger });
    await Promise.resolve();
    const second = fakeSend(ok());
    expect(await code(askCoach(tight, callWith(), { send: second.send, ledger: storedLedger(store) }))).toBe("over_budget");
    expect(second.seen).toHaveLength(0);
    hold.release();
    ledger.persisted((await running).costUsd);
    // What was held is given back with the call: a request that comes after it is read against the month, which the store now holds.
    const third = fakeSend(ok());
    ledger.persisted((await askCoach(tight, callWith(), { send: third.send, ledger })).costUsd);
    expect(third.seen).toHaveLength(1);
    // A call that failed gives it back as well.
    const failed = fakeSend(status(400));
    expect(await code(askCoach(tight, callWith(), { send: failed.send, ledger: storedLedger(store) }))).toBe("http");
    const after = fakeSend(ok());
    ledger.persisted((await askCoach(tight, callWith(), { send: after.send, ledger })).costUsd);
    expect(after.seen).toHaveLength(1);
  });

  it("charges transport time and backoff to one deadline across retries and subsequent calls", async () => {
    let now = 0;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    try {
      const ask = askUntil(6000);
      const limits: number[] = [];
      const send: Send = async ({ timeoutMs }) => {
        limits.push(timeoutMs);
        now += 1000;
        if (limits.length === 1) throw new Error("connection dropped");
        return limits.length === 2 ? ok() : status(429, { "retry-after": "4" });
      };
      const deps = { ledger: memoryLedger(), send, sleep: async (ms: number) => { now += ms; } };
      await ask(config, callWith(), deps);
      expect(await code(ask(config, callWith(), deps))).toBe("timeout");
      expect(now).toBe(5000);
      now = 6000;
      expect(await code(ask(config, callWith(), deps))).toBe("timeout");
      expect(limits).toEqual([5000, 3000, 2000]);
    } finally { clock.mockRestore(); }
  });

  it("retries a rate limit and a server error but not a client error", async () => {
    const waits: number[] = [];
    const sleep = async (millis: number) => { waits.push(millis); };
    const { send, seen } = fakeSend(status(429, { "retry-after": "2" }), status(503), ok());
    const result = await askCoach(config, callWith(), { send, sleep, ledger: memoryLedger() });
    expect(result.text).toBe('{"ok":true}');
    expect(seen).toHaveLength(3);
    expect(waits).toEqual([2000, 1000]);

    const bad = fakeSend(status(400, {}, { error: { code: "content_filter" } }), ok());
    const error = await failure(askCoach(config, callWith(), { send: bad.send, sleep: noSleep, ledger: memoryLedger() }));
    expect([error.code, error.status, error.message]).toEqual(["http", 400, "The model returned HTTP 400 (content_filter)."]);
    expect(bad.seen).toHaveLength(1);
  });

  it("gives up after the retries and reports a timeout, without echoing the key or the context", async () => {
    const down = fakeSend(status(500), status(500), status(500));
    const error = await failure(askCoach(config, callWith(), { send: down.send, sleep: noSleep, ledger: memoryLedger() }));
    expect(error.status).toBe(500);
    const slow = fakeSend(new DOMException("slow", "TimeoutError"));
    const late = await failure(askCoach(config, callWith(), { send: slow.send, sleep: noSleep, ledger: memoryLedger() }));
    expect(late.code).toBe("timeout");
    for (const message of [error.message, late.message]) expect(message).not.toMatch(/secret-key|squat|2026-11-22/);
  });

  it("retries a dropped connection and names its code, never the content", async () => {
    const reset = Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" });
    const recovered = fakeSend(reset, ok());
    expect((await askCoach(config, callWith(), { send: recovered.send, sleep: noSleep, ledger: memoryLedger() })).text).toBe('{"ok":true}');
    expect(recovered.seen).toHaveLength(2);
    const gone = fakeSend(reset, reset, reset);
    const error = await failure(askCoach(config, callWith(), { send: gone.send, sleep: noSleep, ledger: memoryLedger() }));
    expect([error.code, error.message]).toEqual(["http", "The model could not be reached (ECONNRESET)."]);
  });

  it("treats an empty or cut-off reply as a failure but still counts its cost", async () => {
    const ledger = memoryLedger();
    const cut: SendResponse = {
      status: 200, headers: {},
      text: JSON.stringify({ status: "incomplete", output: [{ content: [{ type: "output_text", text: "{" }] }], usage: { input_tokens: 100, output_tokens: 4000 } }),
    };
    expect(await code(askCoach(config, callWith(), { send: fakeSend(cut).send, ledger }))).toBe("bad_response");
    expect(await ledger.spentUsd("2026-11-22")).toBeGreaterThan(0.04);
  });
});

describe("coach provider with an image", () => {
  const PNG = "iVBORw0KGgo=";
  const raw = async (call: CoachCall, withConfig: AzureConfig = config) => {
    const bodies: string[] = [];
    const send: Send = async (request) => { bodies.push(request.body); return ok(); };
    await askCoach(withConfig, call, { send, ledger: memoryLedger() });
    return bodies[0]!;
  };

  it("sends a request with no image exactly as it always was: the text as the whole input", async () => {
    const call = callWith();
    expect(await raw(call)).toBe(JSON.stringify({
      model: "gpt-6-2-astra", instructions: "You are the coach.", input: `Review the week.\n\nAthlete context:\n${call.prepared.body}`, store: false, max_output_tokens: 4000, reasoning: { effort: "xhigh" },
    }));
  });

  it("sends the image beside the same text, as a data URL of the type it is, and stores nothing", async () => {
    const call = callWith({ image: { mime: "image/jpeg", base64: PNG } });
    const sent = JSON.parse(await raw(call)) as Record<string, unknown>;
    expect(sent).toMatchObject({ model: "gpt-6-2-astra", instructions: "You are the coach.", store: false, max_output_tokens: 4000, reasoning: { effort: "xhigh" } });
    expect(sent["input"]).toEqual([{
      role: "user",
      content: [{ type: "input_text", text: `Review the week.\n\nAthlete context:\n${call.prepared.body}` }, { type: "input_image", image_url: `data:image/jpeg;base64,${PNG}` }],
    }]);
  });

  it("refuses an image that is not a type it sends, not base64, empty, or longer than it sends, and sends nothing for it", async () => {
    const { send, seen } = fakeSend();
    const ledger = memoryLedger();
    const refused = (image: unknown) => code(askCoach(config, callWith({ image: image as CoachCall["image"] }), { send, ledger }));
    expect(await refused({ mime: "image/gif", base64: PNG })).toBe("bad_image");
    expect(await refused({ mime: "image/png", base64: "data:image/png;base64,AAAAAA" })).toBe("bad_image");
    expect(await refused({ mime: "image/png", base64: "AA=A" })).toBe("bad_image");
    expect(await refused({ mime: "image/png", base64: "AAA" })).toBe("bad_image");
    expect(await refused({ mime: "image/png", base64: "" })).toBe("bad_image");
    expect(await refused({ mime: "image/png", base64: "A".repeat(MAX_IMAGE_BASE64_CHARS + 4) })).toBe("bad_image");
    expect(seen).toHaveLength(0);
    expect(await ledger.spentUsd("2026-11-22")).toBe(0);
    for (const mime of ["image/png", "image/jpeg", "image/webp"] as const) await askCoach(config, callWith({ image: { mime, base64: PNG } }), { send, ledger });
    await askCoach(config, callWith({ image: { mime: "image/png", base64: "A".repeat(MAX_IMAGE_BASE64_CHARS) } }), { send, ledger });
    expect(seen).toHaveLength(4);
  });

  it("counts an image in the worst case the day's cap is held against", async () => {
    const { send, seen } = fakeSend(ok(), ok());
    // The worst case of this call is $0.0485 as text, and an image adds an allowance worth $0.0072 to it.
    const between = { ...config, dailyCapUsd: 0.052 };
    await askCoach(between, callWith(), { send, ledger: memoryLedger() });
    expect(await code(askCoach(between, callWith({ image: { mime: "image/png", base64: PNG } }), { send, ledger: memoryLedger() }))).toBe("over_budget");
    expect(seen).toHaveLength(1);
  });
});
