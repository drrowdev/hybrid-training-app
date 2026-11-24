import { readFileSync } from "node:fs";
import { garminSummaryFromExport } from "../src/lib/coach/garmin-summary";
import { externalRunMinutes } from "../src/lib/coach/external-runs";
import { commitmentsFromIntake, runDaysFromIntake, watchRulesFromIntake } from "../src/lib/coach/intake";
import { runnerProfileFromExport } from "../src/lib/coach/run-profile";
import { fusedWeeklyLoad } from "../src/lib/coach/load-fusion";
import { readinessFromGarmin } from "../src/lib/coach/readiness";
import { MODALITIES } from "../src/lib/coach/progression-eval";
import { buildSkeleton } from "../src/lib/coach/progression-skeleton";
import { demonstratedPeaks, effortWeights, recentWeeksByModality } from "../src/lib/coach/skeleton-plan";
import { RUN_SETUP, type RunScenario } from "./coach-scenarios";
import { SYNTHETIC_RACE, syntheticExport } from "../src/lib/coach/synthetic-athlete";
import { addDaysToYmd, mondayOfYmd } from "../src/lib/dates";

// Prints the volume skeleton the head coach would be given: the athlete's recent weeks by modality and every planned week to the last race.
// Local and free; nothing is sent. --scenario=<case> (fictional athlete) | --export=<export.json> --asof=YYYY-MM-DD --start=YYYY-MM-DD --races=YYYY-MM-DD,...
// --intake=<intake.json> applies what the athlete said about watch sports (indoor cardio as a class, for example). Effort weights come from the watch's training load.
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
const intakePath = option("intake");
const intake = intakePath ? (JSON.parse(readFileSync(intakePath, "utf8")) as Record<string, unknown>) : undefined;
const rules = intake ? watchRulesFromIntake(intake) : undefined;
let commitments = intake ? commitmentsFromIntake(intake) : undefined;
const runner = args.includes("--external-runs") ? runnerProfileFromExport(raw, asOf) : null;
const statedDays = intake ? runDaysFromIntake(intake) : undefined;
const heldRun = runner ? externalRunMinutes({ ...runner, usualRunDays: statedDays ?? runner.usualRunDays }) : 0;
const held = intake ? commitmentsFromIntake(intake, { held: true }) : {};
if (heldRun > 0) commitments = { ...commitments, run: heldRun };

// The typical week is the last weeks; what a minute costs and what the athlete has sustained come from the whole history.
const history = fusedWeeklyLoad(raw, 110, rules);
const recent = recentWeeksByModality(history.slice(-12), asOf);
const weights = effortWeights(history);
const demonstrated = demonstratedPeaks(history, asOf);
console.log("best four weeks in a row over the last year (min/week): " + MODALITIES.map((key) => `${key} ${demonstrated[key]}`).join(", "));
console.log(`watch rules: ${rules?.length ?? 0}; effort per minute against an ordinary moderate minute: ` + MODALITIES.map((key) => `${key} ${weights[key]}`).join(", "));
const row = (label: string, minutes: Record<string, number>, total: number, note = "") => console.log(`${label}  ` + MODALITIES.map((key) => String(minutes[key]).padStart(8)).join("") + `${String(total).padStart(8)}  ${note}`);
console.log("week        " + MODALITIES.map((key) => key.padStart(8)).join("") + "   total");
for (const week of recent.slice(-6)) row("recent    ", week, Object.values(week).reduce((sum, value) => sum + value, 0));
const readiness = readinessFromGarmin(garminSummaryFromExport(raw), asOf);
console.log(`readiness ${readiness.state}, load factor ${readiness.loadFactor}`);
const skeleton = buildSkeleton({ start, races, recent, weights, demonstrated, ...(commitments ? { commitments } : {}), held, startFactor: readiness.loadFactor, ...(max ? { maxWeeklyMinutes: Number(max) } : {}) });
row("baseline  ", skeleton.baseline, skeleton.baseline.total, `effort ${skeleton.baseline.effort}`);
for (const week of skeleton.weeks) row(week.weekStart.slice(5) + (week.race ? "*" : " ") + "     ", week.minutes, week.total, `${week.kind}, effort ${week.effort}`);
console.log("phases: " + skeleton.phases.map((phase) => `${phase.kind} ${phase.startDate.slice(5)}..${phase.endDate.slice(5)} ${phase.weeklyHours}h`).join(" | "));
