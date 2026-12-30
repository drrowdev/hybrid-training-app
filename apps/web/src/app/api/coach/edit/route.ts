import { legacyRoute } from "@/lib/coach/planner-gate";
import { NextResponse } from "next/server";
import { replyStore } from "@/lib/coach/reply-store";
import { editRequest } from "@/lib/coach/edit-request";
import { todayYmd } from "@/lib/dates";
import { buildPersonalExport } from "@/lib/export/personal-export";
import { createAdmin, createClient, getAuthUser } from "@/lib/supabase/server";

export const maxDuration = 60;

/**
 * POST /api/coach/edit
 *
 * Changes a workout card the signed-in athlete was shown and has not saved: the new workout is a card of its own, held to the bounds and the catalog a workout is read under, and the card it replaces is not shown. Nothing is
 * saved to their sessions and no model is asked.
 */
export async function POST(request: Request) {
  const { data: { user } } = await getAuthUser();
  if (!user) return NextResponse.json({ kind: "signed_out" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  return legacyRoute(user.id, async () => {
    const own = await createClient();
    const admin = createAdmin();
    const { data: profile } = await own.from("profiles").select("timezone").eq("id", user.id).maybeSingle();
    const result = await editRequest({
      today: todayYmd(profile?.timezone ?? "UTC"),
      replies: replyStore(own, admin, user.id, process.env.SUPABASE_SERVICE_ROLE_KEY),
      readExport: async () => {
        const built = await buildPersonalExport(own, user);
        return built.ok ? { ok: true, payload: built.payload } : { ok: false };
      },
    }, await request.json().catch(() => null));
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
  });
}
