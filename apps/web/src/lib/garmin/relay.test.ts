import { describe, expect, it } from "vitest";
import { createGarminClient, GarminError } from "./client";
import { garminClientFor, garminRelayFromEnv, RELAY_SECRET_MIN } from "./relay";
import { relay } from "./relay-worker";
import { GARMIN_HOST, RELAY_DENIED_STATUS, RELAY_SECRET_HEADER, RELAY_UNREACHED_STATUS, UPSTREAM_RAY_HEADER } from "./relay-protocol";

const SECRET = "s".repeat(RELAY_SECRET_MIN);
const URL_OK = "https://hta-garmin-relay.example.workers.dev";
const TOKEN_PATH = "/personalapitoken-service/personal-api/personal-api-key/token";
const KEY = "sentinel-api-key-value";
const jwt = (exp: number) => `h.${Buffer.from(JSON.stringify({ exp })).toString("base64url")}.s`;
const NOW = Date.parse("2026-12-10T06:00:00Z");

describe("the relay the app is told of (a relay of its own that Garmin's token endpoint answers, when it refuses the app's host)", () => {
  it("is the one the environment names, with its address as an origin and path and no trailing slash", () => {
    expect(garminRelayFromEnv({ GARMIN_RELAY_URL: `${URL_OK}/`, GARMIN_RELAY_SECRET: SECRET })).toEqual({ url: URL_OK, secret: SECRET });
    expect(garminRelayFromEnv({ GARMIN_RELAY_URL: ` ${URL_OK}/garmin// `, GARMIN_RELAY_SECRET: ` ${SECRET} ` })).toEqual({ url: `${URL_OK}/garmin`, secret: SECRET });
  });

  it("is none when the environment names none, or one that cannot be used: no secret, a short one, a plain-http address, or one that is not an address", () => {
    for (const env of [
      {}, { GARMIN_RELAY_URL: URL_OK }, { GARMIN_RELAY_SECRET: SECRET }, { GARMIN_RELAY_URL: URL_OK, GARMIN_RELAY_SECRET: "s".repeat(RELAY_SECRET_MIN - 1) },
      { GARMIN_RELAY_URL: "http://hta.example.workers.dev", GARMIN_RELAY_SECRET: SECRET }, { GARMIN_RELAY_URL: "not an address", GARMIN_RELAY_SECRET: SECRET },
      { GARMIN_RELAY_URL: `${URL_OK}?x=1`, GARMIN_RELAY_SECRET: SECRET },
    ]) expect(garminRelayFromEnv(env), JSON.stringify(env)).toBeNull();
  });

  it("sends every request of a client to the relay with its secret, the credential as it was, and never the secret in place of the key", async () => {
    const seen: { url: URL; headers: Headers }[] = [];
    const impl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      seen.push({ url, headers: new Headers(init?.headers) });
      return url.pathname === TOKEN_PATH ? new Response(jwt(NOW / 1000 + 86400)) : new Response(JSON.stringify({}), { headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    const client = createGarminClient({ apiKey: KEY, fetch: impl, now: () => NOW, baseUrl: URL_OK, headers: { [RELAY_SECRET_HEADER]: SECRET, authorization: "Bearer not-this" } });
    await client.activityDetail(42);
    expect(seen.map((call) => call.url.origin)).toEqual([URL_OK, URL_OK]);
    expect(seen[0]!.headers.get("authorization")).toBe(`ApiKey ${KEY}`);
    expect(seen[1]!.headers.get("authorization")).toBe(`Bearer ${jwt(NOW / 1000 + 86400)}`);
    expect(seen.every((call) => call.headers.get(RELAY_SECRET_HEADER) === SECRET)).toBe(true);
  });

  it("calls Garmin as it did when there is no relay, with no relay header", () => {
    const made = garminClientFor({});
    expect(made(KEY)).toBeDefined();
    expect(() => garminClientFor({ GARMIN_RELAY_URL: URL_OK, GARMIN_RELAY_SECRET: SECRET })("")).toThrow(GarminError);
  });

  it("names the ray Garmin's edge gave the relay, and not the relay's own, and tells a refused secret from a refused key", async () => {
    const answering = (status: number, headers: Record<string, string>) => (async () => new Response(null, { status, headers })) as typeof fetch;
    const denied = await createGarminClient({ apiKey: KEY, fetch: answering(RELAY_DENIED_STATUS, {}), baseUrl: URL_OK }).activities({ startDate: "2026-12-01", endDate: "2026-12-10" }).catch((error: GarminError) => error);
    expect(denied).toMatchObject({ kind: "unavailable", status: RELAY_DENIED_STATUS });
    const rayed = await createGarminClient({ apiKey: KEY, fetch: answering(500, { "cf-ray": "relay-own-LHR", [UPSTREAM_RAY_HEADER]: "garmin-edge-CDG" }), baseUrl: URL_OK }).activities({ startDate: "2026-12-01", endDate: "2026-12-10" }).catch((error: GarminError) => error);
    expect((rayed as GarminError).detail).toEqual({ stage: "token", status: 500, ray: "garmin-edge-CDG" });
  });
});

describe("the relay itself", () => {
  const upstream = (answer: () => Response | Promise<Response>) => {
    const seen: { url: string; init: RequestInit }[] = [];
    const send = (async (input: RequestInfo | URL, init?: RequestInit) => { seen.push({ url: String(input), init: init ?? {} }); return answer(); }) as typeof fetch;
    return { send, seen };
  };
  const ask = (path: string, init: RequestInit & { secret?: string | null } = {}) => {
    const { secret = SECRET, ...rest } = init;
    const headers = new Headers(rest.headers);
    if (secret !== null) headers.set(RELAY_SECRET_HEADER, secret);
    return new Request(`${URL_OK}${path}`, { method: "GET", ...rest, headers });
  };

  it("passes on a token request to Garmin's host with the credential and what is asked for, and gives back what Garmin answered, with its ray", async () => {
    const { send, seen } = upstream(() => new Response("h.p.s", { status: 200, headers: { "content-type": "text/plain", "cf-ray": "abc123-DUB", "set-cookie": "x=1" } }));
    const res = await relay(ask(TOKEN_PATH, { method: "POST", headers: { authorization: `ApiKey ${KEY}`, accept: "application/json", cookie: "x=1", "x-forwarded-for": "1.2.3.4" } }), { RELAY_SECRET: SECRET }, send);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.url).toBe(`https://${GARMIN_HOST}${TOKEN_PATH}`);
    expect(seen[0]!.init.method).toBe("POST");
    const sent = new Headers(seen[0]!.init.headers);
    expect([...sent.keys()].sort()).toEqual(["accept", "authorization"]);
    expect(sent.get("authorization")).toBe(`ApiKey ${KEY}`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("h.p.s");
    expect(res.headers.get("content-type")).toBe("text/plain");
    expect(res.headers.get(UPSTREAM_RAY_HEADER)).toBe("abc123-DUB");
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("passes on a read of the activities, of one activity and of its workout with their query, and the status Garmin gave, including a refusal", async () => {
    const list = upstream(() => new Response("[]", { status: 200 }));
    await relay(ask("/activitylist-service/activities/search/activities?startDate=2026-12-01&endDate=2026-12-10&start=0&limit=100", { headers: { authorization: "Bearer t" } }), { RELAY_SECRET: SECRET }, list.send);
    expect(list.seen[0]!.url).toBe(`https://${GARMIN_HOST}/activitylist-service/activities/search/activities?startDate=2026-12-01&endDate=2026-12-10&start=0&limit=100`);
    const workouts = upstream(() => new Response("[]", { status: 200 }));
    expect((await relay(ask("/activity-service/activity/42/workouts"), { RELAY_SECRET: SECRET }, workouts.send)).status).toBe(200);
    expect(workouts.seen[0]!.url).toBe(`https://${GARMIN_HOST}/activity-service/activity/42/workouts`);
    const refused = upstream(() => new Response(null, { status: 500 }));
    expect((await relay(ask(TOKEN_PATH, { method: "POST" }), { RELAY_SECRET: SECRET }, refused.send)).status).toBe(500);
    const none = upstream(() => new Response(null, { status: 204 }));
    expect((await relay(ask("/activity-service/activity/42"), { RELAY_SECRET: SECRET }, none.send)).status).toBe(204);
  });

  it("answers a request without its secret, with a wrong one, or when it holds none, with a status Garmin does not give, and asks Garmin nothing", async () => {
    const { send, seen } = upstream(() => new Response("never"));
    for (const [request, env] of [
      [ask(TOKEN_PATH, { method: "POST", secret: null }), { RELAY_SECRET: SECRET }],
      [ask(TOKEN_PATH, { method: "POST", secret: "x".repeat(RELAY_SECRET_MIN) }), { RELAY_SECRET: SECRET }],
      [ask(TOKEN_PATH, { method: "POST", secret: SECRET.slice(0, -1) }), { RELAY_SECRET: SECRET }],
      [ask(TOKEN_PATH, { method: "POST", secret: "" }), { RELAY_SECRET: "" }],
      [ask(TOKEN_PATH, { method: "POST" }), {}],
    ] as const) expect((await relay(request, env, send)).status).toBe(RELAY_DENIED_STATUS);
    expect(seen).toHaveLength(0);
  });

  it("passes on nothing but the four requests the sync makes, by GET or POST: any other path, a path that only starts like one, and any other method are refused", async () => {
    const { send, seen } = upstream(() => new Response("never"));
    for (const path of ["/", "/user-service/user", "/activity-service/activity/42/details", "/activity-service/activity/42/workouts/1", "/activity-service/activity/abc/workouts", "/activity-service/activity/abc", `${TOKEN_PATH}/x`, "/activitylist-service/activities/search/activities/x", "//evil.example/activity-service/activity/42"]) {
      expect((await relay(ask(path), { RELAY_SECRET: SECRET }, send)).status, path).toBe(404);
    }
    for (const method of ["PUT", "DELETE", "PATCH"]) expect((await relay(ask("/activity-service/activity/42", { method }), { RELAY_SECRET: SECRET }, send)).status, method).toBe(404);
    expect(seen).toHaveLength(0);
  });

  it("says Garmin could not be reached from it when the request throws, and gives nothing of the error", async () => {
    const res = await relay(ask(TOKEN_PATH, { method: "POST" }), { RELAY_SECRET: SECRET }, (async () => { throw new Error(`down ${KEY}`); }) as typeof fetch);
    expect(res.status).toBe(RELAY_UNREACHED_STATUS);
    expect(await res.text()).toBe("");
  });
});
