/**
 * The relay (ADR 0090, amendment of 2026-12-10): a Cloudflare Worker of the owner's, deployed on its own from `apps/web/garmin-relay/wrangler.toml`. Garmin's token endpoint answers HTTP 500 to a valid key from some cloud hosts,
 * this app's among them, and answers from a Worker. It passes on the four requests the sync makes (the token exchange, the activity list, one activity's detail and the workout it was made from), to Garmin's host, with the credential it was given, and gives back what Garmin answered. It keeps nothing, logs nothing and
 * holds no key: the secret it holds only says that a request is from the app. Nothing here imports from the app.
 */
import { GARMIN_HOST, RELAY_DENIED_STATUS, RELAY_SECRET_HEADER, RELAY_UNREACHED_STATUS, RELAYED_PATHS, UPSTREAM_RAY_HEADER } from "./relay-protocol";

export type RelayEnv = { RELAY_SECRET?: string };

/** Equal strings, taking as long for a wrong secret of the same length wherever it differs. */
function sameSecret(given: string, held: string): boolean {
  let different = given.length ^ held.length;
  for (let i = 0; i < held.length; i++) different |= (given.charCodeAt(i) || 0) ^ held.charCodeAt(i);
  return different === 0;
}

/** What is passed on to Garmin: the credential and what is asked for, and nothing else the caller sent. */
const FORWARDED = ["authorization", "accept"] as const;

export async function relay(request: Request, env: RelayEnv, send: typeof fetch = fetch): Promise<Response> {
  const held = env.RELAY_SECRET ?? "";
  if (held === "" || !sameSecret(request.headers.get(RELAY_SECRET_HEADER) ?? "", held)) return new Response(null, { status: RELAY_DENIED_STATUS });

  const url = new URL(request.url);
  if ((request.method !== "GET" && request.method !== "POST") || !RELAYED_PATHS.some((path) => path.test(url.pathname))) return new Response(null, { status: 404 });

  const headers = new Headers();
  for (const name of FORWARDED) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  let answer: Response;
  try {
    answer = await send(`https://${GARMIN_HOST}${url.pathname}${url.search}`, { method: request.method, headers, redirect: "manual" });
  } catch {
    return new Response(null, { status: RELAY_UNREACHED_STATUS });
  }
  const out = new Headers();
  const type = answer.headers.get("content-type");
  if (type !== null) out.set("content-type", type);
  const ray = answer.headers.get("cf-ray");
  if (ray !== null) out.set(UPSTREAM_RAY_HEADER, ray);
  return new Response(answer.status === 204 || answer.status === 304 ? null : answer.body, { status: answer.status, headers: out });
}

export default { fetch: (request: Request, env: RelayEnv): Promise<Response> => relay(request, env) };
