import { z } from "zod/v4";

type Rule = "json" | "phase_order" | "goal_date" | "revision_evidence" | "block_dates" | "unavailable" | "double" | "session_limit"
  | "step_minutes" | "duplicate_session" | "lift_sport" | "lift_selection" | "lift_dose" | "lift_cue" | "weekly_limit" | "season_review"
  | "empty_week" | "empty_phase" | "priority_omitted" | "schedule_mismatch" | "open_question" | "repair_shape" | "evidence_reference"
  | "lift_time" | "edit_scope";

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
  "bridge", "maxStepMinutes", "easierWeeks",
  "revision", "scope", "reason", "weeks", "blockThrough", "progression", "reassess", "week", "purpose",
  "steps", "stepMinutes", "exercise", "cue", "restSeconds", "choice", "moves", "changes",
  "intent", "paused", "restReason", "step", "phase", "basedOn", "why", "tradeoff",
  "repeats", "work", "workSeconds", "recoverySeconds", "recoveryAfterLast",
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
    case "too_big": return `${field}: ${issue.inclusive === false ? "less than" : "maximum"} ${issue.maximum}.`;
    case "too_small": return `${field}: ${issue.inclusive === false ? "greater than" : "minimum"} ${issue.minimum}.`;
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
    // A step object can fail both the plain-text branch and a field of its own object branch,
    // which is the branch with the fewest issues.
    const inner = outer.code === "invalid_union" && outer.path.includes("steps")
      ? outer.errors.toSorted((a, b) => a.length - b.length).flat()
        .find(i => i.path.some(key => typeof key === "string" && fields.has(key))) : undefined;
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

/** A move and a full edit have disjoint shapes. Keep full-edit field paths
 * for targeted repair instead of reporting both union branches. */
export function editIssues(output: unknown, error: z.ZodError) {
  if (!object(output) || !object(output.proposal) || !Object.hasOwn(output.proposal, "week")) return error;
  return new z.ZodError(error.issues.flatMap(issue => issue.code === "invalid_union" && issue.path.length === 1 &&
    issue.path[0] === "proposal" && issue.errors[0]?.length
    ? issue.errors[0].map(inner => ({ ...inner, path: [...issue.path, ...inner.path] })) : [issue]));
}

// Never pass draft prose to the model: only typed calendar coordinates,
// allowed sport codes and numeric constraints from the affected component.
const coordinate = z.object({ through: z.iso.date() });
const object = (value: unknown): value is Record<PropertyKey, unknown> => typeof value === "object" && value !== null;

const repeatTiming = z.object({ repeats: z.int().positive(), workSeconds: z.int().positive().nullable(),
  recoverySeconds: z.int().nonnegative(), recoveryAfterLast: z.boolean() });

/** The clocked time of an interval step: only its recoveries when the work is not done to the clock. */
export const intervalSeconds = ({ repeats, workSeconds, recoverySeconds, recoveryAfterLast }: z.infer<typeof repeatTiming>) =>
  repeats * (workSeconds ?? 0) + (repeats - (recoveryAfterLast ? 0 : 1)) * recoverySeconds;

export function stepFacts(value: unknown) {
  if (typeof value !== "string") {
    const repeat = repeatTiming.safeParse(value).data;
    if (repeat) return { kind: "interval", ...repeat, ...(repeat.workSeconds === null
      ? { moreThanSeconds: intervalSeconds(repeat) } : { stepMinutes: Math.ceil(intervalSeconds(repeat) / 60) }) };
    const restSeconds = z.object({ restSeconds: z.int().positive() }).safeParse(value).data?.restSeconds;
    return { kind: "lift", restSeconds };
  }
  const line = value.normalize("NFKC");
  const durations = [...line.matchAll(/\b(\d{1,4})[\s-]*(min(?:ute)?s?|s(?:ec(?:ond)?s?)?)\b/gi)]
    .map(m => Number(m[1]) * (m[2]!.toLowerCase().startsWith("m") ? 60 : 1));
  // A single plain elapsed time is a constraint. Interval components
  // are context, not a claim about the duration of the entire repeat.
  const seconds = durations.length === 1 && line.match(/\d+/g)?.length === 1 && /\d[\s-]*min/i.test(line) ? durations[0] : undefined;
  return seconds ? { kind: "timed", seconds } : { kind: "instruction", partsSeconds: durations.slice(0, 6) };
}

/** The least time a step states for itself: "N x M min" done once through, or one plain elapsed time. */
export function statedSeconds(line: string) {
  const repeat = line.normalize("NFKC").match(/(?:^|[:·]\s*)(?:(\d{1,2})\s*[-–]\s*)?(\d{1,2})\s*[x×]\s*(\d{1,4})[\s-]*(min(?:ute)?s?|s(?:ec(?:ond)?s?)?)\b(?!\s*\/)/i);
  return repeat ? Number(repeat[1] ?? repeat[2]) * Number(repeat[3]) * (repeat[4]!.toLowerCase().startsWith("m") ? 60 : 1)
    : stepFacts(line).seconds ?? 0;
}

/** Only replace a known component when every reported issue belongs to it.
 * The path is selected by code, never supplied by the correction. */
export function componentRepair(output: unknown, error: ProposalError | z.ZodError, components: {
  step: (value: unknown, sport: unknown, steps: unknown[]) => z.ZodType;
  purpose: (steps: unknown[]) => z.ZodType;
  outlook: z.ZodType; phase: z.ZodType; milestones: z.ZodType; text: z.ZodType;
  phaseFields: { through: z.ZodType; focus: z.ZodType; rationale: z.ZodType };
  explanation: z.ZodType; sport: z.ZodType<string>; mentionedSports: (text: string) => string[];
  progression: z.ZodType; followUp: z.ZodType; committed: string[];
  lockedWork: (raw: unknown) => Record<string, unknown> | undefined;
  seasonReview: z.ZodObject<{ comparison: z.ZodString; path: z.ZodString; decision: z.ZodEnum }>;
}) {
  const paths = error instanceof z.ZodError ? error.issues.map(issue => issue.path)
    : error.code === "phase_order" || error.code === "goal_date" ? [["proposal", "milestones"]] : [error.path];
  const path = paths[0];
  if (!path || !object(output)) return;
  const draft = structuredClone(output);
  const at = (length: number) => path.slice(0, length).reduce<unknown>((v, k) =>
    object(v) && Object.hasOwn(v, k) ? v[k] : undefined, draft);
  let context: Record<string, unknown> | undefined;
  const replace = (length: number, field: string, schema: z.ZodType, detail: string) => {
    const keys = path.slice(0, length);
    if (!paths.every(p => keys.every((k, i) => p[i] === k))) return;
    const parent = at(length - 1);
    if (!object(parent)) return;
    const patch = z.strictObject({ [field]: schema });
    return {
      patch, detail, context,
      apply(value: unknown) {
        const parsed = patch.safeParse(value);
        if (!parsed.success) throw new ProposalError("repair_shape", "The correction did not match the requested component.");
        parent[keys.at(-1)!] = parsed.data[field];
        return draft;
      },
    };
  };
  if (path[0] === "seasonReview" && paths.every(p => p[1] === "comparison" || p[1] === "path")) {
    const review = components.seasonReview;
    const decision = z.object({ decision: review.shape.decision }).safeParse(at(1)).data?.decision;
    if (typeof decision !== "string") return;
    context = { asking: output.proposal === null && !!output.followUp, decision };
    return replace(1, "seasonReview", review.extend({ decision: z.enum([decision]) }),
      "Return only the shortened season review with its decision unchanged.");
  }
  if (path[0] === "followUp" && output.proposal === null && error instanceof z.ZodError &&
    typeof output.followUp === "string" && error.issues.every(issue => issue.code === "too_big" ||
      issue.code === "invalid_union" && issue.errors[0]?.some(inner => inner.code === "too_big")))
    return replace(1, "followUp", components.followUp, "Return only a shorter direct question.");
  if (path[0] === "message" || (path[0] === "proposal" && path[1] === "progression")) {
    if (!object(draft) || !object(draft.proposal)) return;
    const paused = z.array(z.object({ sport: components.sport })).safeParse(draft.proposal.paused).data;
    context = { intent: z.array(components.sport).max(28).safeParse(draft.proposal.intent).data,
      paused: paused && [...new Set(paused.map(row => row.sport))], committed: components.committed };
    if (path[0] === "proposal")
      return replace(2, "progression", components.progression, "Replace only the block progression.");
    Object.assign(context, components.lockedWork(draft.proposal));
    return replace(1, "message", components.explanation,
      "Explain only the locked work. continueIndex is zero-based in strengthChoices.continue. Keep all choices and moves. Do not repeat the schedule.");
  }
  if (path[0] !== "proposal") return;
  const [, section, index, item, part, position] = path;
  if (error instanceof ProposalError && error.code === "lift_dose") {
    if (section === "reassess" || section === "restReason")
      return replace(2, section, components.text, `Replace only ${section}.`);
    if (section === "paused" && typeof index === "number" && item === "reason") {
      const pause = z.object({ sport: components.sport }).safeParse(at(3));
      if (!pause.success) return;
      context = { sport: pause.data.sport };
      return replace(4, "reason", components.text, "Replace only the reason for pausing this sport.");
    }
    if ((section === "revision" || section === "changes") && index === "reason")
      return replace(3, "reason", components.text, `Replace only the reason for ${section}.`);
  }
  if (section === "milestones" && typeof index !== "number" && Array.isArray(at(2)))
    return replace(2, "milestones", components.milestones, "Replace only the ordered phases.");
  if (section === "milestones" && typeof index === "number") {
    const which = `phase ${index + 1}`;
    const phases = at(2);
    if (!Array.isArray(phases)) return;
    const end = (i: number) => coordinate.safeParse(phases[i]).data?.through;
    const rows = z.object({ outlook: z.object({ sports: z.array(z.object({ sport: components.sport })) }) })
      .safeParse(phases[index]).data?.outlook.sports;
    const focus = z.object({ focus: z.string() }).safeParse(phases[index]).data?.focus;
    context = { phase: index + 1, previousThrough: end(index - 1), through: end(index), nextThrough: end(index + 1),
      sports: rows && [...new Set(rows.map(row => row.sport))], focusSports: focus && components.mentionedSports(focus) };
    if ((item === "through" || item === "focus" || item === "rationale") && paths.every(p => p[3] === item))
      return replace(4, item, components.phaseFields[item], `Replace only ${item} for ${which}.`);
    if (item === "outlook" && paths.every(p => p[3] === item))
      return replace(4, "outlook", components.outlook, `Replace only the example week for ${which}.`);
    return replace(3, "phase", components.phase, `Replace only ${which}, including its example week.`);
  }
  if (section !== "week" || typeof index !== "string" || !/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/.test(index) || typeof item !== "number") return;
  const workout = at(4);
  if (!object(workout) || !Array.isArray(workout.steps)) return;
  context = { day: index, sport: components.sport.safeParse(workout.sport).data,
    minutes: z.int().positive().safeParse(workout.minutes).data };
  const which = `${index} workout ${item + 1}`;
  if (part === "purpose" && paths.every(p => p[4] === part))
    return replace(5, "purpose", components.purpose(workout.steps), `Give only the purpose for ${which}.`);
  if (part === "steps" && typeof position === "number" && path[6] === "restSeconds")
    return replace(7, "restSeconds", z.int().positive(), `Replace only the rest interval of step ${position + 1} of ${which}.`);
  if (part === "steps" && typeof position === "number")
    return replace(6, "step", components.step(at(6), workout.sport, workout.steps), `Replace only step ${position + 1} of ${which}.`);
  if (part === "stepMinutes" && typeof workout.minutes === "number" && Number.isSafeInteger(workout.minutes)) {
    context.steps = workout.steps.slice(0, 32).map(step => ({
      ...stepFacts(step), ...(typeof step === "string" && { sports: components.mentionedSports(step) }),
    }));
    return replace(5, "stepMinutes", z.array(z.int().positive()),
      `For ${which} give ${workout.steps.length} whole step minutes totaling ${workout.minutes}.`);
  }
  return;
}
