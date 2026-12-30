import { createClient, getAuthUser } from "@/lib/supabase/server";
import { loadRequestTrainingSchedule } from "@/lib/schedule/storage";
import { archetypeDisplayName, getActiveBlocks, getActivePlannedDays } from "@/lib/planner/queries";
import { ThisWeekRail, type ThisWeekRailProps } from "@/components/plan/ThisWeekRail";
import { TrainingWeek } from "./TrainingWeek";
import { loadStandaloneSwimStates } from "@/lib/swim/standalone-state";
import { loadScheduleSessionLinks } from "@/lib/schedule/session-links";
import { hasTemplateWorkoutTitles } from "@/lib/programs/presentation";
import { coachCalendar, loadTodaySwims, loadTodayWeek, plannedTodayWorkout, plannedWeekSession, projectSchedule } from "@/lib/today/workouts";
import { addDaysToYmd, mondayOfYmd } from "@/lib/dates";
import { loadWeekWatch } from "@/lib/today/week-watch";
import { TrainingMonth } from "./TrainingMonth";
import { movePlannedSession, skipPlannedSession, unskipPlannedSession, startSessionFromPlan } from "@/lib/planner/actions";
import { updatePlannedSessionNotes, markExternalCardioComplete } from "@/lib/sessions/actions";

export async function SharedTrainingMonth({ today }: { today: string }) {
  const client = await createClient();
  const { data: { user } } = await getAuthUser();
  if (!user) throw new Error("Sign in to view the schedule.");
  const [allBlocks, days, swims] = await Promise.all([
    getActiveBlocks(), getActivePlannedDays(), loadTodaySwims(client, user.id, today),
  ]);
  const { blocks, hidden, workouts: approved } = await coachCalendar(client, user.id, today, allBlocks);
  const planned = days.filter(p => !hidden.has(p.blockId) || !!p.completedSessionId);
  const workouts = await loadTodayWeek(client, blocks, [
    ...planned.filter((session) => !session.skippedAt && session.role !== "rest")
      .map((session) => plannedTodayWorkout(session, blocks, planned)),
    ...swims.workouts, ...approved,
  ], hidden);
  return <TrainingMonth today={today} workouts={workouts} preview={{
    sessions: planned.filter((session) => session.role !== "rest").map((session) => plannedWeekSession(session, blocks)),
    today, currentWeekIndex: -1, weeks: Math.max(1, ...blocks.map((block) => block.weeks)),
    logHrefBase: "/app/sessions/start", moveAction: movePlannedSession, skipAction: skipPlannedSession,
    unskipAction: unskipPlannedSession, updateNotesAction: updatePlannedSessionNotes,
    startSessionAction: startSessionFromPlan, markCardioDoneAction: markExternalCardioComplete,
  }} />;
}

export async function SharedTrainingWeek({ today, primaryWeek, athlete }: {
  today: string;
  primaryWeek?: ThisWeekRailProps;
  /** Who the week is of, to list what their watch recorded in it. */
  athlete?: { userId: string; timeZone: string };
}) {
  const client = await createClient();
  const [snapshot, blocks, { data: { user } }] = await Promise.all([loadRequestTrainingSchedule(client), getActiveBlocks(), getAuthUser()]);
  if (!user) throw new Error("Sign in to view the schedule.");
  const { blocks: active, hidden, workouts } = await coachCalendar(client, user.id, today, blocks);
  if (!snapshot && !primaryWeek && !workouts.length) return null;
  const entries = projectSchedule(snapshot?.entries ?? [], hidden, workouts);
  const sessionLinks = await loadScheduleSessionLinks(client, snapshot?.entries ?? []);
  const swimIds = snapshot?.entries.filter((entry) => entry.source === "swim").map((entry) => entry.id) ?? [];
  const swimStatuses = swimIds.length ? Object.fromEntries([...(await loadStandaloneSwimStates(client, user.id, swimIds))]
    .map(([id, state]) => [id, state.status])) : {};
  const watch = snapshot && athlete ? await loadWeekWatch(client, athlete.userId, { today, timeZone: athlete.timeZone }).catch(() => []) : [];
  const next = addDaysToYmd(mondayOfYmd(today), 7);
  const dates = workouts.some(w => w.date >= next) ? [today, next] : [today];
  const week = <>
    {(snapshot || workouts.length > 0) && dates.map(date => <TrainingWeek key={date} entries={entries} today={date}
      heading={date === today ? "This week" : "Next week"} headWorkouts={workouts}
      sessionLinks={sessionLinks} templateBlockIds={active.filter(hasTemplateWorkoutTitles).map((block) => block.id)}
      authoredBlockIds={active.filter((block) => block.programId === "authored").map((block) => block.id)}
      programLabels={Object.fromEntries(active.map((block) => [block.id, archetypeDisplayName(block.archetype, block.notes)]))}
      swimStatuses={swimStatuses} watch={watch}
      primaryPreviewIds={primaryWeek?.sessions.map((session) => session.id)} />)}
    {primaryWeek && <ThisWeekRail {...primaryWeek} showRail={!snapshot} />}
  </>;
  return primaryWeek ? <div data-testid="today-week-strip">{week}</div> : week;
}
