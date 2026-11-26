import { notFound, redirect } from "next/navigation";
import { CoachLive } from "@/components/coach/CoachLive";
import { todayYmd } from "@/lib/dates";
import { monthlyCapUsd } from "@/lib/coach/app-config";
import { readCoachCookies } from "@/lib/coach/coach-cookies";
import { coachSummary } from "@/lib/coach/coach-server";
import { coachStore } from "@/lib/coach/coach-store";
import { coachLabels } from "@/lib/coach/labels";
import { coachPageOf } from "@/lib/coach/page-model";
import { createClient, getAuthUser } from "@/lib/supabase/server";

export default async function CoachRoute() {
  const supabase = await createClient();
  const { data: { user } } = await getAuthUser();
  if (!user) redirect("/login");
  if (!(await coachSummary(user.id))) notFound();

  const { data: profile } = await supabase.from("profiles").select("timezone, time_format, date_format").eq("id", user.id).maybeSingle();
  const today = todayYmd(profile?.timezone ?? "UTC");
  const store = coachStore(supabase, user.id);
  const [state, notes, latest, spentUsd, { seen, dismissed }] = await Promise.all([store.state(), store.notes(8), store.latest(), store.spentInMonth(today), readCoachCookies()]);

  const model = coachPageOf({
    state: { roadmap: state?.roadmap ?? null, shared: state?.shared ?? false },
    notes,
    latest,
    today,
    spentUsd,
    capUsd: monthlyCapUsd(process.env),
    seen,
    dismissed,
    labels: coachLabels(profile ?? null),
    now: new Date(),
  });

  return <CoachLive model={model} />;
}
