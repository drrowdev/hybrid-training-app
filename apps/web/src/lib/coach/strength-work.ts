import { mondayOfYmd } from "../dates";
import { loggedWork } from "./done-detail";
import type { FusedSource } from "./load-fusion";
import { sharedSeedCatalog } from "./seed-catalog";
import type { LayoutSession } from "./week-layout";

export const MIN_LIFT_WEEKS = 3;

export function completedWork(raw: Record<string, unknown>, sources: readonly FusedSource[], weeks: readonly string[]) {
  return sources.filter(({ day }) => weeks.includes(mondayOfYmd(day))).toSorted((a, b) => a.day.localeCompare(b.day))
    .flatMap((source) => {
      const work = loggedWork(raw, source);
      return work ? [work] : [];
    });
}

export function scheduledStrength(sessions: readonly LayoutSession[]) {
  const lifts = sessions.filter((session) => session.modality === "strength");
  if (!sessions.length || lifts.some((lift) => lift.held || !lift.parts?.length)) return null;
  return lifts.map(({ parts }) => parts!.flatMap((part) => {
    if (part.kind === "cardio") return [];
    const moves = part.kind === "circuit" ? part.movements : [part];
    return moves.filter((move) => move.role !== "warmup").map(({ slug, sets, reps, load, seconds, metres }) =>
      ({ slug, sets: part.kind === "circuit" ? part.rounds : sets, reps, load, seconds, metres }));
  }));
}

// Compare opportunities to train a pattern, not tonnage across different lifts.
// Use the upper end of a planned range before flagging fewer sets.
export function strengthComparison(work: ReturnType<typeof completedWork>, planned: ReturnType<typeof scheduledStrength>, catalog = sharedSeedCatalog()) {
  if (!planned) return null;
  const patterns = new Map(catalog.map((move) => [move.slug, move.pattern]));
  const key = (slug: string) => patterns.get(slug) ?? slug;
  const weeks = new Map<string, Map<string, number>>();
  for (const { modality, date, exercises } of work) {
    if (modality !== "strength") continue;
    const week = mondayOfYmd(date);
    const counts = weeks.get(week) ?? new Map<string, number>();
    for (const { slug, sets } of exercises) {
      const pattern = key(slug);
      counts.set(pattern, (counts.get(pattern) ?? 0) + sets.reduce((sum, set) => sum + (set.n ?? 1), 0));
    }
    weeks.set(week, counts);
  }
  const next = new Map<string, number>();
  for (const { slug, sets } of planned.flat()) {
    const match = /^(\d+)(?:\s*[-–]\s*(\d+))?$/.exec(String(sets));
    if (!match) return null;
    next.set(key(slug), (next.get(key(slug)) ?? 0) + Number(match[2] ?? match[1]));
  }
  const history = [...weeks.values()];
  const comparisons = [...new Set([...history.flatMap((week) => [...week.keys()]), ...next.keys()])].map((pattern) => {
    const logged = history.map((week) => week.get(pattern) ?? 0);
    const scheduled = next.get(pattern) ?? 0;
    return { pattern, logged, scheduled, fewer: logged.filter((count) => count > scheduled).length > history.length / 2 };
  });
  const lifts = planned.flat().map(({ slug, reps, sets, load }) => {
    const comparable = work.flatMap(({ date, modality, exercises }) => modality !== "strength" ? [] :
      exercises.filter((exercise) => exercise.slug === slug).flatMap((exercise) =>
        exercise.sets.flatMap((set) => set.reps && String(set.reps) === String(reps) && set.kg !== undefined
          ? [{ date, kg: set.kg, rpe: set.rpe, sets: set.n ?? 1 }] : [])));
    const latest = comparable.at(-1);
    const previous = latest?.rpe === undefined ? undefined : comparable.findLast((set) =>
      set.date < latest.date && set.rpe === latest.rpe);
    const kg = /^(\d+(?:[.,]\d+)?)\s*kg$/i.exec(load ?? "")?.[1];
    return { slug, pattern: key(slug), reps, sets, load, latest,
      ...(previous && latest ? { previous, changeKgAtSameRepsAndEffort: latest.kg - previous.kg } : {}),
      ...(kg && latest ? { plannedMinusLoggedKgAtSameReps: Number(kg.replace(",", ".")) - latest.kg } : {}) };
  });
  return { weeks: [...weeks.keys()], sessions: planned.length, comparisons, lifts };
}
