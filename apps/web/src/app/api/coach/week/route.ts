import { legacyRoute } from "@/lib/coach/planner-gate";
import { NextResponse } from "next/server";
import { courseSwimActions, swimPreviewer } from "@/lib/coach/swim-writer";
import { importPrivateSwimCourse, previewPrivateSwimCourse } from "@/lib/swim/course-actions";
import { privateSwimCourseAvailable } from "@/lib/swim/course-capability";
import { coachStore } from "@/lib/coach/coach-store";
import { replyStore } from "@/lib/coach/reply-store";
import { weekLayoutRequest } from "@/lib/coach/week-layout-request";
import { buildPersonalExport } from "@/lib/export/personal-export";
import { garminClientFor } from "@/lib/garmin/relay";
import { syncOwnerGarmin } from "@/lib/garmin/owner-sync";
import { garminStore } from "@/lib/garmin/store";
import { createAdmin, createClient, getAuthUser } from "@/lib/supabase/server";

/** A layout is one call of the model, which is given two minutes (`APP_CALL_TIMEOUT_MS`), so a slow one is reported as such before the function is stopped. */
export const maxDuration = 180;

/**
 * POST /api/coach/week
 *
 * Lays out the plan's first week, day by day, for the signed-in athlete, if they have a coach and have chosen to share, and keeps it for them to accept or decline. When they accepted a layout of the week already, asking again lays it out once more as a proposal beside it. The athlete's export is read with their own client, so that
 * row-level security scopes what the coach reads, and the layout is kept with it; only the coach's state and spend are the server's, and every call of the server's client is for this athlete. Nothing the athlete sees of their
 * plan is written.
 */
export async function POST() {
  const deadline = Date.now() + (maxDuration - 10) * 1000;
  const { data: { user } } = await getAuthUser();
  if (!user) return NextResponse.json({ kind: "signed_out" }, { status: 401 });
  return legacyRoute(user.id, async () => {
    const own = await createClient();
    const { data: profile } = await own.from("profiles").select("timezone").eq("id", user.id).maybeSingle();
    const admin = createAdmin();
    const result = await weekLayoutRequest({
      deadline,
      store: coachStore(admin, user.id),
      replies: replyStore(own, admin, user.id),
      freshen: () => syncOwnerGarmin({ env: process.env, userId: user.id, client: garminClientFor(process.env), store: garminStore(admin, user.id) }),
      readExport: async () => {
        const built = await buildPersonalExport(own, user);
        return built.ok ? { ok: true, payload: built.payload } : { ok: false };
      },
      env: process.env,
      scheduledSwim: {
        previewSwim: swimPreviewer(courseSwimActions({ preview: previewPrivateSwimCourse, import: importPrivateSwimCourse })),
        swimAvailable: async () => privateSwimCourseAvailable(own),
      },
      again: true,
      ...(typeof profile?.timezone === "string" ? { timezone: profile.timezone } : {}),
    });
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
  });
}
