import type { CoachStore } from "./coach-store";
import { openOwnerSession, type OwnerSession, type OwnerSessionDeps } from "./owner-session";
import type { ReplyStore } from "./reply-store";
import { weekLayoutRequest, type WeekRequestDeps } from "./week-layout-request";

/** What a scheduled run is told of: what happened and, for a failure, its code, and the service's code for why a session could not be made. Never the layout, and never what was read. `sessionEnded` is there only when the session could not be ended. */
export type ScheduledWeek = { ok: boolean; status: string; code?: string; detail?: string; sessionEnded?: false };

export type ScheduledWeekDeps = {
  deadline?: number;
  userId: string;
  /** What opens the athlete's session; see `openOwnerSession`. */
  session: OwnerSessionDeps;
  /** The coach's store for this athlete, which is the server's to write. */
  store: CoachStore;
  /** The athlete's export, read with their own client. */
  readExport: (session: OwnerSession) => ReturnType<WeekRequestDeps["readExport"]>;
  env: WeekRequestDeps["env"];
  /** Brings the athlete's data up to date before it is read; a layout is not made when that cannot be done. */
  freshen?: WeekRequestDeps["freshen"];
  /** Where the layout is kept, made from the athlete's session, and the athlete's timezone. */
  keeping: (session: OwnerSession) => Promise<{ replies: ReplyStore; timezone?: string; swim?: WeekRequestDeps["scheduledSwim"] }>;
  ask?: WeekRequestDeps["ask"];
};

/** Outcomes that are the week working as it should: a layout made, no week to lay out yet, or one already laid out. A stop is fine only when the athlete has not chosen to share. */
const FINE = new Set(["made", "nothing_new", "already", "swim_questions"]);

/**
 * Lays out the coming week for the athlete without a browser, as the button does: the same request, with the athlete's own client read from a session the service role asks for and ends. It asks nothing of the model unless the
 * plan has a week that has not begun and no layout was made for it, so a run after the athlete asked for one themselves finds it done.
 */
export async function runScheduledWeek(deps: ScheduledWeekDeps): Promise<ScheduledWeek> {
  const deadline = deps.deadline ?? Date.now() + 290_000;
  const opened = await openOwnerSession(deps.userId, deps.session);
  if (!opened.ok) return { ok: false, status: "no_session", code: opened.reason, ...(opened.detail ? { detail: opened.detail } : {}) };
  const { session } = opened;
  const outcome = await week({ ...deps, deadline }, session);
  // A session left open is a failure to be seen, with what the run did still reported.
  return (await session.end()) ? outcome : { ...outcome, ok: false, sessionEnded: false };
}

async function week(deps: ScheduledWeekDeps, session: OwnerSession): Promise<ScheduledWeek> {
  try {
    const keeping = await deps.keeping(session);
    const result = await weekLayoutRequest({
      ...(deps.deadline !== undefined ? { deadline: deps.deadline } : {}),
      store: deps.store,
      replies: keeping.replies,
      readExport: () => deps.readExport(session),
      env: deps.env,
      scheduled: true,
      ...(keeping.swim ? { scheduledSwim: keeping.swim } : {}),
      ...(keeping.timezone ? { timezone: keeping.timezone } : {}),
      ...(deps.freshen ? { freshen: deps.freshen } : {}),
      ...(deps.ask ? { ask: deps.ask } : {}),
    });
    const kind = result.body.kind;
    if (kind === "stopped") return { ok: result.body["reason"] === "not_shared", status: "stopped", code: String(result.body["reason"]), ...(typeof result.body["code"] === "string" ? { detail: result.body["code"] } : {}) };
    if (kind === "failed") return { ok: false, status: "failed", ...(typeof result.body["code"] === "string" ? { code: result.body["code"] } : {}) };
    return { ok: FINE.has(kind), status: kind };
  } catch {
    return { ok: false, status: "failed", code: "error" };
  }
}
