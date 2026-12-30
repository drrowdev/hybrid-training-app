import { createHash, randomUUID } from "node:crypto";
import type { Rejection } from "../../../../coach/src/proposal-repair";
import {
  days, historyWeeks, matchWorkout, nextWeek, optionsForDay, planningBlocker, remainingConflict, reportSkip,
  sessionDate, type Evidence, type Journal, type Plan,
} from "../../../../coach/src/training";
import { addDaysToYmd } from "../dates";
import { comparisonRecord } from "./comparison-inputs";
import { prospectiveWeek, type snapshot } from "./head-coach-journal";
import { liveConsult, liveRecord } from "./head-coach-live";
import { adaptationMeters, adaptationProtocol as protocol, armMicros } from "./head-coach-trial";
import { runScheduleFromIntake } from "./intake";
import { providerFailureCode, type AzureConfig } from "./provider";

type Row = Record<string, unknown>;
type Source = Parameters<typeof comparisonRecord>[0];

function openDay(athlete: Evidence, state: Journal, day: typeof days[number]) {
  const date = sessionDate(state.week, day);
  return !athlete.bookings.some(b => b.date === date) && !athlete.goals.some(g => !g.targetOnly && g.date === date) &&
    optionsForDay(athlete, state, day).length > 0;
}

/** One repeated observation, not an estimate of capacity or a training prescription. */
function benchmarkFor(athlete: Evidence, fresh: Journal, intake: Row) {
  const since = addDaysToYmd(fresh.week, -7 * historyWeeks);
  const runs = runScheduleFromIntake(intake);
  for (const row of athlete.history.toReversed()) {
    const { date: sourceDate, sport, minutes, metres, effort } = row;
    if (sourceDate < since || sourceDate > athlete.asOf || (sport !== "run" && sport !== "bike") ||
      !minutes || row.mayBeSetSpan || !metres || Math.round(metres * 1.05) <= metres ||
      effort === undefined || effort < 0 || effort > 7) continue;
    for (const day of days) {
      if (!openDay(athlete, fresh, day) || (sport === "run" && runs.length && !runs.some(run => run.day === day))) continue;
      const date = sessionDate(fresh.week, day);
      const plan: Plan = {
        phases: [{ through: sessionDate(fresh.week, "Sun"), focus: "Hypothetical benchmark", rationale: "Repeat a recorded workload." }],
        block: "Hypothetical benchmark only", reassess: "Compare distance and effort over the same time.",
        sessions: [{ day, sport, minutes, title: "Benchmark", purpose: "Repeat the recorded workload under comparable conditions.",
          steps: [`${metres} m in ${minutes} min, expected effort ${effort}/10 as on ${sourceDate}.`] }],
      };
      if (!remainingConflict(athlete, fresh, plan)) return { plan, day, benchmark: { sourceDate, date, sport, minutes, metres, effort } };
    }
  }
}

export function adaptationInputs(current: ReturnType<typeof snapshot>, source: Source, original: Row, owner: string, identity: string[]) {
  const target = prospectiveWeek(current);
  const { asOf } = current.athlete;
  if (!target || target.blocker || asOf !== protocol.day || source.capturedAt.slice(0, 10) !== asOf || Date.now() >= protocol.until) return;
  const { fresh } = target;
  const matched = comparisonRecord(source, original, owner, current.athlete, fresh.delegated);
  if (!matched) return;
  const { intake, record: { athlete } } = matched;
  const selected = benchmarkFor(athlete, fresh, intake);
  if (!selected) return;
  const { plan, day, benchmark } = selected;
  const week = nextWeek(fresh);
  const next = { ...fresh, week };
  if (planningBlocker(athlete, next)) return;
  const open = days.filter(d => openDay(athlete, next, d));
  const remove = open.includes(day) ? day : open[0];
  if (!remove || open.length < 2) return;
  const { minutes, metres, effort } = benchmark;
  const scenarios = protocol.arms.map(name => ({
    name, actual: name === "missed" ? null : {
      minutes, metres: name === "better" ? Math.round(metres * 1.05) : metres, effort: name === "harder" ? effort + 3 : effort,
    },
    available: name === "reduced" ? fresh.available.filter(d => d !== remove) : fresh.available,
  }));
  const metadata = { week, benchmarkWeek: fresh.week, count: athlete.history.length, benchmark, scenarios,
    limitMicros: protocol.limitMicros, armMicros };
  const selector = createHash("sha256").update(JSON.stringify([
    protocol, current.scope, current.revision, current.version, original, source.tables, identity, fresh, plan, metadata,
  ])).digest("hex");
  return { metadata, selector, athlete, fresh, intake, plan, owner };
}

type Inputs = NonNullable<ReturnType<typeof adaptationInputs>>;
type Deps = Pick<Parameters<typeof liveConsult>[0], "env" | "deadline" | "identity" | "store" | "replies"> & { config: AzureConfig };

/** No simulation enters live storage. Only the ordinary cost ledger is available here. */
export async function evaluateAdaptation(input: Inputs, deps: Deps) {
  const { metadata, owner } = input;
  const { week, benchmark, scenarios } = metadata;
  const meters = adaptationMeters(deps.config, deps.identity);
  const arms = await Promise.all(scenarios.map(async scenario => {
    const { name, actual, available } = scenario;
    const meter = meters.get(name)!;
    const validation: Rejection[] = [];
    const receipt = () => ({ ...scenario, ...meter.summary(), validation });
    try {
      const { athlete, fresh, intake, plan } = structuredClone(input);
      const sessionId = randomUUID();
      plan.sessions[0]!.id = sessionId;
      fresh.accepted = plan;
      athlete.asOf = week;
      if (actual) athlete.history.push({ ...actual, date: benchmark.date, sport: benchmark.sport, refs: [sessionId] });
      const state = actual ? matchWorkout(athlete, fresh, sessionId, sessionId) : reportSkip(athlete, fresh, sessionId, "");
      const record = liveRecord(athlete, owner);
      const sourceDay = input.athlete.asOf;
      const clarification = `Real record through ${sourceDay}. The review date ${week}, the benchmark plan and its outcome on ${benchmark.date} are hypothetical. ` +
        "The simulation assumes comparable conditions to the reference session. Other work after the snapshot is unknown, including outcomes of bookings. " +
        "The selected days for the target week are hypothetical for that week only.";
      const result = await liveConsult({ ...deps, record, intake, trial: { meter, clarification, validation, adaptation: { sourceDay } } }, {
        revision: record.revision, state, action: "next", mode: "manual", question: `What should I do for the week starting ${week}?`, available,
      });
      if (meter.summary().upperMicros === null) return { ...receipt(), failure: "usage_unknown" };
      return result.reply ? { ...receipt(), reply: result.reply } : { ...receipt(), failure: "unavailable" };
    } catch (error) {
      const code = providerFailureCode(error);
      return { ...receipt(), failure: meter.summary().upperMicros === null ? "usage_unknown" : code,
        reason: meter.refusal() ?? code };
    }
  }));
  const successes = arms.filter(arm => "reply" in arm).length;
  return { ...metadata, status: successes === arms.length ? "complete" : successes ? "partial" : "failed",
    attempts: arms.reduce((sum, arm) => sum + arm.attempts, 0),
    upperMicros: arms.reduce<number | null>((sum, arm) =>
      sum === null || arm.upperMicros === null ? null : sum + arm.upperMicros, 0), arms };
}
