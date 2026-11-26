import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addDaysToYmd } from "../src/lib/dates";
import { headOf, patchRoadmap } from "../src/lib/coach/accepted-roadmap";
import { athleteSkeleton, roadmapChangeOf } from "../src/lib/coach/athlete-skeleton";
import { coachConfigForApp } from "../src/lib/coach/app-config";
import { coachConfigFromEnv } from "../src/lib/coach/config";
import { assembleCoachContext } from "../src/lib/coach/context";
import { contextInputFromExport } from "../src/lib/coach/export-input";
import { intakeToLedger } from "../src/lib/coach/intake";
import { describeLived, livedAgainstRoadmap } from "../src/lib/coach/lived-vs-roadmap";
import { prepareModelPayload } from "../src/lib/coach/outbound";
import { MODALITIES } from "../src/lib/coach/progression-eval";
import { askCoach, memoryLedger } from "../src/lib/coach/provider";
import { numbersNotGiven, parseWeeklyNote, WEEKLY_NOTE_SYSTEM, WEEKLY_NOTE_TASK, weeklyNoteBrief } from "../src/lib/coach/weekly-note";
import { weekRead } from "../src/lib/coach/week-read";
import { readRoadmapState, roadmapStatePath, writeRoadmapState } from "./coach-roadmap-state";

// Carries the roadmap the coach keeps forward by a week or more, from what the athlete did: says what they did against the weeks it had for them, works the weeks ahead
// out again from where they are (the coach's phases stay as proposed), and with --keep keeps the result as the next revision. With --send the coach writes the athlete
// a note on it (--consent shares health information; --garmin shares data from the athlete's Garmin account). Otherwise nothing is sent anywhere.
// --asof=YYYY-MM-DD reads the export as it stood on that day, so a run of weeks that have since gone by can be carried forward one at a time.
// With --routine the note is written with the routine tier as the application writes it, and not the plan tier.
// Usage: pnpm --filter @hta/web exec tsx scripts/coach-week.ts <export.json> <intake.json> [--asof=YYYY-MM-DD] [--external-runs] [--keep] [--send [--routine] [--consent] [--garmin]]
const args = process.argv.slice(2);
const files = args.filter((arg) => !arg.startsWith("--"));
const option = (name: string) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const [exportPath, intakePath] = files;
if (!exportPath || !intakePath) {
  console.error("Usage: pnpm --filter @hta/web exec tsx scripts/coach-week.ts <export.json> <intake.json> [--asof=YYYY-MM-DD] [--external-runs] [--keep]");
  process.exit(1);
}

const asOf = option("asof");
if (asOf !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(asOf)) throw new Error("--asof takes a date, such as --asof=2026-11-22.");
const externalRuns = args.includes("--external-runs");

const state = readRoadmapState();
if (!state) throw new Error(`No roadmap is kept at ${roadmapStatePath()}; run coach:roadmap first.`);
const read = JSON.parse(readFileSync(exportPath, "utf8")) as Record<string, unknown>;
const raw = asOf ? { ...read, exported_at: `${asOf}T18:00:00Z` } : read;
const intake = JSON.parse(readFileSync(intakePath, "utf8")) as Record<string, unknown>;
const today = String(raw["exported_at"]).slice(0, 10);

const athlete = athleteSkeleton(raw, intake, { asOf: today, externalRuns });
const head = headOf(state.roadmap);
console.log(`as of ${today}: roadmap ${head.id} (${head.cause.kind}, from ${head.facts.start}), the next week is ${athlete.start}`);

console.log("\nwhat you did against the roadmap:");
const account = livedAgainstRoadmap(head, athlete.history, today);
for (const line of describeLived(account)) console.log(`  ${line}`);

const patched = patchRoadmap(state.roadmap, roadmapChangeOf(athlete, head.id, today, { externalRuns }));
if (!patched.committed) {
  console.log(`\nthe roadmap stays ${head.id}: ${patched.reason} (${patched.detail.join("; ")})`);
  process.exit(patched.reason === "unchanged" ? 0 : 1);
}
const now = headOf(patched.roadmap);
console.log(`\nthe roadmap carried forward: ${now.id} (${now.cause.kind}) with ${now.warnings.length} warnings${patched.duplicate ? ", the same change was kept before" : ""}`);

const ahead = [0, 1, 2, 3].map((index) => addDaysToYmd(athlete.start, index * 7));
const weekReading = weekRead({ lived: account, history: athlete.history, events: athlete.events, before: head, head: now, asOf: today });
if (weekReading) console.log(`\nwhat the application read of the week (the coach is given this):\n${JSON.stringify(weekReading, null, 1).replace(/\n\s*/g, " ")}`);
console.log("\nthe next four weeks, minutes by modality (total):");
for (const weekStart of ahead) {
  const [was, is] = [head.skeleton.weeks.find((week) => week.weekStart === weekStart), now.skeleton.weeks.find((week) => week.weekStart === weekStart)];
  if (!is) continue;
  const by = MODALITIES.filter((key) => is.minutes[key] > 0).map((key) => `${key} ${is.minutes[key]}`).join(", ");
  console.log(`  ${weekStart} ${is.kind.padEnd(8)} ${String(is.total).padStart(4)}${was ? ` (was ${was.total})` : ""}  ${by}`);
}
const cut = now.reconciled.filter((entry) => ahead.includes(entry.weekStart));
if (cut.length > 0) console.log(`  code changed ${cut.length} figures in those weeks: ${[...new Set(cut.map((entry) => entry.because))].join(", ")}`);
for (const warning of now.warnings.filter((entry) => !entry.startsWith("progression/acute") && !entry.includes("convention")).slice(0, 6)) console.log(`  warning: ${warning}`);

if (args.includes("--keep") && !patched.duplicate) console.log(`\nkept in ${writeRoadmapState({ ...state, roadmap: patched.roadmap })}`);
else console.log(patched.duplicate ? "" : "\nnot kept (add --keep)");

async function note(): Promise<void> {
  const memory = intakeToLedger(intake, today);
  const profile = (raw["profile"] ?? {}) as Record<string, unknown>;
  const prepared = prepareModelPayload({
    today, context: assembleCoachContext(contextInputFromExport(raw), memory), memory, limitations: athlete.avoid,
    identity: [typeof profile["display_name"] === "string" ? (profile["display_name"] as string) : ""],
    brief: weeklyNoteBrief({ before: head, head: now, lived: account, progress: athlete.progress, program: athlete.program, read: weekRead({ lived: account, history: athlete.history, events: athlete.events, before: head, head: now, asOf: today }) }),
  }, { granted: args.includes("--consent"), garmin: args.includes("--garmin") });
  const result = await askCoach(args.includes("--routine") ? coachConfigForApp(process.env) : coachConfigFromEnv(process.env, "plan"), { system: WEEKLY_NOTE_SYSTEM, task: WEEKLY_NOTE_TASK, prepared, day: today }, { ledger: memoryLedger() });
  const folder = join(process.cwd(), ".cache", "coach-run");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, `week-note-${today}.json`), result.text);
  console.log(`\nthe coach's note ($${result.costUsd.toFixed(2)}):`);
  const read = parseWeeklyNote(result.text);
  if (!("note" in read)) { console.log(`  not read: ${read.errors.join("; ")}`); return; }
  console.log(`  ${read.note.summary}`);
  for (const question of read.note.questions) console.log(`  ? ${question}`);
  if (read.note.suggestion) console.log(`  suggestion (not applied): ${read.note.suggestion}`);
  const strange = numbersNotGiven(read.note, prepared.body);
  console.log(`  ${read.note.summary.split(/\s+/).filter(Boolean).length} words in the note`);
  console.log(strange.length === 0 ? "  every number in the note is in what the coach was given" : `  numbers in the note that are not in what the coach was given (a sum of two that were is one): ${strange.join(", ")}`);
}
if (args.includes("--send")) note().catch((error: unknown) => { console.error(error instanceof Error ? error.message : "Unexpected failure."); process.exit(1); });
