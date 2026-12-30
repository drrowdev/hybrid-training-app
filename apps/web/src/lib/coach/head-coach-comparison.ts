import type { Rejection } from "../../../../coach/src/proposal-repair";
import { acceptCandidate } from "./accepted-roadmap";
import type { CoachState } from "./coach-state";
import { storedLedger, type CoachStore } from "./coach-store";
import type { comparisonInputs } from "./comparison-inputs";
import { trialQuestion } from "./head-coach-journal";
import { liveConsult } from "./head-coach-live";
import { comparisonMeters, type trialMeter } from "./head-coach-trial";
import { askCoach, askUntil, CoachProviderError, type AzureConfig } from "./provider";
import type { ReplyStore } from "./reply-store";
import { redrawSeason } from "./season-redraw";
import { weekLayoutRequest } from "./week-layout-request";

type Inputs = NonNullable<Awaited<ReturnType<typeof comparisonInputs>>>;
type Meter = ReturnType<typeof trialMeter>;
type Deps = {
  config: AzureConfig; env: Record<string, string | undefined>; identity: string[]; deadline: number;
  store: Pick<CoachStore, "spentInMonth">; replies: Pick<ReplyStore, "keepCost">;
};
type Draft = Parameters<ReplyStore["keepWeek"]>[0];

/** The layout reader has no previous advice or proposals. Its only destination is this request. */
function isolatedLayout(state: CoachState, deps: Deps) {
  const empty = async () => [];
  const none = async () => null;
  const forbidden = async (): Promise<never> => { throw Error("Unexpected comparison write."); };
  const store: CoachStore = {
    state: async () => state, notes: empty, latest: none, spentInMonth: deps.store.spentInMonth,
    saveState: forbidden, claim: forbidden, finish: forbidden, fail: forbidden, release: forbidden,
  };
  let draft: Draft | undefined;
  // A failed keepWeek normally falls back to keepCost. Don't replay an uncertain ledger write.
  let payment: Promise<void> | undefined;
  const keepCost = (amount: number) => payment ??= deps.replies.keepCost(amount, "week");
  const replies: ReplyStore = {
    replies: empty, statement: none, answered: empty, feedback: empty, proposals: empty, nothings: empty, says: empty,
    earlier: empty, unanswered: empty, proposal: none, seasonProposals: empty, seasonProposal: none, weekProposals: empty,
    weekProposal: none, swimProposals: empty, swimProposal: none, logProposals: empty, logProposal: none, saved: empty,
    savedFor: none, undoFor: none, undoable: empty, undone: empty, wasUndone: async () => false, swimMarks: empty,
    swimEffortsAsked: empty, effortMarks: empty, keepSwim: forbidden, keepLog: forbidden, keepSaved: forbidden,
    keepWeekWrite: forbidden, keepUndo: forbidden, keepUndone: forbidden, keepSwimRecorded: forbidden, keepSwimDeclined: forbidden,
    keepSwimEffortAsked: forbidden, keepEffort: forbidden, keepSeason: forbidden, keep: forbidden, decide: forbidden, keepTold: forbidden,
    keepCost,
    async keepWeek(value) {
      await keepCost(value.costUsd);
      draft = value;
      return { proposalId: "comparison" };
    },
  };
  return { store, replies, async result() { await payment; return draft; } };
}

async function legacyPlan(input: Inputs, deps: Deps, meter: Meter) {
  const { raw, intake, context, baseline, clarification } = input;
  const { config, deadline } = deps;
  const state = { shared: true, intake, roadmap: { roadmap: baseline.roadmap, assumptions: [], tradeoffs: [] } };
  let billed = 0;
  const ledger = storedLedger(deps.store, amount => { billed += amount; });
  let failed: string | undefined;
  const ask: typeof askCoach = async (settings, call, options) => {
    try {
      return await askCoach(settings, { ...call, system: `${call.system}\n${clarification}` }, { ...options, send: meter.send });
    } catch (error) {
      failed = error instanceof CoachProviderError ? error.code : "failed";
      throw error;
    }
  };
  let redraw;
  try {
    redraw = await redrawSeason({
      raw, state, told: intake, said: "Plan the running alongside the other sports, keeping the preferred days.",
      ask: call => askUntil(deadline, ask)(config, call, { ledger }),
    });
  } finally {
    if (billed > 0) {
      await deps.replies.keepCost(billed, "season");
      ledger.persisted(billed);
    }
  }
  if (redraw.status !== "redrawn") return { failure: `season_${failed ?? redraw.status}` };
  if (meter.summary().upperMicros === null) return { failure: "usage_unknown" };
  const { candidate } = redraw.redraw;
  const checked = acceptCandidate(candidate, context);
  if (!checked.accepted) return { failure: "season_invalid" };
  const isolated = isolatedLayout({ shared: true, intake, roadmap: {
    roadmap: checked.roadmap, assumptions: candidate.assumptions ?? [], tradeoffs: candidate.tradeoffs ?? [],
  } }, deps);
  const outcome = await weekLayoutRequest({
    store: isolated.store, replies: isolated.replies, env: { ...deps.env, COACH_WRITE_WEEKS: "0" },
    deadline, scheduled: true, readExport: async () => ({ ok: true, payload: raw }), ask,
  });
  const draft = await isolated.result();
  if (failed) return { failure: `layout_${failed}` };
  if (outcome.body.kind !== "made" || !draft || draft.layout.weekStart !== input.week)
    return { failure: `layout_${outcome.body.kind}` };
  return { proposal: { season: candidate, seasonWarnings: checked.warnings, layout: draft.layout,
    warnings: draft.warnings, unmatched: draft.unmatched, block: draft.block } };
}

async function headPlan({ record, intake, fresh, clarification }: Inputs, deps: Deps, meter: Meter, validation: Rejection[]) {
  const result = await liveConsult({ ...deps, record, intake, trial: { meter, clarification, validation } }, {
    revision: record.revision, state: fresh, action: "plan", mode: "manual", question: trialQuestion, available: fresh.available,
  });
  return result.reply?.proposal ? { proposal: result.reply } : { failure: "missing_proposal" };
}

async function arm(meter: Meter, run: () => Promise<{ proposal: unknown } | { failure: string }>) {
  let result;
  try {
    result = await run();
  } catch (error) {
    result = { failure: error instanceof CoachProviderError ? error.code : "failed" };
  }
  const usage = meter.summary();
  if (usage.upperMicros === null) return { ...usage, failure: "usage_unknown" };
  if (meter.refusal()) return { ...usage, failure: "meter_refused", reason: meter.refusal() };
  return { ...usage, ...result };
}

/** Called only after the journal version has been claimed. Both arms settle before returning a receipt. */
export async function comparePlans(input: Inputs, deps: Deps) {
  const meters = comparisonMeters(deps.config, deps.identity, undefined, input.fingerprint ? "historical" : undefined);
  const validation: Rejection[] = [];
  const [head, legacy] = await Promise.all([
    arm(meters.head, () => headPlan(input, deps, meters.head, validation)),
    arm(meters.legacy, () => legacyPlan(input, deps, meters.legacy)),
  ]);
  const successes = Number("proposal" in head) + Number("proposal" in legacy);
  return { week: input.week, status: successes === 2 ? "complete" : successes === 1 ? "partial" : "failed",
    head: validation.length ? { ...head, validation } : head, legacy };
}
