import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { SeasonPage } from "@/components/coach/season/SeasonPage";
import { addDaysToYmd, todayYmd } from "@/lib/dates";
import { coachSummary } from "@/lib/coach/coach-server";
import { headSelected } from "@/lib/coach/planner-gate";
import { coachStore } from "@/lib/coach/coach-store";
import { activeInjuriesOf } from "@/lib/coach/injuries";
import { coachLabels } from "@/lib/coach/labels";
import { firstOfNextMonth } from "@/lib/coach/page-model";
import { replyStore } from "@/lib/coach/reply-store";
import { seasonPageOf } from "@/lib/coach/season-page";
import { readSwimProfile, type ProfileClient } from "@/lib/settings/swim-profile-store";
import { createClient, getAuthUser } from "@/lib/supabase/server";

const weekdayFormat = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" });

/** The season the coach has built, in blocks, with what the coach works from. Read with the athlete's own client; nothing here writes. */
export default async function SeasonRoute() {
  const supabase = await createClient();
  const { data: { user } } = await getAuthUser();
  if (!user) redirect("/login");
  if (!(await coachSummary(user.id))) notFound();
  if (await headSelected(user.id)) redirect("/head-coach?view=training");

  const { data: profile } = await supabase.from("profiles").select("timezone, time_format, date_format").eq("id", user.id).maybeSingle();
  const today = todayYmd(profile?.timezone ?? "UTC");
  const labels = coachLabels(profile ?? null);
  const state = await coachStore(supabase, user.id).state();

  // What is read apart from the season leaves the page as it is when it cannot be read: a layout of the week, the injuries on their list and their swimming plan are each left out.
  const replies = replyStore(supabase, supabase, user.id, process.env.SUPABASE_SERVICE_ROLE_KEY);
  const weekProposals = await replies.weekProposals(`${addDaysToYmd(today, -14)}T00:00:00.000Z`, 20).catch(() => []);
  const injuriesRead = await supabase.from("limitations").select("id, region, kind, severity, affected_side, affected_muscles, started_at, resolved_at").eq("user_id", user.id).is("resolved_at", null);
  const swimPlans = await supabase.from("swim_plans").select("id, ends_on, definition").eq("user_id", user.id).eq("status", "active");
  const swimPlan = swimPlans.error ? null : ((swimPlans.data ?? []).find((plan) => typeof plan.ends_on === "string" && plan.ends_on >= today) ?? null);
  const swimKept = await readSwimProfile(supabase as unknown as ProfileClient, user.id).catch(() => ({ available: false, profile: null }));

  const model = state ? seasonPageOf({
    roadmap: state.roadmap,
    intake: state.intake,
    enabled: state.shared,
    today,
    day: labels.day,
    weekday: (ymd) => weekdayFormat.format(Date.parse(`${ymd}T00:00:00Z`)),
    weekProposals,
    injuries: injuriesRead.error ? [] : activeInjuriesOf({ limitations: injuriesRead.data }),
    swimPlan,
    swimProfile: swimKept,
    resumes: labels.day(firstOfNextMonth(today)),
  }) : null;

  if (!model) {
    return (
      <div style={{ display: "grid", gap: 16, maxWidth: 560 }}>
        <h1 style={{ margin: 0, fontSize: 28, fontWeight: 700 }}>Season plan</h1>
        <div className="cp-card" style={{ padding: 18, display: "grid", gap: 12 }}>
          <p style={{ margin: 0, fontSize: 14.5 }}>There&apos;s no season yet.</p>
          <Link href="/app/coach" className="cp-btn primary" style={{ justifySelf: "start" }}>Open Coach</Link>
        </div>
      </div>
    );
  }
  return <SeasonPage model={model} />;
}
