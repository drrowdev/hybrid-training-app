import type { DecisionCheck } from "./coach-decisions";

export type Gap = { key: string; amount: number };

// One resolved problem cannot offset a new one in another week or sport.
export function improves(before: Gap[], after: Gap[], { allowEqual = false } = {}) {
  const byKey = (issues: Gap[]) => {
    const amounts = new Map<string, number>();
    for (const { key, amount } of issues) {
      if (amount > 0) amounts.set(key, Math.max(amounts.get(key) ?? 0, amount));
    }
    return amounts;
  };
  const first = byKey(before);
  const second = byKey(after);
  for (const [key, amount] of second) if (amount > (first.get(key) ?? 0)) return false;
  for (const [key, amount] of first) if (amount > (second.get(key) ?? 0)) return true;
  return allowEqual;
}

export function decisionGaps(checks: DecisionCheck[]): Gap[] {
  return checks.flatMap(({ weekStart, basis, decision: d, value, status }) => {
    if (status === "deferred" || d.metric === "optional") return [];
    const key = JSON.stringify([weekStart, basis, d.modality, d.metric, d.day, d.slug, d.then, d.timing, d.minimum,
      d.slotMinutes, d.sets, d.reps, d.restSeconds, d.trainingDay, d.loadKg, d.setPlan]);
    const amount = value === null ? Infinity : d.metric === "pause" ? value : Math.max(0, d.minimum - value);
    return [{ key, amount }];
  });
}
