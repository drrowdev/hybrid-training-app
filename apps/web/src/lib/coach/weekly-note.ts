import type { Revision } from "./accepted-roadmap";
import type { LivedAccount } from "./lived-vs-roadmap";
import type { SpecialistBrief } from "./outbound";
import { MODALITIES } from "./progression-eval";

/**
 * The note the coach writes to the athlete when a week has gone by: what they did against the roadmap, what the weeks ahead now are, and what it would
 * like to know. It does not change the plan: the weeks are worked out by the application and a change to the season goes through the roadmap's gate.
 */
export const WEEKLY_NOTE_SYSTEM = [
  "You are the athlete's coach, writing them a short note now that a week has gone by. You do not write or change the plan. Reply with one JSON object and nothing else.",
  "What you know is in the payload. brief.training.weekly.lived is each complete week since the roadmap was last carried forward: what the roadmap had in it and what the athlete did, in minutes by modality, from their record (the app and the watch together). brief.training.weekly.ahead is the weeks the application has now worked out from where they are, by modality, with what the same week held before. brief.training.weekly.season is their events with dates and priorities, what you proposed each coming phase is for, and what you said each event asks. brief.training.weekly.held is what is in every week because someone else sets it, and unavailable the dates they said they cannot train. Memory and context hold what they told you.",
  "The record says what happened and never why. Do not read illness, tiredness, motivation, stress, sleep or recovery into minutes: how they are is theirs to say. When a pattern needs an explanation, such as a modality they did not do in weeks it was planned, or weeks far above or below the plan, ask them, and say what you would do with each answer. Do not ask what the record already shows.",
  "Write to the athlete in plain words, in the second person, with the weeks and minutes your points rest on. No jargon, no encouragement for its own sake, no number that is not in the payload. Say how the weeks ahead differ from before and why in terms of what they did. Say what you do not know.",
  'Reply {"summary": string, "questions": string[], "suggestion": string | null}. "summary" is what happened and what the weeks ahead look like, in a few sentences. "questions" are only those whose answer would change the plan, and is empty when none would. "suggestion" is a change to the season you would propose if they agree, or null; it is not applied.',
].join("\n");

export const WEEKLY_NOTE_TASK = "Write the athlete's note for the week that has gone by, as the system instructions describe.";

export type WeeklyNoteInput = {
  /** The revision before this carry-forward and the one after it. */
  before: Revision;
  head: Revision;
  lived: LivedAccount;
  /** How many of the weeks ahead are shown. */
  weeks?: number;
};

const minutesOf = (minutes: Record<string, number>) => Object.fromEntries(MODALITIES.filter((key) => minutes[key] > 0).map((key) => [key, minutes[key]]));

/** The weeks that went by as the coach reads them: what the roadmap had in each and what the athlete did, by modality, without what is nothing. */
export const livedForBrief = (lived: LivedAccount) =>
  lived.weeks.map((week) => ({ weekStart: week.weekStart, kind: week.kind, planned: minutesOf(week.planned), did: minutesOf(week.lived), plannedTotal: week.plannedTotal, didTotal: week.livedTotal }));

export function weeklyNoteBrief(input: WeeklyNoteInput): SpecialistBrief {
  const { before, head, lived } = input;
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
      },
    },
  };
}

export type WeeklyNote = { summary: string; questions: string[]; suggestion: string | null };

const isRow = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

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
