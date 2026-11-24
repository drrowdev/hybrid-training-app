import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addDaysToYmd, mondayOfYmd } from "../src/lib/dates";
import { COACH_SYSTEM_PROMPT, planTask } from "../src/lib/coach/coach-prompts";
import { coachConfigFromEnv } from "../src/lib/coach/config";
import { assembleCoachContext } from "../src/lib/coach/context";
import { contextInputFromExport } from "../src/lib/coach/export-input";
import { intakeToLedger, watchRulesFromIntake } from "../src/lib/coach/intake";
import { prepareModelPayload } from "../src/lib/coach/outbound";
import { parsePlan } from "../src/lib/coach/plan-eval";
import { askCoach, memoryLedger } from "../src/lib/coach/provider";
import { garminSummaryFromExport } from "../src/lib/coach/garmin-summary";
import { seedCatalog } from "../src/lib/coach/seed-catalog";
import { catalogLines, checkSessionParts } from "../src/lib/coach/session-parts";
import { biometricsFromExport, trainingSummaryFromExport } from "../src/lib/coach/training-summary";
import type { Trigger } from "../src/lib/coach/triggers";

// Builds what the coach would send for a real athlete and, only with --send, asks the plan model.
// Default is a dry run: nothing leaves the machine. Local files stay under .cache/coach-run.
// --consent shares health information; --garmin shares data from the athlete's Garmin account.
// --parts asks for each session's exercises from the app's movement catalog, so the plan can be applied.
// --today=YYYY-MM-DD plans as of that date instead of the day of the export.
const args = process.argv.slice(2);
const files = args.filter((arg) => !arg.startsWith("--"));
const flags = new Set(args.filter((arg) => arg.startsWith("--") && !arg.includes("=")));
const [exportPath, intakePath, triggersPath] = files;
if (!exportPath || !intakePath || !triggersPath) {
  console.error("Usage: pnpm --filter @hta/web coach:plan <export.json> <intake.json> <triggers.json> [--consent] [--garmin] [--parts] [--send]");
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
  const todayFlag = args.find((arg) => arg.startsWith("--today="))?.slice("--today=".length);
  if (todayFlag !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(todayFlag)) throw new Error("--today takes a date, such as --today=2026-11-23.");
  const input = { ...contextInputFromExport(raw, { garmin }), ...(todayFlag ? { today: todayFlag } : {}) };
  const today = input.today;
  const memory = intakeToLedger(intake, today);
  const consent = flags.has("--consent");
  const withParts = flags.has("--parts");
  const catalog = seedCatalog();

  const prepared = prepareModelPayload({
    today, context: assembleCoachContext(input, memory), memory, limitations: triggers,
    training: trainingSummaryFromExport(raw), biometrics: biometricsFromExport(raw),
    garmin: garminSummaryFromExport(raw, watchRulesFromIntake(intake)) ?? undefined,
    identity: [typeof profile["display_name"] === "string" ? (profile["display_name"] as string) : ""],
    ...(withParts ? { catalog: catalogLines(catalog) } : {}),
  }, { granted: consent, garmin });

  const lastRace = (intake["goals"] as { events: { date: string }[] }).events.map((event) => event.date).sort().at(-1)!;
  const from = addDaysToYmd(mondayOfYmd(today), 7);
  const weekStarts = [0, 1, 2, 3].map((index) => addDaysToYmd(from, index * 7));
  const task = planTask({ today, from, to: lastRace, detailedWeekStarts: weekStarts, withParts });

  const folder = join(process.cwd(), ".cache", "coach-run");
  mkdirSync(folder, { recursive: true });
  const payloadFile = join(folder, `payload${consent ? "-with-health" : "-training-only"}${garmin ? "-garmin" : ""}${withParts ? "-parts" : ""}.json`);
  writeFileSync(payloadFile, JSON.stringify(prepared.payload, null, 2));

  const { manifest } = prepared;
  const estimatedInput = Math.ceil((Buffer.byteLength(prepared.body) + Buffer.byteLength(COACH_SYSTEM_PROMPT) + Buffer.byteLength(task)) / 3);
  console.log(JSON.stringify({
    mode: flags.has("--send") ? "send" : "dry run, nothing sent", consentToHealthData: consent, consentToGarminData: garmin, tiers: manifest.tiers, fields: manifest.fields,
    memoryEntries: manifest.memoryEntries, withheld: manifest.withheld, bytes: manifest.bytes, sha256: manifest.sha256.slice(0, 16),
    estimatedInputTokens: estimatedInput, estimatedInputCostUsd: +(estimatedInput * 9.6 / 1e6).toFixed(4),
    factsStatus: Object.fromEntries(Object.entries(prepared.payload.context).filter(([key]) => key !== "questions").map(([key, fact]) => [key, (fact as { status?: string }).status])),
    questions: prepared.payload.context.questions.map((question) => `${question.code} (${question.blocks})`),
    payloadFile,
  }, null, 2));
  if (!flags.has("--send")) return;

  const result = await askCoach(coachConfigFromEnv(process.env, "plan"), { system: COACH_SYSTEM_PROMPT, task, prepared, day: today }, { ledger: memoryLedger() });
  const replyFile = join(folder, withParts ? "plan-reply-parts.json" : "plan-reply.json");
  writeFileSync(replyFile, result.text);
  const parsed = parsePlan(result.text);
  const partFindings = withParts && "plan" in parsed ? checkSessionParts(parsed.plan, catalog, triggers, weekStarts) : [];
  console.log(JSON.stringify({
    replyFile, tokensIn: result.inputTokens, tokensOut: result.outputTokens, costUsd: +result.costUsd.toFixed(4), requestId: result.requestId,
    reply: "plan" in parsed
      ? { phases: parsed.plan.phases.length, detailedWeeks: parsed.plan.detailedWeeks.length, questions: parsed.plan.questions.length, assumptions: parsed.plan.assumptions.length }
      : { schemaErrors: parsed.errors },
    ...(withParts ? { parts: partFindings.map((finding) => `${finding.level} ${finding.code} ${finding.where}: ${finding.detail}`) } : {}),
  }, null, 2));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Unexpected failure.");
  process.exit(1);
});
