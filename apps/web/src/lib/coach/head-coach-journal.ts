import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod/v4";
import { liveRequest, type Live } from "../../../../coach/src/live";
import { changePreferences, decide, journal, matchWorkout, noteWorkout, planningBlocker, planningState, refreshRecord, rememberMessage, reportSkip, respond, reviewAction, reviewReady, sessionDate, start, weekOf,
  type Journal, type Reply } from "../../../../coach/src/training";
import type { liveRecord } from "./head-coach-live";
import { forecastBinding, trialBinding } from "./head-coach-trial";

type RecordData = ReturnType<typeof liveRecord>;
const definition = z.strictObject({
  state: journal, basis: z.string(), training: z.string(), asOf: z.iso.date(), leaseUntil: z.number().optional(),
});
type Definition = z.infer<typeof definition>;
const row = z.strictObject({ version: z.uuid(), definition });
type Row = z.infer<typeof row>;
export class JournalConflict extends Error {}
export class CoachingDisabled extends Error {}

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

export function snapshot(record: RecordData, saved: Row | null, now: number): Live {
  const current = saved?.definition;
  const draft = current?.state.draft;
  const monday = weekOf(record.athlete.asOf);
  const unstarted = current && !current.state.accepted && current.state.week < monday;
  const elapsed = current && draft && (draft.week < monday || current.state.pending?.sessions.some(s => {
    const date = sessionDate(draft.week, s.day);
    return date >= current.asOf && date < record.athlete.asOf;
  }));
  const sync = !current || current.basis !== record.basis || !!elapsed || !!unstarted;
  const state = !current ? start(record.athlete) : sync
    ? refreshRecord(current.state, current.training !== record.training) : current.state;
  return { scope: record.scope, athlete: record.athlete, revision: record.revision, version: saved?.version ?? null,
    state: unstarted ? { ...state, week: monday } : state, sync, canConsult: record.canConsult, reviewing: (current?.leaseUntil ?? 0) > now };
}

type Consultation = Extract<z.infer<typeof liveRequest>["command"], { kind: "consult" }>;
type Consult = (state: Journal, request: Consultation, trial: boolean) => Promise<Reply>;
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
  const fresh = { ...start(athlete), available, delegated: state.delegated, reminders: state.reminders };
  return { fresh, binding: forecastBinding(scope, revision, version, fresh.week), blocker: planningBlocker(athlete, fresh) };
}

export async function handleJournal(store: Pick<ReturnType<typeof journalStore>, "read" | "replace">, record: RecordData,
  body: unknown, consult: Consult, deadline: number, approvedTrial?: string): Promise<Live & { forecast?: Reply & { week: string } }> {
  const { version, revision, command } = liveRequest.parse(body);
  const saved = await store.read();
  const current = snapshot(record, saved, Date.now());
  if (current.reviewing || version !== current.version || revision !== current.revision) throw new JournalConflict();
  const { athlete, state } = current;
  const content = { state, basis: record.basis, training: record.training, asOf: athlete.asOf };
  const commit = async (next: Journal, expected = version) =>
    snapshot(record, await store.replace(expected, { ...content, state: next }), Date.now());
  switch (command.kind) {
    case "sync": return current.sync ? commit(state) : current;
    case "decide": {
      if (!state.pending) throw new JournalConflict();
      return commit(decide(state, command.accept, athlete));
    }
    case "remember": return commit(rememberMessage(state, command.index, command.keep));
    case "preferences": {
      const { available, delegated, reminders } = command;
      if (!available.length || delegated.some(s => !athlete.external.some(p => p.sport === s))) throw new JournalConflict();
      return commit(changePreferences(state, { available, delegated, reminders }));
    }
    case "match": return commit(matchWorkout(athlete, state, command.sessionId, command.ref));
    case "skip": return commit(reportSkip(athlete, state, command.sessionId, command.reason));
    case "feedback": return commit(noteWorkout(athlete, state, command.sessionId, command.feedback));
    case "forecast": {
      const target = prospectiveWeek(current);
      if (!saved || !target || approvedTrial !== target.binding) throw new CoachingDisabled();
      const { fresh, blocker } = target;
      if (blocker) throw blocker;
      // Rotate the version before paying. Nothing is committed afterwards, so no lease or cleanup write is needed.
      const claim = await store.replace(version, saved.definition);
      const answer = await consult(fresh, { kind: "consult", action: "plan", mode: "manual", question: trialQuestion, available: fresh.available }, true);
      if (!answer.proposal) throw Error("The forecast needs a proposal.");
      return { ...current, version: claim.version, forecast: { week: fresh.week, ...answer } };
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
      if (intent.action !== "discuss") {
        const target = planningState(state, intent.action, intent.available, athlete, intent.mode);
        const blocker = planningBlocker(athlete, target);
        if (blocker) throw blocker;
      }
      // Claim before inference. Concurrent devices cannot both pay for the same review.
      const claim = await store.replace(version, { ...content, leaseUntil: deadline });
      let next: Journal;
      try {
        const answer = await consult(state, intent, trial);
        next = respond(athlete, state, intent.question, answer, intent.action, intent.available, intent.mode);
        for (const session of answer.proposal ? next.pending?.sessions ?? [] : []) {
          session.id ??= randomUUID();
        }
      } catch (error) {
        await store.replace(claim.version, content);
        throw error;
      }
      return commit(next, claim.version);
    }
  }
}
