import { legacyRoute } from "@/lib/coach/planner-gate";
/**
 * GET /api/cron/coach-week — lays out the coming week for the athlete without their pressing the button (ADR 0096). Triggered by Vercel Cron on Sunday evening, ten minutes after the weekly note (see `vercel.json`), when the
 * note has carried the plan to the week that starts the next day, with `Authorization: Bearer $CRON_SECRET` like the other cron routes. The athlete is the one named by `GARMIN_PERSONAL_USER_ID`, the application's one personal
 * account. The coach reads their export with their own client, from a session the service role asks for and ends, so that row-level security scopes the reads; the layout is kept with the same client, and only the state and spend
 * are the service role's.
 *
 * Nothing is asked of the model unless the plan has a week that has not begun and no layout was made for it: with no such week, or one already laid out, accepted or declined, the run finds nothing to do. The response carries a
 * status and a code only, and is not a success (500) unless the week is as it should be, so that Vercel shows a run that made nothing it should have.
 */
import { NextResponse } from "next/server";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { coachStore } from "@/lib/coach/coach-store";
import { failureDetail, ownerIdFromEnv } from "@/lib/coach/owner-session";
import { replyStore } from "@/lib/coach/reply-store";
import { runScheduledWeek } from "@/lib/coach/scheduled-week";
import { recordSchedule } from "@/lib/coach/scheduled-outcome";
import { courseSwimPreview, swimPreviewer } from "@/lib/coach/swim-writer";
import { buildPersonalExport } from "@/lib/export/personal-export";
import { garminClientFor } from "@/lib/garmin/relay";
import { syncOwnerGarmin } from "@/lib/garmin/owner-sync";
import { garminStore } from "@/lib/garmin/store";
import { SUPABASE_GLOBAL_OPTIONS } from "@/lib/observability/logging";
import { createAdmin } from "@/lib/supabase/server";
import { privateSwimCourseAvailable } from "@/lib/swim/course-capability";
import { preparePrivateSwimCourse } from "@/lib/swim/course-preview";
import { swimActionFailure } from "@/lib/swim/server-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Makes room for a successor swim plan before laying out the week. */
export const maxDuration = 300;

const AUTH = { autoRefreshToken: false, persistSession: false };

export async function GET(req: Request): Promise<Response> {
  const deadline = Date.now() + (maxDuration - 10) * 1000;
  const expected = process.env.CRON_SECRET;
  if (!expected || req.headers.get("authorization") !== `Bearer ${expected}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const userId = ownerIdFromEnv(process.env);
  if (!userId) return NextResponse.json({ ok: false, status: "no_owner" }, { status: 500 });
  return legacyRoute(userId, async () => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
    const admin = createAdmin();
    const result = await runScheduledWeek({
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
      keeping: async (session) => {
        const { data: profile } = await session.client.from("profiles").select("timezone").eq("id", userId).maybeSingle();
        return {
          replies: replyStore(session.client, admin, userId),
          ...(typeof profile?.timezone === "string" ? { timezone: profile.timezone } : {}),
          swim: {
            swimAvailable: () => privateSwimCourseAvailable(session.client),
            previewSwim: swimPreviewer({ preview: courseSwimPreview(async (form) => {
              try { return { ok: true, preview: (await preparePrivateSwimCourse(form, session)).preview }; }
              catch (error) { return swimActionFailure(error); }
            }) }),
          },
        };
      },
    });
    console.info(JSON.stringify({ event: "coach_week", ...result }));
    await recordSchedule(admin, userId, "week", result);
    return NextResponse.json(result, { status: result.ok ? 200 : 500, headers: { "Cache-Control": "no-store" } });
  }, true);
}
