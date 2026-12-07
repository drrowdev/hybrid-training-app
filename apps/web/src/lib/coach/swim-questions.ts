/** The questions the coach asks before it can plan the swims, and the choices that answer them. Plain data, so that the page and the server read the same words. */

/** What is asked when the plan cannot be made without how far they swim without stopping: with the unit, so that the answer is a distance that can be held to their words. */
export const COMFORTABLE_QUESTION = "How far can you swim without stopping, in metres or pool lengths?";
export const STROKES_QUESTION = "Which strokes do you swim?";
export const EQUIPMENT_QUESTION = "What equipment do you use at the pool?";
export const LEVEL_QUESTION = "How would you describe your swimming?";

/** What a question of the coach's is asking for, when it is one of these: the page draws those as one form. */
export type SwimField = "distance" | "strokes" | "equipment" | "level";
export const SWIM_FIELD_OF: Readonly<Record<string, SwimField>> = {
  [COMFORTABLE_QUESTION]: "distance",
  [STROKES_QUESTION]: "strokes",
  [EQUIPMENT_QUESTION]: "equipment",
  [LEVEL_QUESTION]: "level",
};

export type SwimOption = { value: string; label: string };
export const SWIM_STROKE_OPTIONS: readonly SwimOption[] = [
  { value: "freestyle", label: "Freestyle" }, { value: "backstroke", label: "Backstroke" }, { value: "breaststroke", label: "Breaststroke" }, { value: "butterfly", label: "Butterfly" },
];
export const SWIM_EQUIPMENT_OPTIONS: readonly SwimOption[] = [
  { value: "kickboard", label: "Kickboard" }, { value: "pull_buoy", label: "Pull buoy" }, { value: "fins", label: "Fins" }, { value: "paddles", label: "Paddles" }, { value: "snorkel", label: "Snorkel" },
];
export const SWIM_LEVEL_OPTIONS: readonly SwimOption[] = [
  { value: "beginner", label: "Beginner" }, { value: "returning", label: "Returning after a break" }, { value: "regular", label: "Regular" }, { value: "trained", label: "Trained" },
];
export type SwimDistanceUnit = "m" | "yd" | "lengths";
export const SWIM_DISTANCE_UNITS: readonly { value: SwimDistanceUnit; label: string }[] = [{ value: "m", label: "m" }, { value: "yd", label: "yd" }, { value: "lengths", label: "lengths" }];

/** What the athlete answers in the form: only the fields that were asked. `equipment` is the empty list for none. */
export type SwimAnswer = {
  distance?: { amount: number; unit: SwimDistanceUnit };
  strokes?: string[];
  equipment?: string[];
  level?: string;
};

const labelOf = (options: readonly SwimOption[], value: string): string => options.find((option) => option.value === value)?.label ?? value;
const listOf = (labels: readonly string[]): string => {
  const words = labels.map((label, index) => (index === 0 ? label : label.toLowerCase()));
  return words.length <= 1 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)!}`;
};

/**
 * What the athlete said, as the words they would have written: one sentence to an answer, each in a form the plan reads as their own ("800 m.", "Freestyle, backstroke and butterfly.", "Fins and kickboard.", "None.", "Returning after a break.").
 * The sentences are the form's, and the athlete chose every word of them.
 */
export function swimAnswerText(answer: SwimAnswer): string {
  const sentences: string[] = [];
  if (answer.distance) {
    const { amount, unit } = answer.distance;
    sentences.push(`${amount} ${unit === "m" ? "m" : unit === "yd" ? "yards" : amount === 1 ? "length" : "lengths"}`);
  }
  if (answer.strokes) sentences.push(listOf(answer.strokes.map((stroke) => labelOf(SWIM_STROKE_OPTIONS, stroke))));
  if (answer.equipment) sentences.push(answer.equipment.length === 0 ? "None" : listOf(answer.equipment.map((item) => labelOf(SWIM_EQUIPMENT_OPTIONS, item))));
  if (answer.level) sentences.push(labelOf(SWIM_LEVEL_OPTIONS, answer.level));
  return sentences.map((sentence) => `${sentence}.`).join(" ");
}
