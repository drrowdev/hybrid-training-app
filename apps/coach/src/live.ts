import { z } from "zod/v4";
import { suggestedGoal } from "./goal-suggestion";
import { actions, calendarSports, completed, currentDiscussion, days, discussionOptions, editableSessions, evidence, holdWeek, isNextDraft, journal, labels, nextWeek, planningState, result, sameSession, sessionDate, skippedWorkout, suggestedAction, suggestedActions, workoutLink, type Evidence, type Journal } from "./training";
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
  /** Workouts with an open log: started, not finished or deleted. */
  activeWorkouts: z.array(z.uuid()).optional(),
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
export function browserSnapshot(current: Live, version2 = false, version3 = false, version4 = false, version5 = false,
  version6 = false): Live {
  const history = current.athlete.history.map(entry => {
    if (!entry.watch?.intervals) return entry;
    const { repeats, workSeconds, workMetres } = entry.watch.intervals;
    return { ...entry, watch: { ...entry.watch, intervals: { repeats, workSeconds, workMetres } } };
  }).map(({ statedTime, ...entry }) => version6 && statedTime ? { ...entry, statedTime } : entry);
  const state = { ...current.state };
  // Only the server reads these; open tabs reject draft and message fields they don't know.
  if (state.later) {
    // The later week's approval still shows with the past weeks while this one is being changed.
    if (state.later.approved) state.archive = [...state.archive, state.later.approved];
    delete state.later;
  }
  if (state.draft) { state.draft = { ...state.draft }; delete state.draft.held; }
  state.messages = state.messages.map(({ lasting: _, replaces: __, ...message }) => message);
  if (!version5) {
    if (state.draft) { state.draft = { ...state.draft }; delete state.draft.daysEdited; }
    if (state.question) { state.question = { ...state.question }; delete state.question.daysEdited; }
  }
  if (!version6) {
    delete state.times;
    delete state.liftChecks;
  }
  if (!version2) {
    delete state.reminderExpiry;
    // A strict older tab must not present obsolete work as ready to accept.
    if (state.draft?.stale) {
      delete state.draft;
      state.pending = null;
    }
  }
  const bookings = version5 ? current.athlete.bookings : current.athlete.bookings.map(({ bookingRef: _, timeBasis: __, ...booking }) => booking);
  const snapshot = { ...current, state, athlete: { ...current.athlete, history, bookings } };
  if (!version4) {
    delete snapshot.liftTargets;
    delete snapshot.startedWorkouts;
    delete snapshot.activeWorkouts;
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
  if (!live.canConsult || live.sync || live.reviewing || !live.version) return [];
  // A question still waiting for an answer doesn't hold back changing one chosen workout.
  const state = { ...live.state, question: undefined };
  // This week stays open to changes while the next one is proposed or approved.
  const held = holdWeek(live.athlete, state, live.athlete.asOf);
  return [...targetsIn(live, state), ...held ? targetsIn(live, held) : []];
}

function targetsIn(live: Live, state: Journal) {
  const { athlete } = live;
  if (state.draft?.stale || !suggestedActions(athlete, state).includes("adjust")) return [];
  const target = planningState(state, "adjust", undefined, athlete);
  const plan = target.pending ?? target.accepted;
  if (!plan) return [];
  return editableSessions(athlete, target).flatMap(({ session, ref }) => {
    const { id, day, sport, title, minutes } = session;
    if (!id || live.startedWorkouts?.includes(id) || workoutLink(state, session) || completed(target, session) ||
      !calendarSports(athlete, target, day).includes(sport) || plan.sessions.filter(s => s.id === id).length !== 1) return [];
    const date = sessionDate(target.week, day);
    const subject = `${title} · ${day} ${fullDate(date)} · ${duration(minutes)}`;
    const prefix = `Change ${title} (${labels[sport]}, ${day} ${fullDate(date)}, ${duration(minutes)}): `;
    if (prefix.length >= 1600) return [];
    return [{ sessionId: id, session, date, subject, prefix, available: target.available, ref }];
  });
}

export type WorkoutTarget = ReturnType<typeof workoutTargets>[number];

// A replacement receives a fresh ID. Only a confirmed single-workout edit
// with every other ID and prescription accounted for establishes the pair.
export function workoutRevision(before: Live, next: Live, target: WorkoutTarget) {
  const prior = before.state.pending?.sessions;
  const revised = next.state.pending?.sessions;
  const week = next.state.draft?.week;
  if (!prior || !revised || !week || week !== before.state.draft?.week || next.state.draft?.stale ||
    before.scope !== next.scope || before.revision !== next.revision || before.version === next.version ||
    sessionDate(week, target.session.day) !== target.date || !next.version || next.sync || next.reviewing) return;
  const closed = next.state.decisions.at(-1);
  if (next.state.decisions.length !== before.state.decisions.length + 1 ||
    closed?.outcome !== "superseded" || closed.week !== week ||
    JSON.stringify(closed.proposal) !== JSON.stringify(before.state.pending)) return;
  const old = prior.find(s => s.id === target.sessionId);
  if (!old || !sameSession(old, target.session) || prior.some(s => !s.id) ||
    new Set(prior.map(s => s.id)).size !== prior.length) return;
  const remaining = new Map(revised.map(s => [s.id, s]));
  if (remaining.has(undefined) || remaining.size !== revised.length || remaining.has(target.sessionId)) return;
  for (const item of prior) {
    if (item === old) continue;
    const kept = remaining.get(item.id);
    if (!kept || !sameSession(kept, item)) return;
    remaining.delete(item.id);
  }
  const replacement = remaining.values().next().value;
  if (remaining.size > 1 || (replacement && sameSession(old, replacement))) return;
  return { old, replacement, week };
}

export function sameWorkoutContext(before: Live, next: Live) {
  if (before.scope !== next.scope || before.revision !== next.revision || !next.version ||
    !next.canConsult || next.sync || next.reviewing) return false;
  const previous = before.state.messages;
  if (JSON.stringify(previous) !== JSON.stringify(next.state.messages.slice(0, previous.length))) return false;
  const context = ({ athlete, state, startedWorkouts, activeWorkouts, nativeSwims, liftTargets, profileDetails }: Live) => JSON.stringify([
    athlete, startedWorkouts, activeWorkouts, nativeSwims, liftTargets, profileDetails,
    { ...state, messages: undefined, answers: undefined, question: undefined },
  ]);
  return context(before) === context(next);
}

/** A question already open before an exchange says nothing about its reply. */
export function askedNow(before: Live, next: Live) {
  const { question } = next.state;
  return JSON.stringify(question) === JSON.stringify(before.state.question) ? undefined : question;
}

export function clarifiedWorkoutText(before: Live, next: Live, original: string) {
  const question = before.state.question;
  const reply = next.state.answers.at(-1);
  if (question?.action !== "discuss" || !reply || reply.action !== question.action ||
    reply.week !== question.week || reply.text !== question.text || before.version === next.version ||
    next.state.answers.length !== before.state.answers.length + 1 || !sameWorkoutContext(before, next)) return;
  return `${original}\n${reply.answer}`;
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

export class RefreshInProgress extends Error {}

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
  z.strictObject({ kind: z.literal("time"), ref: z.string().length(64), minutes: z.int().min(1).max(1440).nullable() }),
  skippedWorkout.extend({ kind: z.literal("skip"), reason: skippedWorkout.shape.reason.nullable() }),
  z.strictObject({ kind: z.literal("lift"), sessionId: z.uuid(), exercise: z.string().min(1).max(80),
    done: z.boolean().nullable() }),
  z.strictObject({ kind: z.literal("feedback"), sessionId: z.uuid(), feedback: result.shape.feedback.min(1).nullable() }),
  z.strictObject({ kind: z.literal("move"), sessionId: z.uuid(), date: z.iso.date(), day: z.enum(days) }),
  z.strictObject({ kind: z.literal("dismiss"), question: z.string().min(1) }),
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

/** Only the added decision on this dated proposal proves it. A new version or a missing draft doesn't. */
export function decisionConfirmed(before: Live, next: Live, accept: boolean) {
  const { pending, draft, decisions, week } = before.state;
  const closed = next.state.decisions.at(-1);
  return !!pending && next.scope === before.scope && next.version !== before.version &&
    next.state.decisions.length === decisions.length + 1 &&
    JSON.stringify(next.state.decisions.slice(0, -1)) === JSON.stringify(decisions) &&
    closed?.outcome === (accept ? "accepted" : "declined") && closed.week === (draft?.week ?? week) &&
    JSON.stringify(closed.proposal) === JSON.stringify(pending);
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
    const held = intent.workout && holdWeek(before.athlete, before.state, intent.workout.date);
    const base = held || before.state;
    // A change proposed for this week also records that the next week's proposal was set aside.
    const setAside = held && before.state.pending && state.draft?.week === held.week ? 1 : 0;
    const added = (intent.fromDiscussion ? 1 : intent.mode === "answer" ? 3 : 2) + setAside;
    if (state.messages.length !== prior.length + added ||
      JSON.stringify(state.messages.slice(0, prior.length)) !== JSON.stringify(prior)) return false;
    const sent = state.messages.at(-2), reply = state.messages.at(-1);
    if (reply?.role !== "coach" || reply.withdrawn || reply.action !== intent.action) return false;
    if (intent.fromDiscussion && !currentDiscussion(before.athlete, before.state, intent)) return false;
    const target = planningState(base, intent.action, intent.available, before.athlete, intent.mode);
    if (reply.week !== target.week || (!intent.fromDiscussion && (sent?.role !== "athlete" || sent.withdrawn ||
      sent.text !== intent.question.trim() || sent.action !== intent.action || sent.week !== target.week))) return false;
    if (intent.mode === "answer") {
      const asked = before.state.question, prompt = state.messages.at(-3), answer = state.answers.at(-1);
      return !!asked && prompt?.role === "coach" && !prompt.withdrawn && prompt.action === intent.action &&
        prompt.text === asked.text && prompt.week === asked.week && state.answers.length === before.state.answers.length + 1 &&
        answer?.text === asked.text && answer.week === asked.week && answer.action === asked.action && answer.answer === sent?.text;
    }
    if (intent.action === "discuss") return true;
    // Optional feedback stays open across other work and says nothing about this reply.
    const asked = askedNow(before, next);
    const open = asked?.performance ? undefined : asked;
    const drafted = held ? state.draft?.week === held.week : !!state.draft;
    if (intent.workout && ((!drafted && !open) || open?.action === "discuss")) return true;
    const plan = state.draft ?? open;
    // A reply that reprinted the approved week leaves no draft behind.
    if (!plan) return !state.pending && state.week === target.week &&
      JSON.stringify(target.available) === JSON.stringify(state.available) &&
      JSON.stringify(state.accepted) === JSON.stringify(before.state.accepted);
    return plan.week === target.week && JSON.stringify(plan.available) === JSON.stringify(target.available);
  }
}
