import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addDaysToYmd, mondayOfYmd } from "../src/lib/dates";
import { coachConfigFromEnv } from "../src/lib/coach/config";
import { assembleCoachContext } from "../src/lib/coach/context";
import { contextInputFromExport } from "../src/lib/coach/export-input";
import { garminSummaryFromExport } from "../src/lib/coach/garmin-summary";
import { intakeToLedger } from "../src/lib/coach/intake";
import { prepareModelPayload } from "../src/lib/coach/outbound";
import { parsePlan, type CoachPlan } from "../src/lib/coach/plan-eval";
import { memoryLedger } from "../src/lib/coach/provider";
import { fillRuns } from "../src/lib/coach/run-orchestrate";
import { formatPace, runnerProfileFromExport } from "../src/lib/coach/run-profile";
import { runBrief, runWeeks } from "../src/lib/coach/run-specialist";
import { seedCatalog } from "../src/lib/coach/seed-catalog";
import { catalogLines } from "../src/lib/coach/session-parts";
import { biometricsFromExport, trainingSummaryFromExport } from "../src/lib/coach/training-summary";
import type { Trigger } from "../src/lib/coach/triggers";

// Has the running specialist write the runs of a head-coach plan for a real athlete. Dry run unless --send: the dry run
// prints the athlete's running profile and the run slots, and what would be sent, and sends nothing.
// Files stay under .cache/coach-run. --consent shares health information; --garmin shares data from the athlete's Garmin account.
// --strip-runs treats the plan's runs as unwritten, so a plan from before the specialist can be tried.
// Usage: pnpm --filter @hta/web coach:real-runs <export.json> <intake.json> <triggers.json> --head=<plan.json> [--today=YYYY-MM-DD] [--strip-runs] [--consent] [--garmin] [--send]
const args = process.argv.slice(2);
const files = args.filter((arg) => !arg.startsWith("--"));
const flags = new Set(args.filter((arg) => arg.startsWith("--") && !arg.includes("=")));
const option = (name: string) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const [exportPath, intakePath, triggersPath] = files;
const headPath = option("head");
if (!exportPath || !intakePath || !triggersPath || !headPath) {
  console.error("Usage: pnpm --filter @hta/web coach:real-runs <export.json> <intake.json> <triggers.json> --head=<plan.json> [--today=YYYY-MM-DD] [--strip-runs] [--consent] [--garmin] [--send]");
  process.exit(1);
}

type Row = Record<string, unknown>;
const readJson = (path: string) => JSON.parse(readFileSync(path, "utf8")) as Row;

async function main(): Promise<void> {
  const raw = readJson(exportPath!);
  const intake = readJson(intakePath!);
  const triggers = (readJson(triggersPath!)["triggers"] ?? []) as Trigger[];
  const profile = (raw["profile"] ?? {}) as Row;
  const garmin = flags.has("--garmin");
  const consent = flags.has("--consent");
  const todayFlag = option("today");
  const input = { ...contextInputFromExport(raw, { garmin }), ...(todayFlag ? { today: todayFlag } : {}) };
  const today = input.today;
  const memory = intakeToLedger(intake, today);
  const head = parsePlan(readFileSync(headPath!, "utf8"));
  if (!("plan" in head)) { console.error(`The head-coach plan does not parse: ${head.errors.join(", ")}`); process.exit(1); }
  let plan: CoachPlan = head.plan;
  if (flags.has("--strip-runs")) {
    plan = { ...plan, detailedWeeks: plan.detailedWeeks.map((week) => ({ ...week, days: Object.fromEntries(Object.entries(week.days).map(([day, sessions]) => [day, (sessions ?? []).map((session) => (session.modality === "run" && !session.race ? { modality: session.modality, title: session.title, minutes: session.minutes, intensity: session.intensity } : session))])) })) };
  }
  const weekStarts = [0, 1, 2, 3].map((index) => addDaysToYmd(mondayOfYmd(today), 7 + index * 7)).filter((start) => plan.detailedWeeks.some((week) => week.weekStart === start));
  const runner = runnerProfileFromExport(raw, today);
  const context = {
    today, context: assembleCoachContext(input, memory), memory, limitations: triggers, training: trainingSummaryFromExport(raw), biometrics: biometricsFromExport(raw),
    garmin: garminSummaryFromExport(raw) ?? undefined, identity: [typeof profile["display_name"] === "string" ? (profile["display_name"] as string) : ""],
  };
  const catalog = seedCatalog();
  const slice = { ...plan, detailedWeeks: plan.detailedWeeks.filter((week) => weekStarts.includes(week.weekStart)) };
  const prepared = prepareModelPayload({ ...context, catalog: catalogLines(catalog.filter((entry) => entry.modality === "run")), brief: runBrief(runner, slice) }, { granted: consent, garmin });

  console.log(JSON.stringify({
    mode: flags.has("--send") ? "send" : "dry run, nothing sent", consentToHealthData: consent, consentToGarminData: garmin, tiers: prepared.manifest.tiers, bytes: prepared.manifest.bytes,
    weeks: weekStarts,
    profile: {
      evidence: runner.evidence, recentWeeklyMinutes: runner.recentWeeklyMinutes, peakWeeklyMinutes: runner.peakWeeklyMinutes, longestRun: runner.longestRun, daysSinceLastRun: runner.daysSinceLastRun,
      typicalPace: runner.typicalPaceSecPerKm ? formatPace(runner.typicalPaceSecPerKm) : null, hrBands: runner.hrBands, notes: runner.notes,
    },
    slots: runWeeks(slice, runner).map((week) => ({ weekStart: week.weekStart, headMinutes: week.headMinutes, maxMinutes: week.maxMinutes, maxRunMinutes: week.maxRunMinutes, slots: week.slots.map((slot) => `${slot.day} ${slot.minutes} ${slot.intensity}`), fixed: week.fixed.length })),
  }, null, 2));
  if (!flags.has("--send")) return;

  const result = await fillRuns({
    plan, profile: runner, context, consent: { granted: consent, garmin }, catalog, triggers, weekStarts, config: coachConfigFromEnv(process.env, "routine"), deps: { ledger: memoryLedger() },
  });
  const folder = join(process.cwd(), ".cache", "coach-run");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "plan-with-runs.json"), JSON.stringify(result.plan, null, 2));
  writeFileSync(join(folder, "runs-reply.json"), result.reply);
  console.log(JSON.stringify({
    costUsd: +result.costUsd.toFixed(3), repaired: result.repaired, errors: result.errors, unfilled: result.unfilled,
    failures: result.findings.filter((finding) => finding.level === "fail").map((finding) => `${finding.code} ${finding.where}: ${finding.detail}`),
    warnings: result.findings.filter((finding) => finding.level === "warn").map((finding) => `${finding.code} ${finding.where}: ${finding.detail}`),
    flags: result.flags,
  }, null, 2));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Unexpected failure.");
  process.exit(1);
});
