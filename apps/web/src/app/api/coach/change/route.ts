import { legacyRoute } from "@/lib/coach/planner-gate";
import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { coachStore } from "@/lib/coach/coach-store";
import { coachLabels } from "@/lib/coach/labels";
import { injuryWriter } from "@/lib/coach/injury-writer";
import { replyStore } from "@/lib/coach/reply-store";
import { changeRequest } from "@/lib/coach/reply-request";
import { swimFactsWriter } from "@/lib/coach/swim-facts-writer";
import type { ProfileClient } from "@/lib/settings/swim-profile-store";
import { todayYmd } from "@/lib/dates";
import { buildPersonalExport } from "@/lib/export/personal-export";
import { createAdmin, createClient, getAuthUser } from "@/lib/supabase/server";

/** A change to the events has the season drawn again by the coach, which is the long call (`APP_CALL_TIMEOUT_MS`); the rest takes a second. */
export const maxDuration = 180;

/** The pages that read the swimming facts in the athlete's profile. */
const SWIM_SETTINGS_PATHS = ["/app/settings", "/app/settings/swim", "/app/swim/setup"];

/**
 * POST /api/coach/change
 *
 * A change the signed-in athlete made with a form in the Coach view or on the season page: it is checked, applied and kept in one request, and the athlete is told what moved beside what they set. No model reads it; the coach draws the season
 * again for a change to the events. It can be put back with `/api/coach/undo` while nothing has changed since.
 */
export async function POST(request: Request) {
  const deadline = Date.now() + (maxDuration - 10) * 1000;
  const { data: { user } } = await getAuthUser();
  if (!user) return NextResponse.json({ kind: "signed_out" }, { status: 401 });
  return legacyRoute(user.id, async () => {
    const own = await createClient();
    const admin = createAdmin();
    const { data: profile } = await own.from("profiles").select("timezone, time_format, date_format").eq("id", user.id).maybeSingle();
    const result = await changeRequest({
      deadline,
      today: todayYmd(profile?.timezone ?? "UTC"),
      store: coachStore(admin, user.id),
      replies: replyStore(own, admin, user.id, process.env.SUPABASE_SERVICE_ROLE_KEY),
      readExport: async () => {
        const built = await buildPersonalExport(own, user);
        return built.ok ? { ok: true, payload: built.payload } : { ok: false };
      },
      env: process.env,
      day: coachLabels(profile ?? null).day,
      // What they set of their injuries goes on their own injuries list, and of how they swim in their profile.
      injuries: injuryWriter(own, user.id),
      swimFacts: swimFactsWriter(own as unknown as ProfileClient, user.id),
    }, await request.json().catch(() => null));
    if (result.body.kind === "applied" && result.body["swimFacts"] === true) for (const path of SWIM_SETTINGS_PATHS) revalidatePath(path);
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
  });
}
