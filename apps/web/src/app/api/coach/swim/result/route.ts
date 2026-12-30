import { legacyRoute } from "@/lib/coach/planner-gate";
import { NextResponse } from "next/server";
import { todayYmd } from "@/lib/dates";
import { replyStore } from "@/lib/coach/reply-store";
import { settledSwims, swimResultFacts } from "@/lib/coach/swim-result-read";
import { swimResultRequest } from "@/lib/coach/swim-result-request";
import { swimResultWriter } from "@/lib/coach/swim-result-writer";
import { completeSwimWorkoutResult, startSwimWorkout } from "@/lib/swim/actions";
import { createAdmin, createClient, getAuthUser } from "@/lib/supabase/server";

export const maxDuration = 30;

/**
 * POST /api/coach/swim/result
 *
 * Records a swim of the signed-in athlete's watch as a swim of their swimming plan, with the effort they gave it, or puts it aside. What was swum is read again from the watch's record and the plan, and the swim is recorded with the
 * swimming module's own actions. No model is asked.
 */
export async function POST(request: Request) {
  const { data: { user } } = await getAuthUser();
  if (!user) return NextResponse.json({ kind: "signed_out" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  return legacyRoute(user.id, async () => {
    const own = await createClient();
    const { data: profile } = await own.from("profiles").select("timezone").eq("id", user.id).maybeSingle();
    const timeZone = typeof profile?.timezone === "string" && profile.timezone.length > 0 ? profile.timezone : "UTC";
    const today = todayYmd(timeZone);
    const replies = replyStore(own, createAdmin(), user.id, process.env.SUPABASE_SERVICE_ROLE_KEY);
    const result = await swimResultRequest(await request.json().catch(() => null), {
      facts: () => swimResultFacts(own, user.id, today, timeZone, settledSwims(replies, new Date())),
      today,
      writer: swimResultWriter(own, user.id, { start: startSwimWorkout, complete: completeSwimWorkoutResult }),
      replies,
      env: process.env,
    });
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
  });
}
