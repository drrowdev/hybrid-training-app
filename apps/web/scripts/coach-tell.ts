import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { athleteSkeleton } from "../src/lib/coach/athlete-skeleton";
import type { EventKind, EventPriority } from "../src/lib/coach/events";
import { MODALITIES } from "../src/lib/coach/progression-eval";
import { rideCapacity } from "../src/lib/coach/skeleton-plan";
import { applyTell, compareSkeletons, TellError, warningsOf, type Tell } from "../src/lib/coach/tell";

// Tells the coach something that changes what it plans for, and shows what changes in the plan before it is kept.
//   --add-event="300 km bike event" --date=2027-07-09 [--kind=ride|hyrox|general] [--priority=A|B|C] [--distance-km=300] [--hours=13] [--target="..."]
//   --remove-event=2027-07-09 | --weekly-hours=12 | --note="long rides are on Sundays"
// With --apply the intake is rewritten (a copy is kept next to it); without it nothing is written.
// --export=<export.json> --intake=<intake.json> [--asof=YYYY-MM-DD] [--external-runs]
const args = process.argv.slice(2);
const option = (name: string) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const exportPath = option("export");
const intakePath = option("intake");
if (!exportPath || !intakePath) {
  console.error("Usage: pnpm --filter @hta/web coach:tell --export=<export.json> --intake=<intake.json> (--add-event=<name> --date=YYYY-MM-DD | --remove-event=YYYY-MM-DD | --weekly-hours=<hours> | --note=<text>) [--apply]");
  process.exit(1);
}

const number = (name: string) => { const value = option(name); return value === undefined ? undefined : Number(value); };
function tellFromArgs(): Tell {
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
  const note = option("note");
  if (note !== undefined) return { kind: "note", text: note };
  throw new TellError("Nothing to tell: give --add-event, --remove-event, --weekly-hours or --note.");
}

try {
  const raw = JSON.parse(readFileSync(exportPath, "utf8")) as Record<string, unknown>;
  const intake = JSON.parse(readFileSync(intakePath, "utf8")) as Record<string, unknown>;
  const asOf = option("asof") ?? String(raw["exported_at"]).slice(0, 10);
  const externalRuns = args.includes("--external-runs");
  const told = applyTell(intake, tellFromArgs(), asOf);
  const before = athleteSkeleton(raw, intake, { asOf, externalRuns });
  const after = athleteSkeleton(raw, told, { asOf, externalRuns });
  const change = compareSkeletons(before.skeleton, after.skeleton);

  const line = (label: string, was: number | string, now: number | string) => console.log(`  ${label.padEnd(22)} ${String(was).padStart(10)}  ->  ${String(now).padEnd(10)}`);
  console.log("events: " + after.events.map((event) => `${event.date} ${event.name ?? event.kind} (${event.kind}, ${event.priority}${event.minutes ? `, ${event.minutes} min` : ""})`).join(" | "));
  console.log("macro");
  line("plan runs to", change.lastDay.before, change.lastDay.after);
  line("weeks", before.skeleton.weeks.length, after.skeleton.weeks.length);
  line("peak week (min)", `${change.peak.before.total} ${change.peak.before.weekStart.slice(5)}`, `${change.peak.after.total} ${change.peak.after.weekStart.slice(5)}`);
  console.log("meso: peak minutes a week by modality");
  for (const key of MODALITIES) line(key, change.modalityPeaks[key]!.before, change.modalityPeaks[key]!.after);
  line("longest long ride", change.longestLongRide.before, change.longestLongRide.after);
  console.log(`  ${change.changedWeeks} weeks differ by ${15} minutes or more`);
  console.log("micro: the next four weeks (total minutes)");
  for (const week of change.firstWeeks) line(week.weekStart, week.before, week.after);
  for (const entry of rideCapacity(after.skeleton, after.events)) console.log(`${entry.date}: longest long ride ${entry.peakLongRideMinutes} min against ${entry.wantedLongRideMinutes} the ${entry.expectedMinutes}-minute event asks, ${entry.enough ? "enough" : "not enough"}`);
  for (const warning of warningsOf(change)) console.log(`warning: ${warning}`);

  if (args.includes("--apply")) {
    copyFileSync(intakePath, `${intakePath}.bak-before-tell`);
    writeFileSync(intakePath, JSON.stringify(told, null, 2) + "\n");
    console.log(`recorded in ${intakePath}; the one before is ${intakePath}.bak-before-tell`);
  } else console.log("nothing recorded; add --apply to keep it");
} catch (error) {
  console.error(error instanceof TellError ? error.message : error instanceof Error ? error.stack : "Unexpected failure.");
  process.exit(1);
}
