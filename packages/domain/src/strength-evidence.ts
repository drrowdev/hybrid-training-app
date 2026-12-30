/** A duration estimate only; a plan may be refused on explicit clock time, not this guess. */
export const ESTIMATED_SET_SECONDS = 40;

/** Compare already matched movements and reps. A missing set rating is not a matched effort. */
export function compareSetLoads<T extends { date: string; kg: number; rpe?: number | undefined }>(
  ordered: readonly T[], plannedKg?: number,
) {
  const latest = ordered.at(-1);
  const previous = latest?.rpe === undefined ? undefined : [...ordered].reverse().find(row => row.date < latest.date && row.rpe === latest.rpe);
  return { latest,
    ...(previous && latest ? { previous, changeKgAtSameRepsAndEffort: latest.kg - previous.kg } : {}),
    ...(plannedKg !== undefined && latest ? { plannedMinusLoggedKgAtSameReps: plannedKg - latest.kg } : {}) };
}
