export type MovementFacts = {
  slug: string;
  pattern: string;
  primaryRegion?: string;
  secondaryRegions?: readonly string[];
  primaryMuscles?: readonly string[];
  secondaryMuscles?: readonly string[];
};

/**
 * Something the athlete reports aggravates a problem. Matching is deliberately broad: the catalog
 * carries no range-of-motion or depth data, so a movement that could be a trigger is treated as
 * one unless `except` names it.
 */
export type Trigger = {
  label: string;
  patterns?: readonly string[];
  /** Substrings of a movement slug. */
  slugs?: readonly string[];
  muscles?: readonly string[];
  /** Regions of the body, as the app's injuries list has them: a movement that loads one as its main region or a secondary one. */
  regions?: readonly string[];
  /** Slugs vouched for as safe despite matching, such as a variant with a fixed depth stop. */
  except?: readonly string[];
};

export function triggeredBy(movement: MovementFacts, triggers: readonly Trigger[]): Trigger | null {
  for (const trigger of triggers) {
    if (trigger.except?.includes(movement.slug)) continue;
    const hit =
      trigger.patterns?.includes(movement.pattern) ||
      trigger.slugs?.some((part) => movement.slug.includes(part)) ||
      trigger.muscles?.some((muscle) =>
        movement.primaryMuscles?.includes(muscle) || movement.secondaryMuscles?.includes(muscle)) ||
      trigger.regions?.some((region) => movement.primaryRegion === region || movement.secondaryRegions?.includes(region));
    if (hit) return trigger;
  }
  return null;
}

export type AlternativeChoice = {
  chosen: MovementFacts | null;
  rejected: { slug: string; trigger: string }[];
};

/**
 * Picks the first candidate that matches no trigger, keeping the app's own ranking. When none
 * qualifies, `chosen` is null and the caller must ask or leave the work as it is; it never falls
 * back to a candidate that matched.
 */
export function chooseAlternative(
  candidates: readonly MovementFacts[],
  triggers: readonly Trigger[],
): AlternativeChoice {
  const rejected: AlternativeChoice["rejected"] = [];
  for (const candidate of candidates) {
    const trigger = triggeredBy(candidate, triggers);
    if (!trigger) return { chosen: candidate, rejected };
    rejected.push({ slug: candidate.slug, trigger: trigger.label });
  }
  return { chosen: null, rejected };
}
