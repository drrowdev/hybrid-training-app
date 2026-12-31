import { notFound, redirect } from "next/navigation";
import { CoachLive } from "@/components/coach/CoachLive";
import { LiveCoach } from "./live-coach";
import { ownerIdFromEnv } from "@/lib/coach/owner-session";
import { addDaysToYmd, mondayOfYmd, todayYmd } from "@/lib/dates";
import { monthlyCapUsd } from "@/lib/coach/app-config";
import { readCoachCookies } from "@/lib/coach/coach-cookies";
import { coachSummary } from "@/lib/coach/coach-server";
import { headSelected } from "@/lib/coach/planner-gate";
import { coachStore } from "@/lib/coach/coach-store";
import { coachLabels } from "@/lib/coach/labels";
import { readGarminHealth } from "@/lib/coach/garmin-health";
import { headOf } from "@/lib/coach/accepted-roadmap";
import { fusedSessionsWithSources } from "@/lib/coach/load-fusion";
import { watchRulesFromIntake } from "@/lib/coach/intake";
import { RECORD_WEEKS } from "@/lib/coach/overview-model";
import { coachPageOf, firstOfNextMonth } from "@/lib/coach/page-model";
import { scheduledFailure } from "@/lib/coach/scheduled-outcome";
import { reviewStatus } from "@/lib/coach/review-jobs";
import { readCoachCalendar, readRecord } from "@/lib/coach/record-reader";
import { preservedWeek } from "@/lib/coach/week-write";
import { swimAvailability, swimTimeFits } from "@/lib/coach/swim-availability";
import { seasonPageOf } from "@/lib/coach/season-page";
import { basisOf } from "@/lib/coach/reply";
import { replyStore } from "@/lib/coach/reply-store";
import { conversationPage } from "@/lib/coach/conversation-page";
import { isRunId } from "@/lib/coach/ids";
import { swimAskAnswered } from "@/lib/coach/swim-ask";
import { planMovedOf, statedPoolFromIntake } from "@/lib/coach/swim-facts";
import { effectivePool, statedPoolFromProfile } from "@/lib/coach/swim-profile-facts";
import { readSwimProfile, type ProfileClient } from "@/lib/settings/swim-profile-store";
import { undoableSwimPlans, undoableWeeks } from "@/lib/coach/undoable";
import { effortsAsked, swimProgressionRead } from "@/lib/coach/swim-progression-read";
import { swimResultCandidates } from "@/lib/coach/swim-result-match";
import { settledSwims, swimResultFacts } from "@/lib/coach/swim-result-read";
import { askedEfforts } from "@/lib/coach/effort-read";
import { catalogFor } from "@/lib/coach/movement-review";
import { toldRunsOf } from "@/lib/coach/told-runs";
import { acceptedLayoutOf, layoutConflicts, layoutFits, weekBasisOf } from "@/lib/coach/week-layout";
import { completedWeek } from "@/lib/coach/layout-lived";
import { loggedSessions } from "@/lib/coach/coach-decisions";
import { activeInjuriesOf, avoidFromInjuries } from "@/lib/coach/injuries";
import { createClient, getAuthUser } from "@/lib/supabase/server";

const weekdayFormat = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" });

export default async function CoachRoute({ searchParams }: { searchParams: Promise<{ before?: string }> }) {
  const { before: requestedBefore } = await searchParams;
  const before = isRunId(requestedBefore) ? requestedBefore : undefined;
  const supabase = await createClient();
  const { data: { user } } = await getAuthUser();
  if (!user) redirect("/login");
  const coach = await coachSummary(user.id);
  if (!coach) notFound();
  if (await headSelected(user.id)) {
    if (user.id !== ownerIdFromEnv(process.env)) notFound();
    if (process.env.HEAD_COACH_ENABLED !== "1") redirect("/app/settings");
    if (!coach.shared) redirect("/app/settings?coach=sharing");
    return <LiveCoach />;
  }

  const { data: profile } = await supabase.from("profiles").select("timezone, time_format, date_format").eq("id", user.id).maybeSingle();
  const today = todayYmd(profile?.timezone ?? "UTC");
  const store = coachStore(supabase, user.id);
  const [state, notes, latest, spentUsd, { seen, dismissed }, noteFailure, weekFailure, review] = await Promise.all([
    store.state(), store.notes(8), store.latest(), store.spentInMonth(today), readCoachCookies(),
    scheduledFailure(supabase, user.id, "note"), scheduledFailure(supabase, user.id, "week"),
    reviewStatus(supabase, user.id),
  ]);

  const since = "1970-01-01T00:00:00.000Z";
  const replies = replyStore(supabase, supabase, user.id, process.env.SUPABASE_SERVICE_ROLE_KEY);
  const [conversation, answered] = await Promise.all([
    conversationPage(replies, before).then((page) => ({ ...page, failed: false })).catch(() => {
      console.error(JSON.stringify({ event: "coach_conversation_read_failed" }));
      return { replies: [], proposals: [], nothings: [], says: [], earlier: null, failed: true };
    }),
    notes[0] ? replies.answered(notes[0].id) : Promise.resolve([]),
  ]);
  // The coach's proposals are read apart from the replies, so that one that cannot be read leaves the replies, and is said in the log.
  const seasonProposals = await replies.seasonProposals(since, 20).catch(() => { console.error(JSON.stringify({ event: "coach_season_read_failed" })); return []; });
  // The layouts of the week are read apart too, for the same reason.
  const weekProposals = await replies.weekProposals(since, 20).catch(() => { console.error(JSON.stringify({ event: "coach_week_read_failed" })); return []; });
  // A swimming plan, or the questions asked before one, stays until it is answered, whatever notes have been written since.
  const swimProposals = await replies.swimProposals("1970-01-01T00:00:00.000Z", 10).catch(() => { console.error(JSON.stringify({ event: "coach_swim_read_failed" })); return []; });
  // The questions the coach has open for a swimming plan are answered once the athlete has written to it since: whatever notes have been written between, which is why the newest reply since the questions is read apart.
  const swimAskIsAnswered = await swimAskAnswered(replies, swimProposals);
  // The swimming module holds one active plan: while the athlete has one that has not ended, or swimming cannot be read, none is proposed.
  const swimPlans = await supabase.from("swim_plans").select("id, ends_on, definition").eq("user_id", user.id).eq("status", "active");
  const swimPlanActive = swimPlans.error ? true : (swimPlans.data ?? []).some((plan) => typeof plan.ends_on === "string" && plan.ends_on >= today);
  // One that is running was written for the pool they swim in, the strokes they swim and the equipment they have: when they have given other from a day that has come, the swims can be written again for them. A plan that cannot be read for them is left as it is.
  const swimKept = await readSwimProfile(supabase as unknown as ProfileClient, user.id).catch(() => ({ available: false, profile: null }));
  const stated = effectivePool([statedPoolFromProfile(swimKept.profile), state ? statedPoolFromIntake(state.intake) : null], today);
  const running = swimPlans.error ? undefined : (swimPlans.data ?? []).find((plan) => typeof plan.ends_on === "string" && plan.ends_on >= today);
  const swimMoved = running ? planMovedOf(running, { pool: stated?.poolM ?? null, profile: swimKept.profile }) : null;
  // The swims of the watch the athlete can record as swims of their plan: read only where recording is switched on and the coach is, and a swim that cannot be read is not offered.
  const swimWritable = process.env.COACH_WRITE_WEEKS === "1";
  const swimResults = state?.shared && swimWritable
    ? await swimResultFacts(supabase, user.id, today, profile?.timezone ?? "UTC", settledSwims(replies, new Date()))
      .then((facts) => (facts ? swimResultCandidates({ ...facts, today }) : []))
      .catch(() => { console.error(JSON.stringify({ event: "coach_swim_results_read_failed" })); return []; })
    : [];
  // The week of swims just ended: asked about once, and then the swimming module's recommendation for the week ahead. Read only where writing is switched on, since it could not be applied without it.
  const swimProgression = state?.shared && swimWritable
    ? await swimProgressionRead(supabase, user.id, effortsAsked(replies, new Date()))
      .then((read) => read?.facts ?? null)
      .catch(() => { console.error(JSON.stringify({ event: "coach_swim_progression_read_failed" })); return null; })
    : null;
  // The runs and rides of the last days that have no effort, for the athlete to rate: read only where the coach is on, and what cannot be read is not asked about.
  const efforts = state?.shared
    ? await askedEfforts(supabase, user.id, today, profile?.timezone ?? "UTC", watchRulesFromIntake(state.intake), replies)
      .then((asked) => asked ?? [])
      .catch(() => { console.error(JSON.stringify({ event: "coach_efforts_read_failed" })); return []; })
    : [];
  // How the Garmin sync stands, said in a line when it has failed and nothing has been stored since an earlier day. A sync state that cannot be read says nothing.
  const garmin = await readGarminHealth(supabase, user.id, profile?.timezone ?? "UTC").catch(() => null);
  // The week's layout and the swimming plan the athlete accepted can be taken back while what was written is still as it was: read from the plan and the calendar themselves, and only where writing is switched on.
  const weekUndoable = swimWritable ? await undoableWeeks(supabase, user.id, weekProposals, today).catch(() => new Set<string>()) : new Set<string>();
  const swimUndoable = swimWritable ? await undoableSwimPlans(supabase, user.id, swimProposals).catch(() => new Set<string>()) : new Set<string>();
  // So are the workouts they told the coach, and what came of saving them, and what they can put back or have.
  const [logProposals, saved, undoable, undone] = await Promise.all([
    replies.logProposals(since, 20).catch(() => { console.error(JSON.stringify({ event: "coach_log_read_failed" })); return []; }),
    replies.saved(since, 50).catch(() => { console.error(JSON.stringify({ event: "coach_saved_read_failed" })); return []; }),
    replies.undoable(since, 50).catch(() => { console.error(JSON.stringify({ event: "coach_undo_read_failed" })); return []; }),
    replies.undone(since, 50).catch(() => { console.error(JSON.stringify({ event: "coach_undone_read_failed" })); return []; }),
  ]);

  const privateMoves = await supabase.from("movements").select("id,user_id,slug,display_name,pattern,primary_region,equipment,metadata")
    .eq("user_id", user.id).like("slug", "coach-%");
  if (privateMoves.error) throw new Error("Could not load your exercise library.", { cause: privateMoves.error });
  const catalog = catalogFor({ custom_movements: privateMoves.data });
  const names = new Map(catalog.map((entry) => [entry.slug, entry.displayName]));
  // The injuries on their list in the app: a layout open for a week that loads one is no longer one that fits. A list that cannot be read holds nothing against it.
  const injuriesRead = await supabase.from("limitations").select("id, region, kind, severity, affected_side, affected_muscles, started_at, resolved_at").eq("user_id", user.id).is("resolved_at", null);
  const injuryTriggers = injuriesRead.error ? [] : avoidFromInjuries(activeInjuriesOf({ limitations: injuriesRead.data }));
  const labels = coachLabels(profile ?? null);
  const currentWeek = state?.roadmap && headOf(state.roadmap.roadmap).facts.start;
  const pending = weekProposals.find((proposal) => proposal.status === "pending" && proposal.weekStart === currentWeek);
  const accepted = currentWeek && acceptedLayoutOf(weekProposals, currentWeek);
  const compare = accepted && state?.roadmap && accepted.basis !== weekBasisOf(headOf(state.roadmap.roadmap));
  // What the Coach view is drawn from: the athlete's record over the weeks it shows and the layouts they were offered over them, each read apart so that one that cannot be read leaves the rest, and the season page's own model. A record that cannot be read leaves every week of the view as not in it.
  const overview = state?.roadmap
    ? await (async () => {
        const from = addDaysToYmd(mondayOfYmd(today), -7 * (RECORD_WEEKS - 1));
        const [facts, layouts, calendar] = await Promise.all([
          readRecord(supabase, user.id, from, new Date()).catch(() => null),
          replies.weekProposals(`${from}T00:00:00.000Z`, 80).catch(() => { console.error(JSON.stringify({ event: "coach_overview_layouts_failed" })); return []; }),
          swimWritable && (pending || compare) ? readCoachCalendar(supabase, user.id, profile?.timezone ?? "UTC")
            .catch(() => { console.error(JSON.stringify({ event: "coach_calendar_read_failed" })); return null; }) : undefined,
        ]);
        const running = swimPlans.error ? null : ((swimPlans.data ?? []).find((plan) => typeof plan.ends_on === "string" && plan.ends_on >= today) ?? null);
        const page = seasonPageOf({
          roadmap: state.roadmap, intake: state.intake, enabled: state.shared, today, day: labels.day, weekday: (ymd) => weekdayFormat.format(Date.parse(`${ymd}T00:00:00Z`)), weekProposals: layouts,
          injuries: injuriesRead.error ? [] : activeInjuriesOf({ limitations: injuriesRead.data }), swimPlan: running, swimProfile: swimKept, resumes: labels.day(firstOfNextMonth(today)),
        });
        const record = facts ? { raw: facts.raw, sessions: fusedSessionsWithSources(facts.raw, watchRulesFromIntake(state.intake)) } : null;
        // With incomplete overview data, leave the fresh budget check to approval.
        const pendingRecord = pending && record && calendar !== null ? {
          ...completedWeek(record.sessions, pending.weekStart, today),
          calendar: calendar && preservedWeek(calendar, pending.weekStart, today),
          available: pending.swimProposalId && swimWritable
            ? swimAvailability(state.intake, calendar ?? {}, today, record.sessions, pending.weekStart) : undefined,
        } : undefined;
        const delivery = compare && record && currentWeek ? {
          calendar: calendar ?? undefined, done: loggedSessions(completedWeek(record.sessions, currentWeek, today, record.raw).doneSoFar),
        } : undefined;
        return { record, layouts, page, pendingRecord, delivery };
      })()
    : undefined;
  const model = coachPageOf({
    noteFailure, weekFailure,
    state: { roadmap: state?.roadmap ?? null, shared: state?.shared ?? false, ...(state ? { intake: state.intake } : {}) },
    notes,
    latest,
    today,
    spentUsd,
    capUsd: monthlyCapUsd(process.env),
    seen,
    dismissed,
    labels,
    now: new Date(),
    conversation: { ...conversation, answered, seasonProposals, weekProposals, swimProposals, logProposals, saved, undoable, undone },
    swimPlanActive,
    swimMoved,
    swimAskAnswered: swimAskIsAnswered,
    swimWritable,
    swimPlanAvailable: process.env.SWIM_PRIVATE_COURSE_ENABLED === "true",
    swimResults,
    swimProgression,
    efforts,
    basis: state?.roadmap ? basisOf(headOf(state.roadmap.roadmap).id, state.intake) : null,
    weekDelivery: overview?.delivery,
    weekFits: (layout, status) => !state?.roadmap || layoutFits(layout, headOf(state.roadmap.roadmap), state.intake, today, catalog, injuryTriggers,
      status === "pending" && layout.weekStart === pending?.weekStart ? overview?.pendingRecord : undefined),
    swimFits: (plan) => swimTimeFits(overview?.pendingRecord?.available, plan),
    weekConflicts: (layout) => (state?.roadmap ? layoutConflicts(layout, headOf(state.roadmap.roadmap), state.intake, today) : []),
    movementName: (slug) => names.get(slug),
    toldRuns: state ? toldRunsOf(state.intake) : [],
    weekUndoable,
    swimUndoable,
    garmin,
    ...(overview ? { overview } : {}),
  });

  return <CoachLive model={model} review={state?.shared && !before ? review : null} history={{ earlier: conversation.earlier, older: before !== undefined, failed: conversation.failed }} />;
}
