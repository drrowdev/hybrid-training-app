import { formatSwimTime } from "@/lib/swim/time";
import type { SwimEffortRow } from "./swim-progression";

/** What the swimming module's own server actions answer, as far as the coach reads it. */
type ModuleAnswer = { ok?: boolean; error?: string; errorCode?: string };
export type SwimProgressionActions = {
  /** The module's own edit of a saved swim result. */
  edit: (form: FormData) => Promise<ModuleAnswer>;
  /** The module's own decision on its recommendation for the week ahead. */
  decide: (planId: string, revision: number, proposalId: string, choice: "accepted" | "rejected") => Promise<ModuleAnswer>;
};

/** What came of a write the module's own actions make. `refused` is what the module's own checks say, to be shown as they are. */
export type SwimProgressionWritten =
  | { status: "written" }
  | { status: "changed" }
  | { status: "refused"; message: string }
  | { status: "off" }
  | { status: "failed" };

const NOT_AVAILABLE = /not available/i;
const CHANGED = /changed|reload/i;
/** The module puts its own name before what its database says. */
const MODULE_PREFIX = /^Swimming: /;

/**
 * The form the module's own edit of a result takes to give a saved swim an effort: the swim as it was saved, whole, with the effort. The module reads the stroke, the pool and the time of splits as the result has them, and a note that is
 * not sent is the note it has, so the effort is all that changes.
 */
export function effortFormOf(row: SwimEffortRow, rpe: number): FormData {
  const form = new FormData();
  const fields: Record<string, string> = {
    workoutId: row.workoutId, sessionId: row.sessionId, expectedRevision: String(row.revision),
    lengths: String(row.result.lengths), timeMs: String(row.result.timeMs), rpe: String(rpe),
    reason: row.result.provenance.deviationReason ?? "", stroke: "planned", pool: "planned",
    equipment: JSON.stringify(row.result.snapshot.equipment),
    splits: (row.result.splits ?? []).map((split) => `${split.lengths}, ${formatSwimTime(split.timeMs)}`).join("\n"),
  };
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  return form;
}

const failure = (answer: ModuleAnswer): SwimProgressionWritten => {
  if (answer.error && NOT_AVAILABLE.test(answer.error)) return { status: "off" };
  if (answer.errorCode === "validation" && answer.error) return CHANGED.test(answer.error) ? { status: "changed" } : { status: "refused", message: answer.error.replace(MODULE_PREFIX, "") };
  return { status: "failed" };
};

/** Gives each of the swims the effort with the module's own edit, in turn: the first the module does not take is what is told, and the swims before it keep what they were given. */
export async function writeEffort(rows: readonly SwimEffortRow[], rpe: number, actions: Pick<SwimProgressionActions, "edit">): Promise<SwimProgressionWritten> {
  for (const row of rows) {
    const answer = await actions.edit(effortFormOf(row, rpe)).catch(() => null);
    if (!answer) return { status: "failed" };
    if (answer.error || answer.ok === false) return failure(answer);
  }
  return { status: "written" };
}

/** The module's own decision on its recommendation. */
export async function writeDecision(planId: string, revision: number, proposalId: string, choice: "accepted" | "rejected", actions: Pick<SwimProgressionActions, "decide">): Promise<SwimProgressionWritten> {
  const answer = await actions.decide(planId, revision, proposalId, choice).catch(() => null);
  if (!answer) return { status: "failed" };
  return answer.error || answer.ok === false ? failure(answer) : { status: "written" };
}
