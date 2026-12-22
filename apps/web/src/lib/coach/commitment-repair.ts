import { z } from "zod";
import { commitment, decisionFields, type Commitment } from "./coach-decisions";
import type { RoadmapCandidate } from "./roadmap-candidate";

type Row = Record<string, unknown>;
const row = (value: unknown): value is Row => !!value && typeof value === "object" && !Array.isArray(value);
const keys = decisionFields.keyof().options;

// The wire schema shares these fields across variants to stay within Azure's
// property limit. Stored commitments and older checkpoints remain flat.
function flatDecision(value: unknown) {
  if (!row(value) || !row(value.rationale)) return value;
  const { rationale, ...fields } = value;
  if (Object.keys(rationale).some((key) => !["why", "expected", "review", "tradeoff"].includes(key) || key in fields)) return value;
  return { ...fields, ...rationale };
}

function read(value: unknown) {
  if (!row(value)) return commitment.safeParse(value);
  const fields = Object.entries(value).filter(([key, field]) => field !== null ||
    !keys.some((name) => name === key && decisionFields.shape[name].isOptional()));
  return commitment.safeParse(Object.fromEntries(fields));
}

function invalidPatch(code: "json" | "shape" | "reference" | "changed", item?: RepairItem, field = "commitment") {
  console.warn(JSON.stringify({ event: "coach_commitment_validation", attempt: 2, count: 1,
    failures: [{ phase: item?.phase, index: item?.index, field, code }] }));
  return null;
}

export type RepairItem = {
  phase: number; index: number; ref: string;
  fields: Record<string, string | number>;
  errors: { field: string; code: string }[];
};

/** Retain only known scalar fields. Never forward or log unknown provider keys,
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
      if (typeof field === "number" || typeof field === "string") fields[name] = field;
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

/** Insert by original position, never model-supplied phase indices. No partial
 * patch, duplicate reference, extra edit or arbitrary phase replacement. */
export function applyCommitmentRepair(candidate: RoadmapCandidate, items: RepairItem[], text: string): RoadmapCandidate | null {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return invalidPatch("json"); }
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
    for (const key of keys) {
      const prior = item.fields[key];
      if (item.errors.some((issue) => issue.field === key)) continue;
      const field = decisionFields.shape[key].safeParse(prior);
      if (field.success && field.data !== fixed[key]) return invalidPatch("changed", item, key);
    }
    (phase.commitments ??= []).splice(item.index, 0, fixed);
  }
  return { ...candidate, phases };
}
