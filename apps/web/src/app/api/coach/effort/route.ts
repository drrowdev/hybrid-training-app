import { legacyRoute } from "@/lib/coach/planner-gate";
import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { todayYmd } from "@/lib/dates";
import { coachStore } from "@/lib/coach/coach-store";
import { askedEfforts } from "@/lib/coach/effort-read";
import { effortRequest } from "@/lib/coach/effort-request";
import { watchRulesFromIntake } from "@/lib/coach/intake";
import { replyStore } from "@/lib/coach/reply-store";
import { createAdmin, createClient, getAuthUser } from "@/lib/supabase/server";

export const maxDuration = 30;

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * POST /api/coach/effort
 *
 * Keeps the effort the signed-in athlete gave a run or ride of their watch, or puts the ones asked about aside. What can be rated is read again with their own client and the run or ride must be one of them. A rating writes only
 * what the app keeps of it: no model is asked and nothing of the plan changes, so it needs nothing but the coach being on.
 */
export async function POST(request: Request) {
  const { data: { user } } = await getAuthUser();
  if (!user) return NextResponse.json({ kind: "signed_out" }, { status: 401, headers: NO_STORE });
  return legacyRoute(user.id, async () => {
    const own = await createClient();
    const { data: profile } = await own.from("profiles").select("timezone").eq("id", user.id).maybeSingle();
    const timeZone = typeof profile?.timezone === "string" && profile.timezone.length > 0 ? profile.timezone : "UTC";
    const today = todayYmd(timeZone);
    const state = await coachStore(own, user.id).state().catch(() => null);
    const replies = replyStore(own, createAdmin(), user.id, process.env.SUPABASE_SERVICE_ROLE_KEY);
    const result = await effortRequest(await request.json().catch(() => null), {
      shared: state?.shared === true,
      // Whatever can be rated now, not only the few shown: more may have come in since the page was drawn.
      asked: () => askedEfforts(own, user.id, today, timeZone, state ? watchRulesFromIntake(state.intake) : undefined, replies, Infinity),
      replies,
    });
    if (result.status === 200) revalidatePath("/app/coach");
    return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
  });
}
