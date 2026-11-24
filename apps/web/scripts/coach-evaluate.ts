import { readFileSync } from "node:fs";
import { assembleCoachContext } from "../src/lib/coach/context";
import { contextInputFromExport } from "../src/lib/coach/export-input";
import { garminSummaryFromExport } from "../src/lib/coach/garmin-summary";
import { intakeToLedger } from "../src/lib/coach/intake";
import { fusedWeeklyLoad } from "../src/lib/coach/load-fusion";
import { prepareModelPayload } from "../src/lib/coach/outbound";
import { groundingTriage } from "../src/lib/coach/plan-audit";
import { SYNTHETIC_TRIGGERS, syntheticIntake } from "../src/lib/coach/synthetic-athlete";
import { biometricsFromExport, trainingSummaryFromExport } from "../src/lib/coach/training-summary";
import type { Trigger } from "../src/lib/coach/triggers";
import { parsePlan, type CoachPlan, type Modality } from "../src/lib/coach/plan-eval";
import { MODALITIES, comparePlans, evaluateProgression, weekProfiles } from "../src/lib/coach/progression-eval";
import { SYNTHETIC_RACE, syntheticExport } from "../src/lib/coach/synthetic-athlete";
import { RUN_SETUP, type RunScenario } from "./coach-scenarios";

// Measures saved plans, locally and for free: how their volume progresses over weeks and phases in total and by modality,
// and, with two or more plans for the same athlete and data, how far they agree. Nothing is sent anywhere.
// --intake=<intake.json> --triggers=<triggers.json> (with --export) also lists figures in the plan's narrative that match nothing the model was given. <plan.json...> (--scenario=<case> | --export=<export.json> --asof=YYYY-MM-DD --races=YYYY-MM-DD,...)
const args = process.argv.slice(2);
const files = args.filter((arg) => !arg.startsWith("--"));
const option = (name: string) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const scenario = option("scenario") as RunScenario | undefined;
const exportPath = option("export");
if (files.length === 0 || (!scenario && !exportPath)) {
  console.error("Usage: pnpm --filter @hta/web coach:evaluate <plan.json...> (--scenario=<case> | --export=<export.json> --asof=YYYY-MM-DD --races=YYYY-MM-DD,...)");
  process.exit(1);
}

const raw = scenario ? syntheticExport(RUN_SETUP[scenario].options) : (JSON.parse(readFileSync(exportPath!, "utf8")) as Record<string, unknown>);
const asOf = scenario ? RUN_SETUP[scenario].asOf : (option("asof") ?? String(raw["exported_at"]).slice(0, 10));
const races = (scenario ? [SYNTHETIC_RACE.date] : (option("races") ?? "").split(",").filter(Boolean)).map((date) => ({ date }));
const thisWeek = new Date(`${asOf}T00:00:00Z`);
const load = fusedWeeklyLoad(raw).filter((week) => Date.parse(`${week.weekStart}T00:00:00Z`) < thisWeek.getTime() - ((thisWeek.getUTCDay() + 6) % 7) * 86_400_000);
const context = {
  priorWeeklyMinutes: load.map((week) => Math.round(week.minutes)),
  priorByModality: load.map((week) => ({
    strength: Math.round((week.byModality.strength ?? 0)), run: Math.round(week.byModality.run ?? 0), swim: Math.round(week.byModality.swim ?? 0),
    hyrox: Math.round(week.byModality.hyrox ?? 0), mobility: 0,
  } as Partial<Record<Modality, number>>)),
  races,
};

function load_(path: string): CoachPlan {
  const parsed = parsePlan(readFileSync(path, "utf8"));
  if (!("plan" in parsed)) { console.error(`${path} does not parse: ${parsed.errors.join(", ")}`); process.exit(1); }
  return parsed.plan;
}

const plans = files.map((path) => ({ path, plan: load_(path) }));
console.log(`athlete's recent weeks (min): ${context.priorWeeklyMinutes.slice(-6).join(", ")}`);
for (const { path, plan } of plans) {
  console.log(`\n=== ${path.split(/[\\/]/).at(-1)}`);
  console.log("phases: " + plan.phases.map((phase) => `${phase.name} ${phase.startDate.slice(5)}..${phase.endDate.slice(5)} ${phase.weeklyHours}h`).join(" | "));
  console.log("week      " + MODALITIES.map((key) => key.padStart(8)).join("") + "   total  hard");
  for (const week of weekProfiles(plan)) console.log(`${week.weekStart.slice(5)}${week.race ? "*" : " "}   ` + MODALITIES.map((key) => String(week.minutes[key]).padStart(8)).join("") + `${String(week.total).padStart(8)}${String(week.hardMinutes).padStart(6)}`);
  for (const finding of evaluateProgression(plan, context)) console.log(`  [${finding.level}] ${finding.scope}/${finding.code}: ${finding.detail}`);
}

if (plans.length > 1) {
  console.log("\n=== agreement between plans for the same athlete and data (1.00 = identical; differences are mean % of the larger value)");
  for (let i = 0; i < plans.length; i++) for (let j = i + 1; j < plans.length; j++) {
    const s = comparePlans(plans[i]!.plan, plans[j]!.plan);
    const by = Object.entries(s.weeks.byModalityMeanAbsPct).map(([key, value]) => `${key} ${value === null ? "-" : Math.round(value * 100) + "%"}`).join(", ");
    console.log(`${plans[i]!.path.split(/[\\/]/).at(-1)} vs ${plans[j]!.path.split(/[\\/]/).at(-1)}`);
    console.log(`  phases ${s.phases.counts.join(" vs ")}, boundary dates shared ${Math.round(s.phases.boundaryOverlap * 100)}%, hours differ by ${s.phases.hoursMeanAbsDiff === null ? "-" : s.phases.hoursMeanAbsDiff.toFixed(2)} h where phases start together`);
    console.log(`  weekly total differs ${s.weeks.totalMeanAbsPct === null ? "-" : Math.round(s.weeks.totalMeanAbsPct * 100) + "%"}; by modality: ${by}`);
    console.log(`  same session slots (day, modality, intensity) ${Math.round(s.slotOverlap * 100)}%, same title on the same day ${Math.round(s.sameTitleShare * 100)}%`);
  }
}

function numbersIn(value: unknown, out: number[] = []): number[] {
  if (typeof value === "number" && Number.isFinite(value)) out.push(value);
  else if (Array.isArray(value)) for (const item of value) numbersIn(item, out);
  else if (value !== null && typeof value === "object") for (const item of Object.values(value)) numbersIn(item, out);
  return out;
}

// Figures the plan's narrative cites that match nothing in the payload the model saw: sums and ratios are legitimate, the rest are invented.
const intakePath = option("intake");
const triggersPath = option("triggers");
const input = { ...contextInputFromExport(raw, { garmin: true }), today: asOf };
const intake = scenario ? syntheticIntake(RUN_SETUP[scenario].intake) : intakePath ? (JSON.parse(readFileSync(intakePath, "utf8")) as Record<string, unknown>) : null;
if (intake) {
  const triggers = scenario ? SYNTHETIC_TRIGGERS : ((JSON.parse(readFileSync(triggersPath ?? "", "utf8")) as { triggers?: Trigger[] }).triggers ?? []);
  const memory = intakeToLedger(intake, asOf);
  const payload = prepareModelPayload({
    today: asOf, context: assembleCoachContext(input, memory), memory, limitations: triggers, training: trainingSummaryFromExport(raw), biometrics: biometricsFromExport(raw),
    garmin: garminSummaryFromExport(raw) ?? undefined, identity: [],
  }, { granted: true, garmin: true }).payload;
  const evidence = numbersIn(payload);
  console.log("\n=== figures in the narrative that match nothing the model was given");
  for (const { path, plan } of plans) {
    const text = [plan.goalAssessment, ...plan.assumptions, ...plan.lifestyle, ...plan.monitoring, ...plan.phases.map((phase) => phase.rationale)].join("\n");
    const found = groundingTriage(plan, evidence);
    const total = (text.match(/(\d+(?:[.,]\d+)?)\s?(km|kg|bpm|ms|hours?|h)\b/gi) ?? []).length + (text.match(/\b\d{1,2}:\d{2}\s?\/\s?km/gi) ?? []).length;
    console.log(`${path.split(/[\\/]/).at(-1)}: ${found.length} unmatched of ${total} figures with a unit`);
    for (const finding of found.slice(0, Number(option("show") ?? 12))) {
      const token = /"([^"]+)"/.exec(finding.detail)?.[1] ?? "";
      const at = text.indexOf(token);
      console.log(`   ${token}  ...${text.slice(Math.max(0, at - 70), at + token.length + 40).replace(/\s+/g, " ")}`);
    }
  }
}
