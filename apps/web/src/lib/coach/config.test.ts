import { describe, expect, it } from "vitest";
import { CoachConfigError, coachConfigFromEnv } from "./config";

const base = { COACH_AZURE_BASE_URL: "https://hta-coach-eu.cognitiveservices.azure.com/openai/v1/", COACH_AZURE_API_KEY: "key-value-123" };

describe("coach configuration", () => {
  it("uses Astra at maximum effort for plans and Sol for routine work, from two settings", () => {
    const plan = coachConfigFromEnv(base, "plan");
    expect(plan).toMatchObject({
      baseUrl: "https://hta-coach-eu.cognitiveservices.azure.com/openai/v1", deployment: "gpt-6-2-astra",
      reasoningEffort: "xhigh", price: { inputPerMTok: 9.6, outputPerMTok: 48 }, dailyCapUsd: 5,
    });
    const routine = coachConfigFromEnv(base, "routine");
    expect(routine).toMatchObject({ deployment: "gpt-6-2-sol", reasoningEffort: "high", price: { inputPerMTok: 2.4, outputPerMTok: 12 } });
    expect(plan.timeoutMs).toBeGreaterThan(routine.timeoutMs);
  });

  it("lets the deployment, effort, timeout and daily cap be set per environment", () => {
    const config = coachConfigFromEnv({
      ...base, COACH_PLAN_DEPLOYMENT: "other", COACH_PLAN_EFFORT: "high", COACH_PLAN_TIMEOUT_MS: "60000", COACH_DAILY_CAP_USD: "12.5",
    }, "plan");
    expect(config).toMatchObject({ deployment: "other", reasoningEffort: "high", timeoutMs: 60000, dailyCapUsd: 12.5 });
  });

  it("prices a deployment chosen in the environment from the environment, and the default one by its own price", () => {
    const chosen = coachConfigFromEnv({ ...base, COACH_PLAN_DEPLOYMENT: "another-model", COACH_PLAN_PRICE_IN_PER_MTOK: "3", COACH_PLAN_PRICE_OUT_PER_MTOK: "15" }, "plan");
    expect(chosen).toMatchObject({ deployment: "another-model", price: { inputPerMTok: 3, outputPerMTok: 15 } });
    expect(coachConfigFromEnv({ ...base, COACH_PLAN_PRICE_IN_PER_MTOK: "4" }, "plan").price).toEqual({ inputPerMTok: 4, outputPerMTok: 48 });
    expect(coachConfigFromEnv(base, "plan").price).toEqual({ inputPerMTok: 9.6, outputPerMTok: 48 });
  });

  it("names what is missing or invalid without repeating any value", () => {
    const thrown = (env: Record<string, string>, tier: "plan" | "routine" = "plan") => {
      try { coachConfigFromEnv(env, tier); } catch (error) { if (error instanceof CoachConfigError) return error; throw error; }
      throw new Error("expected a configuration error");
    };
    expect(thrown({}).problems).toEqual(["COACH_AZURE_BASE_URL is missing", "COACH_AZURE_API_KEY is missing"]);
    expect(thrown({ ...base, COACH_AZURE_BASE_URL: "http://example.test/openai/v1" }).problems).toEqual(["COACH_AZURE_BASE_URL must use https"]);
    const invalid = thrown({ ...base, COACH_ROUTINE_EFFORT: "ultra", COACH_DAILY_CAP_USD: "-1" }, "routine");
    expect(invalid.problems).toEqual(["COACH_ROUTINE_EFFORT is invalid", "COACH_DAILY_CAP_USD is invalid"]);
    expect(invalid.message).not.toMatch(/ultra|key-value-123/);
  });
});
