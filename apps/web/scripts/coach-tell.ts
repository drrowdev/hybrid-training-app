import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { headOf, patchRoadmap } from "../src/lib/coach/accepted-roadmap";
import { athleteSkeleton, roadmapChangeOf } from "../src/lib/coach/athlete-skeleton";
import { coachConfigFromEnv } from "../src/lib/coach/config";
import { assembleCoachContext } from "../src/lib/coach/context";
import type { EventKind, EventPriority } from "../src/lib/coach/events";
import { contextInputFromExport } from "../src/lib/coach/export-input";
import { commitmentsFromIntake, intakeToLedger } from "../src/lib/coach/intake";
import { prepareModelPayload } from "../src/lib/coach/outbound";
import { describeAbsence, limitOn } from "../src/lib/coach/limits";
import { DAYS } from "../src/lib/coach/plan-eval";
import { MODALITIES } from "../src/lib/coach/progression-eval";
import { describeAccount, seasonAccount } from "../src/lib/coach/season-account";
import { askCoach, memoryLedger } from "../src/lib/coach/provider";
import { seedCatalog } from "../src/lib/coach/seed-catalog";
import { rideCapacity } from "../src/lib/coach/skeleton-plan";
import { catalogLines } from "../src/lib/coach/session-parts";
import { applyTell, compareSkeletons, describeTell, TellError, warningsOf, type Tell } from "../src/lib/coach/tell";
import { parseTells, tellBrief, TELL_SYSTEM, TELL_TASK } from "../src/lib/coach/tell-interpret";
import { readRoadmapState, writeRoadmapState, type RoadmapState } from "./coach-roadmap-state";

// Tells the coach something, in your own words or as a flag, and shows what changes in the plan before it is kept.
//   --say="I can't ride more than two hours on weekdays, and my wrist rules out burpees for a month" --send
//   --add-event="300 km bike event" --date=2027-07-09 [--kind=ride|hyrox|general] [--priority=A|B|C] [--distance-km=300] [--hours=13] [--target="..."]
//   --remove-event=2027-07-09 | --weekly-hours=12 | --note="long rides are on Sundays"
//   --clear-weekly-hours -- you have no limit on the hours a week
//   --build-to=2027-07-09:minimum (or :recommended, :none) -- the level of what the coach says an event asks that you want to be built towards
// With --say the words are sent to the model to be read into changes (the plan model is not used; nothing else about you leaves except what a plan
// send holds without health or watch data), and each change is checked in code before it counts. With --apply the intake is rewritten, with a
// copy next to it; without it nothing is written.
// --export=<export.json> --intake=<intake.json> [--asof=YYYY-MM-DD] [--external-runs]
const args = process.argv.slice(2);
const option = (name: string) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const exportPath = option("export");
const intakePath = option("intake");
if (!exportPath || !intakePath) {
  console.error('Usage: pnpm --filter @hta/web coach:tell --export=<export.json> --intake=<intake.json> (--say="<in your words>" --send | --add-event=<name> --date=YYYY-MM-DD | --remove-event=YYYY-MM-DD | --weekly-hours=<hours> | --note=<text>) [--apply]');
  process.exit(1);
}

const number = (name: string) => { const value = option(name); return value === undefined ? undefined : Number(value); };
function tellFromFlags(): Tell | null {
  const add = option("add-event");
  if (add !== undefined) {
    const date = option("date");
    if (!date) throw new TellError("--add-event needs --date=YYYY-MM-DD.");
    const kind = option("kind") as EventKind | undefined;
    const priority = option("priority") as EventPriority | undefined;
    const distanceKm = number("distance-km");
    const expectedHours = number("hours");
    const target = option("target");
    return { kind: "add-event", name: add, date, ...(kind ? { eventKind: kind } : {}), ...(priority ? { priority } : {}), ...(distanceKm !== undefined ? { distanceKm } : {}), ...(expectedHours !== undefined ? { expectedHours } : {}), ...(target ? { target } : {}) };
  }
  const remove = option("remove-event");
  if (remove !== undefined) return { kind: "remove-event", date: remove };
  const hours = number("weekly-hours");
  if (hours !== undefined) return { kind: "weekly-hours", hours };
  if (args.includes("--clear-weekly-hours")) return { kind: "clear-weekly-hours" };
  const buildTo = option("build-to");
  if (buildTo !== undefined) {
    const [date, level] = buildTo.split(":");
    if (!date || (level !== "minimum" && level !== "recommended" && level !== "none")) throw new TellError("--build-to needs YYYY-MM-DD:minimum, YYYY-MM-DD:recommended or YYYY-MM-DD:none.");
    return { kind: "build-to", date, level };
  }
  const note = option("note");
  if (note !== undefined) return { kind: "note", text: note };
  return null;
}

async function main(): Promise<void> {
  const raw = JSON.parse(readFileSync(exportPath!, "utf8")) as Record<string, unknown>;
  const intake = JSON.parse(readFileSync(intakePath!, "utf8")) as Record<string, unknown>;
  const asOf = option("asof") ?? String(raw["exported_at"]).slice(0, 10);
  const externalRuns = args.includes("--external-runs");
  const catalog = seedCatalog();
  const before = athleteSkeleton(raw, intake, { asOf, externalRuns });
  const commitments = commitmentsFromIntake(intake);

  let tells: Tell[] = [];
  let unclear: string[] = [];
  const said = option("say");
  if (said !== undefined) {
    if (!args.includes("--send")) {
      console.log("--say sends your words to the model to be read into changes; add --send to do it. Nothing was sent.");
      return;
    }
    const memory = intakeToLedger(intake, asOf);
    const prepared = prepareModelPayload({
      today: asOf, context: assembleCoachContext(contextInputFromExport(raw), memory), memory, limitations: [], catalog: catalogLines(catalog),
      brief: tellBrief(said, asOf, { events: before.events, sessionLimits: before.sessionLimits, avoid: before.avoid, unavailable: before.unavailable, commitments, fixedMinutes: commitmentsFromIntake(intake, { held: true }), weeklyMinutes: before.availability.stated ? before.availability.weeklyMinutes : undefined }),
    }, { granted: false });
    const config = { ...coachConfigFromEnv(process.env, "routine"), maxOutputTokens: 6000, reasoningEffort: "medium" as const };
    const result = await askCoach(config, { system: TELL_SYSTEM, task: TELL_TASK, prepared, day: asOf }, { ledger: memoryLedger() });
    const read = parseTells(result.text);
    if ("errors" in read) throw new TellError(read.errors.join(" "));
    tells = read.tells;
    unclear = read.unclear;
    console.log(`read by the model for $${result.costUsd.toFixed(4)} (${result.inputTokens} in, ${result.outputTokens} out)`);
  } else {
    const flagged = tellFromFlags();
    if (!flagged) throw new TellError('Nothing to tell: give --say="...", --add-event, --remove-event, --weekly-hours, --build-to or --note.');
    tells = [flagged];
  }

  let told = intake;
  const taken: string[] = [];
  const refused: string[] = [];
  for (const tell of tells) {
    try { told = applyTell(told, tell, asOf, catalog); taken.push(describeTell(tell)); } catch (error) {
      if (!(error instanceof TellError)) throw error;
      refused.push(`${describeTell(tell)} -- ${error.message}`);
    }
  }
  console.log(taken.length > 0 ? "understood:\n" + taken.map((line) => `  + ${line}`).join("\n") : "nothing to change");
  for (const line of refused) console.log(`  not taken: ${line}`);
  for (const line of unclear) console.log(`  unclear: ${line}`);
  if (taken.length === 0) return;

  const after = athleteSkeleton(raw, told, { asOf, externalRuns });
  const change = compareSkeletons(before.skeleton, after.skeleton);
  const line = (label: string, was: number | string, now: number | string) => console.log(`  ${label.padEnd(22)} ${String(was).padStart(10)}  ->  ${String(now).padEnd(10)}`);
  console.log("events: " + after.events.map((event) => `${event.date} ${event.name ?? event.kind} (${event.kind}, ${event.priority}${event.minutes ? `, ${event.minutes} min ${event.minutesBasis === "stated" ? "as you said" : event.minutesBasis === "rides" ? "at the pace of your long rides" : "at an assumed pace"}` : ""})`).join(" | "));
  console.log(`time: ${after.availability.weeklyMinutes} min a week (${after.availability.stated ? "as you said" : `from your best four weeks in a row, ${after.availability.sustainedMinutes ?? "no record"} min`})` + (after.sessionLimits.length ? "; limits: " + after.sessionLimits.map((limit) => `${limit.modality} ${limit.maxMinutes}${limit.days ? ` ${limit.days.join("/")}` : ""}`).join(", ") : ""));
  console.log("macro");
  line("plan runs to", change.lastDay.before, change.lastDay.after);
  line("weeks", before.skeleton.weeks.length, after.skeleton.weeks.length);
  line("peak week (min)", `${change.peak.before.total} ${change.peak.before.weekStart.slice(5)}`, `${change.peak.after.total} ${change.peak.after.weekStart.slice(5)}`);
  console.log("meso: peak minutes a week by modality");
  for (const key of MODALITIES) line(key, change.modalityPeaks[key]!.before, change.modalityPeaks[key]!.after);
  line("longest long ride", change.longestLongRide.before, change.longestLongRide.after);
  console.log(`  ${change.changedWeeks} weeks differ by 15 minutes or more`);
  console.log("micro: the next four weeks (total minutes)");
  for (const week of change.firstWeeks) line(week.weekStart, week.before, week.after);
  for (const entry of rideCapacity(after.skeleton, after.events, after.longestRideMinutes)) console.log(`${entry.date}: expected ${entry.expectedMinutes} min; this draft reaches a ${entry.peakLongRideMinutes} min long ride; longest recorded in the last year ${entry.athleteLongestRideMinutes ?? "none"} min`);
  if (after.unavailable.length > 0) console.log("cannot do: " + after.unavailable.map((entry) => describeAbsence(entry)).join("; ") + " (what falls in these dates is dropped, not made up)");
  if (after.avoid.length > 0) console.log("not prescribed: " + after.avoid.map((trigger) => trigger.label).join(", "));
  for (const modality of new Set(after.sessionLimits.map((limit) => limit.modality))) {
    const open = DAYS.filter((day) => limitOn(after.sessionLimits, modality, day) === null);
    if (open.length > 0 && open.length < 7) console.log(`${modality}: no limit said for ${open.join(", ")}`);
  }
  for (const warning of warningsOf(change)) console.log(`warning: ${warning}`);

  // What this does to the roadmap that is kept: the next revision of it, or why it cannot be.
  const state = readRoadmapState();
  let revised: RoadmapState | null = null;
  if (state) {
    const head = headOf(state.roadmap);
    const patched = patchRoadmap(state.roadmap, roadmapChangeOf(after, head.id, asOf, { externalRuns }));
    if (patched.committed) {
      const now = headOf(patched.roadmap);
      const peak = (revision: typeof head) => Math.max(...revision.skeleton.weeks.map((week) => week.total));
      console.log(`roadmap: ${patched.duplicate ? `already at ${now.id}` : `${head.id} -> ${now.id} (${now.cause.kind})`}; busiest week ${peak(head)} -> ${peak(now)} min; away from the first revision: ${MODALITIES.map((key) => `${key} ${now.drift[key]}`).join(", ")}`);
      if (!patched.duplicate) revised = { ...state, roadmap: patched.roadmap };
      for (const line of describeAccount(seasonAccount(now))) console.log(`  ${line}`);
    } else if (patched.reason === "needs-candidate") console.log(`roadmap: the season has to be proposed again (coach:roadmap --send --revise), because ${patched.detail.join("; ")}`);
    else if (patched.reason === "unchanged") console.log(`roadmap: ${head.id} stays; ${patched.detail.join("; ")}`);
    else console.log(`roadmap: ${head.id} stays, because the weeks this makes fail: ${patched.detail.join("; ")}`);
  }

  if (args.includes("--apply")) {
    copyFileSync(intakePath!, `${intakePath}.bak-before-tell`);
    writeFileSync(intakePath!, JSON.stringify(told, null, 2) + "\n");
    console.log(`recorded in ${intakePath}; the one before is ${intakePath}.bak-before-tell`);
    if (revised) console.log(`roadmap kept as ${headOf(revised.roadmap).id} in ${writeRoadmapState(revised)}`);
  } else console.log("nothing recorded; add --apply to keep it");
}

main().catch((error: unknown) => {
  console.error(error instanceof TellError ? error.message : error instanceof Error ? error.message : "Unexpected failure.");
  process.exit(1);
});
