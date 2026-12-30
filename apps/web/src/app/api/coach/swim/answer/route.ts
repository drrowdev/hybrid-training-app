import { legacyRoute } from "@/lib/coach/planner-gate";
import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { coachStore } from "@/lib/coach/coach-store";
import { replyStore } from "@/lib/coach/reply-store";
import { swimAnswerRequest } from "@/lib/coach/swim-answer";
import { createAdmin, createClient, getAuthUser } from "@/lib/supabase/server";

export const maxDuration = 30;

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * POST /api/coach/swim/answer
 *
 * Keeps the signed-in athlete's answers to the coach's questions about how they swim (how far they swim without stopping, their strokes, their equipment and their level) as their words, in the forms the swimming plan reads. They are chosen in
 * a form and not written, so no model is asked to read them.
 */
export async function POST(request: Request) {
  const { data: { user } } = await getAuthUser();
  if (!user) return NextResponse.json({ kind: "signed_out" }, { status: 401, headers: NO_STORE });
  return legacyRoute(user.id, async () => {
    const own = await createClient();
    const admin = createAdmin();
    const result = await swimAnswerRequest(await request.json().catch(() => null), { store: coachStore(admin, user.id), replies: replyStore(own, admin, user.id) });
    if (result.status === 200) revalidatePath("/app/coach");
    return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
  });
}
