import { readFileSync } from "node:fs";
import { addDaysToYmd, mondayOfYmd } from "../src/lib/dates";
import { contextInputFromExport, twoADaysSetting } from "../src/lib/coach/export-input";
import { baselineWeekMinutes, fusedWeeklyLoad } from "../src/lib/coach/load-fusion";
import { auditPlan, summariseFindings, type AuditFacts, type AuditTerm, type Finding } from "../src/lib/coach/plan-audit";
import { parsePlan } from "../src/lib/coach/plan-eval";

// Checks a coach plan against the athlete's own data and constraints. Reads local files only and prints findings.
// Usage: pnpm --filter @hta/web coach:audit <plan-reply.json> <export.json> <intake.json> <triggers.json> <payload.json> [--today=YYYY-MM-DD]
const todayFlag = process.argv.find((arg) => arg.startsWith("--today="))?.slice("--today=".length);
const [planPath, exportPath, intakePath, triggersPath, payloadPath] = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
if (!planPath || !exportPath || !intakePath || !triggersPath || !payloadPath) {
  console.error("Usage: pnpm --filter @hta/web coach:audit <plan-reply.json> <export.json> <intake.json> <triggers.json> <payload.json>");
  process.exit(1);
}

type Row = Record<string, unknown>;
const readJson = (path: string) => JSON.parse(readFileSync(path, "utf8")) as Row;

function numbersIn(value: unknown, out: number[] = []): number[] {
  if (typeof value === "number" && Number.isFinite(value)) out.push(value);
  else if (Array.isArray(value)) for (const item of value) numbersIn(item, out);
  else if (value !== null && typeof value === "object") for (const item of Object.values(value)) numbersIn(item, out);
  return out;
}

const escape = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** "heavy barbell rows" -> barbell row; "squats" -> squat. */
const termFromAggravator = (text: string): AuditTerm => ({ label: text, pattern: escape(text.replace(/^heavy\s+/i, "").replace(/s$/i, "")) });
/** "physio-prescribed single-leg barbell RDL" -> RDL: a plan names the exercise in its own words, so only its last word is matched. Anything after a comma, colon or bracket is detail about the dose. */
const termFromMustKeep = (text: string): AuditTerm => ({ label: text, pattern: escape(text.split(/[,:(]/)[0]!.trim().split(/\s+/).at(-1) ?? text) });

function main(): void {
  const parsed = parsePlan(readFileSync(planPath!, "utf8"));
  if (!("plan" in parsed)) { console.error(`The plan does not parse: ${parsed.errors.join(", ")}`); process.exit(1); }
  const raw = readJson(exportPath!);
  const intake = readJson(intakePath!);
  const triggers = readJson(triggersPath!);
  const payload = readJson(payloadPath!);

  const input = { ...contextInputFromExport(raw, { garmin: true }), ...(todayFlag ? { today: todayFlag } : {}) };
  const load = fusedWeeklyLoad(raw);
  const events = ((intake["goals"] as Row)["events"] as { name: string; date: string }[]).map((event) => ({ name: event.name, date: event.date }));
  const aggravators = ((intake["limitations"] as Row[]).flatMap((limitation) => (limitation["aggravators"] as string[] | undefined) ?? []));
  const triggerList = (triggers["triggers"] as { label: string; patterns?: string[]; slugs?: string[] }[] | undefined) ?? [];

  const facts: AuditFacts = {
    planStart: addDaysToYmd(mondayOfYmd(input.today), 7),
    races: events.sort((a, b) => a.date.localeCompare(b.date)),
    baselineWeekMinutes: baselineWeekMinutes(load, input.today),
    maxTrainingDays: input.profile.trainingDaysPerWeek ?? 6,
    maxSessionsPerDay: twoADaysSetting(raw) === true || ((intake["sameDayTraining"] as Row | undefined)?.["allowsTwoADays"] === true) ? 2 : 1,
    minRunsPerWeek: 2,
    minSwimsPerWeek: 2,
    restricted: [
      ...triggerList.flatMap((trigger) => [...(trigger.patterns ?? []), ...(trigger.slugs ?? [])].map((pattern) => ({ label: trigger.label, pattern: escape(pattern) }))),
      ...aggravators.map(termFromAggravator),
    ],
    held: [
      { label: "sled", pattern: "sled" }, { label: "lunge", pattern: "lunge" }, { label: "jumping", pattern: "jump|burpee" },
      { label: "wall ball", pattern: "wall[- ]?ball" },
    ],
    mustKeep: (() => {
      const text = (intake["limitations"] as Row[]).map((limitation) => limitation["mustKeep"]).find((value): value is string => typeof value === "string");
      return text ? termFromMustKeep(text) : null;
    })(),
    evidence: numbersIn(payload),
  };

  console.log(`Baseline (fused app + watch), last six weeks, minutes: ${load.slice(-6).map((week) => `${week.weekStart.slice(5)}=${week.minutes}`).join("  ")}`);
  console.log(`Baseline used: ${facts.baselineWeekMinutes} min a week over the last 3 complete weeks`);
  const weekMinutes = parsed.plan.detailedWeeks.map((week) => ({ weekStart: week.weekStart.slice(5), minutes: Object.values(week.days).flat().reduce((sum, session) => sum + (session?.minutes ?? 0), 0) }));
  console.log(`Plan detailed weeks, minutes: ${weekMinutes.map((week) => `${week.weekStart}=${week.minutes}`).join("  ")}`);
  console.log(`Phase hours: ${parsed.plan.phases.map((phase) => phase.weeklyHours).join(", ")}\n`);

  const findings: Finding[] = auditPlan(parsed.plan, facts);
  const counts = summariseFindings(findings);
  console.log(`Findings: ${counts.fail} fail, ${counts.warn} warn, ${counts.info} info`);
  for (const level of ["fail", "warn", "info"] as const) {
    for (const scope of ["macro", "meso", "micro", "grounding"] as const) {
      for (const finding of findings.filter((entry) => entry.level === level && entry.scope === scope)) console.log(`[${level}] ${scope}/${finding.code}: ${finding.detail}`);
    }
  }
}

main();
