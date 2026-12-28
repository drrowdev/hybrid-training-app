import { z } from "zod/v4";
import { completed, recordedSet, sameSession, session, type Journal, type RecordedSet, type Result, type Session } from "./training";

const entry = z.strictObject({
  exercise: z.string(), reps: z.string(), time: z.string(), metres: z.string(), kg: z.string(), rpe: z.string(),
});
export type SetEntry = z.infer<typeof entry>;

/**
 * A workout the athlete has not saved. Typed values stay as typed, and nothing here counts as
 * training until `draftResult` turns it into a result. It is never part of the journal.
 */
export const workoutDraft = z.strictObject({
  week: z.iso.date(), session, skipping: z.boolean(),
  checked: z.array(z.number().int().nonnegative()),
  sets: z.array(recordedSet), entry,
  minutes: z.string(), effort: z.string(), feedback: z.string(),
  // A wall-clock deadline, so a reload resumes the same rest.
  rest: z.strictObject({ endsAt: z.number(), seconds: z.number().int().positive() }).optional(),
});
export type WorkoutDraft = z.infer<typeof workoutDraft>;

const emptyEntry: SetEntry = { exercise: "", reps: "", time: "", metres: "", kg: "", rpe: "" };

export const startDraft = (week: string, item: Session, skipping = false): WorkoutDraft => ({
  week, session: item, skipping, checked: [], sets: [], entry: emptyEntry, minutes: "", effort: "", feedback: "",
});

export const draftFor = (draft: WorkoutDraft | undefined, week: string, item: Session) =>
  draft && draft.week === week && sameSession(draft.session, item) ? draft : undefined;

/** Whether the draft can still be saved against this journal. */
export const draftFits = (draft: WorkoutDraft, state: Journal) => draft.week === state.week &&
  !!state.accepted?.sessions.some(s => sameSession(s, draft.session)) && !completed(state, draft.session);

/** Numbers typed for a set that isn't logged yet. An exercise name on its own isn't a set. */
export const unfinishedSet = ({ entry }: WorkoutDraft) =>
  [entry.reps, entry.time, entry.metres, entry.kg, entry.rpe].some(v => v.trim());

/** Whether discarding the draft would lose anything the athlete put in. */
export const hasInput = (draft: WorkoutDraft) => !!(draft.checked.length || draft.sets.length || draft.rest ||
  unfinishedSet(draft) || draft.entry.exercise.trim() || draft.minutes.trim() || draft.effort.trim() || draft.feedback.trim());

function number(value: string, problem: string, valid: (n: number) => boolean) {
  const typed = value.trim().replace(",", ".");
  if (!typed) return undefined;
  const n = /^\d*\.?\d+$|^\d+\.$/.test(typed) ? Number(typed) : NaN;
  if (!valid(n)) throw Error(problem);
  return n;
}

const whole = (n: number) => Number.isInteger(n) && n > 0;

function seconds(value: string) {
  const clock = /^(\d+):([0-5]\d)$/.exec(value.trim());
  const problem = "Enter time as seconds or m:ss.";
  return clock ? number(String(Number(clock[1]) * 60 + Number(clock[2])), problem, n => n > 0)
    : number(value, problem, n => n > 0);
}

export function parseSet(input: SetEntry): RecordedSet {
  const exercise = input.exercise.trim();
  if (!exercise) throw Error("Enter the exercise.");
  const reps = number(input.reps, "Enter whole reps.", whole);
  const time = seconds(input.time);
  const metres = number(input.metres, "Enter the distance in metres.", n => n > 0);
  if (reps === undefined && time === undefined && metres === undefined) throw Error("Enter reps, time or distance.");
  const kg = number(input.kg, "Enter the weight in kg.", n => n >= 0);
  const rpe = number(input.rpe, "Set RPE goes from 0 to 10.", n => n >= 0 && n <= 10);
  return recordedSet.parse({
    exercise, ...(reps !== undefined && { reps }), ...(time !== undefined && { seconds: time }),
    ...(metres !== undefined && { metres }), ...(kg !== undefined && { kg }), ...(rpe !== undefined && { rpe }),
  });
}

export function logSet(draft: WorkoutDraft): WorkoutDraft {
  const set = parseSet(draft.entry);
  return { ...draft, sets: [...draft.sets, set], entry: { ...emptyEntry, exercise: set.exercise } };
}

export const startRest = (draft: WorkoutDraft, length: number, now: number): WorkoutDraft =>
  ({ ...draft, rest: { endsAt: now + length * 1000, seconds: length } });

export const restLeft = (rest: NonNullable<WorkoutDraft["rest"]>, now: number) =>
  Math.max(0, Math.ceil((rest.endsAt - now) / 1000));

export const clock = (total: number) => `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;

/** The result the athlete is submitting. Anything they didn't enter stays unknown. */
export function draftResult(draft: WorkoutDraft): Result {
  const { session, feedback } = draft;
  if (draft.skipping) return { session, minutes: 0, effort: null, feedback, sets: [], checked: [] };
  if (unfinishedSet(draft)) throw Error("Log or clear the unfinished set.");
  const minutes = number(draft.minutes, "Enter actual minutes as a whole number.", whole);
  if (minutes === undefined) throw Error("Enter actual minutes.");
  const effort = number(draft.effort, "Workout effort goes from 1 to 10.", n => whole(n) && n <= 10);
  return { session, minutes, effort: effort ?? null, feedback, sets: draft.sets, checked: draft.checked };
}
