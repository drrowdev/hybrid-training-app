import type { PlannedCardio } from "./watch-match";
import { watchSessionIdOf, type MatchFacts, type MatchWriter, type WatchCardio } from "./watch-match-run";

/** The steps of a pass that a test can make fail. */
export type MatchStep = "planned" | "facts" | "startSession" | "addCardio" | "complete" | "setDuration" | "link";

type Row = Record<string, unknown>;
type FakeSession = { title: string; performedAt: string; deleted: boolean; completed: boolean; durationMin: number | null; entryId: string | null };

/**
 * A stand-in for the app that holds what is written in memory and does what the real calls do: a session is found by its id, a cardio block with an id that is there is not written again, completing a completed
 * session changes nothing, and a planned session is linked once. What the athlete's records hold is `base`, and what a pass writes is added to what the next pass reads, as it is in the database.
 * What the real calls do is proved against a real Postgres, where they are written.
 */
export function fakeMatchWriter(options: { planned: readonly PlannedCardio[]; base: Row }) {
  const db = {
    rows: new Map(options.planned.map((plan) => [plan.id, { plan, sessionId: null as string | null, skipped: false }])),
    sessions: new Map<string, FakeSession>(),
    cardio: new Map<string, WatchCardio>(),
    calls: [] as string[],
  };
  const failing = new Map<MatchStep, number>();
  const fails = (step: MatchStep): boolean => {
    db.calls.push(step);
    const left = failing.get(step) ?? 0;
    if (left <= 0) return false;
    failing.set(step, left - 1);
    return true;
  };
  const baseRows = (name: string): Row[] => (Array.isArray(options.base[name]) ? (options.base[name] as Row[]) : []);

  const writer: MatchWriter = {
    async planned(from, to) {
      if (fails("planned")) return null;
      return [...db.rows.values()].filter((row) => row.sessionId === null && !row.skipped && row.plan.date >= from && row.plan.date <= to).map((row) => row.plan);
    },
    async facts() {
      if (fails("facts")) return null;
      const mine = [...db.sessions.entries()].filter(([, session]) => session.completed && !session.deleted);
      const raw: Row = {
        ...options.base,
        sessions: [...baseRows("sessions"), ...mine.map(([id, session]) => ({ id, performed_at: session.performedAt, completed_at: session.performedAt, deleted_at: null, duration_min: session.durationMin }))],
        cardio_logs: [...baseRows("cardio_logs"), ...[...db.cardio.values()].filter((block) => mine.some(([id]) => id === block.sessionId)).map((block) => ({ session_id: block.sessionId, modality: block.modality, duration_sec: block.durationSec }))],
      };
      const rejected = new Set(baseRows("garmin_activities").flatMap((activity) => {
        const id = activity["garmin_activity_id"] as number;
        return db.sessions.get(watchSessionIdOf(id))?.deleted ? [id] : [];
      }));
      const facts: MatchFacts = { raw, rejected, linked: new Set([...db.rows.values()].flatMap((row) => (row.sessionId ? [row.sessionId] : []))) };
      return facts;
    },
    async startSession({ id, title, performedAt }) {
      if (fails("startSession")) return { status: "failed" };
      const there = db.sessions.get(id);
      if (there) return there.deleted ? { status: "gone" } : { status: "found", performedAt: there.performedAt };
      db.sessions.set(id, { title, performedAt, deleted: false, completed: false, durationMin: null, entryId: null });
      return { status: "created", performedAt };
    },
    async addCardio(block) {
      if (fails("addCardio")) return false;
      if (!db.cardio.has(block.clientLogId)) db.cardio.set(block.clientLogId, block);
      return true;
    },
    async complete(sessionId, _notes, entryId) {
      if (fails("complete")) return false;
      const session = db.sessions.get(sessionId);
      if (!session) return false;
      if (!session.completed) Object.assign(session, { completed: true, entryId });
      return true;
    },
    async setDuration(sessionId, minutes) {
      if (fails("setDuration")) return false;
      const session = db.sessions.get(sessionId);
      if (!session) return false;
      session.durationMin = minutes;
      return true;
    },
    async link(plannedId, sessionId) {
      if (fails("link")) return "failed";
      const row = db.rows.get(plannedId);
      if (!row || row.sessionId !== null || row.skipped) return "taken";
      // A session that another planned session holds is not held by this one as well.
      if ([...db.rows.values()].some((other) => other.sessionId === sessionId)) return "taken";
      row.sessionId = sessionId;
      // A finished session with no minutes of its own has the minutes of its cardio.
      const session = db.sessions.get(sessionId);
      if (session && session.durationMin === null) {
        const seconds = [...db.cardio.values()].filter((block) => block.sessionId === sessionId).reduce((sum, block) => sum + block.durationSec, 0);
        if (seconds > 0) session.durationMin = Math.max(1, Math.round(seconds / 60));
      }
      return "linked";
    },
  };
  return {
    writer, db,
    /** Makes the next `times` calls of a step fail. */
    fail(step: MatchStep, times = 1) { failing.set(step, times); },
    /** The athlete puts a session in Trash. */
    trash(sessionId: string) { const session = db.sessions.get(sessionId); if (session) session.deleted = true; },
    /** The athlete marks a planned session skipped. */
    skip(plannedId: string) { const row = db.rows.get(plannedId); if (row) row.skipped = true; },
    sessionIds: () => [...db.sessions.keys()],
  };
}
