import type { AcceptedRoadmap, Revision } from "./accepted-roadmap";
import { DETAIL_WEEKS, planningWindow } from "./planning-horizon";
import { addDaysToYmd, daysBetweenYmd } from "../dates";
import { DAYS } from "./plan-eval";
import { revisionForWeek } from "./lived-vs-roadmap";
import { livedSoFar } from "./layout-lived";
import { decisionsFor, loggedSessions, phaseChecks, scheduledSessions, sessionCheck, type DecisionSession } from "./coach-decisions";
import type { FusedSource } from "./load-fusion";
import { longestSwimByWeek } from "./roadmap-candidate";
import { swimPlanWeek } from "./swim-plan";
import { metresPerMinuteOf } from "./swim-block";
import { recentSwimsFromExport, swimFromExport } from "./swim-facts";
import { estimateMinutes } from "./session-parts";
import { sharedSeedCatalog } from "./seed-catalog";
import { acceptedLayoutOf, type KeptLayout, type LayoutSession } from "./week-layout";
import type { WatchRule } from "./garmin-modality";

/** Recompute against the revision that governed each completed week.
 * Delivery is evidence of exposure, not evidence the intervention worked. */
export function decisionHistory(roadmap: AcceptedRoadmap, nextWeek: string, covered: string,
  layouts: readonly KeptLayout[], sessions: readonly FusedSource[], raw: Record<string, unknown>) {
  return Array.from({ length: DETAIL_WEEKS }, (_, i) => addDaysToYmd(nextWeek, -(DETAIL_WEEKS - i) * 7)).flatMap((weekStart) => {
    const revision = revisionForWeek(roadmap, weekStart);
    if (!revision) return [];
    const decisions = decisionsFor(revision.intents, weekStart);
    if (!decisions.length) return [];
    const end = addDaysToYmd(weekStart, 6);
    const layout = acceptedLayoutOf(layouts, weekStart)?.layout;
    const scheduled = layout && scheduledSessions(layout.days);
    const logged = end <= covered ? loggedSessions(livedSoFar(sessions, weekStart, addDaysToYmd(end, 1), raw)) : [];
    return decisions.map((decision) => {
      const { status, value } = sessionCheck(decision, weekStart, logged, "logged", sharedSeedCatalog());
      const planned = scheduled && sessionCheck(decision, weekStart, scheduled, "scheduled", sharedSeedCatalog());
      return { weekStart, decision, scheduled: planned ? { status: planned.status, value: planned.value } : null,
        logged: { status, value }, coverage: end <= covered ? "complete" : "incomplete" };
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

/** Compare the simulated budgets with actual commitments, not a presumed
 * number of sessions. These comparisons prompt review, never a hard cut. */
export function planningChecks(head: Revision, raw: Record<string, unknown>, today: string, rules: readonly WatchRule[],
  sessions: (weekStart: string) => LayoutSession[] = () => []) {
  const { weeks } = planningWindow(head.facts.start, head.skeleton.weeks);
  const targets = longestSwimByWeek(head.intents, head.skeleton.weeks, head.facts.swimming);
  const pace = metresPerMinuteOf(recentSwimsFromExport(raw, rules), swimFromExport(raw, rules)?.weeks ?? []);
  const external = new Set(head.facts.externalPrograms?.map((program) => program.modality));
  return weeks.map((week) => {
    const { weekStart, minutes, longRide } = week;
    const warnings: string[] = [];
    const swim = external.has("swim") ? null : targets.get(weekStart);
    const pool = swimPlanWeek(raw, weekStart, today)?.sessions ?? [];
    const issued = pool.flatMap((session) => session.metres ? [session.metres] : []);
    if (swim && pace && Math.ceil(swim / pace) > minutes.swim) {
      warnings.push(`At your recent pool pace, ${swim} m would take about ${Math.ceil(swim / pace)} min including rests; the week allows ${minutes.swim} min.`);
    }
    if (swim && weekStart >= today && issued.length && Math.max(...issued) < swim) {
      warnings.push(`Your longest scheduled swim is ${Math.max(...issued)} m, below the ${swim} m workout goal.`);
    }
    const layout = sessions(weekStart);
    const strength = layout.filter((entry) => entry.modality === "strength");
    const lifting = strength.reduce((sum, entry) => sum + Math.max(entry.minutes,
      entry.parts?.length ? estimateMinutes(entry.parts, sharedSeedCatalog()) : 0), 0);
    if (!external.has("strength") && lifting > minutes.strength) {
      warnings.push(`Your accepted strength sessions need about ${lifting} min including rests; the week allows ${minutes.strength} min.`);
    }
    const rides = layout.filter((entry) => entry.modality === "bike").map((entry) => entry.minutes);
    const support = longRide ? minutes.bike - longRide : null;
    const supportingRides = rides.length ? rides.reduce((sum, value) => sum + value, 0) - Math.max(...rides) : 0;
    if (!external.has("bike") && support !== null && supportingRides > support) {
      warnings.push(`The long ride leaves ${support} min for other rides; your other scheduled rides total ${supportingRides} min.`);
    }
    const checks = phaseChecks(head, week, swim ?? null);
    return { weekStart, warnings, ...(checks.length ? { commitments: checks } : {}), scheduledSwimsMetres: issued, strengthSessions: strength.length || null,
      minutesBeyondLongRide: support, acceptedRideCount: rides.length || null };
  });
}
