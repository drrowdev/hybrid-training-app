import { z } from "zod/v4";
import { suggestedGoal } from "./goal-suggestion";
import { actions, completed, currentDiscussion, discussionOptions, editableSessions, evidence, isNextDraft, journal, labels, nextWeek, optionsForDay, planningState, result, sessionDate, skippedWorkout, suggestedAction, suggestedActions, workoutLink, type Evidence, type Journal } from "./training";
import { duration, fullDate } from "./record";

export const goalLift = evidence.shape.goals.element.shape.eventRecord.unwrap().shape.targetLiftsKg.unwrap().keyof();
export type GoalLift = z.infer<typeof goalLift>;

export const liveSnapshot = z.strictObject({
  scope: z.string().length(64), revision: z.string().length(64),
  profileDetails: z.strictObject({
    equipment: z.array(z.string()), swimming: z.array(z.string()), background: z.array(z.string()),
    preferences: z.array(z.string()), limitations: z.array(z.string()),
    limitationStatus: z.enum(["none", "unknown", "active"]),
  }).optional(),
  nativeSwims: z.array(evidence.shape.bookings.element.extend({
    status: z.enum(["scheduled", "started", "completed", "skipped"]), ref: z.string().length(64).optional(),
  })).optional(),
  startedWorkouts: z.array(z.uuid()).optional(),
  liftTargets: z.array(z.strictObject({
    workout: z.int().nonnegative(), set: z.int().nonnegative(), lift: goalLift,
  })).optional(),
  athlete: evidence.extend({ live: z.literal(true) }),
  state: journal, version: z.uuid().nullable(), sync: z.boolean(), reviewing: z.boolean(), canConsult: z.boolean(),
  suggestedAction: suggestedAction.optional(),
  suggestedGoal: suggestedGoal.optional(),
});
export type Live = z.infer<typeof liveSnapshot>;

/** Already-open tabs strictly parse the original interval fields. Recovery is only used by the server. */
export function browserSnapshot(current: Live, version2 = false, version3 = false, version4 = false): Live {
  const history = current.athlete.history.map(entry => {
    if (!entry.watch?.intervals) return entry;
    const { repeats, workSeconds, workMetres } = entry.watch.intervals;
    return { ...entry, watch: { ...entry.watch, intervals: { repeats, workSeconds, workMetres } } };
  });
  const state = { ...current.state };
  if (!version2) {
    delete state.reminderExpiry;
    // A strict older tab must not present obsolete work as ready to accept.
    if (state.draft?.stale) {
      delete state.draft;
      state.pending = null;
    }
  }
  const snapshot = { ...current, state, athlete: { ...current.athlete, history } };
  if (!version4) {
    delete snapshot.liftTargets;
    delete snapshot.startedWorkouts;
  }
  if (!version3) {
    delete snapshot.profileDetails;
    delete snapshot.nativeSwims;
    delete state.daysConfirmed;
    if (snapshot.suggestedGoal?.distanceKm) {
      snapshot.suggestedGoal = { ...snapshot.suggestedGoal };
      delete snapshot.suggestedGoal.distanceKm;
    }
  }
  if (!version2) delete snapshot.suggestedGoal;
  return snapshot;
}

const workoutTarget = z.strictObject({ sessionId: z.uuid(), date: z.iso.date() });

/** Resolve the same editable prescription on the client and again before
 * claiming the journal. Neither the title nor the weekday is an identity. */
export function workoutTargets(live: Live) {
  const { state, athlete } = live;
  if (!live.canConsult || live.sync || live.reviewing || !live.version || state.draft?.stale ||
    !suggestedActions(athlete, state).includes("adjust")) return [];
  const target = planningState(state, "adjust", undefined, athlete);
  const plan = target.pending ?? target.accepted;
  if (!plan) return [];
  return editableSessions(athlete, target).flatMap(({ session, ref }) => {
    const { id, day, sport, title, minutes } = session;
    if (!id || live.startedWorkouts?.includes(id) || workoutLink(state, session) || completed(target, session) ||
      !optionsForDay(athlete, target, day).includes(sport) || plan.sessions.filter(s => s.id === id).length !== 1) return [];
    const date = sessionDate(target.week, day);
    const subject = `${title} · ${day} ${fullDate(date)} · ${duration(minutes)}`;
    const prefix = `Change ${title} (${labels[sport]}, ${day} ${fullDate(date)}, ${duration(minutes)}): `;
    if (prefix.length >= 1600) return [];
    return [{ sessionId: id, session, date, subject, prefix, available: target.available, ref }];
  });
}

export type WorkoutTarget = ReturnType<typeof workoutTargets>[number];

export function sameWorkoutContext(before: Live, next: Live) {
  if (before.scope !== next.scope || before.revision !== next.revision || !next.version ||
    !next.canConsult || next.sync || next.reviewing) return false;
  const previous = before.state.messages;
  if (JSON.stringify(previous) !== JSON.stringify(next.state.messages.slice(0, previous.length))) return false;
  const context = ({ athlete, state, startedWorkouts, nativeSwims, liftTargets, profileDetails }: Live) => JSON.stringify([
    athlete, startedWorkouts, nativeSwims, liftTargets, profileDetails,
    { ...state, messages: undefined, answers: undefined, question: undefined },
  ]);
  return context(before) === context(next);
}

/** Only a confirmed refusal can release a claim without changing the conversation. */
export function canRetryWorkout(before: Live, next: Live, target: z.infer<typeof workoutTarget>) {
  return before.version !== next.version && sameWorkoutContext(before, next) &&
    JSON.stringify(before.state) === JSON.stringify(next.state) &&
    workoutTargets(next).some(w => w.sessionId === target.sessionId && w.date === target.date);
}

export class RetryWorkout extends Error {
  constructor(message: string, readonly refreshed: Live) { super(message); }
}

export const command = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("sync") }),
  z.strictObject({ kind: z.literal("trial") }),
  z.strictObject({ kind: z.literal("forecast") }),
  z.strictObject({ kind: z.literal("consult"), action: z.enum(actions), question: z.string().trim().min(1).max(1600),
    mode: z.enum(["manual", "answer", "automatic"]), requestedReview: z.literal(true).optional(), available: journal.shape.available,
    workout: workoutTarget.optional(),
    ...discussionOptions }),
  z.strictObject({ kind: z.literal("decide"), accept: z.boolean() }),
  z.strictObject({ kind: z.literal("remember"), index: z.number().int().nonnegative(), keep: z.boolean(), until: z.iso.date().optional() }),
  z.strictObject({ kind: z.literal("preferences"), confirmDays: z.literal(true).optional(),
    fromMessage: z.number().int().nonnegative().optional(),
    ...journal.pick({ available: true, reminders: true, delegated: true, reminderExpiry: true }).shape }),
  z.strictObject({ kind: z.literal("match"), sessionId: z.uuid(), ref: z.string().length(64).nullable() }),
  skippedWorkout.extend({ kind: z.literal("skip"), reason: skippedWorkout.shape.reason.nullable() }),
  z.strictObject({ kind: z.literal("feedback"), sessionId: z.uuid(), feedback: result.shape.feedback.min(1).nullable() }),
]);
export type Command = z.infer<typeof command>;
export const liveRequest = liveSnapshot.pick({ version: true, revision: true }).extend({ command });

export function changeWorkout(target: WorkoutTarget, text: string): Extract<Command, { kind: "consult" }> {
  const { sessionId, date, prefix, available } = target;
  return { kind: "consult", mode: "manual", action: "adjust", available,
    workout: { sessionId, date }, question: prefix + text.trim() };
}

export function updateProposal(state: Journal, athlete: Evidence): Extract<Command, { kind: "consult" }> {
  if (!state.pending) throw Error("This proposal is no longer open.");
  const elapsed = athlete.live && nextWeek(state) <= athlete.asOf;
  const sameWeek = (state.draft?.week === state.week && !elapsed) || (state.accepted && isNextDraft(state, athlete));
  const action = sameWeek ? "adjust" : state.accepted ? "next" : "plan";
  const target = planningState(state, action, undefined, athlete);
  return { kind: "consult", mode: "manual", action, available: target.available,
    question: "Update my proposal using my latest goals, instructions, availability and training. Keep what still fits." };
}

/** A changed version alone can be a claim or another device's edit. Require the new exchange. */
export class InterruptedConsultation extends Error {
  constructor(readonly before: Live, readonly intent: Extract<Command, { kind: "consult" }>) {
    super("Couldn’t confirm delivery. Check the conversation before sending again.");
  }

  answeredBy(next: Live) {
    const { before, intent } = this;
    if (intent.mode === "automatic" || next.reviewing || next.sync || !next.version || next.version === before.version ||
      next.scope !== before.scope || next.revision !== before.revision) return false;
    const { state } = next;
    const prior = before.state.messages;
    const added = intent.fromDiscussion ? 1 : intent.mode === "answer" ? 3 : 2;
    if (state.messages.length !== prior.length + added ||
      JSON.stringify(state.messages.slice(0, prior.length)) !== JSON.stringify(prior)) return false;
    const sent = state.messages.at(-2), reply = state.messages.at(-1);
    if (reply?.role !== "coach" || reply.withdrawn || reply.action !== intent.action) return false;
    if (intent.fromDiscussion && !currentDiscussion(before.athlete, before.state, intent)) return false;
    const target = planningState(before.state, intent.action, intent.available, before.athlete, intent.mode);
    if (reply.week !== target.week || (!intent.fromDiscussion && (sent?.role !== "athlete" || sent.withdrawn ||
      sent.text !== intent.question.trim() || sent.action !== intent.action || sent.week !== target.week))) return false;
    if (intent.mode === "answer") {
      const asked = before.state.question, prompt = state.messages.at(-3), answer = state.answers.at(-1);
      return !!asked && prompt?.role === "coach" && !prompt.withdrawn && prompt.action === intent.action &&
        prompt.text === asked.text && prompt.week === asked.week && state.answers.length === before.state.answers.length + 1 &&
        answer?.text === asked.text && answer.week === asked.week && answer.action === asked.action && answer.answer === sent?.text;
    }
    if (intent.action === "discuss") return true;
    if (intent.workout && ((!state.draft && !state.question) || state.question?.action === "discuss")) return true;
    const plan = state.draft ?? state.question;
    return plan?.week === target.week && JSON.stringify(plan.available) === JSON.stringify(target.available);
  }
}
