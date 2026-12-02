import { isRunId } from "./ids";
import type { ReplyDeps, ReplyRequest } from "./reply-request";
import type { StoredLogProposal } from "./reply-store";
import { undoneState } from "./undo";

export type UndoDeps = Pick<ReplyDeps, "store" | "replies"> & {
  /** Moves a saved workout's session to the Trash, where the athlete can restore it. */
  removeSession: (sessionId: string) => Promise<boolean>;
};

const reply = (status: number, kind: string, more: Record<string, unknown> = {}): ReplyRequest => ({ status, body: { kind, ...more } });

/** What the athlete can do with a workout they put back: it is a card to save again, made from the same words and the same figures. No model is asked and nothing is counted as spend. */
async function cardAgain(deps: UndoDeps, log: StoredLogProposal): Promise<string | null> {
  const made = await deps.replies.keepLog({ log: log.log, unmatched: log.unmatched, incomplete: log.incomplete, warnings: log.warnings, statementId: log.statementId, costUsd: 0 });
  // The card that stands for the workout is the one put back when it could not be marked as such: there is no other card to show.
  return made.proposalId === log.id ? null : made.proposalId;
}

/**
 * Puts back a change the athlete applied. A saved workout's session goes to the Trash, from where it can be restored, and the workout comes back as a card to save, change or leave, as it was before it was saved. A change to what they told the
 * coach, or to the season, is put back only while the state is exactly as that change left it: what was told or decided since is not undone along with it, so it is not put back at all, and the answer says so. No model is asked.
 * Asked again for a workout that is already put back, it makes the card if there is none.
 */
export async function undoRequest(deps: UndoDeps, body: unknown): Promise<ReplyRequest> {
  const id = typeof body === "object" && body !== null ? (body as Record<string, unknown>)["proposalId"] : undefined;
  if (!isRunId(id)) return reply(400, "invalid");
  try {
    const log = await deps.replies.logProposal(id);
    if (log) {
      const saved = await deps.replies.savedFor(id);
      if (!saved || log.status !== "approved") return reply(200, "cannot");
      if (await deps.replies.wasUndone(id)) {
        const returned = await cardAgain(deps, log);
        return reply(200, "undone", returned ? { returned } : {});
      }
      if (!(await deps.removeSession(saved.sessionId))) return reply(503, "failed", { code: "not_kept" });
      // The session is in the Trash by now: that it could not be marked as put back only leaves the card as it was (and the card that stands for the workout is then the saved one, so none is made), and a card that could not be made leaves the workout as removed, from where it can be shown again.
      await deps.replies.keepUndone({ proposalId: id, statementId: log.statementId, sessionId: saved.sessionId }).catch(() => undefined);
      const returned = await cardAgain(deps, log).catch(() => null);
      return reply(200, "undone", returned ? { returned } : {});
    }

    const undo = await deps.replies.undoFor(id);
    if (!undo) return reply(200, "cannot");
    if (await deps.replies.wasUndone(id)) return reply(200, "undone");
    const state = await deps.store.state();
    if (!state?.updatedAt) return reply(404, "no_coach");
    const back = undoneState({ intake: state.intake, roadmap: state.roadmap }, undo.plan);
    if (!back) return reply(200, "changed");
    const kept = await deps.replies.keepTold({ intake: back.intake, roadmap: back.roadmap, expectedUpdatedAt: state.updatedAt });
    if (!kept) return reply(200, "changed");
    await deps.replies.keepUndone({ proposalId: id, statementId: undo.statementId, sessionId: null }).catch(() => undefined);
    return reply(200, "undone");
  } catch {
    return reply(503, "failed", { code: "not_kept" });
  }
}
