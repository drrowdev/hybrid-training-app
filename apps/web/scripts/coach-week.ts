import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addDaysToYmd } from "../src/lib/dates";
import { headOf, patchRoadmap } from "../src/lib/coach/accepted-roadmap";
import { athleteSkeleton, roadmapChangeOf } from "../src/lib/coach/athlete-skeleton";
import { coachConfigForApp, coachConfigForProposal } from "../src/lib/coach/app-config";
import { coachConfigFromEnv } from "../src/lib/coach/config";
import { assembleCoachContext } from "../src/lib/coach/context";
import { contextInputFromExport } from "../src/lib/coach/export-input";
import { intakeToLedger } from "../src/lib/coach/intake";
import { describeLived, livedAgainstRoadmap } from "../src/lib/coach/lived-vs-roadmap";
import { prepareModelPayload } from "../src/lib/coach/outbound";
import { MODALITIES } from "../src/lib/coach/progression-eval";
import { proposeSeason } from "../src/lib/coach/season-proposal";
import { askCoach, memoryLedger } from "../src/lib/coach/provider";
import { withoutCoachsWords, type Conversation } from "../src/lib/coach/conversation";
import { numbersNotGiven, parseWeeklyNote, WEEKLY_NOTE_SYSTEM, weeklyNoteBrief, weeklyNoteTask } from "../src/lib/coach/weekly-note";
import { weekRead } from "../src/lib/coach/week-read";
import { readRoadmapState, roadmapStatePath, writeRoadmapState } from "./coach-roadmap-state";

// Carries the roadmap the coach keeps forward by a week or more, from what the athlete did: says what they did against the weeks it had for them, works the weeks ahead
// out again from where they are (the coach's phases stay as proposed), and with --keep keeps the result as the next revision. With --send the coach writes the athlete
// a note on it (--consent shares health information; --garmin shares data from the athlete's Garmin account). Otherwise nothing is sent anywhere.
// --asof=YYYY-MM-DD reads the export as it stood on that day, so a run of weeks that have since gone by can be carried forward one at a time.
// With --routine the note is written with the routine tier as the application writes it, and not the plan tier.
// With --declined="<change>" the coach is told the athlete declined that change a week ago, to see whether it proposes it again.
// With --conversation=<file.json> the coach is given that conversation (what it said and asked before, what the athlete answered and wrote since), in the shape the application gives it.
// With --propose (and --send) the coach is then asked to turn its suggestion into a change to the season, as the application does after a note; --suggest="..." gives it the suggestion to work from instead.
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
const carried = { assumptions: state.assumptions ?? [], tradeoffs: state.tradeoffs ?? [], roadmap: patched.roadmap };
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
    brief: weeklyNoteBrief({ before: head, head: now, lived: account, progress: athlete.progress, program: athlete.program, ...(option("conversation") ? { conversation: JSON.parse(readFileSync(option("conversation")!, "utf8")) as Conversation } : {}), ...(option("declined") ? { answered: [{ proposedOn: addDaysToYmd(today, -7), change: option("declined")!, answer: "declined" as const }] } : {}), read: weekRead({ lived: account, history: athlete.history, events: athlete.events, before: head, head: now, asOf: today }) }),
  }, { granted: args.includes("--consent"), garmin: args.includes("--garmin") });
  const result = await askCoach(args.includes("--routine") ? coachConfigForApp(process.env) : coachConfigFromEnv(process.env, "plan"), { system: WEEKLY_NOTE_SYSTEM, task: weeklyNoteTask(prepared.payload.brief), prepared, day: today }, { ledger: memoryLedger() });
  const folder = join(process.cwd(), ".cache", "coach-run");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, `week-note-${today}.json`), result.text);
  console.log(`\nthe coach's note ($${result.costUsd.toFixed(2)}):`);
  const read = parseWeeklyNote(result.text);
  if (!("note" in read)) { console.log(`  not read: ${read.errors.join("; ")}`); return; }
  console.log(`  ${read.note.summary}`);
  for (const question of read.note.questions) console.log(`  ? ${question}`);
  if (read.note.suggestion) console.log(`  suggestion (advice, not a change): ${read.note.suggestion}`);
  if (read.note.change) console.log(`  change proposed: ${read.note.change}`);
  const strange = numbersNotGiven(read.note, withoutCoachsWords(prepared.body));
  console.log(`  ${read.note.summary.split(/\s+/).filter(Boolean).length} words in the note`);
  console.log(strange.length === 0 ? "  every number in the note is in what the coach was given" : `  numbers in the note that are not in what the coach was given (a sum of two that were is one): ${strange.join(", ")}`);
}
async function propose(): Promise<void> {
  const suggestion = option("suggest") ?? (() => {
    const read = parseWeeklyNote(readFileSync(join(process.cwd(), ".cache", "coach-run", `week-note-${today}.json`), "utf8"));
    return "note" in read ? read.note.change : null;
  })();
  if (!suggestion) { console.log("\nthe coach proposed no change."); return; }
  const config = coachConfigForProposal(process.env);
  const asked = await proposeSeason({
    raw, state: { intake, roadmap: carried, shared: true }, suggestion, day: (ymd) => ymd,
    ask: (call) => askCoach(config, call, { ledger: memoryLedger() }),
  });
  console.log(`\nthe change to the season ($${("costUsd" in asked ? asked.costUsd : 0).toFixed(2)}): ${asked.status}`);
  if (asked.status === "refused") for (const reason of asked.reasons) console.log(`  refused: ${reason}`);
  if (asked.status === "failed" || asked.status === "stopped") console.log(`  ${"code" in asked ? asked.code : asked.reason}`);
  if (asked.status !== "proposed") return;
  const { preview, candidate } = asked.proposal;
  for (const line of preview.lines) console.log(`  ${line.tone === "warn" ? "!" : "-"} ${line.text}`);
  for (const week of preview.ahead ?? []) console.log(`  ${week.weekStart} ${week.kind.padEnd(8)} ${String(week.was ?? "-").padStart(4)} -> ${String(week.total).padStart(4)}  ${Object.entries(week.minutes).map(([key, minutes]) => `${key} ${minutes}`).join(", ")}`);
  console.log(`  phases written: ${candidate.phases.map((phase) => `${phase.role} ${phase.from}..${phase.until}`).join("; ")}`);
}
if (args.includes("--send")) note().then(() => (args.includes("--propose") ? propose() : undefined)).catch((error: unknown) => { console.error(error instanceof Error ? error.message : "Unexpected failure."); process.exit(1); });
