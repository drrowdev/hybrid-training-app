import { NextResponse } from "next/server";
import { ZodError } from "zod/v4";
import { GoalSaveUnconfirmed, GoalSharingRequired, headCoachGoals } from "@/lib/coach/head-coach-goal-service";
import { goalRequest } from "@/lib/coach/head-coach-goals";
import { JournalConflict } from "@/lib/coach/head-coach-journal";
import { ownerIdFromEnv } from "@/lib/coach/owner-session";
import { TellError } from "@/lib/coach/tell";
import { createAdmin, createClient, getAuthUser } from "@/lib/supabase/server";

export const maxDuration = 60;
const json = (body: unknown, status = 200) => NextResponse.json(body, {
  status, headers: { "Cache-Control": "private, no-store" },
});

async function handle(request: Request, write: boolean) {
  if (process.env.HEAD_COACH_ENABLED !== "1") return json({ error: "Head Coach is unavailable." }, 404);
  const url = new URL(request.url);
  if (url.search) return json({ error: "Invalid request." }, 422);
  if (write && (request.headers.get("origin") !== url.origin ||
    request.headers.get("content-type") !== "application/json")) return json({ error: "Invalid request." }, 403);
  try {
    const { data: { user } } = await getAuthUser();
    if (!user) return json({ error: "Sign in again to load training." }, 401);
    if (user.id !== ownerIdFromEnv(process.env)) return json({ error: "Head Coach is unavailable." }, 403);
    const body = write ? await request.text() : "";
    if (body.length > 262144) return json({ error: "The goal is too large." }, 413);
    const input = write ? goalRequest.parse(JSON.parse(body)) : undefined;
    return json(await headCoachGoals(await createClient(), createAdmin, user.id, new Date(), input));
  } catch (error) {
    if (error instanceof GoalSharingRequired) return json({ error: "Enable Coach sharing before using Head Coach." }, 403);
    if (error instanceof JournalConflict) return json({ error: "Training changed. Refresh before trying again." }, 409);
    if (error instanceof TellError) return json({ error: error.message }, 422);
    if (error instanceof ZodError || error instanceof SyntaxError) return json({ error: "Check the goal details and try again." }, 422);
    console.error(JSON.stringify({ event: error instanceof GoalSaveUnconfirmed ? "head_coach_goals_saved_refresh_failed" : "head_coach_goals_failed" }));
    return json({ error: write ? "Refresh your goals to check whether the change was saved." : "Couldn’t load goals. Try again." }, 503);
  }
}

export function GET(req: Request) { return handle(req, false); }
export function POST(req: Request) { return handle(req, true); }
