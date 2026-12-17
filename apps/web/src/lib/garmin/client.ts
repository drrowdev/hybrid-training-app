/**
 * Garmin Connect Personal API client (ADR 0090). Read-only and server-only.
 *
 * The API key is exchanged for a bearer token that lasts about a day and has no refresh; the token
 * is held in memory for one run and never stored. Errors carry a fixed category and message, never
 * the key, a token, a URL query or anything Garmin returned.
 */

export const GARMIN_BASE_URL = "https://personal.connectapi.garmin.com";
const TOKEN_PATH = "/personalapitoken-service/personal-api/personal-api-key/token";
const PAGE_SIZE = 100;
const MAX_PAGES = 10;
const DEFAULT_TIMEOUT_MS = 30_000;
const FALLBACK_TOKEN_MS = 15 * 60_000;
const TOKEN_MARGIN_MS = 60_000;

export type GarminFailure = "key_rejected" | "rate_limited" | "unavailable" | "error";
/** `endpoint` is a refusal of one request (not found, not allowed); the rest of a run can continue. */
export type GarminErrorKind = GarminFailure | "endpoint";
/** Which of a run's requests failed: the exchange of the key for a token, the list of activities, or one activity's detail. */
export type GarminStage = "token" | "activities" | "detail";
/**
 * Where a request failed, as far as it can be said without content: the stage, Garmin's HTTP status, the ray id Garmin's edge gave the request (what Garmin's support asks for), and for a request that never got an answer the
 * code of the network error. Never the key, a token, a URL or anything Garmin returned.
 */
export interface GarminFailureDetail { stage?: GarminStage; status?: number; ray?: string; network?: string }

const MESSAGES: Record<GarminErrorKind, string> = {
  key_rejected: "Garmin rejected the API key",
  rate_limited: "Garmin is limiting requests",
  unavailable: "Garmin could not be reached",
  endpoint: "Garmin refused the request",
  error: "Garmin returned an unexpected response",
};

export class GarminError extends Error {
  /** `status` is Garmin's HTTP status for a refused request; it carries no content. */
  constructor(readonly kind: GarminErrorKind, readonly status?: number, readonly where: Omit<GarminFailureDetail, "status"> = {}) {
    super(MESSAGES[kind]);
    this.name = "GarminError";
  }

  /** What is known of the failed request, without content. */
  get detail(): GarminFailureDetail {
    return { ...(this.where.stage ? { stage: this.where.stage } : {}), ...(this.status !== undefined ? { status: this.status } : {}), ...(this.where.ray ? { ray: this.where.ray } : {}), ...(this.where.network ? { network: this.where.network } : {}) };
  }
}

/** A header value or an error code kept only when it is a short plain token: nothing else is ever logged. */
const plain = (value: unknown): string | undefined => (typeof value === "string" && /^[\w.-]{1,48}$/.test(value) ? value : undefined);
const networkCode = (error: unknown): string => {
  const own = error as { cause?: { code?: unknown }; code?: unknown; name?: unknown } | null;
  return plain(own?.cause?.code) ?? plain(own?.code) ?? plain(own?.name) ?? "unknown";
};

export interface GarminClientOptions {
  apiKey: string;
  fetch?: typeof fetch;
  baseUrl?: string;
  /** Sent with every request, beside the ones the client sets: the secret of a relay. Never what Garmin is sent as the credential. */
  headers?: Record<string, string>;
  now?: () => number;
  timeoutMs?: number;
}

export interface DateRange { startDate: string; endDate: string }

export interface GarminClient {
  activities(range: DateRange): Promise<unknown[]>;
  /** One activity's detail, which carries its splits; the Personal API has no separate splits endpoint. */
  activityDetail(activityId: number): Promise<unknown>;
  /** The workout the athlete performed in one activity, with its name and steps: a list, empty when the activity was not made from one. */
  activityWorkouts(activityId: number): Promise<unknown>;
}

function tokenExpiry(token: string, now: number): number {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as { exp?: unknown };
    if (typeof payload.exp === "number" && Number.isFinite(payload.exp)) return payload.exp * 1000;
  } catch {
    // An unreadable payload falls back to a short fixed lifetime.
  }
  return now + FALLBACK_TOKEN_MS;
}

function readToken(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed.startsWith("{")) {
    try {
      const body = JSON.parse(trimmed) as Record<string, unknown>;
      const value = body.token ?? body.access_token ?? body.accessToken;
      return typeof value === "string" && value ? value : null;
    } catch {
      return null;
    }
  }
  return /^[\w-]+\.[\w-]+\.[\w-]*$/.test(trimmed) ? trimmed : null;
}

export function createGarminClient(options: GarminClientOptions): GarminClient {
  const baseUrl = options.baseUrl ?? GARMIN_BASE_URL;
  if (!baseUrl.startsWith("https://")) throw new Error("Garmin client requires https");
  if (!options.apiKey) throw new GarminError("key_rejected");
  const send = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  let cached: { token: string; expiresAt: number } | null = null;

  async function call(url: string, init: RequestInit, stage: GarminStage): Promise<Response> {
    try {
      return await send(url, { ...init, headers: { ...options.headers, ...(init.headers as Record<string, string>) }, signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
    } catch (error) {
      throw new GarminError("unavailable", undefined, { stage, network: networkCode(error) });
    }
  }

  function refuse(res: Response, auth: boolean, stage: GarminStage): never {
    const { status } = res;
    // Through a relay the ray that Garmin's support asks for is the one the relay was given, not the relay's own.
    const ray = plain(res.headers.get("x-upstream-ray") ?? res.headers.get("cf-ray"));
    const where = { stage, ...(ray ? { ray } : {}) };
    if (status === 401 || (auth && (status === 400 || status === 403))) throw new GarminError("key_rejected", status, where);
    if (status === 429) throw new GarminError("rate_limited", status, where);
    if (status >= 500) throw new GarminError("unavailable", status, where);
    if (!auth && (status === 400 || status === 403 || status === 404)) throw new GarminError("endpoint", status, where);
    throw new GarminError("error", status, where);
  }

  async function token(): Promise<string> {
    if (cached && cached.expiresAt - TOKEN_MARGIN_MS > now()) return cached.token;
    const res = await call(`${baseUrl}${TOKEN_PATH}`, {
      method: "POST",
      headers: { authorization: `ApiKey ${options.apiKey}`, accept: "application/json, text/plain" },
    }, "token");
    if (!res.ok) refuse(res, true, "token");
    const value = readToken(await res.text().catch(() => ""));
    if (!value) throw new GarminError("error", undefined, { stage: "token" });
    cached = { token: value, expiresAt: tokenExpiry(value, now()) };
    return value;
  }

  async function get(path: string, params: Record<string, string | number>, stage: GarminStage): Promise<unknown> {
    const url = new URL(`${baseUrl}${path}`);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
    for (let attempt = 0; ; attempt++) {
      const res = await call(url.toString(), {
        method: "GET",
        headers: { authorization: `Bearer ${await token()}`, accept: "application/json" },
      }, stage);
      if (res.status === 401 && attempt === 0) {
        cached = null;
        continue;
      }
      if (!res.ok) refuse(res, false, stage);
      if (res.status === 204) return null;
      try {
        return await res.json();
      } catch {
        throw new GarminError("error", undefined, { stage });
      }
    }
  }

  const span = (range: DateRange) => ({ startDate: range.startDate, endDate: range.endDate });

  return {
    async activities(range) {
      const out: unknown[] = [];
      for (let page = 0; page < MAX_PAGES; page++) {
        const body = await get("/activitylist-service/activities/search/activities", {
          ...span(range), start: page * PAGE_SIZE, limit: PAGE_SIZE,
        }, "activities");
        const batch = Array.isArray(body) ? body : [];
        out.push(...batch);
        if (batch.length < PAGE_SIZE) break;
      }
      return out;
    },
    activityDetail: (activityId) => get(`/activity-service/activity/${encodeURIComponent(String(activityId))}`, {}, "detail"),
    activityWorkouts: (activityId) => get(`/activity-service/activity/${encodeURIComponent(String(activityId))}/workouts`, {}, "detail"),
  };
}
