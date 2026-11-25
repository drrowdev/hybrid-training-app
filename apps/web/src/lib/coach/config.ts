import type { AzureConfig, ReasoningEffort } from "./provider";

/** Plans are rare and long; reviews and chat are frequent and short. */
export type CoachTier = "plan" | "routine";

const EFFORTS: readonly string[] = ["low", "medium", "high", "xhigh"];

// Azure Data Zone Standard (EU) prices in USD per million tokens, as published on 17 November 2026.
const TIERS: Record<CoachTier, {
  prefix: string; deployment: string; effort: ReasoningEffort; price: AzureConfig["price"]; timeoutMs: number; maxOutputTokens: number;
}> = {
  plan: {
    prefix: "COACH_PLAN", deployment: "gpt-6-2-astra", effort: "xhigh",
    price: { inputPerMTok: 9.6, outputPerMTok: 48 }, timeoutMs: 900_000, maxOutputTokens: 48_000,
  },
  routine: {
    prefix: "COACH_ROUTINE", deployment: "gpt-6-2-sol", effort: "high",
    price: { inputPerMTok: 2.4, outputPerMTok: 12 }, timeoutMs: 300_000, maxOutputTokens: 32_000,
  },
};

/** Names the variables that are missing or invalid; it never repeats a value. */
export class CoachConfigError extends Error {
  constructor(readonly problems: string[]) {
    super(`Coach configuration problem: ${problems.join(", ")}.`);
    this.name = "CoachConfigError";
  }
}

export function coachConfigFromEnv(env: Record<string, string | undefined>, tier: CoachTier): AzureConfig {
  const defaults = TIERS[tier];
  const problems: string[] = [];
  const baseUrl = env["COACH_AZURE_BASE_URL"]?.trim().replace(/\/+$/, "");
  const apiKey = env["COACH_AZURE_API_KEY"]?.trim();
  if (!baseUrl) problems.push("COACH_AZURE_BASE_URL is missing");
  else if (!baseUrl.startsWith("https://")) problems.push("COACH_AZURE_BASE_URL must use https");
  if (!apiKey) problems.push("COACH_AZURE_API_KEY is missing");

  const effort = env[`${defaults.prefix}_EFFORT`]?.trim() || defaults.effort;
  if (!EFFORTS.includes(effort)) problems.push(`${defaults.prefix}_EFFORT is invalid`);

  const number = (name: string, fallback: number): number => {
    const raw = env[name]?.trim();
    if (!raw) return fallback;
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= 0) { problems.push(`${name} is invalid`); return fallback; }
    return value;
  };
  const dailyCapUsd = number("COACH_DAILY_CAP_USD", 5);
  const timeoutMs = number(`${defaults.prefix}_TIMEOUT_MS`, defaults.timeoutMs);
  // A deployment chosen in the environment is priced in the environment too; the defaults are the prices of the deployments they name.
  const price = { inputPerMTok: number(`${defaults.prefix}_PRICE_IN_PER_MTOK`, defaults.price.inputPerMTok), outputPerMTok: number(`${defaults.prefix}_PRICE_OUT_PER_MTOK`, defaults.price.outputPerMTok) };

  if (problems.length > 0 || !baseUrl || !apiKey) throw new CoachConfigError(problems);
  return {
    baseUrl, apiKey, deployment: env[`${defaults.prefix}_DEPLOYMENT`]?.trim() || defaults.deployment,
    price, dailyCapUsd, maxOutputTokens: defaults.maxOutputTokens, timeoutMs,
    reasoningEffort: effort as ReasoningEffort,
  };
}
