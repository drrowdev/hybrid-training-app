import { z } from "zod/v4";
import { ProposalError } from "./proposal-repair";
import { addDaysISO, daysBetweenISO, SWIM_EFFORTS, weekdayOfISO } from "../../../packages/domain/src/swimming";
import { suggestedGoal } from "./goal-suggestion";
import { namedDates } from "./named-dates";
import { progressionMargin, sessionLimitOn, weeklySportMinutes } from "../../../packages/domain/src/training-schedule";
import { lift, liftDone, liftShort, loadableMaxes, loading, positionFor, positions, prescribeLifts, sameLifts, type LiftChoice } from "./strength";

const date = z.iso.date();
const text = z.string().trim().min(1);
const duration = z.number().int().positive();
export const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const external = z.strictObject({ sport: text, days: z.array(z.enum(days)), minutes: duration.nullable() });
const set = z.object({ exercise: text, reps: z.number().positive(), kg: z.number().nonnegative().optional() });
export const recordedSet = set.partial({ reps: true }).extend({
  seconds: z.number().positive().optional(), metres: z.number().positive().optional(),
  rpe: z.number().min(0).max(10).optional(),
}).refine(s => s.reps !== undefined || s.seconds !== undefined || s.metres !== undefined || s.kg !== undefined);
export type RecordedSet = z.infer<typeof recordedSet>;
const history = z.object({
  mayBeSetSpan: z.literal(true).optional(),
  /** The athlete gave these minutes; the log recorded none. */
  statedTime: z.literal(true).optional(),
  date, sport: text, minutes: z.number().positive().nullable(), metres: z.number().nonnegative().optional(),
  reportedResult: z.strictObject({
    competition: z.boolean(), finishSeconds: z.number().nonnegative().optional(),
    splits: z.array(z.strictObject({ label: text, seconds: z.number().nonnegative() })),
  }).optional(),
  watch: z.strictObject({
    intervals: z.strictObject({
      repeats: duration, workSeconds: z.number().positive().optional(), workMetres: z.number().positive().optional(),
      recoverySeconds: z.number().positive().optional(),
    }).optional(),
    recordedSeconds: z.number().positive().optional(), movingSeconds: z.number().positive().optional(),
    poolLengthM: z.number().positive().optional(), openWater: z.literal(true).optional(),
    averageWatts: z.number().positive().optional(), ascentM: z.number().nonnegative().optional(),
  }).optional(),
  effort: z.number().optional(), unverifiedLogRpe: z.number().min(0).max(10).optional(),
  sets: z.array(recordedSet.extend({ accessory: z.literal(true).optional() })).optional(),
  /** Main sets of this session the athlete skipped: not done, and no part of sets. */
  skippedMain: z.array(z.strictObject({ exercise: text, sets: duration })).optional(),
  /** Cardio blocks logged inside a strength or mixed session: part of it, not more training. */
  blocks: z.array(z.strictObject({ name: text, metres: z.number().positive().optional(), seconds: z.number().positive().optional() })).optional(),
  /** A log and a recording of one day and similar length that may be the same workout. Both are counted. */
  maybeRecorded: z.strictObject({ time: text, ref: text.optional() }).optional(),
  /** From the recording's own activity type. Absent means unknown, not outdoors. */
  setting: z.enum(["indoor", "off-road"]).optional(),
  /** Totals the watch counted on a strength recording. Not sets the athlete confirmed; where sets are listed too, the same lifting. */
  watchStrength: z.strictObject({
    activeSets: duration.optional(), totalSets: duration.optional(), totalReps: duration.optional(),
  }).optional(),
  refs: z.array(text).min(1).optional(), time: text.optional(),
});
export const maxSource = z.enum(["entered", "derived_amrap", "derived_rpe", "scheduled_progression"]);
export const historyWeeks = 12;
const priority = z.enum(["A", "B", "C"]);
export const evidence = z.strictObject({
  asOf: date,
  live: z.literal(true).optional(),
  goals: z.array(z.object({
    title: text, date: date.nullable(), sport: text, distanceKm: z.number().positive().optional(),
    statedPriority: priority.optional(), statedExpectedMinutes: duration.optional(),
    eventRecord: z.strictObject({
      priority: priority.optional(), targetDistanceKm: z.number().positive().optional(), targetTime: text.optional(),
      paceSecPerKm: duration.optional(), avgPowerW: duration.optional(), targetTotalKg: z.number().positive().optional(),
      targetLiftsKg: z.strictObject({
        squat: z.number().positive().optional(), bench: z.number().positive().optional(), deadlift: z.number().positive().optional(),
      }).optional(),
    }).optional(),
    startsOn: date.optional(), blockThrough: date.optional(), targetOnly: z.literal(true).optional(),
    statedOn: date.optional(),
    course: z.object({
      distance: text, swimMetres: z.number().positive(), rideKm: z.number().positive(), runKm: z.number().positive(), from: text,
    }).optional(),
  })),
  recentEvents: z.array(z.object({
    title: text, date, sport: text, completion: z.enum(["unknown", "marked complete", "reported finish"]),
  })).optional(),
  weeklyLimit: duration.nullable(),
  fixedMinutes: z.record(text, z.number().positive()).optional(),
  preferences: z.array(text),
  external: z.array(external),
  absences: z.array(z.object({ modality: text.optional(), from: date, until: date })),
  limits: z.array(z.object({ modality: text, maxMinutes: z.number().positive(), days: z.array(z.enum(days)).optional(), from: date.optional(), until: date.optional() })),
  allowsDoubles: z.boolean().nullable(),
  limitations: z.array(text),
  bookings: z.array(z.object({
    date, sport: text, title: text, minutes: duration.nullable(), id: z.uuid().optional(),
    bookingRef: z.string().length(64).optional(), timeBasis: z.enum(["estimated", "stated"]).optional(),
    plannedMain: z.array(z.strictObject({ effort: z.enum(SWIM_EFFORTS), distance: text })).optional(),
  })),
  maxes: z.array(z.object({
    exercise: text, kg: z.number().positive(), loadable: z.literal(true).optional(),
    source: maxSource.optional(), updatedOn: date.optional(),
  })),
  history: z.array(history),
});
export type Evidence = z.infer<typeof evidence>;
export const sports = ["run", "bike", "swim", "strength", "hyrox"] as const;
export const labels = { run: "Run", bike: "Ride", swim: "Swim", strength: "Strength", hyrox: "HYROX" };
export const session = z.strictObject({
  id: z.uuid().optional(),
  day: z.enum(days), sport: z.enum(sports), title: text, minutes: duration,
  purpose: text, steps: z.array(text).min(1),
  stepMinutes: z.array(duration).optional(),
  lifts: z.array(lift).min(1).optional(),
});
export type Session = z.infer<typeof session>;
export function timingsFit(steps: readonly string[], timing: number[], minutes: number) {
  return timing.length === steps.length && timing.reduce((sum, n) => sum + n, 0) === minutes;
}
const phaseSport = z.strictObject({
  sport: z.enum(sports), sessions: duration, minutes: duration, longestMinutes: duration, intensity: text,
});
const exampleWeek = z.strictObject({
  sports: z.array(phaseSport), checkpoint: text,
});
export function checkOutlook({ sports }: z.infer<typeof exampleWeek>, ctx: z.RefinementCtx) {
  const seen = new Set<string>();
  for (const [i, row] of sports.entries()) {
    const { sport, minutes, sessions, longestMinutes } = row;
    if (seen.has(sport)) ctx.addIssue({ code: "custom", path: ["sports", i], message: `Combine the ${sport} sessions into one row.` });
    seen.add(sport);
    if (longestMinutes + sessions - 1 > minutes || longestMinutes * sessions < minutes) {
      ctx.addIssue({ code: "custom", path: ["sports", i, "longestMinutes"], message: "The longest workout must fit the weekly total and session count." });
    }
  }
}
export const outlook = exampleWeek.superRefine(checkOutlook);
export type Outlook = z.infer<typeof outlook>;

export const bridgeTerms = z.strictObject({
  sport: session.shape.sport, maxStepMinutes: duration, easierWeeks: z.int().nonnegative(),
});
const approvedBridge = bridgeTerms.extend({ after: date, fromMinutes: duration });
const savedOutlook = exampleWeek.extend({ bridge: approvedBridge.optional() }).superRefine(checkOutlook);

export const plan = z.strictObject({
  // Previous approvals may predate the phase outlook. Only newly generated phases require it.
  phases: z.array(z.strictObject({ through: date, focus: text, rationale: text, outlook: savedOutlook.optional() })).min(1),
  block: text, reassess: text, sessions: z.array(session),
  loading: loading.optional(),
  revision: z.strictObject({
    scope: z.enum(["block", "season"]), reason: text, weeks: z.array(date).min(1), blockThrough: date,
  }).optional(),
});
export type Plan = z.infer<typeof plan>;
export const followUp = text.max(360).nullable();
export const performanceSource = z.strictObject({ date, sport: session.shape.sport });
export const suggestedAction = z.enum(["plan", "adjust", "next"]);
export type SuggestedAction = z.infer<typeof suggestedAction>;
export const discussionOptions = {
  suggestActions: z.literal(true).optional(), suggestGoal: z.literal(true).optional(), fromDiscussion: z.literal(true).optional(),
  daysEdited: z.literal(true).optional(),
};
/** The coach's reading of the athlete's own message: whether it should outlast recent chat, and
 * which earlier statements (by position in the journal) it makes out of date. */
const statementMemory = { lasting: z.literal(true).optional(), replaces: z.array(z.int().nonnegative()).optional() };
export const reply = z.strictObject({ message: text, proposal: plan.nullable(), followUp: followUp.optional(),
  performance: performanceSource.optional(), suggestedAction: suggestedAction.optional(), suggestedGoal: suggestedGoal.optional(),
  memory: z.strictObject(statementMemory).optional() });
export type Reply = z.infer<typeof reply>;
export const result = z.strictObject({
  session, minutes: z.number().int().nonnegative(), effort: z.number().int().min(1).max(10).nullable(),
  feedback: z.string().trim().max(1200), sets: z.array(recordedSet),
  checked: z.array(z.number().int().nonnegative()).optional(),
});
export type Result = z.infer<typeof result>;
export const actions = ["discuss", ...suggestedAction.options] as const;
export type Action = typeof actions[number];
const availability = z.array(z.enum(days));
const closedWeek = z.strictObject({ week: date, plan, results: z.array(result) });
const decision = z.strictObject({
  week: date, proposal: plan, reason: text.optional(), outcome: z.enum(["accepted", "declined", "superseded"]),
});
const message = z.strictObject({
  role: z.enum(["coach", "athlete", "decision"]), text, week: date.optional(), action: z.enum(actions).optional(),
  withdrawn: z.boolean().optional(), ...statementMemory,
});
const question = z.strictObject({ text, week: date, action: z.enum(actions), performance: performanceSource.optional() });
export const skippedWorkout = z.strictObject({ sessionId: z.uuid(), reason: result.shape.feedback });
const openDraft = z.strictObject({ week: date, available: availability, reason: text,
  stale: z.literal(true).optional(), daysChanged: z.literal(true).optional(), daysEdited: z.literal(true).optional(),
  held: z.array(text).optional() });
export const journal = z.strictObject({
  week: date, accepted: plan.nullable(), pending: plan.nullable(),
  approvedGoals: evidence.shape.goals.optional(),
  available: availability, regularDays: availability.optional(), daysConfirmed: z.literal(true).optional(), reminders: z.array(text),
  reminderExpiry: z.array(z.strictObject({ line: text, until: date })).optional(),
  draft: openDraft.optional(),
  /** The following week's approval or proposal, set aside while this week's workouts are changed. */
  later: z.strictObject({ pending: plan.nullable(), draft: openDraft.optional(), regular: availability,
    goals: evidence.shape.goals.optional(), approved: closedWeek.optional(), available: availability.optional() }).optional(),
  delegated: z.array(text),
  results: z.array(result),
  messages: z.array(message),
  archive: z.array(closedWeek).default([]),
  decisions: z.array(decision).default([]),
  question: question.extend({ available: availability.optional(), daysEdited: z.literal(true).optional() }).optional(),
  answers: z.array(question.extend({ answer: text })).default([]),
  reviewDue: z.boolean().optional(),
  skips: z.array(skippedWorkout).optional(),
  links: z.array(z.strictObject({ sessionId: z.uuid(), refs: z.array(text).min(1), feedback: result.shape.feedback.optional() })).default([]),
  /** Durations the athlete has given for logs recorded without one. */
  times: z.array(z.strictObject({ refs: z.array(text).min(1), minutes: z.int().min(1).max(1440) })).optional(),
  /** Whether a prescribed lift was done, for a workout whose record holds no sets of it. */
  liftChecks: z.array(z.strictObject({ sessionId: z.uuid(), exercise: text, done: z.boolean() })).optional(),
});
export type Journal = z.infer<typeof journal>;
export const sessionDate = (week: string, day: Session["day"]) => addDaysISO(week, days.indexOf(day));
export const sameSession = (a: Session, b: Session) => a.day === b.day && a.sport === b.sport &&
  a.title === b.title && a.minutes === b.minutes && a.purpose === b.purpose && sameLifts(a.lifts, b.lifts) &&
  a.steps.length === b.steps.length && a.steps.every((step, i) => step === b.steps[i] && a.stepMinutes?.[i] === b.stepMinutes?.[i]);
export const completed = (state: Journal, item: Session) => state.results.find(r => sameSession(r.session, item));
export const order = (a: Session, b: Session) => days.indexOf(a.day) - days.indexOf(b.day);

export function weekOf(date: string) {
  return addDaysISO(date, -((weekdayOfISO(date) + 6) % 7));
}

export const nextCalendarWeek = (today: string) => addDaysISO(weekOf(today), 7);

/** Weeks are named from the athlete's own calendar, never from which week is stored next. */
export function weekName(week: string, today: string) {
  if (week === weekOf(today)) return "This week";
  if (week === nextCalendarWeek(today)) return "Next week";
  if (week === addDaysISO(weekOf(today), -7)) return "Previous week";
  return undefined;
}

/** Accepting the next week moves today's approval into the archive, not out of the schedule. */
export function thisWeeksApproval(state: Journal, athlete: Evidence) {
  if (!athlete.live || state.week <= athlete.asOf) return;
  const week = weekOf(athlete.asOf);
  const approved = state.archive.find(w => w.week === week);
  if (!approved) return;
  // Archived weeks retain the approved days, not the full one-off availability selection.
  const { plan, results } = approved;
  const view = { ...state, week, accepted: plan, results, available: plan.sessions.map(s => s.day) };
  return { week, plan, warning: remainingConflict(athlete, view, plan) };
}

export function start(athlete: Pick<Evidence, "asOf">): Journal {
  const week = addDaysISO(weekOf(athlete.asOf), 7);
  return { week, accepted: null, pending: null, available: [...days], reminders: [], delegated: [], results: [], messages: [], archive: [], decisions: [], answers: [], links: [] };
}

const trial = z.strictObject({
  format: z.literal("head-coach-trial/v1"), athlete: evidence, week: date,
  delegated: z.array(z.enum(sports)), message: text, proposal: plan,
});

/** A trial can propose a week, never supply an approval, a workout result or a statement by the athlete. */
export function openTrainingFile(value: unknown) {
  const file = z.union([evidence, trial]).parse(value);
  if (("format" in file ? file.athlete : file).live) throw Error("Open the signed-in Coach to use live training.");
  if (!("format" in file)) return { athlete: file, state: start(file) };
  const { athlete, week, delegated, proposal, message } = file;
  const state = start(athlete);
  if (week !== state.week) throw Error("This proposal belongs to a different week.");
  if (delegated.some(sport => !athlete.external.some(p => p.sport === sport)))
    throw Error("The outside workouts don’t match this record.");
  state.delegated = delegated;
  const conflict = seasonConflict(athlete, state, proposal.phases);
  if (conflict) throw Error(conflict);
  state.pending = checkProposal(athlete, state, proposal);
  state.draft = { week, available: state.available, reason: message };
  state.messages.push({ role: "coach", text: message, week, action: "plan" });
  return { athlete, state };
}

export function booked(athlete: Evidence, week: string) {
  return athlete.bookings.filter(b => b.date >= week && b.date <= addDaysISO(week, 6));
}

export function outside(athlete: Evidence, state: Journal) {
  return athlete.external.filter(p => !state.delegated.includes(p.sport));
}

export function observations(athlete: Evidence, week: string) {
  if (!athlete.live) return [];
  const end = addDaysISO(week, 6);
  return athlete.history.filter(s => s.date >= week && s.date <= end && s.date <= athlete.asOf);
}

type Observation = Evidence["history"][number];
function sharesSource(work: Observation, link: { refs: string[] }) {
  return work.refs?.some(ref => link.refs.includes(ref)) ?? false;
}

/** A confirmation naming both rows of an uncertain pair says they are one workout: the recording. */
export function joinConfirmed<T extends Evidence>(athlete: T, state: Journal): T {
  let history = athlete.history;
  for (const log of athlete.history) {
    const ref = log.maybeRecorded?.ref;
    const recording = ref ? history.find(s => s.refs?.includes(ref)) : undefined;
    if (!recording || !state.links.some(l => sharesSource(log, l) && sharesSource(recording, l))) continue;
    const joined: Observation = {
      ...(recording.effort === undefined && log.effort !== undefined && { effort: log.effort }),
      ...recording, refs: [...recording.refs!, ...log.refs!],
    };
    history = history.flatMap(s => s === log ? [] : [s === recording ? joined : s]);
  }
  return history === athlete.history ? athlete : { ...athlete, history };
}

/** A log without a duration takes the athlete's stated one. With `estimates`, one they confirmed as a
 * planned workout takes its planned time. Either applies only while it names exactly one log: after
 * sources split or fuse, the time is unknown again. */
export function withTimes<T extends Evidence>(recorded: T, state: Journal, estimates = true): T {
  if (!recorded.live) return recorded;
  const athlete = joinConfirmed(recorded, state);
  const planned = [{ week: state.week, plan: state.accepted }, ...state.archive];
  const history = athlete.history.map(log => {
    if (log.minutes !== null || !log.refs?.length) return log;
    const [stated, ...others] = state.times?.filter(t => sharesSource(log, t)) ?? [];
    if (stated) return !others.length && athlete.history.filter(s => sharesSource(s, stated)).length === 1
      ? { ...log, minutes: stated.minutes, statedTime: true as const } : log;
    const link = estimates && state.links.find(l => sharesSource(log, l));
    if (!link) return log;
    for (const { week, plan } of planned) {
      const item = plan?.sessions.find(s => s.id === link.sessionId);
      if (item && linkedWorkout(athlete, state, week, item) === log)
        return { ...log, minutes: item.minutes, mayBeSetSpan: true as const };
    }
    return log;
  });
  return { ...athlete, history };
}

/** `null` removes an earlier statement. A recorded duration can't be replaced. */
export function stateTime(athlete: Evidence, state: Journal, ref: string, minutes: number | null): Journal {
  const log = athlete.live && athlete.history.find(s => s.refs?.includes(ref));
  if (!log || !log.refs || (log.minutes !== null && !log.statedTime))
    throw Error("This activity already has a duration or is no longer in your record.");
  const times = (state.times ?? []).filter(t => !sharesSource(log, t));
  if (minutes !== null) times.push({ refs: log.refs, minutes });
  return recheckRecord(athlete, { ...state, times }, false);
}

export function workoutLink(state: Journal, item: Session) {
  return state.links.find(l => l.sessionId === item.id);
}

/** A later watch sync may fuse or split sources. A confirmation is usable only while one-to-one. */
export function linkedWorkout(athlete: Evidence, state: Journal, week: string, item: Session) {
  const link = workoutLink(state, item);
  if (!athlete.live || !link) return;
  // Count sources before filtering by week or sport: a split can change either.
  const matches = joinConfirmed(athlete, state).history.filter(s => s.date <= athlete.asOf && sharesSource(s, link));
  const hit = matches[0];
  if (!hit || matches.length !== 1 || hit.sport !== item.sport || weekOf(hit.date) !== week) return;
  return state.links.some(l => l !== link && sharesSource(hit, l)) ? undefined : hit;
}

export function matchChoices(athlete: Evidence, state: Journal, week: string, item: Session) {
  if (skipped(state, item)) return [];
  return observations(athlete, week).filter(s => s.sport === item.sport && s.refs?.length &&
    !state.links.some(l => sharesSource(s, l)));
}

function approvedWorkout(athlete: Evidence, state: Journal, sessionId: string) {
  const weeks = [...state.archive, { week: state.week, plan: state.accepted }];
  const week = weeks.find(w => w.plan?.sessions.some(s => s.id === sessionId));
  const item = week?.plan?.sessions.find(s => s.id === sessionId);
  if (!athlete.live || !week || !item) throw Error("This workout is no longer in the plan.");
  return { week: week.week, item };
}

export function skipped(state: Journal, item: Session) {
  return state.skips?.find(s => s.sessionId === item.id);
}

export function canReportSkip(athlete: Evidence, state: Journal, week: string, item: Session) {
  return !!athlete.live && !!item.id && sessionDate(week, item.day) <= athlete.asOf && !workoutLink(state, item);
}

/** A missed prescription is a statement, never an activity or a simulated result. */
export function reportSkip(athlete: Evidence, state: Journal, sessionId: string, reason: string | null): Journal {
  const { week, item } = approvedWorkout(athlete, state, sessionId);
  const undo = reason === null;
  if (!canReportSkip(athlete, state, week, item) || !!skipped(state, item) !== undo)
    throw Error("This workout is no longer available to mark as skipped.");
  const skips = (state.skips ?? []).filter(s => s.sessionId !== sessionId);
  if (reason !== null) skips.push(skippedWorkout.parse({ sessionId, reason }));
  return { ...refreshRecord(state, true), skips };
}

export function noteWorkout(athlete: Evidence, state: Journal, sessionId: string, value: string | null): Journal {
  const { week, item } = approvedWorkout(athlete, state, sessionId);
  const link = workoutLink(state, item);
  if (!link || !linkedWorkout(athlete, state, week, item)) throw Error("Check the workout match before adding a note.");
  const feedback = value === null ? undefined : result.shape.feedback.min(1).parse(value);
  if (feedback === link.feedback) return state;
  const updated = { sessionId, refs: link.refs, ...(feedback && { feedback }) };
  return { ...refreshRecord(state, true), links: state.links.map(l => l === link ? updated : l) };
}

export function matchWorkout(athlete: Evidence, state: Journal, sessionId: string, ref: string | null): Journal {
  const { week, item } = approvedWorkout(athlete, state, sessionId);
  const links = state.links.filter(l => l.sessionId !== sessionId);
  if (ref === null) {
    if (links.length === state.links.length) throw Error("This workout has no confirmed result.");
  } else {
    const selected = matchChoices(athlete, state, week, item).filter(s => s.refs?.includes(ref));
    if (links.length !== state.links.length || selected.length !== 1 || !selected[0]?.refs)
      throw Error("Choose an unmatched result for this workout.");
    links.push({ sessionId, refs: selected[0].refs });
  }
  return { ...refreshRecord(state, true), links };
}

/** A corrected or added log keeps a draft that still passes the checks approval runs (DC-K4). */
export function recheckRecord(athlete: Evidence, state: Journal, newResults: boolean): Journal {
  // A held week's proposal is checked once it is back; a failing change to this week says nothing about it.
  if (state.pending && !state.draft?.stale && !proposalIsCurrent(state, athlete))
    return { ...refreshRecord(state, newResults), ...(state.later && { later: state.later }) };
  // New history alone is information. reviewReady finds the conflicts and the ended week.
  return state;
}

/** A change the athlete made retires the open proposal, and one held for a later week. */
export function refreshRecord(state: Journal, newResults: boolean): Journal {
  const held = state.later?.draft;
  if (held && !held.stale) state = { ...state, later: { ...state.later!, draft: { ...held, stale: true } } };
  if (!state.pending || state.draft?.stale) return newResults ? { ...state, reviewDue: true } : state;
  const draft = state.draft ?? { week: state.week, available: state.available, reason: "Earlier proposal" };
  return { ...state, draft: { ...draft, stale: true }, ...(newResults && { reviewDue: true }) };
}

export function pastDay(athlete: Evidence, week: string, day: Session["day"]) {
  return !!athlete.live && sessionDate(week, day) < athlete.asOf;
}

/** Sports the calendar leaves open on a day, before counting what was logged there.
 * A planned workout in one of them can still be changed or moved. */
export function calendarSports(athlete: Evidence, state: Journal, day: Session["day"]) {
  const date = sessionDate(state.week, day);
  if (pastDay(athlete, state.week, day)) return [];
  const held = athlete.bookings.filter(b => b.date === date);
  const other = outside(athlete, state);
  const recorded = state.results.filter(r => r.session.day === day);
  if (!state.available.includes(day)) return [];
  if (athlete.allowsDoubles === false && (held.length || other.some(p => p.days.includes(day)) || recorded.some(r => r.minutes))) return [];
  return sports.filter(sport => !other.some(p => p.sport === sport) &&
    !state.accepted?.sessions.some(s => s.day === day && s.sport === sport && (skipped(state, s) || linkedWorkout(athlete, state, state.week, s))) &&
    !held.some(b => b.sport === sport) && !recorded.some(r => r.session.sport === sport) &&
    !athlete.absences.some(a => (!a.modality || a.modality === sport) && a.from <= date && date <= a.until));
}

/** Sports that can take a workout on a day. With no doubles, logged activity fills the day.
 * Otherwise a log rules out adding its sport, but not changing a workout already planned. */
export function optionsForDay(athlete: Evidence, state: Journal, day: Session["day"]) {
  const date = sessionDate(state.week, day);
  const observed = observations(athlete, state.week).filter(s => s.date === date);
  const open = calendarSports(athlete, state, day);
  if (!observed.length) return open;
  if (athlete.allowsDoubles === false) return [];
  const drafted = !state.draft || state.draft.week === state.week ? state.pending?.sessions ?? [] : [];
  const planned = new Set([...state.accepted?.sessions ?? [], ...drafted].filter(s => s.day === day).map(s => s.sport));
  return open.filter(sport => planned.has(sport) || !observed.some(s => s.sport === sport));
}

export function loggedMinutes(athlete: Evidence, observed: Evidence["history"], results: Result[]) {
  const logged = athlete.live ? observed : results;
  return logged.reduce((sum, s) => sum + (s.minutes ?? 0), 0);
}

type Opening = { week: string; maxMinutes: number | null };

// Analysis window only: never shorten the athlete's season or allocate training outside it.
export const analysisWeeks = 104;
export const goalSports = (goal: Evidence["goals"][number]) =>
  goal.sport === "triathlon" ? ["swim", "bike", "run"] : [goal.sport];

/** An event takes its week. A C event in another sport leaves the week for the rest. */
export function eventWeeks(athlete: Evidence, sport: Session["sport"]) {
  return new Set(athlete.goals.flatMap(g => g.date && !g.targetOnly &&
    ((g.statedPriority ?? g.eventRecord?.priority) !== "C" || goalSports(g).includes(sport)) ? [weekOf(g.date)] : []));
}

/** What the weekly limit leaves for one more outing beside recorded work, bookings and other standing commitments. */
function weeklyRoom(athlete: Evidence, state: Journal, week: string, sport: Session["sport"], without?: Evidence["bookings"][number]) {
  if (athlete.weeklyLimit === null) return Infinity;
  const accounted = new Map<string, number>();
  const recorded = observations(athlete, week).length ? observations(withTimes(athlete, state), week) : [];
  for (const b of [...booked(athlete, week).filter(b => b !== without), ...recorded])
    accounted.set(b.sport, (accounted.get(b.sport) ?? 0) + (b.minutes ?? 0));
  const { [sport]: _, ...fixed } = athlete.fixedMinutes ?? {};
  return athlete.weeklyLimit - weeklyTime(accounted, outside(athlete, state), fixed).minutes;
}

export function openings(athlete: Evidence, state: Journal) {
  const external = outside(athlete, state);
  const calendar = new Map<string, ReadonlySet<Session["sport"]>>();
  const choicesFor = (week: string, day: Session["day"]) => {
    const date = sessionDate(week, day);
    const cached = calendar.get(date);
    if (cached) return cached;
    const target = week === state.week ? state :
      { ...state, week, available: state.regularDays ?? state.available, accepted: null, results: [] };
    const choices = new Set(optionsForDay(athlete, target, day));
    calendar.set(date, choices);
    return choices;
  };
  return (sport: Session["sport"], from: string, through: string) => {
    if (daysBetweenISO(state.week, through) >= 7 * analysisWeeks || external.some(e => e.sport === sport)) return null;
    const weeks: Opening[] = [];
    const first = from > state.week ? from : state.week;
    const monday = weekOf(first);
    const span = daysBetweenISO(monday, through);
    const events = eventWeeks(athlete, sport);
    for (let offset = 0; offset <= span; offset += 7) {
      const week = addDaysISO(monday, offset);
      if (events.has(week)) continue;
      const available = week === state.week ? state.available : state.regularDays ?? state.available;
      let longest = 0;
      for (const day of available) {
        const date = sessionDate(week, day);
        if (date < first || date > through || !choicesFor(week, day).has(sport)) continue;
        longest = Math.max(longest, Math.floor(sessionLimitOn(athlete.limits, sport, day, date) ?? Infinity));
        if (longest === Infinity) break;
      }
      longest = Math.min(longest, weeklyRoom(athlete, state, week, sport));
      if (longest > 0) weeks.push({ week, maxMinutes: longest === Infinity ? null : longest });
    }
    return weeks;
  };
}

/** Coming weeks with no opening, apart from event weeks. The week being planned is not counted. */
export function blockedWeeks(athlete: Evidence, week: string, from: string, through: string, open: Opening[]) {
  const usable = new Set([...open.map(o => o.week),
    ...athlete.goals.flatMap(g => g.date && !g.targetOnly ? [weekOf(g.date)] : [])]);
  let blocked = 0;
  for (let monday = weekOf(from > week ? from : week); monday <= through; monday = addDaysISO(monday, 7))
    if (monday > week && !usable.has(monday)) blocked++;
  return blocked;
}

/** A booking may cover the outing. It isn't an extra free day or a completed step. */
export function approvedMargin(athlete: Evidence, state: Journal, terms: z.infer<typeof approvedBridge>,
  from: number, to: number, through: string, weeks: Opening[]) {
  const { week } = state;
  const start = addDaysISO(weekOf(terms.after), 7);
  const elapsed = Math.max(0, Math.floor(daysBetweenISO(start, week) / 7));
  const held = new Map<string, { date: string; minutes: number | null }[]>();
  const room = (all: readonly (number | null)[]) => all.includes(null) ? null : Math.max(0, ...all as number[]);
  for (const { sport, date, minutes } of athlete.bookings) {
    if (sport !== terms.sport || date < start || date < week || date > through) continue;
    const monday = weekOf(date);
    const bookings = held.get(monday) ?? [];
    bookings.push({ date, minutes });
    held.set(monday, bookings);
  }
  // A booking can cover a longer outing than the free days in the same week,
  // but cannot turn it into two progression weeks.
  const open = weeks.map(w => w.maxMinutes);
  const margin = { ...progressionMargin(terms, from, to, open, elapsed, blockedWeeks(athlete, week, start, through, weeks)),
    roomMinutes: room(open) };
  for (const open of weeks) if (open.maxMinutes === null) held.delete(open.week);
  for (const event of eventWeeks(athlete, terms.sport)) held.delete(event);
  if (!held.size) return { ...margin, bookedWeeksToCheck: undefined, includingBookings: undefined };
  const bookedWeeksToCheck = [...held].sort(([a], [b]) => a.localeCompare(b)).map(([week, bookings]) => ({ week, bookings }));
  const possible = new Map(weeks.map(w => [w.week, w.maxMinutes]));
  for (const [monday, bookings] of held) {
    // A duration the athlete stated binds; an estimated one leaves only their limits.
    let best = possible.get(monday) ?? 0;
    for (const booking of booked(athlete, monday)) {
      if (booking.sport !== terms.sport || booking.date < week) continue;
      const day = days[(weekdayOfISO(booking.date) + 6) % 7]!;
      best = Math.max(best, Math.floor(Math.min(sessionLimitOn(athlete.limits, terms.sport, day, booking.date) ?? Infinity,
        weeklyRoom(athlete, state, monday, terms.sport, booking),
        booking.timeBasis === "stated" ? booking.minutes ?? Infinity : Infinity)));
    }
    if (best > 0) possible.set(monday, best === Infinity ? null : best);
  }
  const sorted = [...possible].sort(([a], [b]) => a.localeCompare(b));
  const caps = sorted.map(([, cap]) => cap);
  return { ...margin, bookedWeeksToCheck, includingBookings: { ...progressionMargin(terms, from, to, caps, elapsed,
    blockedWeeks(athlete, week, start, through, sorted.map(([monday, maxMinutes]) => ({ week: monday, maxMinutes })))),
    roomMinutes: room(caps) } };
}

/** Reserve work that is past, skipped or confirmed, without claiming it was completed. */
function fixedWork(athlete: Evidence, state: Journal, s: Session) {
  const date = sessionDate(state.week, s.day);
  return date < athlete.asOf || !!skipped(state, s) || !!linkedWorkout(athlete, state, state.week, s);
}

export function editableSessions(athlete: Evidence, state: Journal) {
  const source = state.pending ?? state.accepted;
  return source?.sessions.flatMap((session, index) => {
    if (athlete.live ? fixedWork(athlete, state, session) : completed(state, session)) return [];
    return [{ ref: `S${index + 1}`, session }];
  }) ?? [];
}

/** The week shows a booked swim instead of an unstarted planned one that day. */
function replacedByBooking(athlete: Evidence, state: Journal, s: Session) {
  const date = sessionDate(state.week, s.day);
  return s.sport === "swim" && !workoutLink(state, s) &&
    athlete.bookings.some(b => b.sport === "swim" && b.date === date);
}

export function total(athlete: Evidence, state: Journal, draft: Pick<Plan, "sessions">) {
  const observed = observations(withTimes(athlete, state), state.week);
  const held = [...booked(athlete, state.week), ...observed];
  const external = outside(athlete, state);
  const accounted = new Map<string, number>();
  for (const s of held) accounted.set(s.sport, (accounted.get(s.sport) ?? 0) + (s.minutes ?? 0));
  for (const s of draft.sessions) {
    if (athlete.live && (fixedWork(athlete, state, s) || replacedByBooking(athlete, state, s))) continue;
    accounted.set(s.sport, (accounted.get(s.sport) ?? 0) + (completed(state, s)?.minutes ?? s.minutes));
  }
  const { minutes, reserved } = weeklyTime(accounted, external, athlete.fixedMinutes);
  const logged = loggedMinutes(athlete, observed, state.results);
  const untimed = held.find(b => b.minutes === null) ?? external.find(p => p.minutes === null);
  const ref = untimed && "refs" in untimed ? untimed.refs?.[0] : undefined;
  return {
    minutes, aboveLimit: athlete.weeklyLimit !== null && minutes > athlete.weeklyLimit,
    unknown: !!untimed, untimed: untimed && { sport: untimed.sport, date: "date" in untimed ? untimed.date : undefined, ...(ref && { ref }) },
    reserved,
    logged, estimated: observed.some(s => s.mayBeSetSpan) || booked(athlete, state.week).some(b => b.timeBasis === "estimated"),
    overrun: athlete.weeklyLimit !== null && logged > athlete.weeklyLimit,
  };
}

export function weeklyTime(accounted: Map<string, number>, external: Evidence["external"], fixedMinutes: Evidence["fixedMinutes"]) {
  let scheduled = 0;
  const reserved: { sport: string; minutes: number; outside: boolean }[] = [];
  const fixed = new Map(Object.entries(fixedMinutes ?? {}));
  const kinds = new Set([...accounted.keys(), ...external.map(p => p.sport), ...fixed.keys()]);
  for (const kind of kinds) {
    const used = accounted.get(kind) ?? 0;
    const program = external.find(p => p.sport === kind);
    const minutes = weeklySportMinutes(used, program?.minutes, fixed.get(kind));
    scheduled += minutes;
    if (minutes > used) reserved.push({ sport: kind, minutes: minutes - used, outside: !!program });
  }
  return { minutes: scheduled, reserved };
}

/** Example weeks inherit standing commitments, not dated bookings or completed workouts. */
export function outlookTime(athlete: Evidence, state: Journal, value: Outlook, through?: string) {
  const accounted = new Map(value.sports.map(row => [row.sport, row.minutes]));
  const past = through !== undefined && through < state.week;
  const external = past ? [] : outside(athlete, state);
  return { ...weeklyTime(accounted, external, past ? undefined : athlete.fixedMinutes),
    unknown: external.some(p => p.minutes === null) };
}

function missingGoalDate(athlete: Evidence, week: string, phases: Plan["phases"]) {
  return athlete.goals.some(g => g.date && g.date >= week && !phases.some(p => p.through === g.date));
}

/** blockThrough ends the first training block, not the ongoing objective. */
export function relevantGoals(goals: Evidence["goals"], from: string) {
  return goals.filter(g => !g.date || g.date >= from);
}

/** Compare the remaining goals, not the order they were read or the passage of a race date. */
export function changedGoals(athlete: Evidence, state: Journal, week = state.week) {
  if (!state.approvedGoals) return;
  const from = athlete.asOf > week ? athlete.asOf : week;
  const previous = relevantGoals(state.approvedGoals, from);
  const key = (goals: Evidence["goals"]) => evidence.shape.goals.parse(goals).map(g => {
    // Before structured distances, the same stated value was already part of the title.
    if (g.distanceKm && g.title.endsWith(` — ${g.distanceKm} km`) &&
        previous.some(old => old.distanceKm === undefined && old.title === g.title && old.date === g.date && old.sport === g.sport))
      delete g.distanceKm;
    return JSON.stringify(g);
  }).sort();
  const before = key(previous);
  const now = key(relevantGoals(athlete.goals, from));
  return before.length !== now.length || before.some((g, i) => g !== now[i]) ? previous : undefined;
}

export function seasonConflict(athlete: Evidence, state: Journal, phases: Plan["phases"], previousGoals?: Evidence["goals"]) {
  if (previousGoals) return "Your goals have changed since you approved this season.";
  if (missingGoalDate(athlete, state.week, phases)) return "The season is missing a goal date.";
  const limit = athlete.weeklyLimit;
  if (limit !== null && phases.some(p => p.through >= state.week && p.outlook && outlookTime(athlete, state, p.outlook).minutes > limit))
    return `An example week exceeds your ${limit}-minute weekly limit.`;
  return exampleConflict(athlete, state, phases)?.message ?? progressionConflict(athlete, state, phases);
}

function progressionConflict(athlete: Evidence, state: Journal, phases: Plan["phases"]) {
  const from = athlete.live && athlete.asOf > state.week ? athlete.asOf : state.week;
  const open = openings(athlete, state);
  // This calendar week's and the planned week's recordings can already have reached a target.
  const lately = [weekOf(athlete.asOf), state.week].flatMap(week => observations(athlete, week));
  for (const phase of phases) {
    const terms = phase.outlook?.bridge;
    if (!terms || terms.after < from) continue;
    const row = phase.outlook?.sports.find(s => s.sport === terms.sport);
    const weeks = open(terms.sport, addDaysISO(weekOf(terms.after), 7), phase.through);
    if (!row || !weeks) continue;
    if (lately.some(s => s.sport === terms.sport && !s.mayBeSetSpan && (s.minutes ?? 0) >= row.longestMinutes)) continue;
    const margin = approvedMargin(athlete, state, terms, terms.fromMinutes, row.longestMinutes, phase.through, weeks);
    const best = margin.includingBookings ?? margin;
    if (best.spareWeeks < 0 || best.limitedToMinutes !== undefined)
      return `${labels[terms.sport]}: the planned progression no longer fits the weeks left through ${phase.through}.`;
  }
  return null;
}

/** An example isn't assigned dates. Reject only if no ordinary week can
 * accommodate it. One-off bookings and this week's edits aren't standing rules. */
function exampleConflict(athlete: Evidence, state: Journal, phases: Plan["phases"]) {
  const single = athlete.allowsDoubles === false;
  if (!single && !athlete.limits.length) return;
  const external = outside(athlete, state);
  const regular = days.filter(day => (state.regularDays ?? state.available).includes(day) &&
    (!single || !external.some(entry => entry.days.includes(day))));
  let start = state.week;
  const next = addDaysISO(state.week, 7);
  for (const [i, phase] of phases.entries()) {
    if (phase.through < start) continue;
    // This week's actual sessions have their own dated check. When there
    // are later weeks, use the constraints that hold across those weeks.
    const from = start < next && phase.through >= next ? next : start;
    start = addDaysISO(phase.through, 1);
    const rows = phase.outlook?.sports.filter(row => !external.some(p => p.sport === row.sport));
    if (!rows?.length) continue;
    const standing = athlete.limits.filter(l => (!l.from || l.from <= from) && (!l.until || l.until >= phase.through));
    if (!placeable(rows, regular, (row, day) => Math.floor(sessionLimitOn(standing, row.sport, day, from) ?? Infinity), single))
      return new ProposalError("session_limit", regular.length
        ? `The example week for the phase through ${phase.through} doesn't fit your limits on your usual open days (${regular.join(", ")}).`
        : "No regular training days are free for the workouts in this example week.", ["proposal", "milestones", i, "outlook"]);
  }
  return undefined;
}

export type ExampleRow = Outlook["sports"][number];

/** Whether every example workout has a day that can hold it. With no doubles, each takes its own. */
export function placeable(rows: ExampleRow[], open: Session["day"][], limit: (row: ExampleRow, day: Session["day"]) => number,
  single: boolean) {
  const fits = (index: number, free: Session["day"][]): boolean => {
    const row = rows[index];
    if (!row) return true;
    if (single && row.sessions > free.length) return false;
    // Each workout takes a positive whole number of minutes.
    const capacities = free.map(day => Math.min(row.longestMinutes, limit(row, day)));
    if (!capacities.includes(row.longestMinutes)) return false;
    if (!single) return fits(index + 1, free);
    // At most seven slots. Try distinct days jointly: two long outings may
    // each fit on Saturday but nowhere else. Do not prescribe any placement.
    for (let mask = 1; mask < (1 << free.length); mask++) {
      const assigned = capacities.filter((_, j) => mask & (1 << j));
      if (assigned.length !== row.sessions || assigned.includes(0) || !assigned.includes(row.longestMinutes)
        || assigned.reduce((sum, m) => sum + m, 0) < row.minutes) continue;
      if (fits(index + 1, free.filter((_, j) => !(mask & (1 << j))))) return true;
    }
    return false;
  };
  return fits(0, open);
}

/** Each lift earns its own wave position, once per approved week. Never pool
 * sets across sessions or count a watch duplicate as a second exposure. */
export function liftProgress(athlete: Evidence, state: Journal, exercise: string) {
  const includes = (s: Session) => s.lifts?.some(l => l.exercise === exercise);
  const current = state.accepted?.loading && state.accepted.sessions.some(includes)
    ? positionFor(state.accepted.loading, exercise) : undefined;
  // Count prescriptions, not elapsed weeks or completed workouts. Weeks
  // without this movement neither add an exposure nor reset the count.
  let consecutiveLighter = current?.recovery ? 1 : 0;
  let last: Journal["archive"][number] | undefined;
  if (!current || current.recovery) {
    for (let i = state.archive.length - 1; i >= 0; i--) {
      const entry = state.archive[i]!;
      if (!entry.plan.loading || !entry.plan.sessions.some(includes)) continue;
      last ??= entry;
      if (!positionFor(entry.plan.loading, exercise).recovery) break;
      consecutiveLighter++;
    }
  }
  const previousKind = consecutiveLighter ? "lighter" : "working";
  if (current) return { ...current, previousStep: current.week, previousKind, consecutiveLighter,
    lastPlannedWeek: state.week, basis: "approved" as const };
  if (!last?.plan.loading) return { week: 1, consecutiveLighter, basis: "initial" as const };
  const { plan, week: lastPlannedWeek, results } = last;
  const { week, recovery } = positionFor(last.plan.loading, exercise);
  const prescribed = plan.sessions.filter(item => item.lifts?.some(l => l.exercise === exercise));
  const answers = prescribed.map(item => liftOutcome(athlete, state, { week: lastPlannedWeek, plan, results }, item, exercise));
  const outcomes = answers.map(a => a.outcome);
  const trained = !recovery && outcomes.every(o => o === "done");
  return {
    week: trained ? week % 6 + 1 : week, previousStep: week, previousKind, consecutiveLighter, lastPlannedWeek,
    basis: recovery ? "lighter" as const
      : trained ? answers.some(a => a.stated) ? "athlete_stated" as const : "completed" as const
      : outcomes.includes("missed") ? "missed" as const : "not_confirmed" as const,
  };
}

type PlannedWeek = { week: string; plan: Plan; results: Result[] };

/** Recorded sets decide when they show the work done or short of it. Missing rows show neither, so then a
 * reported skip or the athlete's own answer does; otherwise the lift stays unknown. Nothing here infers sets. */
export function liftOutcome(athlete: Evidence, state: Journal, { week, plan, results }: PlannedWeek, item: Session, exercise: string) {
  const prescribed = item.lifts!.find(l => l.exercise === exercise)!;
  const logged = (other: Session) => results.find(r => r.minutes > 0 && sameSession(r.session, other));
  const linked = linkedWorkout(athlete, state, week, item);
  const copy = linked && plan.sessions.some(other => other !== item && other.lifts?.some(l => l.exercise === exercise) &&
    logged(other) && sessionDate(week, other.day) === linked.date);
  const records = [logged(item), copy ? undefined : linked].flatMap(r => {
    // An accessory set of the same exercise is not the prescribed lift.
    const sets = r?.sets?.filter(s => s.exercise === exercise && !("accessory" in s && s.accessory));
    return sets?.length ? [sets] : [];
  });
  const recorded = records.some(sets => liftDone(prescribed, sets)) ? "done" as const
    : records.some(sets => liftShort(prescribed, sets)) || linked && !copy && linked.skippedMain?.some(s => s.exercise === exercise)
      ? "missed" as const : undefined;
  const skip = !recorded && skipped(state, item);
  const answered = state.liftChecks?.find(c => c.sessionId === item.id && c.exercise === exercise)?.done;
  return {
    outcome: recorded ?? (skip ? "missed" : answered === undefined ? "unknown" : answered ? "done" : "missed"),
    /** The athlete may answer only where no record or skip already has. */
    open: !recorded && !skip, answered, stated: !recorded && !skip && answered === true,
  };
}

export function confirmLift(athlete: Evidence, state: Journal, sessionId: string, exercise: string, done: boolean | null): Journal {
  const { week, item } = approvedWorkout(athlete, state, sessionId);
  const held = week === state.week ? { plan: state.accepted!, results: state.results } : state.archive.find(w => w.week === week)!;
  if (sessionDate(week, item.day) > athlete.asOf || !item.lifts?.some(l => l.exercise === exercise) ||
    !liftOutcome(athlete, state, { ...held, week }, item, exercise).open)
    throw Error("This lift can no longer be confirmed.");
  const liftChecks = (state.liftChecks ?? []).filter(c => c.sessionId !== sessionId || c.exercise !== exercise);
  if (done !== null) liftChecks.push({ sessionId, exercise, done });
  return recheckRecord(athlete, { ...state, liftChecks }, false);
}

export function liftPosition(progress: ReturnType<typeof liftProgress>, choice: LiftChoice) {
  return { week: choice === "repeat" ? progress.previousStep ?? progress.week : progress.week, recovery: choice === "lighter" };
}

const dayMonth = (iso: string) => new Date(`${iso}T12:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short" });

/** `keeping` lets an approved workout stay as it is on a day that has since been filled. */
function scheduleConflict(athlete: Evidence, state: Journal, sessions: Session[], keeping = false) {
  const single = athlete.allowsDoubles === false;
  const occupied = new Set<string>();
  for (const s of sessions) {
    const when = sessionDate(state.week, s.day);
    const on = `${s.day} ${dayMonth(when)}`;
    const filled = single && observations(athlete, state.week).some(o => o.date === when);
    const kept = keeping && filled && state.accepted?.sessions.some(a => a.id === s.id && sameSession(a, s));
    if (single && (occupied.has(when) || (filled && !kept)))
      return new ProposalError("double", `Only one workout is allowed on ${on}.`);
    if (!(kept ? calendarSports : optionsForDay)(athlete, state, s.day).includes(s.sport))
      return new ProposalError("unavailable", `${labels[s.sport]} on ${on} conflicts with your schedule.`);
    occupied.add(when);
    const cap = sessionLimitOn(athlete.limits, s.sport, s.day, when);
    if (cap !== null && s.minutes > cap)
      return new ProposalError("session_limit", `${labels[s.sport]} on ${on} exceeds your ${cap}-minute limit.`);
  }
  return null;
}

function overLimit(time: ReturnType<typeof total>, athlete: Evidence, week?: string) {
  return `The week ${week ? `of ${dayMonth(week)} ` : ""}totals ${time.estimated ? "about " : ""}${time.minutes} minutes, above your ${athlete.weeklyLimit}-minute limit.`;
}

export function remainingConflict(athlete: Evidence, state: Journal, existing: Plan) {
  const remaining = existing.sessions.filter(s => athlete.live ? !fixedWork(athlete, state, s) : !completed(state, s));
  if (remaining.length && athlete.limitations.length) return "Check the limitations in your training record before following this plan.";
  // The same refusal Start gives: an approved weight is only good for the max it was worked out from.
  const maxes = loadableMaxes(athlete.maxes);
  const outdated = remaining.flatMap(s => s.lifts ?? []).find(l => maxes.find(m => m.exercise === l.exercise)?.kg !== l.maxKg);
  if (outdated) return `The saved max for ${outdated.exercise} has changed since these weights were set. Ask Coach to update this week.`;
  const scheduled = total(athlete, state, existing);
  if (scheduled.aboveLimit && scheduled.minutes > scheduled.logged)
    return overLimit(scheduled, athlete, state.week);
  return scheduleConflict(athlete, state, remaining)?.message ?? null;
}

export function canKeepWeek(athlete: Evidence, state: Journal) {
  if (state.pending && state.draft?.stale) return false;
  const existing = state.draft?.week === state.week ? state.pending : state.accepted;
  return !!existing && (existing !== state.accepted || !changedGoals(athlete, state)) &&
    !seasonConflict(athlete, state, existing.phases) && !remainingConflict(athlete, state, existing);
}

export class PlanningBlocked extends Error {
  constructor(message: string, readonly untimed?: { sport: string; date: string | undefined; ref?: string },
    readonly section: "availability" | "health" = "availability") {
    super(message);
  }
}

export function committedTime(athlete: Evidence, state: Journal) {
  return total(athlete, state, { sessions: state.results.map(r => r.session) });
}

/** DC-D5, DC-K4: check the target week before requesting work that could never fit. */
export function planningBlocker(athlete: Evidence, target: Journal) {
  if (athlete.limitations.length) return new PlanningBlocked("Review the limitations in your training record before planning.", undefined, "health");
  if (athlete.weeklyLimit === null) return null;
  const time = committedTime(athlete, target);
  if (time.untimed) return new PlanningBlocked("Add the missing training time to check your weekly limit.", time.untimed);
  // A logged overrun alone still allows a review to remove all remaining work.
  return time.aboveLimit && time.minutes > time.logged ? new PlanningBlocked(overLimit(time, athlete)) : null;
}

/** Only new work is generated. Completed sessions and fixed bookings are owned by the record. */
export function checkProposal(athlete: Evidence, state: Journal, candidate: Plan): Plan {
  const blocker = planningBlocker(athlete, state);
  if (blocker) throw blocker;
  let from = state.week;
  for (const phase of candidate.phases) {
    if (phase.through < from) throw new ProposalError("phase_order", "The proposed phases are out of order.");
    from = addDaysISO(phase.through, 1);
  }
  if (missingGoalDate(athlete, state.week, candidate.phases)) throw new ProposalError("goal_date", "The proposal is missing a goal date.");
  const issue = exampleConflict(athlete, state, candidate.phases);
  if (issue) throw issue;
  if (candidate.revision) {
    const revision = candidate.revision;
    const recorded = new Set<string>();
    for (const { week, plan, results } of [...state.archive, { week: state.week, plan: state.accepted, results: state.results }]) {
      if (results.length || plan?.sessions.some(s => skipped(state, s) && sessionDate(week, s.day) <= athlete.asOf))
        recorded.add(week);
    }
    for (const s of athlete.history) {
      if (s.date <= athlete.asOf) recorded.add(weekOf(s.date));
    }
    if (revision.weeks.some(week => !recorded.has(week))) throw new ProposalError("revision_evidence", "The proposed change cites a week without recorded training or a reported skip.");
    if (revision.blockThrough < state.week || revision.blockThrough >= from) throw new ProposalError("block_dates", "The block must fall within the proposed season.");
  }
  const protectedWork = athlete.live ? (state.accepted?.sessions ?? []).filter(s => fixedWork(athlete, state, s))
    : state.results.map(r => r.session);
  const conflict = scheduleConflict(athlete, state, candidate.sessions, true);
  if (conflict) throw conflict;
  const seen = new Set<string>();
  for (const s of candidate.sessions) {
    if (s.stepMinutes && !timingsFit(s.steps, s.stepMinutes, s.minutes))
      throw new ProposalError("step_minutes", `The step times do not match the workout duration. Check ${labels[s.sport]} on ${s.day}.`);
    const key = `${s.day}:${s.sport}:${s.title.toLowerCase()}`;
    if (seen.has(key)) throw new ProposalError("duplicate_session", "The draft repeats a workout.");
    seen.add(key);
  }
  const names = new Set(candidate.sessions.flatMap(s => s.lifts?.map(l => l.exercise) ?? []));
  const rows = [...names].map(exercise => {
    const progress = liftProgress(athlete, state, exercise);
    const requested = candidate.loading && positionFor(candidate.loading, exercise);
    const choice = requested?.recovery ? "lighter" : requested && requested.week === progress.previousStep ? "repeat" : "continue";
    return { exercise, ...liftPosition(progress, choice) };
  });
  for (const session of protectedWork) {
    for (const { exercise } of session.lifts ?? []) {
      if (!state.accepted?.loading) continue;
      const prior = positionFor(state.accepted.loading, exercise);
      if (names.has(exercise)) {
        const row = rows.find(r => r.exercise === exercise)!;
        if (row.week !== prior.week || row.recovery !== prior.recovery)
          throw new ProposalError("lift_selection", "Keep the approved wave position for a lift already performed this week.");
        continue;
      }
      rows.push({ exercise, ...prior });
      names.add(exercise);
    }
  }
  const position = positions(rows);
  // Loads always come from the saved maxes, never from the reply or an imported file.
  const added = candidate.sessions.map(s => {
    if (!s.lifts) return s;
    if (s.sport !== "strength" && s.sport !== "hyrox") throw new ProposalError("lift_sport", "Only strength and HYROX workouts can include lifts.");
    return { ...s, lifts: prescribeLifts(athlete.maxes, s.lifts.map(l => l.exercise), position!) };
  });
  const { loading: _, ...rest } = candidate;
  const sessions = [...protectedWork, ...added].sort(order);
  const next: Plan = { ...rest, sessions, ...(position && { loading: position }) };
  const time = total(athlete, state, next);
  // Past work cannot be removed. Only a week containing nothing beyond that work can exceed the limit.
  if (time.aboveLimit && (added.length || time.minutes > time.logged))
    throw new ProposalError("weekly_limit", overLimit(time, athlete));
  return next;
}

/** A returning athlete needs the remaining days of this week, not a chain of empty approvals. */
export function nextWeek(state: Journal, athlete?: Evidence) {
  const following = addDaysISO(state.week, 7);
  return athlete?.live && athlete.asOf >= following ? weekOf(athlete.asOf) : following;
}

/** This week's approval while next week is drafted or approved, where planning can no longer reach it. */
function heldWeek(athlete: Evidence, state: Journal) {
  if (!athlete.live || athlete.limitations.length) return;
  const week = weekOf(athlete.asOf);
  const current = state.week === week;
  if (current && !isNextDraft(state, athlete)) return;
  const approved = current ? state.accepted && { plan: state.accepted, results: state.results }
    : state.archive.find(w => w.week === week);
  if (!approved) return;
  const { plan, results } = approved;
  // Only the open week keeps its one-off days. An archived one has the usual days and those it already uses.
  const available = current ? state.available
    : [...new Set([...(state.regularDays ?? state.available), ...plan.sessions.map(s => s.day)])];
  return { ...state, week, accepted: plan, results, available, pending: null, draft: undefined };
}

/** This week's approval opened for a change, with the following week set aside until it is settled. */
export function holdWeek(athlete: Evidence, state: Journal, date: string): Journal | undefined {
  if (state.later) return;
  const view = heldWeek(athlete, state);
  if (!view || weekOf(date) !== view.week) return;
  const approved = state.week !== view.week && state.accepted
    ? { week: state.week, plan: state.accepted, results: state.results } : undefined;
  if (state.week !== view.week && !approved) return;
  return { ...view, ...(approved && { archive: state.archive.filter(w => w.week !== view.week) }),
    later: { pending: state.pending, ...(state.draft && { draft: state.draft }),
      regular: state.regularDays ?? state.available, ...(state.approvedGoals && { goals: state.approvedGoals }),
      ...(approved && { approved, available: state.available }) } };
}

/** Puts the following week back once no change to this one is open, or this one has passed. */
export function restoreLater(state: Journal, monday?: string): Journal {
  if (!state.later || (state.pending && !(monday && state.week < monday))) return state;
  const { later, draft: _, approvedGoals: __, ...open } = state.pending ? closeDraft(state, "superseded") : state;
  const regular = open.regularDays ?? open.available;
  const changed = canonical([...regular].sort()) !== canonical([...later!.regular].sort());
  const draft = later!.draft && (changed ? { ...later!.draft, daysChanged: true as const } : later!.draft);
  return { ...open, pending: later!.pending, ...(draft && { draft }), ...(later!.goals && { approvedGoals: later!.goals }),
    ...(later!.approved && {
      archive: [...open.archive, { week: open.week, plan: open.accepted!, results: open.results }],
      week: later!.approved.week, accepted: later!.approved.plan, results: later!.approved.results,
      available: changed ? regular : later!.available ?? regular,
    }) };
}

/** Days a workout still ahead in that week can be moved to, unchanged. */
export function moveDays(athlete: Evidence, state: Journal, week: string, sessionId: string) {
  const view = heldWeek(athlete, state);
  const item = view?.week === week ? view.accepted.sessions.find(s => s.id === sessionId) : undefined;
  if (!view || !item || fixedWork(athlete, view, item) || workoutLink(view, item) || completed(view, item)) return [];
  return days.filter(day => day !== item.day && sessionDate(week, day) >= athlete.asOf &&
    !(athlete.allowsDoubles === false && view.accepted.sessions.some(s => s !== item && s.day === day && !skipped(view, s))) &&
    !scheduleConflict(athlete, view, [{ ...item, day }]));
}

/** An explicit move writes only this week's approval. A later draft or approval stays as it is. */
export function moveWorkout(athlete: Evidence, state: Journal, sessionId: string, date: string, day: Session["day"]): Journal {
  const week = weekOf(date);
  const view = heldWeek(athlete, state);
  const item = view?.accepted.sessions.find(s => s.id === sessionId);
  if (!view || !item || sessionDate(view.week, item.day) !== date || !moveDays(athlete, state, week, sessionId).includes(day))
    throw Error("This workout can no longer be moved there.");
  const moved = { ...view.accepted, sessions: view.accepted.sessions.map(s => s === item ? { ...s, day } : s).sort(order) };
  return {
    ...state,
    ...(state.week === week ? { accepted: moved }
      : { archive: state.archive.map(w => w.week === week ? { ...w, plan: moved } : w) }),
    messages: [...state.messages, { role: "decision", week, text: `Moved ${item.title} to ${day}` }],
  };
}

/** Closes a question without recording any answer to it. */
export function dismissQuestion(state: Journal, question: string): Journal {
  if (state.question?.text !== question) throw Error("That question is no longer open.");
  const { week } = state.question;
  const { question: _, ...rest } = state;
  return { ...rest, messages: [...state.messages, { role: "decision", week, text: "Question dismissed" }] };
}

export function isNextDraft(state: Journal, athlete?: Evidence) {
  return !!state.pending && state.draft?.week === nextWeek(state, athlete);
}

/** Whether a saved journal alone still allows asking to change this workout.
 * Logged and booked work is checked against the athlete's record when asked. */
export function changeableWorkout(state: Journal, sessionId: string, today: string) {
  if (isNextDraft(state)) return false;
  const item = (state.pending ?? state.accepted)?.sessions.find(s => s.id === sessionId);
  return !!item && sessionDate(state.week, item.day) >= today && state.available.includes(item.day) &&
    !skipped(state, item) && !workoutLink(state, item) && !completed(state, item);
}

/** Preview a new week without replacing the approved one. Commit this same transition only on acceptance. */
export function planningState(state: Journal, action: Action, available?: Journal["available"], athlete?: Evidence, mode?: ReviewMode): Journal {
  if (action === "discuss") return state;
  const revise = action === "adjust";
  // Replanning while next week's proposal is open stays on that week.
  const target = action === "next" || ((revise || action === "plan") && isNextDraft(state, athlete)) ||
    (athlete?.live && state.accepted && nextWeek(state) <= athlete.asOf);
  const regularDays = state.regularDays ?? state.available;
  const week = target ? nextWeek(state, athlete) : state.week;
  const draft = state.draft?.week === week ? state.draft : undefined;
  const draftDays = draft?.daysChanged ? regularDays : draft?.available;
  const askedDays = mode === "answer" && state.question?.week === week
    ? draftDays ?? state.question.available
    : undefined;
  const chosen = askedDays ?? available ?? (revise ? draftDays : undefined) ?? (target ? regularDays : state.available);
  const pending = revise && (!state.draft || draft) ? state.pending : null;
  if (!target) return { ...state, available: chosen, regularDays, pending };
  if (!state.accepted) throw Error("Accept a plan before starting another week.");
  return {
    ...state, week, available: chosen, regularDays,
    archive: [...state.archive, { week: state.week, plan: state.accepted, results: state.results }],
    accepted: null, results: [], pending,
  };
}

/** The question asked in place of a plan, which holds that week's planning. Optional feedback,
 * chat follow-ups and questions about a week that has passed hold nothing back. */
export function awaitedAnswer(state: Journal, athlete?: Evidence) {
  const question = state.question;
  if (!question || question.performance || question.action === "discuss" ||
    (athlete?.live && question.week < weekOf(athlete.asOf))) return;
  return question;
}

/** A suggestion may revise a pending draft, never start another plan over it. */
export function suggestedActions(athlete: Evidence, state: Journal): SuggestedAction[] {
  const awaited = awaitedAnswer(state, athlete);
  if (state.pending && state.draft?.week !== state.week && !(state.accepted && isNextDraft(state, athlete))) return [];
  const elapsed = athlete.live && nextWeek(state) <= athlete.asOf;
  const choices: SuggestedAction[] = state.pending ? ["adjust"]
    : !state.accepted ? ["plan"] : elapsed ? ["next"] : ["plan", "adjust", "next"];
  return choices.filter(action => {
    const target = planningState(state, action, undefined, athlete);
    return awaited?.week !== target.week && (!state.pending || state.draft?.week === target.week) &&
      !planningBlocker(athlete, target);
  });
}

/** A week's draft isn't offered for words that name a date outside it. A season plan reaches further. */
export function datesFit(athlete: Evidence, state: Journal, action: SuggestedAction, words: string) {
  if (action === "plan") return true;
  const week = planningState(state, action, undefined, athlete).week;
  const weekDates = Array.from({ length: 7 }, (_, i) => addDaysISO(week, i));
  const goalDates = athlete.goals.map(g => g.date ?? g.blockThrough ?? "");
  const named = namedDates(words);
  const inWeek = (date: string) => weekDates.some(day => day.endsWith(date));
  // A saved goal's date is context only beside a day in the week; alone it says nothing about this week.
  return !named.length || named.some(inWeek) && named.every(date => inWeek(date) || goalDates.some(goal => goal.endsWith(date)));
}

export function currentDiscussion(athlete: Evidence, state: Journal, intent: {
  action: Action; mode?: ReviewMode | undefined; question: string; available?: Journal["available"] | undefined;
}) {
  const sent = state.messages.at(-2), reply = state.messages.at(-1);
  if (intent.mode !== "manual" || intent.action === "discuss" || !suggestedActions(athlete, state).includes(intent.action) ||
    !datesFit(athlete, state, intent.action, intent.question) ||
    sent?.role !== "athlete" || sent.action !== "discuss" || sent.withdrawn || sent.text !== intent.question.trim() ||
    reply?.role !== "coach" || reply.action !== "discuss" || reply.withdrawn ||
    sent.week !== state.week || reply.week !== state.week) return false;
  return JSON.stringify(intent.available) === JSON.stringify(planningState(state, intent.action, undefined, athlete).available);
}

function closeDraft(state: Journal, outcome: Journal["decisions"][number]["outcome"]): Journal {
  if (!state.pending) return state;
  const { draft, pending, ...rest } = state;
  // Declining a proposal need not close a question about that week.
  if (draft && rest.question?.week === draft.week && rest.question.action !== "discuss")
    rest.question = { ...rest.question, available: draft.daysChanged ? state.regularDays : draft.available };
  return { ...rest, pending: null, decisions: [...state.decisions, {
    week: draft?.week ?? state.week, proposal: pending, reason: draft?.reason, outcome,
  }] };
}

export type ReviewMode = "manual" | "automatic" | "answer";

export function reviewAction(state: Journal, athlete?: Evidence): Action {
  if (!state.accepted) return "discuss";
  if (athlete?.live) return nextWeek(state) <= athlete.asOf ? "next" : "adjust";
  return state.accepted.sessions.every(s => completed(state, s)) ? "next" : "adjust";
}

export function reviewReady(state: Journal, athlete: Evidence) {
  if (awaitedAnswer(state, athlete) || state.pending) return false;
  if (state.reviewDue) return true;
  if (!state.accepted) return false;
  // Offer a review, not an automatic consultation. Don't try to repair an elapsed week.
  if (athlete.live && athlete.asOf < nextWeek(state)) return !canKeepWeek(athlete, state);
  // Training recorded in the week just ended offers the next one, until it has been talked about.
  if (athlete.live && athlete.asOf < addDaysISO(nextWeek(state), 7) && observations(athlete, state.week).length &&
    !state.messages.some(m => m.week === nextWeek(state) && m.action === "next")) return true;
  return !!changedGoals(athlete, state) || !!(athlete.live && progressionConflict(athlete, state, state.accepted.phases));
}

export function reviewBlocker(state: Journal, athlete: Evidence) {
  const action = reviewAction(state, athlete);
  return action === "discuss" ? null : planningBlocker(athlete, planningState(state, action, undefined, athlete));
}

export function answerAction(state: Journal, athlete?: Evidence): Action {
  if (!state.question) throw Error("That question is no longer open.");
  const { action, week, performance } = state.question;
  if (action === "discuss") return "discuss";
  if (performance) {
    if (state.draft?.stale) return "discuss";
    const source = state.pending ?? state.accepted;
    if (!source || week !== (state.pending ? state.draft?.week : state.week) ||
      (athlete?.live && week < weekOf(athlete.asOf))) return "discuss";
    if (athlete) {
      const { date, sport } = performance;
      if (athlete.live && observations(athlete, weekOf(date)).filter(s => s.date === date && s.sport === sport).length !== 1)
        return "discuss";
      // A delayed answer isn't authority to rebuild a season or move other sports.
      const target = planningState(state, "adjust", undefined, athlete, "answer");
      if (target.week !== week || !source.phases.some(p => p.through >= week) || planningBlocker(athlete, target) ||
        seasonConflict(athlete, target, source.phases, changedGoals(athlete, target)) ||
        remainingConflict(athlete, target, { ...source, sessions: source.sessions.filter(s => s.sport !== sport) }))
        return "discuss";
    }
    return "adjust";
  }
  // A late or mismatched reply is only talk: it never edits a week it wasn't asked about.
  if (athlete?.live && week < weekOf(athlete.asOf)) return "discuss";
  if (state.pending && week === state.draft?.week) return "adjust";
  if (week === nextWeek(state, athlete)) return "next";
  if (state.accepted) return week === state.week && !isNextDraft(state, athlete) ? "adjust" : "discuss";
  return action === "plan" && week === state.week ? "plan" : "discuss";
}

const canonical = (value: unknown) => JSON.stringify(value, (_, item) => item && typeof item === "object" && !Array.isArray(item)
  ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : 1)) : item);

/** True when the draft a reply left behind only reprints the approved week, so there is nothing to approve.
 * Workout IDs and the order of keys are not part of what was approved. */
export function repeatsApproval(athlete: Evidence, state: Journal, replied: Journal) {
  const saved = state.accepted, next = replied.pending, draft = replied.draft;
  if (!saved || !next || !draft || draft.week !== state.week || changedGoals(athlete, state) ||
    canonical([...draft.available ?? state.available].sort()) !== canonical([...state.available].sort()) ||
    canonical([saved.block, saved.reassess, saved.phases]) !== canonical([next.block, next.reassess, next.phases]) ||
    (next.revision && canonical(next.revision) !== canonical(saved.revision)) ||
    saved.sessions.length !== next.sessions.length || !!saved.loading !== !!next.loading) return false;
  // Sorting by day keeps the order within one, so doing the same workouts in another order is a change.
  const reprinted = next.sessions.toSorted(order);
  return saved.sessions.toSorted(order).every((original, i) => {
    const s = reprinted[i]!;
    if (!sameSession(original, s) || original.stepMinutes?.length !== s.stepMinutes?.length) return false;
    return !saved.loading || !next.loading || (original.lifts ?? []).every(({ exercise }) =>
      canonical(positionFor(saved.loading!, exercise)) === canonical(positionFor(next.loading!, exercise)));
  });
}

export function respond(athlete: Evidence, state: Journal, question: string, response: Reply,
  action: Action = response.proposal ? "plan" : "discuss", available?: Journal["available"], mode: ReviewMode = "manual",
  fromDiscussion = false, daysEdited?: true): Journal {
  if (action === "discuss" && response.proposal) throw Error("A discussion cannot change the plan.");
  if (fromDiscussion && !currentDiscussion(athlete, state, { action, mode, question, available }))
    throw Error("That request is no longer current.");
  if (mode === "answer" && !state.question) throw Error("That question is no longer open.");
  if (mode === "automatic" && !reviewReady(state, athlete)) throw Error("This review is no longer current.");
  const target = planningState(state, action, available, athlete, mode);
  const edited = daysEdited || (mode === "answer" && state.question?.week === target.week && state.question.daysEdited) ||
    (target.draft?.week === target.week && !target.draft.daysChanged && target.draft.daysEdited);
  const next = response.proposal ? { ...closeDraft(state, "superseded") } : { ...state };
  if (response.proposal) {
    next.pending = checkProposal(athlete, target, response.proposal);
    next.draft = { week: target.week, available: target.available, reason: response.message, ...(edited && { daysEdited: edited }) };
    const held = [...new Set(next.pending.sessions.flatMap(s => s.lifts?.map(l => l.exercise) ?? []))]
      .filter(exercise => ["missed", "not_confirmed"].includes(liftProgress(athlete, target, exercise).basis));
    if (held.length) next.draft.held = held;
  }
  if (mode === "answer" && state.question) {
    const { text: prompt, week, action: asked, performance } = state.question;
    next.answers = [...state.answers, { text: prompt, week, action: asked, ...(performance && { performance }), answer: text.parse(question) }];
    delete next.question;
  }
  // A new question replaces an optional one, but chat alone doesn't drop open performance feedback.
  if (response.followUp && (!next.question ||
    (!awaitedAnswer(next, athlete) && (action !== "discuss" || !next.question.performance)))) {
    next.question = { text: response.followUp, week: target.week, action, ...(response.performance && { performance: response.performance }) };
  }
  if (next.question?.week === target.week && next.question.action !== "discuss" && action !== "discuss") {
    const { available: _, ...prompt } = next.question;
    next.question = next.draft?.week === target.week ? prompt : { ...prompt, available: target.available,
      ...(edited && { daysEdited: edited }) };
  }
  const reviewed = mode === "answer" ? action !== "discuss" && !state.question?.performance
    : mode === "automatic" || !!response.proposal;
  if (reviewed) delete next.reviewDue;
  const messages = [...state.messages];
  if (mode === "answer" && state.question) messages.push({ role: "coach", text: state.question.text, week: state.question.week, action });
  if (mode !== "automatic" && !fromDiscussion)
    messages.push({ role: "athlete", text: text.parse(question), week: target.week, action, ...response.memory });
  messages.push({ role: "coach", text: response.message, week: target.week, action });
  return { ...next, messages };
}

function samePrescription(saved: Plan, checked: Plan) {
  if (saved.sessions.length !== checked.sessions.length || !!saved.loading !== !!checked.loading) return false;
  for (const [i, original] of saved.sessions.entries()) {
    const current = checked.sessions[i]!;
    if (original.id !== current.id || original.stepMinutes?.length !== current.stepMinutes?.length ||
      !sameSession(original, current)) return false;
    // Loading is assembled before sessions are sorted. Its first lift sets a fallback,
    // but only the position resolved for each prescribed exercise affects this plan.
    if (!saved.loading || !checked.loading) continue;
    for (const { exercise } of original.lifts ?? []) {
      const before = positionFor(saved.loading, exercise);
      const after = positionFor(checked.loading, exercise);
      if (before.week !== after.week || before.recovery !== after.recovery) return false;
    }
  }
  return true;
}

/** Recheck the saved prescription, not just the client version. checkProposal adds
 * fixed work back and computes loads; neither may silently change on approval. */
export function proposalIsCurrent(state: Journal, athlete: Evidence) {
  const pending = state.pending;
  if (!pending || state.draft?.stale || !plan.safeParse(pending).success || expireReminders(state, athlete.asOf) !== state) return false;
  const week = state.draft?.week ?? state.week;
  if (week !== state.week && (!state.accepted || !isNextDraft(state, athlete))) return false;
  if (athlete.live && week < weekOf(athlete.asOf)) return false;
  const target = planningState(state, "adjust", state.draft?.available, athlete);
  if (target.week !== week || seasonConflict(athlete, target, pending.phases)) return false;
  const sessions = editableSessions(athlete, target).map(row => row.session);
  const maxes = loadableMaxes(athlete.maxes);
  if (sessions.some(s => s.lifts?.some(l => !maxes.some(m => m.exercise === l.exercise)))) return false;
  // A lift held for missing evidence is chosen again once the work is recorded or confirmed.
  if (state.draft?.held?.some(exercise => ["completed", "athlete_stated"].includes(liftProgress(athlete, target, exercise).basis)))
    return false;
  try {
    const checked = checkProposal(athlete, target, { ...pending, sessions });
    return samePrescription(pending, checked);
  } catch (error) {
    if (error instanceof PlanningBlocked || error instanceof ProposalError) return false;
    throw error;
  }
}

/** The approved workout being logged that accepting this draft would remove or rewrite (DC-K4).
 * A draft for another week leaves this week's approval in the archive. */
export function displacedByProposal(state: Journal, active: readonly string[]) {
  const pending = state.pending;
  if (!pending || (state.draft?.week ?? state.week) !== state.week) return;
  return state.accepted?.sessions.find(s => s.id && active.includes(s.id) &&
    !pending.sessions.some(next => next.id === s.id && sameSession(next, s)));
}

export function decide(state: Journal, accept: boolean, athlete?: Evidence): Journal {
  if (!state.pending) throw Error("This proposal is no longer open.");
  const week = state.draft?.week ?? state.week;
  if (accept && (state.draft?.stale || (week !== state.week && !isNextDraft(state, athlete)) ||
    (athlete && !proposalIsCurrent(state, athlete))))
    throw Error("Update this proposal before accepting it.");
  const closed = closeDraft(state, accept ? "accepted" : "declined");
  let next = accept ? planningState(closed, week === state.week ? "plan" : "next", state.draft?.available, athlete) : closed;
  // An approved plan settles whatever was asked in place of one for its week.
  const asked = next.question;
  if (accept && asked?.week === week && !asked.performance && asked.action !== "discuss") {
    const { question: _, ...rest } = next;
    next = rest;
  }
  return { ...next, accepted: accept ? state.pending : state.accepted,
    ...(accept && athlete && { approvedGoals: relevantGoals(athlete.goals, week) }),
    messages: [...state.messages, { role: "decision", week, text: accept ? "Plan accepted" : "Proposal declined" }] };
}

export function recordResult(state: Journal, entry: Result): Journal {
  const actual = result.parse(entry);
  if (!state.accepted?.sessions.some(s => sameSession(s, actual.session)) || completed(state, actual.session))
    throw Error("This workout has already been logged or the plan changed.");
  if (actual.minutes === 0 && (actual.sets.length || actual.effort !== null))
    throw Error("Skipped workouts cannot include sets or effort.");
  return { ...refreshRecord(state, true), results: [...state.results, actual] };
}

export const answerLine = (week: string, prompt: string, reply: string) =>
  `${week} · ${prompt} — ${reply}`.replace(/[\r\n]+/g, " ");

/** respond records the original question immediately before its answer, even when the reply comes later. */
export function reminderLines(state: Journal) {
  const answers = new Set(state.answers.map(a => answerLine(a.week, a.text, a.answer)));
  return state.messages.map((item, i) => {
    const prompt = state.messages[i - 1];
    if (item.role !== "athlete" || prompt?.role !== "coach" || !prompt.week) return item.text;
    const line = answerLine(prompt.week, prompt.text, item.text);
    return answers.has(line) ? line : item.text;
  });
}

function withdraw(state: Journal, lines: string[], keys = reminderLines(state)) {
  if (!lines.length) return {};
  // Older journals pinned just the reply text. Retiring such a line must still remove it from recall.
  const legacy = lines.filter(line => !keys.includes(line));
  return { messages: state.messages.map((m, i) => m.role === "athlete" && (lines.includes(keys[i]!) || legacy.includes(m.text))
    ? { ...m, withdrawn: true } : m) };
}

/** The journal keeps the exchange for display. A withdrawn correction must not revive a superseded answer. */
export function recalledAnswers(state: Journal, keys: string[]) {
  const replies = new Map<string, number[]>();
  state.messages.forEach((m, i) => {
    const key = keys[i]!;
    if (m.role !== "athlete" || key === m.text) return;
    const indices = replies.get(key) ?? [];
    indices.push(i);
    replies.set(key, indices);
  });
  // Pair equal replies in order. A missing legacy exchange must not shift any other question.
  const lines = state.answers.map(a => answerLine(a.week, a.text, a.answer));
  const counts = new Map<string, number>();
  for (const line of lines) counts.set(line, (counts.get(line) ?? 0) + 1);
  const exchanges = lines.map(line => {
    const indices = replies.get(line) ?? [];
    if (indices.length !== counts.get(line)) return indices;
    counts.set(line, indices.length - 1);
    return [indices.shift()!];
  });
  const retired = new Map<string, number>();
  state.answers.forEach((a, i) => {
    if (exchanges[i]!.some(index => state.messages[index]?.withdrawn)) retired.set(a.text, i);
  });
  const hidden = new Set<number>();
  const answers = state.answers.filter((a, i) => {
    if (i > (retired.get(a.text) ?? -1)) return true;
    for (const index of exchanges[i]!) hidden.add(index);
    return false;
  });
  return { answers, hidden };
}

/** Expiry uses the same withdrawal path as forgetting, including answers and quoted replies. */
export function expireReminders(state: Journal, on: string): Journal {
  const expired = state.reminderExpiry?.filter(entry => entry.until < on).map(entry => entry.line);
  if (!expired?.length) return state;
  return changePreferences(state, { available: state.regularDays ?? state.available, delegated: state.delegated,
    reminders: state.reminders.filter(line => !expired.includes(line)) });
}

export function changePreferences(state: Journal, updates: Pick<Journal, "available" | "reminders" | "delegated" | "reminderExpiry">): Journal {
  const retired = state.reminders.filter(line => !updates.reminders.includes(line));
  const regular = state.regularDays ?? state.available;
  const daysChanged = days.some(day => regular.includes(day) !== updates.available.includes(day));
  const reminderExpiry = updates.reminderExpiry ?? state.reminderExpiry?.filter(entry => updates.reminders.includes(entry.line));
  const next = refreshRecord(state, false);
  return { ...next, ...updates, reminderExpiry, regularDays: updates.available,
    ...(daysChanged && next.draft && { draft: { ...next.draft, daysChanged: true } }),
    ...(daysChanged && next.question && next.question.action !== "discuss" && {
      question: { ...next.question, available: updates.available, daysEdited: undefined },
    }),
    available: daysChanged ? updates.available : state.available,
    ...withdraw(state, retired) };
}

export function rememberMessage(state: Journal, index: number, keep: boolean, until?: string): Journal {
  const item = state.messages[index];
  if (!item || item.role !== "athlete") throw Error("Choose a message you wrote.");
  const keys = reminderLines(state);
  const line = keys[index]!;
  const reminders = state.reminders.filter(r => r !== line && (r !== item.text || keys.includes(r)));
  const next = refreshRecord(state, false);
  const reminderExpiry = state.reminderExpiry?.filter(entry => reminders.includes(entry.line));
  if (!keep) return { ...next, reminders, reminderExpiry, ...withdraw(state, [line], keys) };
  const expiry = until ?? state.reminderExpiry?.find(entry => entry.line === line)?.until;
  // Remembering a line again says it still holds, whatever had replaced it.
  return { ...next, reminders: [...reminders, line], reminderExpiry: expiry ? [...(reminderExpiry ?? []), { line, until: expiry }] : reminderExpiry,
    messages: state.messages.map((m, i) => i === index ? { ...m, withdrawn: false }
      : m.replaces?.includes(index) ? { ...m, replaces: m.replaces.filter(j => j !== index) } : m) };
}
