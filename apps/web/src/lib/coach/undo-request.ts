import { isRunId } from "./ids";
import type { ReplyDeps, ReplyRequest } from "./reply-request";
import type { StoredLogProposal, StoredSwimProposal, StoredWeekProposal } from "./reply-store";
import type { SwimRemover } from "./swim-writer";
import type { InjuryWriter } from "./injury-writer";
import type { SwimFactsWriter } from "./swim-facts-writer";
import { changesState, undoneState } from "./undo";
import type { WeekRemover } from "./week-write";

export type UndoDeps = Pick<ReplyDeps, "store" | "replies"> & {
  /** Moves a saved workout's session to the Trash, where the athlete can restore it. */
  removeSession: (sessionId: string) => Promise<boolean>;
  /** Takes an accepted week back out of the athlete's plan. Absent where weeks are not written to it. */
  weeks?: WeekRemover;
  /** Takes an accepted swimming plan back with the swimming module's own action. Absent where plans are not written. */
  swims?: SwimRemover;
  /** Takes what a change put on their injuries list back off it. */
  injuries?: InjuryWriter;
  /** Puts back what a change kept in their profile of how they swim. */
  swimFacts?: SwimFactsWriter;
};

const reply = (status: number, kind: string, more: Record<string, unknown> = {}): ReplyRequest => ({ status, body: { kind, ...more } });

/** What the athlete can do with a workout they put back: it is a card to save again, made from the same words and the same figures. No model is asked and nothing is counted as spend. */
async function cardAgain(deps: UndoDeps, log: StoredLogProposal): Promise<string | null> {
  const made = await deps.replies.keepLog({ log: log.log, unmatched: log.unmatched, incomplete: log.incomplete, warnings: log.warnings, statementId: log.statementId, costUsd: 0 });
  // The card that stands for the workout is the one put back when it could not be marked as such: there is no other card to show.
  return made.proposalId === log.id ? null : made.proposalId;
}

/** A week taken out of the plan comes back as the card it was accepted from: the same layout, to accept again or leave. Nothing is asked of the model and nothing is counted as spend. */
async function weekCardAgain(deps: UndoDeps, week: StoredWeekProposal, swimProposalId?: string | null): Promise<string | null> {
  const made = await deps.replies.keepWeek({
    layout: week.layout, basis: week.basis, warnings: week.warnings, unmatched: week.unmatched, because: week.because, lastDone: week.lastDone, detail: week.detail,
    ...(week.done ? { done: week.done } : {}), ...(week.block ? { block: week.block } : {}), ...(week.why ? { why: week.why } : {}), ...(swimProposalId ? { swimProposalId } : {}), costUsd: 0,
  });
  return made.proposalId === week.id ? null : made.proposalId;
}

/**
 * The swimming plan a week was accepted with goes out of the calendar with it, when none of its swims has been started, and comes back as the plan the week is to be accepted with again. One that has been begun is theirs, and stays: the week
 * comes back without it. Null when the week had none or it did not go.
 */
async function swimTakenWithWeek(deps: UndoDeps, week: StoredWeekProposal): Promise<string | null> {
  if (!week.swimProposalId || !deps.swims) return null;
  const swim = await deps.replies.swimProposal(week.swimProposalId).catch(() => null);
  if (!swim || swim.status !== "approved" || !swim.plan) return null;
  const removed = await deps.swims.remove({ plan: swim.plan }).catch(() => ({ status: "failed" as const }));
  if (removed.status !== "removed") return null;
  const marked = await deps.replies.keepUndone({ proposalId: swim.id, statementId: null, sessionId: null }).then(() => true, () => false);
  return marked ? swimCardAgain(deps, swim).catch(() => null) : null;
}

/** A swimming plan taken back comes back as the card it was accepted from. */
async function swimCardAgain(deps: UndoDeps, swim: StoredSwimProposal): Promise<string | null> {
  if (!swim.plan) return null;
  return (await deps.replies.keepSwim({ basis: swim.basis, plan: swim.plan, costUsd: 0 })).proposalId;
}

/**
 * Takes an accepted week back out of the athlete's plan. What that acceptance wrote and they have not touched goes out of the plan; what they have started, moved, skipped, written on or changed stays, and when that is all that is left the week
 * is theirs and is not taken back. The week then stands for nothing (an acceptance that was put back is read as superseded), and comes back as the card it was accepted from. Asked again for a week that is already out, it makes the card if there is none.
 */
async function undoWeek(deps: UndoDeps, week: StoredWeekProposal): Promise<ReplyRequest> {
  if (await deps.replies.wasUndone(week.id)) {
    const returned = await weekCardAgain(deps, week);
    return reply(200, "undone", returned ? { returned } : {});
  }
  if (week.status !== "approved" || !deps.weeks) return reply(200, "cannot");
  const removed = await deps.weeks.remove({ proposalId: week.id, weekStart: week.weekStart });
  if (removed.status === "changed") return reply(200, "changed");
  if (removed.status === "off") return reply(200, "cannot");
  if (removed.status === "failed") return reply(503, "failed", { code: "not_kept" });
  // An earlier layout of the week that was accepted before this one is out of the plan already, since this one replaced it: it is put back too, so that the week stands for no accepted layout.
  const earlier = (await deps.replies.weekProposals("1970-01-01T00:00:00Z", 50, ["approved"])).filter((entry) => entry.weekStart === week.weekStart && entry.id !== week.id);
  for (const entry of [week, ...earlier]) await deps.replies.keepUndone({ proposalId: entry.id, statementId: null, sessionId: null }).catch(() => undefined);
  const swimBack = await swimTakenWithWeek(deps, week).catch(() => null);
  const returned = await weekCardAgain(deps, week, swimBack).catch(() => null);
  return reply(200, "undone", returned ? { returned } : {});
}

/** Takes an accepted swimming plan back out of the athlete's calendar, and brings it back as the card it was accepted from. */
async function undoSwim(deps: UndoDeps, swim: StoredSwimProposal): Promise<ReplyRequest> {
  if (await deps.replies.wasUndone(swim.id)) {
    const returned = await swimCardAgain(deps, swim);
    return reply(200, "undone", returned ? { returned } : {});
  }
  if (swim.status !== "approved" || !swim.plan || !deps.swims) return reply(200, "cannot");
  const removed = await deps.swims.remove({ plan: swim.plan });
  if (removed.status === "changed") return reply(200, "changed");
  if (removed.status === "off") return reply(200, "cannot");
  if (removed.status === "failed") return reply(503, "failed", { code: "not_kept" });
  const marked = await deps.replies.keepUndone({ proposalId: swim.id, statementId: null, sessionId: null }).then(() => true, () => false);
  // A plan that could not be marked as put back still reads as accepted, and a card beside it would stand for the same plan twice.
  const returned = marked ? await swimCardAgain(deps, swim).catch(() => null) : null;
  return reply(200, "undone", returned ? { returned } : {});
}

/**
 * Puts back a change the athlete applied. A saved workout's session goes to the Trash, from where it can be restored, and the workout comes back as a card to save, change or leave, as it was before it was saved. An accepted week is taken back
 * out of their plan, and an accepted swimming plan out of their calendar, and each comes back as the card it was accepted from. A change to what they told the coach, or to the season, is put back only while the state is exactly as that change left it: what was told or decided since is not undone along with it, so it is not put back at all, and the answer says so. No model is asked.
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
    if (!undo) {
      // A week or a swimming plan the athlete accepted is taken back out of their plan; nothing else is kept with an undo plan of its own.
      const week = await deps.replies.weekProposal(id);
      if (week) return await undoWeek(deps, week);
      const swim = await deps.replies.swimProposal(id);
      if (swim) return await undoSwim(deps, swim);
      return reply(200, "cannot");
    }
    if (await deps.replies.wasUndone(id)) return reply(200, "undone");
    const state = await deps.store.state();
    if (!state?.updatedAt) return reply(404, "no_coach");
    if (state.storagePending) return reply(503, "failed", { code: "not_kept" });
    const moves = changesState(undo.plan);
    const back = moves ? undoneState({ intake: state.intake, roadmap: state.roadmap }, undo.plan) : { intake: state.intake, roadmap: state.roadmap };
    if (!back) return reply(200, "changed");
    // What the change put in their profile goes back first, while the facts are as the change left them: one the athlete has changed since is theirs and is not put back.
    if (undo.plan.swimFacts) {
      const put = deps.swimFacts ? await deps.swimFacts.undo(undo.plan.swimFacts) : null;
      if (put?.status === "changed") return reply(200, "changed");
      if (put?.status !== "undone") return reply(503, "failed", { code: "not_kept" });
    }
    // What the change put on their injuries list comes off it first, while the injuries are as the change left them: one the athlete has resolved or set to something else since is theirs and is not put back.
    if (undo.plan.limitations) {
      const put = deps.injuries ? await deps.injuries.undo(undo.plan.limitations) : null;
      if (put?.status === "changed") return reply(200, "changed");
      if (put?.status !== "undone") return reply(503, "failed", { code: "not_kept" });
    }
    const kept = await deps.replies.keepTold({
      proposalId: id, undo: { statementId: undo.statementId }, intake: back.intake,
      roadmap: undo.plan.season ? back.roadmap : null, expectedUpdatedAt: state.updatedAt,
    });
    if (!kept) return reply(200, "changed");
    return reply(200, "undone", undo.plan.swimFacts ? { swimFacts: true } : {});
  } catch {
    return reply(503, "failed", { code: "not_kept" });
  }
}
