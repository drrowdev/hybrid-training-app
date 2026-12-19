/**
 * GET /api/cron/coach-note — writes the athlete's weekly note without their pressing the button (ADR 0096). Triggered by Vercel Cron on Sunday evening (see `vercel.json`), when the week of
 * the plan is over and the plan starts the next day, with `Authorization: Bearer $CRON_SECRET` like the other cron routes. The athlete is the one named by `GARMIN_PERSONAL_USER_ID`, the
 * application's one personal account. The coach reads their export with their own client, from a session the service role asks for and ends, so that row-level security scopes the reads; the
 * run is kept with the service role, the only role the coach's tables accept writes from.
 *
 * Nothing is asked of the model unless a week of the plan is over and the athlete has chosen to share, and a day has one note, so a note the athlete wrote themselves is found done.
 * The response carries a status and a code only, and is not a success (500) unless the week is as it should be, so that Vercel shows a run that wrote nothing it should have.
 */
import { NextResponse } from "next/server";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { coachStore } from "@/lib/coach/coach-store";
import { coachLabels } from "@/lib/coach/labels";
import { failureDetail, ownerIdFromEnv } from "@/lib/coach/owner-session";
import { replyStore } from "@/lib/coach/reply-store";
import { runScheduledNote } from "@/lib/coach/scheduled-note";
import { recordSchedule } from "@/lib/coach/scheduled-outcome";
import { buildPersonalExport } from "@/lib/export/personal-export";
import { garminClientFor } from "@/lib/garmin/relay";
import { syncOwnerGarmin } from "@/lib/garmin/owner-sync";
import { garminStore } from "@/lib/garmin/store";
import { SUPABASE_GLOBAL_OPTIONS } from "@/lib/observability/logging";
import { createAdmin } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** A note takes about half a minute; the model is given two minutes (`APP_CALL_TIMEOUT_MS`), as it is when the athlete asks for one. */
export const maxDuration = 180;

const AUTH = { autoRefreshToken: false, persistSession: false };

export async function GET(req: Request): Promise<Response> {
  const deadline = Date.now() + (maxDuration - 10) * 1000;
  const expected = process.env.CRON_SECRET;
  if (!expected || req.headers.get("authorization") !== `Bearer ${expected}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const userId = ownerIdFromEnv(process.env);
  if (!userId) return NextResponse.json({ ok: false, status: "no_owner" }, { status: 500 });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  const admin = createAdmin();
  const result = await runScheduledNote({
    deadline,
    userId,
    session: {
      admin: admin.auth.admin,
      exchange: async (tokenHash) => {
        const anon = createSupabaseClient(url, anonKey, { auth: AUTH, global: SUPABASE_GLOBAL_OPTIONS });
        const { data, error } = await anon.auth.verifyOtp({ token_hash: tokenHash, type: "email" });
        const token = error ? undefined : data.session?.access_token;
        return token ? { token } : { detail: failureDetail(error) };
      },
      clientFor: (accessToken) =>
        createSupabaseClient(url, anonKey, {
          auth: AUTH,
          global: { headers: { ...SUPABASE_GLOBAL_OPTIONS.headers, Authorization: `Bearer ${accessToken}` } },
        }),
    },
    store: coachStore(admin, userId),
    freshen: () => syncOwnerGarmin({ env: process.env, userId, client: garminClientFor(process.env), store: garminStore(admin, userId) }),
    readExport: async (session) => {
      const built = await buildPersonalExport(session.client, session.user);
      return built.ok ? { ok: true, payload: built.payload } : { ok: false };
    },
    env: process.env,
    proposing: async (session) => {
      const { data: profile } = await session.client.from("profiles").select("timezone, time_format, date_format").eq("id", userId).maybeSingle();
      return { replies: replyStore(session.client, admin, userId), day: coachLabels(profile ?? null).day, ...(typeof profile?.timezone === "string" ? { timezone: profile.timezone } : {}) };
    },
  });
  console.info(JSON.stringify({ event: "coach_note", ...result }));
  await recordSchedule(admin, userId, "note", result);
  return NextResponse.json(result, { status: result.ok ? 200 : 500, headers: { "Cache-Control": "no-store" } });
}
