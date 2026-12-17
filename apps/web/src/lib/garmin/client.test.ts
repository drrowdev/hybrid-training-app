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
      "/activity-service/activity/42": [json({ splitSummaries: [] }), json({ splitSummaries: [] })],
    });
    const client = createGarminClient({ apiKey: KEY, fetch: impl, now: () => NOW });
    await client.activityDetail(42);
    await client.activityDetail(42);
    const token = seen.filter((call) => call.url.pathname === TOKEN_PATH);
    expect(token).toHaveLength(1);
    expect(token[0]).toMatchObject({ method: "POST", authorization: `ApiKey ${KEY}` });
    expect(seen.filter((call) => call.url.pathname !== TOKEN_PATH).every((call) => call.authorization === `Bearer ${jwt(NOW / 1000 + 86400)}`)).toBe(true);
  });

  it("accepts a token wrapped in JSON and asks for a new one when it is about to lapse", async () => {
    const { impl, seen } = fakeGarmin({
      [TOKEN_PATH]: [json({ token: jwt(NOW / 1000 + 30) }), text(jwt(NOW / 1000 + 86400))],
      "/activity-service/activity/43": [json({}), json({})],
    });
    const client = createGarminClient({ apiKey: KEY, fetch: impl, now: () => NOW });
    await client.activityDetail(43);
    await client.activityDetail(43);
    expect(seen.filter((call) => call.url.pathname === TOKEN_PATH)).toHaveLength(2);
  });

  it("gets a fresh token and retries once when Garmin answers 401 mid-run", async () => {
    const { impl, seen } = fakeGarmin({
      [TOKEN_PATH]: [text(jwt(NOW / 1000 + 86400)), text(jwt(NOW / 1000 + 90000))],
      "/activity-service/activity/42": [text("", 401), json({ splitSummaries: [{}] })],
    });
    const client = createGarminClient({ apiKey: KEY, fetch: impl, now: () => NOW });
    await expect(client.activityDetail(42)).resolves.toEqual({ splitSummaries: [{}] });
    expect(seen.filter((call) => call.url.pathname === TOKEN_PATH)).toHaveLength(2);
  });

  it("reports a key Garmin keeps rejecting, with no key or token in the error", async () => {
    const { impl } = fakeGarmin({
      [TOKEN_PATH]: [text(jwt(NOW / 1000 + 86400)), text(jwt(NOW / 1000 + 90000))],
      "/activity-service/activity/42": [text("", 401), text("", 401)],
    });
    const error = await failure(createGarminClient({ apiKey: KEY, fetch: impl, now: () => NOW }).activityDetail(42));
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
    const error = await failure(createGarminClient({ apiKey: KEY, fetch: impl }).activityDetail(42));
    expect(error.kind).toBe(kind);
    expect(error.message).not.toContain("sentinel");
  });

  it.each<[number, GarminErrorKind]>([[404, "endpoint"], [403, "endpoint"], [400, "endpoint"], [429, "rate_limited"], [500, "unavailable"], [418, "error"]])(
    "classifies a %i from a data call", async (status, kind) => {
      const { impl } = fakeGarmin({
        [TOKEN_PATH]: [text(jwt(NOW / 1000 + 86400))],
        "/activity-service/activity/42": [text("secret detail", status)],
      });
      const error = await failure(createGarminClient({ apiKey: KEY, fetch: impl, now: () => NOW }).activityDetail(42));
      expect(error.kind).toBe(kind);
      expect(error.status).toBe(status);
      expect(error.message).not.toContain("secret");
    });

  it("names the request that failed, Garmin's status and ray id, and the code of a network error, and never the key, a token, or anything Garmin sent", async () => {
    const token500 = (ray?: string) => fakeGarmin({ [TOKEN_PATH]: [() => new Response("body with sentinel-api-key-value", { status: 500, ...(ray ? { headers: { "cf-ray": ray } } : {}) })] }).impl;
    const refused = await failure(createGarminClient({ apiKey: KEY, fetch: token500("a64b2c931f4556f1-DUB") }).activities(range));
    expect(refused.kind).toBe("unavailable");
    expect(refused.detail).toEqual({ stage: "token", status: 500, ray: "a64b2c931f4556f1-DUB" });
    expect((await failure(createGarminClient({ apiKey: KEY, fetch: token500() }).activities(range))).detail).toEqual({ stage: "token", status: 500 });
    // A header that is not a plain token is not kept, whatever it holds.
    expect((await failure(createGarminClient({ apiKey: KEY, fetch: token500(`has spaces ${KEY}`) }).activities(range))).detail).toEqual({ stage: "token", status: 500 });

    const afterToken = (path: string, status: number) => fakeGarmin({ [TOKEN_PATH]: [text(jwt(NOW / 1000 + 86400))], [path]: [() => new Response("", { status, headers: { "cf-ray": "abc123-LHR" } })] }).impl;
    expect((await failure(createGarminClient({ apiKey: KEY, fetch: afterToken("/activitylist-service/activities/search/activities", 503), now: () => NOW }).activities(range))).detail).toEqual({ stage: "activities", status: 503, ray: "abc123-LHR" });
    expect((await failure(createGarminClient({ apiKey: KEY, fetch: afterToken("/activity-service/activity/42", 404), now: () => NOW }).activityDetail(42))).detail).toEqual({ stage: "detail", status: 404, ray: "abc123-LHR" });

    const reset = (async () => { throw new TypeError(`fetch failed for ${KEY}`, { cause: { code: "ECONNRESET", message: KEY } }); }) as typeof fetch;
    const dropped = await failure(createGarminClient({ apiKey: KEY, fetch: reset }).activities(range));
    expect(dropped.detail).toEqual({ stage: "token", network: "ECONNRESET" });
    const silent = (async () => { throw new Error(`down ${KEY}`); }) as typeof fetch;
    expect((await failure(createGarminClient({ apiKey: KEY, fetch: silent }).activities(range))).detail).toEqual({ stage: "token", network: "Error" });
    for (const error of [refused, dropped]) expect(JSON.stringify(error.detail) + error.message).not.toContain(KEY);
  });

  it("treats a network failure or an unreadable body as a fixed-category error", async () => {
    const down = (async () => { throw new Error(`connect failed for ${KEY}`); }) as typeof fetch;
    const unreachable = await failure(createGarminClient({ apiKey: KEY, fetch: down }).activityDetail(42));
    expect(unreachable.kind).toBe("unavailable");
    expect(unreachable.message).not.toContain(KEY);

    const unreadable = fakeGarmin({ [TOKEN_PATH]: [text("not a token at all")] });
    expect((await failure(createGarminClient({ apiKey: KEY, fetch: unreadable.impl }).activities(range))).detail).toEqual({ stage: "token" });

    const { impl } = fakeGarmin({
      [TOKEN_PATH]: [text(jwt(NOW / 1000 + 86400))],
      "/activity-service/activity/42": [text("<html>")],
    });
    expect((await failure(createGarminClient({ apiKey: KEY, fetch: impl, now: () => NOW }).activityDetail(42))).kind).toBe("error");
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

  it("requests an activity's detail and its workout from their endpoints, and has no way to ask for sleep, variability, stress or a daily summary", async () => {
    const { impl, seen } = fakeGarmin({
      [TOKEN_PATH]: [text(jwt(NOW / 1000 + 86400))],
      "/activity-service/activity/42": [json({ splitSummaries: [] })],
      "/activity-service/activity/42/workouts": [json([{ workoutName: "Long run" }]), json([], 200)],
    });
    const client = createGarminClient({ apiKey: KEY, fetch: impl, now: () => NOW });
    await client.activityDetail(42);
    expect(await client.activityWorkouts(42)).toEqual([{ workoutName: "Long run" }]);
    expect(await client.activityWorkouts(42)).toEqual([]);
    expect(seen.map((call) => call.url.pathname)).toEqual([TOKEN_PATH, "/activity-service/activity/42", "/activity-service/activity/42/workouts", "/activity-service/activity/42/workouts"]);
    expect(Object.keys(client).sort()).toEqual(["activities", "activityDetail", "activityWorkouts"]);
  });

  it("tells a workout that Garmin refuses from a key it rejects, by the stage and the status", async () => {
    const { impl } = fakeGarmin({ [TOKEN_PATH]: [text(jwt(NOW / 1000 + 86400))], "/activity-service/activity/9/workouts": [text("", 404)] });
    const error = await failure(createGarminClient({ apiKey: KEY, fetch: impl, now: () => NOW }).activityWorkouts(9));
    expect(error).toMatchObject({ kind: "endpoint", status: 404 });
    expect(error.detail).toEqual({ stage: "detail", status: 404 });
  });
  it("refuses a plain-http base URL and a missing key", () => {
    expect(() => createGarminClient({ apiKey: KEY, baseUrl: "http://garmin.test" })).toThrow(/https/);
    expect(() => createGarminClient({ apiKey: "" })).toThrow(GarminError);
  });
});
