import { z } from "zod";
import { parsePoolLengthInput } from "@hta/domain";
import { COMFORTABLE_METRES_MAX, SWIM_EXPERIENCE, SWIM_KIT, SWIM_STROKES, type SwimFactsChange } from "./swim-profile";
import { writeSwimFacts, type ProfileClient } from "./swim-profile-store";

const PAYLOAD = z.object({
  pool: z.object({ length: z.string().max(64), unit: z.enum(["m", "yd"]) }).nullable().optional(),
  strokes: z.array(z.enum(SWIM_STROKES)).max(SWIM_STROKES.length).nullable().optional(),
  equipment: z.array(z.enum(SWIM_KIT)).max(SWIM_KIT.length).nullable().optional(),
  experience: z.enum(SWIM_EXPERIENCE).nullable().optional(),
  comfortableMetres: z.number().int().min(0).max(COMFORTABLE_METRES_MAX).nullable().optional(),
}).strict();

/** The change a payload makes, or what is wrong with it, in words for the athlete. */
export function swimFactsChangeOf(payload: unknown): SwimFactsChange {
  const parsed = PAYLOAD.safeParse(payload);
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Those swimming details can't be saved.");
  const { pool, ...rest } = parsed.data;
  const change: SwimFactsChange = {};
  if (pool !== undefined) {
    if (pool === null) change.pool = null;
    else {
      const course = parsePoolLengthInput(pool.length, pool.unit);
      if (!course.ok) throw new Error(course.error.message);
      change.pool = course.value;
    }
  }
  if (rest.strokes !== undefined) change.strokes = rest.strokes;
  if (rest.equipment !== undefined) change.equipment = rest.equipment;
  if (rest.experience !== undefined) change.experience = rest.experience;
  if (rest.comfortableMetres !== undefined) change.comfortableMetres = rest.comfortableMetres;
  return change;
}

/** What the settings action does, with the athlete's own client and the day where they live, so that it can be exercised without a session. */
export async function performUpdateSwimProfile(payload: unknown, deps: { supabase: ProfileClient; userId: string; today: string }): Promise<void> {
  const change = swimFactsChangeOf(payload);
  if (Object.keys(change).length === 0) return;
  const written = await writeSwimFacts(deps.supabase, deps.userId, change, deps.today);
  if (!written.ok) throw new Error(written.reason === "unavailable" ? "Swimming details can't be saved yet." : "Couldn't save your swimming details. Try again.");
}
