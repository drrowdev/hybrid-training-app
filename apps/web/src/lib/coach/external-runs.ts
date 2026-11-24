import type { StatedRun } from "./intake";
import type { SpecialistBrief } from "./outbound";
import type { CoachPlan } from "./plan-eval";
import type { RunnerProfile } from "./run-profile";

/**
 * What the head coach is told when another coach, such as a running app, programs the athlete's runs: the
 * days they usually run, how long, and how much they have been running. Watch data only, so it goes with Garmin consent.
 */
/** The athlete's own statement of their run days beats the days the watch history suggests. */
export function withStatedRunDays(profile: RunnerProfile, days: RunnerProfile["usualRunDays"] | undefined): RunnerProfile {
  return days && days.length > 0 ? { ...profile, usualRunDays: days } : profile;
}

/** The minutes a run on a day takes: what the athlete's runs on that weekday usually take, else their usual run. */
export function runMinutesOn(profile: Pick<RunnerProfile, "typicalRunMinutes" | "typicalMinutesByDay">, day: RunnerProfile["usualRunDays"][number]): number {
  return Math.max(0, profile.typicalMinutesByDay[day] ?? profile.typicalRunMinutes ?? 0);
}

/** Minutes of running in a week the other coach sets: the days the athlete runs, each as long as the runs on that day usually are. */
export function externalRunMinutes(profile: Pick<RunnerProfile, "usualRunDays" | "typicalRunMinutes" | "typicalMinutesByDay">): number {
  return profile.usualRunDays.reduce((sum, day) => sum + runMinutesOn(profile, day), 0);
}

/** `stated` is what the athlete says each run day is (and `programmedBy` who sets them): the days and kinds the head coach reserves, not watch data, so they go without Garmin consent. */
export function externalRunsBrief(profile: RunnerProfile, stated: readonly StatedRun[] = [], programmedBy?: string): SpecialistBrief {
  return {
    kind: "external-runs",
    ...(stated.length > 0 || programmedBy ? { training: { ...(stated.length > 0 ? { runs: stated.map((run) => ({ day: run.day, ...(run.kind ? { kind: run.kind } : {}) })) } : {}), ...(programmedBy ? { programmedBy } : {}) } } : {}),
    garmin: {
      asOf: profile.asOf, usualRunDays: profile.usualRunDays, typicalRunMinutes: profile.typicalRunMinutes, typicalMinutesByDay: profile.typicalMinutesByDay,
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