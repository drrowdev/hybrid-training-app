import type { CardioRow, MovementRef, SetRow, WorkoutWriter } from "./workout-save";

/** The steps of a save that a test can make fail. */
export type Step = "movements" | "startSession" | "addMovement" | "addSets" | "addCardio" | "complete" | "setDuration";

/**
 * A stand-in for the app's own logger that holds what is written in memory and does what the logger's calls do: a session is found by its id, a movement is added to a session once, a set or cardio block with an id that is
 * there is not written again, and completing a completed session changes nothing. A step made to fail does not write. What the real calls do is proved against a real Postgres, where they are written.
 */
export function fakeWorkoutWriter(options: { bodyweight?: readonly string[]; missing?: readonly string[] } = {}) {
  const db = {
    sessions: new Map<string, { title: string; performedAt: string; deleted: boolean; completed: boolean; notes: string | null; entryId: string | null; durationMin: number | null }>(),
    movements: new Set<string>(),
    sets: new Map<string, SetRow & { sessionId: string }>(),
    cardio: new Map<string, CardioRow>(),
    calls: [] as string[],
  };
  const failing = new Map<Step, number>();
  const fails = (step: Step): boolean => {
    db.calls.push(step);
    const left = failing.get(step) ?? 0;
    if (left <= 0) return false;
    failing.set(step, left - 1);
    return true;
  };
  const writer: WorkoutWriter = {
    async movements(slugs) {
      if (fails("movements")) return null;
      return Object.fromEntries(slugs.filter((slug) => !(options.missing ?? []).includes(slug)).map((slug): [string, MovementRef] => [slug, { id: `m-${slug}`, bodyweight: (options.bodyweight ?? []).includes(slug) }]));
    },
    async startSession({ id, title, performedAt }) {
      if (fails("startSession")) return { status: "failed" };
      const there = db.sessions.get(id);
      if (there) return there.deleted ? { status: "gone" } : { status: "found", performedAt: there.performedAt };
      db.sessions.set(id, { title, performedAt, deleted: false, completed: false, notes: null, entryId: null, durationMin: null });
      return { status: "created", performedAt };
    },
    async addMovement(sessionId, movementId) {
      if (fails("addMovement")) return false;
      db.movements.add(`${sessionId}:${movementId}`);
      return true;
    },
    async addSets(sessionId, sets) {
      if (fails("addSets")) return false;
      for (const set of sets) if (!db.sets.has(set.clientLogId)) db.sets.set(set.clientLogId, { ...set, sessionId });
      return true;
    },
    async addCardio(block) {
      if (fails("addCardio")) return false;
      if (!db.cardio.has(block.clientLogId)) db.cardio.set(block.clientLogId, block);
      return true;
    },
    async complete(sessionId, notes, entryId) {
      if (fails("complete")) return false;
      const session = db.sessions.get(sessionId);
      if (!session) return false;
      if (!session.completed) Object.assign(session, { completed: true, notes, entryId });
      return true;
    },
    async setDuration(sessionId, minutes) {
      if (fails("setDuration")) return false;
      const session = db.sessions.get(sessionId);
      if (!session) return false;
      session.durationMin = minutes;
      return true;
    },
  };
  return { writer, db, fail: (step: Step, times = 1) => void failing.set(step, times) };
}
