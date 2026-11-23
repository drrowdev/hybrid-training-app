import { readFileSync } from "node:fs";
import { liftHistoryFromExport } from "../src/lib/coach/lift-history";
import { parsePlan } from "../src/lib/coach/plan-eval";
import { evaluateProgram, summariseQuality } from "../src/lib/coach/program-quality";
import { seedCatalog } from "../src/lib/coach/seed-catalog";

// Judges a coach plan as a program: whether intensities can be followed, weights are ones the athlete can lift,
// sessions hold together and weeks progress. Reads local files only and prints findings.
// Usage: pnpm --filter @hta/web coach:quality <plan-reply.json> <export.json> <intake.json> [triggers.json]
const [planPath, exportPath, intakePath, triggersPath] = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
if (!planPath || !exportPath || !intakePath) {
  console.error("Usage: pnpm --filter @hta/web coach:quality <plan-reply.json> <export.json> <intake.json> [triggers.json]");
  process.exit(1);
}

const parsed = parsePlan(readFileSync(planPath, "utf8"));
if (!("plan" in parsed)) { console.error(`The plan does not parse: ${parsed.errors.join(", ")}`); process.exit(1); }
const raw = JSON.parse(readFileSync(exportPath, "utf8")) as Record<string, unknown>;
const intake = JSON.parse(readFileSync(intakePath, "utf8")) as { goals: { events: { name: string; date: string }[] } };
const findings = evaluateProgram(parsed.plan, { catalog: seedCatalog(), history: liftHistoryFromExport(raw), races: intake.goals.events, protectedSlugs: triggersPath ? ((JSON.parse(readFileSync(triggersPath, "utf8")) as { protectedSlugs?: string[] }).protectedSlugs ?? []) : [], bodyweightKg: Number((raw["profile"] as { bodyweight_kg?: number } | undefined)?.bodyweight_kg) || undefined });
const counts = summariseQuality(findings);
console.log(`Program quality: ${counts.fail} fail, ${counts.warn} warn, ${counts.info} info`);
for (const finding of findings) console.log(`[${finding.level}] ${finding.area}/${finding.code} ${finding.where}: ${finding.detail}`);
