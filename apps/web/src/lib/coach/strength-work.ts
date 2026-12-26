import { mondayOfYmd } from "../dates";
import { restSecondsForKind } from "../sessions/rest";
import { decisionSessions, hasMovement, type Commitment, type DecisionSession } from "./coach-decisions";
import { loggedWork } from "./done-detail";
import { loadKg, readableSlug } from "./layout-detail";
import type { LayoutVsLived } from "./layout-lived";
import type { FusedSource } from "./load-fusion";
import { sharedSeedCatalog } from "./seed-catalog";
import type { CoachPart, PartMovement } from "./session-parts";
import type { LayoutSession } from "./week-layout";

export const MIN_LIFT_WEEKS = 3;

// Keep individual sets comparable when the writer splits or groups identical
// work. A circuit is ordered by round, not by exercise total.
function orderedSets(parts: readonly CoachPart[]) {
  const set = (move: PartMovement, group: string) => ({
    slug: move.slug, group,
    dose: move.seconds ? `${move.seconds} s` : move.metres ? `${move.metres} m`
      : `${String(move.reps ?? "").replace(/\s/g, "").replace("–", "-")} reps`.replace(/\/(leg|side) reps$/, " reps per $1"),
    load: loadKg(move.load) ?? move.load?.toLowerCase().replace(/\s/g, ""),
    rest: move.restSeconds ?? restSecondsForKind(move.role ?? "accessory"),
  });
  return parts.flatMap((part) => {
    if (part.kind === "cardio") return [];
    if (part.kind === "circuit") return Array.from({ length: part.rounds }, () =>
      part.movements.filter((move) => move.role !== "warmup").map((move) => set(move, "circuit"))).flat();
    if (part.role === "warmup") return [];
    const n = Number(part.sets);
    return Number.isInteger(n) && n > 0 && n <= 20
      ? Array.from({ length: n }, () => set(part, "sets"))
      : [set(part, `range:${part.sets}`)];
  });
}

/** DC-K4: a targeted change is not permission to silently change the rest
 * of the lifting week. Compare training sessions in order, not weekday names. */
export function strengthContinuity(last: LayoutVsLived | null, sessions: DecisionSession[], decisions: readonly Commitment[],
  catalog = sharedSeedCatalog()) {
  const targeted = decisions.filter((item) => item.modality === "strength" && item.metric === "movement");
  if (!last || !targeted.length) return [];
  const prior = last.days.flatMap((day) => day.layout.filter((s) => s.modality === "strength"));
  const next = sessions.filter((s) => s.modality === "strength");
  if (!prior.length || prior.some((s) => s.held || !s.parts?.length) || next.some((s) => !s.logged && !s.parts?.length)) return [];
  if (next.some((s) => s.logged) && next.length !== prior.length) return [];
  const changes = new Set<string>();
  if (prior.length !== next.length) changes.add(`strength sessions: ${prior.length} to ${next.length}`);
  for (const [index, session] of next.entries()) {
    const previous = prior[index];
    if (!previous || session.logged) continue;
    const before = orderedSets(previous.parts!);
    const after = orderedSets(session.parts!);
    const order = (sets: typeof before) => sets.filter((s, i) => s.slug !== sets[i - 1]?.slug).map((s) => s.slug);
    if (order(before).join() !== order(after).join()) changes.add(`exercise selection or order in strength session ${index + 1}`);
    const approved = targeted.filter((d) => decisionSessions(d, sessions).includes(session) && hasMovement(session, d));
    for (const slug of new Set(before.map((s) => s.slug))) {
      const a = before.filter((s) => s.slug === slug);
      const b = after.filter((s) => s.slug === slug);
      if (!b.length) continue;
      const name = catalog.find((m) => m.slug === slug)?.displayName ?? readableSlug(slug);
      const targets = approved.filter((d) => d.slug === slug);
      if (a.length !== b.length && !targets.some((d) => d.setPlan || d.sets)) changes.add(`${name} sets: ${a.length} to ${b.length}`);
      for (const [i, current] of b.entries()) {
        const old = a[i] ?? a.at(-1)!;
        if (old.group !== current.group) changes.add(`${name} grouping`);
        if (old.dose !== current.dose && !targets.some((d) => d.setPlan || d.reps)) {
          changes.add(`${name}: ${old.dose} to ${current.dose}`);
        }
        if (old.load !== current.load && !targets.some((d) => d.loadKg !== undefined || d.setPlan?.[i]?.loadKg !== undefined)) {
          changes.add(`${name} load or effort`);
        }
        if (old.rest !== current.rest && !targets.some((d) => d.restSeconds !== undefined)) {
          changes.add(`${name} rest: ${old.rest} to ${current.rest} s`);
        }
      }
    }
  }
  return [...changes];
}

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
