import { decisionModalities } from "./coach-decisions";
import { weekMetrics } from "./prescriptions";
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
// Dates, sport and rationale belong to the decision, not every measurement.
const measure = { minimum: floor, timing: common.timing };
const movement = { day, sets: exercise.sets, reps: exercise.reps, restSeconds: exercise.restSeconds, ...measure };
const checks = { anyOf: [
  object({ metric: choice(["minutes", "longestMetres"]), day, ...measure }),
  object({ slotMinutes: nullable(floor), metric: choice(["sessions", "trainingDays", "splitSessions"]), day, ...measure }),
  object({ sets: nullable(floor), metric: choice(["fullBodySessions"]), slotMinutes: floor, day, ...measure }),
  object({ timing: common.timing, metric: choice(["supportMinutes", "longRide"]), minimum: floor }),
  object({ slug: text, metric: choice(["movement"]), then: nullable(text), ...movement }),
  object({ then: text, metric: choice(["sequence"]), slug: text, ...movement }),
] };
const prescription = { anyOf: [
  object({ checks: list(checks), modality, from: text, until: text, rationale }),
  object({ mode: choice(["pause", "optional"]), modality, from: text, until: text, why: text, review: text }),
] };
const page = {
  prescriptions: list({ $ref: "#/$defs/prescription" }),
  more: { type: "boolean", description: "Default false. Finish all sports and weeks here. True only for unfinished work at the response length limit." },
};
const schemas = {
  assessment: object({ ...programme, assessment: object({ ...findings, ...advice }) }),
  athlete: object(findings),
  strategy: object({ direction: text, ...advice, weeklyDecisions: { ...list(object({ modality, weekStart: text,
    metric: choice(weekMetrics), minimum: integer })),
    description: "One primary measure per changed or explicitly promised sport-week and each returnWeek. Monday dates. Positive minimum except 0 for pause or optional. Strength uses frequency, not minutes. Exclude external and unchanged work. Empty for keep or ask." } }),
  strategy_page: object(page),
  programme: object(programme),
  programme_correction: object({ ...programme, assessment: object(advice) }),
  overlap_repair: object({ omit: list(object({ ref: integer, from: text, until: text })) }),
  minimum_repair: object({ repairs: list(object({ ref: text, minimum: nullable(floor) })) }),
  commitment_repair: object({ repairs: list(object({ ref: text, commitment: decision })) }),
};
export type ReviewFormat = keyof typeof schemas;

export function reviewFormat(name: ReviewFormat) {
  const schema = name === "athlete" || name === "strategy" || name === "minimum_repair" || name === "overlap_repair" ? schemas[name] :
    { ...schemas[name], $defs: name === "strategy_page" ? { prescription }
      : name === "commitment_repair" ? { rationale } : { rationale, dose } };
  return { format: { type: "json_schema", name, strict: true, schema } };
}
