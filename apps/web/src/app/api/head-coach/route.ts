import { NextResponse } from "next/server";
import { ZodError } from "zod/v4";
import { coachStore } from "@/lib/coach/coach-store";
import { forecastConfigured, headCoachConfig, liveConsult, liveRecord } from "@/lib/coach/head-coach-live";
import { CoachingDisabled, handleJournal, journalStore, JournalConflict, prospectiveWeek, snapshot } from "@/lib/coach/head-coach-journal";
import { readHeadCoachRecord } from "@/lib/coach/head-coach-record";
import { TrialLimit } from "@/lib/coach/head-coach-trial";
import { ownerIdFromEnv } from "@/lib/coach/owner-session";
import { CoachProviderError } from "@/lib/coach/provider";
import { replyStore } from "@/lib/coach/reply-store";
import { createAdmin, createClient, getAuthUser } from "@/lib/supabase/server";
import { browserSnapshot } from "../../../../../coach/src/live";
import { PlanningBlocked } from "../../../../../coach/src/training";

export const maxDuration = 300;
const json = (body: unknown, status = 200) => NextResponse.json(body, {
  status, headers: { "Cache-Control": "private, no-store" },
});

async function handle(req?: Request) {
  if (process.env.HEAD_COACH_ENABLED !== "1") return json({ error: "Head Coach is unavailable." }, 404);
  if (req && (req.headers.get("origin") !== new URL(req.url).origin ||
    req.headers.get("content-type") !== "application/json")) return json({ error: "Invalid request." }, 403);
  const deadline = Date.now() + 285_000;
  try {
    const { data: { user } } = await getAuthUser();
    if (!user) return json({ error: "Sign in again to load training." }, 401);
    if (user.id !== ownerIdFromEnv(process.env)) return json({ error: "Head Coach is unavailable." }, 403);
    const own = await createClient();
    const store = coachStore(own, user.id);
    const state = await store.state();
    if (!state?.shared) return json({ error: "Enable Coach sharing before using Head Coach." }, 403);
    const { athlete, identity } = await readHeadCoachRecord(own, user.id, state.intake, new Date());
    const record = liveRecord(athlete, user.id, !!headCoachConfig(process.env));
    const storage = journalStore(own, createAdmin, user.id);
    if (!req) {
      const current = snapshot(record, await storage.read(), Date.now());
      const response = json(browserSnapshot(current));
      const target = prospectiveWeek(current);
      if (target && !target.blocker && forecastConfigured(process.env))
        response.headers.set("X-Head-Coach-Forecast", target.binding === process.env.HEAD_COACH_TRIAL_BINDING ? "bound" : "unbound");
      return response;
    }
    const body = await req.text();
    if (body.length > 2_000_000) return json({ error: "The training journal is too large." }, 413);
    let usage: string | undefined;
    const next = await handleJournal(storage, record, JSON.parse(body), async (journal, command, trial) => {
      const result = await liveConsult({
        record, intake: state.intake, identity: [...identity, user.id, user.email ?? ""], store, env: process.env, deadline, trial,
        replies: { keepCost: amount => replyStore(own, createAdmin(), user.id).keepCost(amount) },
      }, { revision: record.revision, state: journal, action: command.action, question: command.question,
        available: command.available, mode: command.mode });
      if ("disabled" in result) throw new CoachingDisabled();
      if ("stale" in result) throw new JournalConflict();
      if (result.trial) usage = JSON.stringify(result.trial);
      return result.reply;
    }, deadline, headCoachConfig(process.env, true) ? process.env.HEAD_COACH_TRIAL_BINDING : undefined);
    const response = json(next.forecast ?? browserSnapshot(next));
    if (usage) response.headers.set("X-Head-Coach-Trial", usage);
    return response;
  } catch (error) {
    if (error instanceof JournalConflict) return json({ error: "Training changed. Refresh before trying again." }, 409);
    if (error instanceof CoachingDisabled) return json({ error: "Coaching is off." }, 503);
    if (error instanceof PlanningBlocked) return json({ error: error.message }, 422);
    if (error instanceof TrialLimit) return json({ error: "Couldn’t verify the proposal would stay within the trial budget." }, 429);
    if (error instanceof ZodError || error instanceof SyntaxError) return json({ error: "The record or response was incomplete. Try again." }, 422);
    if (error instanceof CoachProviderError && error.code === "over_budget")
      return json({ error: "This request would exceed the Coach monthly budget." }, 429);
    console.error(JSON.stringify({ event: "head_coach_request_failed", kind: error instanceof CoachProviderError ? error.code : "unavailable" }));
    return json({ error: "Couldn’t complete the Coach request. Try again." }, 503);
  }
}

export function GET() { return handle(); }
export function POST(req: Request) { return handle(req); }
