import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { acceptCandidate, headOf, patchRoadmap, overwritePhases, phasesFrom, reviseRoadmap, type AcceptedRoadmap, type Because, type Revision } from "../src/lib/coach/accepted-roadmap";
import { athleteSkeleton, roadmapChangeOf, roadmapFactsOf } from "../src/lib/coach/athlete-skeleton";
import { coachConfigFromEnv } from "../src/lib/coach/config";
import { assembleCoachContext } from "../src/lib/coach/context";
import { contextInputFromExport } from "../src/lib/coach/export-input";
import { longHistory } from "../src/lib/coach/history-brief";
import { intakeToLedger } from "../src/lib/coach/intake";
import { livedAgainstRoadmap } from "../src/lib/coach/lived-vs-roadmap";
import { prepareModelPayload, type SpecialistBrief } from "../src/lib/coach/outbound";
import { MODALITIES } from "../src/lib/coach/progression-eval";
import { parseRevisionReading, readingOutcome, REVISION_READER_SYSTEM, REVISION_READER_TASK, revisionReaderBrief, weekChanges } from "../src/lib/coach/revision-reader";
import { phaseChanges } from "../src/lib/coach/season-proposal";
import { describeAccount, describeRevision, seasonAccount } from "../src/lib/coach/season-account";
import { askCoach, memoryLedger } from "../src/lib/coach/provider";
import { checkCandidate, stableId, type RoadmapCandidate } from "../src/lib/coach/roadmap-candidate";
import { parseCandidateReply, ROADMAP_SYSTEM, roadmapBrief, roadmapTask } from "../src/lib/coach/roadmap-ask";
import { biometricsFromExport, trainingSummaryFromExport } from "../src/lib/coach/training-summary";
import { parseWeeklyNote } from "../src/lib/coach/weekly-note";
import { readRoadmapState, writeRoadmapState } from "./coach-roadmap-state";

// Asks the plan model for a roadmap (ADR 0095): phases from the start to the last event, what each is for and where the athlete's typical week is at the end of each.
// The application works the weeks out, accepts the roadmap only if its weeks pass the same checks the skeleton's do, and otherwise keeps the skeleton.
// Default is a dry run: nothing leaves the machine. --send asks the model and saves the reply; --replay reads the saved reply and asks nobody.
// --consent shares health information; --garmin shares data from the athlete's Garmin account; --external-runs counts runs another coach programs as held.
// The accepted roadmap is kept in .cache/coach-run/roadmap-state.json. When one is kept, --revise makes this proposal its next revision (for an event that changed, or a change
// the athlete asked for) and --fresh starts over. With --revise the coach is shown the roadmap it wrote, what the athlete did against it and why it is asked:
// --because="<what the athlete said>" and --suggestion (what the coach suggested in its latest weekly note, from coach:week --send). With --read (and --send) a different
// model reads the revision: whether each change is argued for by his words or what he did, and whether the coach's account matches the weeks.
const args = process.argv.slice(2);
const option = (name: string) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const files = args.filter((arg) => !arg.startsWith("--"));
const flags = new Set(args.filter((arg) => arg.startsWith("--") && !arg.includes("=")));
const [exportPath, intakePath] = files;
if (!exportPath || !intakePath) {
  console.error("Usage: pnpm --filter @hta/web exec tsx scripts/coach-roadmap.ts <export.json> <intake.json> [--consent] [--garmin] [--external-runs] [--send | --replay] [--revise [--because=\"...\"] [--suggestion] [--read] | --fresh]");
  process.exit(1);
}
type Row = Record<string, unknown>;
const readJson = (path: string) => JSON.parse(readFileSync(path, "utf8")) as Row;

async function main(): Promise<void> {
  const raw = readJson(exportPath!);
  const intake = readJson(intakePath!);
  const profile = (raw["profile"] ?? {}) as Row;
  const garmin = flags.has("--garmin");
  const input = contextInputFromExport(raw);
  const today = input.today;
  const memory = intakeToLedger(intake, today);
  const consent = flags.has("--consent");
  const built = athleteSkeleton(raw, intake, { asOf: today, externalRuns: flags.has("--external-runs") });
  const lastRace = built.events.filter((event) => event.priority !== "C").at(-1)!.date;
  const facts = roadmapFactsOf(built, { externalRuns: flags.has("--external-runs") });
  // What the coach said before it is told again, so that a new proposal does not move its doses to suit itself.
  const state = readRoadmapState();
  // What the coach suggested in its latest weekly note, when the athlete is answering it.
  const latestSuggestion = (): string | undefined => {
    const folder = join(process.cwd(), ".cache", "coach-run");
    const notes = existsSync(folder) ? readdirSync(folder).filter((name) => /^week-note-\d{4}-\d{2}-\d{2}\.json$/.test(name)).sort() : [];
    const read = notes.length > 0 ? parseWeeklyNote(readFileSync(join(folder, notes.at(-1)!), "utf8")) : null;
    return read && "note" in read ? read.note.suggestion ?? undefined : undefined;
  };
  const because: Because = { ...(option("because") ? { athleteSaid: option("because")! } : {}), ...(flags.has("--suggestion") && latestSuggestion() ? { coachSuggested: latestSuggestion()! } : {}) };
  const revisingHead = state && flags.has("--revise") ? headOf(state.roadmap) : null;
  const brief = roadmapBrief({
    today, facts, weeklyTime: { minutes: built.availability.weeklyMinutes, stated: built.availability.stated, ...(built.availability.sustainedMinutes !== undefined ? { bestFourWeeksInARowMinutes: built.availability.sustainedMinutes } : {}) },
    sessionLimits: built.sessionLimits, unavailable: built.unavailable, athleteLongestRideMinutes: built.longestRideMinutes,
    history: longHistory(built.history, today), progress: built.progress, program: built.program,
    ...(state ? { earlierDoses: headOf(state.roadmap).doses ?? [] } : {}),
    ...(revisingHead ? { revising: { current: phasesFrom(revisingHead.intents, built.start), lived: livedAgainstRoadmap(revisingHead, built.history, today), because, earlierTradeoffs: state?.tradeoffs ?? [] } } : {}),
  });
  const prepare = (brief: SpecialistBrief) => prepareModelPayload({
    today, context: assembleCoachContext(input, memory), memory, limitations: built.avoid,
    training: trainingSummaryFromExport(raw), biometrics: biometricsFromExport(raw), garmin: built.garminSummary ?? undefined,
    identity: [typeof profile["display_name"] === "string" ? (profile["display_name"] as string) : ""], brief,
  }, { granted: consent, garmin });
  const prepared = prepare(brief);
  const task = roadmapTask({ today, start: built.start, to: lastRace });

  const folder = join(process.cwd(), ".cache", "coach-run");
  mkdirSync(folder, { recursive: true });
  const replyFile = join(folder, "roadmap-reply.json");
  const estimatedInput = Math.ceil((Buffer.byteLength(prepared.body) + Buffer.byteLength(ROADMAP_SYSTEM) + Buffer.byteLength(task)) / 3);
  console.log(JSON.stringify({ mode: flags.has("--send") ? "send" : flags.has("--replay") ? "replay" : "dry run, nothing sent", bytes: prepared.manifest.bytes, estimatedInputTokens: estimatedInput, estimatedInputCostUsd: +(estimatedInput * 9.6 / 1e6).toFixed(4) }));
  let text: string;
  if (flags.has("--send")) {
    const result = await askCoach(coachConfigFromEnv(process.env, "plan"), { system: ROADMAP_SYSTEM, task, prepared, day: today }, { ledger: memoryLedger() });
    writeFileSync(replyFile, result.text);
    console.log(`model: ${result.inputTokens} in, ${result.outputTokens} out, $${result.costUsd.toFixed(2)}`);
    text = result.text;
  }
  else if (flags.has("--replay") && existsSync(replyFile)) text = readFileSync(replyFile, "utf8");
  else return;

  // A roadmap already kept is the one to change: --revise puts a proposal in as its next revision, --fresh starts over, and without either it is left as it is.
  const accept = (reply: string): { candidate: RoadmapCandidate; roadmap: AcceptedRoadmap } | undefined => {
    const read = parseCandidateReply(reply, prepared.payload.brief);
    if (!("candidate" in read)) { console.log(`reply not read: ${read.errors.join("; ")}`); return undefined; }
    // A revision is written as the phases it changes; the others stay as the roadmap has them.
    if (revisingHead && read.candidate.phases.length === 0) { console.log(`The coach changed nothing (the roadmap stays at ${revisingHead.id}).`); return undefined; }
    const written = revisingHead ? overwritePhases(phasesFrom(revisingHead.intents, built.start), read.candidate.phases) : { phases: read.candidate.phases };
    if ("errors" in written) { console.log(`REFUSED as the next revision (the roadmap stays at ${revisingHead!.id}):\n  ${written.errors.join("\n  ")}`); return undefined; }
    const candidate: RoadmapCandidate = { ...read.candidate, phases: written.phases };
    const errors = checkCandidate(candidate, facts);
    if (errors.length > 0) console.log(`not a plan from the start to the last event:\n  ${errors.join("\n  ")}`);
    if (state && flags.has("--revise")) {
      const head = headOf(state.roadmap);
      const revised = reviseRoadmap(state.roadmap, { ...roadmapChangeOf(built, head.id, today, { externalRuns: flags.has("--external-runs") }), id: `candidate-${stableId(candidate.phases)}`, candidate, because });
      if (!revised.committed) { console.log(`REFUSED as the next revision (the roadmap stays at ${head.id}):\n  ${revised.detail.join("\n  ")}`); return undefined; }
      return { candidate, roadmap: revised.roadmap };
    }
    const taken = acceptCandidate(candidate, { at: today, facts, baseline: built.skeleton, unavailable: built.unavailable, ...(built.availability.stated ? { statedWeeklyMinutes: built.availability.weeklyMinutes } : {}) });
    if (!taken.accepted) { console.log(`REFUSED (the skeleton stays):\n  ${taken.reasons.join("\n  ")}`); return undefined; }
    return { candidate, roadmap: taken.roadmap };
  };
  const made = accept(text);
  if (!made) return;
  // Against the roadmap carried on to the same week, so that what the coach changed is not mixed up with the week having gone by.
  const carried = revisingHead ? patchRoadmap(state!.roadmap, roadmapChangeOf(built, revisingHead.id, today, { externalRuns: flags.has("--external-runs") })) : undefined;
  const same = carried?.committed ? headOf(carried.roadmap) : revisingHead;

  // A different model from the one that wrote the revision reads it: whether what it changed is argued for, and whether the coach's account matches the weeks.
  const readRevision = async (candidate: RoadmapCandidate, revision: Revision) => {
    const direction = phaseChanges(same!, revision);
    const reader = revisionReaderBrief({ evidence: brief, direction, facts, weeklyTime: { minutes: built.availability.weeklyMinutes, stated: built.availability.stated }, because, lived: livedAgainstRoadmap(revisingHead!, built.history, today), before: same!.skeleton, after: revision.skeleton, coachAccount: candidate.tradeoffs ?? [] });
    const readerPrepared = prepare(reader);
    if (!flags.has("--send")) { console.log(`\nthe reader would be sent ${readerPrepared.manifest.bytes} bytes (add --send)`); return undefined; }
    const config = coachConfigFromEnv(process.env, "routine");
    const asked = await askCoach(config, { system: REVISION_READER_SYSTEM, task: REVISION_READER_TASK, prepared: readerPrepared, day: today }, { ledger: memoryLedger() });
    writeFileSync(join(folder, "revision-reading.json"), asked.text);
    const read = parseRevisionReading(asked.text, readerPrepared.payload.brief);
    console.log(`\nsecond reader (${config.deployment}, not the one that wrote it): ${asked.inputTokens} in, ${asked.outputTokens} out, $${asked.costUsd.toFixed(2)}`);
    if (!("reading" in read)) { console.log(`  reading not read: ${read.errors.join("; ")}`); return undefined; }
    const outcome = readingOutcome(read.reading, weekChanges(same!.skeleton, revision.skeleton, facts.start).length + direction.length);
    for (const change of read.reading.changes) console.log(`  [${change.argued}] ${change.what}\n      rests on: ${change.restsOn}\n      ${change.why}`);
    console.log(outcome.unread ? "  incomplete review" : `  ${outcome.unargued.length} change(s) neither argued for by his words nor by what he did; the coach's account ${outcome.accountHolds ? "matches the weeks" : "does not match: " + read.reading.account.mismatches.join("; ")}`);
    return outcome;
  };
  const report = async (candidate: RoadmapCandidate, revision: Revision) => {
    console.log(`ACCEPTED as ${revision.id}; warnings: ${revision.warnings.length === 0 ? "none" : "\n  " + revision.warnings.join("\n  ")}`);
    if (revision.parent !== null) console.log(`away from the first revision by minutes over the whole plan: ${MODALITIES.map((key) => `${key} ${revision.drift[key]}`).join(", ")}`);
    if (!revisingHead || !same) return undefined;
    console.log(`\nwhat this changed against ${revisingHead.id}${carried?.committed ? " carried on to the same week" : ""}:\n  ${describeRevision(same, revision).join("\n  ")}`);
    return flags.has("--read") ? await readRevision(candidate, revision) : undefined;
  };
  const { candidate, roadmap } = made;
  const revision = headOf(roadmap);
  await report(candidate, revision);

  const skeleton = built.skeleton;
  console.log("\nweek        kind   roadmap  skeleton   bike (long)   run  strength");
  revision.skeleton.weeks.forEach((week, index) => {
    const own = skeleton.weeks[index];
    console.log(`${week.weekStart}  ${(week.kind + (week.race ? " R" : "")).padEnd(9)}${String(week.total).padStart(5)}${String(own?.total ?? "-").padStart(9)}   ${String(week.minutes.bike).padStart(4)} (${String(week.longRide ?? "-").padStart(3)})${String(week.minutes.run).padStart(7)}${String(week.minutes.strength).padStart(7)}`);
  });
  console.log("\npeak week by modality, roadmap vs skeleton: " + MODALITIES.map((key) => `${key} ${Math.max(...revision.skeleton.weeks.map((week) => week.minutes[key]))}/${Math.max(...skeleton.weeks.map((week) => week.minutes[key]))}`).join(", "));
  console.log(`longest ride: roadmap ${Math.max(0, ...revision.skeleton.weeks.map((week) => week.longRide ?? 0))}, skeleton ${Math.max(0, ...skeleton.weeks.map((week) => week.longRide ?? 0))}; the event asks about ${built.events.find((event) => event.kind === "ride")?.minutes ?? "-"} min`);
  console.log("\nwhat the plan reaches:\n  " + describeAccount(seasonAccount(revision)).join("\n  "));
  const byReason = new Map<string, number>();
  for (const entry of revision.reconciled) byReason.set(entry.because, (byReason.get(entry.because) ?? 0) + 1);
  console.log(`code changed ${revision.reconciled.length} proposed week numbers: ${[...byReason].map(([reason, count]) => `${reason} ${count}`).join(", ")}`);
  console.log("\nphases as proposed:");
  for (const phase of candidate.phases) console.log(`  ${phase.from} to ${phase.until} ${phase.role} [${phase.basis}]: ${phase.objective}`);
  if (candidate.assumptions?.length) console.log("\nassumptions:\n  " + candidate.assumptions.join("\n  "));
  if (candidate.tradeoffs?.length) console.log("\ntradeoffs:\n  " + candidate.tradeoffs.join("\n  "));
  if (state && !flags.has("--revise") && !flags.has("--fresh")) console.log(`\nA roadmap is already kept (${headOf(state.roadmap).id}) and is left as it is. Add --revise for this as its next revision, or --fresh to start over.`);
  else console.log(`\nkept in ${writeRoadmapState({ roadmap, assumptions: candidate.assumptions ?? [], tradeoffs: candidate.tradeoffs ?? [] })}`);
}

main().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
