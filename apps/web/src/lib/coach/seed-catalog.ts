import { MIGRATED_STATIONS, SEED_MOVEMENTS } from "@hta/db/seeds/movements";
import { authoredCardioModality } from "@hta/domain";
import type { CatalogMovement } from "./session-parts";

/** The app's seeded movements as the coach and the converter see them; ids are the slugs. */
export function seedCatalog(): CatalogMovement[] {
  return [...SEED_MOVEMENTS, ...MIGRATED_STATIONS].map((movement) => ({
    id: movement.slug, slug: movement.slug, displayName: movement.displayName, pattern: String(movement.pattern),
    modality: authoredCardioModality((movement.metadata as { modality?: unknown } | undefined)?.modality),
    ...(movement.equipment ? { equipment: movement.equipment } : {}),
    ...(movement.highStrainTendon && { highStrainTendon: true }),
    ...(movement.primaryRegion ? { primaryRegion: movement.primaryRegion } : {}),
    ...(movement.secondaryRegions ? { secondaryRegions: movement.secondaryRegions as readonly string[] } : {}),
    ...(movement.primaryMuscles ? { primaryMuscles: movement.primaryMuscles } : {}),
    ...(movement.secondaryMuscles ? { secondaryMuscles: movement.secondaryMuscles } : {}),
  }));
}

let cached: CatalogMovement[] | null = null;
/** The seeded catalog, built once: for what is read on every request. It is not to be changed. */
export const sharedSeedCatalog = (): readonly CatalogMovement[] => (cached ??= seedCatalog());
