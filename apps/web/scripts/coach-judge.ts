import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { headOf, patchRoadmap } from "../src/lib/coach/accepted-roadmap";
import { athleteSkeleton, roadmapChangeOf, roadmapFactsOf } from "../src/lib/coach/athlete-skeleton";
import { coachConfigFromEnv } from "../src/lib/coach/config";
import { assembleCoachContext } from "../src/lib/coach/context";
import { contextInputFromExport } from "../src/lib/coach/export-input";
import { intakeToLedger } from "../src/lib/coach/intake";
import { prepareModelPayload } from "../src/lib/coach/outbound";
import { MODALITIES } from "../src/lib/coach/progression-eval";
import type { Skeleton } from "../src/lib/coach/progression-skeleton";
import { askCoach, memoryLedger } from "../src/lib/coach/provider";
import { compareBothOrders, parseSeasonVerdict, SEASON_JUDGE_SYSTEM, SEASON_JUDGE_TASK, seasonJudgeBrief, type SeasonVerdict } from "../src/lib/coach/season-judge";
import { readRoadmapState } from "./coach-roadmap-state";

// Judges the kept roadmap's season against the skeleton's for the same athlete, blind: a model reads both as the same plain table of weeks, in both orders,
// without being told which is which or why either is as it is (ADR 0095). Default is a dry run: nothing leaves the machine. --send asks the model twice and saves
// the replies; --replay reads the saved replies and asks nobody. --consent shares health information; --garmin shares data from the athlete's Garmin account.
const args = process.argv.slice(2);
const files = args.filter((arg) => !arg.startsWith("--"));
const flags = new Set(args.filter((arg) => arg.startsWith("--") && !arg.includes("=")));
const [exportPath, intakePath] = files;
if (!exportPath || !intakePath) {
  console.error("Usage: pnpm --filter @hta/web exec tsx scripts/coach-judge.ts <export.json> <intake.json> [--consent] [--garmin] [--external-runs] [--send | --replay]");
  process.exit(1);
}
type Row = Record<string, unknown>;
const readJson = (path: string) => JSON.parse(readFileSync(path, "utf8")) as Row;

async function main(): Promise<void> {
  const raw = readJson(exportPath!);
  const intake = readJson(intakePath!);
  const profile = (raw["profile"] ?? {}) as Row;
  const garmin = flags.has("--garmin");
  const consent = flags.has("--consent");
  const externalRuns = flags.has("--external-runs");
  const input = contextInputFromExport(raw, { garmin });
  const today = input.today;
  const memory = intakeToLedger(intake, today);
  const built = athleteSkeleton(raw, intake, { asOf: today, externalRuns });
  const facts = roadmapFactsOf(built, { externalRuns });

  const state = readRoadmapState();
  if (!state) throw new Error("No roadmap is kept; run coach:roadmap first.");
  const head = headOf(state.roadmap);
  const patched = patchRoadmap(state.roadmap, roadmapChangeOf(built, head.id, today, { externalRuns }));
  if (!patched.committed && patched.reason !== "unchanged") throw new Error(`The kept roadmap cannot follow the athlete's facts as they are now (${patched.reason}): ${patched.detail.join("; ")}`);
  const revision = patched.committed ? headOf(patched.roadmap) : head;
  const roadmapSeason: Skeleton = revision.skeleton;
  const skeletonSeason: Skeleton = built.skeleton;

  const peak = (season: Skeleton) => MODALITIES.map((key) => `${key} ${Math.max(...season.weeks.map((week) => week.minutes[key]))}`).join(", ");
  console.log(`seasons for ${facts.start} to ${facts.events.filter((event) => event.priority !== "C").at(-1)?.date}: roadmap ${revision.id} (${roadmapSeason.weeks.length} weeks) and the skeleton (${skeletonSeason.weeks.length} weeks)`);
  console.log(`  peak by modality, roadmap: ${peak(roadmapSeason)}`);
  console.log(`  peak by modality, skeleton: ${peak(skeletonSeason)}`);

  const folder = join(process.cwd(), ".cache", "coach-run");
  mkdirSync(folder, { recursive: true });
  const config = coachConfigFromEnv(!flags.has("--send") ? { COACH_AZURE_BASE_URL: "https://replay.invalid", COACH_AZURE_API_KEY: "replay" } : process.env, "plan");
  const verdicts: SeasonVerdict[] = [];
  for (const order of [1, 2] as const) {
    // Order 1 reads the roadmap's season as A, order 2 as B.
    const [A, B] = order === 1 ? [roadmapSeason, skeletonSeason] : [skeletonSeason, roadmapSeason];
    const prepared = prepareModelPayload({
      today, context: assembleCoachContext(input, memory), memory, limitations: built.avoid,
      identity: [typeof profile["display_name"] === "string" ? (profile["display_name"] as string) : ""],
      brief: seasonJudgeBrief({ facts, weeklyTime: { minutes: built.availability.weeklyMinutes, stated: built.availability.stated }, unavailable: built.unavailable, A, B }),
    }, { granted: consent, garmin });
    const file = join(folder, `season-judge-${order}.json`);
    let text: string;
    if (flags.has("--send")) {
      const result = await askCoach(config, { system: SEASON_JUDGE_SYSTEM, task: SEASON_JUDGE_TASK, prepared, day: today }, { ledger: memoryLedger() });
      writeFileSync(file, result.text);
      console.log(`order ${order}: ${result.inputTokens} in, ${result.outputTokens} out, $${result.costUsd.toFixed(2)}`);
      text = result.text;
    } else if (flags.has("--replay") && existsSync(file)) text = readFileSync(file, "utf8");
    else { console.log(`order ${order}: dry run, ${prepared.manifest.bytes} bytes, nothing sent`); continue; }
    const read = parseSeasonVerdict(text);
    if (!("verdict" in read)) { console.log(`order ${order}: not read: ${read.errors.join("; ")}`); return; }
    verdicts.push(read.verdict);
  }
  if (verdicts.length < 2) return;

  const [one, two] = verdicts as [SeasonVerdict, SeasonVerdict];
  const result = compareBothOrders(one, two);
  console.log(`\noverall (roadmap = first, skeleton = second): ${result.overall}; the two orders agreed on ${result.agreement === null ? "no criterion" : `${Math.round(result.agreement * 100)}% of criteria`}`);
  console.log(`confidence: order 1 ${one.confidence}, order 2 ${two.confidence}`);
  console.log("by criterion (roadmap / skeleton / no difference):");
  for (const [name, tally] of Object.entries(result.criteria)) console.log(`  ${name}: ${tally.first} / ${tally.second} / ${tally.neither}`);
  console.log("worst problem named in the roadmap's season:\n  " + (result.worst.first.join("\n  ") || "none"));
  console.log("worst problem named in the skeleton's season:\n  " + (result.worst.second.join("\n  ") || "none"));
  console.log("\nreasons, order 1 (roadmap read as A):");
  for (const entry of one.criteria) console.log(`  ${entry.name} -> ${entry.better}: ${entry.why}`);
  console.log("reasons, order 2 (roadmap read as B):");
  for (const entry of two.criteria) console.log(`  ${entry.name} -> ${entry.better}: ${entry.why}`);
}

main().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
