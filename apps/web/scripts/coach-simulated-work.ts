import type { Prescription } from "@hta/db";
import { addDaysToYmd } from "../src/lib/dates";
import { hasHeavyLegs } from "../src/lib/coach/plan-guidelines";
import { sharedSeedCatalog } from "../src/lib/coach/seed-catalog";
import type { LayoutSession } from "../src/lib/coach/week-layout";

// Scenario assumptions, not coaching rules or predictions about an athlete.
// Keep shocks independent of the planner's own audit and recommendations.
const effort = { easy: 4, moderate: 6, hard: 8 };
const clampRpe = (value: number) => Math.max(1, Math.min(10, value));

export function simulatedPool(metres: number, secondsPer100: number, restSeconds: number) {
  if (![metres, secondsPer100, restSeconds].every(Number.isFinite) || metres <= 0 || secondsPer100 <= 0 || restSeconds < 0) {
    throw new Error("Expected recorded distance, scenario pace and rest time");
  }
  const moving = Math.round(metres * secondsPer100 / 100);
  return { moving, elapsed: moving + restSeconds };
}

export function simulatedWork(fiveRepReferenceKg: Readonly<Record<string, number>> = {}) {
  let heavyDay: string | undefined;
  return (date: string, session: LayoutSession, prescription: Prescription | undefined,
    conditions: { fraction: number; harder?: boolean; sensitiveLegs?: boolean; pool?: ReturnType<typeof simulatedPool> }) => {
    const { fraction } = conditions;
    if (!(fraction >= 0 && fraction <= 1)) throw new Error("Invalid completion fraction");
    const lifting = session.modality === "strength" || session.modality === "hyrox";
    if (lifting && !session.held && !prescription) throw new Error("No compiled workout");
    if (session.modality === "swim" && fraction && !conditions.pool) throw new Error("No observed swim timing");
    const items = (lifting ? prescription?.items ?? [] : []).filter((item) => item.kind !== "warmup" && !item.optional &&
      (item.reps || item.repRange || item.distanceM || item.holdSec || item.durationMin))
      .flatMap((item) => Array.from({ length: item.sets ?? 1 }, () => item));
    const done = items.slice(0, Math.round(items.length * fraction));
    const carry = !!(fraction && conditions.sensitiveLegs && heavyDay && date > heavyDay && date <= addDaysToYmd(heavyDay, 2));
    const hard = fraction > 0 && session.intensity === "hard";
    const strain = (conditions.harder ? 2 : 0) + (carry ? 2 : 0);
    const base = effort[session.intensity];
    const sets = done.map((item, i) => {
      const slug = item.movementSlug;
      if (!slug) throw new Error("Missing movement identity");
      const kg = item.targetWeightKg ?? null;
      const reps = item.reps ?? item.repRange?.min ?? null;
      // Fixed synthetic capacity, independent of the planner's estimates.
      // Never treat higher tonnage alone as higher effort.
      const reference = fiveRepReferenceKg[slug];
      const setEffort = reference && kg !== null && reps !== null
        ? Math.round(7 + (kg / reference - 1) * 15 + (reps - 5) * 0.4)
        : item.targetRir ? 10 - item.targetRir.min : base;
      const rest = item.meta?.restSeconds;
      return { movement: { slug }, set_kind: item.kind, skipped: false, weight_kg: kg, reps,
        duration_sec: item.holdSec?.min ?? (item.durationMin ? Math.round(item.durationMin * 60) : null),
        distance_m: item.distanceM?.min ?? null, restSeconds: typeof rest === "number" ? rest : 0,
        rpe: clampRpe(setEffort + strain + Number(i === done.length - 1 && i > 0)) };
    });
    if (sets.length && hasHeavyLegs(sets.map((set) => ({ kind: "movement", slug: set.movement.slug, sets: 1,
      role: set.set_kind === "main" ? "main" : "accessory" })), sharedSeedCatalog())) heavyDay = date;
    // Count performed bouts, not one fractional copy of every exercise.
    // 30s per working set or 1 m/s for a distance station, plus rest/setup.
    const seconds = sets.reduce((sum, set) => sum + (set.duration_sec ?? set.distance_m ?? 30) + set.restSeconds, 0);
    const elapsed = conditions.pool?.elapsed ?? (items.length ? seconds : session.minutes * 60 * fraction);
    const minutes = fraction && elapsed ? Math.max(1, Math.round(elapsed / 60)) : 0;
    const rpe = !minutes ? null : sets.length ? Math.round(sets.reduce((sum, set) => sum + set.rpe, 0) / sets.length) : clampRpe(base + strain);
    return { date, modality: session.modality, minutes, hard: hard && minutes > 0, carry: carry && minutes > 0, rpe, sets };
  };
}

export type Observation = ReturnType<ReturnType<typeof simulatedWork>>;

/** Respond only from elapsed observations. Silence remains a separate control. */
export function observedReply(work: readonly Observation[]) {
  return work.filter((row) => row.rpe !== null).map((row) => {
    const details = row.sets.map((set) => {
      const dose = set.reps !== null ? `${set.reps} reps` : set.distance_m !== null ? `${set.distance_m} m` : `${set.duration_sec} s`;
      return `${set.movement.slug}: ${dose}${set.weight_kg === null ? "" : ` at ${set.weight_kg} kg`} (RPE ${set.rpe})`;
    });
    return `${row.date} ${row.modality}: ${row.minutes} min, session RPE ${row.rpe}. ${row.carry ? "My legs felt heavy. " : ""}${details.join("; ")}`.trim();
  }).join("\n");
}
