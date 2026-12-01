import { NextResponse } from "next/server";
import { coachStore } from "@/lib/coach/coach-store";
import { replyStore } from "@/lib/coach/reply-store";
import { applyRequest } from "@/lib/coach/reply-request";
import { workoutWriter } from "@/lib/coach/workout-writer";
import { todayYmd } from "@/lib/dates";
import { buildPersonalExport } from "@/lib/export/personal-export";
import { addCardioBlock, completeSessionResult } from "@/lib/sessions/actions";
import { createAdmin, createClient, getAuthUser } from "@/lib/supabase/server";

export const maxDuration = 60;

/**
 * POST /api/coach/apply
 *
 * Applies a proposal the signed-in athlete was shown: what it comes to is worked out again from the state as it is now, and it is kept, with the season, only if that is what they were shown
 * and nothing has changed since. No model is asked. A workout they told the coach is saved here, as a session of their own, and only here.
 */
export async function POST(request: Request) {
  const { data: { user } } = await getAuthUser();
  if (!user) return NextResponse.json({ kind: "signed_out" }, { status: 401 });

  const own = await createClient();
  const admin = createAdmin();
  const { data: profile } = await own.from("profiles").select("timezone").eq("id", user.id).maybeSingle();
  const result = await applyRequest({
    today: todayYmd(profile?.timezone ?? "UTC"),
    store: coachStore(admin, user.id),
    replies: replyStore(own, admin, user.id, process.env.SUPABASE_SERVICE_ROLE_KEY),
    readExport: async () => {
      const built = await buildPersonalExport(own, user);
      return built.ok ? { ok: true, payload: built.payload } : { ok: false };
    },
    workouts: workoutWriter(own, user.id, { addCardioBlock, completeSessionResult }),
  }, await request.json().catch(() => null));
  return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
}
