import type { CoachRunView, StoredNote } from "./coach-state";
import { CoachStateChanged, type CoachStore } from "./coach-store";
import type { Conversation } from "./conversation";
import { exportDay } from "./effort-facts";
import type { WatchRecord } from "./garmin-health";
import type { KeptLayout } from "./week-layout";
import type { StoredEffort } from "./reply-store";
import type { AnsweredChange } from "./weekly-note";
import { writeWeekNote, type Ask, type WeekNoteResult } from "./week-run";

export type RunOutcome =
  /** The note was written and kept with the roadmap it was written with, as the run `id`. */
  | { kind: "written"; id: string; note: StoredNote; costUsd: number }
  /** Another request already has the day's note, running or done; this one asked nothing. */
  | { kind: "already"; run: CoachRunView }
  /** Nothing was asked of the model, and nothing is kept or left running. */
  | { kind: "nothing_new" }
  | { kind: "stopped"; reason: "no_state" | "no_date" | Extract<WeekNoteResult, { status: "stopped" }>["reason"]; detail: string[] }
  /** The run is kept as failed, with a code that names the failure and what the call cost. */
  | { kind: "failed"; code: string; costUsd: number };

/**
 * Writes this week's note for one athlete from their export, and keeps it. The day is claimed first, so that two requests do not both ask the model, and a claim that comes to nothing is
 * given up. The note and the roadmap it was written with are kept together, so a week is never carried forward without its note. The export must have been read with the athlete's own client.
 */
export async function runWeekNote(input: { store: CoachStore; raw: Record<string, unknown>; ask: Ask; now?: Date; answered?: readonly AnsweredChange[]; conversation?: Conversation | null; layouts?: readonly KeptLayout[]; record?: WatchRecord; efforts?: readonly StoredEffort[]; /** What the calls of this run have been billed so far, which a run that failed after being billed is recorded with. */ billed?: () => number }): Promise<RunOutcome> {
  const { store, raw, ask } = input;
  const billed = () => input.billed?.() ?? 0;
  const state = await store.state();
  if (!state) return { kind: "stopped", reason: "no_state", detail: [] };
  if (state.storagePending) return { kind: "failed", code: "not_kept", costUsd: 0 };
  const expected = state.updatedAt;
  const day = exportDay(raw);
  if (!day) return { kind: "stopped", reason: "no_date", detail: [] };

  const claim = await store.claim(day, input.now);
  if (!claim.claimed) return { kind: "already", run: claim.run };

  let result: WeekNoteResult;
  try {
    result = await writeWeekNote({ raw, state, ask, ...(input.answered ? { answered: input.answered } : {}), ...(input.conversation ? { conversation: input.conversation } : {}), ...(input.layouts ? { layouts: input.layouts } : {}), ...(input.record ? { record: input.record } : {}), ...(input.efforts ? { efforts: input.efforts } : {}) });
  } catch {
    await store.fail(claim.id, "error", billed());
    return { kind: "failed", code: "error", costUsd: billed() };
  }

  switch (result.status) {
    case "nothing_new":
      await store.release(claim.id);
      return { kind: "nothing_new" };
    case "stopped":
      await store.release(claim.id);
      return { kind: "stopped", reason: result.reason, detail: result.detail };
    case "failed": {
      // A reply that was billed and then not used (empty, or cut short) cost what it cost.
      const costUsd = Math.max(result.costUsd, billed());
      await store.fail(claim.id, result.code, costUsd);
      return { kind: "failed", code: result.code, costUsd };
    }
    case "done":
      try {
        if (!expected) throw new CoachStateChanged("Missing Coach version.");
        await store.finish(claim.id, result.note, result.costUsd, result.roadmap, expected);
      } catch (error) {
        if (error instanceof CoachStateChanged) {
          await store.fail(claim.id, "state_changed", result.costUsd);
          return { kind: "failed", code: "state_changed", costUsd: result.costUsd };
        }
        // What was asked cost what it cost, kept or not; the roadmap was not kept, so the next try carries the same week forward again.
        await store.fail(claim.id, "not_kept", result.costUsd);
        return { kind: "failed", code: "not_kept", costUsd: result.costUsd };
      }
      return { kind: "written", id: claim.id, note: result.note, costUsd: result.costUsd };
  }
}
