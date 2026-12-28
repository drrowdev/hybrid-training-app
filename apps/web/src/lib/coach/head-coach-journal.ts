import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod/v4";
import { liveRequest, type Live } from "../../../../coach/src/live";
import { changePreferences, decide, journal, matchWorkout, refreshRecord, rememberMessage, respond, sessionDate, start,
  type Journal, type Reply } from "../../../../coach/src/training";
import type { liveRecord } from "./head-coach-live";
import { comparisonBinding, trialBinding } from "./head-coach-trial";

type RecordData = ReturnType<typeof liveRecord>;
const definition = z.strictObject({
  state: journal, basis: z.string(), training: z.string(), asOf: z.iso.date(), leaseUntil: z.number().optional(),
  // Kept by every later write: one comparison per journal, whether or not it succeeded.
  comparison: z.literal("claimed").optional(),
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
  const elapsed = current && draft && current.state.pending?.sessions.some(s => {
    const date = sessionDate(draft.week, s.day);
    return date >= current.asOf && date < record.athlete.asOf;
  });
  const sync = !current || current.basis !== record.basis || !!elapsed;
  const state = !current ? start(record.athlete) : sync
    ? refreshRecord(current.state, current.training !== record.training) : current.state;
  return { scope: record.scope, athlete: record.athlete, revision: record.revision, version: saved?.version ?? null,
    state, sync, canConsult: record.canConsult, reviewing: (current?.leaseUntil ?? 0) > now };
}

const trialQuestion = "Build my season around my goals. Give me the first week of workouts and explain the trade-offs.";

/** Only the first trial's request and its one superseded proposal, and nothing since. */
function comparable(state: Journal, asOf: string) {
  const [asked, advised] = state.messages;
  const [first] = state.decisions;
  const initial = (item?: { week?: string; action?: string }) => item?.week === state.week && item.action === "plan";
  return state.week >= asOf && !state.accepted && !state.pending && !state.draft &&
    !state.results.length && !state.archive.length && !state.answers.length && !state.links.length &&
    state.messages.length === 2 && asked?.role === "athlete" && asked.text === trialQuestion && initial(asked) &&
    advised?.role === "coach" && initial(advised) &&
    state.decisions.length === 1 && first?.outcome === "superseded" && first.week === state.week &&
    first.reason === advised.text && (!state.question || initial(state.question));
}

type Consultation = Extract<z.infer<typeof liveRequest>["command"], { kind: "consult" }>;
type Consult = (state: Journal, request: Consultation, trial: boolean) => Promise<Reply>;

export async function handleJournal(store: ReturnType<typeof journalStore>, record: RecordData,
  body: unknown, consult: Consult, deadline: number, approvedTrial?: string, approvedComparison?: string): Promise<Live> {
  const { version, revision, command } = liveRequest.parse(body);
  const saved = await store.read();
  const current = snapshot(record, saved, Date.now());
  if (current.reviewing || version !== current.version || revision !== current.revision) throw new JournalConflict();
  const { athlete, state } = current;
  const compared = saved?.definition.comparison;
  const content: Definition = { state, basis: record.basis, training: record.training, asOf: athlete.asOf,
    ...(compared && { comparison: compared }) };
  const commit = async (next: Journal, expected = version) =>
    snapshot(record, await store.replace(expected, { ...content, state: next }), Date.now());
  switch (command.kind) {
    case "sync": return current.sync ? commit(state) : current;
    case "decide": {
      if (!state.pending) throw new JournalConflict();
      return commit(decide(state, command.accept));
    }
    case "remember": return commit(rememberMessage(state, command.index, command.keep));
    case "preferences": {
      const { available, delegated, reminders } = command;
      if (!available.length || delegated.some(s => !athlete.external.some(p => p.sport === s))) throw new JournalConflict();
      return commit(changePreferences(state, { available, delegated, reminders }));
    }
    case "match": return commit(matchWorkout(athlete, state, command.sessionId, command.ref));
    case "trial":
    case "consult": {
      const trial = command.kind === "trial";
      let comparison = false;
      if (trial) {
        if (current.canConsult || current.sync || !version) throw new CoachingDisabled();
        const first = approvedTrial === trialBinding(record.scope, revision, version)
          && !state.accepted && !state.pending && !state.decisions.length && !state.question && !state.messages.length;
        comparison = !first && !compared && approvedComparison === comparisonBinding(record.scope, revision, version)
          && comparable(state, athlete.asOf);
        if (!first && !comparison) throw new CoachingDisabled();
      } else if (!current.canConsult) throw new CoachingDisabled();
      const intent: Consultation = trial ? {
        kind: "consult", action: "plan", mode: "manual", available: state.available, question: trialQuestion,
      } : command;
      // The comparison is asked as if for the first time: the earlier advice is not evidence.
      const asked = comparison ? { ...state, messages: [], decisions: [], question: undefined, reviewDue: undefined } : state;
      if (comparison) content.comparison = "claimed";
      // Claim before inference. Concurrent devices cannot both pay for the same review.
      const claim = await store.replace(version, { ...content, leaseUntil: deadline });
      let next: Journal;
      try {
        const answer = await consult(asked, intent, trial);
        next = respond(athlete, asked, intent.question, answer, intent.action, intent.available, intent.mode);
        for (const session of answer.proposal ? next.pending?.sessions ?? [] : []) {
          session.id ??= randomUUID();
        }
        if (comparison) {
          if (!next.pending) throw Error("The comparison returned no proposal.");
          const added = [...next.messages];
          // An open first question stays as it was, so a new one is kept as a message.
          if (state.question && next.question) added.push({ ...added.at(-1)!, text: next.question.text });
          next = { ...state, pending: next.pending, draft: next.draft, question: state.question ?? next.question,
            reviewDue: next.reviewDue, messages: [...state.messages, ...added] };
        }
      } catch (error) {
        await store.replace(claim.version, content);
        throw error;
      }
      return commit(next, claim.version);
    }
  }
}
