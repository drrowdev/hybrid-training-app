import { createHash } from "node:crypto";
import https from "node:https";
import { isPrepared, scrubText, type OutboundManifest, type PreparedPayload } from "./outbound";

export type SpendLedger = {
  spentUsd(day: string): Promise<number>;
  addUsd(day: string, amount: number): Promise<void>;
  /**
   * Holds `amount`, what a call may cost at most, against `cap` while the call is under way, and gives back what releases it; null when it would not fit. A ledger without it is only read, and a request that starts while
   * another is under way is then held to the cap without the other's call in it.
   */
  reserve?(day: string, amount: number, cap: number): Promise<(() => void) | null>;
};

const memoryHolds = { held: 0 };
/** Takes `amount` against `cap` when `spent` and what is held already leave room for it. It is checked and taken in one step, with no wait between them, so that no other request in the process can slip in between. */
export function holdUsd(spent: number, amount: number, cap: number, bucket = memoryHolds): (() => void) | null {
  if (spent + bucket.held + amount > cap) return null;
  bucket.held += amount;
  let released = false;
  return () => { if (!released) { released = true; bucket.held = Math.max(0, bucket.held - amount); } };
}

/** Lives only as long as the process; a stored ledger replaces it once there is somewhere to keep one. */
export function memoryLedger(): SpendLedger {
  const days = new Map<string, number>();
  return {
    async spentUsd(day) { return days.get(day) ?? 0; },
    async addUsd(day, amount) { days.set(day, (days.get(day) ?? 0) + amount); },
    async reserve(day, amount, cap) { return holdUsd(days.get(day) ?? 0, amount, cap); },
  };
}

export type ReasoningEffort = "low" | "medium" | "high" | "xhigh";

export type AzureConfig = {
  /** For example https://<resource>.openai.azure.com/openai/v1 */
  baseUrl: string;
  deployment: string;
  apiKey: string;
  price: { inputPerMTok: number; outputPerMTok: number };
  dailyCapUsd: number;
  maxOutputTokens: number;
  timeoutMs: number;
  reasoningEffort?: ReasoningEffort;
  maxRetries?: number;
};

/** The image types the model is sent: what the application has recognised from the bytes, never what a browser declared. */
export const IMAGE_MIMES = ["image/png", "image/jpeg", "image/webp"] as const;
export type CoachImageMime = (typeof IMAGE_MIMES)[number];
export type CoachImage = { mime: CoachImageMime; base64: string };

/** What an image adds to the worst-case estimate of a request, in input tokens: a replaceable allowance, well over the few hundred a small screenshot measured at. */
export const IMAGE_TOKEN_ESTIMATE = 3000;
/** The longest image the provider sends, as base64 characters: about 3.9 MB of image. */
export const MAX_IMAGE_BASE64_CHARS = 5 * 1024 * 1024;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

export type CoachCall = {
  /** Written by the application, never by the athlete. */
  system: string;
  /** What is being asked. Typed text is scrubbed before it is sent. */
  task: string;
  prepared: PreparedPayload;
  /** The calendar day the spend counts against. */
  day: string;
  identity?: readonly string[];
  /** An image for the model to read with the task. It goes with this request alone, and is not kept. */
  image?: CoachImage;
};

export type CoachResult = {
  text: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  requestId: string | null;
  manifest: OutboundManifest;
};

export type ProviderErrorCode = "not_prepared" | "payload_changed" | "insecure_endpoint" | "over_budget" | "task_too_long" | "bad_image" | "http" | "timeout" | "bad_response";

/** The longest task the provider sends. Longer material belongs in the payload, as data. */
export const MAX_TASK_CHARS = 4000;

/** Messages carry a status and a provider code at most, never a prompt, a reply or a key. */
export class CoachProviderError extends Error {
  constructor(readonly code: ProviderErrorCode, message: string, readonly status?: number) {
    super(message);
    this.name = "CoachProviderError";
  }
}

export type SendRequest = { url: string; headers: Record<string, string>; body: string; timeoutMs: number };
export type SendResponse = { status: number; headers: Record<string, string | undefined>; text: string };
export type Send = (request: SendRequest) => Promise<SendResponse>;

/**
 * Waits for the whole reply on one connection. Node's fetch gives up on response headers after five
 * minutes, which is shorter than a plan written at maximum reasoning effort can take.
 */
export const nodeSend: Send = (request) => new Promise((resolve, reject) => {
  const outgoing = https.request(new URL(request.url), {
    method: "POST", timeout: request.timeoutMs,
    headers: { ...request.headers, "content-length": Buffer.byteLength(request.body) },
  }, (response) => {
    const chunks: Buffer[] = [];
    response.on("error", reject);
    response.on("data", (chunk: Buffer) => chunks.push(chunk));
    response.on("end", () => {
      const headers: Record<string, string | undefined> = {};
      for (const [name, value] of Object.entries(response.headers)) headers[name] = Array.isArray(value) ? value[0] : value;
      resolve({ status: response.statusCode ?? 0, headers, text: Buffer.concat(chunks).toString("utf8") });
    });
  });
  // Socket timeouts alone reset on each chunk and don't cover connection setup.
  const abort = () => outgoing.destroy(Object.assign(new Error("timeout"), { name: "TimeoutError" }));
  const timer = setTimeout(abort, request.timeoutMs);
  outgoing.once("close", () => clearTimeout(timer));
  outgoing.on("timeout", abort);
  outgoing.on("error", reject);
  outgoing.end(request.body);
});

export type ProviderDeps = {
  deadline?: number;
  send?: Send;
  sleep?: (millis: number) => Promise<void>;
  ledger: SpendLedger;
};

/** The same absolute cutoff follows every model call made by a route, including retries. */
export function askUntil(deadline: number, ask = askCoach): typeof askCoach {
  return async (config, call, deps) => {
    const timeoutMs = Math.min(config.timeoutMs, deadline - Date.now());
    if (timeoutMs <= 0) throw timedOut();
    return ask({ ...config, timeoutMs }, call, { ...deps, deadline });
  };
}

const timedOut = () => new CoachProviderError("timeout", "The model did not answer in time.");

const RETRYABLE = new Set([408, 429, 500, 502, 503, 504]);
const MAX_RETRY_WAIT_MS = 10_000;
const BYTES_PER_TOKEN = 3;

function cost(config: AzureConfig, inputTokens: number, outputTokens: number): number {
  return (inputTokens * config.price.inputPerMTok + outputTokens * config.price.outputPerMTok) / 1_000_000;
}

/**
 * Sends one request to an Azure Foundry deployment. It accepts only what `prepareModelPayload`
 * built and that body unchanged, so what the manifest recorded is what leaves. Nothing is stored
 * by the service, the call is bounded in time and spend, and failures say nothing about content.
 */
export async function askCoach(config: AzureConfig, call: CoachCall, deps: ProviderDeps): Promise<CoachResult> {
  const { prepared } = call;
  if (!isPrepared(prepared)) throw new CoachProviderError("not_prepared", "The payload was not built by the outbound policy.");
  if (createHash("sha256").update(prepared.body).digest("hex") !== prepared.manifest.sha256) {
    throw new CoachProviderError("payload_changed", "The payload no longer matches its manifest.");
  }
  if (!config.baseUrl.startsWith("https://")) throw new CoachProviderError("insecure_endpoint", "The endpoint must use https.");

  const system = call.system;
  if (call.task.length > MAX_TASK_CHARS) throw new CoachProviderError("task_too_long", "The task is longer than the provider sends; put long material in the payload.");
  const { image } = call;
  if (image && (!(IMAGE_MIMES as readonly string[]).includes(image.mime) || image.base64.length > MAX_IMAGE_BASE64_CHARS || image.base64.length % 4 !== 0 || !BASE64.test(image.base64))) {
    throw new CoachProviderError("bad_image", "The image is not one the provider sends.");
  }
  const task = scrubText(call.task, call.identity ?? [], MAX_TASK_CHARS);
  const input = `${task}\n\nAthlete context:\n${prepared.body}`;
  const estimatedInput = Math.ceil((Buffer.byteLength(input) + Buffer.byteLength(system)) / BYTES_PER_TOKEN) + (image ? IMAGE_TOKEN_ESTIMATE : 0);
  const worstCase = cost(config, estimatedInput, config.maxOutputTokens);
  // What a call may cost is held against the cap while it is under way, so that a request that starts at the same time is held to it with this one's worst case in it, and not read against the month as it was before either.
  const release = deps.ledger.reserve
    ? await deps.ledger.reserve(call.day, worstCase, config.dailyCapUsd)
    : (await deps.ledger.spentUsd(call.day)) + worstCase > config.dailyCapUsd ? null : () => undefined;
  if (!release) throw new CoachProviderError("over_budget", "The daily spend cap would be exceeded.");
  try {
    return await sendEstimated({ config, call, deps, system, input, estimatedInput });
  } finally {
    release();
  }
}

async function sendEstimated({ config, call, deps, system, input, estimatedInput }: { config: AzureConfig; call: CoachCall; deps: ProviderDeps; system: string; input: string; estimatedInput: number }): Promise<CoachResult> {
  const { prepared, image } = call;
  const send = deps.send ?? nodeSend;
  const sleep = deps.sleep ?? ((millis: number) => new Promise<void>((resolve) => setTimeout(resolve, millis)));
  const modelInput = image
    ? [{ role: "user", content: [{ type: "input_text", text: input }, { type: "input_image", image_url: `data:${image.mime};base64,${image.base64}` }] }]
    : input;
  const body = JSON.stringify({
    model: config.deployment, instructions: system, input: modelInput, store: false, max_output_tokens: config.maxOutputTokens,
    ...(config.reasoningEffort ? { reasoning: { effort: config.reasoningEffort } } : {}),
  });
  const attempts = (config.maxRetries ?? 2) + 1;
  const remaining = () => deps.deadline === undefined ? Infinity : deps.deadline - Date.now();
  const backoff = async (ms: number) => {
    if (ms >= remaining()) throw timedOut();
    await sleep(ms);
  };

  for (let attempt = 1; ; attempt++) {
    const timeoutMs = Math.min(config.timeoutMs, remaining());
    if (timeoutMs <= 0) throw timedOut();
    let response: SendResponse;
    try {
      response = await send({
        url: `${config.baseUrl}/responses`,
        headers: { "content-type": "application/json", "api-key": config.apiKey },
        body,
        timeoutMs,
      });
    } catch (error) {
      const name = error instanceof Error ? error.name : "";
      if (name === "TimeoutError" || name === "AbortError") throw new CoachProviderError("timeout", "The model did not answer in time.");
      // A dropped connection is retried like a busy service; the code names the failure and nothing else.
      const code = typeof (error as { code?: unknown }).code === "string" ? ` (${(error as { code: string }).code})` : "";
      if (attempt < attempts) { await backoff(Math.min(MAX_RETRY_WAIT_MS, 2000 * attempt)); continue; }
      throw new CoachProviderError("http", `The model could not be reached${code}.`);
    }

    if (response.status < 200 || response.status >= 300) {
      if (RETRYABLE.has(response.status) && attempt < attempts) {
        const header = Number(response.headers["retry-after"]);
        await backoff(Number.isFinite(header) && header > 0 ? Math.min(header * 1000, MAX_RETRY_WAIT_MS) : Math.min(500 * 2 ** (attempt - 1), MAX_RETRY_WAIT_MS));
        continue;
      }
      let code = "";
      try {
        const parsed = JSON.parse(response.text) as { error?: { code?: unknown } };
        if (typeof parsed.error?.code === "string" && /^[a-z0-9_.-]{1,64}$/i.test(parsed.error.code)) code = ` (${parsed.error.code})`;
      } catch { /* the body is not needed */ }
      throw new CoachProviderError("http", `The model returned HTTP ${response.status}${code}.`, response.status);
    }

    let json: unknown;
    try { json = JSON.parse(response.text); } catch { throw new CoachProviderError("bad_response", "The reply was not valid JSON."); }
    const record = json as { status?: unknown; output?: { content?: { type?: string; text?: string }[] }[]; usage?: { input_tokens?: unknown; output_tokens?: unknown } };
    const text = (record.output ?? []).flatMap((item) => item.content ?? [])
      .filter((part) => part.type === "output_text").map((part) => part.text ?? "").join("");
    const inputTokens = typeof record.usage?.input_tokens === "number" ? record.usage.input_tokens : estimatedInput;
    const outputTokens = typeof record.usage?.output_tokens === "number" ? record.usage.output_tokens : config.maxOutputTokens;
    const costUsd = cost(config, inputTokens, outputTokens);
    await deps.ledger.addUsd(call.day, costUsd);
    if (remaining() <= 0) throw timedOut();
    if (record.status === "incomplete" || text === "") throw new CoachProviderError("bad_response", "The reply was empty or cut short.");

    return {
      text, inputTokens, outputTokens, costUsd, manifest: prepared.manifest,
      requestId: response.headers["x-request-id"] ?? response.headers["apim-request-id"] ?? null,
    };
  }
}
