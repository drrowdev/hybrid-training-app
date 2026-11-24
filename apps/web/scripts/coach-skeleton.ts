import { readFileSync } from "node:fs";
import { garminSummaryFromExport } from "../src/lib/coach/garmin-summary";
import { fusedWeeklyLoad } from "../src/lib/coach/load-fusion";
import { readinessFromGarmin } from "../src/lib/coach/readiness";
import { MODALITIES } from "../src/lib/coach/progression-eval";
import { buildSkeleton } from "../src/lib/coach/progression-skeleton";
import { recentWeeksByModality } from "../src/lib/coach/skeleton-plan";
import { RUN_SETUP, type RunScenario } from "./coach-scenarios";
import { SYNTHETIC_RACE, syntheticExport } from "../src/lib/coach/synthetic-athlete";
import { addDaysToYmd, mondayOfYmd } from "../src/lib/dates";

// Prints the volume skeleton the head coach would be given: the athlete's recent weeks by modality and every planned week to the last race.
// Local and free; nothing is sent. --scenario=<case> (fictional athlete) | --export=<export.json> --asof=YYYY-MM-DD --start=YYYY-MM-DD --races=YYYY-MM-DD,...
const args = process.argv.slice(2);
const option = (name: string) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const scenario = option("scenario") as RunScenario | undefined;
const exportPath = option("export");
if (!scenario && !exportPath) {
  console.error("Usage: pnpm --filter @hta/web coach:skeleton (--scenario=<case> | --export=<export.json> --asof=YYYY-MM-DD --start=YYYY-MM-DD --races=YYYY-MM-DD,...) [--max=<weekly minutes>]");
  process.exit(1);
}

const raw = scenario ? syntheticExport(RUN_SETUP[scenario].options) : (JSON.parse(readFileSync(exportPath!, "utf8")) as Record<string, unknown>);
const asOf = scenario ? RUN_SETUP[scenario].asOf : (option("asof") ?? String(raw["exported_at"]).slice(0, 10));
const start = option("start") ?? addDaysToYmd(mondayOfYmd(asOf), 7);
const races = scenario ? [SYNTHETIC_RACE.date] : (option("races") ?? "").split(",").filter(Boolean);
const max = option("max");

const recent = recentWeeksByModality(fusedWeeklyLoad(raw), asOf);
const row = (label: string, minutes: Record<string, number>, total: number, note = "") => console.log(`${label}  ` + MODALITIES.map((key) => String(minutes[key]).padStart(8)).join("") + `${String(total).padStart(8)}  ${note}`);
console.log("week        " + MODALITIES.map((key) => key.padStart(8)).join("") + "   total");
for (const week of recent.slice(-6)) row("recent    ", week, Object.values(week).reduce((sum, value) => sum + value, 0));
const readiness = readinessFromGarmin(garminSummaryFromExport(raw), asOf);
console.log(`readiness ${readiness.state}, load factor ${readiness.loadFactor}`);
const skeleton = buildSkeleton({ start, races, recent, startFactor: readiness.loadFactor, ...(max ? { maxWeeklyMinutes: Number(max) } : {}) });
row("baseline  ", skeleton.baseline, skeleton.baseline.total);
for (const week of skeleton.weeks) row(week.weekStart.slice(5) + (week.race ? "*" : " ") + "     ", week.minutes, week.total, week.kind);
console.log("phases: " + skeleton.phases.map((phase) => `${phase.kind} ${phase.startDate.slice(5)}..${phase.endDate.slice(5)} ${phase.weeklyHours}h`).join(" | "));
