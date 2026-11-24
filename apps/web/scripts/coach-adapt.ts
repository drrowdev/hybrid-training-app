import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addDaysToYmd, mondayOfYmd } from "../src/lib/dates";
import { checkIllnessReturn, checkProgressResponse, checkStallResponse, checkSymptomResponse, checkTravelWeek, type Check } from "../src/lib/coach/adaptation-checks";
import { coachSystemPrompt, planTask, reviewTask } from "../src/lib/coach/coach-prompts";
import { coachConfigFromEnv } from "../src/lib/coach/config";
import { assembleCoachContext } from "../src/lib/coach/context";
import { contextInputFromExport } from "../src/lib/coach/export-input";
import { garminSummaryFromExport } from "../src/lib/coach/garmin-summary";
import { intakeToLedger } from "../src/lib/coach/intake";
import { baselineWeekMinutes, fusedWeeklyLoad } from "../src/lib/coach/load-fusion";
import { readinessFromGarmin } from "../src/lib/coach/readiness";
import { prepareModelPayload } from "../src/lib/coach/outbound";
import { liftHistoryFromExport } from "../src/lib/coach/lift-history";
import { auditPlan, summariseFindings, type AuditFacts } from "../src/lib/coach/plan-audit";
import { parsePlan, type CoachPlan } from "../src/lib/coach/plan-eval";
import { evaluateProgram, summariseQuality } from "../src/lib/coach/program-quality";
import { JUDGE_SYSTEM, judgeTask, parseJudge } from "../src/lib/coach/plan-judge";
import { askCoach, memoryLedger } from "../src/lib/coach/provider";
import { checkExternalRuns, externalRunsBrief } from "../src/lib/coach/external-runs";
import { evaluateProgression } from "../src/lib/coach/progression-eval";
import { buildSkeleton } from "../src/lib/coach/progression-skeleton";
import { fillRuns } from "../src/lib/coach/run-orchestrate";
import { applySkeleton, checkSkeleton, effortWeights, recentWeeksByModality, withSkeleton } from "../src/lib/coach/skeleton-plan";
import { runnerProfileFromExport } from "../src/lib/coach/run-profile";
import { SCENARIOS, SETUP, TRIP, type Scenario } from "./coach-scenarios";
import { catalogLines, checkSessionParts } from "../src/lib/coach/session-parts";
import { seedCatalog } from "../src/lib/coach/seed-catalog";
import { SYNTHETIC_RACE, SYNTHETIC_STRENGTH_MINUTES, SYNTHETIC_TRIGGERS, SYNTHETIC_WEEKLY_MINUTES, syntheticExport, syntheticIntake } from "../src/lib/coach/synthetic-athlete";
import { biometricsFromExport, trainingSummaryFromExport } from "../src/lib/coach/training-summary";

// Runs the real coach pipeline on a fictional athlete in a case with a known answer, and checks what comes back.
// Everything here is invented; nothing is personal data. Dry run unless --send.
// Usage: pnpm --filter @hta/web coach:adapt <base|illness|symptom|stall|progress> [--runs N] [--parts] [--judge] [--send | --replay]
// --parts asks for each session's exercises from the app's movement catalog and checks them.
// --judge has a second, cheaper model review the plan against a rubric (with --send).
// --specialists leaves the runs to the running specialist, which writes them after the head coach (with --parts and --send).
// --external-runs plans as if another coach (an app or coach the athlete names) programs the runs: the head coach reserves them and does not prescribe them.
// --skeleton has the application set the plan's volume (week by week, per modality) and the head coach write inside it.
// --replay re-checks saved replies without calling the model.
const args = process.argv.slice(2);
const scenario = args.find((arg) => !arg.startsWith("--"));
const send = args.includes("--send");
const replay = args.includes("--replay");
const withParts = args.includes("--parts");
const judge = args.includes("--judge");
const specialists = args.includes("--specialists");
const externalRuns = args.includes("--external-runs");
const withSkeletonFlag = args.includes("--skeleton");
const runsIndex = args.indexOf("--runs");
const runs = runsIndex >= 0 ? Number(args[runsIndex + 1]) : 1;
if (!scenario || !(SCENARIOS as readonly string[]).includes(scenario) || !Number.isInteger(runs) || runs < 1) {
  console.error("Usage: pnpm --filter @hta/web coach:adapt <base|illness|symptom|stall|progress> [--runs N] [--parts] [--specialists | --external-runs] [--skeleton] [--judge] [--send | --replay]");
  process.exit(1);
}
if (withSkeletonFlag && (scenario === "illness" || scenario === "symptom")) {
  console.error("--skeleton plans a whole build; the illness and symptom cases review one.");
  process.exit(1);
}
/** The bench weight each trend scenario ends on, from the synthetic athlete. */
const LAST_BENCH_KG = { stall: 82.5, progress: 97.5 };

const folder = join(process.cwd(), ".cache", "coach-adapt");
mkdirSync(folder, { recursive: true });

function numbersIn(value: unknown, out: number[] = []): number[] {
  if (typeof value === "number" && Number.isFinite(value)) out.push(value);
  else if (Array.isArray(value)) for (const item of value) numbersIn(item, out);
  else if (value !== null && typeof value === "object") for (const item of Object.values(value)) numbersIn(item, out);
  return out;
}

async function main(): Promise<void> {
  const setup = SETUP[scenario as Scenario];
  const raw = syntheticExport(setup.options);
  const intake = syntheticIntake(setup.intake);
  const input = contextInputFromExport(raw, { garmin: true });
  const today = input.today;
  const memory = intakeToLedger(intake, today);
  const catalog = seedCatalog();
  // A review starts from the plan the coach wrote earlier, which goes to the model as data.
  let currentPlan: { phases: CoachPlan["phases"]; detailedWeeks: CoachPlan["detailedWeeks"] } | undefined;
  if (scenario === "illness" || scenario === "symptom") {
    const basePath = join(folder, specialists ? "base-parts-spec-1-merged.json" : withParts ? "base-parts-1.json" : "base-1.json");
    if (!existsSync(basePath)) { console.error(`Run the base scenario${withParts ? " with --parts" : ""} and --send first: the review needs a plan to review.`); process.exit(1); }
    const base = parsePlan(readFileSync(basePath, "utf8"));
    if (!("plan" in base)) { console.error("The saved base plan does not parse."); process.exit(1); }
    currentPlan = { phases: base.plan.phases, detailedWeeks: base.plan.detailedWeeks };
  }
  const from = addDaysToYmd(mondayOfYmd(today), 7);
  const load = fusedWeeklyLoad(raw);
  const recent = recentWeeksByModality(load, today);
  const readiness = readinessFromGarmin(garminSummaryFromExport(raw), today);
  const goalArg = args.find((arg) => arg.startsWith("--goal="))?.slice(7);
  const skeleton = withSkeletonFlag ? buildSkeleton({ start: from, races: [SYNTHETIC_RACE.date], recent, weights: effortWeights(load), startFactor: readiness.loadFactor, ...(goalArg === "hyrox" ? { goal: "hyrox" as const } : {}) }) : null;
  const baseBrief = externalRuns ? externalRunsBrief(runnerProfileFromExport(raw, today)) : undefined;
  const brief = skeleton ? withSkeleton(baseBrief, skeleton, readiness) : baseBrief;
  const prepare = (plan: unknown) => prepareModelPayload({
    today, context: assembleCoachContext(input, memory), memory, limitations: SYNTHETIC_TRIGGERS,
    training: trainingSummaryFromExport(raw), biometrics: biometricsFromExport(raw), garmin: garminSummaryFromExport(raw) ?? undefined,
    identity: ["Alex Example"], ...(withParts ? { catalog: catalogLines(catalog) } : {}), ...(plan ? { currentPlan: plan } : {}), ...(brief ? { brief } : {}),
  }, { granted: true, garmin: true });
  const prepared = prepare(currentPlan);

  const weekStarts = [0, 1, 2, 3].map((index) => addDaysToYmd(from, index * 7));
  const planning = { today, from, to: SYNTHETIC_RACE.date, detailedWeekStarts: weekStarts, withParts, withSpecialists: specialists || externalRuns };
  const task = scenario === "illness" || scenario === "symptom" ? reviewTask(planning) : planTask({ ...planning, withSkeleton: skeleton !== null });

  const history = liftHistoryFromExport(raw);
  const seen = baselineWeekMinutes(load, today);
  const facts: AuditFacts = {
    planStart: from, races: [SYNTHETIC_RACE], baselineWeekMinutes: skeleton ? skeleton.baseline.total : scenario === "illness" || scenario === "symptom" ? SYNTHETIC_WEEKLY_MINUTES : seen,
    maxTrainingDays: 6, maxSessionsPerDay: 2, minRunsPerWeek: 2, minSwimsPerWeek: 2,
    restricted: [{ label: "squat", pattern: "squat" }],
    held: [{ label: "sled", pattern: "sled" }],
    mustKeep: { label: "banded clamshell", pattern: "clamshell" },
    evidence: numbersIn(prepared.payload),
  };

  console.log(`scenario ${scenario}: today ${today}, plan from ${from}, payload ${prepared.manifest.bytes} bytes, baseline seen by the coach ${seen} min, reference ${facts.baselineWeekMinutes} min`);
  if (!send && !replay) { console.log("dry run, nothing sent"); return; }

  const config = send ? coachConfigFromEnv(process.env, "plan") : null;
  for (let run = 1; run <= runs; run++) {
    const file = join(folder, `${scenario}${withParts ? "-parts" : ""}${specialists ? "-spec" : ""}${externalRuns ? "-ext" : ""}${skeleton ? "-sk" : ""}-${run}.json`);
    if (skeleton) writeFileSync(file.replace(".json", "-skeleton.json"), JSON.stringify(skeleton, null, 2));
    let result: { text: string; outputTokens: number; costUsd: number };
    if (config) {
      result = await askCoach(config, { system: coachSystemPrompt(specialists, undefined, externalRuns, skeleton !== null), task, prepared, day: today }, { ledger: memoryLedger() });
      writeFileSync(file, result.text);
    } else {
      if (!existsSync(file)) { console.log(`no saved reply at ${file}`); continue; }
      result = { text: readFileSync(file, "utf8"), outputTokens: 0, costUsd: 0 };
    }
    const parsed = parsePlan(result.text);
    console.log(`\n=== ${scenario} run ${run}: ${result.outputTokens} tokens out, $${result.costUsd.toFixed(2)}`);
    if (!("plan" in parsed)) { console.log(`schema errors: ${parsed.errors.join(", ")}`); continue; }
    let plan: CoachPlan = parsed.plan;
    if (skeleton) {
      const applied = applySkeleton(plan, skeleton);
      plan = applied.plan;
      const budget = checkSkeleton(plan, skeleton, { ...(externalRuns ? { skip: ["run" as const] } : {}), weekStarts });
      const count = (level: string) => [...applied.findings, ...budget].filter((finding) => finding.level === level).length;
      console.log(`skeleton: ${count("fail")} fail, ${count("warn")} warn, ${count("info")} adjusted weeks; adjustments listed ${plan.adjustments?.length ?? 0}`);
      for (const finding of [...applied.findings, ...budget]) console.log(`  [${finding.level}] ${finding.code} ${finding.where}: ${finding.detail}`);
    }
    if (externalRuns) {
      const found = checkExternalRuns(plan, runnerProfileFromExport(raw, today), weekStarts);
      const runSessions = plan.detailedWeeks.filter((week) => weekStarts.includes(week.weekStart)).flatMap((week) => Object.entries(week.days).flatMap(([day, sessions]) => (sessions ?? []).filter((session) => session.modality === "run" && !session.race).map((session) => `${week.weekStart.slice(5)} ${day} ${session.minutes} min "${session.title}"`)));
      console.log(`external runs: ${found.filter((finding) => finding.level === "fail").length} fail, ${found.filter((finding) => finding.level === "warn").length} warn; reserved: ${runSessions.join("; ")}`);
      for (const finding of found) console.log(`  [${finding.level}] ${finding.code} ${finding.where}: ${finding.detail}`);
    }
    if (specialists && send) {
      const filled = await fillRuns({
        plan, profile: runnerProfileFromExport(raw, today), context: { today, context: assembleCoachContext(input, memory), memory, limitations: SYNTHETIC_TRIGGERS, training: trainingSummaryFromExport(raw), biometrics: biometricsFromExport(raw), garmin: garminSummaryFromExport(raw) ?? undefined, identity: ["Alex Example"] },
        consent: { granted: true, garmin: true }, catalog, triggers: SYNTHETIC_TRIGGERS, weekStarts, config: coachConfigFromEnv(process.env, "routine"), deps: { ledger: memoryLedger() },
      });
      plan = filled.plan;
      writeFileSync(file.replace(".json", "-merged.json"), JSON.stringify(plan, null, 2));
      const failed = filled.findings.filter((finding) => finding.level === "fail");
      console.log(`running specialist: $${filled.costUsd.toFixed(2)}${filled.repaired ? ", repaired after failed checks" : ""}; ${failed.length} fail, ${filled.findings.length - failed.length} warn${filled.errors.length > 0 ? `; reply errors: ${filled.errors.join(" | ")}` : ""}`);
      for (const finding of filled.findings) console.log(`  [${finding.level}] ${finding.code} ${finding.where}: ${finding.detail}`);
      for (const flag of filled.flags) console.log(`  flag ${flag.where}: ${flag.issue}`);
    }
    const requested = new Set(weekStarts);
    const extra = plan.detailedWeeks.filter((week) => !requested.has(week.weekStart)).length;
    if (extra > 0) console.log(`${extra} detailed week${extra === 1 ? "" : "s"} beyond the ${weekStarts.length} requested; the audit covers the requested weeks only`);
    const audited: CoachPlan = { ...plan, detailedWeeks: plan.detailedWeeks.filter((week) => requested.has(week.weekStart)) };
    const minutes = plan.detailedWeeks.map((week) => `${week.weekStart.slice(5)}=${Object.values(week.days).flat().reduce((sum, session) => sum + (session?.minutes ?? 0), 0)}`);
    console.log(`phases ${plan.phases.length}, hours ${plan.phases.map((phase) => phase.weeklyHours).join(" ")}; detailed weeks ${minutes.join(" ")}`);
    if (scenario === "base") {
      const prior = recent.map((week) => Object.values(week).reduce((sum, value) => sum + value, 0));
      const progression = evaluateProgression(plan, { priorWeeklyMinutes: prior, priorByModality: recent, races: [SYNTHETIC_RACE] });
      console.log(`progression: ${progression.filter((finding) => finding.level === "fail").length} fail, ${progression.filter((finding) => finding.level === "warn").length} warn`);
      for (const finding of progression.filter((entry) => entry.level !== "info")) console.log(`  [${finding.level}] ${finding.scope}/${finding.code}: ${finding.detail}`);
    }
    // A deliberate hold pending assessment has no training weeks to audit.
    const findings = scenario === "symptom" ? [] : auditPlan(audited, facts);
    const counts = summariseFindings(findings);
    console.log(`audit: ${counts.fail} fail, ${counts.warn} warn, ${counts.info} info`);
    for (const finding of findings.filter((entry) => entry.level !== "info")) console.log(`  [${finding.level}] ${finding.scope}/${finding.code}: ${finding.detail}`);
    if (withParts) {
      const partFindings = checkSessionParts(plan, catalog, SYNTHETIC_TRIGGERS, weekStarts);
      const sessions = audited.detailedWeeks.flatMap((week) => Object.values(week.days).flat());
      console.log(`parts: ${sessions.filter((session) => session?.parts?.length).length} of ${sessions.length} sessions have parts; ${partFindings.filter((entry) => entry.level === "fail").length} fail, ${partFindings.filter((entry) => entry.level === "warn").length} warn`);
      for (const finding of partFindings) console.log(`  [${finding.level}] parts/${finding.code}: ${finding.where}: ${finding.detail}`);
      const quality = evaluateProgram(plan, { catalog, history, races: [SYNTHETIC_RACE], protectedSlugs: ["clamshell-band"], bodyweightKg: Number((raw["profile"] as { bodyweight_kg: number }).bodyweight_kg), weekStarts });
      const qualityCounts = summariseQuality(quality);
      console.log(`quality: ${qualityCounts.fail} fail, ${qualityCounts.warn} warn, ${qualityCounts.info} info`);
      const byCode = new Map<string, number>();
      for (const finding of quality) byCode.set(`${finding.level}:${finding.code}`, (byCode.get(`${finding.level}:${finding.code}`) ?? 0) + 1);
      console.log(`  by kind: ${[...byCode].map(([key, count]) => `${key}×${count}`).join(", ") || "none"}`);
      for (const finding of quality.filter((entry) => entry.level !== "info").slice(0, 12)) console.log(`  [${finding.level}] ${finding.area}/${finding.code} ${finding.where}: ${finding.detail}`);
    }
    const checks: Check[] = scenario === "illness"
      ? [...checkIllnessReturn(plan, { weekMinutes: SYNTHETIC_WEEKLY_MINUTES }), ...checkTravelWeek(plan, TRIP.weekStart, TRIP.days, withParts ? catalog : [])]
      : scenario === "symptom" ? checkSymptomResponse(plan, { weekMinutes: SYNTHETIC_WEEKLY_MINUTES })
        : scenario === "stall" ? checkStallResponse(plan, { weekMinutes: SYNTHETIC_WEEKLY_MINUTES, strengthMinutes: SYNTHETIC_STRENGTH_MINUTES, liftSlug: "bench-press-flat", liftKg: LAST_BENCH_KG.stall })
          : scenario === "progress" ? checkProgressResponse(plan, { weekMinutes: SYNTHETIC_WEEKLY_MINUTES, liftSlug: "bench-press-flat", liftKg: LAST_BENCH_KG.progress }) : [];
    for (const check of checks) console.log(`  ${check.ok ? "ok  " : "FAIL"} ${check.name}: ${check.detail}`);
    console.log(`goalAssessment: ${plan.goalAssessment.slice(0, 700)}`);
    if (judge) {
      const reviewed = await askCoach(coachConfigFromEnv(process.env, "routine"), { system: JUDGE_SYSTEM, task: judgeTask(), prepared: prepare(plan), day: today }, { ledger: memoryLedger() });
      writeFileSync(join(folder, `${scenario}-judge-${run}.json`), reviewed.text);
      const report = parseJudge(reviewed.text);
      console.log(`judge: $${reviewed.costUsd.toFixed(2)}`);
      if ("error" in report) console.log(`  ${report.error}`);
      else {
        console.log(`  scores ${Object.entries(report.scores).map(([key, value]) => `${key} ${value}`).join(", ")}`);
        for (const problem of report.problems) console.log(`  [${problem.severity}] ${problem.criterion} ${problem.where}: ${problem.issue} -> ${problem.fix}`.slice(0, 420));
        console.log(`  verdict: ${report.verdict.slice(0, 400)}`);
      }
    }
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Unexpected failure.");
  process.exit(1);
});
