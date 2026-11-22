import { describe, expect, it } from "vitest";
import { createGarminClient, GarminError, type GarminErrorKind } from "./client";

const KEY = "sentinel-api-key-value";
const jwt = (exp: number) => `h.${Buffer.from(JSON.stringify({ exp })).toString("base64url")}.s`;

interface Seen { url: URL; method: string; authorization: string | null }

/** A scripted Garmin: answers by path, in order, and records what it was asked. */
function fakeGarmin(handlers: Record<string, Array<() => Response>>) {
  const seen: Seen[] = [];
  const impl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    seen.push({ url, method: init?.method ?? "GET", authorization: new Headers(init?.headers).get("authorization") });
    const queue = handlers[url.pathname];
    const next = queue?.shift();
    if (!next) return new Response("not scripted", { status: 404 });
    return next();
  }) as typeof fetch;
  return { impl, seen };
}

const TOKEN_PATH = "/personalapitoken-service/personal-api/personal-api-key/token";
const text = (body: string, status = 200) => () => new Response(body, { status });
const json = (body: unknown, status = 200) => () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const NOW = Date.parse("2026-11-21T06:00:00Z");
const range = { startDate: "2026-11-01", endDate: "2026-11-21" };

async function failure(promise: Promise<unknown>): Promise<GarminError> {
  try { await promise; } catch (error) { return error as GarminError; }
  throw new Error("expected a failure");
}

describe("Garmin client", () => {
  it("exchanges the key once for a token and sends it as a bearer on every call", async () => {
    const { impl, seen } = fakeGarmin({
      [TOKEN_PATH]: [text(jwt(NOW / 1000 + 86400))],
      "/hrv-service/hrv/daily/2026-11-01/2026-11-21": [json({ hrvSummaries: [] }), json({ hrvSummaries: [] })],
    });
    const client = createGarminClient({ apiKey: KEY, fetch: impl, now: () => NOW });
    await client.hrv(range);
    await client.hrv(range);
    const token = seen.filter((call) => call.url.pathname === TOKEN_PATH);
    expect(token).toHaveLength(1);
    expect(token[0]).toMatchObject({ method: "POST", authorization: `ApiKey ${KEY}` });
    expect(seen.filter((call) => call.url.pathname !== TOKEN_PATH).every((call) => call.authorization === `Bearer ${jwt(NOW / 1000 + 86400)}`)).toBe(true);
  });

  it("accepts a token wrapped in JSON and asks for a new one when it is about to lapse", async () => {
    const { impl, seen } = fakeGarmin({
      [TOKEN_PATH]: [json({ token: jwt(NOW / 1000 + 30) }), text(jwt(NOW / 1000 + 86400))],
      "/sleep-service/sleep/dailySleepSummariesByDate": [json([]), json([])],
    });
    const client = createGarminClient({ apiKey: KEY, fetch: impl, now: () => NOW });
    await client.sleep(range);
    await client.sleep(range);
    expect(seen.filter((call) => call.url.pathname === TOKEN_PATH)).toHaveLength(2);
  });

  it("gets a fresh token and retries once when Garmin answers 401 mid-run", async () => {
    const { impl, seen } = fakeGarmin({
      [TOKEN_PATH]: [text(jwt(NOW / 1000 + 86400)), text(jwt(NOW / 1000 + 90000))],
      "/hrv-service/hrv/daily/2026-11-01/2026-11-21": [text("", 401), json({ hrvSummaries: [{}] })],
    });
    const client = createGarminClient({ apiKey: KEY, fetch: impl, now: () => NOW });
    await expect(client.hrv(range)).resolves.toEqual({ hrvSummaries: [{}] });
    expect(seen.filter((call) => call.url.pathname === TOKEN_PATH)).toHaveLength(2);
  });

  it("reports a key Garmin keeps rejecting, with no key or token in the error", async () => {
    const { impl } = fakeGarmin({
      [TOKEN_PATH]: [text(jwt(NOW / 1000 + 86400)), text(jwt(NOW / 1000 + 90000))],
      "/hrv-service/hrv/daily/2026-11-01/2026-11-21": [text("", 401), text("", 401)],
    });
    const error = await failure(createGarminClient({ apiKey: KEY, fetch: impl, now: () => NOW }).hrv(range));
    expect(error.kind).toBe("key_rejected");
    expect(`${error.message}${error.stack}`).not.toContain(KEY);
  });

  it.each<[string, number, GarminErrorKind]>([
    ["a key the token endpoint refuses", 401, "key_rejected"],
    ["a malformed key", 400, "key_rejected"],
    ["rate limiting", 429, "rate_limited"],
    ["an outage", 503, "unavailable"],
    ["something else", 418, "error"],
  ])("classifies %s at the token endpoint", async (_name, status, kind) => {
    const { impl } = fakeGarmin({ [TOKEN_PATH]: [text("body with sentinel-api-key-value", status)] });
    const error = await failure(createGarminClient({ apiKey: KEY, fetch: impl }).hrv(range));
    expect(error.kind).toBe(kind);
    expect(error.message).not.toContain("sentinel");
  });

  it.each<[number, GarminErrorKind]>([[404, "endpoint"], [403, "endpoint"], [400, "endpoint"], [429, "rate_limited"], [500, "unavailable"], [418, "error"]])(
    "classifies a %i from a data call", async (status, kind) => {
      const { impl } = fakeGarmin({
        [TOKEN_PATH]: [text(jwt(NOW / 1000 + 86400))],
        "/hrv-service/hrv/daily/2026-11-01/2026-11-21": [text("secret detail", status)],
      });
      const error = await failure(createGarminClient({ apiKey: KEY, fetch: impl, now: () => NOW }).hrv(range));
      expect(error.kind).toBe(kind);
      expect(error.status).toBe(status);
      expect(error.message).not.toContain("secret");
    });

  it("treats a network failure or an unreadable body as a fixed-category error", async () => {
    const down = (async () => { throw new Error(`connect failed for ${KEY}`); }) as typeof fetch;
    const unreachable = await failure(createGarminClient({ apiKey: KEY, fetch: down }).hrv(range));
    expect(unreachable.kind).toBe("unavailable");
    expect(unreachable.message).not.toContain(KEY);

    const { impl } = fakeGarmin({
      [TOKEN_PATH]: [text(jwt(NOW / 1000 + 86400))],
      "/hrv-service/hrv/daily/2026-11-01/2026-11-21": [text("<html>")],
    });
    expect((await failure(createGarminClient({ apiKey: KEY, fetch: impl, now: () => NOW }).hrv(range))).kind).toBe("error");
  });

  it("pages through activities until a short page and sends the date range", async () => {
    const page = (n: number, from: number) => json(Array.from({ length: n }, (_, i) => ({ activityId: from + i })));
    const { impl, seen } = fakeGarmin({
      [TOKEN_PATH]: [text(jwt(NOW / 1000 + 86400))],
      "/activitylist-service/activities/search/activities": [page(100, 1), page(100, 101), page(7, 201)],
    });
    const rows = await createGarminClient({ apiKey: KEY, fetch: impl, now: () => NOW }).activities(range);
    expect(rows).toHaveLength(207);
    const calls = seen.filter((call) => call.url.pathname.endsWith("/activities"));
    expect(calls.map((call) => call.url.searchParams.get("start"))).toEqual(["0", "100", "200"]);
    expect(calls[0]!.url.searchParams.get("startDate")).toBe("2026-11-01");
    expect(calls[0]!.url.searchParams.get("endDate")).toBe("2026-11-21");
    expect(calls[0]!.url.searchParams.get("limit")).toBe("100");
  });

  it("stops paging at a fixed ceiling", async () => {
    const full = () => json(Array.from({ length: 100 }, (_, i) => ({ activityId: i + 1 })))();
    const { impl } = fakeGarmin({
      [TOKEN_PATH]: [text(jwt(NOW / 1000 + 86400))],
      "/activitylist-service/activities/search/activities": Array.from({ length: 30 }, () => full),
    });
    expect(await createGarminClient({ apiKey: KEY, fetch: impl, now: () => NOW }).activities(range)).toHaveLength(1000);
  });

  it("requests an activity's detail, sleep, stress and the V2 daily summary from their endpoints", async () => {
    const { impl, seen } = fakeGarmin({
      [TOKEN_PATH]: [text(jwt(NOW / 1000 + 86400))],
      "/activity-service/activity/42": [json({ splitSummaries: [] })],
      "/sleep-service/sleep/dailySleepSummariesByDate": [json([])],
      "/usersummary-service/stats/stress/daily/2026-11-01/2026-11-21": [json([])],
      "/usersummary-service/v2/dailysummaries": [json({ data: [] })],
    });
    const client = createGarminClient({ apiKey: KEY, fetch: impl, now: () => NOW });
    await client.activityDetail(42);
    await client.sleep(range);
    await client.stress(range);
    await client.daily(range);
    expect(seen.map((call) => call.url.pathname)).toEqual([
      TOKEN_PATH, "/activity-service/activity/42", "/sleep-service/sleep/dailySleepSummariesByDate",
      "/usersummary-service/stats/stress/daily/2026-11-01/2026-11-21", "/usersummary-service/v2/dailysummaries",
    ]);
    expect(seen.at(-1)!.url.searchParams.get("startDate")).toBe("2026-11-01");
    expect(seen.at(-1)!.url.searchParams.get("endDate")).toBe("2026-11-21");
  });

  it("refuses a plain-http base URL and a missing key", () => {
    expect(() => createGarminClient({ apiKey: KEY, baseUrl: "http://garmin.test" })).toThrow(/https/);
    expect(() => createGarminClient({ apiKey: "" })).toThrow(GarminError);
  });
});
