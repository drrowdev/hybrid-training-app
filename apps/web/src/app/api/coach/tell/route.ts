import { headSelected, legacyRoute } from "@/lib/coach/planner-gate";
import { NextResponse } from "next/server";
import { coachStore } from "@/lib/coach/coach-store";
import { coachLabels } from "@/lib/coach/labels";
import { replyStore } from "@/lib/coach/reply-store";
import { tellRequest } from "@/lib/coach/reply-request";
import { ownerIdFromEnv } from "@/lib/coach/owner-session";
import { reviewJobs, reviewStatus } from "@/lib/coach/review-jobs";
import { sendReview } from "@/lib/coach/review-queue";
import { buildPersonalExport } from "@/lib/export/personal-export";
import { createAdmin, createClient, getAuthUser } from "@/lib/supabase/server";

/** A season or block assessment follows the initial chat interpretation. */
export const maxDuration = 300;

export async function GET() {
  const { data: { user } } = await getAuthUser();
  if (!user) return NextResponse.json({ kind: "signed_out" }, { status: 401 });
  const review = await headSelected(user.id) ? null : await reviewStatus(await createClient(), user.id);
  return NextResponse.json({ active: review?.active ?? false, checking: !!review?.checking }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * POST /api/coach/tell
 *
 * Reads what the signed-in athlete wrote to the coach into changes, and keeps what they come to for the page to show. It changes nothing in their plan. The browser is told what happened and which
 * proposal was made, never what was written or what was read of it. The athlete's own client reads their export and keeps the conversation, so that row-level security scopes both; the state is
 * the server's to read and, when a change is applied, to write.
 */
export async function POST(request: Request) {
  const deadline = Date.now() + (maxDuration - 10) * 1000;
  const { data: { user } } = await getAuthUser();
  if (!user) return NextResponse.json({ kind: "signed_out" }, { status: 401 });
  return legacyRoute(user.id, async selection => {
    const own = await createClient();
    const admin = createAdmin();
    const body = await request.json().catch(() => null);
    const jobs = user.id === ownerIdFromEnv(process.env) ? reviewJobs(admin, user.id, sendReview, selection) : null;
    if (body?.resumeReviewId !== undefined) {
      if (!jobs || typeof body.resumeReviewId !== "string") return NextResponse.json({ kind: "invalid" }, { status: 400 });
      const result = await jobs.resume(body.resumeReviewId);
      return NextResponse.json(result.body, { status: result.status });
    }
    const { data: profile } = await own.from("profiles").select("timezone, time_format, date_format").eq("id", user.id).maybeSingle();
    const result = await tellRequest({
      deadline,
      store: coachStore(admin, user.id),
      replies: replyStore(own, admin, user.id, process.env.SUPABASE_SERVICE_ROLE_KEY),
      readExport: async () => {
        const built = await buildPersonalExport(own, user);
        return built.ok ? { ok: true, payload: built.payload } : { ok: false };
      },
      env: process.env,
      day: coachLabels(profile ?? null).day,
      enqueueReview: jobs?.start,
    }, body);
    return NextResponse.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
  });
}
