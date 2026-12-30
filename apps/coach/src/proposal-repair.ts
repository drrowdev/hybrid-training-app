import { z } from "zod/v4";

type Rule = "json" | "phase_order" | "goal_date" | "revision_evidence" | "block_dates" | "unavailable" | "double" | "session_limit"
  | "step_minutes" | "duplicate_session" | "lift_sport" | "lift_selection" | "lift_dose" | "lift_cue" | "weekly_limit" | "season_review"
  | "empty_week" | "empty_phase" | "priority_omitted" | "schedule_mismatch" | "open_question" | "repair_shape";

/** Only violations of the model's contract are repairable, not provider or application errors. */
export class ProposalError extends Error {
  constructor(readonly code: Rule, message: string, readonly path: PropertyKey[] = []) { super(message); }
}

export function parseModelText(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError) throw new ProposalError("json", "The model did not return valid JSON.");
    throw error;
  }
}

// Like S×C's commitment repair, report only known fields and fixed issue codes. Even keys can contain private text.
const fields = new Set([
  "decision", "message", "followUp", "proposal", "milestones", "through", "focus", "rationale",
  "seasonReview", "comparison", "path",
  "outlook", "sports", "sport", "sessions", "minutes", "longestMinutes", "intensity", "checkpoint",
  "revision", "scope", "reason", "weeks", "blockThrough", "progression", "reassess", "week", "purpose",
  "steps", "stepMinutes", "exercise", "cue", "restSeconds", "returnToLifting", "recoveryWeek",
  "intent", "paused", "restReason", "step", "phase",
]);

export type Rejection = {
  attempt: 1 | 2;
  count: number;
  failures: { field: string; code: Rule | z.ZodIssue["code"] }[];
};

function schemaHint(issue: z.ZodIssue, field: string) {
  // Only our schema refinements supply custom messages. Default Zod messages can include untrusted keys or values.
  switch (issue.code) {
    case "custom": return issue.message;
    case "unrecognized_keys": return `${field}: omit keys outside the schema.`;
    case "invalid_type": return `${field}: expected ${issue.expected}.`;
    case "too_big": return `${field}: maximum ${issue.maximum}.`;
    case "too_small": return `${field}: minimum ${issue.minimum}.`;
    case "invalid_value": return `${field}: choose a value from the schema.`;
    default: return `${field}: ${issue.code}`;
  }
}

export function explainRejection(error: ProposalError | z.ZodError, attempt: 1 | 2) {
  if (error instanceof ProposalError) {
    const field = error.path.findLast((key): key is string => typeof key === "string" && fields.has(key)) ?? "proposal";
    return { rejection: { attempt, count: 1, failures: [{ field, code: error.code }] }, problem: error.message };
  }
  const failures: Rejection["failures"] = [];
  const hints = new Set<string>();
  for (const outer of error.issues) {
    // A lift object can fail both the plain-text branch and a required field of the object branch.
    const inner = outer.code === "invalid_union" && outer.path.includes("steps")
      ? outer.errors.flat().find(i => i.path.some(key => typeof key === "string" && fields.has(key))) : undefined;
    const issue = inner ?? outer;
    const field = issue.path.length === 2 && issue.path[0] === "seasonReview" && issue.path[1] === "decision"
      ? "seasonReview.decision"
      : issue.path.findLast((key): key is string => typeof key === "string" && fields.has(key)) ?? "reply";
    const hint = field === "cue" ? "Choose an observable technique check or an RPE ceiling from 0 to 10." : schemaHint(issue, field).slice(0, 120);
    if (hints.has(hint)) continue;
    failures.push({ field, code: field === "cue" ? "lift_cue" : issue.code });
    hints.add(hint);
    if (failures.length === 6) break;
  }
  return { rejection: { attempt, count: error.issues.length, failures }, problem: [...hints].join("; ") };
}

/** Only replace a known component when every reported issue belongs to it.
 * The path is selected by code, never supplied by the correction. */
export function componentRepair(output: unknown, error: ProposalError | z.ZodError, components: {
  step: (value: unknown) => z.ZodType; outlook: z.ZodType; phase: z.ZodType; milestones: z.ZodType; purpose: z.ZodType;
  phaseFields: { through: z.ZodType; focus: z.ZodType; rationale: z.ZodType };
}) {
  const paths = error instanceof z.ZodError ? error.issues.map(issue => issue.path)
    : error.code === "phase_order" || error.code === "goal_date" ? [["proposal", "milestones"]] : [error.path];
  const path = paths[0];
  if (!path || path[0] !== "proposal") return;
  const draft = structuredClone(output);
  const object = (value: unknown): value is Record<PropertyKey, unknown> => typeof value === "object" && value !== null;
  const at = (length: number) => path.slice(0, length).reduce<unknown>((v, k) =>
    object(v) && Object.hasOwn(v, k) ? v[k] : undefined, draft);
  const replace = (length: number, field: string, schema: z.ZodType, detail: string) => {
    const keys = path.slice(0, length);
    if (!paths.every(p => keys.every((k, i) => p[i] === k))) return;
    const parent = at(length - 1);
    if (!object(parent)) return;
    const patch = z.strictObject({ [field]: schema });
    return {
      patch, detail,
      apply(value: unknown) {
        const parsed = patch.safeParse(value);
        if (!parsed.success) throw new ProposalError("repair_shape", "The correction did not match the requested component.");
        parent[keys.at(-1)!] = parsed.data[field];
        return draft;
      },
    };
  };
  const [, section, index, item, part, position] = path;
  if (section === "milestones" && typeof index !== "number" && Array.isArray(at(2)))
    return replace(2, "milestones", components.milestones, "Replace only the ordered phases.");
  if (section === "milestones" && typeof index === "number") {
    const which = `phase ${index + 1}`;
    if ((item === "through" || item === "focus" || item === "rationale") && paths.every(p => p[3] === item))
      return replace(4, item, components.phaseFields[item], `Replace only ${item} for ${which}.`);
    if (item === "outlook" && paths.every(p => p[3] === item))
      return replace(4, "outlook", components.outlook, `Replace only the example week for ${which}.`);
    return replace(3, "phase", components.phase, `Replace only ${which}, including its example week.`);
  }
  if (section !== "week" || typeof index !== "string" || !/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/.test(index) || typeof item !== "number") return;
  const workout = at(4);
  if (!object(workout) || !Array.isArray(workout.steps)) return;
  const which = `${index} workout ${item + 1}`;
  if (part === "purpose")
    return replace(5, "purpose", components.purpose, `Give only the purpose for ${which}.`);
  if (part === "steps" && typeof position === "number")
    return replace(6, "step", components.step(at(6)), `Replace only step ${position + 1} of ${which}.`);
  if (part === "stepMinutes" && typeof workout.minutes === "number" && Number.isSafeInteger(workout.minutes))
    return replace(5, "stepMinutes", z.array(z.int().positive()),
      `For ${which} give ${workout.steps.length} whole step minutes totaling ${workout.minutes}.`);
  return;
}
