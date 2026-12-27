import { formatSwimDistance, SWIM_COURSE_VERSION, type SwimStroke, type SwimWorkout } from "@hta/domain";
import { SWIM_EQUIPMENT_LABEL, SWIM_STROKE_LABEL, swimFocusTitle } from "@/lib/swim/presentation";
import { elapsedSchema } from "@/lib/swim/course-file";
import { swimLimitationConflicts, swimWorkoutSafetyExposure } from "@/lib/swim/safety";
import { addDaysToYmd, daysBetweenYmd } from "../dates";
import { MAX_STEPS, readSteps } from "./layout-detail";
import { COACH_SWIM_WRITER, intensityOfEfforts, poolMinutes, swimLimitations, swimPurpose } from "./swim-block";
import { elapsedPoolPace } from "./swim-facts";
import { DAYS, type Day, type Intensity } from "./plan-eval";
import { MAX_SESSION_MINUTES, MIN_SESSION_MINUTES, statedFactsOf, type DraftLayout, type DraftSession, type LayoutFacts, type WeekLayout } from "./week-layout";
import type { StoredSwimPlan, StoredSwimProposal } from "./reply-store";
import { headOf, type AcceptedRoadmap } from "./accepted-roadmap";
import { longestSwimByWeek } from "./roadmap-candidate";
import { decisionsFor, loggedSessions, sessionCheck, shortfall } from "./coach-decisions";
import { completedWeek } from "./layout-lived";
import { fusedSessionsWithSources } from "./load-fusion";
import { DETAIL_WEEKS, planningHorizon } from "./planning-horizon";
import { limitOn, sessionLimitsFromIntake, unavailableOn } from "./limits";
import { watchRulesFromIntake } from "./intake";
import { maxWeeklyMinutesFromIntake } from "./events";

/** A swim the athlete's swimming plan has on a day of the week: the swimming module wrote it, and the coach places the rest of the week around it. */
export type PlanSwim = { day: Day; date: string; title: string; minutes: number | null; metres?: number; intensity: Intensity; lines: string[]; retainedSwim?: DraftSession["retainedSwim"] };
/** The swims of a week that a swimming plan covers. Null when no plan covers the week. */
export type SwimPlanWeek = { sessions: PlanSwim[] } | null;

/** Shared numeric layouts sum known minutes only. Keep unknowns explicit for every time check. */
export function swimReservation(minutes: number | null) {
  return minutes === null ? { minutes: 0, swimTimeUnknown: true as const } : { minutes };
}

/** An unchanged distance preference does not invalidate an accepted workout. */
export function swimRevisionOf(roadmap: AcceptedRoadmap, raw: Record<string, unknown>, start: string, today: string, intake: Row = {}) {
  const head = headOf(roadmap);
  if (addDaysToYmd(start, 6) < today || head.facts.externalPrograms?.some((program) => program.modality === "swim")) return null;
  // Rolling the calendar forward must neither create nor erase an accepted change.
  const index = roadmap.revisions.findLastIndex((revision) => revision.cause.kind === "candidate");
  const accepted = roadmap.revisions[index];
  const previous = roadmap.revisions[index - 1];
  const comparable = accepted && previous && previous.skeleton.weeks.some((week) => week.weekStart === start);
  const { sessionLimits: limits, unavailable } = statedFactsOf(head, intake, today);
  const weeklyLimit = maxWeeklyMinutesFromIntake(intake);
  const active = rowsOf(raw.swim_plans).filter((plan) => plan.status === "active");
  if (active.length !== 1 || !active[0]?.id) return null;
  const midweek = start < today;
  const remaining = rowsOf(raw.swim_workouts).filter((row) => row.plan_id === active[0]!.id &&
    typeof row.scheduled_date === "string" && row.scheduled_date >= today &&
    !(midweek && row.scheduled_date === today && (row.status === "completed" || row.status === "skipped")));
  // Replacement finishes the old plan as a whole. A live or unstarted visit
  // today cannot be discarded while moving a later one.
  if (remaining.some((row) => row.status !== "scheduled" || row.session_id || String(row.scheduled_date) < start ||
    (midweek && row.scheduled_date === today))) return null;
  const done = midweek ? loggedSessions(completedWeek(fusedSessionsWithSources(raw, watchRulesFromIntake(intake)), start, today, raw).doneSoFar)
    .filter((session) => session.modality === "swim")
    .map(({ day, minutes, metres }) => ({ day, minutes, metres, modality: "swim" as const, logged: true })) : [];
  const targets = (revision: typeof head) => longestSwimByWeek(revision.intents, revision.skeleton.weeks, revision.facts.swimming);
  const current = targets(head);
  const revised = comparable ? targets(accepted) : null;
  const prior = comparable ? targets(previous) : null;
  const { detailUntil } = planningHorizon(head.facts.start);
  const changed = [];
  let accounted = 0;
  for (const { weekStart } of head.skeleton.weeks) {
    if (weekStart < start) continue;
    const issued = swimPlanWeek(raw, weekStart, today, intake)?.sessions;
    if (!issued) continue;
    if (issued.some((swim) => !swim.metres)) return null;
    accounted += issued.length;
    const swimming = (revision: typeof head) => decisionsFor(revision.intents, weekStart).filter((item) => item.modality === "swim");
    const paused = swimming(head).some((item) => item.metric === "pause");
    const target = paused || weekStart > detailUntil ? null : current.get(weekStart);
    const conflicts = issued.filter(({ day, date, minutes }) => {
      const limit = limitOn(limits, "swim", day, date);
      return unavailableOn(unavailable, "swim", date) || (minutes === null ? limit !== null || weeklyLimit !== undefined : limit !== null && minutes > limit);
    }).map(({ date }) => date);
    const before = prior?.get(weekStart) ?? 0;
    const logged = weekStart === start ? done : [];
    const sessions = [...logged, ...issued.map((swim) => ({ ...swim, ...swimReservation(swim.minutes), modality: "swim" as const }))];
    const distance = target && target > before && (revised?.get(weekStart) ?? 0) > before &&
      sessions.every((swim) => (swim.metres ?? 0) < target);
    const gaps = (revision: typeof head) => swimming(revision).filter((item) => shortfall(sessionCheck(item, weekStart, sessions, logged.length ? "mixed" : "scheduled")));
    const old = comparable ? gaps(previous) : [];
    const acceptedGaps = comparable ? gaps(accepted) : [];
    const unmet = gaps(head).filter((item) => {
      if (item.metric === "pause") return true;
      const same = (other: typeof item) => other.metric === item.metric && other.day === item.day && other.minimum >= item.minimum &&
        (other.slotMinutes ?? 0) >= (item.slotMinutes ?? 0);
      return acceptedGaps.some(same) && !old.some(same);
    });
    // A lower accepted frequency invites a new proposal, not a cap on visits.
    const frequency = (revision: typeof head) => Math.max(0, ...swimming(revision)
      .filter((item) => !item.day && (item.metric === "sessions" || item.metric === "trainingDays")).map((item) => item.minimum));
    const visits = frequency(head);
    const reduced = comparable && visits > 0 && frequency(accepted) === visits && frequency(previous) > visits && issued.length > 0 && sessions.length > visits;
    if (distance || unmet.length || conflicts.length || reduced) changed.push({ weekStart, targetMetres: target ?? null, issued, unmet,
      ...(reduced ? { reducedVisits: Math.max(0, visits - logged.length) } : {}),
      ...(conflicts.length ? { conflicts } : {}) });
  }
  if (accounted !== remaining.length || !changed.length) return null;
  const lastDate = [changed.at(-1)!.weekStart, ...remaining.map((row) => String(row.scheduled_date))].sort().at(-1)!;
  return { ...changed[0]!, changes: changed.slice(1), lastDate, ...(midweek && { after: today, completed: done }) };
}

/** An unaccepted plan cannot be saved after its first day or with an obsolete preview generator. */
export function currentSwimDraft(plan: StoredSwimPlan, today: string): boolean {
  return plan.start >= today && plan.generator === COACH_SWIM_WRITER;
}

export function usableLinkedSwim(proposal: StoredSwimProposal | undefined, basis: string | null, today: string): boolean {
  return !!proposal?.plan && (proposal.status === "approved" || (proposal.status === "pending" && proposal.basis === basis && currentSwimDraft(proposal.plan, today)));
}

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const rowsOf = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRow) : []);

const INTENT: Record<string, Intensity> = { easy: "easy", recovery: "easy", moderate: "moderate", hard: "hard" };
const EFFORT: Record<string, string> = { easy: "easy", steady: "steady", brisk: "brisk", threshold: "threshold", sprint: "sprint" };

/** What a swim asks, from the efforts of its main set and not from a label: the hardest of them, and moderate when it has none the plan names. */
export function intensityOfSwim(workout: SwimWorkout): Intensity {
  return intensityOfEfforts(workout.sections.filter((section) => section.kind === "main").flatMap((section) => section.items.map((item) => item.effort)));
}

const isIssued = (value: unknown): value is SwimWorkout =>
  isRow(value) && value["kind"] === "swim_workout" && Array.isArray(value["sections"]) && isRow(value["snapshot"]) && isRow(value["snapshot"]["course"]) && isRow(value["budget"]);

/** DC-SW9: the course preview checks new swims; an already active plan needs the same check against today's limitations. */
export function activeSwimsFit(raw: Row, weekStart: string, today: string, layout?: WeekLayout, intake: Row = {}): boolean {
  const active = new Set(rowsOf(raw["swim_plans"]).filter((plan) => plan["status"] === "active").map((plan) => plan["id"]));
  const limits = swimLimitations(raw);
  const dates: string[] = [];
  const visits = new Map<unknown, Row>();
  for (const row of rowsOf(raw["swim_workouts"])) {
    const date = row["scheduled_date"];
    if (!active.has(row["plan_id"]) || typeof date !== "string" || date < today || date < weekStart || date > addDaysToYmd(weekStart, 6)) continue;
    if (row["status"] !== "scheduled" && row["status"] !== "started") continue;
    const definition = row["definition"];
    if (!isRow(definition) || !isIssued(definition["issued"])) return false;
    if (swimLimitationConflicts(limits, swimWorkoutSafetyExposure(definition["issued"])).regions.length) return false;
    dates.push(date);
    visits.set(row.id, row);
  }
  if (!layout) return true;
  const current = dates.length ? swimPlanWeek(raw, weekStart, today, intake)?.sessions ?? [] : [];
  const weeklyLimit = maxWeeklyMinutesFromIntake(intake);
  const caps = sessionLimitsFromIntake(intake, today);
  const held: string[] = [];
  for (const [index, day] of DAYS.entries()) {
    const date = addDaysToYmd(weekStart, index);
    if (date < today) continue;
    for (const { setBy, retainedSwim, minutes, swimTimeUnknown } of layout.days[day]) {
      if (setBy !== "swim_plan") continue;
      const capped = weeklyLimit !== undefined || limitOn(caps, "swim", day, date) !== null;
      const match = current.findIndex((session) => session.date === date && (session.minutes === null
        ? swimTimeUnknown && !capped : !swimTimeUnknown && (!capped || session.minutes === minutes)));
      if (match < 0) return false;
      current.splice(match, 1);
      if (retainedSwim) {
        const row = visits.get(retainedSwim.id);
        if (row?.scheduled_date !== date || row.revision !== retainedSwim.revision) return false;
      }
      held.push(date);
    }
  }
  return dates.sort().join() === held.join();
}

/** An uncalibrated course accounts only for rests and send-offs, not elapsed time. */
function minutesOf(workout: SwimWorkout, metresPerMinute: number | null, definition: Row): number | null {
  const imported = workout.snapshot.versions.generator === SWIM_COURSE_VERSION;
  const pool = workout.snapshot.course;
  const metres = pool.unit === "m" ? (workout.totalLengths * pool.numerator) / pool.denominator : null;
  const paced = metres !== null ? poolMinutes(metres, metresPerMinute) : null;
  const source = definition.courseSource;
  // An explicit set edit keeps the original source, not its suitability as a timing estimate.
  const unchanged = Array.isArray(definition.modifications) && definition.modifications.length === 0;
  const saved = imported && unchanged && isRow(source) ? elapsedSchema.safeParse(source.elapsed).data : undefined;
  const calibrated = workout.estimatedMs !== null && workout.estimatedMs > 0 ? Math.ceil(workout.estimatedMs / 60_000) : null;
  const estimate = paced ?? calibrated ?? saved?.minutes;
  if (imported && estimate !== undefined && estimate * 60_000 <= workout.budget.accountedMs) return null;
  const raw = Math.max(imported ? 0 : workout.budget.minutes ?? 0, estimate ?? 0);
  return Number.isFinite(raw) && raw > 0 ? Math.max(MIN_SESSION_MINUTES, raw) : null;
}

/** What the swim is, one line to a section of it, in the swimming plan's own words for the sections and in its own distances: each item with its stroke and what it is swum with, and a drill the coach named. */
function linesOf(workout: SwimWorkout): string[] {
  const course = workout.snapshot.course;
  const imported = workout.snapshot.versions.generator === SWIM_COURSE_VERSION;
  const lines = workout.sections.map((section) => {
    const items = section.items.map((item) => {
      const gear = item.equipment.length > 0 ? ` with ${item.equipment.map((piece) => SWIM_EQUIPMENT_LABEL[piece].toLowerCase()).join(" and ")}` : "";
      const drill = imported && item.drill ? ` (${item.drill})` : "";
      return `${item.repeats > 1 ? `${item.repeats} × ` : ""}${formatSwimDistance(item.lengths, course)} ${SWIM_STROKE_LABEL[item.stroke as SwimStroke].toLowerCase()}${gear}${drill}`;
    });
    const main = section.kind === "main" ? section.items[0] : undefined;
    const how = main ? [EFFORT[main.effort], main.restSeconds ? `rest ${main.restSeconds} s` : null].filter(Boolean).join(", ") : "";
    return `${section.label}${section.rounds > 1 ? ` × ${section.rounds}` : ""}: ${items.join(", ")}${how ? `, ${how}` : ""}`;
  });
  const read = readSteps(lines.slice(0, MAX_STEPS));
  return "steps" in read && read.steps ? read.steps : [];
}

function swimOf(row: Row, weekStart: string, metresPerMinute: number | null): PlanSwim | null {
  const date = row["scheduled_date"];
  const definition = row["definition"];
  if (typeof date !== "string" || !isRow(definition) || !isIssued(definition["issued"])) return null;
  const workout = definition["issued"];
  const source = isRow(definition["courseSource"]) && typeof definition["courseSource"]["title"] === "string" ? definition["courseSource"]["title"].trim() : "";
  const lines = linesOf(workout);
  if (lines.length === 0) return null;
  const index = daysBetweenYmd(weekStart, date);
  const day = DAYS[index];
  if (!day) return null;
  const total = formatSwimDistance(workout.totalLengths, workout.snapshot.course);
  const pool = workout.snapshot.course;
  return {
    day, date, title: `${swimPurpose(source || swimFocusTitle(workout.focus))} · ${total}`, minutes: minutesOf(workout, metresPerMinute, definition),
    ...(pool.unit === "m" ? { metres: Math.round(workout.totalLengths * pool.numerator / pool.denominator) } : {}),
    intensity: workout.snapshot.versions.generator === SWIM_COURSE_VERSION ? intensityOfSwim(workout) : INTENT[String(definition["intent"])] ?? intensityOfSwim(workout), lines,
  };
}

/**
 * The swims the athlete's own swimming plan has in a week, from their export: those of the one active plan that covers the week, still to be done (scheduled or started) on a day that has not gone by. The swimming module writes
 * and progresses them, so what they are is its to say and the coach reads them. A row that is damaged is left out. With no active plan covering the week the result is null, and the coach lays out the swims it would
 * have laid out.
 */
export function swimPlanWeek(raw: Record<string, unknown>, weekStart: string, today: string, intake: Row = {},
  retain?: Pick<LayoutFacts, "unavailable" | "sessionLimits">): SwimPlanWeek {
  const end = addDaysToYmd(weekStart, 6);
  const plans = rowsOf(raw["swim_plans"]).filter((plan) => plan["status"] === "active" && typeof plan["id"] === "string"
    && typeof plan["started_on"] === "string" && typeof plan["ends_on"] === "string" && plan["started_on"] <= end && plan["ends_on"] >= weekStart);
  if (plans.length === 0) return null;
  const ids = new Set(plans.map((plan) => plan["id"]));
  const from = today > weekStart ? today : weekStart;
  const rules = watchRulesFromIntake(intake);
  const metresPerMinute = elapsedPoolPace(raw, rules);
  const sessions = rowsOf(raw["swim_workouts"]).flatMap((row) => {
    const date = row["scheduled_date"];
    if (!ids.has(row["plan_id"]) || typeof date !== "string" || date < from || date > end) return [];
    if (row["status"] !== "scheduled" && row["status"] !== "started") return [];
    try {
      const swim = swimOf(row, weekStart, metresPerMinute);
      if (swim && retain && typeof row.id === "string" && typeof row.revision === "number") {
        const unavailable = unavailableOn(retain.unavailable, "swim", date);
        const limit = limitOn(retain.sessionLimits, "swim", swim.day, date);
        if (unavailable || (limit !== null && (swim.minutes === null || swim.minutes > limit))) {
          swim.retainedSwim = { id: row.id, revision: row.revision, unavailable, limit };
        }
      }
      return swim ? [swim] : [];
    } catch {
      return [];
    }
  }).sort((a, b) => a.date.localeCompare(b.date));
  return { sessions };
}

/** The same pool time the layout will reserve, not a new target or evidence of completion. */
export function scheduledSwims(raw: Row, start: string, today: string, intake: Row) {
  return Array.from({ length: DETAIL_WEEKS }, (_, i) => addDaysToYmd(start, 7 * i)).flatMap((weekStart) =>
    swimPlanWeek(raw, weekStart, today, intake)?.sessions.map(({ date, minutes, metres, intensity }) =>
      ({ date, estimatedMinutes: minutes, metres, intensity })) ?? []);
}

/**
 * The swims of a swimming plan the coach proposed and the athlete has not accepted yet, in the week, from the module's own preview of it: those on a day that has not gone by. They are what the plan's swims in the week will be once the plan is
 * accepted, which is when the week is, so the layout is made around them as it is around an active plan's. Null when the plan does not reach the week and so the coach lays the swims out itself. A swim is as hard as the hardest effort of its
 * main set, kept with the preview when it was made; a plan kept before that was, and its swims are moderate.
 */
export function proposedSwimWeek(plan: Pick<StoredSwimPlan, "preview" | "sessionMinutes" | "start">, weekStart: string, today: string): SwimPlanWeek {
  const end = addDaysToYmd(weekStart, 6);
  const swims = plan.preview.weeks.flatMap((week) => week.swims);
  if (plan.start > end || !plan.preview.weeks.some((week) => week.startDate <= end && addDaysToYmd(week.startDate, 6) >= weekStart)) return null;
  const from = today > weekStart ? today : weekStart;
  const sessions = swims.flatMap((swim): PlanSwim[] => {
    if (swim.date < from || swim.date > end) return [];
    const day = DAYS[daysBetweenYmd(weekStart, swim.date)];
    const read = readSteps(swim.lines.slice(0, MAX_STEPS));
    if (!day || !("steps" in read) || !read.steps || read.steps.length === 0) return [];
    return [{ day, date: swim.date, title: `${swimPurpose(swim.title)} · ${swim.total}`, minutes: Math.min(MAX_SESSION_MINUTES, Math.max(MIN_SESSION_MINUTES, swim.minutes ?? plan.sessionMinutes)), intensity: swim.intensity ?? "moderate", lines: read.steps, ...(swim.metres ? { metres: swim.metres } : {}) }];
  }).sort((a, b) => a.date.localeCompare(b.date));
  return { sessions };
}

/**
 * A layout draft with the swimming plan's swims in it: any swim the coach wrote is left out, since the plan sets them, and each of the plan's goes on its day as a session the plan sets, held and carrying its lines. The mark is
 * put on here and never read from what the coach wrote. With no plan covering the week the draft is as it was.
 */
export function withSwimPlan(draft: DraftLayout, plan: SwimPlanWeek): DraftLayout {
  if (!plan) return draft;
  const days: Record<string, DraftSession[]> = {};
  for (const [name, sessions] of Object.entries(draft.days)) days[name] = sessions.filter((session) => session.modality !== "swim");
  for (const swim of plan.sessions) {
    days[swim.day] = [...(days[swim.day] ?? []), { modality: "swim", title: swim.title, ...swimReservation(swim.minutes), intensity: swim.intensity, held: true, setBy: "swim_plan", steps: swim.lines,
      ...(swim.retainedSwim && { retainedSwim: swim.retainedSwim }),
      ...(swim.metres ? { metres: swim.metres } : {}) }];
  }
  const evidence = draft.evidence?.flatMap((entry) => {
    if (!entry.field.startsWith("days.")) return [entry];
    const [, day, index] = entry.field.split(".");
    const session = day && draft.days[day]?.[Number(index)];
    if (!day || !session || session.modality === "swim") return [];
    return [{ ...entry, field: `days.${day}.${days[day]!.indexOf(session)}.note` }];
  });
  return { ...draft, days, ...(evidence ? { evidence } : {}) };
}
