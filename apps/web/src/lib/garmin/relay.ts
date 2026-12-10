/**
 * Calling Garmin through a relay of the owner's own (ADR 0090, amendment of 2026-12-10). Garmin's token endpoint answers HTTP 500 to a valid key from some cloud hosts, this app's among them, and answers
 * from a Cloudflare Worker; the relay is that Worker. With `GARMIN_RELAY_URL` and `GARMIN_RELAY_SECRET` both set every Garmin request goes through it, and without them the client calls Garmin as it did.
 * The relay holds no key: the key and then the token pass through it in the request, and the secret only says that the request is from this app.
 */
import { createGarminClient, type GarminClient } from "./client";
import { RELAY_SECRET_HEADER } from "./relay-protocol";

/** The shortest secret taken: a bound on what the relay is asked to keep out with, not a statement of how long one should be. */
export const RELAY_SECRET_MIN = 24;

export type GarminRelay = { url: string; secret: string };

/** The relay the environment names, or null when it names none or names one that cannot be used: a relay that is not https, or a secret that is short, is left out and Garmin is called directly. */
export function garminRelayFromEnv(env: Record<string, string | undefined>): GarminRelay | null {
  const raw = env.GARMIN_RELAY_URL?.trim() ?? "";
  const secret = env.GARMIN_RELAY_SECRET?.trim() ?? "";
  if (raw === "" || secret.length < RELAY_SECRET_MIN) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.search !== "" || url.hash !== "") return null;
    return { url: `${url.origin}${url.pathname.replace(/\/+$/, "")}`, secret };
  } catch {
    return null;
  }
}

/** A client for the key, through the relay when there is one. */
export function garminClientFor(env: Record<string, string | undefined>): (apiKey: string) => GarminClient {
  const relay = garminRelayFromEnv(env);
  return (apiKey) => createGarminClient({ apiKey, ...(relay ? { baseUrl: relay.url, headers: { [RELAY_SECRET_HEADER]: relay.secret } } : {}) });
}
