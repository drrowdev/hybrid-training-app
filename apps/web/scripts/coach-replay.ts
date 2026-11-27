import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { headOf, patchRoadmap, type Revision } from "../src/lib/coach/accepted-roadmap";
import { athleteSkeleton, roadmapChangeOf, roadmapFactsOf, type AthleteSkeleton } from "../src/lib/coach/athlete-skeleton";
import { coachConfigForProposal } from "../src/lib/coach/app-config";
import { coachConfigFromEnv } from "../src/lib/coach/config";
import { assembleCoachContext } from "../src/lib/coach/context";
import type { RoadmapState } from "../src/lib/coach/coach-state";
import { exportDay } from "../src/lib/coach/effort-facts";
import { contextInputFromExport } from "../src/lib/coach/export-input";
import { intakeToLedger } from "../src/lib/coach/intake";
import { livedAgainstRoadmap, type LivedAccount } from "../src/lib/coach/lived-vs-roadmap";
import { prepareModelPayload, type PreparedPayload } from "../src/lib/coach/outbound";
import { MODALITIES } from "../src/lib/coach/progression-eval";
import { askCoach, CoachProviderError, memoryLedger, type AzureConfig, type CoachCall, type CoachResult } from "../src/lib/coach/provider";
import { proposeSeason, reviseFromProposal, type Proposed } from "../src/lib/coach/season-proposal";
import type { Ask } from "../src/lib/coach/week-run";
import { addDaysToYmd } from "../src/lib/dates";
import { BASE_IDS, SPECS, type CaseSpec } from "./coach-replay-cases";
import {
  AHEAD_WEEKS, aheadOf, ARMS, boundFindings, CRITERIA, decide, describeFinding, directionCheck, emptyTally, JUDGE_SYSTEM, JUDGE_TASK, judgeBrief, metricsOf, movedShare, NEUTRAL_SUGGESTION, PAIRS, parseVerdict,
  planWeek, positionBias, resolvePair, sameWeeks, sha, tallyOutcome, commonWeeks, type Arm, type ArmMetrics, type Criterion, type Outcome, type PairTally, type PlanWeek, type Verdict,
} from "./coach-replay-lib";

// The weekly-note replay experiment: for each case, the weeks ahead as carried forward by code (A), as they were held before the week (B), and as the coach sets them (C, the
// production `proposeSeason` with one fixed neutral sentence), compared by code and by a blind judge that sees only two plain tables, in both orders.
// Usage (from apps/web):   tsx scripts/coach-replay.ts [--send --consent --garmin | --replay] [--only=id,id] [--stage=coach|judge|all]
// With neither --send nor --replay nothing leaves the machine and no model is read: only the arms and the code metrics are worked out.
// The key is read from COACH_AZURE_API_KEY and is never printed or written. Every raw reply is kept in .cache/coach-replay/ and --replay works from them alone.
const args = process.argv.slice(2);
const flags = new Set(args.filter((arg) => !arg.includes("=")));
const option = (name: string) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const mode: "dry" | "send" | "replay" = flags.has("--send") ? "send" : flags.has("--replay") ? "replay" : "dry";
const stage = option("stage") ?? "all";
// A labelled extra pass over some pairs with the judge at another effort, kept in files of its own: --tag=hi --judge-effort=high --pairs=AC. The first pass is the one the decision rests on.
const tag = option("tag");
const suffix = tag ? `-${tag}` : "";
const forcedEffort = option("judge-effort") as "xhigh" | "high" | "medium" | "low" | undefined;
const onlyPairs = option("pairs")?.split(",");
if (tag && !forcedEffort) throw new Error("--tag needs --judge-effort.");
if (!["all", "arms", "coach"].includes(stage)) throw new Error("--stage takes arms (no model), coach (the coach's weeks only) or all.");
const only = option("only")?.split(",");
const OUT = join(process.cwd(), ".cache", "coach-replay");
const CAP_USD = 10;
const JUDGE_DEPLOYMENT = "gpt-6-2-astra";
/** What a judge call is assumed to cost at each reasoning effort, in dollars. The plan tier's own season judge on this repository cost $0.22 to $0.39 at xhigh with a 6.3k-token payload; this payload is about 4k tokens, so the figures are scaled down from it. They only choose the effort; the spend is counted from what the provider reports. */
const JUDGE_COST_BY_EFFORT = { xhigh: 0.28, high: 0.21, medium: 0.15, low: 0.1 } as const;
const RESERVE_USD = 0.5;

type Json = Record<string, unknown>;
const dir = (...parts: string[]) => { const path = join(OUT, ...parts); mkdirSync(path, { recursive: true }); return path; };
const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, "utf8")) as T;
const writeJson = (path: string, value: unknown) => writeFileSync(path, JSON.stringify(value, null, 2) + "\n");
/** Nothing is sent unless --send, and the placeholders only let the configuration be built to read saved replies. */
const modelEnv: Record<string, string | undefined> = mode === "send" ? process.env : { ...process.env, COACH_AZURE_BASE_URL: "https://replay.invalid", COACH_AZURE_API_KEY: "replay" };

/* ------------------------------------------------------------------ spend and the model gateway */

type Entry = { at: string; kind: "coach" | "judge"; caseId: string; key: string; ok: boolean; costUsd: number; inputTokens?: number; outputTokens?: number; error?: string };
const LEDGER = join(OUT, "ledger.jsonl");
const entries = (): Entry[] => (existsSync(LEDGER) ? readFileSync(LEDGER, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as Entry) : []);
const spent = () => entries().reduce((total, entry) => total + entry.costUsd, 0);
const expected = (kind: Entry["kind"], floor = 0) => {
  const done = entries().filter((entry) => entry.kind === kind && entry.ok);
  return Math.max(floor, done.length >= 3 ? done.reduce((total, entry) => total + entry.costUsd, 0) / done.length : kind === "coach" ? 0.25 : JUDGE_COST_BY_EFFORT.high);
};

class Stopped extends Error {}
type Saved = { text: string; inputTokens: number; outputTokens: number; costUsd: number; requestId: string | null; model: string; effort: string | undefined; at: string; payloadSha: string; payload?: string };

/** Words that must never be in what is sent: the athlete's sleep, HRV, resting heart rate or stress. */
const FORBIDDEN_KEYS = /"(sleep\w*|hrv\w*|resting\w*|stress\w*|bodyBattery\w*)"\s*:/i;
const guard = (prepared: PreparedPayload) => {
  if (FORBIDDEN_KEYS.test(prepared.body)) throw new Error("The payload holds a key for sleep, HRV, resting heart rate or stress; nothing is sent.");
};

async function gateway(kind: Entry["kind"], caseId: string, key: string, file: string, config: AzureConfig, call: CoachCall, keepPayload: boolean): Promise<CoachResult | undefined> {
  if (existsSync(file)) {
    const saved = readJson<Saved>(file);
    if (saved.payloadSha !== call.prepared.manifest.sha256) throw new Error(`${file} was made for another payload than the one this case builds now; delete it to ask again.`);
    return { text: saved.text, inputTokens: saved.inputTokens, outputTokens: saved.outputTokens, costUsd: saved.costUsd, requestId: saved.requestId, manifest: call.prepared.manifest };
  }
  if (mode !== "send") return undefined;
  guard(call.prepared);
  const left = CAP_USD - spent();
  if (expected(kind, kind === "judge" && forcedEffort ? JUDGE_COST_BY_EFFORT[forcedEffort] : 0) > left) throw new Stopped(`the next ${kind} call would take the spend (${spent().toFixed(2)}) past the cap of ${CAP_USD}`);
  const ledger = memoryLedger();
  const base = { at: new Date().toISOString(), kind, caseId, key };
  try {
    const result = await askCoach({ ...config, dailyCapUsd: Math.max(0.01, left) }, call, { ledger });
    writeJson(file, { text: result.text, inputTokens: result.inputTokens, outputTokens: result.outputTokens, costUsd: result.costUsd, requestId: result.requestId, model: config.deployment, effort: config.reasoningEffort, at: base.at, payloadSha: call.prepared.manifest.sha256, ...(keepPayload ? { payload: call.prepared.body } : {}) } satisfies Saved);
    appendFileSync(LEDGER, JSON.stringify({ ...base, ok: true, costUsd: result.costUsd, inputTokens: result.inputTokens, outputTokens: result.outputTokens } satisfies Entry) + "\n");
    return result;
  } catch (error) {
    appendFileSync(LEDGER, JSON.stringify({ ...base, ok: false, costUsd: await ledger.spentUsd(call.day), error: error instanceof CoachProviderError ? error.code : "error" } satisfies Entry) + "\n");
    throw error;
  }
}

async function pool<T>(items: readonly T[], width: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, async () => {
    while (next < items.length) await work(items[next++]!);
  }));
}

/* ------------------------------------------------------------------ one case */

type Prepared = {
  spec: CaseSpec; raw: Json; intake: Json; externalRuns: boolean; today: string; athlete: AthleteSkeleton; before: Revision; now: Revision; carried: RoadmapState; account: LivedAccount;
  ahead: string[]; duplicate: boolean; recordedWarningsMatch: boolean;
};

function prepare(spec: CaseSpec): Prepared | { spec: CaseSpec; unusable: string } {
  const built = spec.build();
  const today = exportDay(built.raw);
  if (!today) return { spec, unusable: "the export has no date" };
  const athlete = athleteSkeleton(built.raw, built.intake, { asOf: today, externalRuns: built.externalRuns });
  const before = headOf(built.roadmap.roadmap);
  const account = livedAgainstRoadmap(before, athlete.history, today);
  if (account.weeks.length === 0) return { spec, unusable: "no complete week of the plan has gone by" };
  const patched = patchRoadmap(built.roadmap.roadmap, roadmapChangeOf(athlete, before.id, today, { externalRuns: built.externalRuns }));
  if (!patched.committed) return { spec, unusable: `${patched.reason}: ${patched.detail.join("; ")}` };
  const now = headOf(patched.roadmap);
  return {
    spec, raw: built.raw, intake: built.intake, externalRuns: built.externalRuns, today, athlete, before, now, account, duplicate: patched.duplicate,
    carried: { assumptions: built.roadmap.assumptions, tradeoffs: built.roadmap.tradeoffs, roadmap: patched.roadmap },
    ahead: Array.from({ length: AHEAD_WEEKS }, (_, index) => addDaysToYmd(athlete.start, index * 7)), recordedWarningsMatch: true,
  };
}

type CoachOutcome = {
  status: Proposed["status"] | "not_run" | "budget";
  /** What `proposeSeason` said went wrong, when it did. */
  code?: string; reasons?: string[]; costUsd: number; attempts: number;
  weeks?: PlanWeek[]; revision?: Revision; tradeoffs?: string[]; suggestion?: string; phases?: string[];
};

async function coachOf(prepared: Prepared, hold: { weeks: PlanWeek[]; revision: Revision }): Promise<CoachOutcome> {
  const { spec } = prepared;
  const file = join(dir("cases", spec.id), "coach-reply.json");
  // A failure that was not the request failing is final: it is not asked again.
  const failedFile = join(dir("cases", spec.id), "coach-failed.json");
  if (existsSync(failedFile)) return { ...readJson<CoachOutcome>(failedFile), attempts: 0 };
  const state = { notRun: false, stopped: false };
  const config = coachConfigForProposal({ ...modelEnv, COACH_MONTHLY_CAP_USD: String(Math.max(0.01, CAP_USD - spent())) });
  const ask: Ask = async (call) => {
    try {
      const result = await gateway("coach", spec.id, "coach", file, config, call, true);
      if (result) return result;
    } catch (error) {
      if (error instanceof Stopped) state.stopped = true;
      throw error;
    }
    state.notRun = true;
    throw new CoachProviderError("http", "not run");
  };
  let result: Proposed | undefined;
  let attempts = 0;
  // Asked again only when the request itself failed, and not more than twice more.
  while (attempts < 3) {
    attempts++;
    result = await proposeSeason({ raw: prepared.raw, state: { intake: prepared.intake, roadmap: prepared.carried, shared: true }, suggestion: NEUTRAL_SUGGESTION, day: (ymd) => ymd, ask });
    if (result.status === "failed" && (result.code === "http" || result.code === "timeout") && !state.notRun && !state.stopped && mode === "send") continue;
    break;
  }
  const saved = existsSync(file) ? readJson<Saved>(file) : null;
  const costUsd = saved?.costUsd ?? 0;
  if (state.stopped) return { status: "budget", costUsd, attempts };
  if (state.notRun || !result) return { status: "not_run", costUsd, attempts };
  switch (result.status) {
    case "proposed": {
      const revised = reviseFromProposal(prepared.carried, { candidate: result.proposal.candidate, because: result.proposal.because }, prepared.today);
      if (!revised.committed) return { status: "failed", code: "revision_not_kept", reasons: revised.detail, costUsd, attempts };
      const revision = headOf(revised.roadmap);
      return {
        status: "proposed", costUsd, attempts, revision, weeks: aheadOf(revision.skeleton, prepared.ahead).map(planWeek), tradeoffs: result.proposal.candidate.tradeoffs ?? [], suggestion: result.proposal.suggestion,
        phases: result.proposal.candidate.phases.map((phase) => `${phase.role} ${phase.from}..${phase.until}`),
      };
    }
    case "none": return { status: "none", costUsd, attempts, weeks: hold.weeks, revision: hold.revision };
    case "refused": return { status: "refused", reasons: result.reasons, costUsd, attempts, weeks: hold.weeks, revision: hold.revision };
    case "failed": {
      const failed: CoachOutcome = { status: "failed", code: result.code, costUsd, attempts };
      if (mode === "send" && result.code !== "http" && result.code !== "timeout") writeJson(failedFile, failed);
      return failed;
    }
    case "stopped": return { status: "stopped", code: result.reason, costUsd, attempts };
  }
}

/* ------------------------------------------------------------------ the judge */

type PairCall = { caseId: string; pair: string; order: 1 | 2; key: string; first: PlanWeek[]; second: PlanWeek[] };

function judgePayload(prepared: Prepared, first: readonly PlanWeek[], second: readonly PlanWeek[]): PreparedPayload {
  const { raw, intake, athlete, today } = prepared;
  const profile = (raw["profile"] ?? {}) as Json;
  const facts = roadmapFactsOf(athlete, { externalRuns: prepared.externalRuns });
  return prepareModelPayload({
    today, context: assembleCoachContext(contextInputFromExport(raw), intakeToLedger(intake, today)), memory: intakeToLedger(intake, today), limitations: athlete.avoid,
    identity: [typeof profile["display_name"] === "string" ? (profile["display_name"] as string) : ""],
    brief: judgeBrief({ facts, weeklyTime: { minutes: athlete.availability.weeklyMinutes, stated: athlete.availability.stated }, unavailable: athlete.unavailable, lived: prepared.account, first, second }),
  }, { granted: flags.has("--consent"), garmin: flags.has("--garmin") });
}

const judgeFile = (caseId: string, key: string) => join(dir(`judge${suffix}`, caseId), `${key}.json`);

/* ------------------------------------------------------------------ main */

type CaseResult = {
  id: string; kind: string; label: string; of?: string; fact?: string; today?: string; unusable?: string; ahead?: string[];
  lived?: string[]; coach?: Omit<CoachOutcome, "weeks" | "revision">; coachCost?: number;
  weeks?: Record<Arm, PlanWeek[] | null>; metrics?: Record<Arm, ArmMetrics | null>;
  recordedWarningsMatch?: boolean; duplicate?: boolean; undatedNote?: string;
};

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
const mean = (values: readonly number[]) => (values.length === 0 ? null : sum(values) / values.length);
const pct = (value: number | null, digits = 0) => (value === null ? "n/a" : `${(value * 100).toFixed(digits)}%`);
const num = (value: number | null, digits = 1) => (value === null ? "n/a" : value.toFixed(digits));

async function main(): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  if (mode === "send" && (!flags.has("--consent") || !flags.has("--garmin"))) throw new Error("--send needs --consent and --garmin, as the application sends the athlete's data only with both.");
  if (mode === "send" && (!process.env["COACH_AZURE_API_KEY"] || !process.env["COACH_AZURE_BASE_URL"])) throw new Error("COACH_AZURE_API_KEY and COACH_AZURE_BASE_URL are not set in this process.");
  const specs = SPECS.filter((spec) => !only || only.includes(spec.id));
  console.log(`mode ${mode}, stage ${stage}, ${specs.length} cases, spent so far $${spent().toFixed(2)} of $${CAP_USD}`);

  const prepared = new Map<string, Prepared>();
  const results = new Map<string, CaseResult>();
  for (const spec of specs) {
    const made = prepare(spec);
    const base = { id: spec.id, kind: spec.kind, label: spec.label, ...(spec.of ? { of: spec.of } : {}), ...(spec.fact ? { fact: spec.fact } : {}) };
    if ("unusable" in made) { results.set(spec.id, { ...base, unusable: made.unusable }); console.log(`${spec.id}: not usable (${made.unusable})`); continue; }
    prepared.set(spec.id, made);
    results.set(spec.id, { ...base, today: made.today, ahead: made.ahead, lived: made.account.weeks.map((week) => `week of ${week.weekStart}: planned ${week.plannedTotal}, did ${week.livedTotal}`), duplicate: made.duplicate });
  }

  // C: the coach's weeks, one call a case.
  if (stage !== "arms") {
    const todo = [...prepared.values()];
    await pool(todo, 3, async (entry) => {
      const hold = { weeks: aheadOf(entry.now.skeleton, entry.ahead).map(planWeek), revision: entry.now };
      const outcome = await coachOf(entry, hold);
      console.log(`${entry.spec.id}: coach ${outcome.status}${outcome.code ? ` (${outcome.code})` : ""} $${outcome.costUsd.toFixed(2)}${outcome.attempts > 1 ? `, asked ${outcome.attempts} times` : ""}`);
      const { weeks: _weeks, revision: _revision, ...kept } = outcome;
      void _weeks; void _revision;
      writeJson(join(dir("cases", entry.spec.id), "proposal.json"), kept);
      (results.get(entry.spec.id) as CaseResult).coach = kept;
      coaches.set(entry.spec.id, outcome);
    });
  }

  // The arms and the code metrics, which need no model.
  for (const [id, entry] of prepared) {
    const result = results.get(id) as CaseResult;
    const outcome = coaches.get(id);
    const [a, b] = [aheadOf(entry.now.skeleton, entry.ahead), aheadOf(entry.before.skeleton, entry.ahead)];
    const bPlan = b.map(planWeek);
    const c = outcome?.revision && outcome.weeks ? aheadOf(outcome.revision.skeleton, entry.ahead) : null;
    const livedTotal = entry.account.weeks.at(-1)?.livedTotal ?? 0;
    const metric = (weeks: typeof a, reference: PlanWeek[] | null) => metricsOf({ head: entry.now, weeks, dates: entry.ahead, reference, livedTotal });
    result.weeks = { A: a.map(planWeek), B: bPlan, C: c ? c.map(planWeek) : null };
    result.metrics = { A: metric(a, bPlan), B: metric(b, null), C: c ? metric(c, bPlan) : null };
  // What the app recorded of the head revision, and what the same working here finds of it: they must be the same.
    result.recordedWarningsMatch = JSON.stringify(boundFindings(entry.now, entry.now.skeleton).map(describeFinding)) === JSON.stringify(entry.now.warnings);
    writeJson(join(dir("cases", id), "arms.json"), result);
  }

  // What the judge would be sent for a pair of arms of one case, in the first order; nothing is asked.
  const show = option("show");
  if (show && mode !== "send") {
    const entry = prepared.get(show);
    const [x, y] = (option("pair") ?? "AB").split("") as [Arm, Arm];
    const [px, py] = [results.get(show)?.weeks?.[x], results.get(show)?.weeks?.[y]];
    if (!entry || !px || !py) throw new Error(`No such case or arms: ${show} ${x}${y}`);
    const [cx, cy] = commonWeeks(px, py);
    const payload = judgePayload(entry, cx, cy);
    console.log(JSON.stringify({ system: JUDGE_SYSTEM, task: JUDGE_TASK, payload: payload.payload }, null, 1));
    console.log(`bytes ${payload.manifest.bytes}, forbidden key found: ${FORBIDDEN_KEYS.test(payload.body)}, mentions of sleep/hrv/resting/stress in text: ${(payload.body.match(/sleep|hrv|resting|stress/gi) ?? []).length}`);
    return;
  }

  // The blind judge, on the base cases.
  const verdicts = new Map<string, Verdict | null>();
  const calls: PairCall[] = [];
  const planOf = (id: string, arm: Arm): PlanWeek[] | null => results.get(id)?.weeks?.[arm] ?? null;
  const pairOrder = ([["A", "C"], ["A", "B"], ["B", "C"]] as const).filter(([x, y]) => !onlyPairs || onlyPairs.includes(`${x}${y}`));
  const outcomes = new Map<string, Record<string, { overall: Outcome; criteria: Record<Criterion, Outcome> }>>();
  if (stage !== "coach" && stage !== "arms") {
    for (const [x, y] of pairOrder) {
      for (const id of BASE_IDS.filter((entry) => prepared.has(entry))) {
        const [px, py] = [planOf(id, x), planOf(id, y)];
        if (!px || !py) continue;
        const [cx, cy] = commonWeeks(px, py);
        if (cx.length === 0 || sameWeeks(cx, cy)) continue;
        for (const order of [1, 2] as const) {
          const [first, second] = order === 1 ? [cx, cy] : [cy, cx];
          calls.push({ caseId: id, pair: `${x}${y}`, order, key: sha([first, second]).slice(0, 16), first, second });
        }
      }
    }
    const distinct = [...new Map(calls.map((call) => [`${call.caseId}/${call.key}`, call])).values()];
    const effortFile = join(OUT, `judge-config${suffix}.json`);
    let effort = existsSync(effortFile) ? readJson<{ effort: keyof typeof JUDGE_COST_BY_EFFORT }>(effortFile).effort : undefined;
    const missing = distinct.filter((call) => !existsSync(judgeFile(call.caseId, call.key)));
    if (!effort && forcedEffort && mode === "send") {
      effort = forcedEffort;
      writeJson(effortFile, { effort, forced: true, calls: distinct.length, spentUsd: spent(), at: new Date().toISOString() });
    }
    if (!effort && mode === "send") {
      // The effort is the highest the money left allows for every call still to be made, with a fifth to spare, and `low` when none does (the pairs then run in order until the money is spent);
      // fixed here, before any judge call, and kept.
      const allowance = (CAP_USD - spent() - RESERVE_USD) / Math.max(1, distinct.length);
      effort = (["xhigh", "high", "medium", "low"] as const).find((level) => JUDGE_COST_BY_EFFORT[level] * 1.2 <= allowance) ?? "low";
      writeJson(effortFile, { effort, allowance, calls: distinct.length, spentUsd: spent(), at: new Date().toISOString() });
      console.log(`judge: ${distinct.length} distinct calls, $${allowance.toFixed(3)} each; effort ${effort}`);
    }
    console.log(`judge: ${distinct.length} distinct calls for the pairs, ${missing.length} not yet made`);
    if (mode === "send" && effort) {
      const config: AzureConfig = {
        ...coachConfigFromEnv({ ...modelEnv, COACH_PLAN_DEPLOYMENT: JUDGE_DEPLOYMENT, COACH_PLAN_EFFORT: effort }, "plan"), maxOutputTokens: 12_000, timeoutMs: 300_000, maxRetries: 1,
      };
      let halted = false;
      await pool(missing, 3, async (call) => {
        if (halted) return;
        const entry = prepared.get(call.caseId)!;
        for (let attempt = 1; attempt <= 3; attempt++) {
          try {
            const payload = judgePayload(entry, call.first, call.second);
            const result = await gateway("judge", call.caseId, call.key, judgeFile(call.caseId, call.key), config, { system: JUDGE_SYSTEM, task: JUDGE_TASK, prepared: payload, day: entry.today }, true);
            console.log(`judge ${call.caseId} ${call.pair}/${call.order}: ${result?.inputTokens} in, ${result?.outputTokens} out, $${result?.costUsd.toFixed(2)}; spent $${spent().toFixed(2)}`);
            return;
          } catch (error) {
            if (error instanceof Stopped) { halted = true; console.log(`stopped: ${error.message}`); return; }
            const code = error instanceof CoachProviderError ? error.code : "error";
            console.log(`judge ${call.caseId} ${call.pair}/${call.order}: ${code}${error instanceof Error ? ` ${error.message}` : ""}`);
            if (!(code === "http" || code === "timeout") || attempt === 3) return;
          }
        }
      });
    }

    const read = (caseId: string, key: string): Verdict | null => {
      const file = judgeFile(caseId, key);
      if (!existsSync(file)) return null;
      const parsed = parseVerdict(readJson<Saved>(file).text);
      return "verdict" in parsed ? parsed.verdict : null;
    };
    for (const call of calls) verdicts.set(`${call.caseId}/${call.key}`, read(call.caseId, call.key));
    for (const [x, y] of pairOrder) {
      for (const id of BASE_IDS.filter((entry) => prepared.has(entry))) {
        const [px, py] = [planOf(id, x), planOf(id, y)];
        const slot = outcomes.get(id) ?? {};
        outcomes.set(id, slot);
        if (!px || !py) { slot[`${x}${y}`] = { overall: "missing", criteria: Object.fromEntries(CRITERIA.map((name) => [name, "missing" as Outcome])) as Record<Criterion, Outcome> }; continue; }
        const [cx, cy] = commonWeeks(px, py);
        if (cx.length === 0) { slot[`${x}${y}`] = { overall: "missing", criteria: Object.fromEntries(CRITERIA.map((name) => [name, "missing" as Outcome])) as Record<Criterion, Outcome> }; continue; }
        if (sameWeeks(cx, cy)) { slot[`${x}${y}`] = { overall: "identical", criteria: Object.fromEntries(CRITERIA.map((name) => [name, "identical" as Outcome])) as Record<Criterion, Outcome> }; continue; }
        const [k1, k2] = [sha([cx, cy]).slice(0, 16), sha([cy, cx]).slice(0, 16)];
        slot[`${x}${y}`] = resolvePair(verdicts.get(`${id}/${k1}`) ?? read(id, k1), verdicts.get(`${id}/${k2}`) ?? read(id, k2));
      }
    }
  }

  report(specs, prepared, results, outcomes, verdicts);
}

const coaches = new Map<string, CoachOutcome>();

/* ------------------------------------------------------------------ the report */

function report(specs: CaseSpec[], prepared: Map<string, Prepared>, results: Map<string, CaseResult>, outcomes: Map<string, Record<string, { overall: Outcome; criteria: Record<Criterion, Outcome> }>>, verdicts: Map<string, Verdict | null>): void {
  const lines: string[] = [];
  const out = (line = "") => { lines.push(line); console.log(line); };
  if (tag) out(`SENSITIVITY PASS "${tag}" (judge effort ${forcedEffort}, pairs ${onlyPairs?.join(", ") ?? "all"}): shown beside the primary, never used for the decision`);
  const all = [...results.values()];
  const base = all.filter((entry) => BASE_IDS.includes(entry.id) && entry.weeks);

  out("\n== cases and the coach's answer");
  for (const entry of all) {
    const status = entry.unusable ? `not usable: ${entry.unusable}` : `coach ${entry.coach?.status ?? "not asked"}${entry.coach?.code ? ` (${entry.coach.code})` : ""}`;
    out(`${entry.id.padEnd(16)} ${entry.kind.padEnd(10)} ${status}`);
  }
  const statusCount = (status: string) => all.filter((entry) => entry.coach?.status === status).length;
  out(`C left it (none): ${statusCount("none")}; proposed: ${statusCount("proposed")}; refused by the checks: ${statusCount("refused")}; failed: ${statusCount("failed")}; stopped: ${statusCount("stopped")}; not run: ${statusCount("not_run") + statusCount("budget")}`);

  out("\n== pairs on the base cases (first named wins / second named wins / equal / identical plans / inconsistent / missing)");
  const tallies: Record<string, PairTally> = {};
  for (const [x, y] of PAIRS.filter(([a, b]) => !onlyPairs || onlyPairs.includes(`${a}${b}`))) {
    const tally = emptyTally();
    for (const id of BASE_IDS) {
      const slot = outcomes.get(id)?.[`${x}${y}`];
      if (slot) tallyOutcome(tally, slot.overall);
    }
    tallies[`${x}${y}`] = tally;
    out(`${x} vs ${y}: ${x} ${tally.xWins}, ${y} ${tally.cWins}, equal ${tally.equal}, identical ${tally.identical}, inconsistent ${tally.inconsistent}, missing ${tally.missing}`);
  }
  out("per case overall (A-C / A-B / B-C):");
  for (const id of BASE_IDS) {
    const slot = outcomes.get(id);
    if (slot) out(`  ${id.padEnd(16)} ${["AC", "AB", "BC"].map((pair) => `${pair}:${slot[pair]?.overall ?? "-"}`).join("  ")}`);
  }
  out("by criterion, A vs C (A wins / C wins / equal / identical / inconsistent):");
  for (const name of CRITERIA) {
    const tally = emptyTally();
    for (const id of BASE_IDS) { const slot = outcomes.get(id)?.["AC"]; if (slot) tallyOutcome(tally, slot.criteria[name]); }
    out(`  ${name}: ${tally.xWins} / ${tally.cWins} / ${tally.equal} / ${tally.identical} / ${tally.inconsistent}`);
  }

  out("\n== code metrics, base cases where the coach answered (means; findings are fail+warn on the weeks ahead)");
  const complete = base.filter((entry) => entry.metrics?.C);
  out(`cases: ${complete.length}`);
  const column = (arm: Arm, get: (metrics: ArmMetrics) => number | null) => mean(complete.flatMap((entry) => { const value = entry.metrics?.[arm] ? get(entry.metrics[arm]!) : null; return value === null ? [] : [value]; }));
  for (const arm of ARMS) {
    out(`${arm}: churn vs B ${num(column(arm, (m) => m.churn?.total ?? (arm === "B" ? 0 : null)))} min (` +
      `${MODALITIES.map((key) => `${key} ${num(column(arm, (m) => m.churn?.byModality[key] ?? (arm === "B" ? 0 : null)))}`).join(", ")}); ` +
      `findings ${num(column(arm, (m) => m.findings.fail + m.findings.warn), 2)} (fail ${num(column(arm, (m) => m.findings.fail), 2)}); oscillations ${num(column(arm, (m) => m.oscillations), 2)} (without easy weeks ${num(column(arm, (m) => m.oscillationsPlain), 2)}); ` +
      `max rise ${pct(column(arm, (m) => m.maxRise))}; first week vs lived ${pct(column(arm, (m) => m.firstWeekRise))}`);
  }
  out("per base case (A / B / C): findings, oscillations, max rise, churn vs B");
  for (const entry of base) {
    const show = (arm: Arm) => { const m = entry.metrics?.[arm]; return m ? `${m.findings.fail}f${m.findings.warn}w o${m.oscillations} r${pct(m.maxRise)} c${m.churn?.total ?? 0}` : "-"; };
    out(`  ${entry.id.padEnd(16)} ${show("A").padEnd(24)} ${show("B").padEnd(24)} ${show("C")}`);
  }

  // The notWorse count of the rule: the coach's weeks no worse than the carry-forward on findings and on oscillations.
  const notWorse = { cases: complete.length, ok: complete.filter((entry) => {
    const [a, c] = [entry.metrics!.A!, entry.metrics!.C!];
    return c.findings.fail <= a.findings.fail && c.findings.fail + c.findings.warn <= a.findings.fail + a.findings.warn && c.oscillations <= a.oscillations;
  }).length };

  out("\n== variants");
  const irrelevant: { id: string; share: number | null }[] = [];
  for (const entry of all.filter((one) => one.kind === "irrelevant")) {
    const baseResult = results.get(entry.of!);
    if (!entry.weeks || !baseResult?.weeks) { out(`${entry.id}: no weeks`); continue; }
    const moved = (arm: Arm) => (entry.weeks![arm] && baseResult.weeks![arm] ? movedShare(entry.weeks![arm]!, baseResult.weeks![arm]!) : null);
    const [a, b, c] = [moved("A"), moved("B"), moved("C")];
    irrelevant.push({ id: entry.id, share: c ? c.share : null });
    out(`${entry.id} (against ${entry.of}): A moves ${a?.moved ?? "n/a"} min, B moves ${b?.moved ?? "n/a"} min, C moves ${c ? `${c.moved} of ${c.of} min (${pct(c.share, 1)})` : "n/a"}`);
  }
  for (const spec of specs.filter((one) => one.directionVs)) {
    const entry = results.get(spec.id);
    const baseResult = results.get(spec.directionVs!.base);
    if (!entry?.weeks || !baseResult?.weeks) { out(`${spec.id}: no weeks`); continue; }
    const parts = ARMS.map((arm) => {
      const [now, was] = [entry.weeks![arm], baseResult.weeks![arm]];
      if (!now || !was) return `${arm} n/a`;
      const check = directionCheck(spec.directionVs!.direction, now, was);
      return `${arm} ${check.pass ? "right way" : "WRONG WAY"} (${check.detail})${arm === "B" ? " [unchanged by construction]" : ""}`;
    });
    out(`${spec.id} vs ${spec.directionVs!.base} (${spec.directionVs!.direction.kind}): ${parts.join("; ")}`);
  }

  const decision = decide({ ac: tallies["AC"]!, notWorse, irrelevant });
  out("\n== the pre-registered decision");
  out(`C's share of decided A-vs-C judgments: ${pct(decision.winShare, 1)} (needs 66.7%); excluding identical plans ${pct(decision.winShareExcludingIdentical, 1)}; of wins and losses only ${pct(decision.winShareOfWinsAndLosses, 1)}`);
  out(`C no worse than A on findings and oscillations: ${notWorse.ok} of ${notWorse.cases} cases = ${pct(decision.notWorseShare, 1)} (needs 80%)`);
  out(`C moves less than 10% on every irrelevant variant: ${decision.noiseOk === null ? "not measured" : decision.noiseOk}`);
  out(`=> ${decision.replace ? "C replaces A as the default weeks-ahead producer" : "keep carry-forward (A) as the default; the coach changes weeks only through proposals"}`);

  const bias = positionBias([...verdicts.values()].filter((verdict): verdict is Verdict => verdict !== null));
  out(`\njudge answers by position, all calls: ${bias.calls} calls, Plan 1 ${bias.plan1}, Plan 2 ${bias.plan2}, equal ${bias.equal}`);
  const ledger = entries();
  out(`spend: $${sum(ledger.map((entry) => entry.costUsd)).toFixed(2)} of $${CAP_USD} (coach $${sum(ledger.filter((entry) => entry.kind === "coach").map((entry) => entry.costUsd)).toFixed(2)}, judge $${sum(ledger.filter((entry) => entry.kind === "judge").map((entry) => entry.costUsd)).toFixed(2)}; ${ledger.length} calls, ${ledger.filter((entry) => !entry.ok).length} failed)`);

  writeJson(join(OUT, `results-${mode}${suffix}.json`), { cases: all, tallies, decision, notWorse, irrelevant, bias, outcomes: Object.fromEntries(outcomes), prepared: [...prepared.keys()] });
  writeFileSync(join(OUT, `results-${mode}${suffix}.txt`), lines.join("\n") + "\n");
}

main().catch((error: unknown) => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
