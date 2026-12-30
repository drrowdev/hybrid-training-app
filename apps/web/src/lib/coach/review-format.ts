import { decisionModalities, fullBodyMetrics } from "./coach-decisions";
import { DAYS } from "./plan-eval";
import { BASES, ROLES } from "./roadmap-candidate";
import { DETAIL_WEEKS } from "./planning-horizon";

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
const otherSports = choice(decisionModalities.filter((key) => key !== "strength"));
const strengthFrequency = {
  coverage: { ...choice(["fullBody", "unrestricted"]), description: "Full-body requires lower body, press and pull in each qualifying session. Use unrestricted for splits or unspecified coverage." },
  metric: choice(["trainingDays", "sessions"]), sets: { ...nullable(floor), description: "Working sets per full-body session only; otherwise null." }, day,
};
const exercise = { modality, day, sets: nullable(floor), reps: { anyOf: [floor, { ...text, description: "Ascending whole-number range, e.g. 6-8" }, { type: "null" }] },
  restSeconds: nullable({ ...integer, description: "Non-negative seconds; 0 means immediate, null means unspecified." }) };
const loadKg = nullable({ type: "number" });
const exactDose = { trainingDay: nullable(floor), loadKg,
  setPlan: { ...nullable(list(object({ reps: floor, loadKg }))),
    description: "Exact strength movement only. All working sets in order instead of sets, reps and loadKg. Otherwise null." } };
// Distinct leading keys disambiguate strict anyOf branches. Omit inapplicable
// fields entirely: a weekly frequency cannot carry a rest prescription.
const decision = (repair = false) => ({ anyOf: [
  object({ metric: choice(["minutes", "sessions", "trainingDays", "longestMetres"]), modality: otherSports, day, ...common }),
  object({ day, metric: choice([...fullBodyMetrics, "trainingDays", "sessions", "minutes"]), modality: choice(["strength"]),
    sets: strengthFrequency.sets, ...common }),
  object({ modality: choice(["bike"]), metric: choice(["supportMinutes", "longRide"]), ...common }),
  object({ slug: text, metric: choice(["movement"]), then: nullable(text), ...exercise,
    ...(repair ? exactDose : {}), ...common }),
  object({ then: text, metric: choice(["sequence"]), slug: text, ...exercise, ...common }),
] });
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
const weeklyTarget = { anyOf: [integer, list(nullable(integer)), { type: "null" }] };
const programme = {
  id: text,
  phases: list(object({
    id: text, from: text, until: text, role: choice(ROLES), basis, objective: text,
    targets: object(Object.fromEntries(decisionModalities.map((key) => [key, weeklyTarget]))),
    longRide: weeklyTarget, longestSwimMetres: { ...weeklyTarget,
      description: "Longest whole swim workout in metres: endpoint or weekly array. Null for external swimming." },
    protect: nullable(list(modality)),
    raceFocus: nullable(object({ source: text, why: text })), commitments: list(decision()),
  })),
  doses: list(object({ event: text, modality, minimum: doseRef, recommended: doseRef, basis, why: text })),
  assumptions: list(text), tradeoffs: list(text),
};
// Dates, sport and rationale belong to the decision, not every measurement.
const measure = { minimum: floor, timing: common.timing };
const movement = { day, sets: exercise.sets, reps: exercise.reps, restSeconds: exercise.restSeconds, ...measure };
const checkTypes = {
  minutes: object({ metric: choice(["minutes"]), day, ...measure }),
  frequency: object({ slotMinutes: nullable(floor), metric: choice(["sessions", "trainingDays"]), day, ...measure }),
  movement: object({ slug: text, metric: choice(["movement"]), then: nullable(text), ...movement, ...exactDose }),
  sequence: object({ then: text, metric: choice(["sequence"]), slug: text, ...movement }),
};
const checks = (extra?: Schema, strength = false) => list({ anyOf: [
  ...(extra ? [extra] : []), ...Object.keys(checkTypes).filter((key) => !strength || key !== "frequency").map((key) => ({ $ref: `#/$defs/${key}` })),
] });
const week = choice(Array.from({ length: DETAIL_WEEKS }, (_, i) => `W${i + 1}`));
const reason = { $ref: "#/$defs/rationale" };
// Distinct leading keys for strict anyOf; select the sport before its checks.
const prescription = { anyOf: [
  object({ modality: choice(["strength"]), from: week, until: week,
    frequency: { anyOf: [object({ ...strengthFrequency, slotMinutes: nullable(floor), ...measure }),
      object({ defer: { ...text, description: "Explain why the count is unknown or identify the group already setting it for these weeks. Not shown to the athlete." } })] },
    rationale: reason, checks: checks(undefined, true) }),
  object({ from: week, modality: choice(["swim"]), until: week, rationale: reason,
    checks: checks(object({ minimum: floor, metric: choice(["longestMetres"]), timing: common.timing })) }),
  object({ until: week, modality: choice(["bike"]), from: week, rationale: reason,
    checks: checks(object({ timing: common.timing, metric: choice(["supportMinutes", "longRide"]), minimum: floor })) }),
  object({ rationale: reason, modality: choice(decisionModalities.filter((key) => !["strength", "swim", "bike"].includes(key))),
    from: week, until: week, checks: checks() }),
  object({ mode: choice(["pause", "optional"]), modality, from: week, until: week, why: text, review: text }),
] };
const page = { prescriptions: list({ $ref: "#/$defs/prescription" }) };
const { decision: choiceOfAction, ...explanation } = advice;
const schemas = {
  assessment: object({ ...programme, assessment: object({ ...findings, ...advice }) }),
  athlete: object(findings),
  strategy: object({ decision: choiceOfAction, direction: text, ...page, ...explanation,
    bySport: list(object({ modality, explanation: text, observe: nullable(object({ week, criterion: text })) })) }),
  strategy_page: object(page),
  programme: object(programme),
  programme_correction: object({ ...programme, assessment: object(advice) }),
  overlap_repair: object({ omit: list(object({ ref: integer, from: week, until: week })) }),
  minimum_repair: object({ repairs: list(object({ ref: text, minimum: nullable(floor) })) }),
  commitment_repair: object({ repairs: list(object({ ref: text, commitment: decision(true) })) }),
};
export type ReviewFormat = keyof typeof schemas;

export function reviewFormat(name: ReviewFormat) {
  const schema = name === "athlete" || name === "minimum_repair" || name === "overlap_repair" ? schemas[name] :
    { ...schemas[name], $defs: name === "strategy_page" || name === "strategy" ? { prescription, rationale, ...checkTypes }
      : name === "commitment_repair" ? { rationale } : { rationale, dose } };
  return strictFormat(name, schema);
}

export function strictFormat(name: ReviewFormat | "head_coach", schema: Schema) {
  return { format: { type: "json_schema", name, strict: true, schema } };
}
