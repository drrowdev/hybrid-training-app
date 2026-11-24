import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addDaysToYmd } from "../src/lib/dates";
import { coachSystemPrompt, planTask } from "../src/lib/coach/coach-prompts";
import { coachConfigFromEnv } from "../src/lib/coach/config";
import { assembleCoachContext } from "../src/lib/coach/context";
import { acceptCandidate, headOf, patchRoadmap, type Revision } from "../src/lib/coach/accepted-roadmap";
import { athleteSkeleton, roadmapChangeOf, roadmapFactsOf } from "../src/lib/coach/athlete-skeleton";
import { EVENT_MODALITY } from "../src/lib/coach/events";
import { contextInputFromExport } from "../src/lib/coach/export-input";
import { intakeToLedger, runScheduleFromIntake, runSourceFromIntake } from "../src/lib/coach/intake";
import { prepareModelPayload } from "../src/lib/coach/outbound";
import { auditPlan, summariseFindings, type AuditFacts } from "../src/lib/coach/plan-audit";
import { parsePlan, type CoachPlan } from "../src/lib/coach/plan-eval";
import { evaluateProgression } from "../src/lib/coach/progression-eval";
import { checkExternalRuns, externalRunsBrief } from "../src/lib/coach/external-runs";
import { applySkeleton, auditPeakAllowance, checkSkeleton, rideCapacity, withSkeleton } from "../src/lib/coach/skeleton-plan";
import { askCoach, memoryLedger } from "../src/lib/coach/provider";
import type { RoadmapCandidate } from "../src/lib/coach/roadmap-candidate";
import { parseCandidateReply, withRoadmapPlan } from "../src/lib/coach/roadmap-ask";
import { readRoadmapState } from "./coach-roadmap-state";
import { ridingFromExport, withRiding } from "../src/lib/coach/riding";
import { seedCatalog } from "../src/lib/coach/seed-catalog";
import { catalogLines, checkSessionParts } from "../src/lib/coach/session-parts";
import { biometricsFromExport, trainingSummaryFromExport } from "../src/lib/coach/training-summary";
import type { Trigger } from "../src/lib/coach/triggers";

// Builds what the coach would send for a real athlete and, only with --send, asks the plan model.
// Default is a dry run: nothing leaves the machine. Local files stay under .cache/coach-run.
// --consent shares health information; --garmin shares data from the athlete's Garmin account.
// --parts asks for each session's exercises from the app's movement catalog, so the plan can be applied.
// --today=YYYY-MM-DD plans as of that date instead of the day of the export.
// --skeleton has the application set the volume of every week to the last race and the head coach write inside it (ADR 0095).
// --roadmap takes the weeks from the roadmap `coach:roadmap` keeps (worked out again for what the athlete has told the coach since), and the coach writes the sessions inside it.
// --external-runs reserves the runs another coach programs (an app or coach the athlete names) instead of prescribing them.
const args = process.argv.slice(2);
const files = args.filter((arg) => !arg.startsWith("--"));
const flags = new Set(args.filter((arg) => arg.startsWith("--") && !arg.includes("=")));
const [exportPath, intakePath, triggersPath] = files;
if (!exportPath || !intakePath || !triggersPath) {
  console.error("Usage: pnpm --filter @hta/web coach:plan <export.json> <intake.json> <triggers.json> [--consent] [--garmin] [--parts] [--send]");
  process.exit(1);
}

type Row = Record<string, unknown>;
const readJson = (path: string) => JSON.parse(readFileSync(path, "utf8")) as Row;

async function main(): Promise<void> {
  const raw = readJson(exportPath!);
  const intake = readJson(intakePath!);
  const recordedTriggers = (readJson(triggersPath!)["triggers"] ?? []) as Trigger[];
  const profile = (raw["profile"] ?? {}) as Row;
  const garmin = flags.has("--garmin");
  const todayFlag = args.find((arg) => arg.startsWith("--today="))?.slice("--today=".length);
  if (todayFlag !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(todayFlag)) throw new Error("--today takes a date, such as --today=2026-11-23.");
  const input = { ...contextInputFromExport(raw, { garmin }), ...(todayFlag ? { today: todayFlag } : {}) };
  const today = input.today;
  const memory = intakeToLedger(intake, today);
  const consent = flags.has("--consent");
  const withParts = flags.has("--parts");
  const externalRuns = flags.has("--external-runs");
  const withSkeletonFlag = flags.has("--skeleton");
  const catalog = seedCatalog();

  const athlete = athleteSkeleton(raw, intake, { asOf: today, externalRuns });
  const { skeleton: built, events, start: from, recent, readiness, garminSummary, runner, sessionLimits, avoid, availability, longestRideMinutes, unavailable } = athlete;
  // What the athlete said they cannot do is a limitation like any other the coach and the checks respect.
  const triggers = [...recordedTriggers, ...avoid];
  const lastRace = events.at(-1)!.date;

  // With --roadmap the weeks are the kept roadmap's (`coach:roadmap` keeps it), worked out again for anything told since, and the coach writes sessions inside
  // them for the reasons it gave. When none is kept the saved reply is accepted as it stands. A roadmap that cannot follow what was told leaves the skeleton, and says why.
  let roadmapCandidate: RoadmapCandidate | null = null;
  let weeksFrom = built;
  let roadmapWeeks = false;
  if (flags.has("--roadmap")) {
    const state = readRoadmapState();
    if (state) {
      const head = headOf(state.roadmap);
      const patched = patchRoadmap(state.roadmap, roadmapChangeOf(athlete, head.id, today, { externalRuns }));
      let use: Revision | null = head;
      if (patched.committed && !patched.duplicate) { use = headOf(patched.roadmap); console.error(`The roadmap is behind what you told the coach; using ${use.id} (not kept).`); }
      else if (!patched.committed && patched.reason !== "unchanged") { use = null; console.error(`The roadmap cannot follow what you told the coach (${patched.reason}), so the plan keeps the skeleton:\n  ${patched.detail.join("\n  ")}`); }
      if (use) {
        roadmapWeeks = true;
        weeksFrom = use.skeleton;
        if (use.intents.length > 0) roadmapCandidate = { id: use.cause.ref, phases: use.intents, assumptions: state.assumptions, tradeoffs: state.tradeoffs };
        console.error(`Roadmap ${use.id} (${use.cause.kind}) with ${use.warnings.length} warnings.`);
      }
    } else {
      const saved = join(process.cwd(), ".cache", "coach-run", "roadmap-reply.json");
      const read = existsSync(saved) ? parseCandidateReply(readFileSync(saved, "utf8")) : { errors: [`no roadmap kept and none saved at ${saved}; run coach:roadmap --send first`] };
      if (!("candidate" in read)) throw new Error(`The roadmap was not read: ${read.errors.join("; ")}`);
      const taken = acceptCandidate(read.candidate, { at: today, facts: roadmapFactsOf(athlete, { externalRuns }), baseline: built, unavailable, ...(availability.stated ? { statedWeeklyMinutes: availability.weeklyMinutes } : {}) });
      if (!taken.accepted) console.error(`The roadmap is not accepted, so the plan keeps the skeleton:\n  ${taken.reasons.join("\n  ")}`);
      else { roadmapWeeks = true; roadmapCandidate = read.candidate; weeksFrom = headOf(taken.roadmap).skeleton; console.error(`Roadmap accepted with ${taken.warnings.length} warnings.`); }
    }
  }
  const skeleton = withSkeletonFlag || roadmapWeeks ? weeksFrom : null;  const baseBrief = externalRuns ? externalRunsBrief(runner, runScheduleFromIntake(intake), runSourceFromIntake(intake)) : undefined;
  const withWeeks = skeleton ? withSkeleton(baseBrief, skeleton, readiness, events, { ...availability, sessionLimits, unavailable }, longestRideMinutes) : baseBrief;
  const planned = roadmapCandidate ? withRoadmapPlan(withWeeks, roadmapCandidate) : withWeeks;
  const brief = events.some((event) => event.kind === "ride") ? withRiding(planned, ridingFromExport(raw, today)) : planned;

  const prepared = prepareModelPayload({
    today, context: assembleCoachContext(input, memory), memory, limitations: triggers,
    training: trainingSummaryFromExport(raw), biometrics: biometricsFromExport(raw),
    garmin: garminSummary ?? undefined,
    identity: [typeof profile["display_name"] === "string" ? (profile["display_name"] as string) : ""],
    ...(withParts ? { catalog: catalogLines(catalog) } : {}),
    ...(brief ? { brief } : {}),
  }, { granted: consent, garmin });

  const weekStarts = [0, 1, 2, 3].map((index) => addDaysToYmd(from, index * 7));
  const task = planTask({ today, from, to: lastRace, detailedWeekStarts: weekStarts, withParts, withSpecialists: externalRuns, withSkeleton: skeleton !== null });
  const system = coachSystemPrompt(false, undefined, externalRuns, skeleton !== null, events.map((event) => event.kind));

  const folder = join(process.cwd(), ".cache", "coach-run");
  mkdirSync(folder, { recursive: true });
  const suffix = `${consent ? "-with-health" : "-training-only"}${garmin ? "-garmin" : ""}${withParts ? "-parts" : ""}${externalRuns ? "-ext" : ""}${skeleton ? "-sk" : ""}${roadmapWeeks ? "-rm" : ""}`;
  const payloadFile = join(folder, `payload${suffix}.json`);
  writeFileSync(payloadFile, JSON.stringify(prepared.payload, null, 2));

  const { manifest } = prepared;
  const estimatedInput = Math.ceil((Buffer.byteLength(prepared.body) + Buffer.byteLength(system) + Buffer.byteLength(task)) / 3);
  console.log(JSON.stringify({
    mode: flags.has("--send") ? "send" : "dry run, nothing sent", consentToHealthData: consent, consentToGarminData: garmin, tiers: manifest.tiers, fields: manifest.fields,
    memoryEntries: manifest.memoryEntries, withheld: manifest.withheld, bytes: manifest.bytes, sha256: manifest.sha256.slice(0, 16),
    estimatedInputTokens: estimatedInput, estimatedInputCostUsd: +(estimatedInput * 9.6 / 1e6).toFixed(4),
    factsStatus: Object.fromEntries(Object.entries(prepared.payload.context).filter(([key]) => key !== "questions").map(([key, fact]) => [key, (fact as { status?: string }).status])),
    questions: prepared.payload.context.questions.map((question) => `${question.code} (${question.blocks})`),
    ...(skeleton ? { eventCapacity: rideCapacity(skeleton, events, longestRideMinutes) } : {}),
    payloadFile,
  }, null, 2));
  if (!flags.has("--send")) return;

  const result = await askCoach(coachConfigFromEnv(process.env, "plan"), { system, task, prepared, day: today }, { ledger: memoryLedger() });
  const replyFile = join(folder, `plan-reply${withParts ? "-parts" : ""}${externalRuns ? "-ext" : ""}${skeleton ? "-sk" : ""}${roadmapWeeks ? "-rm" : ""}.json`);
  writeFileSync(replyFile, result.text);
  const parsed = parsePlan(result.text);
  const partFindings = withParts && "plan" in parsed ? checkSessionParts(parsed.plan, catalog, triggers, weekStarts) : [];
  const checks: string[] = [];
  if ("plan" in parsed) {
    let plan: CoachPlan = parsed.plan;
    if (skeleton) {
      const applied = applySkeleton(plan, skeleton);
      plan = applied.plan;
      const budget = checkSkeleton(plan, skeleton, { ...(externalRuns ? { skip: ["run" as const] } : {}), weekStarts });
      for (const finding of [...applied.findings, ...budget]) checks.push(`skeleton ${finding.level} ${finding.code} ${finding.where}: ${finding.detail}`);
      writeFileSync(replyFile.replace(".json", "-applied.json"), JSON.stringify(plan, null, 2));
    }
    if (externalRuns) for (const finding of checkExternalRuns(plan, runner, weekStarts)) checks.push(`external runs ${finding.level} ${finding.code} ${finding.where}: ${finding.detail}`);
    const prior = recent.map((week) => Object.values(week).reduce((sum, value) => sum + value, 0));
    for (const finding of evaluateProgression(plan, { priorWeeklyMinutes: prior, priorByModality: recent, races: events.map((event) => ({ date: event.date })), unavailable }).filter((entry) => entry.level !== "info")) checks.push(`progression ${finding.level} ${finding.code}: ${finding.detail}`);
    const facts: AuditFacts = {
      planStart: from, races: events.map((event) => ({ date: event.date, name: event.name ?? "race", modality: EVENT_MODALITY[event.kind] })), baselineWeekMinutes: skeleton ? skeleton.baseline.total : null,
      ...(skeleton ? { peakAllowance: auditPeakAllowance(skeleton), maxSessionMinutes: { bike: Math.max(120, Math.ceil((Math.max(0, ...skeleton.weeks.map((week) => week.longRide ?? 0)) * 1.1) / 5) * 5) } } : {}),
      maxTrainingDays: typeof profile["training_days_per_week"] === "number" ? (profile["training_days_per_week"] as number) : 6, maxSessionsPerDay: 2, minRunsPerWeek: 0, minSwimsPerWeek: 0,
      restricted: triggers.flatMap((trigger) => [...(trigger.patterns ?? []), ...(trigger.slugs ?? []).map((slug) => slug.replace(/-/g, "[ -]"))].map((pattern) => ({ label: trigger.label, pattern }))), held: [], mustKeep: null, evidence: [], sessionLimits, unavailable, ...(availability.stated ? { statedWeeklyMinutes: availability.weeklyMinutes } : {}),
    };
    const audited: CoachPlan = { ...plan, detailedWeeks: plan.detailedWeeks.filter((week) => weekStarts.includes(week.weekStart)) };
    const counts = summariseFindings(auditPlan(audited, facts));
    checks.push(`audit ${counts.fail} fail, ${counts.warn} warn`);
    for (const finding of auditPlan(audited, facts).filter((entry) => entry.level !== "info")) checks.push(`audit ${finding.level} ${finding.scope}/${finding.code}: ${finding.detail}`);
  }
  console.log(JSON.stringify({
    replyFile, tokensIn: result.inputTokens, tokensOut: result.outputTokens, costUsd: +result.costUsd.toFixed(4), requestId: result.requestId,
    reply: "plan" in parsed
      ? { phases: parsed.plan.phases.length, detailedWeeks: parsed.plan.detailedWeeks.length, questions: parsed.plan.questions.length, assumptions: parsed.plan.assumptions.length }
      : { schemaErrors: parsed.errors },
    ...(withParts ? { parts: partFindings.map((finding) => `${finding.level} ${finding.code} ${finding.where}: ${finding.detail}`) } : {}),
    checks,
  }, null, 2));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Unexpected failure.");
  process.exit(1);
});
