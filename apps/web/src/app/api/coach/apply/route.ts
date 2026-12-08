import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { coachStore } from "@/lib/coach/coach-store";
import { replyStore } from "@/lib/coach/reply-store";
import { applyRequest } from "@/lib/coach/reply-request";
import { injuryWriter } from "@/lib/coach/injury-writer";
import { swimFactsWriter } from "@/lib/coach/swim-facts-writer";
import type { ProfileClient } from "@/lib/settings/swim-profile-store";
import { watchRulesFromIntake } from "@/lib/coach/intake";
import { runMatch } from "@/lib/coach/watch-match-run";
import { matchWriter } from "@/lib/coach/watch-match-writer";
import { weekWriter } from "@/lib/coach/week-writer";
import { courseSwimActions, swimWriter } from "@/lib/coach/swim-writer";
import { importPrivateSwimCourse, previewPrivateSwimCourse } from "@/lib/swim/course-actions";
import { workoutWriter } from "@/lib/coach/workout-writer";
import { todayYmd } from "@/lib/dates";
import { buildPersonalExport } from "@/lib/export/personal-export";
import { addCardioBlock, completeSessionResult } from "@/lib/sessions/actions";
import { createAdmin, createClient, getAuthUser } from "@/lib/supabase/server";

export const maxDuration = 60;

/** The pages that read the swimming facts in the athlete's profile. */
const SWIM_SETTINGS_PATHS = ["/app/settings", "/app/settings/swim", "/app/swim/setup"];

/**
 * POST /api/coach/apply
 *
 * Applies a proposal the signed-in athlete was shown: what it comes to is worked out again from the state as it is now, and it is kept, with the season, only if that is what they were shown
 * and nothing has changed since. No model is asked. A workout they told the coach is saved here, as a session of their own, and only here. An accepted week is written into their plan here when
 * `COACH_WRITE_WEEKS` is `1`.
 */
export async function POST(request: Request) {
  const { data: { user } } = await getAuthUser();
  if (!user) return NextResponse.json({ kind: "signed_out" }, { status: 401 });

  const own = await createClient();
  const admin = createAdmin();
  const { data: profile } = await own.from("profiles").select("timezone").eq("id", user.id).maybeSingle();
  const today = todayYmd(profile?.timezone ?? "UTC");
  const result = await applyRequest({
    today,
    store: coachStore(admin, user.id),
    replies: replyStore(own, admin, user.id, process.env.SUPABASE_SERVICE_ROLE_KEY),
    readExport: async () => {
      const built = await buildPersonalExport(own, user);
      return built.ok ? { ok: true, payload: built.payload } : { ok: false };
    },
    workouts: workoutWriter(own, user.id, { addCardioBlock, completeSessionResult }),
    // What they tell the coach of their injuries goes on their own injuries list.
    injuries: injuryWriter(own, user.id),
    // What they tell the coach of how they swim goes in their profile.
    swimFacts: swimFactsWriter(own as unknown as ProfileClient, user.id),
    // Off until it is switched on for the deployment: accepting a week then marks it and writes nothing.
    ...(process.env.COACH_WRITE_WEEKS === "1" ? { weeks: weekWriter(own, user.id), swims: swimWriter(own, user.id, courseSwimActions({ preview: previewPrivateSwimCourse, import: importPrivateSwimCourse }), () => today) } : {}),
  }, await request.json().catch(() => null));
  // A week added to their plan changes what Today, the plan and the programs show.
  if (result.body.kind === "applied" && result.body["written"] !== undefined) {
    // The runs and rides of the days gone by that the week now holds are marked done by the activities that did them, so they do not wait for the next time the app is opened.
    await runMatch({
      writer: matchWriter(own, user.id, workoutWriter(own, user.id, { addCardioBlock, completeSessionResult })),
      today,
      now: new Date(),
      rules: async () => {
        const state = await coachStore(admin, user.id).state();
        return state ? watchRulesFromIntake(state.intake) : [];
      },
    }).catch(() => null);
    revalidatePath("/app");
    revalidatePath("/app/plan");
    revalidatePath("/app/programs");
  }
  // What they told the coach of how they swim is in their profile, which Settings and the swimming setup read.
  if (result.body.kind === "applied" && result.body["swimFacts"] === true) for (const path of SWIM_SETTINGS_PATHS) revalidatePath(path);
  return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
}
