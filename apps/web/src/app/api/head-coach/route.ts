import { NextResponse } from "next/server";
import { ZodError } from "zod/v4";
import { coachStore } from "@/lib/coach/coach-store";
import { headCoachConfig, liveConsult, liveRecord } from "@/lib/coach/head-coach-live";
import { CoachingDisabled, handleJournal, journalStore, JournalConflict, plannerOf, snapshot } from "@/lib/coach/head-coach-journal";
import { readHeadCoachRecord } from "@/lib/coach/head-coach-record";
import { ownerIdFromEnv } from "@/lib/coach/owner-session";
import { CoachProviderError } from "@/lib/coach/provider";
import { replyStore } from "@/lib/coach/reply-store";
import { createAdmin, createClient, getAuthUser } from "@/lib/supabase/server";
import { browserSnapshot, liveRequest, type Live } from "../../../../../coach/src/live";
import { WorkoutChangeRejected } from "../../../../../coach/src/proposal-edit";
import { PlanningBlocked } from "../../../../../coach/src/training";

export const maxDuration = 300;
const json = (body: unknown, status = 200) => NextResponse.json(body, {
  status, headers: { "Cache-Control": "private, no-store" },
});

async function handle(request: Request, write: boolean) {
  if (process.env.HEAD_COACH_ENABLED !== "1") return json({ error: "Head Coach is unavailable." }, 404);
  const url = new URL(request.url);
  if (url.search) return json({ error: "Invalid request." }, 422);
  if (write && (request.headers.get("origin") !== url.origin ||
    request.headers.get("content-type") !== "application/json")) return json({ error: "Invalid request." }, 403);
  const deadline = Date.now() + 285_000;
  try {
    const { data: { user } } = await getAuthUser();
    if (!user) return json({ error: "Sign in again to load training." }, 401);
    if (user.id !== ownerIdFromEnv(process.env)) return json({ error: "Head Coach is unavailable." }, 403);
    const own = await createClient();
    const store = coachStore(own, user.id);
    const state = await store.state();
    if (!state?.shared) return json({ error: "Enable Coach sharing before using Head Coach." }, 403);
    const storage = journalStore(own, createAdmin, user.id);
    const saved = await storage.read();
    if (plannerOf(saved) !== "head") return json({ error: "Choose Head Coach in Settings." }, 409);
    const body = write ? await request.text() : "";
    if (body.length > 2_000_000) return json({ error: "The training journal is too large." }, 413);
    const input = write ? liveRequest.parse(JSON.parse(body)) : null;
    const command = input?.command;
    if (command?.kind === "trial" || command?.kind === "forecast" ||
      (command?.kind === "consult" && command.mode === "automatic" && !command.requestedReview)) throw new CoachingDisabled();
    if (input && input.version !== saved?.version) throw new JournalConflict();
    const capture = await readHeadCoachRecord(own, user.id, state.intake, new Date());
    const { athlete, identity } = capture;
    const version6 = request.headers.get("X-Head-Coach") === "6";
    const version5 = version6 || request.headers.get("X-Head-Coach") === "5";
    const version4 = version5 || request.headers.get("X-Head-Coach") === "4";
    const ids = (rows: typeof capture.source.tables.sessions) => rows.flatMap(s => typeof s.id === "string" ? [s.id] : []);
    // Open logs guard every request's commands, whatever the tab's version; only version 4 tabs are sent them.
    const record = { ...liveRecord(athlete, user.id, !!headCoachConfig(process.env)),
      activeWorkouts: ids(capture.source.tables.sessions.filter(s => s.completed_at == null && s.deleted_at == null)),
      ...(version4 && { startedWorkouts: ids(capture.source.tables.sessions) }) };
    const version3 = version4 || request.headers.get("X-Head-Coach") === "3";
    const version2 = version3 || request.headers.get("X-Head-Coach") === "2";
    const view = (live: Live) => json(browserSnapshot({ ...live, profileDetails: capture.profileDetails,
      nativeSwims: capture.nativeSwims,
      // The browser's record is a row shorter for each pair a confirmation joined.
      liftTargets: live.athlete.history.length === athlete.history.length ? capture.liftTargets : capture.liftTargets.map(t => ({ ...t,
        workout: live.athlete.history.findIndex(row => row.sets === athlete.history[t.workout]!.sets) })),
    }, version2, version3, version4, version5, version6));
    if (!input) return view(snapshot(record, saved, Date.now()));
    if (input.command.kind === "consult" && input.command.workout && !version4) throw new JournalConflict();
    const next = await handleJournal(storage, record, input, async (journal, intent) => {
      const result = await liveConsult({
        record, intake: state.intake, profile: capture.planningProfile, preferences: capture.modelPreferences,
        reportedCompetitions: capture.reportedCompetitions,
        identity: [...identity, user.id, user.email ?? ""], store, env: process.env, deadline,
        replies: { keepCost: (amount, purpose) => replyStore(own, createAdmin(), user.id).keepCost(amount, purpose) },
      }, { revision: record.revision, state: journal, action: intent.action, question: intent.question,
        available: intent.available, mode: intent.mode, requestedWorkout: intent.requestedWorkout, suggestActions: intent.suggestActions,
        suggestGoal: version2 ? intent.suggestGoal : undefined, fromDiscussion: intent.fromDiscussion, daysEdited: intent.daysEdited });
      if ("disabled" in result) throw new CoachingDisabled();
      if ("stale" in result) throw new JournalConflict();
      return result.reply;
    }, deadline);
    return view(next);
  } catch (error) {
    if (error instanceof JournalConflict) return json({ error: "Training changed. Refresh before trying again." }, 409);
    if (error instanceof CoachingDisabled) return json({ error: "Coaching is off." }, 503);
    if (error instanceof WorkoutChangeRejected) return json({ error: error.message, code: "workout_rejected" }, 422);
    if (error instanceof PlanningBlocked) return json({ error: error.message }, 422);
    if (error instanceof ZodError || error instanceof SyntaxError) return json({ error: "The record or response was incomplete. Try again." }, 422);
    if (error instanceof CoachProviderError && error.code === "over_budget")
      return json({ error: "This request would exceed the Coach monthly budget." }, 429);
    console.error(JSON.stringify({ event: "head_coach_request_failed", kind: error instanceof CoachProviderError ? error.code : "unavailable" }));
    return json({ error: "Couldn’t complete the Coach request. Try again." }, 503);
  }
}

export function GET(req: Request) { return handle(req, false); }
export function POST(req: Request) { return handle(req, true); }
