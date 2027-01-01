import { z } from "zod/v4";
import { ProposalError } from "./proposal-repair";
import { stamp } from "./record";
import { positionFor, positions } from "./strength";
import { editableSessions, labels, order, plan, sameSession, seasonConflict, session, sessionDate, type Evidence, type Journal, type Plan, type Session } from "./training";

export const moveLine = (week: string, title: string, from: Session["day"], to: Session["day"]) =>
  `Move ${title} from ${from} ${stamp(sessionDate(week, from))} to ${to} ${stamp(sessionDate(week, to))}.`;

const describe = (s: Session) => `${s.day} ${labels[s.sport]} (${s.minutes} min${s.lifts?.map(l => `, ${l.exercise} ${l.kg} kg`).join("") ?? ""})`;
const invalid = () => new ProposalError("edit_scope", "Use distinct editable references and change only those workouts. Use moves for date changes.");

export class WorkoutChangeRejected extends Error {
  constructor() { super("Coach couldn’t revise just this workout."); }
}

export function editScope(athlete: Evidence, state: Journal, allowMoves: boolean, requestedWorkout?: string) {
  const source = state.pending ?? state.accepted;
  const rows = editableSessions(athlete, state);
  if (!source || !rows.length) return;
  const selected = rows.find(row => row.ref === requestedWorkout);
  if (requestedWorkout && !selected) throw new WorkoutChangeRejected();
  const ref = z.enum(selected ? [selected.ref] : rows.map(r => r.ref));
  const moves = z.strictObject({
    moves: z.array(z.strictObject({ ref, day: session.shape.day })).min(1),
    reassess: plan.shape.reassess,
  });
  const changes = z.strictObject({ refs: selected ? z.array(ref).length(1) : z.array(ref), reason: plan.shape.block.max(320) });
  const editable = rows.map(({ ref, session: s }) => ({ ref, day: s.day, sport: s.sport, minutes: s.minutes }));
  function move(value: z.infer<typeof moves>) {
    const destinations = new Map(value.moves.map(item => [item.ref, item.day]));
    if (destinations.size !== value.moves.length) throw invalid();
    const details: string[] = [];
    const stayed: Session[] = [], arrived: Session[] = [];
    for (const { ref, session } of rows) {
      const day = destinations.get(ref);
      if (!day) {
        stayed.push(session);
        continue;
      }
      if (day === session.day) throw invalid();
      details.push(moveLine(state.week, session.title, session.day, day));
      arrived.push({ ...session, day });
    }
    // Order within a day is the array order: moved work follows what was already there.
    const sessions = [...stayed, ...arrived].sort(order);
    return { proposal: plan.parse({ ...source, sessions, reassess: value.reassess }), details };
  }
  function revise(value: z.infer<typeof changes>, work: Plan, subject?: string) {
    if (selected && (work.sessions.length > 1 || work.sessions.some(s => sameSession(s, selected.session)))) throw invalid();
    const changed = new Set(value.refs);
    if (changed.size !== value.refs.length) throw invalid();
    const before = rows.filter(row => changed.has(row.ref)).map(row => row.session);
    if (subject && [...before, ...work.sessions].some(s => s.sport !== subject)) throw invalid();
    const kept = rows.filter(row => !changed.has(row.ref)).map(row => row.session);
    if (work.sessions.some(s => kept.some(k => k.day === s.day && k.sport === s.sport))) throw invalid();
    const loads = new Map<string, { week: number; recovery: boolean }>();
    for (const s of [...kept, ...work.sessions]) {
      const loading = kept.includes(s) ? source?.loading : work.loading;
      if (!loading) continue;
      for (const l of s.lifts ?? []) {
        const pos = positionFor(loading, l.exercise);
        const prior = loads.get(l.exercise);
        if (prior && (prior.week !== pos.week || prior.recovery !== pos.recovery)) throw invalid();
        loads.set(l.exercise, pos);
      }
    }
    const loading = positions([...loads].map(([exercise, pos]) => ({ exercise, ...pos })));
    // A replacement takes the replaced workout's place in its day; added work follows what stays.
    const added = [...work.sessions];
    const placed = rows.flatMap(({ ref, session }) => {
      if (!changed.has(ref)) return [session];
      const at = added.findIndex(s => s.day === session.day);
      return at < 0 ? [] : added.splice(at, 1);
    });
    const sessions = [...placed, ...added].sort(order);
    const details = [value.reason];
    if (before.length) details.push(`${work.sessions.length ? "Replace" : "Remove"}: ${before.map(describe).join("; ")}.`);
    if (work.sessions.length) details.push(`Proposed: ${work.sessions.map(describe).join("; ")}.`);
    const base = selected ? { ...source, reassess: work.reassess } : work;
    return { proposal: plan.parse({ ...base, sessions, loading }), details, kept };
  }
  // A move copies the draft's own phases, which need not match an approved season (or have one).
  const canMove = allowMoves && (!state.pending || (state.draft?.week === state.week && !seasonConflict(athlete, state, source.phases)));
  return { editable, moves: canMove ? moves : undefined, changes, move, revise,
    selected: selected && { phases: source.phases } };
}

/** A change to dates must never cause a dose to be silently recalculated. */
export function checkRetained(kept: Session[], checked: Plan) {
  for (const item of kept) {
    if (!checked.sessions.some(s => sameSession(s, item))) throw invalid();
  }
}
