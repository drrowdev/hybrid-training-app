/**
 * GET /api/cron/garmin-sync — pulls the owner's Garmin Connect activities into `garmin_activities`
 * (ADR 0090). Daily health is not pulled. Triggered by Vercel Cron (see
 * `vercel.json`) with `Authorization: Bearer $CRON_SECRET`, like the other cron routes, and writes
 * with the service role, the only role those tables accept writes from.
 *
 * The response carries counts and a status code only.
 */
import { NextResponse } from "next/server";
import { createAdmin } from "@/lib/supabase/server";
import { garminClientFor } from "@/lib/garmin/relay";
import { EXPIRY_WARNING_DAYS, garminConfigFromEnv } from "@/lib/garmin/config";
import { garminStore } from "@/lib/garmin/store";
import { runGarminSync, type GarminSyncStatus } from "@/lib/garmin/sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request): Promise<Response> {
  const expected = process.env.CRON_SECRET;
  if (!expected || req.headers.get("authorization") !== `Bearer ${expected}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const now = new Date();
  const config = garminConfigFromEnv(process.env, now);
  if (config.kind !== "ready") {
    if (config.userId) {
      const status: GarminSyncStatus = config.kind;
      await garminStore(createAdmin(), config.userId)
        .saveState({ lastRunAt: now.toISOString(), lastStatus: status }).catch(() => undefined);
    }
    return NextResponse.json({ ok: config.kind === "key_missing", status: config.kind });
  }

  const result = await runGarminSync({
    client: garminClientFor(process.env)(config.apiKey),
    store: garminStore(createAdmin(), config.userId),
    now,
    catchUp: true,
  });
  console.info(JSON.stringify({
    event: "garmin_sync", status: result.status, activities: result.activities,
    lapsFetched: result.lapsFetched, workoutsFetched: result.workoutsFetched, skipped: result.skipped, ...(result.failure ? { failure: result.failure } : {}),
  }));
  return NextResponse.json({
    ok: result.status === "ok",
    status: result.status,
    activities: result.activities,
    laps_fetched: result.lapsFetched,
    workouts_fetched: result.workoutsFetched,
    skipped: result.skipped,
    ...(result.failure ? { failure: result.failure } : {}),
    key_days_left: config.daysLeft,
    key_expires_soon: config.daysLeft !== null && config.daysLeft <= EXPIRY_WARNING_DAYS,
  });
}
