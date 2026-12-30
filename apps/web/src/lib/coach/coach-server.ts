import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type { CoachRunView, StoredNote } from "./coach-state";
import { coachStore } from "./coach-store";
import { headSelected } from "./planner-gate";

export type CoachSummary = {
  /** The athlete has chosen to share, so the coach can be written to. */
  shared: boolean;
  /** The newest finished note. */
  latest: (CoachRunView & { note: StoredNote }) | null;
};

/**
 * Whether there is a coach for this athlete, and its newest note: what the shell and Today need. It is null when there is no coach, whether the athlete has not been given one or the
 * database has not been migrated yet: this repo deploys the app before the database, and a coach that is not there must not take the rest of the application with it. Read once per request.
 */
export const coachSummary = cache(async (userId: string): Promise<CoachSummary | null> => {
  try {
    const client = await createClient();
    const { data, error } = await client.from("coach_state").select("shared").eq("user_id", userId).maybeSingle();
    if (error || !data) return null;
    if (await headSelected(userId)) return { shared: data["shared"] === true, latest: null };
    const [latest] = await coachStore(client, userId).notes(1);
    return { shared: data["shared"] === true, latest: latest ?? null };
  } catch {
    return null;
  }
});
