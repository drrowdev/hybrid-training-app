import { decisionMetrics, decisionModalities } from "./coach-decisions";
import { DAYS } from "./plan-eval";
import { BASES, ROLES } from "./roadmap-candidate";

// Azure strict outputs require every property, including optional fields.
// Null is the wire representation of an omitted value, never a zero target.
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
const decision = object({
  modality, metric: choice(decisionMetrics), minimum: integer, timing: choice(["weekly", "phaseEnd"]),
  why: text, expected: text, review: text, tradeoff: nullable(text), day: nullable(choice(DAYS)),
  slug: nullable(text), then: nullable(text), sets: nullable(integer), reps: { anyOf: [integer, text, { type: "null" }] }, restSeconds: nullable(integer),
});
const dose = object({ peakWeekMinutes: nullable(integer), sessionsPerWeek: nullable(integer), longestSessionMinutes: nullable(integer) });
const assessment = object({
  id: text,
  assessment: object({
    strengths: text, priorities: text, reasoning: text, decision: choice(["keep", "ask", "revise"]),
    recommendation: text, rationale: text, reassess: text, question: nullable(text),
    raceActions: list(object({ source: text, choice: choice(["practice", "observe"]) })),
    returnReasons: list(object({ modality, baselineWeek: text, reason: text, alternative: text, reassess: text })),
  }),
  phases: list(object({
    id: text, from: text, until: text, role: choice(ROLES), basis, objective: text,
    targets: object(Object.fromEntries(decisionModalities.map((key) => [key, nullable(integer)]))),
    longRide: nullable(integer), longestSwimMetres: nullable(integer), protect: nullable(list(modality)),
    raceFocus: nullable(object({ source: text, why: text })), commitments: list(decision),
  })),
  doses: list(object({ event: text, modality, minimum: dose, recommended: dose, basis, why: text })),
  assumptions: list(text), tradeoffs: list(text),
});
const schemas = {
  assessment,
  commitment_repair: object({ repairs: list(object({ ref: text, commitment: decision })) }),
};
export type ReviewFormat = keyof typeof schemas;

export function reviewFormat(name: ReviewFormat) {
  return { format: { type: "json_schema", name, strict: true, schema: schemas[name] } };
}
