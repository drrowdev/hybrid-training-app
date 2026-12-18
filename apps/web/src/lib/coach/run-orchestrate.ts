import { prepareModelPayload, type ModelInput, type OutboundConsent } from "./outbound";
import type { CoachPlan } from "./plan-eval";
import { askCoach, type AzureConfig, type ProviderDeps } from "./provider";
import { checkRuns, type RunFinding } from "./run-checks";
import type { RunnerProfile } from "./run-profile";
import { RUN_SYSTEM_PROMPT, mergeRunReply, parseRunReply, runBrief, runTask, runWeeks, type RunFlag, type RunRepair, type RunReply, type RunWeek } from "./run-specialist";
import { catalogLines, checkSessionParts, type CatalogMovement } from "./session-parts";
import type { Trigger } from "./triggers";

export type FillRunsInput = {
  /** The head coach's plan, whose run slots the specialist fills. */
  plan: CoachPlan;
  profile: RunnerProfile;
  /** Everything the head coach was given, apart from the plan. */
  context: Omit<ModelInput, "brief" | "catalog" | "currentPlan">;
  consent: OutboundConsent;
  catalog: readonly CatalogMovement[];
  triggers: readonly Trigger[];
  weekStarts: readonly string[];
  config: AzureConfig;
  deps: ProviderDeps;
};

export type FillRunsResult = {
  plan: CoachPlan;
  weeks: RunWeek[];
  flags: RunFlag[];
  findings: RunFinding[];
  /** Problems with the reply itself; the plan is unchanged when there are any. */
  errors: string[];
  unfilled: string[];
  unknown: string[];
  costUsd: number;
  reply: string;
  /** True when the first reply failed its checks and the one kept is the specialist's correction. */
  repaired: boolean;
};

const REPAIR_FINDINGS = 12;

type Attempt = Omit<FillRunsResult, "repaired"> & { parsed: RunReply | null };
const failures = (attempt: Attempt) => attempt.findings.filter((finding) => finding.level === "fail").length + attempt.errors.length;

/**
 * Offline only: the scripts that evaluate the coach call this, and nothing in the application does. The application writes the runs of a week with the rest of it, in the week's layout (`week-layout.ts`), held to
 * the checks of a layout and to the athlete's own run schedule.
 *
 * Asks the running specialist to write the run slots of the head coach's plan and judges what it
 * returns. A reply that fails its checks goes back once with the failures, and the better of the two is
 * kept. The head coach's plan is returned unchanged when no reply can be read.
 */
export async function fillRuns(input: FillRunsInput): Promise<FillRunsResult> {
  const requested = new Set(input.weekStarts);
  const slice: CoachPlan = { ...input.plan, detailedWeeks: input.plan.detailedWeeks.filter((week) => requested.has(week.weekStart)) };
  const weeks = runWeeks(slice, input.profile);
  const runCatalog = input.catalog.filter((entry) => entry.modality === "run");

  const attempt = async (repair?: RunRepair): Promise<Attempt> => {
    const prepared = prepareModelPayload({ ...input.context, catalog: catalogLines(runCatalog), brief: runBrief(input.profile, slice, repair) }, input.consent);
    const result = await askCoach(input.config, {
      system: RUN_SYSTEM_PROMPT, task: runTask(input.context.today, input.weekStarts, repair !== undefined), prepared, day: input.context.today,
    }, input.deps);
    const parsed = parseRunReply(result.text);
    if (!("reply" in parsed)) {
      return { plan: input.plan, weeks, flags: [], findings: [], errors: parsed.errors, unfilled: [], unknown: [], costUsd: result.costUsd, reply: result.text, parsed: null };
    }
    const merged = mergeRunReply(input.plan, parsed.reply);
    const findings: RunFinding[] = checkRuns(merged.plan, input.profile, weeks, parsed.reply.flags);
    const runsOnly: CoachPlan = {
      ...merged.plan,
      detailedWeeks: merged.plan.detailedWeeks.map((week) => ({
        ...week,
        days: Object.fromEntries(Object.entries(week.days).map(([day, sessions]) => [day, (sessions ?? []).filter((session) => session.modality === "run")])),
      })),
    };
    for (const finding of checkSessionParts(runsOnly, runCatalog, input.triggers, input.weekStarts)) {
      if (finding.code === "parts_missing") continue;
      findings.push({ level: finding.level, code: `parts_${finding.code}`, where: finding.where, detail: finding.detail });
    }
    for (const where of merged.unfilled) findings.push({ level: "fail", code: "run_unfilled", where, detail: "The specialist wrote nothing for this slot." });
    return { plan: merged.plan, weeks, flags: parsed.reply.flags, findings, errors: [], unfilled: merged.unfilled, unknown: merged.unknown, costUsd: result.costUsd, reply: result.text, parsed: parsed.reply };
  };

  const first = await attempt();
  if (failures(first) === 0) return { ...first, repaired: false };

  const failed = first.findings.filter((finding) => finding.level === "fail").slice(0, REPAIR_FINDINGS).map(({ code, where, detail }) => ({ code, where, detail }));
  const second = await attempt(first.parsed ? { previous: first.parsed.sessions, failed } : undefined);
  const best = failures(second) < failures(first) ? second : first;
  return { ...best, costUsd: first.costUsd + second.costUsd, repaired: best === second };
}
