import { readFileSync } from "node:fs";
import { garminSummaryFromExport } from "../src/lib/coach/garmin-summary";
import { externalRunMinutes } from "../src/lib/coach/external-runs";
import { athleteSkeleton } from "../src/lib/coach/athlete-skeleton";
import { eventsFromIntake, maxWeeklyMinutesFromIntake } from "../src/lib/coach/events";
import { commitmentsFromIntake, runDaysFromIntake, watchRulesFromIntake } from "../src/lib/coach/intake";
import { runnerProfileFromExport } from "../src/lib/coach/run-profile";
import { fusedWeeklyLoad } from "../src/lib/coach/load-fusion";
import { readinessFromGarmin } from "../src/lib/coach/readiness";
import { MODALITIES } from "../src/lib/coach/progression-eval";
import { buildSkeleton } from "../src/lib/coach/progression-skeleton";
import type { Goal } from "../src/lib/coach/progression-skeleton";
import { replaySeason, type WeekBehaviour } from "../src/lib/coach/season-replay";
import { demonstratedPeaks, effortWeights, rideCapacity, recentWeeksByModality } from "../src/lib/coach/skeleton-plan";
import { RUN_SETUP, type RunScenario } from "./coach-scenarios";
import { SYNTHETIC_RACE, syntheticExport } from "../src/lib/coach/synthetic-athlete";
import { addDaysToYmd, mondayOfYmd } from "../src/lib/dates";

// Prints the volume skeleton the head coach would be given: the athlete's recent weeks by modality and every planned week to the last race.
// Local and free; nothing is sent. --scenario=<case> (fictional athlete) | --export=<export.json> --asof=YYYY-MM-DD --start=YYYY-MM-DD --races=YYYY-MM-DD,...
// --replay lives the season against the skeleton under some disturbances, reviewing every week (see season-replay.ts), and prints the weeks as lived.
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
const racesArg = scenario ? [SYNTHETIC_RACE.date] : (option("races") ?? "").split(",").filter(Boolean);
const intakePath = option("intake");
const intake = intakePath ? (JSON.parse(readFileSync(intakePath, "utf8")) as Record<string, unknown>) : undefined;
const rules = intake ? watchRulesFromIntake(intake) : undefined;
// With --events the events come from the intake: what the athlete has said they are training for, with its kind and priority.
const events = args.includes("--events") && intake ? eventsFromIntake(intake) : undefined;
const races = events ? events.map((event) => event.date) : racesArg;
const maxArg = option("max");
const availability = intake ? maxWeeklyMinutesFromIntake(intake) : undefined;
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
// With --events the skeleton is the one a plan is built from, so this prints what the plan holds.
const planned = events && intake ? athleteSkeleton(raw, intake, { asOf, start, externalRuns: args.includes("--external-runs") }) : null;
for (const shown of [planned?.events ?? events ?? []]) if (shown.length > 0) console.log("events: " + shown.map((event) => `${event.date} ${event.kind} ${event.priority}${event.minutes ? ` ${event.minutes} min (${event.minutesBasis})` : ""}`).join(" | "));
if (planned) console.log(`time a week: ${planned.availability.weeklyMinutes} min (${planned.availability.stated ? "as the athlete said" : `from their best four weeks in a row, ${planned.availability.sustainedMinutes} min`}); limits: ` + (planned.sessionLimits.length ? planned.sessionLimits.map((limit) => `${limit.modality} ${limit.maxMinutes}${limit.days ? ` ${limit.days.join("/")}` : ""}`).join(", ") : "none"));
const skeleton = planned ? planned.skeleton : buildSkeleton({ start, races, recent, weights, demonstrated, ...(commitments ? { commitments } : {}), held, ...(events ? { events } : { goal: (option("goal") ?? "general") as Goal }), startFactor: readiness.loadFactor, ...(maxArg ? { maxWeeklyMinutes: Number(maxArg) } : availability ? { maxWeeklyMinutes: availability } : {}) });
row("baseline  ", skeleton.baseline, skeleton.baseline.total, `effort ${skeleton.baseline.effort}`);
for (const week of skeleton.weeks) row(week.weekStart.slice(5) + (week.race ? "*" : " ") + "     ", week.minutes, week.total, `${week.kind}, effort ${week.effort}${week.longRide ? `, long ride ${week.longRide}` : ""}`);
if (events) for (const entry of rideCapacity(skeleton, events, planned?.longestRideMinutes)) console.log(`${entry.date} ride, expected ${entry.expectedMinutes} min (${entry.expectedMinutesFrom}): this draft reaches a ${entry.peakLongRideMinutes} min long ride; longest recorded in the last year ${entry.athleteLongestRideMinutes ?? "none"} min`);
console.log("phases: " + skeleton.phases.map((phase) => `${phase.kind} ${phase.startDate.slice(5)}..${phase.endDate.slice(5)} ${phase.weeklyHours}h`).join(" | "));

if (args.includes("--replay")) {
  const weeks = skeleton.weeks.length;
  const scenarios: [string, (index: number) => WeekBehaviour][] = [
    ["followed", () => ({ adherence: 1 })],
    ["ill weeks 4-5", (index) => (index === 3 ? { adherence: 0.5, readiness: 0.7 } : index === 4 ? { adherence: 0.3, readiness: 0.85 } : { adherence: 1 })],
    ["trip wk 8, slump wk 11", (index) => (index === 7 ? { adherence: 0.4 } : index === 10 ? { adherence: 1, readiness: 0.7 } : { adherence: 1 })],
    ["4 weeks at half, 6-9", (index) => (index >= 5 && index < 9 ? { adherence: 0.5 } : { adherence: 1 })],
    ["85% every week", () => ({ adherence: 0.85 })],
  ];
  const seasons = scenarios.map(([, behave]) => replaySeason(skeleton, recent, (index) => behave(index)));
  const sum = (minutes: Record<string, number>) => MODALITIES.reduce((total, key) => total + (minutes[key] ?? 0), 0);
  console.log("\nthe season as lived, total minutes a week (the plan | what the athlete did under each disturbance):");
  console.log("week       kind      plan  " + scenarios.map(([name]) => name.slice(0, 12).padStart(14)).join(""));
  console.log(scenarios.map(([name]) => name).join(" | "));
  for (let index = 0; index < weeks; index++) {
    const week = skeleton.weeks[index]!;
    console.log(`${week.weekStart.slice(5)}${week.race ? "*" : " "}  ${week.kind.padEnd(9)} ${String(week.total).padStart(4)}  ` + seasons.map((season) => `${String(sum(season.executed[index]!))} ${season.planned[index]!.kind[0]}`.padStart(14)).join(""));
  }
}