import { NextResponse } from "next/server";
import { coachStore } from "@/lib/coach/coach-store";
import { coachLabels } from "@/lib/coach/labels";
import { replyStore } from "@/lib/coach/reply-store";
import { tellRequest } from "@/lib/coach/reply-request";
import { buildPersonalExport } from "@/lib/export/personal-export";
import { createAdmin, createClient, getAuthUser } from "@/lib/supabase/server";

/** A reply takes a few seconds; the model is given two minutes (`APP_CALL_TIMEOUT_MS`), so a slow one is reported as such before the function is stopped. */
export const maxDuration = 180;

/**
 * POST /api/coach/tell
 *
 * Reads what the signed-in athlete wrote to the coach into changes, and keeps what they come to for the page to show. It changes nothing in their plan. The browser is told what happened and which
 * proposal was made, never what was written or what was read of it. The athlete's own client reads their export and keeps the conversation, so that row-level security scopes both; the state is
 * the server's to read and, when a change is applied, to write.
 */
export async function POST(request: Request) {
  const deadline = Date.now() + (maxDuration - 10) * 1000;
  const { data: { user } } = await getAuthUser();
  if (!user) return NextResponse.json({ kind: "signed_out" }, { status: 401 });

  const own = await createClient();
  const admin = createAdmin();
  const { data: profile } = await own.from("profiles").select("timezone, time_format, date_format").eq("id", user.id).maybeSingle();
  const result = await tellRequest({
    deadline,
    store: coachStore(admin, user.id),
    replies: replyStore(own, admin, user.id, process.env.SUPABASE_SERVICE_ROLE_KEY),
    readExport: async () => {
      const built = await buildPersonalExport(own, user);
      return built.ok ? { ok: true, payload: built.payload } : { ok: false };
    },
    env: process.env,
    day: coachLabels(profile ?? null).day,
  }, await request.json().catch(() => null));
  return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
}
