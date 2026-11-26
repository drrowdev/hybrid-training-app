import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * A session for the athlete, for a scheduled run with no browser: the coach reads their export with their own client, so that row-level security scopes every read to them, and a job with the
 * service role would have to filter every table by user itself (ADR 0096). The service role asks for a one-time sign-in for the athlete, which is exchanged for a session at once and is
 * ended when the run is done. The token is held only here and by the client made from it, and is never logged or returned.
 */
export type OwnerSession = {
  client: SupabaseClient;
  user: { id: string; email: string | undefined; created_at: string };
  /** Ends the session. Never throws; says whether the sign-out was accepted. */
  end: () => Promise<boolean>;
};

export type OwnerSessionResult =
  | { ok: true; session: OwnerSession }
  /** No such athlete, or none with an address to sign in to; the service role could not make a sign-in; or the sign-in was not accepted. */
  | { ok: false; reason: "no_user" | "no_link" | "no_session"; detail?: string };

type Failed = { code?: string | undefined; status?: number | undefined } | null;

/** What the service said went wrong, as its code or status: never its message, which can carry the address. */
export function failureDetail(error: Failed): string | undefined {
  return error?.code ?? (error?.status !== undefined ? String(error.status) : undefined);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The athlete a scheduled run is for: the application's one personal account, named as the Garmin sync names it. */
export function ownerIdFromEnv(env: Record<string, string | undefined>): string | null {
  const id = env["GARMIN_PERSONAL_USER_ID"]?.trim() ?? "";
  return UUID.test(id) ? id : null;
}

/** The part of the service role's admin API this needs, so that it can be told apart from the rest of the client. */
export type OwnerAdmin = {
  getUserById(id: string): Promise<{ data: { user: { id: string; email?: string | undefined; created_at: string } | null }; error: Failed }>;
  generateLink(params: { type: "magiclink"; email: string }): Promise<{ data: { properties?: { hashed_token?: string | undefined } | null | undefined } | null; error: Failed }>;
  signOut(jwt: string, scope: "local"): Promise<{ error: Failed }>;
};

export type OwnerSessionDeps = {
  admin: OwnerAdmin;
  /** Exchanges the one-time sign-in for an access token, or says why it was not accepted. */
  exchange: (tokenHash: string) => Promise<{ token: string } | { detail: string | undefined }>;
  /** A client that sends the token, so that row-level security sees the athlete. */
  clientFor: (accessToken: string) => SupabaseClient;
};

export async function openOwnerSession(userId: string, deps: OwnerSessionDeps): Promise<OwnerSessionResult> {
  const failed = (reason: "no_user" | "no_link" | "no_session", detail: string | undefined): OwnerSessionResult => ({ ok: false, reason, ...(detail ? { detail } : {}) });

  const found = await deps.admin.getUserById(userId).catch(() => null);
  const user = found && !found.error ? found.data.user : null;
  if (!user || !user.email) return failed("no_user", found ? failureDetail(found.error) : undefined);

  const link = await deps.admin.generateLink({ type: "magiclink", email: user.email }).catch(() => null);
  const tokenHash = link && !link.error ? link.data?.properties?.hashed_token : undefined;
  if (!tokenHash) return failed("no_link", link ? failureDetail(link.error) : undefined);

  const exchanged = await deps.exchange(tokenHash).catch(() => ({ detail: undefined }));
  if (!("token" in exchanged)) return failed("no_session", exchanged.detail);
  const accessToken = exchanged.token;

  return {
    ok: true,
    session: {
      client: deps.clientFor(accessToken),
      user: { id: user.id, email: user.email, created_at: user.created_at },
      end: async () => {
        const signedOut = await deps.admin.signOut(accessToken, "local").catch(() => null);
        return signedOut !== null && !signedOut.error;
      },
    },
  };
}
