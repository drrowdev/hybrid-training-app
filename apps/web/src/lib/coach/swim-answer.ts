import type { CoachStore } from "./coach-store";
import type { ReplyStore } from "./reply-store";
import { SWIM_EQUIPMENT, SWIM_EXPERIENCES, SWIM_STROKES } from "./swim-stated";
import { swimAnswerText, SWIM_DISTANCE_UNITS, SWIM_EQUIPMENT_OPTIONS, SWIM_STROKE_OPTIONS, type SwimAnswer, type SwimDistanceUnit } from "./swim-questions";

export type SwimAnswerRequest = { status: number; body: { kind: string } };

const MAX_AMOUNT = 9_999;
const isRow = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** Each of a list of choices once, in the order the form lists them, and nothing the form does not offer. */
function chosen(value: unknown, offered: readonly string[], order: readonly { value: string }[]): string[] | null {
  if (!Array.isArray(value) || !value.every((entry) => typeof entry === "string" && offered.includes(entry)) || new Set(value).size !== value.length) return null;
  return order.map((option) => option.value).filter((option) => value.includes(option));
}

/**
 * What the form sent, held to what the form offers: a distance of more than 0 and under 10 000 in metres, yards or lengths, strokes and equipment from the lists it shows (equipment may be none, the empty list), and a level from its four.
 * Null when it holds nothing, or anything else.
 */
export function parseSwimAnswer(body: unknown): SwimAnswer | null {
  if (!isRow(body)) return null;
  const out: SwimAnswer = {};
  const distance = body["distance"];
  if (distance !== undefined) {
    if (!isRow(distance) || typeof distance["amount"] !== "number" || !Number.isFinite(distance["amount"]) || distance["amount"] <= 0 || distance["amount"] > MAX_AMOUNT || Math.round(distance["amount"] * 100) !== distance["amount"] * 100) return null;
    const unit = SWIM_DISTANCE_UNITS.find((entry) => entry.value === distance["unit"])?.value as SwimDistanceUnit | undefined;
    if (!unit) return null;
    out.distance = { amount: distance["amount"], unit };
  }
  if (body["strokes"] !== undefined) {
    const strokes = chosen(body["strokes"], SWIM_STROKES, SWIM_STROKE_OPTIONS);
    if (!strokes || strokes.length === 0) return null;
    out.strokes = strokes;
  }
  if (body["equipment"] !== undefined) {
    const equipment = chosen(body["equipment"], SWIM_EQUIPMENT, SWIM_EQUIPMENT_OPTIONS);
    if (!equipment) return null;
    out.equipment = equipment;
  }
  if (body["level"] !== undefined) {
    if (typeof body["level"] !== "string" || !(SWIM_EXPERIENCES as readonly string[]).includes(body["level"])) return null;
    out.level = body["level"];
  }
  return Object.keys(out).length === 0 ? null : out;
}

/**
 * Keeps the athlete's answers to the coach's questions about how they swim as their words, in the forms the swimming plan reads, so that no model is asked to read them. They are kept as a reply to the coach: the questions are then answered, and the plan is
 * made from what they said the next time it is asked for.
 */
export async function swimAnswerRequest(body: unknown, deps: { store: Pick<CoachStore, "state">; replies: Pick<ReplyStore, "keep"> }): Promise<SwimAnswerRequest> {
  const answer = parseSwimAnswer(body);
  if (!answer) return { status: 400, body: { kind: "invalid" } };
  const state = await deps.store.state();
  if (!state) return { status: 404, body: { kind: "no_coach" } };
  if (!state.shared) return { status: 200, body: { kind: "stopped" } };
  try {
    await deps.replies.keep({ text: swimAnswerText(answer), noteId: null, questionId: null, quote: null, costUsd: 0, reading: "words" });
    return { status: 200, body: { kind: "kept" } };
  } catch {
    return { status: 200, body: { kind: "failed" } };
  }
}
