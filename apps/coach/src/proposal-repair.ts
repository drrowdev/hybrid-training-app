import { z } from "zod/v4";

type Rule = "json" | "phase_order" | "goal_date" | "revision_evidence" | "block_dates" | "unavailable" | "double" | "session_limit"
  | "step_minutes" | "duplicate_session" | "lift_sport" | "lift_selection" | "set_condition" | "weekly_limit" | "season_review";

/** Only violations of the model's contract are repairable, not provider or application errors. */
export class ProposalError extends Error {
  constructor(readonly code: Rule, message: string) { super(message); }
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
  "decision", "message", "followUp", "proposal", "milestones", "through", "buildUp", "focus", "rationale",
  "seasonReview", "comparison", "path",
  "outlook", "sports", "sport", "sessions", "minutes", "longestMinutes", "intensity", "checkpoint",
  "revision", "scope", "reason", "weeks", "blockThrough", "progression", "reassess", "week", "purpose",
  "steps", "stepMinutes", "exercise", "cue", "addSetIf", "returnToLifting", "recoveryWeek",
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
    return { rejection: { attempt, count: 1, failures: [{ field: "proposal", code: error.code }] }, problem: error.message };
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
    const hint = schemaHint(issue, field).slice(0, 120);
    if (hints.has(hint)) continue;
    failures.push({ field, code: issue.code });
    hints.add(hint);
    if (failures.length === 6) break;
  }
  return { rejection: { attempt, count: error.issues.length, failures }, problem: [...hints].join("; ") };
}
