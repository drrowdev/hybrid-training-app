import { z } from "zod";

// Standard event format, not a claim about a particular athlete or GPS trace.
// https://hyrox.com/the-fitness-race/ (checked 2026-12-21)
export const RACE_FORMAT = "Respect the stated division and known rules before suggesting explanations. Standard HYROX has eight fixed 1 km runs alternating with stations. Doubles run together and may split station work; Singles do all work alone. Do not suggest unequal run distances or infer individual station shares. Do not assume standard rules for modified events.";

export const INVESTIGATE = "Across sports, check the intended session, format, record and latest athlete explanation before attributing an anomaly. Ask one neutral question only if the athlete can change a specific decision. Never suggest causes ruled out by known facts. Do not repeat a performance question, treat silence as evidence or delay unrelated work. Monitor uncertainty through normal training; dismiss explained non-issues. Act on supported needs. A dedicated test is a last resort only after clarification and when ordinary training cannot answer a consequential question.";

export const PLAN_FROM_EVIDENCE = "Check conversation.performance against current evidence. Athlete explanations supersede prior hypotheses. Continue ordinary training for unanswered, monitored or dismissed findings; never add a test just to explain a split or a missed target.";

export const performanceDecision = z.enum(["ask", "act", "monitor", "dismiss"]);
const text = z.string().trim().min(1).max(500);
export const performanceReply = z.discriminatedUnion("decision", [
  z.object({ ref: text, decision: z.literal("ask"), question: text }),
  z.object({ ref: text, decision: performanceDecision.exclude(["ask"]), quote: text }),
]);
export type PerformanceReply = z.infer<typeof performanceReply>;
export type PerformanceContext = {
  ref: string;
  date: string;
  title: string;
  question?: string;
  answer?: { on: string; quote: string; decision: Exclude<PerformanceReply["decision"], "ask"> };
};
