import { z } from "zod";
import type { renderer } from "./figure";
import type { replyContextOf } from "./reply-context";
import { INVESTIGATE, RACE_FORMAT } from "./performance";

export const assessmentRequest = z.object({
  scope: z.enum(["workout", "sport", "block", "season"]),
  propose: z.boolean(),
});
export type AssessmentRequest = z.infer<typeof assessmentRequest>;
export type AssessmentInput = { request: AssessmentRequest; context: ReturnType<typeof replyContextOf>; originalRequest?: string };

// Only these fixed categories may reach the log or the correction instructions.
export const assessmentIssues = {
  commitments: "Return checkable commitments for each substantive recommendation in the changed phases. Correct the allocation or explain the compromise and when to reassess.",
  json: "Return a single complete JSON object, with assessment and phases at the top level.",
  assessment: "Include all assessment fields. Ask requires one question; keep and revise omit it.",
  question: "Provide one nonempty question only for ask; omit it for keep or revise.",
  decision: "Use keep or ask with no phases. Only use revise with actual replacement phases.",
  evidence: "Use only supplied figure keys in explanations. Do not put placeholders inside phases or doses.",
  phases: "Supply phases as an array of complete phases with dates, role, id, objective, basis and numeric targets.",
  boundaries: "Replace whole accepted phases, keeping the outer dates. Leave unchanged phases out.",
  constraints: "Respect the accepted calendar, stated limits, swim distance requirements and external programming. Omit externally owned targets.",
  focus: "Use only a supplied race source with supporting evidence and a short reason for practice. Otherwise omit raceFocus.",
  race: "Match each answered race's choice to the resulting phase practice.",
  unchanged: "The proposal has no effective changes. Return keep with a reason and phases:[] if the plan should stand.",
  read_only: "This assessment does not permit a change.",
} as const;
export type AssessmentIssue = keyof typeof assessmentIssues;

export const ASSESSMENT_ROUTE = 'Exception to short replies: for an explicit in-depth evaluation or reassessment of existing training, even with unchanged goals, return top-level assessment:{"scope":"workout"|"sport"|"block"|"season","propose":boolean}, changes:[] and no short reply. Set propose only if asked to propose or revise programming, never for workout analysis alone. Let the assessment ask about performance, not unclear. Do not invent a goal, note or change to trigger a review. Ordinary questions, race reports, quick recommendations, logging and explicit edits use their usual paths. When answering an open assessment question, link it via updates with an exact quote; never start another assessment for an unrelated message.';

export const ASSESSMENT_SYSTEM = [
  INVESTIGATE, RACE_FORMAT,
  "Use plan.decisionHistory when present: separate what was prescribed, what was logged and what changed in performance or feedback. Revisit prior decisions against their expected response; missing evidence is unknown.",
  "Check planningChecks against the weeks you propose. Compare pool minutes with pace including rests and already issued workouts. For cycling compare the longest ride with time left for supporting rides; a weekly total does not guarantee frequency. Check lifting time against accepted exercises and rests. When detail is unknown say what to verify at the next review.",
  "For a season or block review distinguish immediate changes, later strategy and decision points. Add assessment.reassess: state when to revisit the strategy and what observed training, event outcome or athlete feedback would change it. Do not claim a simulated week or a session count is booked.",
  "Keep the response compact: do not repeat accepted phases, narrative findings or unchanged event guides. For keep or ask, return only assessment and phases:[]. For revise, include only affected whole phases and new evidence or trade-offs.",
  "Assess the accepted weeks afresh. Earlier recommendations and decisions are hypotheses, not instructions. Give one consistent decision across the assessment, recommendation, tradeoffs and replacement phases. Describe only changes the phases actually make. Use ordinary training language, never internal decision labels or status phrases. If observing, say what to look for during ordinary training.",
  'When revising, include assessment.raceActions:[{source,choice:"practice"|"observe"}] for each raceReviews entry with an athlete answer. Practice means a phase in the resulting plan has raceFocus with that source; observe means none does. Decide from the latest athlete explanation, not the earlier classification. Use the same choice in your recommendation and all explanations.',
  "Compare feasible uses of the same time across sports, including shared benefits and interference. Inspect actual weekly allocations, not just phase targets. Reconsider unsupported preparation assumptions against sustained work. Explain any remaining gap, the alternative you rejected, what yields and the observable trigger for reassessment. Check each leg of multisport goals together. Distinguish a workout-distance goal from continuous distance. Carry a stated swim milestone into appropriate phase totals or explain why it should wait.",
  "This is a requested assessment, not an instruction to replace the season. Follow training.assessment.scope and roadmap.revising.athleteSaid. If answering an open assessment, use its original request and question with the new answer. Compare the accepted phases and weeks with actual sessions, dated trends, constraints, race evidence and the athlete's explanations. Separate completed work, prescriptions and proposals. For a season evaluate every active objective, competing demands, progression, recovery and timing; for narrower requests stay focused. Respect external programming. Never infer recovery, capacity or an individual weakness from volume or team results alone.",
  'Add top-level assessment:{strengths:string,priorities:string,reasoning:string,decision:"keep"|"ask"|"revise",recommendation:string,question?:string,raceActions?:array} to the roadmap JSON. The first three fields are independent findings about the current plan, then a concrete recommendation. Lead each section with its main point in one short sentence. Separate topics with blank lines. Use short paragraphs or one "- " line per item for parallel points. Keep proposed edits in the recommendation and phases. Ground each judgment in dated evidence and its premise, state important unknowns and tradeoffs, and explain what should stay or change and why. Use supplied {{figure}} keys for numbers where available. Plain text, second person, no headings or implementation details.',
  'If one missing athlete explanation would change the decision, choose ask, include one neutral question and phases:[]; do not prescribe a diagnostic workout. Do not ask again after an answer. Otherwise keep with phases:[] and explain why if the current approach fits or the review is advice only. Only when training.assessment.propose is true and a phase change is warranted choose revise and supply the actual replacement phases. Never claim a change was applied. Omit question unless asking.',
].join("\n");

const paragraph = z.string().trim().min(1);
const assessment = z.object({
  strengths: paragraph, priorities: paragraph, reasoning: paragraph,
  recommendation: paragraph, decision: z.enum(["keep", "ask", "revise"]),
  question: z.string().trim().nullish(),
  reassess: z.string().trim().nullish(),
  raceActions: z.unknown().optional(),
});
const raceActions = z.array(z.object({ source: z.string().trim().min(1), choice: z.enum(["practice", "observe"]) })).nullish();

export function readAssessment(value: unknown, render: ReturnType<typeof renderer>["render"]) {
  const parsed = assessment.safeParse(value);
  if (!parsed.success) return { issue: "assessment" as const };
  const item = parsed.data;
  if ((item.decision === "ask") !== !!item.question) return { issue: "question" as const };
  const actions = raceActions.safeParse(item.raceActions);
  const recommendation = render(item.recommendation, "assessment.recommendation");
  const question = item.question ? render(item.question, "assessment.question") : undefined;
  // Short recommendations fit on the proposal. Keep longer ones in the report,
  // not repeated in the proposal's suggestion, rationale and preview.
  const onCard = item.decision === "revise" && recommendation.length <= 360 && !recommendation.includes("\n");
  const sections = [
    { label: "Strengths", text: render(item.strengths, "assessment.strengths") },
    { label: "Priorities", text: render(item.priorities, "assessment.priorities") },
    { label: "Trade-offs", text: render(item.reasoning, "assessment.reasoning") },
    ...(onCard ? [] : [{ label: "Recommendation", text: recommendation }]),
    ...(item.reassess ? [{ label: "When to reassess", text: render(item.reassess, "assessment.reassess") }] : []),
    ...(question ? [{ label: "Question", text: question }] : []),
  ];
  return { report: { decision: item.decision, recommendation, onCard, question, sections,
    raceActions: actions.success ? actions.data ?? [] : null, text: sections.map((section) => section.text).join("\n\n") } };
}
