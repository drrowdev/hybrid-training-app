import type { Revision } from "./accepted-roadmap";
import type { LivedAccount } from "./lived-vs-roadmap";
import { PROGRESS_PROMPT, progressForBrief, WATCH_EFFORT_PROMPT, type ModalityProgress } from "./modality-progress";
import type { SpecialistBrief } from "./outbound";
import { PROGRAM_PROMPT, type ProgramFacts } from "./program-facts";
import { SWIM_PROMPT } from "./swim-facts";
import { MODALITIES } from "./progression-eval";

/**
 * The note the coach writes to the athlete when a week has gone by: what they did against the roadmap, what the weeks ahead now are, and what it would
 * like to know. It does not change the plan: the weeks are worked out by the application and a change to the season goes through the roadmap's gate.
 */
export const WEEKLY_NOTE_SYSTEM = [
  "You are the athlete's coach, writing them a short note now that a week has gone by. You do not write or change the plan. Reply with one JSON object and nothing else.",
  "What you know is in the payload. brief.training.weekly.lived is each complete week since the roadmap was last carried forward: what the roadmap had in it and what the athlete did, in minutes by modality, from their record (the app and the watch together). brief.training.weekly.ahead is the weeks the application has now worked out from where they are, by modality, with what the same week held before. brief.training.weekly.season is their events with dates and priorities, what you proposed each coming phase is for, and what you said each event asks. brief.training.weekly.held is what is in every week because someone else sets it, and unavailable the dates they said they cannot train. Memory and context hold what they told you.",
  `brief.training.weekly.${PROGRESS_PROMPT} ${WATCH_EFFORT_PROMPT} In the note say where a lift or a sport is moving and where the record cannot tell, in plain words with the weeks and kilos the point rests on; a suggestion about a training max or a test goes in suggestion, which is not applied.`,
  `brief.training.weekly.${PROGRAM_PROMPT}`,
  SWIM_PROMPT,
  "The record says what happened and never why. Do not read illness, tiredness, motivation, stress, sleep or recovery into minutes: how they are is theirs to say. When a pattern needs an explanation, such as a modality they did not do in weeks it was planned, or weeks far above or below the plan, ask them in one short sentence, without saying what you would do with the answer. Do not ask what the record already shows.",
  "The athlete sees, beside your note, their minutes by modality for the latest week against the plan, and the weeks ahead as bars with what each week was before. Do not repeat those minutes: say what they mean. State the figures that are not shown there, such as kilos, paces, distances and the weeks a point rests on, and no others. Write to the athlete in plain words, in the second person. No jargon, no encouragement for its own sake, no number that is not in the payload. Say how the weeks ahead differ from before and why in terms of what they did. Say what you do not know.",
  'Reply {"summary": string, "questions": string[], "suggestion": string | null}. "summary" is two or three short paragraphs separated by a blank line, in all at most 90 words: what happened, then where a lift or a sport is moving or the record cannot tell, then how the weeks ahead differ and why. "questions" are only those whose answer would change the plan, each one short sentence, and is empty when none would. "suggestion" is a change to the season you would propose if they agree, or null, in one sentence of at most 25 words; it is not applied.',
].join("\n");

export const WEEKLY_NOTE_TASK = "Write the athlete's note for the week that has gone by, as the system instructions describe.";

export type WeeklyNoteInput = {
  /** The revision before this carry-forward and the one after it. */
  before: Revision;
  head: Revision;
  lived: LivedAccount;
  /** How many of the weeks ahead are shown. */
  weeks?: number;
  /** What the record shows beyond minutes, as of the same day. */
  progress?: ModalityProgress | null;
  /** The programs he is running in the app, as of the same day. */
  program?: readonly ProgramFacts[];
};

const minutesOf = (minutes: Record<string, number>) => Object.fromEntries(MODALITIES.filter((key) => minutes[key] > 0).map((key) => [key, minutes[key]]));

/** The weeks that went by as the coach reads them: what the roadmap had in each and what the athlete did, by modality, without what is nothing. */
export const livedForBrief = (lived: LivedAccount) =>
  lived.weeks.map((week) => ({ weekStart: week.weekStart, kind: week.kind, planned: minutesOf(week.planned), did: minutesOf(week.lived), plannedTotal: week.plannedTotal, didTotal: week.livedTotal }));

export function weeklyNoteBrief(input: WeeklyNoteInput): SpecialistBrief {
  const { before, head, lived } = input;
  const shownProgress = input.progress ? progressForBrief(input.progress) : {};
  const start = head.facts.start;
  const ahead = head.skeleton.weeks.slice(0, input.weeks ?? 4);
  return {
    kind: "weekly-note",
    training: {
      weekly: {
        today: lived.asOf,
        lived: livedForBrief(lived),
        ahead: ahead.map((week) => {
          const earlier = before.skeleton.weeks.find((entry) => entry.weekStart === week.weekStart);
          return { weekStart: week.weekStart, kind: week.kind, ...(week.race ? { event: true } : {}), minutes: minutesOf(week.minutes), total: week.total, ...(earlier ? { before: { total: earlier.total, minutes: minutesOf(earlier.minutes) } } : {}) };
        }),
        season: {
          events: head.facts.events.map((event) => ({ date: event.date, ...(event.name !== undefined ? { name: event.name } : {}), kind: event.kind, priority: event.priority })),
          phases: head.intents.filter((phase) => phase.until >= start).slice(0, 4).map((phase) => ({ role: phase.role, from: phase.from, until: phase.until, objective: phase.objective, targets: phase.targets, ...(phase.longRide !== undefined ? { longRide: phase.longRide } : {}) })),
          ...(head.doses && head.doses.length > 0 ? { eventAsks: head.doses.filter((dose) => dose.event >= start).map((dose) => ({ event: dose.event, modality: dose.modality, minimum: dose.minimum, recommended: dose.recommended, basis: dose.basis, why: dose.why })) } : {}),
        },
        ...(head.facts.held && Object.values(head.facts.held).some((minutes) => (minutes ?? 0) > 0) ? { held: head.facts.held } : {}),
        ...(head.unavailable.length > 0 ? { unavailable: head.unavailable } : {}),
        ...(shownProgress.training ? { progress: shownProgress.training } : {}),
        ...(input.program && input.program.length > 0 ? { program: input.program } : {}),
      },
    },
    ...(shownProgress.garmin ? { garmin: { progress: shownProgress.garmin } } : {}),
    ...(shownProgress.health ? { health: { progress: shownProgress.health } } : {}),
  };
}

export type WeeklyNote = { summary: string; questions: string[]; suggestion: string | null };

const isRow = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const MONTHS = "Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec";
/** Dates are left out of a count of numbers: the day of a date is not a measure, and a payload full of dates would match any day a note cites as a kilo. */
const withoutDates = (text: string) =>
  text.replace(/\b\d{4}-\d{2}-\d{2}\b/g, " ").replace(/\b\d{2}-\d{2}\b/g, " ").replace(new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:${MONTHS})[a-z]*\\b|\\b(?:${MONTHS})[a-z]*\\s+\\d{1,2}\\b`, "gi"), " ");

/**
 * The numbers a note states that are nowhere in what the coach was given, dates aside. A figure the coach worked out from two it was given shows here too, so this is a list to look at
 * and not a verdict: a number that is in the payload cannot have been invented by the note, though it may be the wrong one, and one that is not has to be explained by a sum.
 */
export function numbersNotGiven(note: WeeklyNote, payload: string): string[] {
  // Text is read as a person writes: 3,600 is three thousand six hundred and 4,2 is four and two tenths.
  const THOUSANDS = /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/;
  const numbers = (text: string) => withoutDates(text).match(/\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:[.,]\d+)?/g)?.map((value) => String(Number(THOUSANDS.test(value) ? value.replaceAll(",", "") : value.replace(",", ".")))) ?? [];
  // The payload is JSON, where a comma only separates two values: its numbers are the numbers it holds, and only the text inside it is read as a person writes. A payload that is not JSON is read as text.
  const given = new Set<string>();
  const collect = (value: unknown): void => {
    if (typeof value === "number") { if (Number.isFinite(value)) given.add(String(value)); }
    else if (typeof value === "string") numbers(value).forEach((entry) => given.add(entry));
    else if (Array.isArray(value)) value.forEach(collect);
    else if (isRow(value)) Object.values(value).forEach(collect);
  };
  try { collect(JSON.parse(payload)); } catch { numbers(payload).forEach((entry) => given.add(entry)); }
  return [...new Set([note.summary, ...note.questions, note.suggestion ?? ""].flatMap(numbers).filter((value) => !given.has(value)))];
}

/** The note as written; one that is not what was asked for is reported and not repaired. */
export function parseWeeklyNote(reply: string): { note: WeeklyNote } | { errors: string[] } {
  const start = reply.indexOf("{");
  const end = reply.lastIndexOf("}");
  if (start < 0 || end <= start) return { errors: ["The reply holds no note."] };
  let raw: unknown;
  try { raw = JSON.parse(reply.slice(start, end + 1)); } catch { return { errors: ["The reply is not valid JSON."] }; }
  if (!isRow(raw)) return { errors: ["The reply is not an object."] };
  const errors: string[] = [];
  if (typeof raw["summary"] !== "string" || raw["summary"].trim() === "") errors.push("The note has no summary.");
  if (!Array.isArray(raw["questions"]) || !raw["questions"].every((entry) => typeof entry === "string" && entry.trim() !== "")) errors.push("The questions are not a list of questions.");
  if (raw["suggestion"] !== null && raw["suggestion"] !== undefined && typeof raw["suggestion"] !== "string") errors.push("The suggestion is neither text nor null.");
  if (errors.length > 0) return { errors };
  return { note: { summary: (raw["summary"] as string).trim(), questions: raw["questions"] as string[], suggestion: typeof raw["suggestion"] === "string" && raw["suggestion"].trim() !== "" ? raw["suggestion"].trim() : null } };
}
