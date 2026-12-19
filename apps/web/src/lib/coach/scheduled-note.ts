import type { CoachStore } from "./coach-store";
import { openOwnerSession, type OwnerSession, type OwnerSessionDeps } from "./owner-session";
import { writeNoteRequest, type NoteRequestDeps } from "./write-note-request";

/**
 * What a scheduled run is told of: what happened and, for a failure, its code, and the service's code for why a session could not be made. Never the note, and never what was read.
 * `sessionEnded` is there only when the session could not be ended.
 */
export type ScheduledNote = { ok: boolean; status: string; code?: string; detail?: string; sessionEnded?: false; proposal?: string };

export type ScheduledNoteDeps = {
  deadline?: number;
  userId: string;
  /** What opens the athlete's session; see `openOwnerSession`. */
  session: OwnerSessionDeps;
  /** The coach's store for this athlete, which is the server's to write. */
  store: CoachStore;
  /** The athlete's export, read with their own client. */
  readExport: (session: OwnerSession) => ReturnType<NoteRequestDeps["readExport"]>;
  env: NoteRequestDeps["env"];
  /** Brings the athlete's data up to date before it is read; a note is not written when that cannot be done. */
  freshen?: NoteRequestDeps["freshen"];
  /** Where a change to the season the coach proposes is kept, made from the athlete's session; without it no change is proposed. */
  proposing?: (session: OwnerSession) => Promise<NoteRequestDeps["proposing"]>;
  ask?: NoteRequestDeps["ask"];
  now?: Date;
};

/** Outcomes that need no further action. */
const FINE = new Set(["written", "nothing_new", "already"]);

/**
 * Writes this week's note for the athlete without a browser, as the button does: the same request, with the athlete's own client read from a session the service role asks for and ends.
 * Nothing is asked of the model unless a week of the plan is over, and a day has one note, so a run after the athlete has written it themselves finds it done.
 */
export async function runScheduledNote(deps: ScheduledNoteDeps): Promise<ScheduledNote> {
  const deadline = deps.deadline ?? Date.now() + 170_000;
  const opened = await openOwnerSession(deps.userId, deps.session);
  if (!opened.ok) return { ok: false, status: "no_session", code: opened.reason, ...(opened.detail ? { detail: opened.detail } : {}) };
  const { session } = opened;
  const outcome = await note({ ...deps, deadline }, session);
  // A session left open is a failure to be seen, with what the run did still reported.
  return (await session.end()) ? outcome : { ...outcome, ok: false, sessionEnded: false };
}

async function note(deps: ScheduledNoteDeps, session: OwnerSession): Promise<ScheduledNote> {
  try {
    const result = await writeNoteRequest({
      ...(deps.deadline !== undefined ? { deadline: deps.deadline } : {}),
      store: deps.store,
      readExport: () => deps.readExport(session),
      env: deps.env,
      ...(deps.freshen ? { freshen: deps.freshen } : {}),
      ...(deps.proposing ? { proposing: await deps.proposing(session) } : {}),
      ...(deps.ask ? { ask: deps.ask } : {}),
      ...(deps.now ? { now: deps.now } : {}),
    });
    const kind = result.body.kind;
    if (kind === "stopped") return { ok: result.body["reason"] === "not_shared" || result.body["reason"] === "season_over", status: "stopped", code: String(result.body["reason"]), ...(typeof result.body["code"] === "string" ? { detail: result.body["code"] } : {}) };
    if (kind === "failed") return { ok: false, status: "failed", ...(typeof result.body["code"] === "string" ? { code: result.body["code"] } : {}) };
    const proposal = typeof result.body["proposal"] === "string" ? result.body["proposal"] : undefined;
    return { ok: FINE.has(kind), status: kind, ...(proposal ? { proposal } : {}) };
  } catch {
    return { ok: false, status: "failed", code: "error" };
  }
}
