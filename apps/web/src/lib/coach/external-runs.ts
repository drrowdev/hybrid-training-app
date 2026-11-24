import type { SpecialistBrief } from "./outbound";
import type { CoachPlan } from "./plan-eval";
import type { RunnerProfile } from "./run-profile";

/**
 * What the head coach is told when another coach, such as the Runna app, programs the athlete's runs: the
 * days they usually run, how long, and how much they have been running. Watch data only, so it goes with Garmin consent.
 */
/** The athlete's own statement of their run days beats the days the watch history suggests. */
export function withStatedRunDays(profile: RunnerProfile, days: RunnerProfile["usualRunDays"] | undefined): RunnerProfile {
  return days && days.length > 0 ? { ...profile, usualRunDays: days } : profile;
}

/** Minutes of running in a week the other coach sets: the days the athlete runs, each as long as their usual run. */
export function externalRunMinutes(profile: Pick<RunnerProfile, "usualRunDays" | "typicalRunMinutes">): number {
  return profile.usualRunDays.length * Math.max(0, profile.typicalRunMinutes ?? 0);
}

export function externalRunsBrief(profile: RunnerProfile): SpecialistBrief {
  return {
    kind: "external-runs",
    garmin: {
      asOf: profile.asOf, usualRunDays: profile.usualRunDays, typicalRunMinutes: profile.typicalRunMinutes,
      recentWeeklyMinutes: profile.recentWeeklyMinutes, peakWeeklyMinutes: profile.peakWeeklyMinutes, longestRun: profile.longestRun,
      daysSinceLastRun: profile.daysSinceLastRun, weeklyRunMinutes: profile.weeks.map((week) => ({ weekStart: week.weekStart, runs: week.runs, minutes: week.minutes })),
    },
  };
}

export type ExternalRunFinding = { level: "fail" | "warn"; code: string; where: string; detail: string };

/** A plan whose runs belong to another coach: every run is a reserved slot with no parts, on a day the athlete usually runs. */
export function checkExternalRuns(plan: CoachPlan, profile: Pick<RunnerProfile, "usualRunDays">, weekStarts?: readonly string[]): ExternalRunFinding[] {
  const findings: ExternalRunFinding[] = [];
  for (const week of plan.detailedWeeks.filter((entry) => !weekStarts || weekStarts.includes(entry.weekStart))) {
    for (const [day, sessions] of Object.entries(week.days)) {
      (sessions ?? []).forEach((session, index) => {
        if (session.modality !== "run" || session.race) return;
        const where = `${week.weekStart} ${day} #${index}`;
        if (!session.external) findings.push({ level: "fail", code: "external_run_unmarked", where, detail: "A run that another coach programs is marked external: true." });
        if ((session.parts?.length ?? 0) > 0) findings.push({ level: "fail", code: "external_run_written", where, detail: "A run was prescribed; the athlete's runs are programmed elsewhere." });
        if (profile.usualRunDays.length > 0 && !(profile.usualRunDays as readonly string[]).includes(day)) findings.push({ level: "warn", code: "external_run_day", where, detail: `${day} is not a day the athlete usually runs (${profile.usualRunDays.join(", ")}).` });
      });
    }
  }
  return findings;
}