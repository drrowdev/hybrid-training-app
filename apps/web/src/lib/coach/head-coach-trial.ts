import { createHash } from "node:crypto";
import { z } from "zod/v4";
import { CoachProviderError, nodeSend, type AzureConfig, type Send } from "./provider";

export function isHeadCoachTarget(config: AzureConfig) {
  return config.deployment === "gpt-6-2-sol" && (
    config.baseUrl === "https://hta-coach-eu.openai.azure.com/openai/v1" ||
    config.baseUrl === "https://hta-coach-eu.cognitiveservices.azure.com/openai/v1"
  );
}

// This is a selector for one version of an authenticated journal, not a credential.
export function trialBinding(scope: string, revision: string, version: string) {
  return createHash("sha256").update(JSON.stringify([scope, revision, version])).digest("hex");
}

export function forecastBinding(scope: string, revision: string, version: string, week: string) {
  return createHash("sha256").update(JSON.stringify(["forecast", scope, revision, version, week])).digest("hex");
}

export class TrialLimit extends CoachProviderError {
  constructor() { super("meter_refused", "The trial meter refused the request."); }
}

type Refusal = "unconfirmed_usage" | "attempt_limit" | "request" | "input_limit" | "cost_limit" | "identity";

const usage = z.object({
  input_tokens: z.int().positive(),
  output_tokens: z.int().positive(),
  total_tokens: z.int().positive().optional(),
}).refine(u => u.total_tokens === undefined || u.total_tokens === u.input_tokens + u.output_tokens);

/** One initial plan and at most one correction. No reservation is released on ambiguous usage. */
export function trialMeter(config: AzureConfig, transport: Send = nodeSend) {
  return boundedMeter(config, transport, 500_000, 2);
}

export const historicalProtocol = {
  version: "historical/v1", headMicros: 1_100_000, legacyMicros: 1_900_000,
} as const;

/** Operator authorization, not a training date or an athlete preference. */
export const revisionProtocol = {
  version: "revision/v1", week: "2027-01-04", headMicros: 1_100_000, legacyMicros: 1_900_000,
  headAttempts: 2, legacyAttempts: 3,
} as const;

export const adaptationProtocol = {
  version: "adaptation/v1", day: "2026-12-30", until: Date.parse("2026-12-30T20:06:10+02:00"),
  arms: ["normal", "missed", "harder", "better", "reduced"], limitMicros: 3_000_000, attempts: 2,
} as const;
export const armMicros = Math.floor(adaptationProtocol.limitMicros / adaptationProtocol.arms.length);

/** Fixed, disjoint shares: even simultaneous first sends and corrections cannot borrow another arm's budget. */
export function adaptationMeters(config: AzureConfig, identity: readonly string[], transport: Send = nodeSend) {
  const group = { stopped: false, identity };
  return new Map(adaptationProtocol.arms.map(name =>
    [name, boundedMeter(config, transport, armMicros, adaptationProtocol.attempts, group)]));
}

/** Independent reservations can run concurrently. A failed send stops further sends on either arm. */
export function comparisonMeters(config: AzureConfig, identity: readonly string[], transport: Send = nodeSend,
  mode?: "historical" | "revision") {
  const pair = { stopped: false, identity };
  const protocol = mode === "revision" ? revisionProtocol : mode === "historical" ? historicalProtocol : undefined;
  return {
    head: boundedMeter(config, transport, protocol?.headMicros ?? 500_000, mode === "revision" ? revisionProtocol.headAttempts : 2, pair),
    legacy: boundedMeter(config, transport, protocol?.legacyMicros ?? 1_000_000, mode === "revision" ? revisionProtocol.legacyAttempts : 3, pair),
  };
}

function boundedMeter(config: AzureConfig, transport: Send, limit: number, maxAttempts: number,
  pair?: { stopped: boolean; identity: readonly string[] }) {
  // EU Sol short-context rates, rounding input up to include cache writes.
  const inputRate = Math.max(3, config.price.inputPerMTok);
  const outputRate = Math.max(12, config.price.outputPerMTok);
  const cost = (input: number, output: number) => Math.ceil(input * inputRate + output * outputRate);
  let spent = 0;
  let attempts = 0;
  let blocked = false;
  let refusal: Refusal | undefined;
  function stop(reason: Refusal): never {
    refusal ??= reason;
    console.warn(JSON.stringify({ event: "head_coach_meter_refused", reason: refusal, attempts, limit, spent }));
    throw new TrialLimit();
  }
  const send: Send = async request => {
    if (blocked || pair?.stopped) stop("unconfirmed_usage");
    if (refusal || attempts >= maxAttempts) stop("attempt_limit");
    const body = JSON.parse(request.body);
    // Bound text tokens by the full UTF-8 wire size plus framing, not a typical tokens/byte ratio.
    const input = Buffer.byteLength(request.body) + 1024;
    const output = body.max_output_tokens;
    if (!isHeadCoachTarget(config) || request.url !== `${config.baseUrl}/responses` ||
      body.model !== config.deployment || body.store !== false || typeof body.input !== "string" ||
      typeof body.instructions !== "string" || !Number.isSafeInteger(output) || output <= 0) stop("request");
    if (input > 120_000) stop("input_limit");
    if (spent + cost(input, output) > limit) stop("cost_limit");
    if (pair) {
      const lower = request.body.toLowerCase();
      if (pair.identity.some(term => term.length > 2 && lower.includes(term.toLowerCase())) ||
        /[\w.+-]+@[\w.-]+\.\w+|\b[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}\b/i.test(request.body)) stop("identity");
    }
    blocked = true;
    attempts++;
    try {
      const response = await transport(request);
      if (response.status !== 200) return response;
      const result = JSON.parse(response.text);
      const measured = usage.safeParse(result?.usage);
      if (result?.status === "completed" && result.model === config.deployment && measured.success &&
        measured.data.input_tokens <= input && measured.data.output_tokens <= output) {
        spent += cost(measured.data.input_tokens, measured.data.output_tokens);
        blocked = false;
      }
      return response;
    } finally {
      if (pair && blocked) pair.stopped = true;
    }
  };
  return { send, refusal: () => refusal, summary: () => ({ attempts, upperMicros: blocked ? null : spent }) };
}
