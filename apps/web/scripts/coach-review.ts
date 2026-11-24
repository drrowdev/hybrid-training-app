import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addDaysToYmd, mondayOfYmd } from "../src/lib/dates";
import { coachConfigFromEnv } from "../src/lib/coach/config";
import { coachSystemPrompt, reviewPatchTask } from "../src/lib/coach/coach-prompts";
import { assembleCoachContext } from "../src/lib/coach/context";
import { contextInputFromExport } from "../src/lib/coach/export-input";
import { garminSummaryFromExport } from "../src/lib/coach/garmin-summary";
import { intakeToLedger, watchRulesFromIntake } from "../src/lib/coach/intake";
import { prepareModelPayload } from "../src/lib/coach/outbound";
import { auditPlan, summariseFindings, type AuditFacts } from "../src/lib/coach/plan-audit";
import { diffPlans } from "../src/lib/coach/plan-diff";
import { parsePlan, type CoachPlan } from "../src/lib/coach/plan-eval";
import { JUDGE_SYSTEM, judgeTask, parseJudge } from "../src/lib/coach/plan-judge";
import { planVsActual } from "../src/lib/coach/plan-vs-actual";
import { askCoach, memoryLedger, type Send } from "../src/lib/coach/provider";
import { commitReview, recentDecisions, startRoadmap } from "../src/lib/coach/roadmap-state";
import { fillRuns } from "../src/lib/coach/run-orchestrate";
import { runnerProfileFromExport } from "../src/lib/coach/run-profile";
import { checkExternalRuns, externalRunsBrief } from "../src/lib/coach/external-runs";
import { fusedWeeklyLoad } from "../src/lib/coach/load-fusion";
import type { Skeleton } from "../src/lib/coach/progression-skeleton";
import { applySkeleton, checkSkeleton } from "../src/lib/coach/skeleton-plan";
import { reviewSkeleton, withReviewSkeleton } from "../src/lib/coach/skeleton-review";
import { seedCatalog } from "../src/lib/coach/seed-catalog";
import { catalogLines, checkSessionParts } from "../src/lib/coach/session-parts";
import { SYNTHETIC_RACE, SYNTHETIC_TRIGGERS, SYNTHETIC_WEEKLY_MINUTES, syntheticExport, syntheticIntake } from "../src/lib/coach/synthetic-athlete";
import { biometricsFromExport, trainingSummaryFromExport } from "../src/lib/coach/training-summary";
import { REVIEW_RULES, applyReviewReply, checkReview, parseReviewReply, reviewBrief } from "../src/lib/coach/weekly-review";

// Reviews a plan the coach wrote earlier against what a fictional athlete then did, and checks that the review changes
// what the data argues for and nothing else. Everything here is invented; nothing is personal data. Dry run unless --send.
// Usage: pnpm --filter @hta/web coach:review <followed|missed|overreached|ahead> [--tag=name] [--judge] [--send | --replay]
//        [--base=<plan>] [--skeleton=<skeleton>] [--external-runs]
// The plan under review is the base plan written with the running specialist (coach:adapt base --parts --specialists --send).
// With --skeleton the volume of the weeks reviewed is worked out again from what the athlete did (coach:adapt base --parts --external-runs --skeleton --send
// saves the plan and its skeleton; pass both), and the review writes the sessions inside it.
const args = process.argv.slice(2);
const CASES = ["followed", "missed", "overreached", "ahead"] as const;
type Case = (typeof CASES)[number];
const scenario = args.find((arg) => !arg.startsWith("--")) as Case | undefined;
const option = (name: string) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const send = args.includes("--send");
const replay = args.includes("--replay");
const externalRuns = args.includes("--external-runs");
if (!scenario || !(CASES as readonly string[]).includes(scenario)) {
  console.error("Usage: pnpm --filter @hta/web coach:review <followed|missed|overreached|ahead> [--tag=name] [--judge] [--send | --replay]");
  process.exit(1);
}

const ASOF = "2027-01-31";
const FOLLOW_FROM = "2027-01-18";
const BEHAVIOUR: Record<Case, { performed?: (where: string) => boolean; recovery: "steady" | "slipping" | "good"; rpe: number }> = {
  followed: { recovery: "steady", rpe: 7.5 },
  missed: { performed: (where) => !(where.startsWith("2027-01-25") && /(Tue|Wed|Thu|Fri)/.test(where)), recovery: "steady", rpe: 7.5 },
  overreached: { recovery: "slipping", rpe: 9 },
  ahead: { recovery: "good", rpe: 6.5 },
};

function numbersIn(value: unknown, out: number[] = []): number[] {
  if (typeof value === "number" && Number.isFinite(value)) out.push(value);
  else if (Array.isArray(value)) for (const item of value) numbersIn(item, out);
  else if (value !== null && typeof value === "object") for (const item of Object.values(value)) numbersIn(item, out);
  return out;
}

async function main(): Promise<void> {
  const root = process.cwd();
  const basePath = option("base") ?? join(root, ".cache", "coach-adapt", "base-parts-spec-1-merged.json");
  if (!existsSync(basePath)) { console.error("Run coach:adapt base --parts --specialists --send first: the review needs a plan to review."); process.exit(1); }
  const base = parsePlan(readFileSync(basePath, "utf8"));
  if (!("plan" in base)) { console.error("The saved base plan does not parse."); process.exit(1); }
  const before: CoachPlan = base.plan;

  const behaviour = BEHAVIOUR[scenario!];
  const raw = syntheticExport({ asOf: ASOF, follow: { plan: before, from: FOLLOW_FROM, ...(behaviour.performed ? { performed: behaviour.performed } : {}), recovery: behaviour.recovery, rpe: behaviour.rpe } });
  const intake = syntheticIntake({});
  const input = contextInputFromExport(raw, { garmin: true });
  const today = input.today;
  const memory = intakeToLedger(intake, today);
  const catalog = seedCatalog();
  const garmin = garminSummaryFromExport(raw, watchRulesFromIntake(intake));
  const training = trainingSummaryFromExport(raw);
  const review = planVsActual(before, garmin, training, today);
  const roadmap = startRoadmap(before, "2027-01-17");

  const from = addDaysToYmd(mondayOfYmd(today), 7);
  const weekStarts = [0, 1, 2, 3].map((index) => addDaysToYmd(from, index * 7));
  const context = {
    today, context: assembleCoachContext(input, memory), memory, limitations: SYNTHETIC_TRIGGERS, training, biometrics: biometricsFromExport(raw),
    garmin: garmin ?? undefined, identity: ["Alex Example"],
  };
  const consent = { granted: true, garmin: true };
  const skeletonPath = option("skeleton");
  const original = skeletonPath ? (JSON.parse(readFileSync(skeletonPath, "utf8")) as Skeleton) : null;
  const resumed = original ? reviewSkeleton(original, { review, load: fusedWeeklyLoad(raw), today, from }) : null;
  const reviewed = reviewBrief(review, recentDecisions(roadmap));
  const withRuns = externalRuns ? (() => { const runs = externalRunsBrief(runnerProfileFromExport(raw, today)); return { ...reviewed, garmin: runs.garmin, training: { ...(reviewed.training as object), ...(runs.training as object | undefined) } }; })() : reviewed;
  const brief = resumed ? withReviewSkeleton(withRuns, resumed, from, review.readiness) : withRuns;
  const prepared = prepareModelPayload({
    ...context, catalog: catalogLines(catalog), currentPlan: { phases: before.phases, detailedWeeks: before.detailedWeeks }, brief,
  }, consent);
  const newWeeks = weekStarts.filter((weekStart) => !before.detailedWeeks.some((week) => week.weekStart === weekStart));
  const task = reviewPatchTask({ today, reviewWeeks: weekStarts, newWeeks, withSpecialists: true });
  const system = coachSystemPrompt(true, REVIEW_RULES, externalRuns, resumed !== null);
  if (resumed && original) {
    const was = original.weeks.filter((week) => weekStarts.includes(week.weekStart)).map((week) => week.total);
    console.log(`skeleton for the weeks reviewed, planned -> now: ${resumed.weeks.filter((week) => weekStarts.includes(week.weekStart)).map((week, index) => `${week.weekStart.slice(5)} ${was[index]}->${week.total} ${week.kind}`).join("; ")}`);
  }

  const missedCount = review.weeks.reduce((sum, week) => sum + week.missed.length, 0);
  console.log(`case ${scenario}: today ${today}, review weeks ${weekStarts.join(" ")}, payload ${prepared.manifest.bytes} bytes`);
  console.log(`  what happened: readiness ${review.readiness.state} (load ${review.readiness.loadFactor}), flags [${review.flags.join(", ")}], missed ${missedCount}, adherence ${review.weeks.map((week) => week.adherence).join("/")}, hrv ${review.signals.hrv.changePct}%, resting hr ${review.signals.restingHr.change}, rpe ${review.signals.sessionRpe.change}`);
  if (!send && !replay) { console.log("dry run, nothing sent"); return; }

  const folder = join(root, ".cache", "coach-review");
  mkdirSync(folder, { recursive: true });
  const stem = join(folder, `${scenario}${option("tag") ? `-${option("tag")}` : ""}`);
  const replySend: Send = async (request) => {
    const instructions = (JSON.parse(request.body) as { instructions?: string }).instructions ?? "";
    const file = instructions.includes("running coach") ? `${stem}-runs.json` : `${stem}-head.json`;
    return { status: 200, headers: {}, text: JSON.stringify({ status: "completed", output: [{ content: [{ type: "output_text", text: readFileSync(file, "utf8") }] }], usage: { input_tokens: 0, output_tokens: 0 } }) };
  };
  const deps = { ledger: memoryLedger(), ...(replay ? { send: replySend } : {}) };
  const fake = { COACH_AZURE_BASE_URL: "https://replay.invalid", COACH_AZURE_API_KEY: "replay" };
  const planConfig = coachConfigFromEnv(replay ? fake : process.env, "plan");
  const routineConfig = coachConfigFromEnv(replay ? fake : process.env, "routine");

  const head = await askCoach(planConfig, { system, task, prepared, day: today }, deps);
  if (!replay) writeFileSync(`${stem}-head.json`, head.text);
  const parsed = parseReviewReply(head.text);
  console.log(`head coach: ${head.outputTokens} tokens out, $${head.costUsd.toFixed(2)}`);
  if (!("reply" in parsed)) { console.log(`schema errors: ${parsed.errors.join(", ")}`); return; }
  const applied = applyReviewReply(before, parsed.reply, from);
  if (!("plan" in applied)) { console.log(`the reply cannot be applied: ${applied.errors.join(", ")}`); return; }
  const changes = parsed.reply.changes;
  let carried = applied.plan;
  const skeletonFails: string[] = [];
  if (resumed) {
    const set = applySkeleton(carried, resumed);
    carried = set.plan;
    const budget = checkSkeleton(carried, resumed, { ...(externalRuns ? { skip: ["run" as const] } : {}), weekStarts });
    const found = [...set.findings, ...budget];
    skeletonFails.push(...found.filter((finding) => finding.level === "fail").map((finding) => `skeleton ${finding.code} ${finding.where}`));
    console.log(`skeleton: ${found.filter((finding) => finding.level === "fail").length} fail, ${found.filter((finding) => finding.level === "warn").length} warn, ${found.filter((finding) => finding.level === "info").length} adjusted weeks`);
    for (const finding of found) console.log(`  [${finding.level}] ${finding.code} ${finding.where}: ${finding.detail}`);
  }
  const filled = externalRuns
    ? { plan: carried, reply: undefined as string | undefined, costUsd: 0, repaired: false, weeks: [] as { slots: unknown[]; fixed: unknown[] }[], findings: [] as { level: string; code: string; where: string; detail: string }[] }
    : await fillRuns({ plan: carried, profile: runnerProfileFromExport(raw, today), context, consent, catalog, triggers: SYNTHETIC_TRIGGERS, weekStarts, config: routineConfig, deps });
  if (!replay && filled.reply) writeFileSync(`${stem}-runs.json`, filled.reply);
  const after = filled.plan;
  if (externalRuns) {
    const external = checkExternalRuns(after, runnerProfileFromExport(raw, today), weekStarts);
    console.log(`external runs: ${external.filter((finding) => finding.level === "fail").length} fail, ${external.filter((finding) => finding.level === "warn").length} warn`);
    for (const finding of external) console.log(`  [${finding.level}] ${finding.code} ${finding.where}: ${finding.detail}`);
  }
  writeFileSync(`${stem}-merged.json`, JSON.stringify({ ...after, changes }, null, 2));
  const slotsWritten = filled.weeks.reduce((sum, week) => sum + week.slots.length, 0);
  const slotsKept = filled.weeks.reduce((sum, week) => sum + week.fixed.length, 0);
  console.log(`running specialist: $${filled.costUsd.toFixed(2)}${filled.repaired ? ", repaired" : ""}; wrote ${slotsWritten} runs, kept ${slotsKept}; ${filled.findings.filter((entry) => entry.level === "fail").length} fail`);
  for (const finding of filled.findings) console.log(`  [${finding.level}] ${finding.code} ${finding.where}: ${finding.detail}`);

  const findings = checkReview({ before, after, review, changes, firstWeek: from });
  const diff = diffPlans({ phases: before.phases, detailedWeeks: before.detailedWeeks.filter((week) => week.weekStart >= from) }, { phases: after.phases, detailedWeeks: after.detailedWeeks.filter((week) => week.weekStart >= from) });
  console.log(`\nreview: ${findings.filter((entry) => entry.level === "fail").length} fail, ${findings.filter((entry) => entry.level === "warn").length} warn; ${diff.sessions.length} sessions changed of ${diff.comparedSessions} compared, ${diff.phases.length} phases changed`);
  for (const finding of findings) console.log(`  [${finding.level}] ${finding.code} ${finding.where}: ${finding.detail}`);
  for (const change of changes) console.log(`  change ${change.where}: ${change.what} — ${change.why}`.slice(0, 420));
  const weekMinutes = (plan: CoachPlan, weekStart: string) => Object.values(plan.detailedWeeks.find((week) => week.weekStart === weekStart)?.days ?? {}).flat().reduce((sum, session) => sum + (session?.minutes ?? 0), 0);
  console.log(`  minutes per week, before -> after: ${weekStarts.map((weekStart) => `${weekStart.slice(5)} ${weekMinutes(before, weekStart)}->${weekMinutes(after, weekStart)}`).join("; ")}`);

  const requested = new Set(weekStarts);
  const facts: AuditFacts = {
    planStart: before.phases[0]!.startDate, races: [SYNTHETIC_RACE], baselineWeekMinutes: original ? original.baseline.total : SYNTHETIC_WEEKLY_MINUTES, maxTrainingDays: 6, maxSessionsPerDay: 2, minRunsPerWeek: 2, minSwimsPerWeek: 2,
    restricted: [{ label: "squat", pattern: "squat" }], held: [{ label: "sled", pattern: "sled" }], mustKeep: { label: "banded clamshell", pattern: "clamshell" }, evidence: numbersIn(prepared.payload),
  };
  const auditFindings = auditPlan(after, facts);
  const audit = summariseFindings(auditFindings);
  for (const finding of auditFindings.filter((entry) => entry.level !== "info")) console.log(`  [${finding.level}] audit ${finding.scope}/${finding.code}: ${finding.detail}`.slice(0, 300));
  const parts = checkSessionParts(after, catalog, SYNTHETIC_TRIGGERS, weekStarts);
  console.log(`audit: ${audit.fail} fail, ${audit.warn} warn; parts: ${parts.filter((entry) => entry.level === "fail").length} fail, ${parts.filter((entry) => entry.level === "warn").length} warn`);

  // The roadmap takes the reviewed plan only if nothing that checks it failed; a reply that explains a failure does not pass it.
  const gate = [
    ...findings.filter((entry) => entry.level === "fail").map((entry) => `review ${entry.code} ${entry.where}`),
    ...auditFindings.filter((entry) => entry.level === "fail").map((entry) => `audit ${entry.scope}/${entry.code}`),
    ...parts.filter((entry) => entry.level === "fail").map((entry) => `parts ${entry.code} ${entry.where}`),
    ...skeletonFails, ...filled.findings.filter((entry) => entry.level === "fail").map((entry) => `running ${entry.code} ${entry.where}`),
  ];
  const next = commitReview(roadmap, after, { id: `${scenario}-${today}`, baseVersion: roadmap.version, at: today, evidence: [...review.flags, ...(missedCount > 0 ? [`${missedCount} missed sessions`] : [])], changes, failures: gate });
  if (!next.committed) console.log(`roadmap: not committed (${next.reason}): ${next.detail.join("; ")}`);
  else console.log(`roadmap: version ${next.roadmap.version}, ${next.roadmap.decisions.length} decisions, last diff ${JSON.stringify(next.roadmap.decisions.at(-1)!.diff)}`);
  console.log(`goalAssessment: ${after.goalAssessment.slice(0, 600)}`);

  if (args.includes("--judge") && !replay) {
    const reviewed = await askCoach(routineConfig, {
      system: JUDGE_SYSTEM, task: judgeTask(), day: today,
      prepared: prepareModelPayload({ ...context, catalog: catalogLines(catalog), currentPlan: { phases: after.phases, detailedWeeks: after.detailedWeeks.filter((week) => requested.has(week.weekStart)) } }, consent),
    }, deps);
    writeFileSync(`${stem}-judge.json`, reviewed.text);
    const report = parseJudge(reviewed.text);
    console.log(`\njudge: $${reviewed.costUsd.toFixed(2)}`);
    if ("error" in report) console.log(`  ${report.error}`);
    else {
      console.log(`  scores ${Object.entries(report.scores).map(([key, value]) => `${key} ${value}`).join(", ")}`);
      for (const problem of report.problems) console.log(`  [${problem.severity}] ${problem.criterion} ${problem.where}: ${problem.issue} -> ${problem.fix}`.slice(0, 520));
      console.log(`  verdict: ${report.verdict.slice(0, 500)}`);
    }
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Unexpected failure.");
  process.exit(1);
});
