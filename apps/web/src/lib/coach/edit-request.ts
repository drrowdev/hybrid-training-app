import { exportDay } from "./effort-facts";
import { isRunId } from "./ids";
import { readableSlug } from "./layout-detail";
import { lastDoneFromExport } from "./last-done";
import type { ReplyDeps, ReplyRequest } from "./reply-request";
import { catalogFor } from "./movement-review";
import { editedLog, parseWorkoutEdit } from "./workout-edit";
import { workoutHashOf } from "./workout-hash";
import { logWarnings } from "./workout-log";

export type EditDeps = Pick<ReplyDeps, "replies" | "readExport"> & {
  /** The athlete's own day, which the workout's day is held against. */
  today?: string;
};

const reply = (status: number, kind: string, more: Record<string, unknown> = {}): ReplyRequest => ({ status, body: { kind, ...more } });

/**
 * Changes a workout card the athlete was shown and has not saved. A card's content never changes once it is kept, so the changed workout is a card of its own, in the same place in the conversation, and the one it replaces is marked
 * superseded and not shown. The changes are held to the bounds, the catalog and the window a workout is read under, the load warnings are worked out again for the new figures, and nothing is saved to the athlete's sessions: they still
 * save it, or not. No model is asked. A change that leaves the workout as it was makes no new card.
 */
export async function editRequest(deps: EditDeps, body: unknown): Promise<ReplyRequest> {
  const sent = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
  const id = sent["proposalId"];
  if (!isRunId(id)) return reply(400, "invalid");
  const edit = parseWorkoutEdit(sent["edit"]);
  if (!edit) return reply(400, "invalid");
  try {
    const proposal = await deps.replies.logProposal(id);
    if (!proposal) return reply(404, "gone");
    if (proposal.status !== "pending") return reply(200, "decided", { status: proposal.status });
    const exported = await deps.readExport();
    if (!exported.ok) return reply(503, "failed", { code: "export" });
    const today = deps.today ?? exportDay(exported.payload);
    if (!today) return reply(503, "failed", { code: "no_date" });
    const catalog = catalogFor(exported.payload);
    const edited = editedLog(proposal.log, edit, catalog, today);
    if (!edited.ok) return reply(200, "refused");
    if (workoutHashOf(edited.log) === proposal.hash) return reply(200, "unchanged");

    const name = (slug: string): string => catalog.find((entry) => entry.slug === slug)?.displayName ?? readableSlug(slug);
    const warnings = logWarnings(edited.log.exercises, lastDoneFromExport(exported.payload, today), name);
    const made = await deps.replies.keepLog({ log: edited.log, unmatched: proposal.unmatched, incomplete: proposal.incomplete, warnings, statementId: proposal.statementId, costUsd: 0 });
    if (!(await deps.replies.decide(proposal.id, "superseded"))) {
      // The card was decided from another tab while this was made: that decision stands and the new card is not left open.
      await deps.replies.decide(made.proposalId, "superseded").catch(() => false);
      return reply(200, "decided", { status: (await deps.replies.logProposal(proposal.id))?.status ?? "approved" });
    }
    return reply(200, "edited", { proposalId: made.proposalId, ...(made.already ? { already: true, status: made.status } : {}) });
  } catch {
    return reply(503, "failed", { code: "not_kept" });
  }
}
