import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { asClient, freshCoachRehearsal } from "./coach-rehearsal-support";
import { handleJournal, journalStore, JournalConflict, snapshot } from "../../../apps/web/src/lib/coach/head-coach-journal";
import { liveConsult, liveRecord } from "../../../apps/web/src/lib/coach/head-coach-live";
import { readHeadCoachRecord } from "../../../apps/web/src/lib/coach/head-coach-record";
import { coachStore } from "../../../apps/web/src/lib/coach/coach-store";
import { replyStore } from "../../../apps/web/src/lib/coach/reply-store";
import { context } from "../../../apps/coach/src/head-coach";
import type { Command, Live } from "../../../apps/coach/src/live";
import { days, planningState, reviewReady } from "../../../apps/coach/src/training";

/** Requires a disposable local cluster. No real account, credentials, API calls or existing databases. */
export async function rehearseHeadCoach(url: string, directory: string) {
  const { database: sql, close } = await freshCoachRehearsal(url, directory);
  const owner = randomUUID(), other = randomUUID();
  const intake = {
    availability: { provenance: "reported", maxWeeklyMinutes: 240 },
    restrictions: { provenance: "reported", none: true, reportedOn: "2027-01-01" },
    goals: { events: [{ provenance: "reported", name: "Spring run", date: "2027-04-01", kind: "run", priority: "B" }] },
  };
  const up = readFileSync(new URL("../drizzle/0181_head_coach_journals.sql", import.meta.url), "utf8");
  const down = readFileSync(new URL("../rollbacks/0181_head_coach_journals.down.sql", import.meta.url), "utf8");
  try {
    await sql`INSERT INTO auth.users(id) VALUES (${owner}), (${other})`;
    await sql`INSERT INTO public.profiles(id,timezone) VALUES (${owner},'UTC') ON CONFLICT (id) DO UPDATE SET timezone='UTC'`;
    await sql`INSERT INTO public.coach_state(user_id,intake,shared) VALUES (${owner},${JSON.stringify(intake)}::text::jsonb,true), (${other},'{}',false)`;
    await sql`INSERT INTO public.priority_events(user_id,name,event_date,modality,priority,target_performance)
      VALUES (${owner},'Spring run','2027-04-01','run','B','{"targetDistanceKm":10,"paceSecPerKm":300}'::jsonb)`;
    const admin = () => asClient(sql, null, { service: true });
    const device = () => journalStore(asClient(sql, owner), admin, owner);
    const load = async (date: string) => {
      const own = asClient(sql, owner);
      const state = await coachStore(own, owner).state();
      assert(state?.shared);
      const { athlete } = await readHeadCoachRecord(own, owner, state.intake, new Date(`${date}T21:00:00Z`));
      return liveRecord(athlete, owner, true);
    };
    let record = await load("2027-01-03");
    assert.equal(record.athlete.goals.length, 1);
    assert.equal(record.athlete.goals[0]?.statedPriority, "B");
    assert.deepEqual(record.athlete.goals[0]?.eventRecord, { priority: "B", targetDistanceKm: 10, paceSecPerKm: 300 });
    const reopen = async () => snapshot(record, await device().read(), Date.now());
    let requests = 0;
    async function submit(view: Live, command: Command, response?: unknown) {
      const deadline = Date.now() + 10000;
      return handleJournal(device(), record, { version: view.version, revision: view.revision, command }, async (state, action) => {
        const own = asClient(sql, owner);
        const result = await liveConsult({
          record, identity: [], intake, deadline,
          store: coachStore(own, owner), replies: replyStore(own, admin(), owner),
          env: { HEAD_COACH_AZURE_ENABLED: "1", COACH_MONTHLY_CAP_USD: "1", COACH_AZURE_API_KEY: "mock",
            COACH_AZURE_BASE_URL: "https://hta-coach-eu.openai.azure.com/openai/v1" },
          send: async req => {
            requests++;
            assert(response, "Unplanned provider call");
            assert(!req.body.includes(owner));
            assert(!JSON.parse(req.body).input.includes('"refs"'));
            return { status: 200, headers: {}, text: JSON.stringify({ status: "completed",
              usage: { input_tokens: 1000, output_tokens: 500 },
              output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(response) }] }] }) };
          },
        }, { revision: view.revision, state, action: action.action, question: action.question, mode: action.mode, available: action.available });
        assert(result.reply);
        return result.reply;
      }, deadline);
    }
    const first = await reopen();
    const init = await submit(first, { kind: "sync" });
    await assert.rejects(submit(first, { kind: "sync" }), JournalConflict);
    assert.equal(await journalStore(asClient(sql, other), admin, owner).read(), null);
    const signedOut = await asClient(sql, null).from("head_coach_journals").select("*");
    assert(signedOut.error || !signedOut.data?.length);
    assert((await asClient(sql, owner).from("head_coach_journals").update({ definition: {} }).eq("user_id", owner)).error);
    await assert.rejects(sql.unsafe(down), /Preserve and clear/);
    const plan = { kind: "consult", action: "plan", question: "Plan my season", available: [...days], mode: "manual" } as const;
    const draft = await submit(init, { ...plan, available: [...days] }, { message: {
      basedOn: [], why: "There is no comparable effort.", tradeoff: "Establish a baseline before adding intensity.",
    }, followUp: null, proposal: {
      milestones: [{ through: "2027-04-01", focus: "Run", rationale: "Race", outlook: {
        sports: [{ sport: "run", sessions: 2, minutes: 70, longestMinutes: 40, intensity: "Easy" }],
        checkpoint: "Repeat if effort rises", paused: [], restReason: null, bridge: null,
      } }],
      intent: ["run"], paused: [], restReason: null,
      progression: "Establish a baseline", reassess: "Compare effort",
      week: { Mon: [{ sport: "run", minutes: 40, purpose: "Easy", steps: ["Run easily"], stepMinutes: null }], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [] },
    } });
    assert(!draft.state.accepted && draft.state.pending?.sessions[0]?.id);
    const deviceB = await reopen();
    assert.deepEqual(deviceB, draft);
    const accepted = await submit(deviceB, { kind: "decide", accept: true });
    await assert.rejects(submit(draft, { kind: "decide", accept: false }), JournalConflict);
    await sql`INSERT INTO public.garmin_activities(user_id,garmin_activity_id,started_at,sport,duration_s,distance_m,summary)
      VALUES (${owner},42,'2027-01-04T10:00:00Z','running',1500,4000,'{"movingDuration":1410,"elevationGain":32,"averageHR":155,
        "laps":[{"splitType":"INTERVAL_ACTIVE","noOfSplits":4,"duration":720,"averageHR":165},{"splitType":"INTERVAL_REST","duration":240}]}'::jsonb)`;
    record = await load("2027-01-04");
    const observed = await reopen();
    assert.deepEqual(observed.athlete.history[0]?.watch?.intervals, { repeats: 4, workSeconds: 720, recoverySeconds: 240 });
    // An unlinked log is information: it is saved without a review, a replacement or a provider call.
    const synced = await submit(observed, { kind: "sync" });
    assert.equal(synced.sync, false);
    assert.equal(synced.state.reviewDue, undefined);
    assert.equal(reviewReady(synced.state, synced.athlete), false);
    assert.deepEqual(synced.state.accepted, accepted.state.accepted);
    assert.equal(synced.state.pending, null);
    assert.equal(synced.state.links.length, 0);
    await assert.rejects(submit(synced, { kind: "consult", action: "adjust", mode: "automatic", question: "Review results",
      available: [...days] }), JournalConflict);
    assert.equal(requests, 1);
    const ref = synced.athlete.history[0]!.refs![0]!;
    const sessionId = accepted.state.accepted!.sessions[0]!.id!;
    const skipped = await submit(synced, { kind: "skip", sessionId, reason: "Changed plans" });
    assert.deepEqual((await reopen()).state.skips, [{ sessionId, reason: "Changed plans" }]);
    assert.equal(skipped.state.results.length, 0);
    assert.equal(requests, 1);
    await assert.rejects(submit(synced, { kind: "match", sessionId, ref }), JournalConflict);
    const undone = await submit(skipped, { kind: "skip", sessionId, reason: null });
    const matched = await submit(undone, { kind: "match", sessionId, ref });
    const note = { kind: "feedback", sessionId, feedback: "Stopped to catch the train" } as const;
    const noted = await submit(matched, note);
    assert.equal((await reopen()).state.links[0]?.feedback, note.feedback);
    assert.equal(noted.state.reviewDue, true);
    assert(reviewReady(noted.state, noted.athlete));
    await assert.rejects(submit(matched, { ...note, feedback: null }), JournalConflict);
    const prompt: Command = { kind: "consult", action: "adjust", mode: "automatic", question: "Review results", available: [...days] };
    const pair = await Promise.allSettled([0, 1].map(() => submit(noted, prompt, {
      seasonReview: { decision: "uncertain", comparison: "25 of 40 minutes.", path: "Check perceived effort." },
      decision: "ask", followUp: "How did it feel?", proposal: null, message: "You stopped early.",
    })));
    assert.equal(pair.filter(p => p.status === "fulfilled").length, 1);
    assert.equal(requests, 2);
    const asked = await reopen();
    assert.equal(asked.state.question?.text, "How did it feel?");
    const answered = await submit(asked, { ...prompt, question: "Easy, but I ran out of time", mode: "answer" },
      { decision: "keep", followUp: null, proposal: null, message: "Keep the plan.",
        seasonReview: { decision: "retain", comparison: "Easy effort, interrupted.", path: "Retry the planned duration." } });
    assert.deepEqual((await reopen()).state, answered.state);
    assert.equal(answered.state.answers.length, 1);
    assert.equal(answered.state.accepted?.sessions[0]?.minutes, 40);
    const review = context(record.athlete, planningState(answered.state, "next")).previousWeek!;
    assert.equal(review.sessions[0]?.actualMinutes, 25);
    assert.deepEqual(review.sessions[0]?.watch, { recordedSeconds: 1500, movingSeconds: 1410, ascentM: 32,
      intervals: { repeats: 4, workSeconds: 720, recoverySeconds: 240 } });
    assert.equal(review.sessions[0]?.feedback, note.feedback);
    assert.equal(review.recordedMinutes, 25);
    assert.equal(requests, 3);
    const circuit = randomUUID();
    await sql`INSERT INTO public.sessions(id,user_id,performed_at,completed_at,duration_min,prescription)
      VALUES (${circuit},${owner},'2027-01-05T09:00:00Z','2027-01-05T09:30:00Z',30,
        '{"items":[],"meta":{"hyroxQuickFormat":"circuit"}}'::jsonb)`;
    await sql`INSERT INTO public.cardio_logs(session_id,block_index,modality,duration_sec)
      VALUES (${circuit},0,'other_cardio',1800)`;
    const afterCircuit = await load("2027-01-05");
    assert.deepEqual(afterCircuit.athlete.history.map(s => [s.sport, s.minutes]), [["run", 25], ["hyrox", 30]]);
    assert.equal(afterCircuit.athlete.history[1]?.sets, undefined);
    const lift = randomUUID();
    const [squat] = await sql`SELECT id FROM public.movements WHERE user_id IS NULL AND slug='back-squat-high-bar'`;
    assert(squat);
    await sql`INSERT INTO public.sessions(id,user_id,performed_at) VALUES (${lift},${owner},'2027-01-06T09:00:00Z')`;
    const own = asClient(sql, owner);
    const inserted = await own.rpc("insert_set_logs_with_bw_progress", {
      p_set_logs: [6, 8].map(rpe => ({ session_id: lift, movement_id: squat.id, client_log_id: randomUUID(),
        set_kind: "main", reps: 5, weight_kg: 80, rpe })),
    });
    assert.equal(inserted.error, null);
    await sql`UPDATE public.set_logs SET created_at = CASE WHEN rpe=6 THEN '2027-01-06T09:12:00Z'::timestamptz
      ELSE '2027-01-06T09:32:00Z'::timestamptz END WHERE session_id=${lift}`;
    const finished = await own.rpc("complete_training_session_with_transition", {
      p_session_id: lift, p_notes: null, p_completion_entry_id: randomUUID(),
    });
    assert.equal(finished.error, null);
    const [result] = await sql`SELECT completed_at FROM public.sessions WHERE id=${lift}`;
    const through = new Date(Math.max(Date.parse("2027-01-06"), Date.parse(String(result!.completed_at)) + 86400000));
    const rated = (await load(through.toISOString().slice(0, 10))).athlete.history.find(s => s.sport === "strength");
    assert.equal(rated?.unverifiedLogRpe, 7);
    assert.equal(rated.minutes, 20);
    assert.equal(rated.mayBeSetSpan, true);
    assert.equal(rated.effort, undefined);
    assert.deepEqual(rated.sets?.map(s => s.rpe), [6, 8]);
    assert.equal((await sql`SELECT count(*)::int AS n FROM public.planned_sessions WHERE user_id=${owner}`)[0]!.n, 0);
    assert.equal((await sql`SELECT roadmap FROM public.coach_state WHERE user_id=${owner}`)[0]!.roadmap, null);
    await sql`DELETE FROM public.coach_state WHERE user_id=${owner}`;
    assert.equal((await sql`SELECT count(*)::int AS n FROM public.head_coach_journals`)[0]!.n, 0);
    await sql.unsafe(down);
    assert.equal((await sql`SELECT to_regclass('public.head_coach_journals') AS name`)[0]!.name, null);
    await sql.unsafe(up);
    assert.equal(await device().read(), null);
    console.log("Head Coach: account isolation, cross-device readback, stale decisions, matched result, review race, answer, unchanged calendar, rollback and reapply passed.");
  } finally { await close(); }
}
