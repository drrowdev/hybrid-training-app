import { createHash } from "node:crypto";
import { isDeepStrictEqual as same } from "node:util";
import { booked, days, planningBlocker, relevantGoals, start, weekOf, type Evidence } from "../../../../coach/src/training";
import { addDaysToYmd } from "../dates";
import { startFromCandidateOrBaseline } from "./accepted-roadmap";
import { athleteSkeleton, roadmapFactsOf } from "./athlete-skeleton";
import { isOngoingGoal, relevantFrom } from "./events";
import { prospectiveWeek, type snapshot } from "./head-coach-journal";
import { liveRecord } from "./head-coach-live";
import { recordOf } from "./head-coach-projection";
import type { readHeadCoachRecord } from "./head-coach-record";
import { historicalProtocol, revisionProtocol } from "./head-coach-trial";
import { isExternallyProgrammed, runScheduleFromIntake, watchRulesFromIntake } from "./intake";
import { fusedSessionsWithSources } from "./load-fusion";
import { recentFacts } from "./plan-guidelines";
import { canonical } from "./reply";
import { activeSwimsFit, swimPlanWeek } from "./swim-plan";
import { applyTell } from "./tell";
import { layoutGoals } from "./week-layout";

type Row = Record<string, unknown>;
type Source = Awaited<ReturnType<typeof readHeadCoachRecord>>["source"];

/** Independently reproducible from the narrow reader on a frozen capture, without a journal or identity. */
export function historicalFingerprint({ capturedAt, tables }: Pick<Source, "capturedAt" | "tables">, intake: Row) {
  // Movements are collected from joins and lookup batches. Keep the reader's explicit order for work and sets.
  const movements = tables.movements.map(canonical).sort();
  const swim_workouts = tables.swim_workouts.map(row => {
    const booking = { ...row };
    delete booking.revision;
    return booking;
  });
  return createHash("sha256").update(canonical([capturedAt, intake, { ...tables, movements, swim_workouts }])).digest("hex");
}

/** Only dates, counts and flags enter the shared instructions. Keep both native histories intact. */
function commonTime(raw: Row, intake: Row, athlete: Evidence, week: string) {
  const { asOf, history } = athlete;
  const sources = fusedSessionsWithSources(raw, watchRulesFromIntake(intake));
  const rows = sources.map(s => `${s.day}:${s.modality}:${Math.round(s.minutes) || null}`).sort();
  if (!same(rows, history.map(s => `${s.date}:${s.sport}:${s.minutes}`).sort())) return;
  const facts = recentFacts(sources, week, asOf);
  if (!facts) return;
  const recent = facts.weeklyMinutes.map((training, i, weeks) => {
    const start = addDaysToYmd(week, (i - weeks.length) * 7);
    const end = addDaysToYmd(start, 6);
    const logged = history.filter(s => s.date >= start && s.date <= end);
    const minutes = (sport: string) => logged.reduce((sum, s) => sum + (s.sport === sport ? s.minutes ?? 0 : 0), 0);
    return { week: start, training, walk: minutes("walk"), other: minutes("other"),
      untimed: logged.filter(s => s.minutes === null).length, estimated: logged.some(s => s.mayBeSetSpan), partial: end >= asOf };
  });
  return "For progression use training minutes rounded once per week. Session minutes are rounded separately. Walk and other are separate logged time. " +
    "These totals overlap the session details. Incomplete or estimated times cannot support precise changes. Include commitments in the weekly limit.\n" +
    JSON.stringify({ asOf, week, recent });
}

/** DC-K4: a delegated run is the only ownership change supported by these comparisons. */
export function comparisonRecord(source: Source, original: Row, owner: string, evidence: Evidence, delegated: string[]) {
  const external = isExternallyProgrammed(original, "run");
  if (!same(delegated, external ? ["run"] : [])) return;
  const intake = external ? applyTell(original, { kind: "clear-external-program", modality: "run" }, evidence.asOf) : structuredClone(original);
  if (!same(runScheduleFromIntake(intake), runScheduleFromIntake(original))) return;
  const record = liveRecord(source.project(intake), owner);
  if (!same(record.athlete, { ...evidence, external: [] })) return;
  return { record, intake };
}

export async function comparisonInputs(current: ReturnType<typeof snapshot>, source: Source, original: Row, owner: string, identity: string[],
  mode?: "revision" | (() => ReturnType<typeof readHeadCoachRecord>)) {
  const target = prospectiveWeek(current);
  if (!target || target.blocker) return;
  if (mode === "revision" && target.fresh.week !== revisionProtocol.week) return;
  const historical = typeof mode === "function" ? await mode() : undefined;
  const evidence = historical ? liveRecord(historical.athlete, owner).athlete : current.athlete;
  const { asOf } = evidence;
  const fresh = historical ? { ...start(evidence), available: target.fresh.available, delegated: target.fresh.delegated,
    reminders: target.fresh.reminders } : target.fresh;
  const { week, available, delegated, reminders } = fresh;
  if (!days.every(day => available.includes(day)) || reminders.length) return;
  if (historical && (week !== weekOf(current.athlete.asOf) || asOf.slice(0, 7) !== current.athlete.asOf.slice(0, 7) ||
    asOf.slice(0, 7) !== source.capturedAt.slice(0, 7) || planningBlocker(evidence, fresh))) return;
  const inputs = historical?.source ?? source;
  const matched = comparisonRecord(inputs, original, owner, evidence, delegated);
  if (!matched) return;
  const { record, intake } = matched;
  const { athlete } = record;
  if (planningBlocker(athlete, fresh)) return;

  const { tables, capturedAt } = inputs;
  const raw = recordOf({ ...tables.profiles[0], display_name: identity[0] }, tables, capturedAt);
  const clarification = commonTime(raw, intake, athlete, week);
  if (!clarification || !activeSwimsFit(raw, week, asOf)) return;
  let built: ReturnType<typeof athleteSkeleton>;
  try {
    built = athleteSkeleton(raw, intake, { asOf, start: week, externalRuns: false });
  } catch (error) {
    if (error instanceof Error && /some recent training|no reported event|needs a race/.test(error.message)) return;
    throw error;
  }
  const { availability, unavailable, sessionLimits } = built;
  if (built.ended || built.externalPrograms.length || built.avoid.length || !built.coachRunning ||
    !availability.stated || availability.weeklyMinutes !== athlete.weeklyLimit ||
    !same(unavailable, athlete.absences) || !same(sessionLimits, athlete.limits) || !same(built.held, athlete.fixedMinutes ?? {})) return;
  const swims = swimPlanWeek(raw, week, asOf, intake, { unavailable, sessionLimits })?.sessions ?? [];
  const visit = (s: { date: string; minutes: number | null }) => `${s.date}:${s.minutes}`;
  if (swims.some(s => s.retainedSwim || !s.minutes) || !same(swims.map(visit).sort(), booked(athlete, week).map(visit).sort())) return;

  // Audit the same horizon as the redraw, without removing earlier races from the athlete's history.
  const facts = roadmapFactsOf({ ...built, events: built.events.filter(event => relevantFrom(event, week)) });
  const { ongoing, dated } = layoutGoals(facts.events, week);
  const key = (date: string | undefined, sport: string, ongoing: boolean) => `${date}:${sport === "ride" ? "bike" : sport}:${ongoing}`;
  const goals = relevantGoals(athlete.goals, week);
  if (!same([...ongoing, ...dated].map(e => key(e.date, e.kind, isOngoingGoal(e))).sort(),
    goals.map(g => key(g.date ?? g.blockThrough, g.sport, !g.date)).sort())) return;
  const context = { at: asOf, facts, baseline: built.skeleton, unavailable, statedWeeklyMinutes: availability.weeklyMinutes };
  const baseline = startFromCandidateOrBaseline(undefined, context);
  // Bind even legacy-only inputs, but never the wall clock at which this read happened.
  const fingerprint = historical && historicalFingerprint(inputs, original);
  const selector = createHash("sha256").update(JSON.stringify(mode === "revision" ? [
    revisionProtocol, current.scope, current.revision, current.version, week, original, tables, record.revision, fresh, identity,
  ] : historical ? [
    historicalProtocol, current.scope, current.revision, current.version, week, capturedAt, fingerprint,
    record.revision, fresh, identity,
  ] : [
    "comparison", current.scope, current.revision, current.version, week, original, tables,
  ])).digest("hex");
  const protocol = mode === "revision" ? "revision" as const : historical ? "historical" as const : undefined;
  return { week, selector, protocol, fingerprint, fresh, record, intake, raw, context, baseline, clarification };
}
