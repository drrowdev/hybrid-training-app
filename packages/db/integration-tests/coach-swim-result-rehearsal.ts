/**
 * Rehearsal: recording a watch swim as a swim of the athlete's swimming plan, against real tables.
 *
 * Nothing else proves the write: the unit tests use a stand-in for the database. This builds a throwaway Postgres database from the repository's own migrations in journal order, makes a swimming plan with the swimming
 * module's own generator and `swim_create_plan`, puts the watch's pool swims in `garmin_activities` as the service role does, and then runs the app's own reads and writer (apps/web/src/lib/coach/swim-result-*.ts) against it as a
 * signed-in athlete. It checks which watch swims are offered for which swims of the plan, that recording one starts the swim with the module's `swim_start_workout`, dates the session as the swim was swum, and completes it
 * with the module's `swim_complete_workout` (its own validation of the result, its cardio log as `swimming`, the minutes and the effort on the session), that a request made twice records the swim once, that the module's own safety
 * check can refuse the start and nothing is left written when it does, that the swim is kept as settled in the coach's ledger and is not offered again, that another athlete cannot read or record it, and that the automatic pass
 * (`swim-result-auto.ts`) records the swim that can only be one swim of the plan without a tap, with no effort, leaves one that could be taken for another to the card, and records nothing twice. Last, for an athlete whose swims were
 * recorded that way, the week just ended: the question about its effort is asked once, the effort is given with the module's own edit of a result (`swim-progression-*.ts`) and saved on the result, the cardio log and the session with
 * nothing else of the swim changed, another athlete can neither read nor give it, and the module's recommendation for the week ahead is read from what is saved, the same each time.
 *
 * What it runs, and what it does not. Run for real: `swimResultFacts`, `swimResultCandidates`, `swimResultWriter`, `swimResultRequest` and the coach's reply store, the swimming module's storage calls (`startSwimWorkout`,
 * `completeSwimWorkout`) and its form parser (`parseActualForm`), and the database's own functions, triggers and policies. The writer takes a supabase-js client; here that is a small stand-in (`asClient`) that answers the calls with
 * SQL, inside a transaction that does what PostgREST does for a request: `SET LOCAL ROLE authenticated` and the athlete's id in `request.jwt.claims`, so that row-level security and `auth.uid()` are the real ones. Not run: the Next
 * runtime, so the module's server actions (`startSwimWorkout`, `completeSwimWorkoutResult`, `editSwimResult`) are not called: `resultFromForm`, the one thing they add between the form and the database function, is written out here as it is in
 * apps/web/src/lib/swim/actions.ts.
 *
 * It is not part of CI and is not wired into any workflow. It refuses any host but 127.0.0.1, and it drops and rebuilds the database `coach_swim_result_rehearsal` on that server every run.
 *
 * To run it without Docker: start a server as for coach-week-write-rehearsal.ts (embedded-postgres on port 54329), then, from packages/db:
 *     COACH_SWIM_ADMIN_URL=postgres://postgres:rehearsal@127.0.0.1:54329/postgres npx tsx --tsconfig ../../apps/web/tsconfig.json integration-tests/coach-swim-result-rehearsal.ts
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import postgres from "postgres";
import { generateSwimPlan } from "../../engine/src/swimming.ts";
import { poolCourse } from "../../domain/src/swimming.ts";
import { asClient, prepare } from "./coach-rehearsal-support.ts";
import { browserSnapshot, liveSnapshot } from "../../../apps/coach/src/live.ts";
import { start } from "../../../apps/coach/src/training.ts";

// The app's modules are CommonJS to Node, whose named imports do not see through to what they export: they are read from the module itself.
const app = async <T>(path: string): Promise<T> => { const loaded = (await import(path)) as { default?: T } & T; return loaded.default ?? loaded; };
const { swimResultWriter, resultReceiptOf, WATCH_NOTE } = await app<typeof import("../../../apps/web/src/lib/coach/swim-result-writer.ts")>("../../../apps/web/src/lib/coach/swim-result-writer.ts");
const { swimResultFacts, settledSwims } = await app<typeof import("../../../apps/web/src/lib/coach/swim-result-read.ts")>("../../../apps/web/src/lib/coach/swim-result-read.ts");
const { swimResultCandidates } = await app<typeof import("../../../apps/web/src/lib/coach/swim-result-match.ts")>("../../../apps/web/src/lib/coach/swim-result-match.ts");
const { swimResultRequest } = await app<typeof import("../../../apps/web/src/lib/coach/swim-result-request.ts")>("../../../apps/web/src/lib/coach/swim-result-request.ts");
const { recordClearSwims } = await app<typeof import("../../../apps/web/src/lib/coach/swim-result-auto.ts")>("../../../apps/web/src/lib/coach/swim-result-auto.ts");
const { replyStore, swimWeekKey } = await app<typeof import("../../../apps/web/src/lib/coach/reply-store.ts")>("../../../apps/web/src/lib/coach/reply-store.ts");
const { effortsAsked, swimProgressionRead } = await app<typeof import("../../../apps/web/src/lib/coach/swim-progression-read.ts")>("../../../apps/web/src/lib/coach/swim-progression-read.ts");
const { swimProgressionRequest } = await app<typeof import("../../../apps/web/src/lib/coach/swim-progression-request.ts")>("../../../apps/web/src/lib/coach/swim-progression-request.ts");
const { writeEffort } = await app<typeof import("../../../apps/web/src/lib/coach/swim-progression-write.ts")>("../../../apps/web/src/lib/coach/swim-progression-write.ts");
const { standaloneWeekRequests } = await app<typeof import("../../../apps/web/src/lib/swim/model.ts")>("../../../apps/web/src/lib/swim/model.ts");
const storage = await app<typeof import("../../../apps/web/src/lib/swim/storage.ts")>("../../../apps/web/src/lib/swim/storage.ts");
const { parseActualForm } = await app<typeof import("../../../apps/web/src/lib/swim/forms.ts")>("../../../apps/web/src/lib/swim/forms.ts");
const { readHeadCoachRecord } = await app<typeof import("../../../apps/web/src/lib/coach/head-coach-record.ts")>("../../../apps/web/src/lib/coach/head-coach-record.ts");
const { liveRecord } = await app<typeof import("../../../apps/web/src/lib/coach/head-coach-live.ts")>("../../../apps/web/src/lib/coach/head-coach-live.ts");

const DATABASE = "coach_swim_result_rehearsal";
const json = JSON.stringify;
type Row = Record<string, unknown>;

const url = await prepare(process.env.COACH_SWIM_ADMIN_URL ?? "", DATABASE);
const database = postgres(url, { max: 6, onnotice: () => {}, types: { date: { to: 1082, from: [1082], serialize: (value: unknown) => String(value), parse: (value: string) => value } } });
const say = (line: string) => console.log(line);
const plain = <T>(value: T): T => JSON.parse(json(value)) as T;

/** What the module's two server actions are to the writer, with what they read of the request replaced by the client the athlete has. */
function actionsFor(client: SupabaseClient) {
  const failure = (cause: unknown) => {
    const error = cause instanceof Error ? cause : new Error("Could not save your swim. Try again.");
    const code = (error.cause as { code?: string } | undefined)?.code;
    return code === "P0001" || code === "40001" || code === "23505" || code === "23514" ? { error: error.message, errorCode: "validation" } : { error: error.message, errorCode: "transient" };
  };
  return {
    start: async (workoutId: string, revision: number) => {
      try { await storage.startSwimWorkout(client, workoutId, revision); return { ok: true }; } catch (cause) { return failure(cause); }
    },
    // resultFromForm of apps/web/src/lib/swim/actions.ts, for a result in the pool the swim was planned for.
    complete: async (form: FormData) => {
      try {
        const fields = parseActualForm(form);
        const workout = await storage.getSwimWorkout(client, fields.workoutId);
        assert.ok(workout);
        const snapshot = workout.definition.issued.snapshot;
        const strokes = fields.stroke === "planned" ? snapshot.strokes : [fields.stroke];
        const result = {
          version: 1 as const,
          snapshot: { ...snapshot, strokes, equipment: fields.equipment },
          lengths: fields.lengths, timeMs: fields.timeMs, rpe: fields.rpe,
          completion: fields.lengths < workout.definition.issued.totalLengths || fields.reason ? "partial" as const : "completed" as const,
          splits: fields.splits,
          provenance: { source: "manual" as const, recordedAt: new Date().toISOString() },
        };
        await storage.completeSwimWorkout(client, {
          workoutId: workout.id, expectedRevision: fields.expectedRevision, result, notes: fields.notes || null,
          clientLogId: fields.clientLogId!, completionEntryId: fields.clientLogId!, allowChangedCourse: false,
        });
        return { ok: true };
      } catch (cause) { return failure(cause); }
    },
    // editSwimResult of apps/web/src/lib/swim/actions.ts: resultFromForm with the result as it is saved, for the pool it was swum in, and the module's own edit.
    edit: async (form: FormData) => {
      try {
        const fields = parseActualForm(form);
        const workout = await storage.getSwimWorkout(client, fields.workoutId);
        assert.ok(workout);
        assert.equal(workout.session_id, fields.sessionId);
        const existing = await storage.getSwimResult(client, fields.sessionId);
        assert.ok(existing);
        const strokes = fields.stroke === "planned" ? existing.snapshot.strokes : [fields.stroke];
        const result = {
          version: 1 as const,
          snapshot: { ...existing.snapshot, strokes, equipment: fields.equipment },
          lengths: fields.lengths, timeMs: fields.timeMs, rpe: fields.rpe,
          completion: fields.lengths < workout.definition.issued.totalLengths || fields.reason ? "partial" as const : "completed" as const,
          splits: fields.splits,
          provenance: { source: "manual" as const, recordedAt: existing.provenance.recordedAt, ...(fields.reason ? { deviationReason: fields.reason } : {}) },
        };
        await storage.editSwimResult(client, {
          workoutId: workout.id, expectedRevision: fields.expectedRevision, result,
          ...(fields.notesSupplied ? { notes: fields.notes || null } : {}), allowChangedCourse: false,
        });
        return { ok: true };
      } catch (cause) { return failure(cause); }
    },
  };
}

try {
  const [a, b] = [randomUUID(), randomUUID()];
  await database`INSERT INTO auth.users(id) VALUES (${a}), (${b})`;
  const [{ version }] = await database<{ version: string }[]>`SELECT version()`;
  say(`server: ${version.split(",")[0]}`);

  const day = async (offset: number): Promise<string> => (await database<{ d: string }[]>`SELECT to_char(current_date + ${offset}::int, 'YYYY-MM-DD') AS d`)[0]!.d;
  const [d3, d2, d1, today, ahead] = [await day(-3), await day(-2), await day(-1), await day(0), await day(3)];

  // 1. The athlete's swimming plan, made by the module's own generator and `swim_create_plan`: two swims that have gone by and one to come.
  const setup = {
    goal: "endurance" as const, experience: "recreational" as const, course: poolCourse(25, 1, "m"),
    knownStrokes: ["freestyle" as const], equipment: [], recentComfortableLengths: 16, sessionBudgetMinutes: 40,
  };
  const generated = generateSwimPlan({ setup, calibration: null, weeks: [{ weekIndex: 0, startDateISO: d3, slots: [
    { slotId: "r-a", dateISO: d3, intent: "moderate", source: "swim_date" },
    { slotId: "r-b", dateISO: d2, intent: "moderate", source: "swim_date" },
    { slotId: "r-c", dateISO: ahead, intent: "moderate", source: "swim_date" },
  ] }] });
  assert.ok(generated.ok);
  const slots = generated.value.weeks[0]!.slots.map((slot) => { assert.equal(slot.kind, "workout"); if (slot.kind !== "workout") throw new Error("workout expected"); return slot; });
  const mine = asClient(database, a);
  const made = await mine.rpc("swim_create_plan", {
    p_started_on: d3, p_ends_on: await day(20),
    p_definition: { version: 1, setup, generatorVersion: "swim-gen-1" },
    p_state: { version: 1, observations: [], acceptedCalibration: null, decisions: [] },
    p_workouts: slots.map((slot) => ({ scheduled_date: slot.dateISO, slot: "single", definition: { version: 1, original: slot.original, issued: slot.issued, modifications: [], slotId: slot.slotId } })),
  });
  assert.equal(made.error, null, `swim_create_plan: ${json(made.error)}`);
  const created = made.data as { plan: { id: string; revision: number }; workouts: { id: string; scheduled_date: string; revision: number; status: string; session_id: string | null }[] };
  const byDate = (date: string) => created.workouts.find((row) => row.scheduled_date === date)!;
  const [first, second] = [byDate(d3), byDate(d2)];
  const plannedLengths = (id: string) => slots.find((slot) => slot.dateISO === created.workouts.find((row) => row.id === id)!.scheduled_date)!.issued.totalLengths;
  say(`plan: ${created.workouts.length} swims, ${plannedLengths(first.id)} and ${plannedLengths(second.id)} lengths planned for ${d3} and ${d2}`);

  // 2. Two pool swims of the watch, written as the service role writes them: one on the day of the first swim, and a shorter one a day after the second. Open water, a run, and another athlete's swim are not offered.
  const watch = async (user: string, id: number, startedAt: string, sport: string, metres: number, seconds: number, moving: number | null, poolCm = 2500) => database`
    INSERT INTO public.garmin_activities(user_id, garmin_activity_id, started_at, sport, duration_s, distance_m, summary)
    VALUES (${user}, ${id}, ${startedAt}, ${sport}, ${seconds}, ${metres}, ${database.json({ poolLength: poolCm, ...(moving === null ? {} : { movingDuration: moving }) })})`;
  const planned1 = plannedLengths(first.id);
  await watch(a, 91001, `${d3}T07:00:00Z`, "lap_swimming", planned1 * 25, 3100, 2700);
  await watch(a, 91002, `${d1}T17:30:00Z`, "lap_swimming", 200, 1500, 1010);
  await watch(a, 91003, `${d2}T07:00:00Z`, "open_water_swimming", 1000, 1800, 1700, 0);
  await watch(a, 91004, `${d2}T08:00:00Z`, "running", 5000, 1800, 1700, 0);
  await watch(b, 91005, `${d3}T07:00:00Z`, "lap_swimming", 400, 900, 800);
  const factsOf = async (client: SupabaseClient, user: string) => swimResultFacts(client, user, today, "UTC", settledSwims(replyStore(client, client, user), new Date()));
  const offered = async (user = a) => { const facts = await factsOf(asClient(database, user), user); assert.ok(facts); return { facts, candidates: swimResultCandidates({ ...facts, today }) }; };

  const { facts, candidates } = await offered();
  assert.deepEqual(facts.swims.map((swim) => swim.activityId).sort(), ["91001", "91002"]);
  assert.deepEqual(facts.planned.map((swim) => swim.id).sort(), created.workouts.map((row) => row.id).sort());
  assert.deepEqual(candidates.map((candidate) => [candidate.activityId, candidate.workoutId, candidate.lengths]), [["91001", first.id, planned1], ["91002", second.id, 8]]);
  assert.equal(candidates[0]!.timeMs, 2_700_000, "the time spent swimming, and not the 3 100 s recorded");
  say(`offered: ${candidates.map((candidate) => `${candidate.activityId} as ${candidate.plannedOn} (${candidate.lengths} lengths, ${candidate.timeMs} ms)`).join("; ")}; another athlete's, open water and the run are not`);
  assert.deepEqual((await offered(b)).candidates, []);

  // 3. Recording the first swim through the request, with an effort: it is started, dated as it was swum, completed, and kept as settled.
  const depsFor = (user: string, over: Row = {}) => {
    const client = asClient(database, user);
    const replies = replyStore(client, client, user);
    return { facts: () => swimResultFacts(client, user, today, "UTC", settledSwims(replies, new Date())), today, writer: swimResultWriter(client, user, actionsFor(client)), replies, env: { COACH_WRITE_WEEKS: "1" }, ...over };
  };
  const record = (activityId: string, workoutId: string, rpe: number | null, user = a) => swimResultRequest({ action: "record", activityId, workoutId, ...(rpe === null ? {} : { rpe }) }, depsFor(user) as never);
  const done = await record("91001", first.id, 7);
  assert.deepEqual(done, { status: 200, body: { kind: "recorded" } });
  const [workout1] = await database<Row[]>`SELECT status::text AS status, revision, session_id FROM public.swim_workouts WHERE id = ${first.id}`;
  assert.equal(workout1!["status"], "completed");
  const [session1] = await database<Row[]>`SELECT performed_at, completed_at, duration_min, session_rpe, title FROM public.sessions WHERE id = ${workout1!["session_id"] as string}`;
  assert.equal(new Date(session1!["performed_at"] as string).toISOString(), `${d3}T07:00:00.000Z`, "the session is on the day the swim was swum");
  assert.ok(session1!["completed_at"], "the session is completed");
  assert.equal(session1!["duration_min"], 45);
  assert.equal(Number(session1!["session_rpe"]), 7);
  const [log1] = await database<Row[]>`SELECT modality::text AS modality, duration_sec, distance_km, rpe, client_log_id, notes, swim_result FROM public.cardio_logs WHERE session_id = ${workout1!["session_id"] as string}`;
  assert.equal(log1!["modality"], "swimming");
  assert.equal(log1!["duration_sec"], 2700);
  assert.equal(Number(log1!["distance_km"]), planned1 * 25 / 1000);
  assert.equal(Number(log1!["rpe"]), 7);
  assert.equal(log1!["client_log_id"], resultReceiptOf(first.id, "91001"));
  assert.equal(log1!["notes"], WATCH_NOTE);
  const result1 = log1!["swim_result"] as { lengths: number; timeMs: number; rpe: number; completion: string; snapshot: { course: unknown; equipment: unknown } };
  assert.deepEqual({ lengths: result1.lengths, timeMs: result1.timeMs, rpe: result1.rpe, completion: result1.completion }, { lengths: planned1, timeMs: 2_700_000, rpe: 7, completion: "completed" });
  assert.deepEqual(result1.snapshot.course, { numerator: 25, denominator: 1, unit: "m" });
  await database`INSERT INTO public.profiles(id, timezone) VALUES (${a}, 'UTC') ON CONFLICT (id) DO UPDATE SET timezone='UTC'`;
  const capture = await readHeadCoachRecord(mine, a, {}, new Date());
  const { athlete, scope, revision, canConsult } = liveRecord(capture.athlete, a);
  const live = liveSnapshot.parse(browserSnapshot({
    athlete, scope, revision, canConsult, state: start(athlete), nativeSwims: capture.nativeSwims,
    version: null, sync: false, reviewing: false,
  }, true, true));
  const completedSwim = live.nativeSwims?.find(s => s.id === first.id);
  assert.equal(completedSwim?.status, "completed");
  assert.equal(completedSwim.minutes, setup.sessionBudgetMinutes, "v3 reads the issued budget, not the elapsed or moving time");
  assert.ok(completedSwim.ref);
  assert.equal(live.athlete.history.filter(s => s.refs?.includes(completedSwim.ref!)).length, 1);
  assert.deepEqual(live.athlete.bookings.map(s => s.id), [byDate(ahead).id]);
  const marks = await replyStore(mine, mine, a).swimMarks("1970-01-01T00:00:00Z", 10);
  assert.deepEqual(marks.map((mark) => [mark.activityId, mark.outcome, mark.workoutId, mark.sessionId]), [["91001", "recorded", first.id, workout1!["session_id"]]]);
  say(`recorded: swim ${first.id} completed, session dated ${d3}T07:00Z, 45 min, effort 7, cardio log 'swimming', ${planned1} lengths in 2 700 s, kept as settled`);

  // The coach's mark lost, as when the ledger could not be written after the module committed: the session the module holds is what keeps the watch swim from being offered for the other swim.
  await database`DELETE FROM public.coach_memory WHERE user_id = ${a}`;
  assert.deepEqual((await offered()).candidates.map((candidate) => [candidate.activityId, candidate.workoutId]), [["91002", second.id]]);
  say("mark lost: the watch swim is still not offered again, since it is a session of the athlete's");

  // 4. The same request again records nothing twice and says it is recorded; the swim is not offered again, and its watch swim is not taken for the other swim of the plan.
  assert.deepEqual(await record("91001", first.id, 7), { status: 200, body: { kind: "recorded" } });
  assert.equal((await database`SELECT count(*)::int AS n FROM public.sessions WHERE user_id = ${a}`)[0]!["n"], 1);
  assert.equal((await database`SELECT count(*)::int AS n FROM public.cardio_logs`)[0]!["n"], 1);
  assert.deepEqual((await offered()).candidates.map((candidate) => [candidate.activityId, candidate.workoutId]), [["91002", second.id]]);
  assert.deepEqual(await record("91001", second.id, null), { status: 409, body: { kind: "changed" } });
  say("replay: one session, one cardio log; offered now: the second swim only; the first watch swim is not taken for another swim");

  // 5. Another athlete cannot see or record it.
  assert.deepEqual(await record("91002", second.id, null, b), { status: 409, body: { kind: "changed" } });
  assert.equal((await database`SELECT count(*)::int AS n FROM public.sessions WHERE user_id = ${b}`)[0]!["n"], 0);
  say("another athlete: nothing offered, nothing recorded");

  // 6. The module's own safety check can refuse the start: an active limitation on the region swimming loads. Nothing is left written, and the athlete is told what the module says.
  const [limit] = await database<{ id: string }[]>`INSERT INTO public.limitations(user_id, region, severity) VALUES (${a}, 'shoulder_scapular', 'moderate') RETURNING id`;
  const refused = await record("91002", second.id, null);
  say(`with an active shoulder limitation: ${json(refused)}`);
  if (refused.status === 422) {
    const [after] = await database<Row[]>`SELECT status::text AS status, session_id FROM public.swim_workouts WHERE id = ${second.id}`;
    assert.deepEqual({ status: after!["status"], session: after!["session_id"] }, { status: "scheduled", session: null });
    assert.equal((await database`SELECT count(*)::int AS n FROM public.sessions WHERE user_id = ${a}`)[0]!["n"], 1);
    assert.equal(refused.body.kind, "refused");
    assert.match((refused.body as { message: string }).message, /limitation|blocked/i);
    assert.doesNotMatch((refused.body as { message: string }).message, /^Swimming: /);
    await database`UPDATE public.limitations SET resolved_at = now() WHERE id = ${limit!.id}`;
  } else {
    // The module did not block this swim for this region: the swim was recorded, and the rehearsal goes on with it.
    assert.equal(refused.status, 200);
  }

  // 7. The second swim: a swim shorter than planned is partial, the effort is none when none was given, and the swim is on the day it was swum, a day after the day it was planned for.
  const again = refused.status === 422 ? await record("91002", second.id, null) : refused;
  assert.deepEqual(again, { status: 200, body: { kind: "recorded" } });
  const [workout2] = await database<Row[]>`SELECT status::text AS status, session_id FROM public.swim_workouts WHERE id = ${second.id}`;
  assert.equal(workout2!["status"], "completed");
  const [session2] = await database<Row[]>`SELECT performed_at, duration_min, session_rpe FROM public.sessions WHERE id = ${workout2!["session_id"] as string}`;
  assert.equal(new Date(session2!["performed_at"] as string).toISOString(), `${d1}T17:30:00.000Z`);
  assert.equal(session2!["duration_min"], 17);
  assert.equal(session2!["session_rpe"], null, "no effort was given, and none is made up");
  const [log2] = await database<Row[]>`SELECT rpe, swim_result FROM public.cardio_logs WHERE session_id = ${workout2!["session_id"] as string}`;
  assert.equal(log2!["rpe"], null);
  assert.equal((log2!["swim_result"] as { completion: string }).completion, plannedLengths(second.id) > 8 ? "partial" : "completed");
  say(`second swim: ${(log2!["swim_result"] as { completion: string }).completion}, dated ${d1}T17:30Z, no effort`);
  assert.deepEqual((await offered()).candidates, []);

  // 8. The module's own review of the weeks counts the swims on the days they were swum: both are in the week they were swum in, whichever day they were recorded on.
  const week = await database<Row[]>`SELECT w.scheduled_date, s.performed_at FROM public.swim_workouts w JOIN public.sessions s ON s.id = w.session_id WHERE w.plan_id = ${created.plan.id} ORDER BY w.scheduled_date`;
  assert.deepEqual(week.map((row) => new Date(row["performed_at"] as string).toISOString().slice(0, 10)), [d3, d1]);

  // 9. The write is the athlete's own: nothing was written as another athlete, and the plan is still theirs.
  assert.equal((await database`SELECT count(*)::int AS n FROM public.sessions WHERE user_id = ${b}`)[0]!["n"], 0);

  // 10. The automatic pass, for an athlete who records nothing by hand: of two watch swims, the one that can only be one swim of the plan is recorded without a tap, the one that could be taken for another is left for the card, and
  // what recording the first makes plain is recorded by the next pass. No effort is made up, a pass made again records nothing twice, and a swim another athlete had is not touched.
  const c = randomUUID();
  await database`INSERT INTO auth.users(id) VALUES (${c})`;
  const mineC = asClient(database, c);
  const madeC = await mineC.rpc("swim_create_plan", {
    p_started_on: d3, p_ends_on: await day(20),
    p_definition: { version: 1, setup, generatorVersion: "swim-gen-1" },
    p_state: { version: 1, observations: [], acceptedCalibration: null, decisions: [] },
    p_workouts: slots.map((slot) => ({ scheduled_date: slot.dateISO, slot: "single", definition: { version: 1, original: slot.original, issued: slot.issued, modifications: [], slotId: slot.slotId } })),
  });
  assert.equal(madeC.error, null, `swim_create_plan (automatic): ${json(madeC.error)}`);
  const planC = madeC.data as { workouts: { id: string; scheduled_date: string }[] };
  const [tuesday, wednesday] = [planC.workouts.find((row) => row.scheduled_date === d3)!, planC.workouts.find((row) => row.scheduled_date === d2)!];
  const lengthsC = slots.find((slot) => slot.dateISO === d3)!.issued.totalLengths;
  await watch(c, 92001, `${d3}T07:00:00Z`, "lap_swimming", lengthsC * 25, 3100, 2700);
  await watch(c, 92002, `${d1}T17:30:00Z`, "lap_swimming", 200, 1500, 1010);
  const offeredC = async () => { const read = await swimResultFacts(mineC, c, today, "UTC", settledSwims(replyStore(mineC, mineC, c), new Date())); assert.ok(read); return swimResultCandidates({ ...read, today }); };
  assert.deepEqual((await offeredC()).map((candidate) => [candidate.activityId, candidate.workoutId, candidate.clear]), [["92001", tuesday.id, true], ["92002", wednesday.id, false]]);
  const auto = (user: string, over: Row = {}) => recordClearSwims(depsFor(user, over) as never);
  assert.deepEqual(await auto(c), { recorded: 1 });
  const [doneC] = await database<Row[]>`SELECT status::text AS status, session_id FROM public.swim_workouts WHERE id = ${tuesday.id}`;
  assert.equal(doneC!["status"], "completed");
  const [leftC] = await database<Row[]>`SELECT status::text AS status, session_id FROM public.swim_workouts WHERE id = ${wednesday.id}`;
  assert.deepEqual({ status: leftC!["status"], session: leftC!["session_id"] }, { status: "scheduled", session: null }, "the swim that could be taken for another is left for the card");
  const [sessionC] = await database<Row[]>`SELECT performed_at, session_rpe FROM public.sessions WHERE id = ${doneC!["session_id"] as string}`;
  assert.equal(new Date(sessionC!["performed_at"] as string).toISOString(), `${d3}T07:00:00.000Z`);
  assert.equal(sessionC!["session_rpe"], null, "no effort was asked or made up");
  assert.deepEqual((await replyStore(mineC, mineC, c).swimMarks("1970-01-01T00:00:00Z", 10)).map((mark) => [mark.activityId, mark.outcome, mark.workoutId]), [["92001", "recorded", tuesday.id]]);
  say(`automatic pass 1: ${tuesday.scheduled_date} recorded without a tap, no effort; ${wednesday.scheduled_date} left for the card`);
  // With the first swim settled, nothing else could be taken for the second: the next pass records it, and then nothing is left.
  assert.deepEqual((await offeredC()).map((candidate) => [candidate.activityId, candidate.clear]), [["92002", true]]);
  assert.deepEqual(await auto(c), { recorded: 1 });
  assert.deepEqual(await auto(c), { recorded: 0 });
  assert.equal((await database`SELECT count(*)::int AS n FROM public.sessions WHERE user_id = ${c}`)[0]!["n"], 2);
  assert.equal((await database`SELECT count(*)::int AS n FROM public.cardio_logs cl JOIN public.sessions s ON s.id = cl.session_id WHERE s.user_id = ${c}`)[0]!["n"], 2);
  assert.deepEqual(await auto(c), { recorded: 0 });
  say("automatic pass 2: the second swim recorded; pass 3: nothing left, no swim written twice");
  // Not switched on: nothing is read or written. Another athlete's pass records nothing of theirs.
  const d = randomUUID();
  await database`INSERT INTO auth.users(id) VALUES (${d})`;
  assert.deepEqual(await auto(d), { recorded: 0 });
  assert.deepEqual(await auto(c, { env: {} }), { recorded: 0 });
  assert.equal((await database`SELECT count(*)::int AS n FROM public.sessions WHERE user_id = ${a}`)[0]!["n"], 2);

  // 11. The week of swims just ended, for an athlete whose swims were recorded from the watch with no effort: the swimming module holds the plan, so the coach asks once for one effort for the week, gives it to the swims with the
  // module's own edit of a result, and then reads the module's recommendation for the week ahead from what is saved. A plan of the module's own (weeks, a dose), two swims in the week that ended yesterday and two in the week ahead.
  const e = randomUUID();
  await database`INSERT INTO auth.users(id) VALUES (${e})`;
  const mineE = asClient(database, e);
  const [weekStart, swumFirst, swumSecond, nextFirst, nextSecond] = [await day(-7), await day(-6), await day(-3), await day(1), await day(4)];
  const dow = async (offset: number): Promise<number> => (await database<{ w: number }[]>`SELECT extract(dow FROM current_date + ${offset}::int)::int AS w`)[0]!.w;
  const weekdays = [await dow(-6), await dow(-3)];
  const weeksE = standaloneWeekRequests(weekStart, 2, weekdays);
  const generatedE = generateSwimPlan({ setup, calibration: null, weeks: weeksE });
  assert.ok(generatedE.ok);
  const madeE = await mineE.rpc("swim_create_plan", {
    p_started_on: weekStart, p_ends_on: await day(13),
    p_definition: { version: 1, setup, generatorVersion: "swim-gen-1", schedule: { startDate: weekStart, weeks: 2, weekdays }, initialDose: generatedE.value.dose },
    p_state: { version: 1, observations: [], acceptedCalibration: null, decisions: [] },
    p_workouts: generatedE.value.weeks.flatMap((planWeek) => planWeek.slots.map((slot) => {
      assert.equal(slot.kind, "workout");
      if (slot.kind !== "workout") throw new Error("workout expected");
      return { scheduled_date: slot.dateISO, slot: "single", definition: { version: 1, original: slot.original, issued: slot.issued, modifications: [], weekIndex: planWeek.weekIndex, slotId: slot.slotId, intent: slot.intent, provisional: planWeek.provisional } };
    })),
  });
  assert.equal(madeE.error, null, `swim_create_plan (week): ${json(madeE.error)}`);
  const planE = madeE.data as { plan: { id: string }; workouts: { id: string; scheduled_date: string }[] };
  assert.deepEqual(planE.workouts.map((row) => row.scheduled_date).sort(), [swumFirst, swumSecond, nextFirst, nextSecond]);
  const lengthsE = generatedE.value.weeks[0]!.slots.map((slot) => (slot.kind === "workout" ? slot.issued.totalLengths : 0));
  await watch(e, 93001, `${swumFirst}T07:00:00Z`, "lap_swimming", lengthsE[0]! * 25, 3100, 2700);
  await watch(e, 93002, `${swumSecond}T07:00:00Z`, "lap_swimming", lengthsE[1]! * 25, 3100, 2700);
  assert.deepEqual(await auto(e), { recorded: 2 });
  const sessionsE = await database<Row[]>`SELECT s.session_rpe, cl.rpe, cl.swim_result FROM public.sessions s JOIN public.cardio_logs cl ON cl.session_id = s.id WHERE s.user_id = ${e} ORDER BY s.performed_at`;
  assert.deepEqual(sessionsE.map((row) => [row["session_rpe"], row["rpe"]]), [[null, null], [null, null]], "recorded from the watch, with no effort");

  // The week asked about once: none is asked after it was asked, whether or not it was given.
  const repliesE = replyStore(mineE, mineE, e);
  const read = (asked: () => Promise<string[]> = effortsAsked(repliesE, new Date())) => swimProgressionRead(mineE, e, asked);
  const question = await read();
  assert.ok(question);
  assert.equal(question.facts.kind, "effort");
  assert.deepEqual(question.facts.kind === "effort" && question.facts.swims.map((swim) => swim.date), [swumFirst, swumSecond]);
  assert.deepEqual(question.rows.map((row) => [row.result.rpe, row.result.lengths]), [[null, lengthsE[0]], [null, lengthsE[1]]]);
  assert.equal(question.facts.weekStart, weekStart);
  say(`week asked: effort for ${question.rows.length} swims of the week of ${weekStart}, none given`);
  await repliesE.keepSwimEffortAsked({ planId: planE.plan.id, week: 0 });
  assert.deepEqual(await effortsAsked(repliesE, new Date())(), [swimWeekKey(planE.plan.id, 0)]);
  assert.equal(await read(), null, "a week that was asked is not asked again");
  assert.deepEqual(await effortsAsked(replyStore(asClient(database, b), asClient(database, b), b), new Date())(), [], "another athlete's questions are their own");

  // Another athlete cannot give the effort, and nothing changed.
  const stranger = await writeEffort(question.rows, 9, actionsFor(asClient(database, b)));
  assert.equal(stranger.status, "failed");
  assert.deepEqual((await database<Row[]>`SELECT s.session_rpe FROM public.sessions s WHERE s.user_id = ${e}`).map((row) => row["session_rpe"]), [null, null]);

  // Giving the effort through the request, as the page does, with the question read again: the module's own edit of a result saves it on each swim and on its session, and nothing else of the swim changed.
  const before = await database<Row[]>`SELECT cl.swim_result, s.notes FROM public.sessions s JOIN public.cardio_logs cl ON cl.session_id = s.id WHERE s.user_id = ${e} ORDER BY s.performed_at`;
  const give = (rpe: number, over: Row = {}) => swimProgressionRequest({ action: "effort", planId: planE.plan.id, week: 0, rpe }, {
    read: () => read(async () => []), actions: { edit: actionsFor(mineE).edit, decide: async () => ({ ok: true }) }, replies: repliesE, env: { COACH_WRITE_WEEKS: "1" }, ...over,
  } as never);
  assert.deepEqual(await give(5), { status: 200, body: { kind: "effort" } });
  const after = await database<Row[]>`SELECT s.session_rpe, cl.rpe, cl.swim_result, s.notes FROM public.sessions s JOIN public.cardio_logs cl ON cl.session_id = s.id WHERE s.user_id = ${e} ORDER BY s.performed_at`;
  assert.deepEqual(after.map((row) => [Number(row["session_rpe"]), Number(row["rpe"]), (row["swim_result"] as { rpe: number }).rpe]), [[5, 5, 5], [5, 5, 5]]);
  assert.deepEqual(after.map((row) => ({ ...(row["swim_result"] as object), rpe: null })), before.map((row) => ({ ...(row["swim_result"] as object), rpe: null })), "only the effort of the swims changed");
  assert.deepEqual(after.map((row) => row["notes"]), before.map((row) => row["notes"]));
  assert.deepEqual(await give(6), { status: 409, body: { kind: "changed" } }, "the week is not asked about any more");
  say("effort given: 5 on both swims, on the results, the cardio logs and the sessions; nothing else of them changed; asking again is refused");

  // The module's recommendation for the week ahead, read from what is saved: the same one each time it is read, so that the module's own decision accepts what the page showed.
  const proposed = await read(async () => []);
  assert.ok(proposed);
  assert.equal(proposed.facts.kind, "proposal");
  if (proposed.facts.kind !== "proposal") throw new Error("a recommendation was expected");
  assert.equal(proposed.facts.decision, "progress");
  assert.deepEqual(proposed.facts.effort, { mean: 5, swims: 2 });
  assert.deepEqual(proposed.facts.done, { swims: 2, planned: 2, plannedDistance: proposed.facts.done.plannedDistance, doneDistance: proposed.facts.done.plannedDistance });
  assert.deepEqual(proposed.facts.changes.map((change) => change.date), [nextFirst, nextSecond]);
  assert.equal(proposed.planRevision, (await database<{ revision: number }[]>`SELECT revision FROM public.swim_plans WHERE id = ${planE.plan.id}`)[0]!.revision);
  assert.equal((await read(async () => []))!.facts.kind === "proposal" && ((await read(async () => []))!.facts as { proposalId: string }).proposalId, proposed.facts.proposalId);
  assert.equal(await swimProgressionRead(asClient(database, b), b, async () => []), null, "another athlete has no such plan");
  say(`recommendation: ${proposed.facts.decision} for the week of ${proposed.facts.nextStart}: ${proposed.facts.changes.map((change) => `${change.date} ${change.before} to ${change.after}`).join(", ")}; the same each time it is read`);
  say("passed");
} finally {
  await database.end({ timeout: 5 });
}
