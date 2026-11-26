import { vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { OwnerAdmin, OwnerSessionDeps } from "./owner-session";

/** The service role's admin API and the exchange behind a scheduled run, as stand-ins; `exchanged` is the token the exchange gives, or the code it refuses with. */
export function ownerDeps(over: Partial<OwnerAdmin> = {}, exchanged: string | { detail?: string } = "access-token") {
  const client = { marker: "the athlete's own client" } as unknown as SupabaseClient;
  const signOut = vi.fn(async () => ({ error: null }));
  const generateLink = vi.fn(async () => ({ data: { properties: { hashed_token: "one-time-hash" } }, error: null }));
  const admin: OwnerAdmin = {
    getUserById: async (id) => ({ data: { user: { id, email: "athlete@example.test", created_at: "2026-01-01T00:00:00Z" } }, error: null }),
    generateLink,
    signOut,
    ...over,
  };
  const exchange = vi.fn<OwnerSessionDeps["exchange"]>(async () => (typeof exchanged === "string" ? { token: exchanged } : { detail: exchanged.detail }));
  const clientFor = vi.fn<OwnerSessionDeps["clientFor"]>(() => client);
  const deps: OwnerSessionDeps = { admin, exchange, clientFor };
  return { deps, client, signOut, generateLink, exchange, clientFor };
}
