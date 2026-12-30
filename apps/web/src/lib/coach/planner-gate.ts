import { cache } from "react";
import { createAdmin, createClient } from "@/lib/supabase/server";
import { journalStore, plannerOf, withLegacy } from "./head-coach-journal";
import { COACH_PROGRAM_ID } from "@hta/domain";
import type { Prescription } from "@hta/db";

export const selectedJournal = cache(async (userId: string) =>
  journalStore(await createClient(), createAdmin, userId).read());

export async function headSelected(userId: string) {
  return plannerOf(await selectedJournal(userId)) === "head";
}

export function legacyWorkout(planned: { prescription?: Prescription | null; training_blocks?: unknown }) {
  const block: unknown = Array.isArray(planned.training_blocks) ? planned.training_blocks[0] : planned.training_blocks;
  return !!planned.prescription?.meta?.coachSession ||
    (!!block && typeof block === "object" && "program_id" in block && block.program_id === COACH_PROGRAM_ID);
}

export async function legacyWork<T>(userId: string, run: (selection: string | null) => Promise<T>, scheduled = false) {
  const reader = scheduled ? createAdmin() : await createClient();
  return withLegacy(journalStore(reader, createAdmin, userId), run);
}

export async function legacyRoute(userId: string, run: (selection: string | null) => Promise<Response>, scheduled = false) {
  return await legacyWork(userId, run, scheduled) ?? Response.json(
    scheduled ? { ok: true, status: "inactive" } : { kind: "build_stale" },
    { status: scheduled ? 200 : 409, headers: { "Cache-Control": "no-store" } },
  );
}
