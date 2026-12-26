import { z } from "zod";
import { commitment, decisionFields, type Commitment } from "./coach-decisions";
import { sportLabel } from "./focus";
import type { RoadmapCandidate } from "./roadmap-candidate";

type Row = Record<string, unknown>;
const row = (value: unknown): value is Row => !!value && typeof value === "object" && !Array.isArray(value);
const keys = decisionFields.keyof().options;

// The wire schema shares these fields across variants to stay within Azure's
// property limit. Stored commitments and older checkpoints remain flat.
function flatDecision(value: unknown) {
  if (!row(value)) return value;
  const { rationale, ...fields } = value;
  // Resolve the two independent choices before validation and repair.
  // A generic day count in an older plan never implies whole-body work.
  if (fields.modality === "strength" && (fields.metric === "trainingDays" || fields.metric === "sessions") &&
    (fields.coverage === "fullBody" || fields.coverage === "unrestricted")) {
    if (fields.coverage === "fullBody") fields.metric = fields.metric === "trainingDays" ? "fullBodyDays" : "fullBodySessions";
    delete fields.coverage;
  }
  if (typeof fields.reps === "string" && /^[1-9]\d*$/.test(fields.reps)) fields.reps = Number(fields.reps);
  if (Array.isArray(fields.setPlan)) fields.setPlan = fields.setPlan.map((set) => {
    if (!row(set) || set.loadKg !== null) return set;
    const copy = { ...set };
    delete copy.loadKg;
    return copy;
  });
  if (rationale === undefined) return fields;
  if (!row(rationale) || Object.keys(rationale).some((key) => !["why", "expected", "review", "tradeoff"].includes(key) || key in fields)) return value;
  return { ...fields, ...rationale };
}

function read(value: unknown) {
  if (!row(value)) return commitment.safeParse(value);
  const fields = Object.entries(value).filter(([key, field]) => field !== null ||
    !keys.some((name) => name === key && decisionFields.shape[name].isOptional()));
  return commitment.safeParse(Object.fromEntries(fields));
}

export const wireCommitment = z.preprocess((value) => {
  const flat = flatDecision(value);
  return row(flat) ? Object.fromEntries(Object.entries(flat).filter(([, field]) => field !== null)) : flat;
}, commitment);

function invalidPatch(code: "json" | "shape" | "reference" | "changed", item?: RepairItem, field = "commitment") {
  console.warn(JSON.stringify({ event: "coach_commitment_validation", attempt: 2, count: 1,
    failures: [{ phase: item?.phase, index: item?.index, field, code }] }));
  return null;
}

export type RepairItem = {
  phase: number; index: number; ref: string;
  fields: Partial<Record<Exclude<keyof Commitment, "setPlan">, string | number>> & Pick<Commitment, "setPlan">;
  errors: { field: string; code: string }[];
};

/** Retain only known scalar fields and validated ordered sets. Never forward or log unknown provider keys,
 * raw exception messages, or the surrounding model response. */
export function splitCommitments(value: unknown, phase: number, invalid: RepairItem[]) {
  const valid: Commitment[] = [];
  const items = Array.isArray(value) ? value : [value];
  items.forEach((wire, index) => {
    const item = flatDecision(wire);
    const parsed = read(item);
    if (parsed.success) {
      valid.push(parsed.data);
      return;
    }
    const fields: RepairItem["fields"] = {};
    if (row(item)) for (const name of keys) {
      const field = item[name];
      if (name === "setPlan") {
        const plan = decisionFields.shape.setPlan.safeParse(field);
        if (plan.success && plan.data) fields.setPlan = plan.data;
      } else if (typeof field === "number" || typeof field === "string") fields[name] = field;
    }
    const errors = parsed.error.issues.map((issue) => ({
      field: keys.find((key) => key === issue.path[0]) ?? "commitment", code: issue.code,
    }));
    invalid.push({ phase, index, ref: `c${invalid.length}`, fields, errors });
  });
  return valid;
}

export function logInvalid(items: RepairItem[], attempt: number) {
  const failures = items.flatMap(({ phase, index, errors }) => errors.map(({ field, code }) => ({ phase, index, field, code })));
  console.warn(JSON.stringify({ event: "coach_commitment_validation", attempt, count: failures.length, failures: failures.slice(0, 12) }));
}

const patch = z.object({ repairs: z.array(z.object({ ref: z.string(), commitment: z.unknown() }).strict()) }).strict();

export function onlyMinima(items: RepairItem[]) {
  return items.length > 0 && items.every(({ errors }) => errors.length > 0 && errors.every(({ field }) => field === "minimum"));
}

const minima = z.object({ repairs: z.array(z.object({
  ref: z.string(), minimum: decisionFields.shape.minimum.positive().nullable(),
}).strict()) }).strict();

/** Never round a zero up to one session. A confirmed absence of a floor
 * stays visible as a tradeoff, not a check that always passes. */
function repairMinima(candidate: RoadmapCandidate, items: RepairItem[], raw: unknown, hasStrategyChecks: boolean): RoadmapCandidate | null {
  const parsed = minima.safeParse(raw);
  if (!parsed.success || parsed.data.repairs.length !== items.length) return invalidPatch("shape");
  const byRef = new Map(parsed.data.repairs.map(({ ref, minimum }) => [ref, minimum]));
  if (byRef.size !== items.length) return invalidPatch("reference");
  const phases = structuredClone(candidate.phases);
  const notes: string[] = [];
  const omitted = new Map<number, number>();
  for (const item of items) {
    const phase = phases[item.phase];
    const minimum = byRef.get(item.ref);
    if (!phase || minimum === undefined) return invalidPatch("reference", item);
    const skipped = omitted.get(item.phase) ?? 0;
    if (minimum === null) {
      const { minimum: original, ...fields } = item.fields;
      const rest = decisionFields.omit({ minimum: true }).safeParse(fields);
      if (original !== 0 || !rest.success || fields.setPlan) return invalidPatch("shape", item, "minimum");
      const { modality, why, expected, review, tradeoff } = rest.data;
      notes.push([`${phase.from} · ${sportLabel(modality)}:`, why, expected, tradeoff, review].filter(Boolean).join(" "));
      omitted.set(item.phase, skipped + 1);
      continue;
    }
    const fixed = commitment.safeParse({ ...item.fields, minimum });
    if (!fixed.success) return invalidPatch("shape", item, "minimum");
    (phase.commitments ??= []).splice(item.index - skipped, 0, fixed.data);
  }
  if (!hasStrategyChecks && !phases.some((phase) => phase.commitments?.length)) return invalidPatch("shape");
  return { ...candidate, phases, ...(notes.length ? { tradeoffs: [...(candidate.tradeoffs ?? []), ...notes] } : {}) };
}

/** Insert by original position, never model-supplied phase indices. No partial
 * patch, duplicate reference, extra edit or arbitrary phase replacement. */
export function applyCommitmentRepair(candidate: RoadmapCandidate, items: RepairItem[], text: string, hasStrategyChecks = false): RoadmapCandidate | null {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return invalidPatch("json"); }
  if (onlyMinima(items)) return repairMinima(candidate, items, raw, hasStrategyChecks);
  const parsed = patch.safeParse(raw);
  if (!parsed.success || parsed.data.repairs.length !== items.length || JSON.stringify(parsed.data).includes("{{")) return invalidPatch("shape");
  const byRef = new Map(parsed.data.repairs.map((entry) => [entry.ref, entry.commitment]));
  if (byRef.size !== items.length) return invalidPatch("reference");
  const phases = structuredClone(candidate.phases);
  for (const item of items) {
    const phase = phases[item.phase];
    if (!phase || !byRef.has(item.ref)) return invalidPatch("reference", item);
    const invalid: RepairItem[] = [];
    const fixed = splitCommitments([byRef.get(item.ref)], item.phase, invalid)[0];
    if (!fixed) {
      logInvalid(invalid.map((entry) => ({ ...entry, index: item.index })), 2);
      return null;
    }
    // Formatting repair cannot weaken a valid promise or change its scope.
    const plan = item.fields.setPlan;
    if (item.errors.some((issue) => issue.field === "setPlan") ||
      JSON.stringify(plan) !== JSON.stringify(fixed.setPlan)) return invalidPatch("changed", item, "setPlan");
    if (plan) {
      const { sets, reps, loadKg } = item.fields;
      if (!commitment.safeParse({ ...fixed, sets, reps, loadKg }).success) return invalidPatch("changed", item, "setPlan");
    }
    for (const key of keys) {
      if (key === "setPlan" || (fixed.setPlan && (key === "sets" || key === "reps" || key === "loadKg"))) continue;
      const prior = item.fields[key];
      if (item.errors.some((issue) => issue.field === key)) continue;
      const field = decisionFields.shape[key].safeParse(prior);
      if (field.success && field.data !== fixed[key]) return invalidPatch("changed", item, key);
    }
    (phase.commitments ??= []).splice(item.index, 0, fixed);
  }
  return { ...candidate, phases };
}
