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

export const ASSESSMENT_ROUTE = 'Exception to short replies: for an explicit in-depth evaluation or reassessment of existing training, even with unchanged goals, return top-level assessment:{"scope":"workout"|"sport"|"block"|"season","propose":boolean}, changes:[] and no short reply. Set propose only if asked to propose or revise programming, never for workout analysis alone. Let the assessment ask about performance, not unclear. Do not invent a goal, note or change to trigger a review. Ordinary questions, race reports, quick recommendations, logging and explicit edits use their usual paths. When answering an open assessment question, link it via updates with an exact quote; never start another assessment for an unrelated message.';

export const ASSESSMENT_SYSTEM = [
  INVESTIGATE, RACE_FORMAT,
  "Assess the accepted weeks afresh. Earlier recommendations and decisions are hypotheses, not instructions. Give one consistent decision across the assessment, recommendation, tradeoffs and replacement phases. Describe only changes the phases actually make. Use ordinary training language, never internal decision labels or status phrases. If observing, say what to look for during ordinary training.",
  'When revising, include assessment.raceActions:[{source,choice:"practice"|"observe"}] for each raceReviews entry with an athlete answer. Practice means a phase in the resulting plan has raceFocus with that source; observe means none does. Decide from the latest athlete explanation, not the earlier classification. Use the same choice in your recommendation and all explanations.',
  "Compare feasible uses of the same time across sports, including shared benefits and interference. Inspect actual weekly allocations, not just phase targets. Reconsider unsupported preparation assumptions against sustained work. Explain any remaining gap, the alternative you rejected, what yields and the observable trigger for reassessment. Check each leg of multisport goals together. Distinguish a workout-distance goal from continuous distance. Carry a stated swim milestone into appropriate phase totals or explain why it should wait.",
  "This is a requested assessment, not an instruction to replace the season. Follow training.assessment.scope and roadmap.revising.athleteSaid. If answering an open assessment, use its original request and question with the new answer. Compare the accepted phases and weeks with actual sessions, dated trends, constraints, race evidence and the athlete's explanations. Separate completed work, prescriptions and proposals. For a season evaluate every active objective, competing demands, progression, recovery and timing; for narrower requests stay focused. Respect external programming. Never infer recovery, capacity or an individual weakness from volume or team results alone.",
  'Add top-level assessment:{strengths:string,priorities:string,reasoning:string,decision:"keep"|"ask"|"revise",recommendation:string,question?:string} to the roadmap JSON. The first three fields are distinct short paragraphs for the athlete (each <=900 characters), then a concrete recommendation (<=300). Ground each judgment in dated evidence and its premise, state important unknowns and tradeoffs, and explain what should stay or change and why. Use supplied {{figure}} keys for numbers where available. Plain text, second person, no headings or implementation details.',
  'If one missing athlete explanation would change the decision, choose ask, include one neutral question and phases:[]; do not prescribe a diagnostic workout. Do not ask again after an answer. Otherwise keep with phases:[] and explain why if the current approach fits or the review is advice only. Only when training.assessment.propose is true and a phase change is warranted choose revise and supply the actual replacement phases. Never claim a change was applied. Omit question unless asking.',
].join("\n");

const paragraph = z.string().trim().min(1).max(900);
const assessment = z.object({
  strengths: paragraph, priorities: paragraph, reasoning: paragraph,
  recommendation: paragraph.max(300), decision: z.enum(["keep", "ask", "revise"]),
  question: paragraph.max(300).nullish(),
  raceActions: z.array(z.object({ source: z.string().min(1), choice: z.enum(["practice", "observe"]) })).optional(),
});

export function readAssessment(value: unknown, request: AssessmentRequest, changes: boolean, render: ReturnType<typeof renderer>["render"]) {
  const parsed = assessment.safeParse(value);
  if (!parsed.success) return null;
  const item = parsed.data;
  if ((item.decision === "ask") !== !!item.question || (item.decision === "revise") !== changes || (changes && !request.propose)) return null;
  const recommendation = render(item.recommendation, "assessment.recommendation", 300);
  const question = item.question ? render(item.question, "assessment.question", 300) : undefined;
  const sections = [
    { label: "Strengths", text: render(item.strengths, "assessment.strengths", 900) },
    { label: "Priorities", text: render(item.priorities, "assessment.priorities", 900) },
    { label: "Trade-offs", text: render(item.reasoning, "assessment.reasoning", 900) },
    ...(changes ? [] : [{ label: "Recommendation", text: recommendation }]),
    ...(question ? [{ label: "Question", text: question }] : []),
  ];
  return { recommendation, question, sections, raceActions: item.raceActions ?? [], text: sections.map((section) => section.text).join("\n\n") };
}
