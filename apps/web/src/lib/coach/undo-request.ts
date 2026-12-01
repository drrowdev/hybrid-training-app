import { isRunId } from "./ids";
import type { ReplyDeps, ReplyRequest } from "./reply-request";
import { undoneState } from "./undo";

export type UndoDeps = Pick<ReplyDeps, "store" | "replies"> & {
  /** Moves a saved workout's session to the Trash, where the athlete can restore it. */
  removeSession: (sessionId: string) => Promise<boolean>;
};

const reply = (status: number, kind: string, more: Record<string, unknown> = {}): ReplyRequest => ({ status, body: { kind, ...more } });

/**
 * Puts back a change the athlete applied. A saved workout's session goes to the Trash, from where it can be restored. A change to what they told the coach, or to the season, is put back only while the state is exactly as that change
 * left it: what was told or decided since is not undone along with it, so it is not put back at all, and the answer says so. No model is asked.
 */
export async function undoRequest(deps: UndoDeps, body: unknown): Promise<ReplyRequest> {
  const id = typeof body === "object" && body !== null ? (body as Record<string, unknown>)["proposalId"] : undefined;
  if (!isRunId(id)) return reply(400, "invalid");
  try {
    const log = await deps.replies.logProposal(id);
    if (log) {
      const saved = await deps.replies.savedFor(id);
      if (!saved || log.status !== "approved") return reply(200, "cannot");
      if (await deps.replies.wasUndone(id)) return reply(200, "undone");
      if (!(await deps.removeSession(saved.sessionId))) return reply(503, "failed", { code: "not_kept" });
      // The session is in the Trash by now: that it could not be marked as put back only leaves the card as it was.
      await deps.replies.keepUndone({ proposalId: id, statementId: log.statementId, sessionId: saved.sessionId }).catch(() => undefined);
      return reply(200, "undone");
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
