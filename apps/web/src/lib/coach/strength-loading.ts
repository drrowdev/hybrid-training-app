import { isRepMaxMovementSlug, isSystemLoadMovementSlug, resolveTargetLoadKg } from "@hta/domain";
import { getTbTemplate, roundToIncrement, TB_RECOVERY_WEEK } from "@hta/tacticalbarbell";
import { DEFAULT_ROUNDING_KG } from "../platform/rounding";
import { storedMaxesByMovement } from "./program-facts";
import type { SkeletonKind } from "./progression-skeleton";
import type { CatalogMovement } from "./session-parts";

type StrengthTarget = { oneRmKg: number; kg: number };
export type StrengthLoading = {
  percent: number;
  referenceReps: number;
  targets: Readonly<Record<string, StrengthTarget>>;
};

/** The Coach's main lifts follow Tactical Barbell III's submaximal progressive overload (the owner's decision): the template's working wave against the saved 1RM, never its max test. */
export function strengthLoadingOf(
  raw: Record<string, unknown>, catalog: readonly CatalogMovement[], kind: SkeletonKind, blockWeek: number,
): StrengthLoading | undefined {
  const template = getTbTemplate("operator");
  const wave = template?.waves.find((entry) => entry.id === "main");
  if (!template || !wave) throw new Error("Missing standard strength progression");
  const peak = wave.percents.findIndex((percent) => percent >= 1);
  const index = Math.min(blockWeek - 1, (peak < 0 ? wave.percents.length : peak) - 1);
  const workPercent = wave.percents[index];
  const workReps = template.setsReps[index]?.reps;
  if (workPercent === undefined || workReps === undefined) throw new Error("Missing strength progression week");
  const percent = kind === "build" ? Math.round(workPercent * 100) : TB_RECOVERY_WEEK.topPercent;
  const referenceReps = kind === "build" ? workReps : TB_RECOVERY_WEEK.repsMax ?? TB_RECOVERY_WEEK.reps;
  const profile = raw["profile"];
  const bodyweightKg = profile && typeof profile === "object" && "bodyweight_kg" in profile
    ? Number(profile.bodyweight_kg) : 0;
  const maxes = storedMaxesByMovement(raw);
  const targets: Record<string, StrengthTarget> = Object.create(null);
  for (const { id, slug } of catalog) {
    const max = maxes.get(id) ?? maxes.get(`slug:${slug}`);
    if (!max || max.oneRepMaxKg > 1000 || isRepMaxMovementSlug(slug)) continue;
    const { oneRepMaxKg: oneRmKg } = max;
    const isSystemLoad = isSystemLoadMovementSlug(slug);
    // A total below bodyweight calls for assistance, not an added-weight target.
    if (isSystemLoad && (!Number.isFinite(bodyweightKg) || bodyweightKg <= 0 || bodyweightKg > oneRmKg * percent / 100)) continue;
    const kg = resolveTargetLoadKg({ percentTm: percent }, {
      tmKg: oneRmKg, isSystemLoad, bodyweightKg,
      roundKg: (load) => roundToIncrement(load, DEFAULT_ROUNDING_KG),
    });
    if (kg !== null) targets[slug] = { oneRmKg, kg };
  }
  return Object.keys(targets).length > 0 ? { percent, referenceReps, targets } : undefined;
}
