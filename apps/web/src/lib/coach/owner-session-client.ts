import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_GLOBAL_OPTIONS } from "@/lib/observability/logging";
import { failureDetail, type OwnerSessionDeps } from "./owner-session";

const auth = { autoRefreshToken: false, persistSession: false };

export function ownerSessionClient(admin: SupabaseClient): OwnerSessionDeps {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  return {
    admin: admin.auth.admin,
    exchange: async (tokenHash) => {
      const anon = createClient(url, anonKey, { auth, global: SUPABASE_GLOBAL_OPTIONS });
      const { data, error } = await anon.auth.verifyOtp({ token_hash: tokenHash, type: "email" });
      const token = error ? undefined : data.session?.access_token;
      return token ? { token } : { detail: failureDetail(error) };
    },
    clientFor: (accessToken) => createClient(url, anonKey, {
      auth, global: { headers: { ...SUPABASE_GLOBAL_OPTIONS.headers, Authorization: `Bearer ${accessToken}` } },
    }),
  };
}
