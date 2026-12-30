import { legacyRoute } from "@/lib/coach/planner-gate";
import { NextResponse } from "next/server";
import { coachStore } from "@/lib/coach/coach-store";
import { replyStore } from "@/lib/coach/reply-store";
import { swimPlanRequest } from "@/lib/coach/swim-plan-request";
import { courseSwimActions, swimPreviewer } from "@/lib/coach/swim-writer";
import { buildPersonalExport } from "@/lib/export/personal-export";
import { garminClientFor } from "@/lib/garmin/relay";
import { syncOwnerGarmin } from "@/lib/garmin/owner-sync";
import { garminStore } from "@/lib/garmin/store";
import { importPrivateSwimCourse, previewPrivateSwimCourse } from "@/lib/swim/course-actions";
import { privateSwimCourseAvailable } from "@/lib/swim/course-capability";
import { createAdmin, createClient, getAuthUser } from "@/lib/supabase/server";

/** A plan is one call of the model, which is given two minutes (`APP_CALL_TIMEOUT_MS`), so a slow one is reported as such before the function is stopped. */
export const maxDuration = 180;

/**
 * POST /api/coach/swim
 *
 * Sets up a swimming plan for the signed-in athlete, if they have a coach and have chosen to share, and keeps it for them to accept or decline; or, when it cannot choose a plan without it, keeps the questions to answer first. The swimming
 * module previews the plan with its own generator and writes it only when the athlete accepts it (`/api/coach/apply`). The athlete's export is read with their own client, so that row-level security scopes what the coach reads, and the proposal
 * is kept with it; only the coach's state and spend are the server's, and every call of the server's client is for this athlete. Nothing the athlete sees of their swimming is written.
 */
export async function POST() {
  const deadline = Date.now() + (maxDuration - 10) * 1000;
  const { data: { user } } = await getAuthUser();
  if (!user) return NextResponse.json({ kind: "signed_out" }, { status: 401 });
  return legacyRoute(user.id, async () => {
    // A plan is written when it is accepted, and only where writing is switched on (as for the weeks): it is not asked for where it could not be accepted.
    if (process.env.COACH_WRITE_WEEKS !== "1") return NextResponse.json({ kind: "not_set_up" }, { status: 503, headers: { "Cache-Control": "no-store" } });

    const own = await createClient();
    const { data: profile } = await own.from("profiles").select("timezone").eq("id", user.id).maybeSingle();
    const admin = createAdmin();
    const result = await swimPlanRequest({
      deadline,
      store: coachStore(admin, user.id),
      replies: replyStore(own, admin, user.id),
      freshen: () => syncOwnerGarmin({ env: process.env, userId: user.id, client: garminClientFor(process.env), store: garminStore(admin, user.id) }),
      readExport: async () => {
        const built = await buildPersonalExport(own, user);
        return built.ok ? { ok: true, payload: built.payload } : { ok: false };
      },
      env: process.env,
      previewSwim: swimPreviewer(courseSwimActions({ preview: previewPrivateSwimCourse, import: importPrivateSwimCourse })),
      swimAvailable: async () => privateSwimCourseAvailable(own),
      ...(typeof profile?.timezone === "string" ? { timezone: profile.timezone } : {}),
    });
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
  });
}
