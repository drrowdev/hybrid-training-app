import { notFound, redirect } from "next/navigation";
import { CoachLive } from "@/components/coach/CoachLive";
import { todayYmd } from "@/lib/dates";
import { monthlyCapUsd } from "@/lib/coach/app-config";
import { readCoachCookies } from "@/lib/coach/coach-cookies";
import { coachSummary } from "@/lib/coach/coach-server";
import { coachStore } from "@/lib/coach/coach-store";
import { coachLabels } from "@/lib/coach/labels";
import { headOf } from "@/lib/coach/accepted-roadmap";
import { coachPageOf } from "@/lib/coach/page-model";
import { basisOf } from "@/lib/coach/reply";
import { replyStore } from "@/lib/coach/reply-store";
import { sharedSeedCatalog } from "@/lib/coach/seed-catalog";
import { toldRunsOf } from "@/lib/coach/told-runs";
import { layoutConflicts, layoutFits } from "@/lib/coach/week-layout";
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

  // What the athlete has written since the newest note, and what the coach made of it. Read with their own client; a conversation that cannot be read leaves the notes, and the page, as they are.
  const since = notes[0]?.createdAt ?? "1970-01-01T00:00:00.000Z";
  const replies = replyStore(supabase, supabase, user.id, process.env.SUPABASE_SERVICE_ROLE_KEY);
  const conversation = await Promise.all([replies.replies(since, 20), replies.proposals(since, 20), replies.nothings(since, 20)])
    .then(([sayings, proposals, nothings]) => ({ replies: sayings, proposals, nothings }))
    .catch(() => ({ replies: [], proposals: [], nothings: [] }));
  // The coach's proposals are read apart from the replies, so that one that cannot be read leaves the replies, and is said in the log.
  const seasonProposals = await replies.seasonProposals(since, 20).catch(() => { console.error(JSON.stringify({ event: "coach_season_read_failed" })); return []; });
  // The layouts of the week are read apart too, for the same reason.
  const weekProposals = await replies.weekProposals(since, 20).catch(() => { console.error(JSON.stringify({ event: "coach_week_read_failed" })); return []; });
  // So are the workouts they told the coach, and what came of saving them, and what they can put back or have.
  const [logProposals, saved, undoable, undone] = await Promise.all([
    replies.logProposals(since, 20).catch(() => { console.error(JSON.stringify({ event: "coach_log_read_failed" })); return []; }),
    replies.saved(since, 50).catch(() => { console.error(JSON.stringify({ event: "coach_saved_read_failed" })); return []; }),
    replies.undoable(since, 50).catch(() => { console.error(JSON.stringify({ event: "coach_undo_read_failed" })); return []; }),
    replies.undone(since, 50).catch(() => { console.error(JSON.stringify({ event: "coach_undone_read_failed" })); return []; }),
  ]);

  const catalog = sharedSeedCatalog();
  const names = new Map(catalog.map((entry) => [entry.slug, entry.displayName]));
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
    conversation: { ...conversation, seasonProposals, weekProposals, logProposals, saved, undoable, undone },
    basis: state?.roadmap ? basisOf(headOf(state.roadmap.roadmap).id, state.intake) : null,
    weekFits: (layout) => (state?.roadmap ? layoutFits(layout, headOf(state.roadmap.roadmap), state.intake, today, catalog) : true),
    weekConflicts: (layout) => (state?.roadmap ? layoutConflicts(layout, headOf(state.roadmap.roadmap), state.intake, today) : []),
    movementName: (slug) => names.get(slug),
    toldRuns: state ? toldRunsOf(state.intake) : [],
  });

  return <CoachLive model={model} />;
}
