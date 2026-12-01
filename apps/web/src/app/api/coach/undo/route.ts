import { NextResponse } from "next/server";
import { coachStore } from "@/lib/coach/coach-store";
import { replyStore } from "@/lib/coach/reply-store";
import { undoRequest } from "@/lib/coach/undo-request";
import { deleteSession } from "@/lib/sessions/actions";
import { createAdmin, createClient, getAuthUser } from "@/lib/supabase/server";

export const maxDuration = 30;

/**
 * POST /api/coach/undo
 *
 * Puts back a change the signed-in athlete applied: a saved workout goes to the Trash, and a change to what they told the coach or to the season is taken back only while nothing has changed since. No model is asked.
 */
export async function POST(request: Request) {
  const { data: { user } } = await getAuthUser();
  if (!user) return NextResponse.json({ kind: "signed_out" }, { status: 401, headers: { "Cache-Control": "no-store" } });

  const own = await createClient();
  const admin = createAdmin();
  const result = await undoRequest({
    store: coachStore(admin, user.id),
    replies: replyStore(own, admin, user.id, process.env.SUPABASE_SERVICE_ROLE_KEY),
    removeSession: async (id) => {
      const form = new FormData();
      form.set("id", id);
      return (await deleteSession(form)).ok;
    },
  }, await request.json().catch(() => null));
  return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
}
