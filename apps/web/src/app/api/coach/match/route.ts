import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { coachStore } from "@/lib/coach/coach-store";
import { watchRulesFromIntake } from "@/lib/coach/intake";
import { replyStore } from "@/lib/coach/reply-store";
import { recordClearSwims } from "@/lib/coach/swim-result-auto";
import { settledSwims, swimResultFacts } from "@/lib/coach/swim-result-read";
import { swimResultWriter } from "@/lib/coach/swim-result-writer";
import { runMatch } from "@/lib/coach/watch-match-run";
import { legacyWork } from "@/lib/coach/planner-gate";
import { matchWriter } from "@/lib/coach/watch-match-writer";
import { workoutWriter } from "@/lib/coach/workout-writer";
import { todayYmd } from "@/lib/dates";
import { garminClientFor } from "@/lib/garmin/relay";
import { OPEN_SYNC_BUDGET_MS, OPEN_SYNC_FAILED_GAP_MS, OPEN_SYNC_GAP_MS, syncOwnerGarmin } from "@/lib/garmin/owner-sync";
import { garminStore } from "@/lib/garmin/store";
import { addCardioBlock, completeSessionResult } from "@/lib/sessions/actions";
import { completeSwimWorkoutResult, startSwimWorkout } from "@/lib/swim/actions";
import { createAdmin, createClient, getAuthUser } from "@/lib/supabase/server";

export const maxDuration = 60;

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * POST /api/coach/match
 *
 * First brings the athlete's Garmin activities up to date (not again within a few minutes of the last sync), since the daily sync is in the morning. Then marks the signed-in athlete's planned cardio sessions of the coach's done by the watch activities that did them: a ride the coach planned for a day, and the ride the watch recorded that day. And records the watch swims that can
 * only be one swim of their swimming plan as the results of it (`recordClearSwims`); a swim that could be taken for another is left to the athlete on the Coach page. It is the athlete's own client that writes, because completing a
 * session is done as them. No model is asked, and with no planned session waiting it reads one table for the rides and runs. The answer says, as `sync`, whether Garmin was asked in this request and how that ended, so that the page is shown again after a sync that ran.
 */
export async function POST() {
  const { data: { user } } = await getAuthUser();
  if (!user) return NextResponse.json({ kind: "signed_out" }, { status: 401, headers: NO_STORE });

  const own = await createClient();
  const { data: profile } = await own.from("profiles").select("timezone").eq("id", user.id).maybeSingle();
  const timeZone = typeof profile?.timezone === "string" && profile.timezone.length > 0 ? profile.timezone : "UTC";
  const today = todayYmd(timeZone);
  // What the watch recorded since the morning's sync is read from Garmin first, so that it can be matched and recorded now. A sync that could not be made is not a reason to leave the rest undone: the matching reads what is stored.
  const synced = await syncOwnerGarmin({
    env: process.env, userId: user.id, client: garminClientFor(process.env), store: garminStore(createAdmin(), user.id), minGapMs: OPEN_SYNC_GAP_MS, failedGapMs: OPEN_SYNC_FAILED_GAP_MS, budgetMs: OPEN_SYNC_BUDGET_MS,
  });
  // Said only when Garmin was asked in this request, so that the page is shown again for a sync that ran and not for one left alone within the gap.
  const sync = synced.ran ? { sync: synced.ok ? "ok" : "failed" } as const : {};
  const result = await legacyWork(user.id, () => runMatch({
    writer: matchWriter(own, user.id, workoutWriter(own, user.id, { addCardioBlock, completeSessionResult })),
    today,
    now: new Date(),
    rules: async () => {
      const state = await coachStore(createAdmin(), user.id).state();
      return state ? watchRulesFromIntake(state.intake) : [];
    },
  })) ?? { status: "none" as const };
  // The swims are the swimming module's and are recorded whatever came of the rides and runs; a swim that could not be recorded is not a reason to say the rest failed.
  const replies = replyStore(own, createAdmin(), user.id, process.env.SUPABASE_SERVICE_ROLE_KEY);
  const swims = await recordClearSwims({
    facts: () => swimResultFacts(own, user.id, today, timeZone, settledSwims(replies, new Date())),
    today,
    writer: swimResultWriter(own, user.id, { start: startSwimWorkout, complete: completeSwimWorkoutResult }),
    replies,
    env: process.env,
  }).catch(() => ({ recorded: 0 }));
  if (result.status === "failed" && swims.recorded === 0) return NextResponse.json({ kind: "failed", ...sync }, { status: 503, headers: NO_STORE });
  if ((result.status === "matched" && result.linked.length > 0) || swims.recorded > 0) {
    revalidatePath("/app");
    revalidatePath("/app/plan");
    revalidatePath("/app/programs");
    revalidatePath("/app/stats");
    if (swims.recorded > 0) revalidatePath("/app/coach");
  }
  const body = result.status === "matched" ? { kind: "matched", linked: result.linked.length, failed: result.failed, swims: swims.recorded, ...sync } : { kind: "none", swims: swims.recorded, ...sync };
  return NextResponse.json(body, { headers: NO_STORE });
}
