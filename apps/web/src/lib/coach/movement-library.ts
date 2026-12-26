import type { SupabaseClient } from "@supabase/supabase-js";
import { assertCatalogMovementAllowed, deriveLimitationsContext } from "../planner/limitations-context";
import { CATALOG_SELECT, toCatalogMovement, type DbMovement } from "../planner/picker-catalog";
import { catalogFor, referenceOf, type AdditionRequest } from "./movement-review";

// Only the athlete's client writes additions. The model supplies no IDs,
// ownership, region mappings, picker roles or database column names.
export async function addReviewedMovements(own: SupabaseClient, userId: string, requests: AdditionRequest[]) {
  if (!requests.length) return true;
  const slugs = requests.map((r) => r.slug);
  const [references, existing, restrictions] = await Promise.all([
    own.from("movements").select(`${CATALOG_SELECT},interference_cost,axial_load,stability,bilateral`)
      .is("user_id", null).in("slug", [...slugs, ...requests.map((r) => r.addition.reference)]),
    own.from("movements").select("*").eq("user_id", userId).in("slug", slugs),
    own.from("limitations").select("region,kind,resolved_at,affected_muscles,affected_movement_ids,allowed_movement_ids")
      .eq("user_id", userId).is("resolved_at", null),
  ]);
  if (references.error || existing.error || restrictions.error) return false;
  const limits = deriveLimitationsContext(restrictions.data);
  const rows = [];
  for (const { slug, addition } of requests) {
    const ref = referenceOf(addition);
    const row = references.data.find((r) => r.slug === ref?.slug);
    if (!ref || !row || row.pattern !== ref.pattern || row.equipment !== ref.equipment || row.primary_region !== ref.primaryRegion ||
        row.high_strain_tendon || references.data.some((r) => r.slug === slug)) return false;
    try {
      assertCatalogMovementAllowed(toCatalogMovement(row as DbMovement), limits);
    } catch {
      return false;
    }
    const prior = existing.data.find((r) => r.slug === slug);
    if (prior) {
      // Retry after a saved exercise but an interrupted proposal write.
      const saved = prior.metadata?.coachMovement;
      if (!catalogFor({ custom_movements: [prior] }).some((m) => m.slug === slug) || saved?.name !== addition.name ||
        saved.reference !== addition.reference || saved.loading !== addition.loading || saved.variation !== addition.variation ||
        JSON.stringify(saved.steps) !== JSON.stringify(addition.steps)) return false;
      continue;
    }
    rows.push({
      user_id: userId, slug, display_name: addition.name, pattern: row.pattern, equipment: row.equipment,
      primary_region: row.primary_region, secondary_regions: row.secondary_regions, primary_muscles: row.primary_muscles,
      secondary_muscles: row.secondary_muscles, is_compound: row.is_compound, is_supported: row.is_supported,
      body_weight_loaded: addition.loading === "bodyweight", high_strain_tendon: row.high_strain_tendon,
      interference_cost: row.interference_cost, axial_load: row.axial_load, stability: row.stability, bilateral: row.bilateral,
      experience_min: row.experience_min, experience_max: row.experience_max, metadata: { coachMovement: addition },
    });
  }
  if (!rows.length) return true;
  const { error } = await own.from("movements").insert(rows);
  return !error;
}

/** Owner rows and global rows have independent slug namespaces. Never
 * substitute one for the other, even when they happen to share a slug. */
export async function privateMovementRows(own: SupabaseClient, userId: string, slugs: readonly string[]) {
  const keys = slugs.filter((key) => key.startsWith("coach-"));
  if (!keys.length) return [];
  const { data, error } = await own.from("movements").select(`${CATALOG_SELECT},user_id,metadata`)
    .eq("user_id", userId).in("slug", keys);
  if (error) return null;
  const approved = catalogFor({ custom_movements: data });
  return data.filter((row) => row.user_id === userId && approved.some((move) => move.id === row.id && move.slug === row.slug));
}
