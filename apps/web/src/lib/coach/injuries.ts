import { AFFECTED_SIDES, limitationFormSchema, type AffectedSide, type LimitationFormInput } from "@/lib/limitations/schema";
import { ALL_MUSCLE_GROUPS } from "@/lib/muscle/muscle-groups";
import { REGIONS, REGION_LABELS, type Region } from "@/lib/settings/limitations-constants";
import type { CatalogMovement } from "./session-parts";
import { triggeredBy, type Trigger } from "./triggers";

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);

export const SEVERITIES = ["mild", "moderate", "severe"] as const;
export type Severity = (typeof SEVERITIES)[number];
export { AFFECTED_SIDES, REGIONS };
export type { AffectedSide, Region };
/** The muscle groups an injury can be in: the app's own list, the one its injuries page offers. */
export const MUSCLES: readonly string[] = ALL_MUSCLE_GROUPS;

/** An injury on the athlete's list in the app: a `limitations` row that has not been resolved. */
export type ActiveInjury = { id: string; region: Region | null; kind: string; severity: Severity; side: AffectedSide | null; muscles: string[]; startedOn: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SIDE_WORD: Record<AffectedSide, string> = { left: "left ", right: "right ", bilateral: "both sides, " };

/** Where an injury is, as the athlete would say it: the side and the region, or the muscles when it has no region. */
export function injuryArea(input: { region: string | null; side?: AffectedSide | null; muscles?: readonly string[] }): string {
  const where = input.region && input.region in REGION_LABELS ? REGION_LABELS[input.region as Region].toLowerCase() : (input.muscles ?? []).join(", ");
  return `${input.side ? SIDE_WORD[input.side] : ""}${where}`.trim();
}

const clean = (value: string): string => value.trim().replace(/\s+/g, " ");
const lowerFirst = (value: string): string => (/^[A-Z][a-z]/.test(value) ? `${value[0]!.toLowerCase()}${value.slice(1)}` : value);

/** What an injury is called on the list, which shows it by this: where it is and what it is, such as "Knee strain". */
export function injuryKind(region: Region, what: string): string {
  const text = `${REGION_LABELS[region].toLowerCase()} ${clean(what)}`;
  return `${text[0]!.toUpperCase()}${text.slice(1)}`;
}

/**
 * What an injury is called to the athlete: its side and what the list calls it, such as "left knee strain". A name that does not say where it is ("strain", "ACL tear") is given where, from the region the list holds it in.
 */
export function injuryName(input: { region: string | null; side?: AffectedSide | null; muscles?: readonly string[]; kind?: string }): string {
  const kind = clean(input.kind ?? "");
  if (kind === "") return injuryArea(input);
  const region = input.region && input.region in REGION_LABELS ? REGION_LABELS[input.region as Region].toLowerCase() : null;
  const says = region !== null && region.split(/[\s/]+/).some((word) => word.length > 3 && kind.toLowerCase().includes(word));
  if (region !== null && !says) return `${injuryArea(input)} ${lowerFirst(kind)}`;
  return `${input.side ? SIDE_WORD[input.side] : ""}${lowerFirst(kind)}`;
}

/** What an injury on the list is called to the model that reads the athlete's words: a short ref, since the row's own id is not for it. */
export const injuryRef = (index: number): string => `L${index + 1}`;

/** The injuries on the athlete's list, from the `limitations` rows of their export. */
export function activeInjuriesOf(raw: Row): ActiveInjury[] {
  const out: ActiveInjury[] = [];
  for (const row of Array.isArray(raw["limitations"]) ? raw["limitations"] : []) {
    if (!isRow(row) || row["resolved_at"] !== null && row["resolved_at"] !== undefined) continue;
    const { id, severity } = row;
    if (typeof id !== "string" || !UUID.test(id) || !SEVERITIES.includes(severity as Severity)) continue;
    const region = typeof row["region"] === "string" && (REGIONS as readonly string[]).includes(row["region"]) ? (row["region"] as Region) : null;
    const side = AFFECTED_SIDES.find((entry) => entry === row["affected_side"]) ?? null;
    const muscles = Array.isArray(row["affected_muscles"]) ? row["affected_muscles"].filter((entry): entry is string => typeof entry === "string") : [];
    out.push({ id, region, kind: typeof row["kind"] === "string" ? row["kind"] : "", severity: severity as Severity, side, muscles, startedOn: typeof row["started_at"] === "string" ? row["started_at"].slice(0, 10) : "" });
  }
  return out;
}

/**
 * What the coach may not prescribe because of the injuries on the athlete's list in the app: a movement that loads the region of an injury, or any of its muscles, as the app's own planner holds it. The athlete's list is the one home of their
 * injuries; the coach reads it as it is.
 */
export function avoidFromInjuries(injuries: readonly ActiveInjury[]): Trigger[] {
  return injuries.flatMap((injury) => (injury.region === null && injury.muscles.length === 0 ? [] : [{
    label: injuryName(injury),
    ...(injury.region ? { regions: [injury.region] } : {}),
    ...(injury.muscles.length > 0 ? { muscles: injury.muscles } : {}),
  }]));
}

/** An injury the athlete told the coach of: where, in what, how bad, and what it is. */
export type InjuryTell = { kind: "injury"; what: string; region: Region; muscles: string[]; severity: Severity; side?: AffectedSide; notes?: string };
/** An injury on their list that is better or worse. `area` is what the list calls it, which the reading fills in. */
export type InjuryChangeTell = { kind: "injury-change"; id: string; severity: Severity; area?: string };
/** An injury on their list that has healed. */
export type InjuryResolvedTell = { kind: "injury-resolved"; id: string; area?: string };
export type InjuryTells = InjuryTell | InjuryChangeTell | InjuryResolvedTell;
export const isInjuryTell = (tell: { kind: string }): tell is InjuryTells => tell.kind === "injury" || tell.kind === "injury-change" || tell.kind === "injury-resolved";

/** The row it makes on the injuries list: the input that list's own form takes. An injury in a joint, the knee, is a row with its region and no muscle, which the form takes as well. */
export const limitationInputOf = (tell: InjuryTell): LimitationFormInput => ({
  kind: injuryKind(tell.region, tell.what), severity: tell.severity, region: tell.region, affectedMuscles: tell.muscles, affectedMovementIds: [], allowedMovementIds: [], affectedSide: tell.side ?? null, notes: tell.notes ?? null,
});

/** Why an injury cannot be put on the list, in plain words, or null when it can: the list's own form holds it to the same things. */
export function injuryProblem(tell: InjuryTell, held: readonly ActiveInjury[]): string | null {
  if (clean(tell.what) === "") return "Say what the injury is, such as a strain.";
  if (!REGIONS.includes(tell.region)) return `An injury is in one of ${REGIONS.map((region) => REGION_LABELS[region].toLowerCase()).join(", ")}.`;
  if (!SEVERITIES.includes(tell.severity)) return "Say whether it is mild, moderate or severe.";
  const parsed = limitationFormSchema.safeParse(limitationInputOf(tell));
  if (!parsed.success) return "That isn't an injury the app can record.";
  const same = held.find((injury) => injury.region === tell.region && injury.side === (tell.side ?? null) && injury.kind.trim().toLowerCase() === injuryKind(tell.region, tell.what).toLowerCase());
  return same ? `${injuryName(same)} is already on your list.` : null;
}

/** The movements an injury leaves out of the athlete's training: those that load its region or any of its muscles, the ones it loads most directly first. */
export function injuryReach(input: { region: string | null; muscles: readonly string[] }, catalog: readonly CatalogMovement[]): string[] {
  const hits = catalog.flatMap((movement) => {
    const facts = { slug: movement.slug, pattern: movement.pattern, ...(movement.primaryRegion ? { primaryRegion: movement.primaryRegion } : {}), ...(movement.secondaryRegions ? { secondaryRegions: movement.secondaryRegions } : {}), ...(movement.primaryMuscles ? { primaryMuscles: movement.primaryMuscles } : {}), ...(movement.secondaryMuscles ? { secondaryMuscles: movement.secondaryMuscles } : {}) };
    if (triggeredBy(facts, [{ label: "injury", ...(input.region ? { regions: [input.region] } : {}), muscles: input.muscles }]) === null) return [];
    const direct = (input.region !== null && movement.primaryRegion === input.region) || (movement.primaryMuscles ?? []).some((muscle) => input.muscles.includes(muscle));
    return [{ name: movement.displayName, direct }];
  });
  return hits.sort((a, b) => Number(b.direct) - Number(a.direct) || a.name.localeCompare(b.name)).map((hit) => hit.name);
}
