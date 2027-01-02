import type { SupabaseClient } from "@supabase/supabase-js";
import type { TodayWorkout } from "@/components/today/TodayDashboard";
import { z } from "zod/v4";
import { sameSession, skipped, weekOf, workoutLink } from "../../../../coach/src/training";
import { coachStore } from "./coach-store";
import { approvedSessions, journalStore, JournalConflict, plannerOf, type JournalStore } from "./head-coach-journal";
import { headOrigin, headPrescription, WorkoutUnavailable } from "./head-coach-prescription";
import { readHeadCoachRecord } from "./head-coach-record";

const sessionRow = z.object({
  id: z.uuid(), completed_at: z.string().nullable(), deleted_at: z.string().nullable(), prescription: z.unknown(),
});
async function sessions(own: SupabaseClient, userId: string, ids: string[]) {
  if (!ids.length) return [];
  const result = await own.from("sessions").select("id,completed_at,deleted_at,prescription").eq("user_id", userId).in("id", ids);
  if (result.error) throw Error("Couldn’t read logged workouts.");
  return sessionRow.array().parse(result.data);
}

export async function headWorkouts(own: SupabaseClient, userId: string, today: string,
  saved?: Awaited<ReturnType<JournalStore["read"]>>): Promise<TodayWorkout[]> {
  const row = saved === undefined ? await journalStore(own, () => own, userId).read() : saved;
  if (!row || plannerOf(row) !== "head") return [];
  const { state } = row.definition;
  const approved = approvedSessions(state).filter(({ week, item }) => week >= weekOf(today) && !skipped(state, item));
  const logged = await sessions(own, userId, approved.map(work => work.id));
  return approved.flatMap(({ id, item, date }): TodayWorkout[] => {
    const log = logged.find(s => s.id === id);
    if (log && (log.deleted_at || headOrigin(log.prescription)?.item.id !== id)) return [];
    if (!log && workoutLink(state, item)) return []; // The matched activity already owns its place.
    const done = !!log?.completed_at;
    return [{
      id, date, title: item.title, minutes: item.minutes, program: "Head Coach", programId: null,
      kind: item.sport === "run" ? "running" : item.sport === "swim" ? "swimming" : item.sport === "strength" ? "strength" : "hybrid",
      done, sessionId: log?.id ?? null, state: done ? "completed" : log ? "in_progress" : "not_started",
      action: log ? "Continue workout" : date === today ? "Start workout" : "View workout",
      href: done ? `/app/sessions/${id}` : `/app/coach/workout/${id}`, headCoach: item,
    }];
  });
}

export { WorkoutUnavailable };
export async function startHeadWorkout(own: SupabaseClient, store: JournalStore, userId: string, workoutId: string, now: Date) {
  const saved = await store.read();
  if (!saved || plannerOf(saved) !== "head" || !z.uuid().safeParse(workoutId).success) throw new JournalConflict();
  const { state } = saved.definition;
  const work = approvedSessions(state).find(s => s.id === workoutId);
  if (!work || skipped(state, work.item) || workoutLink(state, work.item)) throw new JournalConflict();
  const coach = await coachStore(own, userId).state();
  if (!coach?.shared) throw new WorkoutUnavailable("sharing");
  const { athlete, source } = await readHeadCoachRecord(own, userId, coach.intake, now);
  const { item, date } = work;
  if (athlete.limitations.length) throw new WorkoutUnavailable("limited");
  const resume = async () => {
    const [log] = await sessions(own, userId, [workoutId]);
    if (!log) return false;
    const origin = headOrigin(log.prescription);
    if (log.deleted_at || log.completed_at || origin?.date !== date || origin.item.id !== workoutId ||
      !sameSession(item, origin.item)) throw new JournalConflict();
    return true;
  };
  if (await resume()) {
    if ((await store.read())?.version !== saved.version) throw new JournalConflict();
    return workoutId;
  }
  if (athlete.bookings.some(b => b.date === date && b.sport === item.sport))
    throw new WorkoutUnavailable("booking");
  if (date !== athlete.asOf) throw new WorkoutUnavailable("date");
  // Extra activity doesn't replace the workout, but starting it would be a second one that day.
  if (athlete.allowsDoubles === false && athlete.history.some(s => s.date === date))
    throw new WorkoutUnavailable("recorded");
  const movements = source.tables.training_maxes.flatMap(max => {
    const movement = source.tables.movements.find(m => m.id === max.movement_id);
    if (!movement || typeof movement.id !== "string" || typeof movement.slug !== "string") return [];
    const exercise = String(movement.display_name || movement.slug);
    return athlete.maxes.some(m => m.loadable && m.exercise === exercise && m.kg === Number(max.one_rm_kg))
      ? [{ id: movement.id, slug: movement.slug, exercise, kg: Number(max.one_rm_kg) }] : [];
  });
  const prescription = headPrescription(item, date, movements);
  if ((saved.definition.leaseUntil ?? 0) > Date.now()) throw new JournalConflict();
  // The lease fences switches and edits while the signed-in client writes the log.
  const claim = await store.replace(saved.version, { ...saved.definition, leaseUntil: Date.now() + 120_000 });
  try {
    const { error } = await own.from("sessions").insert({
      id: workoutId, user_id: userId, title: item.title, performed_at: now.toISOString(), prescription,
    });
    if (error && (error.code !== "23505" || !await resume())) throw Error("Couldn’t start the workout.");
    return workoutId;
  } finally {
    await store.replace(claim.version, saved.definition);
  }
}
