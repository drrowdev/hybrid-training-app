import { coachConfigFromEnv } from "./config";
import type { AzureConfig } from "./provider";

/** What the coach may spend in a month, in dollars, when the environment names no other. A note costs about thirty cents at the plan tier and a few cents at the routine one. */
export const DEFAULT_MONTHLY_CAP_USD = 5;

/** How long the model has to answer a note in the application: less than the time the route is given, so that a slow model is reported as a timeout and not as a function that was stopped. A note takes about half a minute. */
export const APP_CALL_TIMEOUT_MS = 120_000;

/** The month's limit as the environment names it, for showing: a value that is not a positive number is the default, and `coachConfigForApp` refuses it where it matters. */
export function monthlyCapUsd(env: Record<string, string | undefined>): number {
  const named = Number(env["COACH_MONTHLY_CAP_USD"]?.trim());
  return Number.isFinite(named) && named > 0 ? named : DEFAULT_MONTHLY_CAP_USD;
}

/**
 * The model configuration for the coach inside the application: the routine tier, which is what a note is, with the spend limit a month's and not a day's, because the application keeps
 * its spend in the stored runs by the month. The environment names the same variables as the scripts do, bar `COACH_MONTHLY_CAP_USD` for the limit.
 */
export function coachConfigForApp(env: Record<string, string | undefined>): AzureConfig {
  const named = env["COACH_MONTHLY_CAP_USD"]?.trim();
  const cap = named ? named : String(DEFAULT_MONTHLY_CAP_USD);
  return coachConfigFromEnv({ COACH_ROUTINE_TIMEOUT_MS: String(APP_CALL_TIMEOUT_MS), ...env, COACH_DAILY_CAP_USD: cap }, "routine");
}

/** The most output the model has to rewrite the phases of a season, thinking included: a real revision took a few thousand tokens. */
export const PROPOSAL_OUTPUT_TOKENS = 16_000;

/**
 * The configuration for a change to the season the coach proposes: the routine tier as a note has, and the time the request has left for it. It is asked once: a retry would be given the whole time
 * again, and the request is not.
 */
export function coachConfigForProposal(env: Record<string, string | undefined>, timeoutMs: number = APP_CALL_TIMEOUT_MS): AzureConfig {
  return { ...coachConfigForApp(env), maxOutputTokens: PROPOSAL_OUTPUT_TOKENS, timeoutMs, maxRetries: 0 };
}

/** The most output the model has to lay out a week with what each session is, thinking included: a week of ten to twelve sessions with their exercises is about ten thousand tokens of the answer alone. */
export const WEEK_LAYOUT_OUTPUT_TOKENS = 24_000;

/** The configuration for the layout of a week: a proposal's, asked once, with room for the detail of every session. */
export function coachConfigForWeekLayout(env: Record<string, string | undefined>, timeoutMs: number = APP_CALL_TIMEOUT_MS): AzureConfig {
  return { ...coachConfigForProposal(env, timeoutMs), maxOutputTokens: WEEK_LAYOUT_OUTPUT_TOKENS };
}

/** Whether a change the coach proposes is read by a second model before the athlete is shown it. Off unless the environment turns it on: the read is a call of its own, at the plan tier's price. */
export const reviewIsOn = (env: Record<string, string | undefined>): boolean => env["COACH_REVIEW"] === "1";

/** The most output the second reader has to write, thinking included: it lists a few changes and a few lines about the coach's account. */
export const REVIEW_OUTPUT_TOKENS = 8_000;

/**
 * The configuration for the second reader of a change to the season: not the model that wrote it. The coach inside the application is at the routine tier, so the reader is at the plan tier, at high effort
 * unless the environment names another (the plan tier's own default is for a plan that is written once and not for a read inside a request), asked once and with the time the request has left.
 */
export function coachConfigForReview(env: Record<string, string | undefined>, timeoutMs: number): AzureConfig {
  const named = env["COACH_MONTHLY_CAP_USD"]?.trim();
  const config = coachConfigFromEnv({ COACH_PLAN_EFFORT: "high", ...env, COACH_DAILY_CAP_USD: named ? named : String(DEFAULT_MONTHLY_CAP_USD) }, "plan");
  return { ...config, maxOutputTokens: REVIEW_OUTPUT_TOKENS, timeoutMs, maxRetries: 0 };
}
