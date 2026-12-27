import { addDaysToYmd, mondayOfYmd } from "../dates";
import { headOf, type AcceptedRoadmap } from "./accepted-roadmap";
import { activeBlock, underWayOf } from "./block";
import { optionalForWeek } from "./coach-decisions";
import { comparableWork, requestedWork } from "./comparable-work";
import type { AssessmentInput } from "./assessment";
import type { CoachStore } from "./coach-store";
import { localDate, profileTimeZone } from "./effort-facts";
import { requestedReviews } from "./review-history";
import type { Conversation } from "./conversation";
import { distanceFigures, figures, liftFigures, performanceFigures, plannedFigures, swimFigures, type Figure } from "./figure";
import { loggedWork } from "./done-detail";
import type { WatchRule } from "./garmin-modality";
import { programDaysFromExport } from "./layout-lived";
import { fusedSessionsWithSources, fusedWeeklyLoad } from "./load-fusion";
import { modalityProgressFromExport, progressForBrief } from "./modality-progress";
import { programFactsFromExport } from "./program-facts";
import { DAYS } from "./plan-eval";
import { recentCardioForReply } from "./recent-cardio";
import type { ReplyStore, StoredWeekProposal } from "./reply-store";
import { swimPlanWeek } from "./swim-plan";
import { scheduledTrainingOf } from "./training-summary";
import { acceptedLayoutOf } from "./week-layout";
import { weekAccountOf } from "./week-account";
import { KIND_WORD, minutesText } from "./week-words";
import { seasonOver } from "./note-start";
import { recordings } from "./activity-result";
import { phaseOutlook, planningHorizon, planningWindow } from "./planning-horizon";
import { decisionHistory } from "./planning-checks";

type Row = Record<string, unknown>;

export function replyRecordAtExport(raw: Row): Row {
  const cutoff = Date.parse(String(raw["exported_at"]));
  const through = (table: unknown, ...stamps: string[]) => Array.isArray(table) ? table.filter((row: unknown) =>
    row !== null && typeof row === "object" && stamps.every((key) => Date.parse(String((row as Row)[key])) <= cutoff)) : [];
  return {
    ...raw,
    sessions: through(raw["sessions"], "performed_at", "completed_at"),
    garmin_activities: through(raw["garmin_activities"], "started_at"),
  };
}

export type ReplyHistory = {
  layouts: readonly StoredWeekProposal[] | null;
  conversation: Conversation | null;
};

/** Expand only the already-requested assessment, after routing. The same
 * request can be replayed from its checkpoint without persisting the sample. */
export async function addRequestedHistory(assessment: AssessmentInput, store: CoachStore, replies: ReplyStore,
  roadmap: AcceptedRoadmap, raw: Row, today: string, rules: readonly WatchRule[]) {
  const { request, context } = assessment;
  if (!request.evidence) return;
  const target = request.evidence;
  const end = context.garmin.recordEndsOn;
  const through = end && end < today ? end : today;
  context.garmin.requestedHistory = requestedWork(fusedSessionsWithSources(replyRecordAtExport(raw), rules), raw, target, through);
  const zone = profileTimeZone(raw);
  const reviews = await requestedReviews(store, replies, roadmap, target, (stamp) => localDate(stamp, zone), today);
  if (!reviews.length) return;
  const conversation = context.training.pastConversation ?? { theyWrote: [], yourEarlierNotes: [] };
  const earlier = conversation.yourEarlierNotes.map((note) => ({ ...note }));
  for (const note of reviews) {
    const existing = earlier.find((row) => row.writtenOn === note.writtenOn);
    if (!existing) earlier.push(note);
    else {
      const answered = new Map(note.asked.map((item) => [item.question, item]));
      existing.asked = existing.asked.map((item) => item.theyAnswered.length ? item : answered.get(item.question) ?? item);
      const reviews = existing.decisionReviews ?? [];
      const additional = note.decisionReviews?.filter((row) => !reviews.some((other) => JSON.stringify(row) === JSON.stringify(other)));
      if (additional?.length) existing.decisionReviews = [...reviews, ...additional];
    }
  }
  context.training.pastConversation = { ...conversation, yourEarlierNotes: earlier.sort((a, b) => a.writtenOn.localeCompare(b.writtenOn)) };
}

/** Project the planner's evidence into chat, without sending exports or changing the planner's consent tiers. */
export function replyContextOf(
  raw: Row, today: string, roadmap: AcceptedRoadmap,
  rules: readonly WatchRule[], history?: ReplyHistory,
) {
  const head = headOf(roadmap);
  const ended = seasonOver(head, today);
  const current = mondayOfYmd(today);
  const next = addDaysToYmd(current, 7);
  const layouts = history?.layouts;
  const workoutEvidence = recentCardioForReply(raw, today, rules);
  const activities = recordings(raw, rules, workoutEvidence.training.from)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, 48)
    .map(({ date, time, recordedAs, modality, recordedSeconds }) => ({ date, time, recordedAs, modality, recordedSeconds }));
  const sessions = fusedSessionsWithSources(raw, rules);
  const recordEnd = workoutEvidence.garmin?.recordEndsOn;
  const older = comparableWork(sessions, raw, workoutEvidence.training.from, recordEnd && recordEnd < today ? recordEnd : today);
  const decisions = decisionHistory(roadmap, current, addDaysToYmd(recordEnd && recordEnd < current ? recordEnd : current, -1), layouts ?? [], sessions, raw);
  const strengthAndHyrox = sessions
    .filter(({ day, session, modality }) => day >= workoutEvidence.training.from && day <= today
      && session && (modality === "strength" || modality === "hyrox"))
    .toSorted((a, b) => b.day.localeCompare(a.day))
    .flatMap((source) => {
      const work = loggedWork(raw, source);
      return work ? [work] : [];
    }).slice(0, 20);
  const historyWeeks = fusedWeeklyLoad(raw, 110, rules);
  const measured = modalityProgressFromExport(raw, rules, { history: historyWeeks, asOf: today });
  const progress = measured && progressForBrief(measured);
  const plannedWeeks = head.skeleton.weeks.filter((week) => !ended && (week.weekStart === current || week.weekStart === next))
    .map(({ weekStart, kind, minutes }) => ({ weekStart, kind, minutes, ...optionalForWeek(head.intents, weekStart) }));
  const followUps = head.intents.flatMap((phase) => phase.followUps ?? []).filter((item) => !ended && item.weekStart >= current);
  const weeklyVolume = historyWeeks.slice(-12);
  const logged = weeklyVolume.slice(-3).flatMap(({ unavailable, weekStart, minutes, sessions }, i): Figure[] =>
    unavailable || !sessions ? [] : [{ metric: `logged${i}`, value: minutes, unit: "min", period: weekStart, basis: "measured",
      premise: `training record through ${today}`, phrase: `${minutes} minutes logged in the week of ${weekStart}` }]);
  const bySport = weeklyVolume.slice(-2).reverse().flatMap(({ weekStart, unavailable, byModality }, i) =>
    unavailable ? [] : Object.entries(byModality).flatMap(([sport, value]): Figure[] => {
      if (!value || !Object.hasOwn(KIND_WORD, sport)) return [];
      const name = KIND_WORD[sport as keyof typeof KIND_WORD];
      return [{ metric: `${sport}Logged${i}`, value, unit: "min", period: weekStart, basis: "measured",
        premise: `${name} record through ${today}`, phrase: `${minutesText(value)} of ${name} logged in the week of ${weekStart}` }];
    }));
  const block = !ended && layouts && activeBlock(layouts, current, head.skeleton.weeks);
  const weeks = [current, next].map((weekStart) => {
    const accepted = layouts && acceptedLayoutOf(layouts, weekStart);
    const account = ended ? null : weekAccountOf(head, weekStart);
    return {
      weekStart,
      objective: account?.objective ?? null,
      acceptedLayout: accepted ? {
        days: DAYS.flatMap((day, index) => {
          // The swim calendar below is authoritative for swims supplied by the swim module.
          const sessions = accepted.layout.days[day].filter((session) => session.setBy !== "swim_plan");
          return sessions.length ? [{ date: addDaysToYmd(weekStart, index), sessions }] : [];
        }),
        reasons: accepted.layout.reasons,
      } : null,
      upcomingSwims: swimPlanWeek(raw, weekStart, today)?.sessions ?? [],
      programDays: programDaysFromExport(raw, weekStart),
    };
  });
  return {
    training: {
      recentCardio: workoutEvidence.training,
      strengthAndHyrox,
      ...(progress?.training ? { liftProgress: progress.training } : {}),
      programs: programFactsFromExport(raw).filter((program) => program.state !== "finished").slice(0, 8),
      plannedWeeks,
      ...figures([...plannedFigures(plannedWeeks), ...liftFigures(measured), ...distanceFigures(workoutEvidence.training.sessions, "app")]),
      plan: {
        ...(followUps.length ? { followUps } : {}),
        ...(decisions.length ? { decisionHistory: decisions } : {}),
        ...(!ended ? { planningWindow: planningHorizon(head.facts.start) } : {}),
        layoutHistoryAvailable: layouts != null,
        weeks,
        calendar: scheduledTrainingOf(raw, current, addDaysToYmd(next, 6)),
        block: block ? underWayOf(block, current) : null,
        ...(ended ? { previousSeason: { events: head.facts.events.map(({ date, name, kind }) => ({ date, name, kind })) } } : {}),
        phases: ended ? [] : phaseOutlook(head.intents, head.facts.start),
        roadmap: ended ? [] : planningWindow(head.facts.start, head.skeleton.weeks).weeks,
        recentAcceptedDecisions: roadmap.revisions.filter((revision) => revision.because).slice(-5)
          .map(({ at, because }) => ({ on: at.slice(0, 10), ...because })),
      },
      pastConversation: history?.conversation ?? null,
    },
    garmin: {
      ...(older.length ? { comparableLoggedSample: older } : {}),
      ...(activities.length ? { activities } : {}),
      ...workoutEvidence.garmin,
      weeklyVolume,
      ...figures([...logged, ...swimFigures(measured?.swim?.weeks), ...performanceFigures(measured).garmin, ...distanceFigures(workoutEvidence.garmin?.recentCardio ?? [], "watch"), ...bySport]),
      ...(progress?.garmin || measured?.athleteProfile ? { progress: { ...progress?.garmin, ...(measured?.athleteProfile ? { athleteProfile: measured.athleteProfile } : {}) } } : {}),
    },
  };
}
