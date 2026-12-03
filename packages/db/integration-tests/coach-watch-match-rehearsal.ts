/**
 * Rehearsal: marking a session of the coach's done by the watch activity that did it, against real tables.
 *
 * The unit tests use a stand-in for the database. This builds a throwaway Postgres database from the repository's own migrations in journal order and the app's seeded movements (coach-rehearsal-support.ts), writes a week
 * to the athlete's plan with the app's own `weekWriter`, rides and a run included, puts watch activities in `garmin_activities`, and runs the app's own pass (`runMatch`, `matchWriter`, and the logger's `workoutWriter`) as
 * signed-in athletes. It checks that a ride and a run the coach planned are done by the activities of their day and sport, with the figures of the activity and what the session is worth to the plan; that a session that
 * holds anything else than one cardio part, a day still to come, a watch activity under the minimum and an activity of another sport are left alone; that a second pass writes nothing; that a session the athlete logged by
 * hand is the one marked, and no second is made; that a pass that failed part of the way is finished by the next and writes nothing twice, with the minutes a session was left without filled in; that a session put in Trash is
 * not made again; that a week accepted part-way through records the days gone by (a logged lift linked to its row, two Garmin runs marked done by the pass, Runna's run held for its day, nothing written twice when it is
 * accepted again); and that another athlete cannot read or write any of it.
 *
 * What it runs, and what it does not. Run for real: `weekWriter`, `plannedCardioOf`, `matchWatch`, `runMatch`, `matchWriter`, `workoutWriter`'s `startSession` and `setDuration`, `linkStamp`, `reconcileCompletedProgram`, and the
 * database's own policies, triggers and completion function. The completion the logger's action makes is made here with the same RPC and the same program reconciliation (`completeSessionResult` itself needs the Next
 * runtime). Not run: Next, the route, and the page that asks for a pass.
 *
 * It is not part of CI and is not wired into any workflow. It refuses any host but 127.0.0.1, and it drops and rebuilds the database `coach_watch_rehearsal` on that server every run. To run it without Docker, see
 * coach-week-write-rehearsal.ts; then, from packages/db:
 *     COACH_WEEK_ADMIN_URL=postgres://postgres:rehearsal@127.0.0.1:54329/postgres npx tsx --tsconfig ../../apps/web/tsconfig.json integration-tests/coach-watch-match-rehearsal.ts
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import postgres from "postgres";
import type { WeekLayout } from "../../../apps/web/src/lib/coach/week-layout.ts";
import type { CoachPart } from "../../../apps/web/src/lib/coach/session-parts.ts";
import { asClient, prepare } from "./coach-rehearsal-support.ts";

// The app's modules are CommonJS to Node, whose named imports do not see through to what they export: they are read from the module itself.
const app = async <T>(path: string): Promise<T> => { const loaded = (await import(path)) as { default?: T } & T; return loaded.default ?? loaded; };
const { weekWriter } = await app<typeof import("../../../apps/web/src/lib/coach/week-writer.ts")>("../../../apps/web/src/lib/coach/week-writer.ts");
const { runMatch, watchSessionIdOf } = await app<typeof import("../../../apps/web/src/lib/coach/watch-match-run.ts")>("../../../apps/web/src/lib/coach/watch-match-run.ts");
const { matchWriter } = await app<typeof import("../../../apps/web/src/lib/coach/watch-match-writer.ts")>("../../../apps/web/src/lib/coach/watch-match-writer.ts");
const { workoutWriter } = await app<typeof import("../../../apps/web/src/lib/coach/workout-writer.ts")>("../../../apps/web/src/lib/coach/workout-writer.ts");
const { reconcileCompletedProgram } = await app<typeof import("../../../apps/web/src/lib/platform/completion.ts")>("../../../apps/web/src/lib/platform/completion.ts");
const { recomputeActualSessionLoad } = await app<typeof import("../../../apps/web/src/lib/engine/recompute-actual-session-load.ts")>("../../../apps/web/src/lib/engine/recompute-actual-session-load.ts");

const DATABASE = "coach_watch_rehearsal";
const json = JSON.stringify;
type Row = Record<string, unknown>;

const lift = (slug: string, extra: Partial<Extract<CoachPart, { kind: "movement" }>> = {}): CoachPart => ({ kind: "movement", slug, role: "accessory", sets: 3, reps: "8", ...extra });
const BENCH: CoachPart[] = [lift("bench-press-flat", { role: "main", reps: "5", load: "75%", restSeconds: 150 }), lift("leg-press-45", { load: "RIR 2" })];
const cardio = (slug: string, minutes: number): CoachPart => ({ kind: "cardio", slug, intensity: "z2", intervals: [{ label: "Steady", effort: "easy", seconds: minutes * 60 }] });
const empty = { Mon: [], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [] };
const session = (modality: WeekLayout["days"]["Mon"][number]["modality"], title: string, minutes: number, parts: CoachPart[]) => ({ modality, title, minutes, intensity: "easy" as const, parts });

// The athlete's week of 30 November, laid out on Monday the 30th: a ride, a run, strength, a session that is a ride and a lift, and a ride on the Saturday.
const WEEK = "2026-11-30";
const LAYOUT: WeekLayout = {
  weekStart: WEEK, reasons: [],
  days: {
    ...empty,
    Tue: [session("bike", "Easy ride", 90, [cardio("bike-outdoor-easy", 90)])], Wed: [session("run", "Easy run", 40, [cardio("run-easy-z2", 40)])],
    Thu: [session("strength", "Upper", 45, BENCH)], Fri: [session("strength", "Ride and lift", 75, [...BENCH, cardio("bike-outdoor-easy", 30)])],
    Sat: [session("bike", "Long ride", 120, [cardio("bike-outdoor-easy", 120)])],
  },
};
const TODAY = "2026-12-02";

const url = await prepare(process.env.COACH_WEEK_ADMIN_URL ?? "", DATABASE);
// Dates are text, as PostgREST sends them.
const database = postgres(url, { max: 6, onnotice: () => {}, types: { date: { to: 1082, from: [1082], serialize: (value: unknown) => String(value), parse: (value: string) => value } } });
const say = (line: string) => console.log(line);
const plain = <T>(value: T): T => JSON.parse(json(value)) as T;

/** A call of the athlete's client that fails, as the network or the database may make it: the next `times` calls of `table`'s `op` answer an error and write nothing. */
function failing(client: SupabaseClient, table: string, op: "update" | "insert", times = 1): SupabaseClient {
  let left = times;
  return {
    rpc: client.rpc.bind(client),
    from: (name: string) => {
      const real = client.from(name) as unknown as Record<string, (...args: unknown[]) => unknown>;
      if (name !== table) return real;
      return new Proxy(real, {
        get(target, property) {
          if (property !== op) return target[property as string]?.bind(target);
          return (...args: unknown[]) => {
            if (left <= 0) return target[op]!(...args);
            left -= 1;
            const dead: Record<string, unknown> = {};
            for (const name of ["eq", "is", "select", "single", "maybeSingle", "not"]) dead[name] = () => dead;
            dead["then"] = (resolve: (value: unknown) => unknown) => resolve({ data: null, error: { message: "injected failure" } });
            return dead;
          };
        },
      });
    },
  } as unknown as SupabaseClient;
}

/** A function of the database that fails once, as the network may make it: nothing is done, and the athlete's client answers an error. */
function failingRpc(client: SupabaseClient, name: string): SupabaseClient {
  let left = 1;
  return {
    from: client.from.bind(client),
    rpc: async (fn: string, args?: Row) => (fn === name && left-- > 0 ? { data: null, error: { message: "injected failure" } } : client.rpc(fn, args)),
  } as unknown as SupabaseClient;
}

/** The first update of `table` waits for `hook`, which the athlete may do at the same moment: what the update then finds is what the athlete did. */
function afterAthleteActs(client: SupabaseClient, table: string, hook: () => Promise<unknown>): SupabaseClient {
  let done = false;
  return {
    rpc: client.rpc.bind(client),
    from: (name: string) => {
      const real = client.from(name) as unknown as Record<string, (...args: unknown[]) => unknown>;
      if (name !== table) return real;
      return new Proxy(real, {
        get(target, property) {
          if (property !== "update") return target[property as string]?.bind(target);
          return (...args: unknown[]) => {
            const api = target["update"]!(...args) as { then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => unknown };
            const run = api.then.bind(api);
            api.then = (resolve, reject) => (done ? run(resolve, reject) : (done = true, hook().then(() => run(resolve, reject), reject)));
            return api;
          };
        },
      });
    },
  } as unknown as SupabaseClient;
}

const pass = (user: string, options: { today?: string; wrap?: (client: SupabaseClient) => SupabaseClient } = {}) => {
  const today = options.today ?? TODAY;
  const client = options.wrap ? options.wrap(asClient(database, user)) : asClient(database, user);
  // The logger's own completion, without the Next runtime: the same RPC, and the program reconciled after it.
  const logger = workoutWriter(client, user, {
    addCardioBlock: async () => ({ error: "not used" }),
    completeSessionResult: async (sessionId, notes, entryId) => {
      const { error } = await client.rpc("complete_training_session_with_transition", { p_session_id: sessionId, p_notes: notes, p_completion_entry_id: entryId ?? null });
      if (error) return { error: error.message };
      await reconcileCompletedProgram(client, user, sessionId);
      return { ok: true as const };
    },
  });
  return runMatch({ writer: matchWriter(client, user, logger), today, now: new Date(`${today}T10:00:00Z`) });
};

const activity = async (user: string, id: number, startedAt: string, sport: string, minutes: number, distanceM: number, hr: [number, number]) => {
  await database`INSERT INTO public.garmin_activities(user_id, garmin_activity_id, started_at, sport, duration_s, distance_m, summary)
    VALUES (${user}, ${id}, ${startedAt}, ${sport}, ${minutes * 60}, ${distanceM}, ${database.json({ averageHR: hr[0], maxHR: hr[1] })})`;
};
const planned = async (user: string) => plain(await database`
  SELECT ps.id, ps.title, ps.completed_session_id, ps.session_modality, ps.effective_stress_load, ps.prescription, tb.id AS block_id
  FROM public.planned_sessions ps JOIN public.training_blocks tb ON tb.id = ps.block_id WHERE ps.user_id = ${user} AND tb.program_id = 'coach' ORDER BY ps.week_index, ps.day_index`) as unknown as Row[];
const byTitle = (rows: Row[], title: string): Row => rows.find((row) => row["title"] === title)!;
const sessionsOf = async (user: string) => plain(await database`SELECT id, title, performed_at, completed_at, deleted_at, duration_min FROM public.sessions WHERE user_id = ${user} ORDER BY performed_at`) as unknown as Row[];
const cardioOf = async (sessionId: string) => plain(await database`SELECT block_index, modality, duration_sec, distance_km::float8 AS distance_km, avg_hr_bpm, max_hr_bpm, movement_id, client_log_id FROM public.cardio_logs WHERE session_id = ${sessionId}`) as unknown as Row[];

/** An athlete with a coach program holding the week above: a profile in Helsinki, and the week written with the app's own writer. */
async function athlete(): Promise<string> {
  const user = randomUUID();
  await database`INSERT INTO auth.users(id) VALUES (${user})`;
  await database`INSERT INTO public.profiles(id, timezone) VALUES (${user}, 'Europe/Helsinki') ON CONFLICT (id) DO UPDATE SET timezone = excluded.timezone`;
  const written = await weekWriter(asClient(database, user), user).write({ proposalId: randomUUID(), layout: LAYOUT, today: "2026-11-30" });
  assert.equal(written.status, "written");
  return user;
}

try {
  const [{ version }] = await database<{ version: string }[]>`SELECT version()`;
  say(`server: ${version.split(",")[0]}`);

  // 1. The week is written with its rides and its run as cardio parts the plan can hold, and what is one cardio part is read back as a planned cardio session.
  const a = await athlete();
  const rows = await planned(a);
  assert.deepEqual(rows.map((row) => row["title"]), ["Easy ride", "Easy run", "Upper", "Ride and lift", "Long ride"]);
  const rideItems = (byTitle(rows, "Easy ride")["prescription"] as { items: { kind: string; movementId: string; meta: { modality: string } }[] }).items;
  assert.equal(rideItems.length, 1);
  assert.equal(rideItems[0]!.meta.modality, "bike");
  say(`written: ${rows.map((row) => row["title"]).join("; ")}`);

  // 2. A pass marks the ride and the run done by the activities of their day and sport, and nothing else.
  await activity(a, 9001, "2026-12-01T06:30:00Z", "cycling", 85, 31_200, [128, 151]);
  await activity(a, 9002, "2026-12-01T12:00:00Z", "cycling", 6, 1_800, [96, 110]);
  await activity(a, 9003, "2026-12-02T07:15:00Z", "trail_running", 38, 6_400, [142, 171]);
  await activity(a, 9004, "2026-11-30T05:00:00Z", "lap_swimming", 30, 1_500, [120, 140]);
  const first = await pass(a);
  assert.deepEqual(first, { status: "matched", linked: [{ plannedId: byTitle(rows, "Easy ride")["id"], title: "Easy ride" }, { plannedId: byTitle(rows, "Easy run")["id"], title: "Easy run" }], failed: 0 });
  const after = await planned(a);
  const rideId = watchSessionIdOf(9001);
  assert.equal(byTitle(after, "Easy ride")["completed_session_id"], rideId);
  assert.equal(byTitle(after, "Easy run")["completed_session_id"], watchSessionIdOf(9003));
  for (const title of ["Upper", "Ride and lift", "Long ride"]) assert.equal(byTitle(after, title)["completed_session_id"], null, `${title} is left alone`);
  const made = await sessionsOf(a);
  assert.deepEqual(made.map((row) => [row["id"], row["title"], row["performed_at"], row["duration_min"], row["completed_at"] !== null, row["deleted_at"]]), [
    [rideId, "Easy ride", "2026-12-01T06:30:00.000Z", 85, true, null], [watchSessionIdOf(9003), "Easy run", "2026-12-02T07:15:00.000Z", 38, true, null],
  ]);
  assert.deepEqual(await cardioOf(rideId), [{ block_index: 1, modality: "bike", duration_sec: 5100, distance_km: 31.2, avg_hr_bpm: 128, max_hr_bpm: 151, movement_id: rideItems[0]!.movementId, client_log_id: (await cardioOf(rideId))[0]!["client_log_id"] }]);
  assert.deepEqual((await cardioOf(watchSessionIdOf(9003))).map((row) => [row["modality"], row["duration_sec"], row["avg_hr_bpm"]]), [["run", 2280, 142]]);
  const stamp = byTitle(after, "Easy ride");
  say(`first pass: ride and run done by 9001 and 9003; plan row now ${stamp["session_modality"]} / load ${stamp["effective_stress_load"]}; the 6-minute ride, the swim, the lift, the day to come untouched`);

  // 3. The coach's program is still the athlete's active one, and a second pass writes nothing.
  assert.equal((await database`SELECT status::text AS status FROM public.training_blocks WHERE id = ${byTitle(after, "Easy ride")["block_id"] as string}`)[0]!["status"], "active");
  assert.deepEqual(await pass(a), { status: "none" });
  assert.equal((await sessionsOf(a)).length, 2);
  say("second pass: nothing waiting, nothing written");

  // 4. A day that has come is matched too, once it has: the Saturday ride is done by the Saturday ride, and a short ride the same day is not it.
  await activity(a, 9005, "2026-12-05T08:00:00Z", "road_biking", 112, 52_000, [131, 160]);
  assert.deepEqual(await pass(a, { today: "2026-12-04" }), { status: "none" });
  const saturday = await pass(a, { today: "2026-12-05" });
  assert.ok(saturday.status === "matched");
  assert.deepEqual(saturday.linked.map((entry) => entry.title), ["Long ride"]);
  say("a day still to come waits, and is matched on the day");

  // 5. A session the athlete logged by hand is the one marked, and no second session is made for the activity that covers it.
  const b = await athlete();
  const [logged] = await database<{ id: string }[]>`INSERT INTO public.sessions(user_id, title, performed_at, completed_at, duration_min) VALUES (${b}, 'Ride', '2026-12-01T17:00:00Z', '2026-12-01T18:20:00Z', 80) RETURNING id`;
  await database`INSERT INTO public.cardio_logs(session_id, modality, duration_sec, block_index) VALUES (${logged!.id}, 'bike', 4800, 0)`;
  await activity(b, 9101, "2026-12-01T16:58:00Z", "cycling", 82, 30_000, [126, 149]);
  assert.deepEqual((await pass(b)).status, "matched");
  assert.equal(byTitle(await planned(b), "Easy ride")["completed_session_id"], logged!.id);
  assert.deepEqual((await sessionsOf(b)).map((row) => row["id"]), [logged!.id]);
  say("hand-logged ride: it is the one marked; no second session");

  // 6. A pass that failed at the link is finished by the next with nothing written twice; a session the athlete puts in Trash is not made again.
  const c = await athlete();
  await activity(c, 9201, "2026-12-01T06:00:00Z", "cycling", 70, 25_000, [124, 148]);
  const failedLink = await pass(c, { wrap: (client) => failing(client, "planned_sessions", "update") });
  assert.deepEqual(failedLink, { status: "matched", linked: [], failed: 1 });
  assert.equal(byTitle(await planned(c), "Easy ride")["completed_session_id"], null);
  const orphan = watchSessionIdOf(9201);
  assert.deepEqual((await sessionsOf(c)).map((row) => row["id"]), [orphan]);
  const resumed = await pass(c);
  assert.ok(resumed.status === "matched" && resumed.linked.length === 1);
  assert.equal(byTitle(await planned(c), "Easy ride")["completed_session_id"], orphan);
  assert.equal((await sessionsOf(c)).length, 1);
  assert.equal((await cardioOf(orphan)).length, 1);
  say("failed at the link: finished by the next pass, one session, one cardio log");

  const t = await athlete();
  await activity(t, 9301, "2026-12-01T06:00:00Z", "cycling", 70, 25_000, [124, 148]);
  await pass(t, { wrap: (client) => failing(client, "planned_sessions", "update") });
  await database`UPDATE public.sessions SET deleted_at = now() WHERE id = ${watchSessionIdOf(9301)}`;
  assert.deepEqual(await pass(t), { status: "matched", linked: [], failed: 0 });
  assert.equal(byTitle(await planned(t), "Easy ride")["completed_session_id"], null);
  assert.equal((await sessionsOf(t)).length, 1);
  say("trashed session: not made again, the activity is not matched again, the planned session stays for the athlete");

  // 7. A session left without minutes by a pass that failed at that step has them when the next pass links it.
  const d = await athlete();
  await activity(d, 9401, "2026-12-01T06:00:00Z", "cycling", 70, 25_000, [124, 148]);
  assert.deepEqual(await pass(d, { wrap: (client) => failing(client, "sessions", "update") }), { status: "matched", linked: [], failed: 1 });
  assert.equal((await sessionsOf(d))[0]!["duration_min"], null);
  assert.ok((await pass(d)).status === "matched");
  assert.equal((await sessionsOf(d))[0]!["duration_min"], 70);
  assert.equal(byTitle(await planned(d), "Easy ride")["completed_session_id"], watchSessionIdOf(9401));
  say("failed before the minutes: the next pass links the session and fills the minutes from its cardio");

  // 7b. A pass that failed at the completion is finished by the next: the session and its cardio log are found, and nothing is written twice.
  const f = await athlete();
  await activity(f, 9601, "2026-12-01T06:00:00Z", "cycling", 70, 25_000, [124, 148]);
  assert.deepEqual(await pass(f, { wrap: (client) => failingRpc(client, "complete_training_session_with_transition") }), { status: "matched", linked: [], failed: 1 });
  assert.deepEqual((await sessionsOf(f)).map((row) => [row["id"], row["completed_at"]]), [[watchSessionIdOf(9601), null]]);
  assert.equal((await cardioOf(watchSessionIdOf(9601))).length, 1);
  assert.ok((await pass(f)).status === "matched");
  assert.deepEqual((await sessionsOf(f)).map((row) => [row["id"], row["completed_at"] !== null, row["duration_min"]]), [[watchSessionIdOf(9601), true, 70]]);
  assert.equal((await cardioOf(watchSessionIdOf(9601))).length, 1);
  assert.equal(byTitle(await planned(f), "Easy ride")["completed_session_id"], watchSessionIdOf(9601));
  say("failed at the completion: finished by the next pass, one session, one cardio log");

  // 7c. A planned session the athlete skipped, or marked done another way, is theirs: it is not matched, and a pass that finds it changed while it runs leaves it as it is.
  const s = await athlete();
  await activity(s, 9701, "2026-12-01T06:00:00Z", "cycling", 70, 25_000, [124, 148]);
  await database`UPDATE public.planned_sessions SET skipped_at = now() WHERE user_id = ${s} AND title = 'Easy ride'`;
  assert.deepEqual(await pass(s), { status: "matched", linked: [], failed: 0 });
  assert.equal((await sessionsOf(s)).length, 0);

  const g = await athlete();
  await activity(g, 9801, "2026-12-01T06:00:00Z", "cycling", 70, 25_000, [124, 148]);
  const row = byTitle(await planned(g), "Easy ride");
  const [byHand] = await database<{ id: string }[]>`INSERT INTO public.sessions(user_id, title, performed_at, completed_at, duration_min) VALUES (${g}, 'By hand', '2026-12-01T20:00:00Z', '2026-12-01T21:00:00Z', 50) RETURNING id`;
  const marked = await pass(g, { wrap: (client) => afterAthleteActs(client, "planned_sessions", () => database`UPDATE public.planned_sessions SET completed_session_id = ${byHand!.id} WHERE id = ${row["id"] as string}`) });
  assert.deepEqual(marked, { status: "matched", linked: [], failed: 0 });
  assert.equal(byTitle(await planned(g), "Easy ride")["completed_session_id"], byHand!.id);
  const skippedMeanwhile = await athlete();
  await activity(skippedMeanwhile, 9901, "2026-12-01T06:00:00Z", "cycling", 70, 25_000, [124, 148]);
  const skippedRow = byTitle(await planned(skippedMeanwhile), "Easy ride");
  const left = await pass(skippedMeanwhile, { wrap: (client) => afterAthleteActs(client, "planned_sessions", () => database`UPDATE public.planned_sessions SET skipped_at = now() WHERE id = ${skippedRow["id"] as string}`) });
  assert.deepEqual(left, { status: "matched", linked: [], failed: 0 });
  assert.equal(byTitle(await planned(skippedMeanwhile), "Easy ride")["completed_session_id"], null);
  say("skipped, or marked done another way: left as the athlete has it, before the pass and while it runs");

  // 8. What the session is worth to the plan is the engine's own work for a finished session that is linked, and it reads the heart rate through the cardio log: a hard ride, with the athlete's own maximum, counts for more than the
  // easy ride that was planned, and the work the app runs after the response, which is run again here, leaves it as it is.
  const e = await athlete();
  await database`UPDATE public.profiles SET intake = ${database.json({ hrMax: 190 })} WHERE id = ${e}`;
  const planBefore = byTitle(await planned(e), "Easy ride");
  await activity(e, 9501, "2026-12-01T06:00:00Z", "cycling", 60, 28_000, [168, 183]);
  assert.ok((await pass(e)).status === "matched");
  const planAfter = byTitle(await planned(e), "Easy ride");
  assert.equal((await cardioOf(watchSessionIdOf(9501)))[0]!["avg_hr_bpm"], 168);
  assert.equal((await database`SELECT inferred_kind FROM public.cardio_logs WHERE session_id = ${watchSessionIdOf(9501)}`)[0]!["inferred_kind"], "cardio_vo2");
  assert.ok(Number(planAfter["effective_stress_load"]) > Number(planBefore["effective_stress_load"]), "the hard ride counts for more than the easy ride that was planned");
  await recomputeActualSessionLoad({ supabase: asClient(database, e), sessionId: watchSessionIdOf(9501), requireCompleted: false });
  const planLater = byTitle(await planned(e), "Easy ride");
  assert.deepEqual([planLater["session_modality"], planLater["effective_stress_load"]], [planAfter["session_modality"], planAfter["effective_stress_load"]]);
  say(`load: planned ${planBefore["session_modality"]} / ${planBefore["effective_stress_load"]}, ridden ${planAfter["session_modality"]} / ${planAfter["effective_stress_load"]}, the same after the engine's own recompute`);

  // 8b. Minutes are filled before the link: a pass that cannot fill them does not link, and the next one does.
  const fill = await athlete();
  await activity(fill, 9511, "2026-12-01T06:00:00Z", "cycling", 70, 25_000, [124, 148]);
  assert.deepEqual(await pass(fill, { wrap: (client) => failing(client, "sessions", "update", 2) }), { status: "matched", linked: [], failed: 1 });
  assert.deepEqual(await pass(fill, { wrap: (client) => failing(client, "sessions", "update", 1) }), { status: "matched", linked: [], failed: 1 });
  assert.equal(byTitle(await planned(fill), "Easy ride")["completed_session_id"], null);
  assert.ok((await pass(fill)).status === "matched");
  assert.equal((await sessionsOf(fill))[0]!["duration_min"], 70);
  assert.equal(byTitle(await planned(fill), "Easy ride")["completed_session_id"], watchSessionIdOf(9511));
  say("minutes that could not be filled: not linked, then linked once they are");

  // 8c. What came from Strava is not used: a session of the athlete's from it is not one that a planned session is marked done by.
  const strava = await athlete();
  const [fromStrava] = await database<{ id: string }[]>`INSERT INTO public.sessions(user_id, title, performed_at, completed_at, duration_min, strava_activity_id) VALUES (${strava}, 'Ride', '2026-12-01T17:00:00Z', '2026-12-01T18:20:00Z', 80, 123456789) RETURNING id`;
  await database`INSERT INTO public.cardio_logs(session_id, modality, duration_sec, block_index) VALUES (${fromStrava!.id}, 'bike', 4800, 0)`;
  assert.deepEqual(await pass(strava), { status: "matched", linked: [], failed: 0 });
  assert.equal(byTitle(await planned(strava), "Easy ride")["completed_session_id"], null);
  const stravaLog = await athlete();
  const [withStravaLog] = await database<{ id: string }[]>`INSERT INTO public.sessions(user_id, title, performed_at, completed_at, duration_min) VALUES (${stravaLog}, 'Ride', '2026-12-01T17:00:00Z', '2026-12-01T18:20:00Z', 80) RETURNING id`;
  await database`INSERT INTO public.cardio_logs(session_id, modality, duration_sec, block_index, external_source) VALUES (${withStravaLog!.id}, 'bike', 4800, 0, 'strava')`;
  assert.deepEqual(await pass(stravaLog), { status: "matched", linked: [], failed: 0 });
  assert.equal(byTitle(await planned(stravaLog), "Easy ride")["completed_session_id"], null);
  say("Strava: a session from it, or with a cardio log from it, marks nothing done");

  // 8d. A session that a planned session already holds is not linked to a second one.
  const twice = await athlete();
  await activity(twice, 9521, "2026-12-01T06:00:00Z", "cycling", 70, 25_000, [124, 148]);
  assert.ok((await pass(twice)).status === "matched");
  const second = byTitle(await planned(twice), "Long ride");
  const client = asClient(database, twice);
  const direct = matchWriter(client, twice, workoutWriter(client, twice, { addCardioBlock: async () => ({ error: "not used" }), completeSessionResult: async () => ({ ok: true as const }) }));
  assert.equal(await direct.link(second["id"] as string, watchSessionIdOf(9521)), "taken");
  assert.equal(byTitle(await planned(twice), "Long ride")["completed_session_id"], null);
  say("a session already held by a planned session: not held by a second");

  // 8e. A week accepted part-way through records the days gone by: Monday's logged lift is linked to its row, Wednesday's two Garmin runs are marked done by the pass, the run Runna sets for Friday is held for the watch, and accepting again adds nothing twice.
  const mid = randomUUID();
  await database`INSERT INTO auth.users(id) VALUES (${mid})`;
  await database`INSERT INTO public.profiles(id, timezone) VALUES (${mid}, 'Europe/Helsinki') ON CONFLICT (id) DO UPDATE SET timezone = excluded.timezone`;
  const MID_WEEK = "2026-12-07";
  const MID_TODAY = "2026-12-10";
  const MID_NOW = new Date(`${MID_TODAY}T10:00:00Z`);
  const [benchMovement] = await database<{ id: string }[]>`SELECT id FROM public.movements WHERE user_id IS NULL AND slug = 'bench-press-flat'`;
  const [lifted] = await database<{ id: string }[]>`INSERT INTO public.sessions(user_id, title, performed_at, completed_at, duration_min) VALUES (${mid}, 'Upper body', '2026-12-07T07:00:00Z', '2026-12-07T08:00:00Z', 60) RETURNING id`;
  for (const index of [1, 2, 3]) await database`INSERT INTO public.set_logs(session_id, movement_id, set_index, reps, weight_kg) VALUES (${lifted!.id}, ${benchMovement!.id}, ${index}, 5, 90)`;
  await activity(mid, 9701, "2026-12-09T05:30:00Z", "running", 25, 4_300, [140, 160]);
  await activity(mid, 9702, "2026-12-09T15:00:00Z", "running", 43, 7_400, [146, 168]);
  const MID_LAYOUT: WeekLayout = {
    weekStart: MID_WEEK, reasons: [],
    days: { ...empty, Thu: [session("strength", "Upper", 45, BENCH)], Fri: [{ modality: "run", title: "Runna run", minutes: 50, intensity: "easy", held: true }] },
  };
  const midClient = asClient(database, mid);
  const midWritten = await weekWriter(midClient, mid).write({ proposalId: randomUUID(), layout: MID_LAYOUT, today: MID_TODAY, rules: [], now: MID_NOW });
  assert.ok(midWritten.status === "written");
  assert.deepEqual(midWritten.added!.map((entry) => [entry.date, entry.title]), [["2026-12-10", "Upper"], ["2026-12-11", "Runna run"], ["2026-12-07", "Upper body"], ["2026-12-09", "Running"], ["2026-12-09", "Running"]]);
  const midRows = await planned(mid);
  assert.deepEqual(midRows.map((row) => row["title"]), ["Upper body", "Running", "Running", "Upper", "Runna run"]);
  assert.equal(byTitle(midRows, "Upper body")["completed_session_id"], lifted!.id, "Monday's logged lift is the session its row is done by");
  assert.equal(byTitle(midRows, "Upper body")["session_modality"], "pure_strength");
  assert.equal(midRows.filter((row) => row["completed_session_id"] !== null).length, 1);
  const runnaItems = (byTitle(midRows, "Runna run")["prescription"] as { items: { meta: { modality: string } }[]; meta: { coachSession: Row } });
  assert.equal(runnaItems.items.length, 1);
  assert.equal(runnaItems.items[0]!.meta.modality, "run");
  assert.equal(runnaItems.meta.coachSession["setElsewhere"], true);

  const midPass = await pass(mid, { today: MID_TODAY });
  assert.ok(midPass.status === "matched");
  assert.equal(midPass.linked.length, 2);
  const midAfter = await planned(mid);
  assert.deepEqual(midAfter.filter((row) => row["title"] === "Running").map((row) => row["completed_session_id"]).sort(), [watchSessionIdOf(9701), watchSessionIdOf(9702)].sort());
  assert.equal(byTitle(midAfter, "Runna run")["completed_session_id"], null, "the run set for a day to come waits");
  assert.equal(byTitle(midAfter, "Upper")["completed_session_id"], null);
  say("accepted mid-week: Monday's lift linked, two Wednesday runs marked done by the pass, Runna's Friday run held for the watch");

  const midAgain = await weekWriter(midClient, mid).write({ proposalId: randomUUID(), layout: MID_LAYOUT, today: MID_TODAY, rules: [], now: MID_NOW });
  assert.ok(midAgain.status === "written");
  const midRewritten = await planned(mid);
  assert.deepEqual(midRewritten.map((row) => row["title"]), ["Upper body", "Running", "Running", "Upper", "Runna run"]);
  assert.deepEqual(midRewritten.filter((row) => row["completed_session_id"] !== null).map((row) => row["title"]), ["Upper body", "Running", "Running"]);
  assert.deepEqual(await pass(mid, { today: MID_TODAY }), { status: "none" });
  assert.equal((await sessionsOf(mid)).length, 3);
  say("accepted again: each day recorded once, nothing marked twice, no second session");

  // 9. Row-level security: another athlete reads and writes none of it, and a pass of theirs touches nothing of A's.
  const theirs = asClient(database, b);
  const reads: [string, string, string][] = [["sessions", "user_id", a], ["planned_sessions", "user_id", a], ["garmin_activities", "user_id", a], ["cardio_logs", "session_id", rideId]];
  for (const [table, column, value] of reads) {
    const read = (await theirs.from(table).select("id").eq(column, value)) as unknown as { data: Row[] | null; error: unknown };
    assert.equal(read.error, null, `${table} is read without error`);
    assert.deepEqual(read.data, [], `${table} of another athlete is not readable`);
  }
  const mine = ((await asClient(database, a).from("cardio_logs").select("id").eq("session_id", rideId)) as unknown as { data: Row[] }).data;
  assert.equal(mine.length, 1, "the same read as the athlete who owns it finds the row");
  const hijack = (await theirs.from("planned_sessions").update({ completed_session_id: null }).eq("id", byTitle(after, "Easy ride")["id"] as string).select("id")) as unknown as { data: Row[] | null; error: unknown };
  assert.equal(hijack.error, null);
  assert.deepEqual(hijack.data, [], "another athlete cannot change a planned session of A's");
  assert.equal(byTitle(await planned(a), "Easy ride")["completed_session_id"], rideId);
  say("isolation: nothing of A's is readable or writable by B");

  say("PASS");
} finally {
  await database.end();
}
