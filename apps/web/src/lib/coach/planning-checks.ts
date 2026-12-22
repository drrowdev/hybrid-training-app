import type { Revision } from "./accepted-roadmap";
import { planningWindow } from "./planning-horizon";
import { longestSwimByWeek } from "./roadmap-candidate";
import { swimPlanWeek } from "./swim-plan";
import { metresPerMinuteOf } from "./swim-block";
import { recentSwimsFromExport, swimFromExport } from "./swim-facts";
import { estimateMinutes } from "./session-parts";
import { sharedSeedCatalog } from "./seed-catalog";
import type { LayoutSession } from "./week-layout";
import type { WatchRule } from "./garmin-modality";

/** Compare the simulated budgets with actual commitments, not a presumed
 * number of sessions. These comparisons prompt review, never a hard cut. */
export function planningChecks(head: Revision, raw: Record<string, unknown>, today: string, rules: readonly WatchRule[],
  sessions: (weekStart: string) => LayoutSession[] = () => []) {
  const { weeks } = planningWindow(head.facts.start, head.skeleton.weeks);
  const targets = longestSwimByWeek(head.intents, head.skeleton.weeks, head.facts.swimming);
  const pace = metresPerMinuteOf(recentSwimsFromExport(raw, rules), swimFromExport(raw, rules)?.weeks ?? []);
  const external = new Set(head.facts.externalPrograms?.map((program) => program.modality));
  return weeks.map(({ weekStart, minutes, longRide }) => {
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
    return { weekStart, warnings, scheduledSwimsMetres: issued, strengthSessions: strength.length || null,
      minutesBeyondLongRide: support, acceptedRideCount: rides.length || null };
  });
}
