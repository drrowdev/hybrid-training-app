/** A duration estimate only; a plan may be refused on explicit clock time, not this guess. */
export const ESTIMATED_SET_SECONDS = 40;

/** Compare already matched movements and reps. Only two equal ratings count as a matched effort; otherwise the
 * load change is reported with the effort unknown or different. */
export function compareSetLoads<T extends { date: string; kg: number; rpe?: number | undefined }>(
  ordered: readonly T[], plannedKg?: number,
) {
  const latest = ordered.at(-1);
  const earlier = latest ? [...ordered].reverse().filter(row => row.date < latest.date) : [];
  const previous = latest?.rpe === undefined ? undefined : earlier.find(row => row.rpe === latest.rpe);
  const other = previous ? undefined : earlier[0];
  return { latest,
    ...(previous && latest ? { previous, changeKgAtSameRepsAndEffort: latest.kg - previous.kg } : {}),
    ...(other && latest ? { previousAtSameReps: other, changeKgAtSameReps: latest.kg - other.kg,
      effortComparison: latest.rpe === undefined || other.rpe === undefined ? "unknown" as const : "different" as const } : {}),
    ...(plannedKg !== undefined && latest ? { plannedMinusLoggedKgAtSameReps: plannedKg - latest.kg } : {}) };
}
