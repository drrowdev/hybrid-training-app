import { legacyRoute } from "@/lib/coach/planner-gate";
import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { replyStore } from "@/lib/coach/reply-store";
import { effortsAsked, swimProgressionRead } from "@/lib/coach/swim-progression-read";
import { swimProgressionRequest } from "@/lib/coach/swim-progression-request";
import { decideSwimProposal, editSwimResult } from "@/lib/swim/actions";
import { createAdmin, createClient, getAuthUser } from "@/lib/supabase/server";

export const maxDuration = 30;

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * POST /api/coach/swim/progression
 *
 * Gives the signed-in athlete's swims of the week just ended an effort, puts that question aside, or decides on the swimming module's recommendation for the week ahead. The week or recommendation is read again with their own client
 * and must be the one the page showed; the effort is given and the recommendation decided with the swimming module's own actions. No model is asked.
 */
export async function POST(request: Request) {
  const { data: { user } } = await getAuthUser();
  if (!user) return NextResponse.json({ kind: "signed_out" }, { status: 401, headers: NO_STORE });
  return legacyRoute(user.id, async () => {
    const own = await createClient();
    const replies = replyStore(own, createAdmin(), user.id, process.env.SUPABASE_SERVICE_ROLE_KEY);
    const result = await swimProgressionRequest(await request.json().catch(() => null), {
      read: () => swimProgressionRead(own, user.id, effortsAsked(replies, new Date())),
      actions: {
        edit: editSwimResult,
        decide: (planId, revision, proposalId, choice) => decideSwimProposal(planId, revision, proposalId, choice),
      },
      replies,
      env: process.env,
    });
    if (result.status === 200) revalidatePath("/app/coach");
    return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
  });
}
