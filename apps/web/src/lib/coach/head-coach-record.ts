import { trainingRef } from "./head-coach-live";
import type { SupabaseClient } from "@supabase/supabase-js";
import { MAX_LAPS } from "../garmin/parse";
import { localDate, profileTimeZone } from "./effort-facts";
import { EvidenceError, modelPreferences, planningProfile, profileDetails, projectWithOrigins } from "./head-coach-projection";
import { z } from "zod/v4";
import type { NativeSwim } from "../../../../coach/src/record";
import { evidence, type Evidence } from "../../../../coach/src/training";
import { EFFORT_RATED_TOPIC, SAVED_TOPIC, SWIM_RECORDED_TOPIC } from "./observation-topics";
import { COACH_PROGRAM_ID } from "@hta/domain";
import { loadTrainingSchedule } from "../schedule/storage";
import { programBookings, withBookingTimes } from "./head-coach-program-bookings";
import type { ActiveModificationRow } from "../planner/modifications";

type Row = Record<string, unknown>;

/** Display-only history. Use the issued budget, not today's estimated pace.
 * Only the completed source may consume a log, never just a matching day. */
function nativeSwimsOf(rows: Row[], sessions: Row[], active: string[], athlete: Pick<Evidence, "history" | "asOf">, owner: string): NativeSwim[] {
  const logs = new Map(sessions.map(s => [s.id, s]));
  const sources = new Map<string, Evidence["history"][number] | null>();
  for (const work of athlete.history) for (const ref of work.refs ?? [])
    sources.set(ref, sources.has(ref) ? null : work);
  return rows.flatMap((row): NativeSwim[] => {
    const { status, scheduled_date: date, id } = row;
    if (typeof date !== "string" || typeof id !== "string" || !z.uuid().safeParse(id).success ||
      (status !== "completed" && status !== "skipped" && status !== "scheduled" && status !== "started")) return [];
    if ((status === "scheduled" || status === "started") && (date >= athlete.asOf || !active.includes(String(row.plan_id)))) return [];
    const session = logs.get(row.session_id);
    if (status === "started" && (!session || session.deleted_at || session.completed_at)) return [];
    const ref = status === "completed" && row.session_id ? trainingRef(owner, `log:${row.session_id}`) : undefined;
    const result = ref && sources.get(ref);
    if (status === "completed" && (!result || result.sport !== "swim" || !session?.completed_at || session.deleted_at)) return [];
    const minutes = z.int().positive().safeParse(row.budget);
    return [{ id, date: result ? result.date : date, status, ...(ref && { ref }), sport: "swim", title: "Pool swim",
      minutes: minutes.success ? minutes.data : null }];
  });
}

/** The most rows the database answers with at once, and it does not say when there are more. */
const PAGE_SIZE = 1000;
/** Ids named in one request, to keep its address within limits. */
const IDS_PER_READ = 100;
const MOVEMENT = "movement:movements(id, slug, display_name, is_compound)";
const WATCH_FIELDS = ["directWorkoutRpe", "movingDuration", "poolLength", "elevationGain", "avgPower", "averagePower",
  "activeSets", "totalSets", "totalReps"];
const EVENT_TARGETS = ["targetDistanceKm", "targetTime", "paceSecPerKm", "avgPowerW", "targetTotal"];
const EVENT_LIFTS = ["squat", "bench", "deadlift"];
const SPLIT_FIELDS = ["splitType", "noOfSplits", "duration", "distance"];
const SPLITS_PER_READ = 12;

type Result = PromiseLike<{ data: unknown; error: unknown }>;

/** Every row or an error: a partial record would read as training that was not done or a restriction that is not there. */
async function readAll(table: string, page: (from: number, to: number) => Result): Promise<Row[]> {
  const rows: Row[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error || !Array.isArray(data)) throw new EvidenceError(`read_${table}`);
    rows.push(...(data as Row[]));
    if (data.length < PAGE_SIZE) return rows;
  }
}

async function readFor(table: string, ids: readonly string[], page: (some: string[], from: number, to: number) => Result): Promise<Row[]> {
  const rows: Row[] = [];
  for (let at = 0; at < ids.length; at += IDS_PER_READ) {
    const some = ids.slice(at, at + IDS_PER_READ);
    rows.push(...await readAll(table, (from, to) => page(some, from, to)));
  }
  return rows;
}

/** Only the split scalars needed by the planner. Whole lap objects also contain heart rates. */
async function readSplits(own: SupabaseClient, userId: string) {
  const splits = new Map<string, Row[]>();
  for (let at = 0; at < MAX_LAPS; at += SPLITS_PER_READ) {
    const indices = Array.from({ length: SPLITS_PER_READ }, (_, i) => at + i);
    const columns = indices.flatMap(i => SPLIT_FIELDS.map(key => `lap${i}${key}:summary->laps->${i}->${key}`));
    const page = await readAll("garmin_activities", (from, to) => own.from("garmin_activities")
      .select(["garmin_activity_id", ...columns].join(",")).eq("user_id", userId)
      .contains("summary", { laps: [{ splitType: "INTERVAL_ACTIVE" }] })
      .not(`summary->laps->${at}`, "is", null).order("garmin_activity_id").range(from, to));
    if (!page.length) break;
    for (const row of page) {
      const id = String(row.garmin_activity_id);
      const laps = splits.get(id) ?? [];
      for (const i of indices) {
        if (row[`lap${i}splitType`]) laps.push(Object.fromEntries(SPLIT_FIELDS.map(key => [key, row[`lap${i}${key}`]])));
      }
      if (laps.length) splits.set(id, laps);
    }
  }
  return splits;
}

/**
 * The athlete's training evidence, read live with their own client. It reads only, and only what the evidence is made from: no wellness,
 * no heart rate, nothing from Strava and no prior prescriptions beyond the workout link and a booked swim's time and planned demand.
 * `intake` is the coach intake the caller read with the athlete's consent. `identity` holds their names, for scrubbing what leaves.
 */
export async function readHeadCoachRecord(
  own: SupabaseClient, userId: string, intake: Record<string, unknown>, now: Date, mode?: "historical",
) {
  const profile = await own.from("profiles").select("display_name, timezone, ai_notes, swim_profile, equipment, barbell_kg, trap_bar_kg, plate_inventory_kg, training_experience").eq("id", userId).maybeSingle();
  if (profile.error || !profile.data) throw new EvidenceError("read_profiles");
  const { display_name: name, timezone, ai_notes, swim_profile } = profile.data as Row;
  const capturedAt = now.toISOString();
  const today = localDate(capturedAt, profileTimeZone({ profile: { timezone } }));
  const historical = mode === "historical";
  const created = historical ? ", created_at" : "";
  const cutoff = now.getTime();
  const known = (value: unknown, duration = 0) => {
    if (typeof value !== "string") return false;
    // Postgres can retain fractions of a millisecond that Date.parse truncates.
    const end = Date.parse(value) + duration;
    return end < cutoff || (end === cutoff && !/\.\d{3}\d*[1-9]/.test(value));
  };
  const existing = (rows: Row[]) => historical ? rows.filter(row => known(row.created_at)) : rows;
  const all = (table: string, columns: string, order: readonly string[]) => readAll(table, (from, to) => {
    let query = own.from(table).select(columns).eq("user_id", userId);
    for (const column of order) query = query.order(column, { ascending: true });
    return query.range(from, to);
  });

  const [allSessions, activities, allMaxes, allLimitations, events, allPlans, observations, splits] = await Promise.all([
    readAll("sessions", (from, to) => own.from("sessions").select("id, performed_at, completed_at, deleted_at, duration_min, session_rpe, quickFormat:prescription->meta->hyroxQuickFormat, headSport:prescription->meta->headCoach->item->sport, headLifts:prescription->meta->headCoach->item->lifts" + created)
      .eq("user_id", userId).is("strava_activity_id", null).order("performed_at").order("id").range(from, to)),
    all("garmin_activities", ["garmin_activity_id", "started_at", "sport", "duration_s", "distance_m",
      ...WATCH_FIELDS.map(key => `${key}:summary->${key}`)].join(", "), ["started_at", "garmin_activity_id"]),
    all("training_maxes", "movement_id, one_rm_kg, source, updated_at", ["id"]),
    all("limitations", "region, severity, kind, affected_muscles, affected_movement_ids, allowed_movement_ids, affected_side, notes, resolved_at" + created, ["id"]),
    all("priority_events", ["name", "event_date", "modality", "priority", "completed",
      ...EVENT_TARGETS.map(key => `${key}:target_performance->${key}`),
      ...EVENT_LIFTS.map(key => `${key}:target_performance->lifts->${key}`)].join(", ") + created, ["id"]),
    all("swim_plans", "id, status, started_on, ends_on" + created, ["id"]),
    readAll("coach_memory", (from, to) => own.from("coach_memory").select("kind, topic, recorded_at, data")
      .eq("user_id", userId).eq("kind", "observation").in("topic", [EFFORT_RATED_TOPIC, SAVED_TOPIC, SWIM_RECORDED_TOPIC])
      .order("recorded_at").order("id").range(from, to)),
    readSplits(own, userId),
  ]);

  const sessions = historical ? existing(allSessions).filter(row => known(row.performed_at) &&
    (row.completed_at == null || known(row.completed_at))).map(row =>
    row.deleted_at != null && !known(row.deleted_at) ? { ...row, deleted_at: null } : row) : allSessions;
  const maxes = historical ? allMaxes.filter(row => known(row.updated_at)) : allMaxes;
  const limitations = existing(allLimitations).map(row =>
    historical && row.resolved_at != null && !known(row.resolved_at) ? { ...row, resolved_at: null } : row);
  const plans = existing(allPlans);
  const done = sessions.filter((row) => row.deleted_at == null &&
    Date.parse(String(row.completed_at)) <= now.getTime() && Date.parse(String(row.performed_at)) <= now.getTime()).map((row) => String(row.id));
  const activePlans = plans.filter((plan) => plan.status === "active").map((plan) => String(plan.id));
  const [allSets, allCardio, linked, swims, swimHistory] = await Promise.all([
    readFor("set_logs", done, (some, from, to) => own.from("set_logs")
      .select(`session_id, movement_id, set_kind, skipped, reps, weight_kg, external_load_kg, duration_sec, distance_m, rpe, prescription_item_index, ${MOVEMENT}${created}`)
      .in("session_id", some).order("created_at").order("set_index").order("id").range(from, to)),
    readFor("cardio_logs", done, (some, from, to) => own.from("cardio_logs")
      .select(`session_id, movement_id, block_index, modality, duration_sec, distance_km, rpe, strava_activity_id, external_source, ${MOVEMENT}${created}`)
      .in("session_id", some).order("created_at").order("id").range(from, to)),
    readFor("planned_sessions", done, (some, from, to) => own.from("planned_sessions")
      .select("completed_session_id, prescription, skipped_at" + created)
      .eq("user_id", userId).in("completed_session_id", some).order("id").range(from, to)),
    readFor("swim_workouts", activePlans, (some, from, to) => own.from("swim_workouts")
      .select("id, plan_id, session_id, revision, status, scheduled_date, definition" + created)
      .eq("user_id", userId).in("plan_id", some).in("status", historical ? ["scheduled", "started", "completed"] : ["scheduled", "started"]).gte("scheduled_date", today)
      .order("scheduled_date").order("id").range(from, to)),
    historical || !plans.length ? [] : all("swim_workouts", "id, plan_id, session_id, status, scheduled_date, budget:definition->issued->budget->minutes", ["scheduled_date", "id"]),
  ]);

  const sets = existing(allSets);
  const cardio = existing(allCardio);
  // Only a real later session can explain why a previously booked swim is now completed.
  const later = new Set(historical ? allSessions.filter(row => Number.isFinite(Date.parse(String(row.performed_at))) && !known(row.performed_at))
    .map(row => row.id) : []);
  const bookings = historical ? existing(swims).flatMap(row => {
    if (!later.has(row.session_id)) return row.status === "completed" ? [] : [row];
    if (!row.definition || typeof row.definition !== "object" || Array.isArray(row.definition))
      throw new EvidenceError("read_swim_workouts");
    const definition = { ...row.definition };
    if ("resultHistory" in definition) delete definition.resultHistory;
    return [{ ...row, definition, status: "scheduled", session_id: null }];
  }) : swims;
  const watch = historical ? activities.filter(row => Number(row.duration_s) > 0 &&
    known(row.started_at, Number(row.duration_s) * 1000)) : activities;
  const movements = new Map<unknown, Row>();
  for (const row of [...sets, ...cardio]) {
    const movement = row.movement as Row | null | undefined;
    if (movement) movements.set(movement.id, movement);
  }
  const named = new Set([
    ...maxes.map((row) => row.movement_id),
    ...limitations.flatMap((row) => [row.affected_movement_ids, row.allowed_movement_ids].flatMap((ids) => (Array.isArray(ids) ? ids : []))),
  ].filter((id): id is string => typeof id === "string" && !movements.has(id)));
  for (const row of await readFor("movements", [...named], (some, from, to) => own.from("movements")
    .select("id, slug, display_name, is_compound").in("id", some).order("id").range(from, to))) movements.set(row.id, row);
  // A limitation may name a movement since removed, which is said as unresolved; a lift or a max without its movement cannot be read.
  if (sets.some((row) => !movements.has(row.movement_id)) || maxes.some((row) => !movements.has(row.movement_id))) {
    throw new EvidenceError("read_movements");
  }

  const tables = {
    profiles: [{ timezone, ai_notes, swim_profile }],
    movements: [...movements.values()],
    sessions,
    set_logs: sets,
    cardio_logs: cardio,
    planned_sessions: existing(linked).map(row =>
      historical && row.skipped_at != null && !known(row.skipped_at) ? { ...row, skipped_at: null } : row),
    training_maxes: maxes,
    limitations,
    priority_events: existing(events).map(row => ({
      ...row, target_performance: {
        ...Object.fromEntries(EVENT_TARGETS.map(key => [key, row[key]])),
        lifts: Object.fromEntries(EVENT_LIFTS.map(key => [key, row[key]])),
      },
    })),
    swim_plans: plans,
    swim_workouts: bookings,
    garmin_activities: watch.map(row => ({
      garmin_activity_id: Number(row.garmin_activity_id), started_at: row.started_at, sport: row.sport,
      duration_s: row.duration_s, distance_m: row.distance_m,
      summary: { ...Object.fromEntries(WATCH_FIELDS.map(key => [key, row[key]])), laps: splits.get(String(row.garmin_activity_id)) },
    })),
    coach_memory: historical ? observations.filter(row => known(row.recorded_at)) : observations,
  };
  const schedule = historical ? null : await loadTrainingSchedule(own, { shared: true });
  const pending = schedule?.entries.filter(entry => entry.source === "primary" && entry.programId &&
    (entry.state === "scheduled" || entry.state === "started") && entry.date >= today) ?? [];
  const blocks = await readFor("training_blocks", [...new Set(pending.flatMap(entry => entry.programId ? [entry.programId] : []))],
    (some, from, to) => own.from("training_blocks").select("id, program_id, program_kind, status, deleted_at")
      .eq("user_id", userId).in("id", some).order("id").range(from, to));
  const independent = new Set(blocks.filter(block => block.program_id !== COACH_PROGRAM_ID &&
    block.status === "active" && block.deleted_at == null).map(block => block.id));
  const entries = pending.filter(entry => independent.has(entry.programId));
  if (pending.some(entry => !blocks.some(block => block.id === entry.programId))) throw new EvidenceError("read_training_blocks");
  const [planned, modifications] = await Promise.all([
    readFor("planned_sessions", entries.map(entry => entry.id), (some, from, to) => own.from("planned_sessions")
      .select("id, block_id, role, prescription, completed_session_id, skipped_at, slot").eq("user_id", userId)
      .in("id", some).order("id").range(from, to)),
    entries.length ? readAll("prescription_modifications", (from, to) => own.from("prescription_modifications")
      .select("kind, start_date, end_date, ramp_end_date, payload").eq("user_id", userId).eq("status", "applied")
      .order("id").range(from, to)) : [],
  ]);
  const parsedModifications: ActiveModificationRow[] = z.array(z.object({
    kind: z.string(), start_date: z.iso.date(), end_date: z.iso.date(), ramp_end_date: z.iso.date().nullable(), payload: z.unknown(),
  })).parse(modifications);
  const linkedLogs = await readFor("sessions", planned.flatMap(workout =>
    typeof workout.completed_session_id === "string" ? [workout.completed_session_id] : []),
  (some, from, to) => own.from("sessions").select("id, completed_at, deleted_at").eq("user_id", userId)
    .in("id", some).order("id").range(from, to));
  const activeEntries = entries.filter(entry => {
    const workout = planned.find(workout => workout.id === entry.id);
    if (!workout) throw new EvidenceError("read_planned_sessions");
    if (workout.completed_session_id) {
      const log = linkedLogs.find(log => log.id === workout.completed_session_id);
      if (!log) throw new EvidenceError("read_sessions");
      if (log.completed_at || log.deleted_at) return false;
      if (entry.state !== "started") throw new EvidenceError("schedule_changed");
    } else if (entry.state === "started") throw new EvidenceError("schedule_changed");
    return true;
  });
  const independentBookings = programBookings(activeEntries, blocks, planned, parsedModifications, userId, today);
  const projectGoals = (input: Row) => {
    const projection = projectWithOrigins(capturedAt, input, tables, key => trainingRef(userId, key));
    const workouts = historical ? [] : withBookingTimes(independentBookings, input, today);
    const bookings: Evidence["bookings"] = [...projection.athlete.bookings, ...workouts.map(({ key, slot: _, ...booking }) => ({
      ...booking, title: "Independent workout", bookingRef: key,
    }))];
    return { ...projection, programBookings: workouts, athlete: evidence.parse({ ...projection.athlete, bookings }) };
  };
  const project = (input: Row) => projectGoals(input).athlete;
  const current = projectGoals(intake);
  const nativeSwims = nativeSwimsOf(swimHistory, sessions, activePlans, current.athlete, userId);
  return { ...current, nativeSwims, profileDetails: profileDetails(intake, profile.data, current.athlete),
    ...(!historical && { planningProfile: planningProfile(intake, profile.data, current.athlete.asOf),
      modelPreferences: modelPreferences(intake, profile.data, current.athlete.asOf) }),
    identity: typeof name === "string" && name.trim() ? [name.trim()] : [],
    source: { capturedAt, tables, project, projectGoals } };
}
