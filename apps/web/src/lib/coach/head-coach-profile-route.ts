import { NextResponse } from "next/server";
import { ZodError } from "zod/v4";
import { ProfileSaveUnconfirmed, ProfileSharingRequired, headCoachProfile } from "@/lib/coach/head-coach-profile-service";
import { goalRequest } from "@/lib/coach/head-coach-goals";
import { limitRequest } from "@/lib/coach/head-coach-limits";
import { JournalConflict } from "@/lib/coach/head-coach-journal";
import { ownerIdFromEnv } from "@/lib/coach/owner-session";
import { TellError } from "@/lib/coach/tell";
import { createAdmin, createClient, getAuthUser } from "@/lib/supabase/server";

const json = (body: unknown, status = 200) => NextResponse.json(body, {
  status, headers: { "Cache-Control": "private, no-store" },
});

export async function handleProfile(request: Request, write: boolean, section: "goals" | "limits") {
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
    if (body.length > 262144) return json({ error: "The change is too large." }, 413);
    const input = section === "goals" ? { section, input: write ? goalRequest.parse(JSON.parse(body)) : undefined } as const
      : { section, input: write ? limitRequest.parse(JSON.parse(body)) : undefined,
        bookingTimes: request.headers.get("X-Head-Coach") === "3" } as const;
    return json(await headCoachProfile(await createClient(), createAdmin, user.id, new Date(), input));
  } catch (error) {
    if (error instanceof ProfileSharingRequired) return json({ error: "Enable Coach sharing before using Head Coach." }, 403);
    if (error instanceof JournalConflict) return json({ error: "Training changed. Refresh before trying again." }, 409);
    if (error instanceof TellError) return json({ error: error.message }, 422);
    if (error instanceof ZodError || error instanceof SyntaxError) return json({ error: `Check your ${section} and try again.` }, 422);
    console.error(JSON.stringify({ event: `head_coach_${section}_${error instanceof ProfileSaveUnconfirmed ? "saved_refresh_failed" : "failed"}` }));
    return json({ error: write ? `Refresh your ${section} to check whether the change was saved.` : `Couldn’t load ${section}. Try again.` }, 503);
  }
}
