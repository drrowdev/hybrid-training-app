"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createAdmin, createClient, getAuthUser } from "@/lib/supabase/server";
import { ownerIdFromEnv } from "./owner-session";
import { journalStore, JournalConflict } from "./head-coach-journal";
import { startHeadWorkout, WorkoutUnavailable } from "./head-coach-workouts";

export async function startWorkout(id: string, from: "today" | "plan" | "coach" | "training"): Promise<void> {
  const { data: { user } } = await getAuthUser();
  if (!user) redirect("/login");
  if (user.id !== ownerIdFromEnv(process.env) || process.env.HEAD_COACH_ENABLED !== "1") redirect("/app/settings");
  const own = await createClient();
  let sessionId: string;
  try {
    sessionId = await startHeadWorkout(own, journalStore(own, createAdmin, user.id), user.id, id, new Date());
  } catch (error) {
    if (!(error instanceof JournalConflict || error instanceof WorkoutUnavailable))
      console.error(JSON.stringify({ event: "head_coach_start_failed" }));
    const code = error instanceof WorkoutUnavailable ? error.code : error instanceof JournalConflict ? "changed" : "failed";
    redirect(`/app/coach/workout/${encodeURIComponent(id)}?error=${code}&from=${from === "coach" || from === "training" || from === "today" ? from : "plan"}`);
  }
  revalidatePath("/app");
  revalidatePath("/app/plan");
  redirect(`/app/sessions/${sessionId}?from=${from === "plan" || from === "coach" || from === "training" ? from : "today"}`);
}
