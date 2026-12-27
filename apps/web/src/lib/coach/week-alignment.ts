import { addDaysToYmd } from "../dates";
import { headOf, type AcceptedRoadmap, type Revision } from "./accepted-roadmap";
import { decisionFamily, decisionsFor, discretionarySports, scheduledSessions, sessionCheck, type Commitment, type DecisionSession } from "./coach-decisions";
import { sportLabel } from "./focus";
import { DAYS } from "./plan-eval";
import { MODALITIES } from "./progression-eval";
import type { StoredWeekProposal } from "./reply-store";
import { longestSwimByWeek } from "./roadmap-candidate";
import { weekBasisOf } from "./week-layout";
import { materialWeekGap } from "./week-read";
import { bookedWeek } from "./week-write";
import { COACH_PROGRAM_ID } from "./coach-program";

/** Compare what was due on this date, not the wording, phase boundaries
 * or revision number. An approved deviation is not itself a new change. */
const dose = (item: Commitment) => JSON.stringify([decisionFamily(item), item.minimum, item.slotMinutes,
  item.sets, item.reps, item.restSeconds, item.loadKg, item.setPlan?.map(({ reps, loadKg }) => [reps, loadKg])]);

function intent(revision: Revision, start: string) {
  const week = revision.skeleton.weeks.find((entry) => entry.weekStart === start);
  if (!week) return;
  const decisions = decisionsFor(revision.intents, start);
  const swim = longestSwimByWeek(revision.intents, revision.skeleton.weeks, revision.facts.swimming).get(start);
  return { week, swim, decisions, optional: discretionarySports(decisions) };
}

export type WeekDelivery = { calendar?: Record<string, unknown>; done: readonly DecisionSession[]; replacement?: readonly DecisionSession[] };

/** The season is the intent; the calendar is what will happen. A later
 * decision can request a replacement but never edits an approved workout. */
export function weekAlignment(roadmap: AcceptedRoadmap, approved: StoredWeekProposal, today: string, delivery?: WeekDelivery) {
  const head = headOf(roadmap);
  const start = approved.weekStart;
  if (approved.status !== "approved" || start !== head.facts.start || addDaysToYmd(start, 6) < today ||
    approved.basis === weekBasisOf(head)) return [];
  const prior = roadmap.revisions.find((revision) => weekBasisOf(revision) === approved.basis);
  if (!prior) return [];
  const before = intent(prior, start);
  const after = intent(head, start);
  if (!before || !after) return [];

  const ahead = (day: DecisionSession["day"]) => addDaysToYmd(start, DAYS.indexOf(day)) >= today;
  const accepted = scheduledSessions(approved.layout.days).filter((session) => ahead(session.day));
  // Only the program writer owns these rows. Pool visits and outside
  // commitments are separate, and touched workouts may have moved.
  const calendar = delivery?.calendar;
  const written = approved.scheduling === "scheduled" || approved.scheduling === "partial" || approved.scheduling === "replayed";
  const hasProgram = written && calendar && Array.isArray(calendar.planned_sessions) && Array.isArray(calendar.training_blocks) &&
    calendar.training_blocks.some((row) => row?.program_id === COACH_PROGRAM_ID && row.status === "active" && row.deleted_at == null);
  const remaining: readonly DecisionSession[] = delivery?.replacement ?? (hasProgram ? [
    ...bookedWeek(calendar, start, today, false),
    ...accepted.filter(({ modality }) => modality === "swim"),
  ] : accepted);
  const sessions = [...(delivery?.done ?? []), ...remaining];
  const changes = new Set<string>();
  if (!delivery?.replacement && (before.week.kind !== after.week.kind || before.week.race !== after.week.race)) changes.add("The focus of the week changed");
  for (const sport of MODALITIES) {
    const old = before.week.minutes[sport];
    const next = after.week.minutes[sport];
    const work = sessions.filter((item) => item.modality === sport);
    const outstanding = remaining.some((item) => item.modality === sport);
    const total = work.reduce((sum, item) => sum + item.minutes, 0);
    const label = sportLabel(sport);
    const external = (revision: Revision) => revision.facts.externalPrograms?.some((item) => item.modality === sport) ?? false;
    if (!delivery?.replacement && external(prior) !== external(head)) changes.add(`${label} schedule`);
    if (external(head) || after.optional.has(sport)) continue;
    if (old !== next && (old === 0 || next === 0 || materialWeekGap(next, old)) &&
      (total < next || (outstanding && (total > next || work.some((item) => item.swimTimeUnknown))))) {
      changes.add(`${label}: ${old} to ${next} min`);
    }
    if (sport !== "bike" && sport !== "swim") continue;
    const previous = sport === "swim" ? before.swim : before.week.longRide;
    const target = sport === "swim" ? after.swim : after.week.longRide;
    if (previous === target || target == null || next === 0) continue;
    const longest = Math.max(0, ...work.map((item) => sport === "swim" ? item.metres ?? 0 : item.minutes));
    if (longest < target || (outstanding && longest > target)) {
      changes.add(sport === "swim" ? `Longest swim: ${target} m` : `Longest ride: ${target} min`);
    }
  }
  const previous = new Set(before.decisions.map(dose));
  for (const item of after.decisions) {
    if (previous.has(dose(item)) || item.metric === "optional" || (item.day && !ahead(item.day))) continue;
    if (sessionCheck(item, start, sessions, "mixed").status !== "fulfilled") changes.add(`${sportLabel(item.modality)} workouts`);
  }
  return [...changes];
}
