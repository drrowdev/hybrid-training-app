import { swimResultCandidates } from "./swim-result-match";
import { swimResultRequest, type SwimResultDeps } from "./swim-result-request";

/** The most watch swims recorded in one pass: a pass is made when the app is opened and runs inside a request. A named default. */
export const MAX_AUTO_SWIMS = 3;

/**
 * Records the watch swims that can only be one swim of the plan, without asking the athlete which: they log no swim in the application and the watch has it, so a swim that could not be taken for another is recorded when
 * the app is opened (`swimResultCandidates`: `clear`). One that could be taken for two planned swims, or whose planned swim could be taken for two, is left for the athlete to say on the Coach page.
 *
 * Each swim goes through the same request as the athlete's own tap, with no effort: it is read again from the record, recorded with the swimming module's own actions, and kept as settled, so that a pass made twice, or in two tabs, records
 * it once. What the module refuses (an active limitation) or what changed since is left as it is: the card says so when the athlete looks. Nothing is recorded where recording is not switched on.
 */
export async function recordClearSwims(deps: SwimResultDeps): Promise<{ recorded: number }> {
  if (deps.env["COACH_WRITE_WEEKS"] !== "1") return { recorded: 0 };
  const facts = await deps.facts().catch(() => null);
  if (!facts) return { recorded: 0 };
  const clear = swimResultCandidates({ ...facts, today: deps.today }).filter((candidate) => candidate.clear).slice(0, MAX_AUTO_SWIMS);
  let recorded = 0;
  for (const candidate of clear) {
    const answer = await swimResultRequest({ action: "record", workoutId: candidate.workoutId, activityId: candidate.activityId, rpe: null }, deps).catch(() => null);
    if (answer?.body.kind === "recorded") recorded++;
  }
  return { recorded };
}
