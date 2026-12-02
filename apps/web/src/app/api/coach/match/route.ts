import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { coachStore } from "@/lib/coach/coach-store";
import { watchRulesFromIntake } from "@/lib/coach/intake";
import { runMatch } from "@/lib/coach/watch-match-run";
import { matchWriter } from "@/lib/coach/watch-match-writer";
import { workoutWriter } from "@/lib/coach/workout-writer";
import { todayYmd } from "@/lib/dates";
import { addCardioBlock, completeSessionResult } from "@/lib/sessions/actions";
import { createAdmin, createClient, getAuthUser } from "@/lib/supabase/server";

export const maxDuration = 60;

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * POST /api/coach/match
 *
 * Marks the signed-in athlete's planned cardio sessions of the coach's done by the watch activities that did them: a ride the coach planned for a day, and the ride the watch recorded that day. It is the athlete's own
 * client that writes, because completing a session is done as them. No model is asked, and with no planned session waiting it reads one table.
 */
export async function POST() {
  const { data: { user } } = await getAuthUser();
  if (!user) return NextResponse.json({ kind: "signed_out" }, { status: 401, headers: NO_STORE });

  const own = await createClient();
  const { data: profile } = await own.from("profiles").select("timezone").eq("id", user.id).maybeSingle();
  const result = await runMatch({
    writer: matchWriter(own, user.id, workoutWriter(own, user.id, { addCardioBlock, completeSessionResult })),
    today: todayYmd(profile?.timezone ?? "UTC"),
    now: new Date(),
    rules: async () => {
      const state = await coachStore(createAdmin(), user.id).state();
      return state ? watchRulesFromIntake(state.intake) : [];
    },
  });
  if (result.status === "failed") return NextResponse.json({ kind: "failed" }, { status: 503, headers: NO_STORE });
  if (result.status === "matched" && result.linked.length > 0) {
    revalidatePath("/app");
    revalidatePath("/app/plan");
    revalidatePath("/app/programs");
    revalidatePath("/app/stats");
  }
  const body = result.status === "matched" ? { kind: "matched", linked: result.linked.length, failed: result.failed } : { kind: "none" };
  return NextResponse.json(body, { headers: NO_STORE });
}
