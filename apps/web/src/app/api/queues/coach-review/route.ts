import { handleCallback } from "@vercel/queue";
import { legacyWork } from "@/lib/coach/planner-gate";
import { coachStore } from "@/lib/coach/coach-store";
import { coachLabels } from "@/lib/coach/labels";
import { openOwnerSession, ownerIdFromEnv } from "@/lib/coach/owner-session";
import { ownerSessionClient } from "@/lib/coach/owner-session-client";
import { tellRequest } from "@/lib/coach/reply-request";
import { replyStore } from "@/lib/coach/reply-store";
import { reviewJobs } from "@/lib/coach/review-jobs";
import { sendReview } from "@/lib/coach/review-queue";
import { buildPersonalExport } from "@/lib/export/personal-export";
import { createAdmin } from "@/lib/supabase/server";
import { z } from "zod";

export const maxDuration = 300;

const consume = handleCallback(async (message, metadata) => {
  const deadline = Date.now() + (maxDuration - 20) * 1000;
  const parsed = z.object({ id: z.string().uuid() }).strict().safeParse(message);
  if (!parsed.success || metadata.topicName !== "coach-reviews") throw new Error("Invalid review delivery.");
  const userId = ownerIdFromEnv(process.env);
  if (!userId) throw new Error("Coach owner is not configured.");
  const admin = createAdmin();
  await legacyWork(userId, selection => reviewJobs(admin, userId, sendReview, selection).run(parsed.data.id, async (review, enqueueReview) => {
    const opened = await openOwnerSession(userId, ownerSessionClient(admin));
    if (!opened.ok) throw new Error("Could not open review session.");
    const { client, user, end } = opened.session;
    try {
      if (user.id !== userId) throw new Error("Unexpected review owner.");
      const profile = await client.from("profiles").select("timezone, time_format, date_format").eq("id", userId).maybeSingle();
      if (profile.error) throw new Error("Could not read review profile.");
      return await tellRequest({
        store: coachStore(admin, userId),
        replies: replyStore(client, admin, userId, process.env.SUPABASE_SERVICE_ROLE_KEY),
        readExport: async () => {
          const built = await buildPersonalExport(client, user);
          return built.ok ? { ok: true, payload: built.payload } : { ok: false };
        },
        day: coachLabels(profile.data ?? null).day, env: process.env, deadline, enqueueReview,
      }, review.input, { review });
    } finally {
      if (!await end()) console.error(JSON.stringify({ event: "coach_review_session_end_failed" }));
    }
  }), true);
});

export function POST(request: Request) {
  return consume(request);
}
