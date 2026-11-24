import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addDaysToYmd, mondayOfYmd } from "../src/lib/dates";
import { coachConfigFromEnv } from "../src/lib/coach/config";
import { assembleCoachContext } from "../src/lib/coach/context";
import { contextInputFromExport } from "../src/lib/coach/export-input";
import { garminSummaryFromExport } from "../src/lib/coach/garmin-summary";
import { intakeToLedger, watchRulesFromIntake } from "../src/lib/coach/intake";
import { parsePlan, DAYS, type CoachPlan, type PlanSession } from "../src/lib/coach/plan-eval";
import { memoryLedger, type Send } from "../src/lib/coach/provider";
import { fillRuns } from "../src/lib/coach/run-orchestrate";
import { runnerProfileFromExport } from "../src/lib/coach/run-profile";
import { runWeeks, stripRuns } from "../src/lib/coach/run-specialist";
import { seedCatalog } from "../src/lib/coach/seed-catalog";
import { SYNTHETIC_TRIGGERS, syntheticExport, syntheticIntake } from "../src/lib/coach/synthetic-athlete";
import { biometricsFromExport, trainingSummaryFromExport } from "../src/lib/coach/training-summary";
import { runJudgeTask, RUN_JUDGE_SYSTEM } from "../src/lib/coach/run-judge";
import { parseJudge } from "../src/lib/coach/plan-judge";
import { prepareModelPayload } from "../src/lib/coach/outbound";
import { runBrief } from "../src/lib/coach/run-specialist";
import { askCoach } from "../src/lib/coach/provider";
import { HEAD_SOURCE, RUN_SCENARIOS, RUN_SETUP, type RunScenario } from "./coach-scenarios";

// Fills the run slots of a saved head-coach plan with the running specialist and checks the result.
// Everything here is invented; nothing is personal data. Dry run unless --send.
// Usage: pnpm --filter @hta/web coach:run <base|illness|symptom|stall|progress|tempo|layoff> [--head=path] [--race=date] [--tag=name] [--judge] [--send | --replay]
// --replay re-checks the saved specialist reply without calling the model.
const args = process.argv.slice(2);
const scenario = args.find((arg) => !arg.startsWith("--")) as RunScenario | undefined;
const option = (name: string) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const send = args.includes("--send");
const replay = args.includes("--replay");
if (!scenario || !(RUN_SCENARIOS as readonly string[]).includes(scenario)) {
  console.error("Usage: pnpm --filter @hta/web coach:run <base|illness|symptom|stall|progress|tempo|layoff> [--head=path] [--race=date] [--tag=name] [--judge] [--send | --replay]");
  process.exit(1);
}

function describe(session: PlanSession): string {
  const parts = (session.parts ?? []).map((part) => part.kind !== "cardio" ? part.kind
    : `${part.slug}${(part.repeats ?? 1) > 1 ? ` x${part.repeats}` : ""} [${part.intervals.map((interval) => `${interval.label} (${interval.effort} ${interval.seconds !== undefined ? `${Math.round(interval.seconds / 60)}min` : `${interval.metres}m`})`).join(" / ")}]`);
  return `${session.title} (${session.minutes} min, ${session.intensity})${parts.length > 0 ? `\n      ${parts.join("\n      ")}` : ""}`;
}

async function main(): Promise<void> {
  const setup = RUN_SETUP[scenario!];
  const raw = syntheticExport(setup.options);
  const intake = syntheticIntake(setup.intake);
  const input = contextInputFromExport(raw, { garmin: true });
  const today = input.today;
  const memory = intakeToLedger(intake, today);
  const folder = join(process.cwd(), ".cache", "coach-run-synthetic");
  mkdirSync(folder, { recursive: true });
  const headPath = option("head") ?? join(process.cwd(), ".cache", "coach-adapt", `${HEAD_SOURCE[scenario!]}-parts-1.json`);
  if (!existsSync(headPath)) { console.error(`No head-coach plan at ${headPath}.`); process.exit(1); }
  const head = parsePlan(readFileSync(headPath, "utf8"));
  if (!("plan" in head)) { console.error(`The head-coach plan does not parse: ${head.errors.join(", ")}`); process.exit(1); }
  head.plan = stripRuns(head.plan);
  const raceOn = option("race");
  if (raceOn) {
    const week = head.plan.detailedWeeks.find((entry) => raceOn >= entry.weekStart && raceOn < addDaysToYmd(entry.weekStart, 7));
    const day = week && DAYS[Math.round((Date.parse(raceOn) - Date.parse(week.weekStart)) / 86_400_000)];
    if (!week || !day) { console.error("--race is not inside a detailed week."); process.exit(1); }
    week.days[day] = [{ modality: "hyrox", title: "Race", minutes: 90, intensity: "hard", race: true }];
  }

  const from = addDaysToYmd(mondayOfYmd(today), 7);
  const weekStarts = [0, 1, 2, 3].map((index) => addDaysToYmd(from, index * 7));
  const profile = runnerProfileFromExport(raw, today);
  const replyFile = join(folder, `${scenario}${option("tag") ? `-${option("tag")}` : ""}-reply.json`);
  const context = {
    today, context: assembleCoachContext(input, memory), memory, limitations: SYNTHETIC_TRIGGERS,
    training: trainingSummaryFromExport(raw), biometrics: biometricsFromExport(raw), garmin: garminSummaryFromExport(raw, watchRulesFromIntake(intake)) ?? undefined,
    identity: ["Alex Example"],
  };
  console.log(`scenario ${scenario}: today ${today}, weeks ${weekStarts.join(" ")}, profile evidence ${profile.evidence}, recent run minutes ${profile.recentWeeklyMinutes}, peak ${profile.peakWeeklyMinutes}`);
  if (!send && !replay) {
    for (const week of runWeeks({ ...head.plan, detailedWeeks: head.plan.detailedWeeks.filter((entry) => weekStarts.includes(entry.weekStart)) }, profile)) {
      console.log(`week ${week.weekStart}: head ${week.headMinutes} min, limit ${week.maxMinutes}, longest ${week.maxRunMinutes}; ${week.slots.map((slot) => `${slot.day}#${slot.slot} ${slot.minutes} ${slot.intensity} "${slot.title.slice(0, 40)}"`).join("; ")}`);
    }
    console.log("dry run, nothing sent");
    return;
  }
  if (replay && !existsSync(replyFile)) { console.error(`No saved reply at ${replyFile}.`); process.exit(1); }

  const replaySend: Send = async () => ({
    status: 200, headers: {},
    text: JSON.stringify({ status: "completed", output: [{ content: [{ type: "output_text", text: readFileSync(replyFile, "utf8") }] }], usage: { input_tokens: 0, output_tokens: 0 } }),
  });
  const config = replay ? { ...coachConfigFromEnv({ COACH_AZURE_BASE_URL: "https://replay.invalid", COACH_AZURE_API_KEY: "replay" }, "routine") } : { ...coachConfigFromEnv(process.env, "routine") };
  const result = await fillRuns({
    plan: head.plan, profile, context, consent: { granted: true, garmin: true }, catalog: seedCatalog(), triggers: SYNTHETIC_TRIGGERS, weekStarts,
    config, deps: { ledger: memoryLedger(), ...(replay ? { send: replaySend } : {}) },
  });
  if (!replay) writeFileSync(replyFile, result.reply);
  writeFileSync(replyFile.replace("-reply.json", "-merged.json"), JSON.stringify(result.plan, null, 2));

  console.log(`specialist: $${result.costUsd.toFixed(2)}${result.repaired ? ", repaired after failed checks" : ""}${result.errors.length > 0 ? `, reply errors: ${result.errors.join(" | ")}` : ""}`);
  const fails = result.findings.filter((finding) => finding.level === "fail");
  const warns = result.findings.filter((finding) => finding.level === "warn");
  console.log(`checks: ${fails.length} fail, ${warns.length} warn; unfilled ${result.unfilled.length}, unknown ${result.unknown.length}`);
  for (const finding of [...fails, ...warns]) console.log(`  [${finding.level}] ${finding.code} ${finding.where}: ${finding.detail}`);
  for (const flag of result.flags) console.log(`  flag ${flag.where}: ${flag.issue}`);
  for (const week of result.weeks) {
    const merged = (result.plan as CoachPlan).detailedWeeks.find((entry) => entry.weekStart === week.weekStart);
    const total = Object.values(merged?.days ?? {}).flat().filter((session) => session?.modality === "run" && !session.race).reduce((sum, session) => sum + (session?.minutes ?? 0), 0);
    console.log(`\nweek ${week.weekStart} (${week.phase?.name ?? "no phase"}): head ${week.headMinutes} min, limit ${week.maxMinutes ?? "none"}, longest run limit ${week.maxRunMinutes}, specialist ${total} min`);
    for (const slot of week.slots) {
      const session = merged?.days[slot.day]?.[slot.slot];
      console.log(`  ${slot.day} #${slot.slot} head: ${slot.title} (${slot.minutes} min, ${slot.intensity})\n    -> ${session ? describe(session) : "missing"}`);
    }
  }
  if (args.includes("--judge") && !replay) {
    const requested = new Set(weekStarts);
    const slice: CoachPlan = { ...result.plan, detailedWeeks: result.plan.detailedWeeks.filter((week) => requested.has(week.weekStart)) };
    const prepared = prepareModelPayload({ ...context, currentPlan: { phases: slice.phases, detailedWeeks: slice.detailedWeeks }, brief: runBrief(profile, slice) }, { granted: true, garmin: true });
    const reviewed = await askCoach(config, { system: RUN_JUDGE_SYSTEM, task: runJudgeTask(), prepared, day: today }, { ledger: memoryLedger() });
    writeFileSync(replyFile.replace("-reply.json", "-judge.json"), reviewed.text);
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
