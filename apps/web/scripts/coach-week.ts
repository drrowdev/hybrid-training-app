import { readFileSync } from "node:fs";
import { addDaysToYmd } from "../src/lib/dates";
import { headOf, patchRoadmap } from "../src/lib/coach/accepted-roadmap";
import { athleteSkeleton, roadmapChangeOf } from "../src/lib/coach/athlete-skeleton";
import { describeLived, livedAgainstRoadmap } from "../src/lib/coach/lived-vs-roadmap";
import { MODALITIES } from "../src/lib/coach/progression-eval";
import { readRoadmapState, roadmapStatePath, writeRoadmapState } from "./coach-roadmap-state";

// Carries the roadmap the coach keeps forward by a week or more, from what the athlete did: says what they did against the weeks it had for them, works the weeks ahead
// out again from where they are (the coach's phases stay as proposed), and with --keep keeps the result as the next revision. Nothing is sent anywhere.
// --asof=YYYY-MM-DD reads the export as it stood on that day, so a run of weeks that have since gone by can be carried forward one at a time.
// Usage: pnpm --filter @hta/web exec tsx scripts/coach-week.ts <export.json> <intake.json> [--asof=YYYY-MM-DD] [--external-runs] [--keep]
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
for (const line of describeLived(livedAgainstRoadmap(head, athlete.history, today))) console.log(`  ${line}`);

const patched = patchRoadmap(state.roadmap, roadmapChangeOf(athlete, head.id, today, { externalRuns }));
if (!patched.committed) {
  console.log(`\nthe roadmap stays ${head.id}: ${patched.reason} (${patched.detail.join("; ")})`);
  process.exit(patched.reason === "unchanged" ? 0 : 1);
}
const now = headOf(patched.roadmap);
console.log(`\nthe roadmap carried forward: ${now.id} (${now.cause.kind}) with ${now.warnings.length} warnings${patched.duplicate ? ", the same change was kept before" : ""}`);

const ahead = [0, 1, 2, 3].map((index) => addDaysToYmd(athlete.start, index * 7));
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
