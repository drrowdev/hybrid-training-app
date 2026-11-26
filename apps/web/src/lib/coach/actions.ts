"use server";

import { revalidatePath } from "next/cache";
import { createAdmin, createClient, getAuthUser } from "@/lib/supabase/server";
import { DISMISSED_COOKIE, isRunId, SEEN_COOKIE, writeCoachCookie } from "./coach-cookies";
import { coachStore } from "./coach-store";
import { replyStore } from "./reply-store";

export type CoachActionResult = { ok: true } | { ok: false; error: string };

/**
 * Turns the coach on or off: the one choice to share the athlete's training data with the model provider. Only an athlete who has a coach can change it, so that no one can give themselves one.
 * The write is the server's, because the athlete has no right to write to the table: it is theirs to read and to erase.
 */
export async function setCoachSharing(next: boolean): Promise<CoachActionResult> {
  if (typeof next !== "boolean") return { ok: false, error: "Couldn't save. Try again." };
  const { data: { user } } = await getAuthUser();
  if (!user) return { ok: false, error: "Sign in again." };
  const store = coachStore(createAdmin(), user.id);
  try {
    if (!(await store.state())) return { ok: false, error: "There is no coach to turn on." };
    await store.saveState({ shared: next });
  } catch {
    return { ok: false, error: "Couldn't save. Try again." };
  }
  revalidatePath("/app/settings");
  revalidatePath("/app/coach");
  return { ok: true };
}

/** The athlete has opened this note. The shell is refreshed so that the dot on the tab goes. */
export async function markCoachSeen(noteId: string): Promise<void> {
  const { data: { user } } = await getAuthUser();
  if (!user || !isRunId(noteId)) return;
  await writeCoachCookie(SEEN_COOKIE, noteId);
  revalidatePath("/app", "layout");
}

/** The athlete has dismissed the suggestion in this note. */
export async function dismissCoachSuggestion(noteId: string): Promise<void> {
  const { data: { user } } = await getAuthUser();
  if (!user || !isRunId(noteId)) return;
  await writeCoachCookie(DISMISSED_COOKIE, noteId);
}

/** The athlete does not want a change the coach read from what they wrote. Only their own open proposal is decided, and what was decided is final. */
export async function dismissCoachReply(proposalId: string): Promise<void> {
  const { data: { user } } = await getAuthUser();
  if (!user || !isRunId(proposalId)) return;
  await replyStore(await createClient(), createAdmin(), user.id).decide(proposalId, "rejected");
  revalidatePath("/app/coach");
}
