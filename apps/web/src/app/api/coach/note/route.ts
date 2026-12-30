import { legacyRoute } from "@/lib/coach/planner-gate";
import { NextResponse } from "next/server";
import { writeNoteRequest } from "@/lib/coach/write-note-request";
import { coachStore } from "@/lib/coach/coach-store";
import { coachLabels } from "@/lib/coach/labels";
import { replyStore } from "@/lib/coach/reply-store";
import { buildPersonalExport } from "@/lib/export/personal-export";
import { garminClientFor } from "@/lib/garmin/relay";
import { syncOwnerGarmin } from "@/lib/garmin/owner-sync";
import { garminStore } from "@/lib/garmin/store";
import { createAdmin, createClient, getAuthUser } from "@/lib/supabase/server";

/** A note takes about half a minute; the model is given two minutes (`APP_CALL_TIMEOUT_MS`), so a slow one is reported as such before the function is stopped. */
export const maxDuration = 180;

/**
 * POST /api/coach/note
 *
 * Writes this week's note for the signed-in athlete, if they have a coach and have chosen to share. The athlete's export is read with their own client, so that row-level security scopes what the
 * coach reads; the run is kept with the server's, which is the only client that may write the coach's tables, and every call of it is for this athlete.
 */
export async function POST() {
  const deadline = Date.now() + (maxDuration - 10) * 1000;
  const { data: { user } } = await getAuthUser();
  if (!user) return NextResponse.json({ kind: "signed_out" }, { status: 401 });
  return legacyRoute(user.id, async () => {
    const own = await createClient();
    const { data: profile } = await own.from("profiles").select("timezone, time_format, date_format").eq("id", user.id).maybeSingle();
    const admin = createAdmin();
    const labels = coachLabels(profile ?? null);
    const result = await writeNoteRequest({
      deadline,
      store: coachStore(admin, user.id),
      freshen: () => syncOwnerGarmin({ env: process.env, userId: user.id, client: garminClientFor(process.env), store: garminStore(admin, user.id) }),
      readExport: async () => {
        const built = await buildPersonalExport(own, user);
        return built.ok ? { ok: true, payload: built.payload } : { ok: false };
      },
      env: process.env,
      weekday: labels.weekday,
      proposing: { replies: replyStore(own, admin, user.id), day: labels.day, ...(typeof profile?.timezone === "string" ? { timezone: profile.timezone } : {}) },
    });
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
  });
}
