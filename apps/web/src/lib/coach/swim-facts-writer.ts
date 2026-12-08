import { restoreSwimFacts, writeSwimSteps, type ProfileClient } from "../settings/swim-profile-store";
import type { SwimFactsStep } from "../settings/swim-profile";
import type { SwimFactsUndo } from "./undo";

export type SwimFactsWritten = { status: "written"; undo: SwimFactsUndo | null } | { status: "failed" };
export type SwimFactsUndone = { status: "undone" } | { status: "changed" } | { status: "failed" };

/** Keeps what the athlete told the coach of how they swim in their profile, and puts it back. */
export type SwimFactsWriter = {
  write(steps: readonly SwimFactsStep[]): Promise<SwimFactsWritten>;
  undo(undo: SwimFactsUndo): Promise<SwimFactsUndone>;
};

/**
 * Writes what an accepted reading says of their swimming to their own profile with their own client, so that row-level security scopes the write to them and a fact is the fact Settings would keep. What is returned is what it takes to put the
 * profile back, and only when this call changed it: facts that were already as asked change nothing and leave nothing to take back. Where the database has no place for the facts yet, nothing is written and nothing is taken back.
 */
export function swimFactsWriter(own: ProfileClient, userId: string): SwimFactsWriter {
  return {
    async write(steps) {
      try {
        const written = await writeSwimSteps(own, userId, steps);
        if (!written.ok) return written.reason === "unavailable" ? { status: "written", undo: null } : { status: "failed" };
        return { status: "written", undo: written.changed ? { before: written.before, left: written.after } : null };
      } catch {
        return { status: "failed" };
      }
    },

    async undo(undo) {
      try {
        const back = await restoreSwimFacts(own, userId, undo.left, undo.before);
        return back === "restored" ? { status: "undone" } : { status: back };
      } catch {
        return { status: "failed" };
      }
    },
  };
}
