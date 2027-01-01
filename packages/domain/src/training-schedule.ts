import { daysBetweenISO } from "./swimming";

export interface TrainingCommitment {
  id: string;
  source: "primary" | "swim" | "session";
  programId: string | null;
  date: string;
  title: string;
  state: "scheduled" | "started" | "completed" | "rest" | "paused";
}

/** A stated weekly commitment covers work in that sport, not time in addition to the same work. */
export function weeklySportMinutes(accounted: number, external?: number | null, fixed?: number) {
  return Math.max(accounted, external ?? 0, fixed ?? 0);
}

type SessionLimit = {
  modality: string; maxMinutes: number; days?: readonly string[] | undefined;
  from?: string | undefined; until?: string | undefined;
};

/** Without a specific date only standing limits apply. */
export function sessionLimitOn(limits: readonly SessionLimit[], sport: string, day: string, date?: string) {
  const applying = limits.filter(limit => limit.modality === sport && (!limit.days || limit.days.includes(day))
    && (!limit.from || (date !== undefined && date >= limit.from))
    && (!limit.until || (date !== undefined && date <= limit.until)));
  return applying.length ? Math.min(...applying.map(limit => limit.maxMinutes)) : null;
}

/** Only the coach's stated steps, not a rate limit. After the start this is
 * optimistic: at most one easier week could have elapsed per calendar week.
 * A week that can't be trained isn't evidence of an easier week; the margin
 * if it served as one is reported apart. */
export function progressionMargin(terms: { maxStepMinutes: number; easierWeeks: number },
  from: number, to: number, caps: readonly (number | null)[], elapsed = 0, blocked = 0) {
  const weeks = caps.length;
  const { maxStepMinutes, easierWeeks } = terms;
  const increases = Math.ceil(Math.max(0, to - from) / maxStepMinutes);
 const stillNeeded = Math.max(0, easierWeeks - elapsed);
  const spareWeeks = weeks - increases - stillNeeded;
 const reachableMinutes = Math.min(to, longestReachable(maxStepMinutes, from, caps, stillNeeded));
 const overlap = Math.min(blocked, stillNeeded);
  return { maxStepMinutes, increases, easierWeeks, spareWeeks,
   ...(reachableMinutes < to && { reachableMinutes, ...(spareWeeks >= 0 && { limitedToMinutes: reachableMinutes }) }),
   ...(elapsed > 0 && { elapsed, minimumEasierWeeksLeft: stillNeeded }),
   ...(overlap > 0 && { spareWeeksIfBlockedWeeksWereEasier: spareWeeks + overlap }),
    ...(weeks > 0 && { spareIfOneLost: spareWeeks - 1 }) };
}

/** The highest length the steps and caps allow, over every choice of which weeks to hold as easier. */
function longestReachable(step: number, from: number, caps: readonly (number | null)[], easier: number) {
 // best[n] is the highest length after the weeks so far with n of them held.
 let best = [from];
 for (const cap of caps) {
   best = Array.from({ length: Math.min(easier, best.length) + 1 }, (_, held) => {
     const rose = best[held];
     return Math.max(
       held > 0 ? best[held - 1]! : -Infinity,
       rose === undefined ? -Infinity : Math.max(rose, Math.min(rose + step, cap ?? Infinity)));
   });
 }
 return best.at(-1)!;
}

/** Remove each week in turn, without redistributing its training. A deliberate
 * zero leaves a gap; an unknown session must not be bridged as if absent. */
export function keySessionLosses<T extends { week: string; value: number | null }>(points: readonly T[]) {
  const work = points.filter(point => point.value !== 0);
  const known = work.every(point => point.value !== null);
  let seen = 0;
  return points.map(point => {
    const previous = work[seen - 1];
    if (point.value !== 0) seen++;
    const next = work[seen];
    return {
      previous, next,
      ...(known && { laterKeySessions: work.length - seen }),
      ...(point.value && previous?.value && next?.value ? {
        weeksApart: Math.round(daysBetweenISO(previous.week, next.week) / 7), rise: next.value - previous.value,
      } : {}),
    };
  });
}

export function trainingWorkoutDates(scheduledDate: string, performedDate: string | null, completed: boolean) {
  return {
    date: performedDate ?? scheduledDate,
    traceDate: completed && performedDate && performedDate !== scheduledDate ? scheduledDate : null,
  };
}

export function isPlannedRest(row: { role?: string | null; prescription?: unknown }): boolean {
  return row.role === "rest" || (
    row.prescription !== null && typeof row.prescription === "object" &&
    "kind" in row.prescription && row.prescription.kind === "rest"
  );
}

export function hasRemainingProgramWorkouts(
  workouts: readonly { date: string; role?: string | null; prescription?: unknown; skipped: boolean; completed: boolean }[],
  today: string,
): boolean {
  return workouts.some((row) => row.date >= today && !row.skipped && !row.completed && !isPlannedRest(row));
}

export function trainingScheduleAdvice(
  commitments: readonly TrainingCommitment[],
  proposedDates: readonly string[],
  exclude?: { source: TrainingCommitment["source"]; programId: string; retainExistingOverlaps?: boolean },
) {
  const dates = new Set(proposedDates);
  const relevant = commitments.filter((entry) => dates.has(entry.date) &&
    !(exclude && entry.source === exclude.source && entry.programId === exclude.programId));
  const existingDates = new Set(exclude?.retainExistingOverlaps ? commitments.filter((entry) =>
    entry.source === exclude.source && entry.programId === exclude.programId &&
    entry.state !== "rest" && entry.state !== "paused").map((entry) => entry.date) : []);
  return {
    overlaps: relevant.filter((entry) => entry.state !== "rest" && entry.state !== "paused" && !existingDates.has(entry.date)),
    plannedRest: relevant.filter((entry) => entry.state === "rest"),
    paused: relevant.filter((entry) => entry.state === "paused"),
  };
}

export function commitmentWeekday(date: string): number {
  return (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
}

export function nextProgramCommitment(
  commitments: readonly TrainingCommitment[], programId: string, today: string, source: "primary" | "swim" = "primary",
): TrainingCommitment | undefined {
  return commitments.filter((entry) => entry.source === source && entry.programId === programId && entry.date >= today && entry.state === "scheduled")
    .sort((left, right) => left.date.localeCompare(right.date) || left.id.localeCompare(right.id))[0];
}
