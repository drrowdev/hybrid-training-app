import { notFound, redirect } from "next/navigation";
import { ActivityDetail } from "@/components/activity/ActivityDetail";
import { createClient, getAuthUser } from "@/lib/supabase/server";
import { DEFAULT_TIME_ZONE } from "@/lib/profile/time-zone";
import { activityDetailOf } from "@/lib/today/activity-detail";
import { athleteWatchRules } from "@/lib/today/week-watch";

/** A Garmin activity number as written: whole, without leading zeros, and one the database holds exactly. */
const ACTIVITY_NUMBER = /^[1-9]\d{0,15}$/;

/** A workout the watch recorded, from what the app stored of it. Nothing is asked of Garmin. */
export default async function ActivityPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!ACTIVITY_NUMBER.test(id)) notFound();
  const { data: { user } } = await getAuthUser();
  if (!user) redirect("/login");
  const own = await createClient();
  const [activity, profile] = await Promise.all([
    own.from("garmin_activities").select("garmin_activity_id, started_at, sport, duration_s, distance_m, summary").eq("user_id", user.id).eq("garmin_activity_id", id).maybeSingle(),
    own.from("profiles").select("timezone, time_format, date_format, units").eq("id", user.id).maybeSingle(),
  ]);
  if (activity.error) throw new Error("Couldn't load the workout. Try again.");
  if (!activity.data) notFound();
  const zone = profile.data?.timezone ?? DEFAULT_TIME_ZONE;
  // What the athlete said of their sports names a class the way its row in the week does; without it the sport names it.
  const rules = await athleteWatchRules(own, user.id)().catch(() => undefined);
  const view = activityDetailOf(activity.data, { timezone: zone, time_format: profile.data?.time_format ?? null, date_format: profile.data?.date_format ?? null, units: profile.data?.units ?? null }, rules);
  if (!view) notFound();
  return <ActivityDetail view={view} />;
}
