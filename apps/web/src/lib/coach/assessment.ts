import { z } from "zod";
import { isISODate } from "@hta/domain";
import type { renderer } from "./figure";
import type { replyContextOf } from "./reply-context";
import type { requestedWork } from "./comparable-work";
import { INVESTIGATE, RACE_FORMAT } from "./performance";
import { decisionModalities } from "./coach-decisions";
import { sportLabel } from "./focus";
import { prescriptions, weekDecision } from "./prescriptions";

const date = z.string().refine(isISODate);
const evidenceRequest = z.object({
  modality: z.enum(decisionModalities),
  slug: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,79}$/).optional(),
  from: date.optional(), until: date.optional(),
}).strict().refine(({ from, until }) => !from || !until || from <= until);
export type EvidenceRequest = z.infer<typeof evidenceRequest>;

export const assessmentRequest = z.object({
  scope: z.enum(["workout", "sport", "block", "season"]),
  propose: z.boolean(),
  evidence: evidenceRequest.optional().catch(undefined),
});
export type AssessmentRequest = z.infer<typeof assessmentRequest>;
export type AssessmentInput = {
  request: AssessmentRequest;
  context: ReturnType<typeof replyContextOf> & { garmin: { requestedHistory?: ReturnType<typeof requestedWork> } };
  originalRequest?: string;
};

// Only these fixed categories may reach the log or the correction instructions.
export const assessmentIssues = {
  return_plan: "Reconsider roadmap.postRace.review against the athlete’s current feedback. Restore appropriate work or supply returnReasons with the evidence and reassessment trigger for each affected sport.",
  commitments: "Return checkable commitments for each substantive recommendation in the changed phases. Correct the allocation or explain the compromise and when to reassess.",
  json: "Return a single complete JSON object, with assessment and phases at the top level.",
  assessment: "Include all assessment fields. Give a distinct recommendation, rationale and reassess, each one short statement. For revise give one explanation per affected sport in bySport without duplicates; otherwise use [].",
  question: "If a missing fact changes the decision, choose ask, give one question and no changes. For keep or revise set question to null.",
  decision: "Use keep or ask with no phases. Only use revise with actual replacement phases.",
  evidence: "Use only supplied figure keys in explanations. Do not put placeholders inside phases or doses.",
  phases: "Supply phases as an array of complete phases with dates, role, id, objective, basis and numeric targets.",
  boundaries: "Replace whole accepted phases, keeping the outer dates. Leave unchanged phases out.",
  constraints: "Check training.invalidPhases for rejected dates, missing fields and external sports. Respect the accepted calendar and stated limits. For Coach-planned swim progression give longestSwimMetres in each phase, 0 for zero swim minutes. Leave externally programmed targets and distances null.",
  focus: "Use only a supplied race source with supporting evidence and a short reason for practice. Otherwise omit raceFocus.",
  race: "Match each answered race's choice to the resulting phase practice.",
  unchanged: "The proposal has no effective change beyond small time adjustments. Specify the training consequence in a changed commitment or return keep with a reason and phases:[].",
  read_only: "This assessment does not permit a change.",
} as const;
export type AssessmentIssue = keyof typeof assessmentIssues;

export const ASSESSMENT_ROUTE = 'Exception to short replies: for an explicit in-depth evaluation or reassessment of existing training, even with unchanged goals, return top-level assessment:{"scope":"workout"|"sport"|"block"|"season","propose":boolean}, changes:[] and no short reply. To retrieve missing historical work or feedback add assessment.evidence:{modality,slug?,from?,until?} for one relevant sport, using a known movement slug and ISO dates only when specified. Set propose only if asked to propose or revise programming, never for workout analysis alone. Let the assessment ask about performance, not unclear. Do not invent a goal, note or change to trigger a review. Ordinary questions, race reports, quick recommendations, logging and explicit edits use their usual paths. When answering an open assessment question, link it via updates with an exact quote; never start another assessment for an unrelated message.';

export const STRATEGY_GUIDANCE = [
  "Within detailUntil compare the long ride and supportMinutes in the same week against sustained history. For a HYROX build in that window prescribe a checkable station or transition using a known movement or sequence and a performance trigger, or explain why not. Later, describe how riding consistency and station specificity should progress and what would change the plan, not dated splits or exercises. A guide is not a readiness threshold.",
  "Keep the recommendation to one short sentence. In rationale name the main trade-off across sports in one sentence. Call the accepted plan 'your current plan' and the change 'I recommend'. Never describe a problem in the current plan as a problem in your proposal. Use reassess for the first overall decision, without repeating individual follow-ups.",
  "For revise, bySport is the athlete's assessment. Give one {modality,explanation} per significant decision, including a deliberate hold when relevant. In one or two plain sentences contrast the current plan with what you recommend and explain why, using a dated result, athlete feedback or a stated assumption. Distinguish logged, booked and proposed work. Leave proposed totals to the calculated comparison; a minimum is not the planned total. Avoid exercise lists, sets, rest instructions, internal checks and review dates here. Use [] for keep or ask.",
  "For each unresolved roadmap.postRace.review item give one assessment.returnReasons entry {modality,baselineWeek,reason,alternative,reassess}. Choose a relevant ISO week from postRace.baseline.weeks. Explain the logged work or explicit assumption, what the alternative would cost and an observable trigger to reconsider. No generic recovery claims. A smaller lifting slot with unknown sets calls for a fit check, not a claim of reduced work. Compare issued swim intervals, rests, effort and total distance; if inappropriate, propose longestSwimMetres in the affected phase and describe the replacement main set. Earlier plans are not evidence. Use [] otherwise.",
  INVESTIGATE, RACE_FORMAT,
  "Use plan.decisionHistory when present: separate what was prescribed, what was logged and what changed in performance or feedback. Test each prior decision against its expected response and review trigger using comparable dated evidence and relevant athlete answers. Missing evidence is unknown, not success.",
  "Connect each decision to a dated observation or explicit assumption and its expected benefit. Explain the starting dose against recent completed work and the first affected week, not just the eventual target. State what changes in effort, sets or duration and why that progression is preferable to a smaller step. Match reassess to the first review. Logged time alone cannot show that training worked.",
  "Check planningChecks against the weeks you propose. Compare pool minutes with pace including rests and already issued workouts. For cycling compare the longest ride with time left for supporting rides; a weekly total does not guarantee frequency. For lifting compare each strengthFit workout estimate including rests with its own slot. A weekly increase alone cannot establish that the sessions fit. When unknown, name the workout detail to verify and the result that would change the allocation.",
  "Own the strategy. Recommend what to do now, what to defer and what gives way. Never ask the athlete to design the plan, pick the training emphasis or approve a generic choice. Do not fill space by saying race dates are fixed or unchanged. Mention timing only when it changes the training decision.",
  "Write as the athlete’s coach. Name the training priority, not the totals the table already shows. In reassess say when I’ll review progress, what I’ll compare and what would change my advice. Use logged work yourself; ask the athlete only for feedback the record cannot tell you. Use ordinary training language, not a checklist.",
  "Check all three against the actual weeks, commitments and race choices. On correction read training.prescription and rewrite the advice to match the final allocation, including compromises. Distinguish immediate changes from later intentions. Never promise a phase target as a weekly result, describe a simulated session as booked or imply a proposal was applied.",
  "Assess the accepted weeks afresh. Earlier recommendations and decisions are hypotheses, not instructions. Give one consistent decision across the assessment, recommendation, tradeoffs and replacement phases. Describe only changes the phases actually make. Use ordinary training language, never internal decision labels or status phrases. If observing, say what to look for during ordinary training.",
  'When revising, include assessment.raceActions:[{source,choice:"practice"|"observe"}] for each raceReviews entry with an athlete answer. Practice means a phase in the resulting plan has raceFocus with that source; observe means none does. Decide from the latest athlete explanation, not the earlier classification. Use the same choice in your recommendation and all explanations.',
  "Use simulatedBuildBalance to compare investing earlier with waiting until after a race. Test a temporary substitution within the same time against keeping the mix. Check sustained work, shared benefits, interference and every multisport leg together. Explain any remaining gap, the alternative rejected, what yields and the observable trigger or athlete choice that would change it. Distinguish a workout-distance goal from continuous distance. Carry a stated swim milestone into appropriate phase totals or explain why it should wait.",
  "This is a requested assessment, not an instruction to replace the season. Follow training.assessment.scope and roadmap.revising.athleteSaid. If answering an open assessment, use its original request and question with the new answer. Compare the accepted phases and weeks with actual sessions, dated trends, constraints, race evidence and the athlete's explanations. Separate completed work, prescriptions and proposals. For a season evaluate every active objective, competing demands, progression, recovery and timing; for narrower requests stay focused. Respect external programming. Never infer recovery, capacity or an individual weakness from volume or team results alone.",
].join("\n");

export const ASSESSMENT_SYSTEM = [
  STRATEGY_GUIDANCE,
  "In strict output group each commitment's why, expected, review and tradeoff inside rationale. Use a short clause per field. Write strengths, priorities and reasoning as independent observations about completed work and the accepted plan only. Put every comparison to a proposed change in recommendation and rationale instead. Use at most two concise paragraphs per finding. Do not repeat the same evidence across sections.",
  "Keep the response compact: do not repeat accepted phases, narrative findings or unchanged event guides. For keep or ask, return only assessment and phases:[]. For revise, include only affected whole phases and new evidence or trade-offs.",
  'Add top-level assessment:{strengths:string,priorities:string,reasoning:string,decision:"keep"|"ask"|"revise",recommendation:string,rationale:string,bySport:array,reassess:string,question?:string,raceActions?:array} to the roadmap JSON. The first three fields are independent findings about the current plan. Ground each judgment in dated evidence and its premise, state important unknowns and tradeoffs, and explain what should stay or change and why. Use supplied {{figure}} keys for numbers where available. Plain text, second person, no headings or implementation details.',
  'Choose ask with phases:[] only when a specific missing fact only the athlete knows would change the decision. Name the dependency in rationale and put one neutral question in question, never a generic request for feedback or a diagnostic workout. Do not ask again after an answer. Otherwise keep with phases:[] and explain why if the current approach fits or the review is advice only. Only when training.assessment.propose is true and a phase change is warranted choose revise and supply the actual replacement phases. Set question to null unless asking.',
].join("\n");

const paragraph = z.string().trim().min(1);
export const athleteFindings = z.object({ strengths: paragraph, priorities: paragraph, reasoning: paragraph });
const assessment = athleteFindings.extend({
  recommendation: paragraph, rationale: paragraph.optional(), decision: z.enum(["keep", "ask", "revise"]),
  bySport: z.array(z.object({ modality: z.enum(decisionModalities), explanation: paragraph,
    observe: z.object({ week: paragraph, criterion: paragraph }).nullish() })).optional(),
  question: z.string().trim().nullish(),
  reassess: z.string().trim().nullish(),
  raceActions: z.unknown().optional(),
  returnReasons: z.array(z.object({ modality: z.enum(decisionModalities), baselineWeek: paragraph, reason: paragraph, alternative: paragraph, reassess: paragraph })).optional(),
});
const raceActions = z.array(z.object({ source: z.string().trim().min(1), choice: z.enum(["practice", "observe"]) })).nullish();
export const seasonStrategy = assessment.omit({ strengths: true, priorities: true, reasoning: true }).extend({
  weeklyDecisions: weekDecision.array().optional(),
  direction: paragraph, rationale: paragraph, reassess: paragraph, raceActions,
  prescriptions,
});

export function findingSections(item: z.infer<typeof athleteFindings>, render: ReturnType<typeof renderer>["render"]) {
  return [
    { label: "Strengths", text: render(item.strengths, "assessment.strengths") },
    { label: "Priorities", text: render(item.priorities, "assessment.priorities") },
    { label: "Trade-offs", text: render(item.reasoning, "assessment.reasoning") },
  ];
}

export function readAssessment(value: unknown, render: ReturnType<typeof renderer>["render"]) {
  const parsed = assessment.safeParse(value);
  if (!parsed.success) return { issue: "assessment" as const };
  const item = parsed.data;
  if (item.bySport && ((item.decision === "revise") !== !!item.bySport.length || !item.rationale ||
    new Set(item.bySport.map((entry) => entry.modality)).size !== item.bySport.length)) return { issue: "assessment" as const };
  if ((item.decision === "ask") !== !!item.question) return { issue: "question" as const };
  const actions = raceActions.safeParse(item.raceActions);
  const recommendation = render(item.recommendation, "assessment.recommendation");
  const question = item.question ? render(item.question, "assessment.question") : undefined;
  const reassess = item.reassess ? render(item.reassess, "assessment.reassess") : undefined;
  const rationale = item.rationale ? render(item.rationale, "assessment.rationale") : undefined;
  // Older replies and private checkpoints predate the short rationale.
  if (item.rationale !== undefined) {
    const advice = [recommendation, rationale, reassess];
    if (advice.some((line) => !line || line.endsWith("?")) || new Set(advice).size !== advice.length) {
      return { issue: "assessment" as const };
    }
  }
  const onCard = item.decision === "revise" && recommendation.length <= 360 && !recommendation.includes("\n");
  const findings = findingSections(item, render);
  const lead = { label: "Recommendation", text: recommendation };
  const sports = item.bySport?.map(({ modality, explanation }) => ({
    label: sportLabel(modality), text: render(explanation, `assessment.bySport.${modality}`),
  }));
  const checkpoint = reassess ? [{ label: "When to reassess", text: reassess }] : [];
  const sections = rationale
    ? [lead, { label: "Why", text: rationale }, ...checkpoint, ...findings]
    : [...findings, ...(onCard ? [] : [lead]), ...checkpoint];
  if (question) sections.push({ label: "Question", text: question });
  const returnReasons = item.returnReasons?.map(({ modality, baselineWeek, reason, alternative, reassess }, i) => ({
    modality, baselineWeek, reason: render(reason, `assessment.returnReasons.${i}.reason`),
    alternative: render(alternative, `assessment.returnReasons.${i}.alternative`), reassess: render(reassess, `assessment.returnReasons.${i}.reassess`),
  }));
  return { report: { decision: item.decision, recommendation, onCard, question, sections, returnReasons, sports,
    raceActions: actions.success ? actions.data ?? [] : null, text: sections.map((section) => section.text).join("\n\n") } };
}
