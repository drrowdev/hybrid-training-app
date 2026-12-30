import { legacyRoute } from "@/lib/coach/planner-gate";
import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { coachStore } from "@/lib/coach/coach-store";
import { replyStore } from "@/lib/coach/reply-store";
import { injuryWriter } from "@/lib/coach/injury-writer";
import { swimFactsWriter } from "@/lib/coach/swim-facts-writer";
import type { ProfileClient } from "@/lib/settings/swim-profile-store";
import { courseSwimActions, swimWriter } from "@/lib/coach/swim-writer";
import { undoRequest } from "@/lib/coach/undo-request";
import { weekWriter } from "@/lib/coach/week-writer";
import { deleteSession } from "@/lib/sessions/actions";
import { changeSwimPlanStatus } from "@/lib/swim/actions";
import { importPrivateSwimCourse, previewPrivateSwimCourse } from "@/lib/swim/course-actions";
import { createAdmin, createClient, getAuthUser } from "@/lib/supabase/server";

export const maxDuration = 30;

/** The pages that read the swimming facts in the athlete's profile. */
const SWIM_SETTINGS_PATHS = ["/app/settings", "/app/settings/swim", "/app/swim/setup"];

/**
 * POST /api/coach/undo
 *
 * Puts back a change the signed-in athlete applied: a saved workout goes to the Trash, an accepted week goes out of their plan and an accepted swimming plan out of their calendar (where those are written, as they are accepted), and a change to
 * what they told the coach or to the season is taken back only while nothing has changed since. No model is asked.
 */
export async function POST(request: Request) {
  const { data: { user } } = await getAuthUser();
  if (!user) return NextResponse.json({ kind: "signed_out" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  return legacyRoute(user.id, async () => {
    const own = await createClient();
    const admin = createAdmin();
    const writing = process.env.COACH_WRITE_WEEKS === "1";
    const result = await undoRequest({
      store: coachStore(admin, user.id),
      replies: replyStore(own, admin, user.id, process.env.SUPABASE_SERVICE_ROLE_KEY),
      removeSession: async (id) => {
        const form = new FormData();
        form.set("id", id);
        return (await deleteSession(form)).ok;
      },
      injuries: injuryWriter(own, user.id),
      swimFacts: swimFactsWriter(own as unknown as ProfileClient, user.id),
      ...(writing ? {
        weeks: weekWriter(own, user.id),
        swims: swimWriter(own, user.id, courseSwimActions({ preview: previewPrivateSwimCourse, import: importPrivateSwimCourse, archive: (planId, revision) => changeSwimPlanStatus(planId, revision, "archived") })),
      } : {}),
    }, await request.json().catch(() => null));
    // What was taken out of their plan changes what Today, the plan, the programs and the swimming hub show.
    if (result.body.kind === "undone" && writing) {
      for (const path of ["/app", "/app/plan", "/app/programs", "/app/swim", "/app/coach"]) revalidatePath(path);
    }
    if (result.body.kind === "undone" && result.body["swimFacts"] === true) for (const path of SWIM_SETTINGS_PATHS) revalidatePath(path);
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
  });
}
