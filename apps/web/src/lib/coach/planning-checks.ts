import type { AcceptedRoadmap, Revision } from "./accepted-roadmap";
import { detailPhases, DETAIL_WEEKS, planningWindow } from "./planning-horizon";
import { addDaysToYmd, daysBetweenYmd, mondayOfYmd } from "../dates";
import { DAYS } from "./plan-eval";
import { revisionForWeek } from "./lived-vs-roadmap";
import { unavailableOn, unavailableShare } from "./limits";
import { activeEvents } from "./practice";
import { eventLegs } from "./events";
import { loggedSessionOf } from "./layout-lived";
import type { DoneCardio } from "./done-before";
import { decisionsFor, decisionSessions, discretionarySports, loggedSession, phaseChecks, redundantMinutes, scheduledSessions, sessionCheck, strengthDetailDue, type Commitment, type DecisionEvidence, type DecisionSession } from "./coach-decisions";
import { marksFromExport, statedEffort } from "./effort-ratings";
import type { StoredEffort } from "./reply-store";
import { fusedSessionsWithSources, type FusedSource } from "./load-fusion";
import { longestSwimByWeek } from "./roadmap-candidate";
import { swimPlanWeek } from "./swim-plan";
import { metresPerMinuteOf, poolMinutes } from "./swim-block";
import { materialWeekGap } from "./week-read";
import { recentSwimsFromExport, swimFromExport } from "./swim-facts";
import { estimateMinutes, exceedsDurationEstimate, type CatalogMovement } from "./session-parts";
import { sharedSeedCatalog } from "./seed-catalog";
import { catalogFor } from "./movement-review";
import { completedWork, scheduledStrength, strengthComparison } from "./strength-work";
import { acceptedLayoutOf, type KeptLayout, type LayoutSession } from "./week-layout";
import type { WatchRule } from "./garmin-modality";

type Completed = DecisionSession & { date: string; cardio?: DoneCardio; effort?: DecisionEvidence };

function responseFor(decision: Commitment, logged: Completed[]) {
  const mine = decisionSessions(decision, logged);
  const longest = decision.metric === "supportMinutes" ? mine.toSorted((a, b) => b.minutes - a.minutes)[0] : undefined;
  return mine.flatMap<DecisionEvidence>((session) => {
    const { date, metres, cardio, exercises, effort } = session;
    if (session === longest || (decision.slug && !exercises?.some((exercise) => exercise.slug === decision.slug))) return [];
    const evidence: DecisionEvidence[] = effort ? [effort] : [];
    if (metres && cardio?.seconds) evidence.push({ date, basis: "measured", distanceM: metres, seconds: cardio.seconds, timeBasis: cardio.timeBasis });
    for (const { slug, sets } of exercises ?? []) {
      if (decision.slug && decision.slug !== slug) continue;
      for (const { reps, kg, n, metres, seconds } of sets) {
        if (reps || metres || seconds || kg) evidence.push({ date, basis: "measured", lift: slug, reps, kg, metres, seconds, n });
      }
    }
    // Citations can be selected in any order. The reference is local to
    // this week's evidence, not a database id or an assumed start order.
    if (!mine.some((other) => other !== session && other.date === date)) return evidence;
    const sessionRef = `s${logged.indexOf(session)}`;
    return evidence.map((item) => ({ ...item, sessionRef }));
  });
}

/** Recompute against the revision that governed each completed week.
 * Delivery is evidence of exposure, not evidence the intervention worked. */
export function decisionHistory(roadmap: AcceptedRoadmap, nextWeek: string, covered: string,
  layouts: readonly KeptLayout[], sessions: readonly FusedSource[], raw: Record<string, unknown>, marks: readonly StoredEffort[] = marksFromExport(raw)) {
  const latest = marks.toSorted((a, b) => b.recordedAt.localeCompare(a.recordedAt));
  const catalog = catalogFor(raw);
  return Array.from({ length: DETAIL_WEEKS }, (_, i) => addDaysToYmd(nextWeek, -(DETAIL_WEEKS - i) * 7)).flatMap((weekStart) => {
    const revision = revisionForWeek(roadmap, weekStart);
    if (!revision) return [];
    const decisions = decisionsFor(revision.intents, weekStart);
    if (!decisions.length) return [];
    const end = addDaysToYmd(weekStart, 6);
    const layout = acceptedLayoutOf(layouts, weekStart)?.layout;
    const scheduled = layout && scheduledSessions(layout.days);
    const logged = end <= covered ? sessions.flatMap<Completed>((source) => {
      if (source.day < weekStart || source.day > end) return [];
      const done = loggedSessionOf(source, raw, true);
      if (!done) return [];
      const day = DAYS[daysBetweenYmd(weekStart, source.day)]!;
      return [{ ...loggedSession(day, done), date: source.day,
        cardio: done.detail?.cardio, effort: statedEffort(source, latest) }];
    }) : [];
    return decisions.map((decision) => {
      const { status, value } = sessionCheck(decision, weekStart, logged, "logged", catalog);
      const matchedWithoutRest = status === "unknown" && decision.restSeconds !== undefined && !decision.then
        ? sessionCheck({ ...decision, restSeconds: undefined }, weekStart, logged, "logged").value : null;
      const planned = scheduled && sessionCheck(decision, weekStart, scheduled, "scheduled", catalog);
      const exposure = decisionSessions(decision, logged);
      const absent = decision.day
        ? unavailableOn(revision.unavailable, decision.modality, addDaysToYmd(weekStart, DAYS.indexOf(decision.day)))
        : unavailableShare(revision.unavailable, decision.modality, weekStart) === 1;
      const delivery = end > covered ? "coverage unknown" : exposure.length ? "logged" : absent ? "stated absence" : "none logged";
      return { weekStart, decision, delivery, ...(redundantMinutes(decision, decisions) ? { includedInWeeklyMinimum: true } : {}),
        ...(decision.modality === "strength" && strengthDetailDue(decisions)
        ? { strengthSessions: { scheduled: scheduled?.filter((s) => s.modality === "strength").length ?? null,
          logged: end <= covered ? logged.filter((s) => s.modality === "strength").length : null } } : {}),
        scheduled: planned ? { status: planned.status, value: planned.value } : null,
        logged: { status, value, ...(matchedWithoutRest !== null && { matchedWithoutRest }) },
        evidence: responseFor(decision, logged), coverage: end <= covered ? "complete" : "incomplete" };
    });
  });
}

export function scheduledChecks(head: Revision, today: string,
  weeks: readonly { weekStart: string; acceptedLayout: { days: { date: string; sessions: LayoutSession[] }[] } | null;
    upcomingSwims: { day: DecisionSession["day"]; metres?: number; minutes: number }[] }[]) {
  return weeks.flatMap(({ weekStart, acceptedLayout, upcomingSwims }) => {
    if (weekStart < today) return [];
    const scheduled: DecisionSession[] = (acceptedLayout?.days ?? []).flatMap(({ date, sessions }) =>
      sessions.map((session) => ({ ...session, day: DAYS[daysBetweenYmd(weekStart, date)]! })));
    scheduled.push(...upcomingSwims.map((swim) => ({ ...swim, modality: "swim" as const })));
    return decisionsFor(head.intents, weekStart).flatMap((decision) =>
      (acceptedLayout || (decision.modality === "swim" && upcomingSwims.length)) && !head.facts.externalPrograms?.some((p) => p.modality === decision.modality)
        ? [sessionCheck(decision, weekStart, scheduled, "scheduled", sharedSeedCatalog())] : []);
  });
}

/** A surplus in one workout cannot pay for the rests in another. */
export function strengthFit(sessions: readonly LayoutSession[], catalog: readonly CatalogMovement[]) {
  const workouts = sessions.filter((session) => session.modality === "strength").map(({ minutes, parts }) => ({
    minutes, estimate: parts?.length ? estimateMinutes(parts, catalog) : null,
  }));
  const required = workouts.reduce((sum, item) => sum + Math.max(item.minutes, item.estimate ?? 0), 0);
  const overruns = workouts.filter((item) => item.estimate !== null && item.estimate > item.minutes);
  const status = overruns.length ? "short" :
    !workouts.length || workouts.some((item) => item.estimate === null) ? "unknown" : "estimated_fit";
  const excess = Math.max(0, ...overruns.map(({ minutes, estimate }) => estimate! - minutes));
  const repair = overruns.some(({ minutes, estimate }) => exceedsDurationEstimate(estimate!, minutes));
  return { workouts, required, overruns, status, excess, repair } as const;
}

/** Compare the simulated budgets with actual commitments, not a presumed
 * number of sessions. These comparisons prompt review, never a hard cut. */
export function planningChecks(head: Revision, raw: Record<string, unknown>, today: string, rules: readonly WatchRule[],
  sessions: (weekStart: string) => LayoutSession[] = () => [], replacingSwims?: ReadonlySet<string>) {
  const { weeks } = planningWindow(head.facts.start, head.skeleton.weeks);
  const catalog = catalogFor(raw);
  const near = { ...head, intents: detailPhases(head.intents, head.facts.start) };
  const targets = longestSwimByWeek(head.intents, head.skeleton.weeks, head.facts.swimming);
  const pace = metresPerMinuteOf(recentSwimsFromExport(raw, rules), swimFromExport(raw, rules)?.weeks ?? []);
  const external = new Set(head.facts.externalPrograms?.map((program) => program.modality));
  const past = [1, 2, 3, 4].map((i) => addDaysToYmd(mondayOfYmd(today), -7 * i));
  let recent: ReturnType<typeof completedWork> | undefined;
  return weeks.map((week) => {
    const { weekStart, minutes, longRide } = week;
    const warnings: string[] = [];
    const swim = external.has("swim") ? null : targets.get(weekStart);
    const pool = swimPlanWeek(raw, weekStart, today)?.sessions ?? [];
    const issued = pool.flatMap((session) => session.metres ? [session.metres] : []);
    const elapsed = swim && poolMinutes(swim, pace);
    if (elapsed && elapsed > minutes.swim && materialWeekGap(elapsed, minutes.swim)) {
      warnings.push(`At your recent pool pace, ${swim} m would take about ${elapsed} min including rests. The plan estimates ${minutes.swim} min.`);
    }
    if (swim && weekStart >= today && !replacingSwims?.has(weekStart) && issued.length && Math.max(...issued) < swim) {
      warnings.push(`Your longest scheduled swim is ${Math.max(...issued)} m, below the ${swim} m workout goal.`);
    }
    const layout = sessions(weekStart);
    const strength = !external.has("strength") && layout.length ? scheduledStrength(layout) : null;
    if (strength && !recent) recent = completedWork(raw, fusedSessionsWithSources(raw, rules), past);
    const lifting = strengthFit(layout, catalog);
    if (!external.has("strength")) {
      if (lifting.required > minutes.strength && materialWeekGap(lifting.required, minutes.strength) && lifting.status !== "short") {
        warnings.push(`Your accepted strength sessions total ${lifting.required} min. The plan estimates ${minutes.strength} min.`);
      } else {
        for (const { minutes: slot, estimate } of lifting.overruns) {
          warnings.push(`The exercises and rests in a ${slot} min strength session take about ${estimate} min. The extra weekly time needs to go to that session.`);
        }
      }
    }
    const rides = layout.filter((entry) => entry.modality === "bike").map((entry) => entry.minutes);
    const support = longRide ? minutes.bike - longRide : null;
    const supportingRides = rides.length ? rides.reduce((sum, value) => sum + value, 0) - Math.max(...rides) : 0;
    if (!external.has("bike") && support !== null && supportingRides > support) {
      warnings.push(`The long ride leaves ${support} min for other rides; your other scheduled rides total ${supportingRides} min.`);
    }
    const checks = phaseChecks(near, week, swim ?? null);
    const due = decisionsFor(near.intents, weekStart);
    const optional = discretionarySports(due);
    const paused = due.filter((item) => item.metric === "pause").map((item) => item.modality);
    const optionalPriorities = [...new Set([...optional, ...paused])].flatMap((modality) => {
      if (external.has(modality) || head.skeleton.weeks.some((row) => row.weekStart === weekStart && row.race) || !["return", "build"].includes(week.kind) ||
        unavailableShare(head.unavailable, modality, weekStart) === 1) return [];
      const focus = head.facts.focusUntil?.[modality];
      const stance = !focus || focus >= weekStart ? head.facts.focus?.[modality] : undefined;
      if (stance === "pause" || stance === "maintain") return [];
      const objectives = activeEvents(head.facts.events, weekStart).filter((event) => eventLegs(event).includes(modality));
      if (!objectives.length && stance !== "build") return [];
      return [{ modality, mode: optional.has(modality) ? "optional" : "paused", allocatedMinutes: minutes[modality], events: objectives.map((event) => event.date) }];
    });
    return { weekStart, warnings, ...(optionalPriorities.length ? { optionalPriorities } : {}),
      ...(checks.length ? { commitments: checks } : {}), scheduledSwimsMetres: issued, strengthSessions: lifting.workouts.length || null,
      ...(strength && recent ? { scheduledStrength: strength, versusRecent: strengthComparison(recent, strength, catalog) } : {}),
      ...(!external.has("strength") && minutes.strength ? { strengthFit: { status: lifting.status, workouts: lifting.workouts } } : {}),
      minutesBeyondLongRide: support, acceptedRideCount: rides.length || null };
  });
}
