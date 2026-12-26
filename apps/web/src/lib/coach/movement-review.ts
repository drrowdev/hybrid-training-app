import { z } from "zod";
import { isRepMaxMovementSlug, isSystemLoadMovementSlug, movementUsesTimedHold } from "@hta/domain";
import { resolveEquipment } from "../settings/equipment-presets";
import { isEquipmentAvailable, resolveRequiredEquipment } from "../planner/equipment-requirements";
import { MUSCLE_FROM_DB_ENUM, MUSCLE_LABELS } from "../muscle/muscle-groups";
import { DAYS } from "./plan-eval";
import { cleanParts, readableSlug } from "./layout-detail";
import { sharedSeedCatalog } from "./seed-catalog";
import { movementFactsOf, type CatalogMovement, type CoachPart, type PartMovement } from "./session-parts";
import { triggeredBy, type Trigger } from "./triggers";
import type { DraftLayout, WeekLayout } from "./week-layout";

const slug = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,79}$/);
const words = z.string().trim().min(1).max(160);
export const movementAddition = z.object({
  name: words.max(80), reference: slug, variation: z.boolean(),
  steps: z.array(words).min(2).max(5), loading: z.enum(["bodyweight", "external"]),
}).strict();
export type MovementAddition = z.infer<typeof movementAddition>;
const gap = z.object({
  slug, alternative: slug.optional(), addition: movementAddition.optional(),
}).strict();
export const movementReviewSchema = z.array(gap).min(1).refine((rows) => new Set(rows.map((r) => r.slug)).size === rows.length);
export type MovementReview = z.infer<typeof movementReviewSchema>;
export const movementSelections = z.array(z.object({ slug, choice: slug }).strict()).min(1);
export type MovementSelections = z.infer<typeof movementSelections>;
export type AdditionRequest = { slug: string; addition: MovementAddition };
export type MovementReviewView = {
  slug: string; name: string; sessions: string[]; alternative?: string; alternativeName?: string; addition?: MovementAddition & {
    referenceName: string; equipment: string; muscles: string[];
  };
};

const equipmentWords = new Map([["db", "dumbbell"], ["bb", "barbell"], ["kb", "kettlebell"]]);
const normalized = (value: string) => value.toLowerCase().split(/[^a-z0-9]+/).map((word) => equipmentWords.get(word) ?? word).join("");
const matches = (value: string, catalog: readonly CatalogMovement[]) => {
  const key = normalized(value);
  return catalog.filter((move) => normalized(move.slug) === key || normalized(move.displayName) === key ||
    (move.slug.startsWith("coach-") && normalized(move.slug.slice(6)) === key));
};

export function catalogFor(raw: Record<string, unknown>): readonly CatalogMovement[] {
  const shared = sharedSeedCatalog();
  if (!Array.isArray(raw.custom_movements)) return shared;
  const catalog = [...shared];
  for (const value of raw.custom_movements) {
    const read = privateMovement.safeParse(value);
    if (!read.success) continue;
    const row = read.data;
    const reference = referenceOf(row.metadata.coachMovement);
    if (!reference || catalog.some((entry) => entry.slug === row.slug) || row.display_name !== row.metadata.coachMovement.name ||
        row.pattern !== reference.pattern || row.equipment !== reference.equipment || row.primary_region !== reference.primaryRegion) continue;
    catalog.push({ ...reference, id: row.id, slug: row.slug, displayName: row.display_name });
  }
  return catalog;
}

const privateMovement = z.object({
  id: words, user_id: words, slug: z.string().regex(/^coach-[a-z0-9][a-z0-9_-]{0,73}$/),
  display_name: words, pattern: words, equipment: words, primary_region: words,
  metadata: z.object({ coachMovement: movementAddition }),
});

// No invented anatomy or loading rules. A new exercise must have a known
// mechanical profile; specialised loading and high-strain work need a vetted entry.
export function referenceOf(draft: MovementAddition) {
  const ref = sharedSeedCatalog().find((move) => move.slug === draft.reference);
  if (!ref?.primaryRegion || !ref.equipment || !ref.primaryMuscles?.length ||
      !["press", "pull", "squat", "hinge", "isolation", "carry", "compound", "cuff", "drill"].includes(ref.pattern) ||
      isSystemLoadMovementSlug(ref.slug) || isRepMaxMovementSlug(ref.slug) || ref.highStrainTendon) return;
  return ref;
}

type Occurrence = PartMovement | Extract<CoachPart, { kind: "cardio" }>;
function occurrences(draft: DraftLayout) {
  return Object.values(draft.days).flatMap((sessions) => sessions.flatMap((session) =>
    session.parts?.flatMap<Occurrence>((part) => part.kind === "circuit" ? part.movements : [part]) ?? []));
}

// Only resolve identity, never similarity. Names can be less specific than
// slugs; a collision always goes to the athlete.
export function identifyMovements(draft: DraftLayout, catalog: readonly CatalogMovement[]) {
  const missing = new Set<string>();
  const identify = (part: unknown) => {
    if (!part || typeof part !== "object" || !("slug" in part) || typeof part.slug !== "string") return;
    const original = part.slug;
    if (catalog.some((m) => m.slug === original)) return;
    const found = matches(original, catalog);
    const key = found.length === 1 ? found[0]!.slug : original.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
    if (found.length > 1 && catalog.some((m) => m.slug === key)) return;
    if (original.length > 100 || !slug.safeParse(key).success) return;
    if (draft.racePractice && "partSlug" in draft.racePractice && draft.racePractice.partSlug === original) draft.racePractice.partSlug = key;
    part.slug = key;
  };
  for (const sessions of Object.values(draft.days)) for (const session of sessions) {
    if (!session.parts?.length || !["strength", "hyrox", "run", "bike"].includes(String(session.modality))) continue;
    for (const part of session.parts) {
      if (part.kind === "circuit") {
        if (Array.isArray(part.movements)) part.movements.forEach(identify);
      } else identify(part);
    }
    const cleaned = cleanParts(session.parts, true);
    if ("problem" in cleaned) continue;
    session.parts = cleaned.parts;
    for (const part of cleaned.parts) {
      for (const move of part.kind === "circuit" ? part.movements : [part]) {
        if (slug.safeParse(move.slug).success && !catalog.some((m) => m.slug === move.slug)) missing.add(move.slug);
      }
    }
  }
  return [...missing].map((slug) => ({ slug }));
}

/** Only for checking the rest of an unresolved draft. An unresolved week
 * cannot enter the writer, even when a client sends an ordinary acceptance. */
export function previewCatalog(draft: DraftLayout, missing: MovementReview, catalog: readonly CatalogMovement[]) {
  const extra: CatalogMovement[] = [];
  for (const { slug } of missing) {
    for (const sessions of Object.values(draft.days)) for (const session of sessions) {
      const cardio = session.parts?.some((part) => part.kind === "cardio" && part.slug === slug);
      if (!cardio && !session.parts?.some((p) => p.kind === "movement" ? p.slug === slug :
        p.kind === "circuit" && p.movements.some((m) => m.slug === slug))) continue;
      const modality = cardio ? session.modality === "bike" ? "bike" : session.modality === "run" ? "run" : "row" : null;
      extra.push({ id: slug, slug, displayName: readableSlug(slug), pattern: cardio ? "cardio" : "unknown", modality });
    }
  }
  return [...catalog, ...extra];
}

export function repairMovementsTask(missing: MovementReview, layout: WeekLayout) {
  const parts = occurrences(layout);
  const needs = missing.map(({ slug }) => {
    const part = parts.find((p) => p.slug === slug);
    return !part || "intervals" in part ? { slug, type: "cardio" } :
      { slug, role: part.role, reps: part.reps, seconds: part.seconds, metres: part.metres };
  });
  return `Repair only these unavailable exercises: ${JSON.stringify(needs)}. Return {"movements":[{"slug":string,"alternative":catalog slug,"addition":{"name":string,"reference":catalog slug,"variation":boolean,"steps":[string],"loading":"bodyweight"|"external"}}]}. No week or other changes. Suggest an available alternative for the same stimulus. Omit alternative if uncertain. For a genuine new exercise or variation, propose an addition only if a strength reference matches its equipment, movement pattern, muscle and joint demands. Give the full exercise name, whether a variation, and 2–5 short execution steps. Omit addition for aliases, uncertainty, injury concerns, impact, specialised loading or cardio. Never invent an exercise to fill a gap.`;
}

function availableFor(raw: Record<string, unknown>, avoid: readonly Trigger[]) {
  const equipment = resolveEquipment(raw.profile && typeof raw.profile === "object" ? raw.profile : null);
  return (move: CatalogMovement) => isEquipmentAvailable(resolveRequiredEquipment(move), equipment) &&
    !triggeredBy(movementFactsOf(move), avoid);
}

/** A change of equipment can invalidate an upcoming exercise, but not the
 * athlete's ability to log or review what they did with it previously. */
export function planningCatalog(raw: Record<string, unknown>) {
  const catalog = catalogFor(raw);
  const available = availableFor(raw, []);
  return catalog.filter((move) => !move.slug.startsWith("coach-") || available(move));
}

function eligibleAddition(key: string, proposal: MovementAddition, parts: Occurrence[]) {
  const reference = referenceOf(proposal);
  if (!reference || key.length > 74 || key.startsWith("coach-") || !parts.length ||
      parts.some((m) => "intervals" in m || m.role === "tendon" || movementUsesTimedHold(reference.slug) && !m.seconds ||
        (proposal.loading === "bodyweight" && /kg/i.test(m.load ?? "")))) return;
  return reference;
}

export function movementOptions(text: string, missing: MovementReview, draft: DraftLayout, catalog: readonly CatalogMovement[],
  raw: Record<string, unknown>, avoid: readonly Trigger[]) {
  let value: unknown;
  try { value = JSON.parse(text); } catch { return missing; }
  const parsed = z.object({ movements: z.array(z.unknown()) }).strict().safeParse(value);
  if (!parsed.success) return missing;
  const options = parsed.data.movements.flatMap((row) => {
    const read = gap.safeParse(row);
    return read.success ? [read.data] : [];
  });
  const allowed = availableFor(raw, avoid);
  return missing.map(({ slug }) => {
    const rows = options.filter((r) => r.slug === slug);
    const option = rows.length === 1 ? rows[0] : undefined;
    const proposal = option?.addition;
    const parts = occurrences(draft).filter((m) => m.slug === slug);
    const ref = proposal && eligibleAddition(slug, proposal, parts);
    const add = proposal && ref && allowed(ref) && !matches(proposal.name, catalog).length &&
      !catalog.some((m) => m.slug === `coach-${slug}`);
    const alternative = option?.alternative && catalog.find((m) => m.slug === option.alternative);
    return { slug, ...(alternative && allowed(alternative) && { alternative: alternative.slug }),
      ...(add && { addition: proposal }) };
  });
}

export function movementReviewView(layout: WeekLayout, name?: (slug: string) => string | undefined): MovementReviewView[] {
  return (layout.movementReview ?? []).map(({ slug, alternative, addition }) => {
    const ref = addition && referenceOf(addition);
    const sessions = DAYS.flatMap((day) => layout.days[day].flatMap((session) =>
      session.parts?.some((part) => part.kind === "circuit" ? part.movements.some((m) => m.slug === slug) : part.slug === slug)
        ? [`${day} · ${session.title}`] : []));
    const alternativeName = alternative && (name?.(alternative) ?? sharedSeedCatalog().find((m) => m.slug === alternative)?.displayName);
    return { slug, name: readableSlug(slug), sessions, alternative, alternativeName, ...(ref && addition && { addition: {
      ...addition, referenceName: ref.displayName, equipment: readableSlug(ref.equipment!).replace(/\bkb\b/i, "kettlebell"),
      muscles: [...new Set([...ref.primaryMuscles!, ...ref.secondaryMuscles ?? []].map((muscle) => {
        const group = MUSCLE_FROM_DB_ENUM[muscle];
        return group ? MUSCLE_LABELS[group] : readableSlug(muscle);
      }))],
    } }) };
  });
}

export function resolveMovements(layout: WeekLayout, choices: MovementSelections, catalog: readonly CatalogMovement[],
  raw: Record<string, unknown>, avoid: readonly Trigger[]) {
  const draft = structuredClone(layout);
  const review = draft.movementReview;
  if (!review || choices.length !== review.length) return null;
  const available = [...catalog];
  const allowed = availableFor(raw, avoid);
  const additions: AdditionRequest[] = [];
  for (const { slug, addition } of review) {
    const choice = choices.find((item) => item.slug === slug)?.choice;
    const targets = occurrences(draft).filter((part) => part.slug === slug);
    if (!choice || !targets.length) return null;
    let move = catalog.find((entry) => entry.slug === choice);
    if (choice === "add") {
      const ref = addition && eligibleAddition(slug, addition, targets);
      if (!ref || !addition || !allowed(ref)) return null;
      const key = `coach-${slug}`;
      move = { ...ref, id: key, slug: key, displayName: addition.name };
      if (matches(addition.name, available).some((entry) => entry.slug !== key)) return null;
      additions.push({ slug: key, addition });
      available.push(move);
    }
    if (!move || !allowed(move) || targets.some((target) => "intervals" in target ? !move.modality :
      movementUsesTimedHold(move.slug) && !target.seconds)) return null;
    for (const part of targets) {
      part.slug = move.slug;
      if (choice !== "add") {
        // Do not transfer an absolute weight or a technique cue to another exercise.
        if (!("intervals" in part) && part.load && !/^RIR /i.test(part.load)) delete part.load;
        delete part.notes;
      }
    }
    if (draft.racePractice && "partSlug" in draft.racePractice && draft.racePractice.partSlug === slug) draft.racePractice.partSlug = move.slug;
  }
  delete draft.movementReview;
  return { draft, catalog: available, additions };
}
