import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod/v4";
import { liveRequest, workoutTargets, type Live } from "../../../../coach/src/live";
import { WorkoutChangeRejected } from "../../../../coach/src/proposal-edit";
import { awaitedAnswer, changePreferences, confirmLift, currentDiscussion, decide, dismissQuestion, displacedByProposal, evidence, expireReminders, holdWeek, journal, matchChoices, matchWorkout, moveWorkout, noteWorkout, planningBlocker, planningState, proposalIsCurrent, recheckRecord, refreshRecord, rememberMessage, repeatsApproval, reportSkip, respond, restoreLater, reviewAction, reviewReady, sameSession, sessionDate, start, stateTime, suggestedActions, weekOf, withTimes,
  type Journal, type Reply } from "../../../../coach/src/training";
import type { liveRecord } from "./head-coach-live";
import { goalRequest } from "./head-coach-goals";
import { forecastBinding, trialBinding } from "./head-coach-trial";

type RecordData = ReturnType<typeof liveRecord> & { startedWorkouts?: readonly string[]; activeWorkouts?: readonly string[] };
const definition = z.strictObject({
  state: journal, basis: z.string(), training: z.string(), asOf: z.iso.date(), leaseUntil: z.number().optional(),
  standing: z.array(z.strictObject({ until: z.iso.date().nullable(), hash: z.string() })).optional(),
  planner: z.enum(["head", "sxc"]).optional(),
  selection: z.uuid().optional(),
  legacy: z.record(z.uuid(), z.number()).optional(),
  prior: journal.optional(),
  detached: z.array(z.uuid()).optional(),
});
type Definition = z.infer<typeof definition>;
const row = z.strictObject({ version: z.uuid(), definition });
type Row = z.infer<typeof row>;
export class JournalConflict extends Error {}
export class CoachingDisabled extends Error {}
export type Planner = NonNullable<Definition["planner"]>;
export type JournalStore = Pick<ReturnType<typeof journalStore>, "read" | "replace">;

export function journalStore(own: SupabaseClient, admin: () => SupabaseClient, userId: string) {
  return {
    async read(): Promise<Row | null> {
      const result = await own.from("head_coach_journals").select("version,definition").eq("user_id", userId).maybeSingle();
      if (result.error) throw Error("Cannot load the Head Coach journal.");
      return result.data === null ? null : row.parse(result.data);
    },
    async rotate(expected: string) {
      // Don't round-trip an older definition through today's journal schema just to consume a selector.
      const result = await admin().from("head_coach_journals").update({ version: randomUUID() })
        .eq("user_id", userId).eq("version", expected).select("version").maybeSingle();
      if (result.error) throw Error("Cannot claim the comparison.");
      if (!result.data) throw new JournalConflict();
    },
    async replace(expected: string | null, value: Definition): Promise<Row> {
      const table = admin().from("head_coach_journals");
      const next = { version: randomUUID(), definition: definition.parse(value) };
      const write = expected === null ? table.insert({ user_id: userId, ...next })
        : table.update(next).eq("user_id", userId).eq("version", expected);
      const result = await write.select("version").maybeSingle();
      if (result.error?.code === "23505" || (!result.error && !result.data)) throw new JournalConflict();
      if (result.error) throw Error("Cannot save the Head Coach journal.");
      return next;
    },
  };
}

function empty(today: string): Definition {
  return { state: start({ asOf: today }), basis: "", training: "", asOf: today };
}

export function plannerOf(saved: Row | null): Planner {
  return saved?.definition.planner ?? "sxc";
}

export async function selectPlanner(store: JournalStore, expectedVersion: string | null, planner: Planner, today: string) {
  const saved = await store.read();
  const current = saved?.definition ?? empty(today);
  if ((saved?.version ?? null) !== expectedVersion || (current.leaseUntil ?? 0) > Date.now() ||
    Object.values(current.legacy ?? {}).some(until => until > Date.now())) throw new JournalConflict();
  if (saved && plannerOf(saved) === planner) return saved;
  const next = { ...current, planner, selection: randomUUID(), legacy: {}, leaseUntil: 0 };
  const state = current.state;
  if (planner === "head" && !state.accepted && !current.selection) {
    // Retain the shadow journal for history, outside the conversation and recommendation context.
    if (saved) next.prior = state;
    next.state = { ...start({ asOf: today }), available: state.regularDays ?? state.available,
      delegated: state.delegated, reminders: state.reminders, reminderExpiry: state.reminderExpiry };
    next.training = "";
    next.basis = "";
  } else {
    next.state = refreshRecord(state, false);
    delete next.state.question;
  }
  return store.replace(expectedVersion, next);
}

// A legacy request writes more than one table. Hold its place across the whole request,
// including provider calls. Claims can overlap (chat can enqueue a worker before returning).
export async function withLegacy<T>(store: JournalStore, run: (selection: string | null) => Promise<T>): Promise<T | null> {
  const id = randomUUID();
  let selection: string | null | undefined;
  async function claim(acquire: boolean) {
    for (let attempt = 0; ; attempt++) {
      const saved = await store.read();
      if (plannerOf(saved) !== "sxc") return false;
      const current = saved?.definition ?? empty(new Date().toISOString().slice(0, 10));
      if (selection !== undefined && selection !== (current.selection ?? null)) return false;
      selection = current.selection ?? null;
      const legacy = Object.fromEntries(Object.entries(current.legacy ?? {}).filter(([, until]) => until > Date.now()));
      if (acquire) legacy[id] = Date.now() + 10 * 60_000;
      else delete legacy[id];
      try {
        await store.replace(saved?.version ?? null, { ...current, legacy });
        return true;
      } catch (error) {
        if (!(error instanceof JournalConflict) || attempt >= 3) throw error;
      }
    }
  }
  if (!await claim(true)) return null;
  try { return await run(selection ?? null); }
  finally { await claim(false); }
}

export function approvedSessions(state: Journal) {
  const later = state.later?.approved ? [state.later.approved] : [];
  return [...state.archive, { week: state.week, plan: state.accepted }, ...later].flatMap(({ week, plan }) =>
    (plan?.sessions ?? []).flatMap(item => item.id ? [{ week, item, id: item.id, date: sessionDate(week, item.day) }] : []));
}

function connectLogs(record: RecordData, current: Definition) {
  let state = current.state;
  const refs = new Set(record.athlete.history.flatMap(entry => entry.refs ?? []));
  for (const { week, item, id } of approvedSessions(state)) {
    const ref = record.logRef(id);
    if (!refs.has(ref) || current.detached?.includes(id) || state.links.some(link => link.sessionId === id) ||
      week === state.later?.approved?.week) continue;
    // An automatic match is not feedback: the snapshot rechecks the draft against it.
    if (matchChoices(record.athlete, state, week, item).filter(s => s.refs?.includes(ref)).length === 1)
      state = { ...matchWorkout(record.athlete, state, id, ref), draft: state.draft, reviewDue: state.reviewDue,
        ...(state.later && { later: state.later }) };
  }
  return state;
}

/** One hash for each thing the athlete has set or booked, with the last day it applies. */
export function standingOf(athlete: RecordData["athlete"]) {
  const { goals, recentEvents, weeklyLimit, fixedMinutes, preferences, external, absences, limits,
    allowsDoubles, limitations, bookings } = athlete;
  const entry = (kind: string, item: unknown, until: string | null = null) =>
    ({ until, hash: createHash("sha256").update(JSON.stringify([kind, item])).digest("hex") });
  return [
    entry("settings", { recentEvents, weeklyLimit, fixedMinutes, preferences, external, allowsDoubles, limitations }),
    ...goals.map(g => entry("goal", g, g.date ?? null)),
    ...absences.map(a => entry("absence", a, a.until)),
    ...limits.map(l => entry("limit", l, l.until ?? null)),
    // An estimate moves with the record. The approval checks hold it to the weekly limit.
    // Bookings are marked so that one after the drafted week can be told from the rest.
    ...bookings.map(b => entry("booking", b.timeBasis === "estimated" ? { ...b, minutes: null } : b, b.date))
      .map(e => ({ ...e, hash: `booking:${e.hash}` })),
  ];
}

/** Bookings after the drafted week `end` don't retire the draft, whether added, changed or removed. */
function sameStanding(saved: ReturnType<typeof standingOf>, now: ReturnType<typeof standingOf>, today: string,
  end: string | undefined) {
  const later = (e: (typeof now)[number]) => !!end && e.hash.startsWith("booking:") && e.until! > end;
  const bare = (e: (typeof now)[number]) => e.hash.replace("booking:", "");
  // Standing saved before bookings were marked still lets an added later booking through.
  const added = new Set(now.filter(later).map(bare));
  const current = (all: typeof now) => all.filter(e => (!e.until || e.until >= today) && !later(e) && !added.has(bare(e)))
    .map(bare).sort();
  return isDeepStrictEqual(current(saved), current(now));
}

export function snapshot(record: RecordData, saved: Row | null, now: number): Live {
  const monday = weekOf(record.athlete.asOf);
  const current = saved && { ...saved.definition, state: restoreLater(saved.definition.state, monday) };
  const draft = current?.state.draft;
  const firstWeek = current?.planner === "head" ? start(record.athlete).week : monday;
  // A first draft for this week stays open on the Monday it starts.
  const unstarted = current && !current.state.accepted && current.state.week < firstWeek &&
    !(current.state.pending && draft && !draft.stale && draft.week >= monday);
  const elapsed = current && draft && !draft.stale && (draft.week < monday || current.state.pending?.sessions.some(s => {
    const date = sessionDate(draft.week, s.day);
    return date >= current.asOf && date < record.athlete.asOf;
  }));
  const matched = current?.planner === "head" ? connectLogs(record, current) : current?.state;
  let state = matched ? expireReminders(matched, record.athlete.asOf) : start(record.athlete);
  const changed = !!current && current.basis !== record.basis && current.basis !== record.legacyBasis;
  // A saved proposal without a fingerprint gets one while its record is known to be unchanged.
  const unmarked = !!current && !current.standing && current.basis === record.basis && !!state.pending && !draft?.stale;
  const sync = !current || changed || unmarked || !!elapsed || !!unstarted || state !== saved!.definition.state ||
    (!!state.pending && !draft?.stale && !proposalIsCurrent(state, record.athlete));
  if (current && sync) {
    const newResults = !!current.training && current.training !== record.training;
    // Without a fingerprint a changed record can't be told from changed settings.
    const outdated = (week: string | undefined) => changed && (!current.standing ||
      !sameStanding(current.standing, standingOf(record.athlete), record.athlete.asOf, week && sessionDate(week, "Sun")));
    const replaced = !!elapsed || !!unstarted || (!!state.pending && outdated(draft?.week));
    const { later } = state;
    state = replaced ? refreshRecord(state, newResults) : recheckRecord(record.athlete, state, newResults);
    // A held proposal is judged against changes up to its own week, not the week open for a change.
    if (later) state = { ...state, later: later.draft && !later.draft.stale && outdated(later.draft.week)
      ? { ...later, draft: { ...later.draft, stale: true } } : later };
  }
  return { scope: record.scope, athlete: withTimes(record.athlete, state, false), revision: record.revision, version: saved?.version ?? null,
    ...(record.startedWorkouts && { startedWorkouts: record.startedWorkouts.filter(id =>
      (state.pending ?? state.accepted)?.sessions.some(s => s.id === id) ||
      // This week's workouts can still be changed while a later week is open.
      approvedSessions(state).some(s => s.id === id && s.week === monday)) }),
    // Includes a workout the draft removes, and one left open in an earlier week.
    ...(record.activeWorkouts && { activeWorkouts: record.activeWorkouts.filter(id =>
      approvedSessions(state).some(s => s.id === id)) }),
    state: unstarted ? { ...state, week: firstWeek, available: state.regularDays ?? state.available, question: undefined } : state,
    sync, canConsult: record.canConsult, reviewing: (current?.leaseUntil ?? 0) > now };
}

type Consultation = Extract<z.infer<typeof liveRequest>["command"], { kind: "consult" }>;
type Consult = (state: Journal, request: Consultation & { requestedWorkout?: string }, trial: boolean) => Promise<Reply>;
export const trialQuestion = "Build my season around my goals. Give me the first week of workouts and explain the trade-offs.";

function afterFirstTrial(state: Journal, asOf: string) {
  const [decision] = state.decisions;
  const [request, reply] = state.messages;
  return state.decisions.length === 1 && decision?.outcome === "superseded" && decision.week <= asOf &&
    state.messages.length === 2 && request?.role === "athlete" && request.text === trialQuestion &&
    reply?.role === "coach" && reply.text === decision.reason &&
    state.messages.every(m => !m.withdrawn && m.action === "plan" && m.week === decision.week) &&
    !state.accepted && !state.pending && !state.draft && !state.question && !state.approvedGoals &&
    !state.archive.length && !state.answers.length && !state.results.length && !state.links.length && !state.skips?.length;
}

export function prospectiveWeek({ athlete, state, scope, revision, version, reviewing, canConsult }: Live) {
  if (reviewing || canConsult || !version || !afterFirstTrial(state, athlete.asOf)) return;
  const available = state.regularDays ?? state.available;
  const fresh = { ...start(athlete), available, delegated: state.delegated, reminders: state.reminders, reminderExpiry: state.reminderExpiry };
  return { fresh, binding: forecastBinding(scope, revision, version, fresh.week), blocker: planningBlocker(athlete, fresh) };
}

export async function handleJournal(store: Pick<ReturnType<typeof journalStore>, "read" | "replace">, record: RecordData,
  body: unknown, consult: Consult, deadline: number, approvedTrial?: string): Promise<Live & { forecast?: Reply & { week: string } }> {
  const { version, revision, command } = liveRequest.parse(body);
  const saved = await store.read();
  const current = snapshot(record, saved, Date.now());
  if (current.reviewing || version !== current.version || revision !== current.revision) throw new JournalConflict();
  const { athlete, state } = current;
  const active = record.activeWorkouts ?? [];
  const content = { ...saved?.definition, leaseUntil: undefined, state, basis: record.basis, training: record.training,
    standing: standingOf(record.athlete), asOf: athlete.asOf };
  const commit = async (next: Journal, expected = version) =>
    snapshot(record, await store.replace(expected, { ...content, state: restoreLater(next) }), Date.now());
  switch (command.kind) {
    case "sync": return current.sync ? commit(state) : current;
    case "decide": {
      if (!state.pending || (command.accept && (state.draft?.stale || displacedByProposal(state, active))))
        throw new JournalConflict();
      return commit(decide(state, command.accept, athlete));
    }
    case "remember":
      if (command.until && (!command.keep || command.until < athlete.asOf)) throw new JournalConflict();
      return commit(rememberMessage(state, command.index, command.keep, command.until));
    case "preferences": {
      const { available, delegated, reminders, reminderExpiry } = command;
      if (!available.length || delegated.some(s => !athlete.external.some(p => p.sport === s))) throw new JournalConflict();
      if (reminderExpiry && (new Set(reminderExpiry.map(e => e.line)).size !== reminderExpiry.length ||
        reminderExpiry.some(e => !reminders.includes(e.line) || e.until < athlete.asOf))) throw new JournalConflict();
      if (command.fromMessage !== undefined && state.messages[command.fromMessage]?.role !== "athlete") throw new JournalConflict();
      // The reviewed text replaces the message in recall, even after that instruction is forgotten.
      const source = command.fromMessage === undefined ? state : rememberMessage(state, command.fromMessage, false);
      const next = changePreferences(source, { available, delegated, reminders, reminderExpiry });
      return commit(command.confirmDays ? { ...next, daysConfirmed: true } : next);
    }
    case "match": {
      // The open log is this workout's record until it is finished or removed.
      if (command.ref && active.includes(command.sessionId)) throw new JournalConflict();
      const detached = (content.detached ?? []).filter(id => id !== command.sessionId);
      if (!command.ref) detached.push(command.sessionId);
      content.detached = detached;
      return commit(matchWorkout(athlete, state, command.sessionId, command.ref));
    }
    case "time": return commit(stateTime(athlete, state, command.ref, command.minutes));
    case "lift":
      if (command.done !== null && active.includes(command.sessionId)) throw new JournalConflict();
      return commit(confirmLift(athlete, state, command.sessionId, command.exercise, command.done));
    case "skip":
      if (command.reason !== null && active.includes(command.sessionId)) throw new JournalConflict();
      return commit(reportSkip(athlete, state, command.sessionId, command.reason));
    case "feedback": return commit(noteWorkout(athlete, state, command.sessionId, command.feedback));
    case "move":
      // A workout with a log started is the log's to finish.
      if (active.includes(command.sessionId) || record.startedWorkouts?.includes(command.sessionId)) throw new JournalConflict();
      return commit(moveWorkout(athlete, state, command.sessionId, command.date, command.day));
    case "dismiss": return commit(dismissQuestion(state, command.question));
    case "forecast": {
      const target = prospectiveWeek(current);
      if (!saved || !target || approvedTrial !== target.binding) throw new CoachingDisabled();
      const { fresh, blocker } = target;
      if (blocker) throw blocker;
      // Rotate the version before paying. Nothing is committed afterwards, so no lease or cleanup write is needed.
      const claim = await store.replace(version, saved.definition);
      const answer = await consult(fresh, { kind: "consult", action: "plan", mode: "manual", question: trialQuestion, available: fresh.available }, true);
      if (!answer.proposal) throw Error("The forecast needs a proposal.");
      const shown = { ...answer }; delete shown.memory;
      return { ...current, version: claim.version, forecast: { week: fresh.week, ...shown } };
    }
    case "trial":
    case "consult": {
      const trial = command.kind === "trial";
      if (trial) {
        if (current.canConsult || current.sync || !version || approvedTrial !== trialBinding(record.scope, revision, version)
          || state.accepted || state.pending || state.decisions.length || state.question || state.messages.length)
          throw new CoachingDisabled();
      } else if (!current.canConsult) throw new CoachingDisabled();
      else if (command.mode === "automatic" && (!reviewReady(state, athlete) || command.action !== reviewAction(state, athlete)))
        throw new JournalConflict();
      const intent: Consultation = trial ? {
        kind: "consult", action: "plan", mode: "manual", available: state.available,
        question: trialQuestion,
      } : command;
      if (((intent.suggestActions || intent.suggestGoal) && (intent.action !== "discuss" || intent.mode !== "manual")) ||
        (intent.fromDiscussion && (current.sync || !currentDiscussion(athlete, state, intent)))) throw new JournalConflict();
      let requestedWorkout: string | undefined;
      if (intent.workout) {
        const selected = intent.workout;
        const workout = workoutTargets(current).find(w => w.sessionId === selected.sessionId && w.date === selected.date);
        if (intent.mode !== "manual" || intent.action !== "adjust" || intent.fromDiscussion || !workout ||
          !intent.question.startsWith(workout.prefix) || !intent.question.slice(workout.prefix.length).trim() ||
          JSON.stringify(intent.available) !== JSON.stringify(workout.available)) throw new JournalConflict();
        requestedWorkout = workout.ref;
      }
      // A change to this week's workout is planned with the following week set aside.
      const held = intent.workout && holdWeek(athlete, state, intent.workout.date);
      const base = held || state;
      if (state.later && intent.action === "next") throw new JournalConflict();
      if (intent.action !== "discuss") {
        const target = planningState(base, intent.action, intent.available, athlete, intent.mode);
        const blocker = planningBlocker(athlete, target);
        if (blocker) throw blocker;
      }
      // Claim before inference. Concurrent devices cannot both pay for the same review.
      const claim = await store.replace(version, { ...content, leaseUntil: deadline });
      let next: Journal;
      let suggestion: Reply["suggestedAction"];
      let goal: Reply["suggestedGoal"];
      try {
        const answer = await consult(base, requestedWorkout ? { ...intent, requestedWorkout } : intent, trial);
        next = respond(athlete, base, intent.question, answer, intent.action, intent.available, intent.mode, intent.fromDiscussion, intent.daysEdited);
        if (answer.proposal && repeatsApproval(athlete, base, next)) next = { ...next, pending: null, draft: undefined };
        if (held && next.pending && state.pending) next.messages.splice(-2, 0, { role: "decision", week: held.week,
          text: "Next week's proposal is set aside until you decide on this change" });
        // A clarification is not permission to replan the week on the next turn.
        if (intent.workout && answer.followUp && next.question?.text === answer.followUp)
          next.question = { ...next.question, action: "discuss" };
        if (intent.suggestActions && answer.suggestedAction && suggestedActions(athlete, next).includes(answer.suggestedAction))
          suggestion = answer.suggestedAction;
        if (intent.suggestGoal && !awaitedAnswer(next, athlete) && !suggestion && answer.suggestedGoal &&
          goalRequest.shape.change.safeParse({ action: "create", fields: answer.suggestedGoal }).success)
          goal = answer.suggestedGoal;
        if (answer.proposal && intent.workout) {
          const selected = intent.workout.sessionId;
          const before = (base.pending ?? base.accepted)?.sessions;
          // Reprinting the approved week leaves no draft; the selected workout must still have changed.
          const after = (next.pending ?? next.accepted)?.sessions;
          if (!before || !after || after.length > before.length || before.some(item => item.id === selected
            ? after.some(s => sameSession(s, item))
            : !after.some(s => s.id === item.id && sameSession(s, item)))) throw new WorkoutChangeRejected();
        }
        if (answer.proposal && next.pending) {
          const prior = [...approvedSessions(base), ...(base.pending?.sessions ?? []).map(item => ({
            item, id: item.id, week: base.draft?.week ?? base.week,
          }))];
          next.pending.sessions = next.pending.sessions.map(item => {
            const kept = prior.find(p => p.week === next.draft?.week && p.id === item.id && sameSession(p.item, item));
            return { ...item, id: kept?.id ?? randomUUID() };
          });
          if (!proposalIsCurrent(next, athlete)) throw new JournalConflict();
        }
      } catch (error) {
        await store.replace(claim.version, content);
        throw error;
      }
      const saved = await commit(next, claim.version);
      if (goal) return { ...saved, suggestedGoal: goal };
      return suggestion ? { ...saved, suggestedAction: suggestion } : saved;
    }
  }
}
