import { decisionModalities } from "./coach-decisions";
import { DAYS } from "./plan-eval";
import { BASES, ROLES } from "./roadmap-candidate";

// Azure strict outputs require every property, including optional fields.
// Null omits a field; only an explicit zero-minute swim implies zero distance.
type Schema = Record<string, unknown>;
const object = (properties: Record<string, Schema>) => ({
  type: "object", properties, required: Object.keys(properties), additionalProperties: false,
});
const list = (items: Schema) => ({ type: "array", items });
const choice = (values: readonly string[]) => ({ type: "string", enum: values });
const nullable = (schema: Schema) => ({ anyOf: [schema, { type: "null" }] });
const text = { type: "string" };
const integer = { type: "integer" };
const modality = choice(decisionModalities);
const basis = choice(BASES);
const rationale = object({ why: text, expected: text, review: text, tradeoff: nullable(text) });
// Azure's strict schema subset does not support numeric minimum. Keep the
// runtime check authoritative and distinguish no floor from a positive dose.
const floor = { ...integer, description: "Positive whole number, at least 1. For no minimum omit the commitment, not a zero." };
const common = { minimum: floor, timing: choice(["weekly", "phaseEnd"]), rationale: { $ref: "#/$defs/rationale" } };
const day = nullable(choice(DAYS));
const exercise = { modality, day, sets: nullable(floor), reps: { anyOf: [floor, { ...text, description: "Ascending whole-number range, e.g. 6-8" }, { type: "null" }] },
  restSeconds: nullable({ ...integer, description: "Non-negative seconds; 0 means immediate, null means unspecified." }) };
// Distinct leading keys disambiguate strict anyOf branches. Omit inapplicable
// fields entirely: a weekly frequency cannot carry a rest prescription.
const decision = { anyOf: [
  object({ metric: choice(["minutes", "sessions", "trainingDays", "longestMetres"]), modality, day, ...common }),
  object({ day, metric: choice(["fullBodySessions"]), modality: choice(["strength"]), sets: nullable(floor), ...common }),
  object({ modality: choice(["bike"]), metric: choice(["supportMinutes", "longRide"]), ...common }),
  object({ slug: text, metric: choice(["movement"]), then: nullable(text), ...exercise, ...common }),
  object({ then: text, metric: choice(["sequence"]), slug: text, ...exercise, ...common }),
] };
const dose = object({ peakWeekMinutes: nullable(integer), sessionsPerWeek: nullable(integer), longestSessionMinutes: nullable(integer) });
const doseRef = { $ref: "#/$defs/dose" };
const findings = { strengths: text, priorities: text, reasoning: text };
const advice = {
  decision: choice(["keep", "ask", "revise"]),
  recommendation: text, rationale: text, reassess: text,
  bySport: list(object({ modality, explanation: text })),
  question: { ...nullable(text), description: "One question for ask. Must be null for keep or revise." },
  raceActions: list(object({ source: text, choice: choice(["practice", "observe"]) })),
  returnReasons: list(object({ modality, baselineWeek: text, reason: text, alternative: text, reassess: text })),
};
const programme = {
  id: text,
  phases: list(object({
    id: text, from: text, until: text, role: choice(ROLES), basis, objective: text,
    targets: object(Object.fromEntries(decisionModalities.map((key) => [key, nullable(integer)]))),
    longRide: nullable(integer), longestSwimMetres: { ...nullable(integer),
      description: "Coach-planned swimming: total workout metres at phase end, 0 for zero swim minutes. Null for external swimming." },
    protect: nullable(list(modality)),
    raceFocus: nullable(object({ source: text, why: text })), commitments: list(decision),
  })),
  doses: list(object({ event: text, modality, minimum: doseRef, recommended: doseRef, basis, why: text })),
  assumptions: list(text), tradeoffs: list(text),
};
// Azure's strict subset does not support maxItems. Fixed nullable slots
// bound each delivery without repeating the decision schema for every row.
export const prescriptionSlots = Array.from({ length: 12 }, (_, i) => `item${i + 1}`);
// Require an explicit choice of lifting content rather than letting a
// generic session count stand for a full-body prescription.
const strategyDecision = { anyOf: [
  object({ metric: choice(["minutes", "sessions", "trainingDays", "longestMetres"]), modality: choice(decisionModalities.filter((key) => key !== "strength")), day, ...common }),
  object({ timing: common.timing, metric: choice(["minutes", "trainingDays", "splitSessions"]), modality: choice(["strength"]), day,
    minimum: floor, rationale: common.rationale }),
  ...decision.anyOf.slice(1),
] };
const prescription = { anyOf: [
  object({ check: strategyDecision, from: text, until: text, slotMinutes: nullable(floor) }),
  object({ mode: choice(["pause", "optional"]), modality, from: text, until: text, why: text, review: text }),
  { type: "null" },
] };
const page = {
  prescriptions: object(Object.fromEntries(prescriptionSlots.map((key) => [key, { $ref: "#/$defs/prescription" }]))),
  more: { type: "boolean" },
};
const schemas = {
  assessment: object({ ...programme, assessment: object({ ...findings, ...advice }) }),
  athlete: object(findings),
  strategy: object({ direction: text, ...advice, ...page }),
  strategy_page: object(page),
  programme: object(programme),
  programme_correction: object({ ...programme, assessment: object(advice) }),
  overlap_repair: object({ omit: list(object({ ref: integer, from: text, until: text })) }),
  minimum_repair: object({ repairs: list(object({ ref: text, minimum: nullable(floor) })) }),
  commitment_repair: object({ repairs: list(object({ ref: text, commitment: decision })) }),
};
export type ReviewFormat = keyof typeof schemas;

export function reviewFormat(name: ReviewFormat) {
  const schema = name === "athlete" || name === "minimum_repair" || name === "overlap_repair" ? schemas[name] :
    { ...schemas[name], $defs: name === "strategy" || name === "strategy_page" ? { rationale, prescription }
      : name === "commitment_repair" ? { rationale } : { rationale, dose } };
  return { format: { type: "json_schema", name, strict: true, schema } };
}
