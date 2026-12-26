import { COACH_PROGRAM_ID } from "@hta/domain";
import { addDaysToYmd, daysBetweenYmd, isoWeekdayYmd, mondayOfYmd } from "../dates";
import type { DoneSession } from "./done-before";
import { doneDetailOf, coachSessionOf, type CoachSession } from "./done-detail";
import type { GarminModality, WatchRule } from "./garmin-modality";
import { fusedSessionsWithSources, type FusedSession, type FusedSource } from "./load-fusion";
import { DAYS, type Day, type Modality } from "./plan-eval";
import { MODALITIES } from "./progression-eval";
import { DETAIL_WEEKS } from "./planning-horizon";
import { comparableWork } from "./comparable-work";
import { movementsOf } from "./layout-detail";
import { acceptedLayoutOf, type KeptLayout, type LayoutSession, type WeekLayout } from "./week-layout";
import { localDate, profileTimeZone } from "./effort-facts";
import { marksFromExport, statedEffort } from "./effort-ratings";
import type { StoredEffort } from "./reply-store";

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const rowsOf = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRow) : []);
const text = (row: Row, key: string) => (typeof row[key] === "string" ? (row[key] as string) : null);
const count = (row: Row, key: string) => (typeof row[key] === "number" && Number.isFinite(row[key]) ? (row[key] as number) : 0);

/** What a watch sport is in the plan's own kinds of training, as the weekly record counts it (`datedWeeksByModality`): a sport the plan has no kind for is not counted. */
export const PLANNED: Partial<Record<GarminModality, Modality>> = { strength: "strength", run: "run", swim: "swim", hyrox: "hyrox", row: "hyrox", class: "mobility", bike: "bike" };

const dayOf = (date: string): Day => DAYS[isoWeekdayYmd(date)]!;

export const runsOn = (sessions: readonly FusedSource[], date: string) =>
  sessions.filter((s) => s.day === date && s.modality === "run" && s.minutes >= 0.5);

/** A synced run may not have a calendar entry. Match any app copy by id,
 * never by date alone: there may be another workout on that day. */
export function runOverlaps(raw: Row, layout: WeekLayout, today: string, rules: readonly WatchRule[], sources?: readonly FusedSource[]) {
  if (today < layout.weekStart || today > addDaysToYmd(layout.weekStart, 6) ||
    !layout.days[dayOf(today)].some((s) => s.modality === "run" && !s.held)) return [];
  const planned = rowsOf(raw.planned_sessions);
  return runsOn(sources ?? fusedSessionsWithSources(raw, rules), today).map(({ session, activity, minutes }) => {
    const sessionId = session ? text(session, "id") : null;
    const plan = sessionId && planned.find((row) => row.completed_session_id === sessionId && row.deleted_at == null);
    return {
      sessionId, plannedId: plan ? text(plan, "id") : null, minutes: Math.round(minutes),
      startedAt: (activity && text(activity, "started_at")) ?? (session && text(session, "performed_at")) ?? "",
    };
  }).sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.minutes - b.minutes);
}

/** Minutes by day and kind, over the days from `from` to `to`, unrounded so that a week adds up as the weekly record adds it. */
export function livedByDay(sessions: readonly FusedSession[], from: string, to: string): Map<string, Partial<Record<Modality, number>>> {
  const out = new Map<string, Partial<Record<Modality, number>>>();
  for (const session of sessions) {
    const modality = PLANNED[session.modality];
    if (!modality || !(session.minutes > 0) || session.day < from || session.day > to) continue;
    const day = out.get(session.day) ?? out.set(session.day, {}).get(session.day)!;
    day[modality] = (day[modality] ?? 0) + session.minutes;
  }
  return out;
}

export function loggedSessionOf(session: FusedSource, raw?: Row, forReview = false): DoneSession | null {
  const modality = PLANNED[session.modality];
  if (!modality || !(session.minutes >= 0.5)) return null;
  const detail = raw ? doneDetailOf(raw, session, forReview) : undefined;
  return { modality, minutes: Math.round(session.minutes), ...(detail ? { detail } : {}) };
}

/** Each session of the days from `from` to `to`, by day: by kind and then the longest first (the record holds no start time), with what the record holds of it when `raw` is given. */
function sessionsByDay(sessions: readonly FusedSource[], from: string, to: string, raw?: Row): Map<string, DoneSession[]> {
  const each = new Map<string, DoneSession[]>();
  for (const session of sessions) {
    if (session.day < from || session.day > to) continue;
    const logged = loggedSessionOf(session, raw);
    if (logged) (each.get(session.day) ?? each.set(session.day, []).get(session.day)!).push(logged);
  }
  const order = (modality: Modality): number => MODALITIES.indexOf(modality);
  for (const list of each.values()) list.sort((a, b) => order(a.modality) - order(b.modality) || b.minutes - a.minutes);
  return each;
}

/**
 * What the athlete did on the days of the week already gone by: the days before `today` in the week starting `weekStart`, those with something in them. By kind in minutes for the day (`did`), and each session on its own
 * (`sessions`, by kind and then the longest first, since the record holds no start time): two runs on a day are two runs. Measured from their record.
 */
export function livedSoFar(sessions: readonly FusedSource[], weekStart: string, today: string, raw?: Row): { day: Day; date: string; did: Partial<Record<Modality, number>>; sessions: DoneSession[] }[] {
  if (today <= weekStart) return [];
  const to = addDaysToYmd(today, -1);
  const lived = livedByDay(sessions, weekStart, to);
  const each = sessionsByDay(sessions, weekStart, to, raw);
  return [...lived.keys()].sort().map((date) => ({
    day: dayOf(date), date,
    did: Object.fromEntries(MODALITIES.filter((modality) => lived.get(date)![modality]).map((modality) => [modality, Math.round(lived.get(date)![modality]!)])),
    sessions: each.get(date) ?? [],
  }));
}

/** Today can have both completed and new sessions. The card's elapsed days still stop at yesterday. */
export function completedWeek(sessions: readonly FusedSource[], weekStart: string, today: string, raw?: Row) {
  const through = today < addDaysToYmd(weekStart, 6) ? today : addDaysToYmd(weekStart, 6);
  const doneSoFar = livedSoFar(sessions, weekStart, addDaysToYmd(through, 1), raw);
  const doneMinutes = Object.fromEntries(MODALITIES.map((kind) =>
    [kind, doneSoFar.reduce((sum, day) => sum + (day.did[kind] ?? 0), 0)]));
  const todaySessions = doneSoFar.find((day) => day.date === today)?.sessions ?? [];
  return { doneSoFar, doneMinutes, todaySessions };
}

/** How many of the athlete's latest complete weeks their usual days are read over, at most. */
export const USUAL_WEEKS = 8;

/**
 * Which weekdays the athlete trained on in their latest complete weeks before `weekStart`, from their record: for each, in how many of those weeks and with how many sessions of each kind.
 * What they did, not a rule for the week to come. Null when the record holds no complete week with a session in it.
 */
export type UsualDays = {
  weeks: number;
  days: Partial<Record<Day, { trainedIn: number; sessions: Partial<Record<Modality, number>> }>>;
};

export function usualTrainingDays(sessions: readonly FusedSession[], weekStart: string, weeks = USUAL_WEEKS): UsualDays | null {
  const counted = sessions.filter((session) => PLANNED[session.modality] && session.minutes > 0 && session.day < weekStart);
  if (counted.length === 0) return null;
  // A record that is shorter than the weeks asked for is read over the weeks it has, so that a weekday is not said to be rare for want of weeks.
  const earliest = counted.reduce((least, session) => (session.day < least ? session.day : least), counted[0]!.day);
  const first = [addDaysToYmd(weekStart, -7 * weeks), mondayOfYmd(earliest)].sort().at(-1)!;
  const read = Math.round(daysBetweenYmd(first, weekStart) / 7);
  if (read <= 0) return null;
  const weeksOn = new Map<Day, Set<string>>();
  const kinds = new Map<Day, Partial<Record<Modality, number>>>();
  for (const session of counted.filter((entry) => entry.day >= first)) {
    const day = dayOf(session.day);
    (weeksOn.get(day) ?? weeksOn.set(day, new Set()).get(day)!).add(mondayOfYmd(session.day));
    const modality = PLANNED[session.modality]!;
    const seen = kinds.get(day) ?? kinds.set(day, {}).get(day)!;
    seen[modality] = (seen[modality] ?? 0) + 1;
  }
  if (weeksOn.size === 0) return null;
  return { weeks: read, days: Object.fromEntries(DAYS.filter((day) => weeksOn.has(day)).map((day) => [day, { trainedIn: weeksOn.get(day)!.size, sessions: kinds.get(day)! }])) };
}

/** What the programs the athlete runs in the app have on each weekday of one week: the number of sessions their program weeks plan. */
export type ProgramDays = { family?: string; week: number; days: Partial<Record<Day, number>> };

/** How many sessions of a kind they need in the weeks read before it is said what is usual: fewer say nothing. */
export const USUAL_SESSIONS_MIN = 3;

/** What the athlete usually does of each kind of training: how many sessions in a week and how long one is. */
export type UsualSessions = { weeks: number; kinds: Partial<Record<Modality, { perWeek: number; minutes: number }>> };

const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
};

/**
 * How many sessions of each kind the athlete does in a week and how long one runs, over their latest complete weeks before `weekStart`, from their record: what they have done, and not a rule for the week to come. A week the watch's record
 * does not reach the end of (`recordEnds`) is not complete and is left out, so that a gap in the record is not read as a week of doing nothing. A kind with fewer than `USUAL_SESSIONS_MIN` sessions in the weeks read is left out, and null is
 * returned when no week is complete or no kind has enough.
 */
export function usualSessionsOf(sessions: readonly FusedSession[], weekStart: string, options: { weeks?: number; recordEnds?: string | null } = {}): UsualSessions | null {
  const weeks = options.weeks ?? USUAL_WEEKS;
  const starts: string[] = [];
  for (let back = 1; back <= weeks; back++) {
    const start = addDaysToYmd(weekStart, -7 * back);
    if (options.recordEnds && addDaysToYmd(start, 6) > options.recordEnds) continue;
    starts.push(start);
  }
  const counted = sessions.filter((session) => PLANNED[session.modality] && session.minutes > 0 && starts.includes(mondayOfYmd(session.day)));
  if (counted.length === 0) return null;
  // A record that is shorter than the weeks asked for is read over the weeks it has, so that a kind is not said to be rare for want of weeks.
  const earliest = counted.reduce((least, session) => (session.day < least ? session.day : least), counted[0]!.day);
  const read = starts.filter((start) => start >= mondayOfYmd(earliest)).length;
  if (read === 0) return null;
  const kinds: UsualSessions["kinds"] = {};
  for (const modality of MODALITIES) {
    const own = counted.filter((session) => PLANNED[session.modality] === modality && session.minutes >= 5);
    if (own.length < USUAL_SESSIONS_MIN) continue;
    kinds[modality] = { perWeek: Math.round((own.length / read) * 2) / 2, minutes: Math.round(median(own.map((session) => session.minutes)) / 5) * 5 };
  }
  return Object.keys(kinds).length > 0 ? { weeks: read, kinds } : null;
}

/**
 * The days the athlete's active programs plan sessions on in the week starting `weekStart`, from the app's own planned sessions: a program's week counts from the Monday of its start, and a
 * rest day is no session. Programs that do not reach the week are left out, and so is the coach's own, which is the layout this is read for. No free text of the athlete's goes with it.
 */
export function programDaysFromExport(raw: Record<string, unknown>, weekStart: string): ProgramDays[] {
  const planned = rowsOf(raw["planned_sessions"]);
  const out: ProgramDays[] = [];
  for (const block of rowsOf(raw["training_blocks"])) {
    const id = text(block, "id");
    const startedOn = text(block, "started_on");
    if (block["status"] !== "active" || block["deleted_at"] != null || !id || !startedOn || count(block, "weeks") <= 0 || block["program_id"] === COACH_PROGRAM_ID) continue;
    const offset = daysBetweenYmd(mondayOfYmd(startedOn), weekStart);
    const week = Math.floor(offset / 7);
    if (offset < 0 || week >= count(block, "weeks")) continue;
    const days: Partial<Record<Day, number>> = {};
    for (const row of planned) {
      if (text(row, "block_id") !== id || count(row, "week_index") !== week || row["role"] === "rest" || row["skipped_at"] != null) continue;
      const day = DAYS[count(row, "day_index")];
      if (day) days[day] = (days[day] ?? 0) + 1;
    }
    const family = text(block, "program_family");
    out.push({ ...(family && /^[a-z0-9-]{1,32}$/.test(family) ? { family } : {}), week, days });
  }
  return out;
}

export type LaidSession = Pick<LayoutSession, "modality" | "title" | "minutes" | "intensity" | "held" | "parts" | "note" | "brick" | "steps" | "metres" | "setBy">;
export type DayVsLived = { day: Day; date: string; layout: LaidSession[]; did: Partial<Record<Modality, number>>; sessions?: CoachSession[] };

function prescribedSession({ modality, title, minutes, intensity, held, parts, note, brick, setBy, steps, metres }: LayoutSession): LaidSession {
  const base = { modality, title, minutes, intensity };
  if (held && !(modality === "swim" && setBy === "swim_plan")) return { ...base, held };
  return { ...base, ...(held && { held, setBy }), ...(!held && parts?.length && { parts }),
    ...(steps?.length && { steps }), ...(modality === "swim" && metres && { metres }),
    ...(!held && note && { note }), ...(modality === "run" && brick && { brick }) };
}

/** Last week already travels alongside the log. Keep the preceding prescriptions
 * separate: a session may have moved, been skipped or never reached the calendar. */
export function earlierPractice(kept: readonly KeptLayout[], lastWeek: string, sessions: readonly FusedSource[],
  raw: Row, covered: string, marks: readonly StoredEffort[] = marksFromExport(raw)) {
  const latest = marks.toSorted((a, b) => b.recordedAt.localeCompare(a.recordedAt));
  const since = addDaysToYmd(lastWeek, (1 - DETAIL_WEEKS) * 7);
  const prescribedIn = (weekStart: string) => {
    const layout = acceptedLayoutOf(kept, weekStart)?.layout;
    if (!layout) return [];
    return DAYS.flatMap((day, i) => layout.days[day].map(prescribedSession)
      .filter((session) => session.parts || session.steps || session.note || session.metres)
      .map((session) => ({ date: addDaysToYmd(weekStart, i), ...session })));
  };
  const recent = Array.from({ length: DETAIL_WEEKS - 1 }, (_, i) => addDaysToYmd(since, i * 7)).flatMap((weekStart) => {
    const prescribed = prescribedIn(weekStart);
    if (!prescribed.length) return [];
    const end = addDaysToYmd(weekStart, 6);
    const logged = sessions.flatMap((source) => {
      if (source.day < weekStart || source.day > end || source.day > covered) return [];
      const done = loggedSessionOf(source, raw, true);
      if (!done || !prescribed.some((session) => session.modality === done.modality)) return [];
      return [{ date: source.day, ...coachSessionOf(done), effort: statedEffort(source, latest) }];
    });
    return [{ weekStart, prescribed, logged, coverage: end <= covered ? "complete" : "incomplete" }];
  });
  const targets = [...recent.flatMap(({ prescribed }) => prescribed), ...prescribedIn(lastWeek)]
    .map(({ modality, minutes, parts }) => ({ modality, minutes, slugs: [...new Set(movementsOf(parts ?? []).map(({ slug }) => slug))] }));
  const older = comparableWork(sessions, raw, since, covered, targets, latest);
  const samples = [...new Set(older.map(({ date }) => mondayOfYmd(date)))].sort().map((weekStart) => {
    const logged = older.filter(({ date }) => mondayOfYmd(date) === weekStart);
    const prescribed = prescribedIn(weekStart).filter((session) => logged.some((work) => work.modality === session.modality));
    const included = JSON.stringify(prescribed).length <= 1500;
    return { weekStart, prescribed: included ? prescribed : [], ...(!included && { prescriptionOmitted: true }), logged, coverage: "sample" };
  });
  return [...recent, ...samples];
}

/**
 * The plan week's minutes by kind less what the athlete did on the days of it that have gone by, for a week laid out from the middle of it: the plan's minutes are for the whole week, and the days that remain are
 * read against what is left of it. A kind they did more of than the plan had is nothing left, not less than nothing.
 */
export function remainingPlan(plan: Partial<Record<Modality, number>>, soFar: readonly { did: Partial<Record<Modality, number>> }[]): Partial<Record<Modality, number>> {
  return Object.fromEntries(MODALITIES.map((modality) => [modality, Math.max(0, (plan[modality] ?? 0) - soFar.reduce((sum, day) => sum + (day.did[modality] ?? 0), 0))]));
}

/**
 * The week the athlete accepted a layout for, against what their record shows they did: by day, what the layout had and what they did in minutes by kind, and by kind for the week. It is what was
 * proposed and what happened, and nothing of why: what they did differently is read as what happened. The days after `asOf` are not lived yet and are left out, and so is a day with neither.
 */
export type LayoutVsLived = {
  racePractice?: WeekLayout["racePractice"];
  scheduling?: KeptLayout["scheduling"];
  calendar?: { date: string; modality: Modality; minutes?: number; status: string; fromLayout?: boolean }[];
  weekStart: string;
  days: DayVsLived[];
  week: Partial<Record<Modality, { layout: number; did: number }>>;
};

export function layoutVsLived(layout: WeekLayout, sessions: readonly FusedSource[], asOf: string, raw?: Row): LayoutVsLived | null {
  if (asOf < layout.weekStart) return null;
  const end = addDaysToYmd(layout.weekStart, 6);
  const lived = livedByDay(sessions, layout.weekStart, end < asOf ? end : asOf);
  const each = sessionsByDay(sessions, layout.weekStart, end < asOf ? end : asOf, raw);
  const days: DayVsLived[] = [];
  const layoutTotal: Partial<Record<Modality, number>> = {};
  const didTotal: Partial<Record<Modality, number>> = {};
  DAYS.forEach((day, index) => {
    const date = addDaysToYmd(layout.weekStart, index);
    if (date > asOf) return;
    const laid = layout.days[day].map(prescribedSession);
    const did = lived.get(date) ?? {};
    for (const session of laid) layoutTotal[session.modality] = (layoutTotal[session.modality] ?? 0) + session.minutes;
    for (const modality of MODALITIES) if (did[modality]) didTotal[modality] = (didTotal[modality] ?? 0) + did[modality]!;
    if (laid.length === 0 && Object.keys(did).length === 0) return;
    const done = each.get(date) ?? [];
    days.push({
      day, date, layout: laid, did: Object.fromEntries(MODALITIES.filter((modality) => did[modality]).map((modality) => [modality, Math.round(did[modality]!)])),
      ...(done.length > 0 ? { sessions: done.map(coachSessionOf) } : {}),
    });
  });
  const week = Object.fromEntries(MODALITIES.flatMap((modality) => {
    const had = layoutTotal[modality] ?? 0;
    const did = Math.round(didTotal[modality] ?? 0);
    return had > 0 || did > 0 ? [[modality, { layout: had, did }]] : [];
  }));
  return { weekStart: layout.weekStart, days, week, ...(layout.racePractice ? { racePractice: layout.racePractice } : {}) };
}

/** The accepted layout of a week against what they did, taking the layout as every reader does (`acceptedLayoutOf`); nothing when none was accepted for the week. */
export function acceptedVsLived(kept: readonly KeptLayout[], weekStart: string, sessions: readonly FusedSource[], asOf: string, raw?: Row): LayoutVsLived | null {
  const accepted = acceptedLayoutOf(kept, weekStart);
  if (!accepted) return null;
  const review = layoutVsLived(accepted.layout, sessions, asOf, raw);
  if (!review) return null;
  if (accepted.scheduling) review.scheduling = accepted.scheduling;
  if (!raw || !Array.isArray(raw["planned_sessions"]) || !Array.isArray(raw["training_blocks"])) return review;
  const end = addDaysToYmd(weekStart, 6);
  const zone = profileTimeZone(raw);
  const blocks = new Map(rowsOf(raw["training_blocks"]).filter((block) => block["deleted_at"] == null).map((block) => [text(block, "id"), text(block, "started_on")]));
  const calendar: NonNullable<LayoutVsLived["calendar"]> = [];
  for (const row of rowsOf(raw["planned_sessions"])) {
    const start = blocks.get(text(row, "block_id"));
    const prescription = row["prescription"];
    const meta = isRow(prescription) ? prescription["meta"] : null;
    const coach = isRow(meta) ? meta["coachSession"] : null;
    if (!start || !isRow(coach) || coach["recorded"] === true) continue;
    const modality = MODALITIES.find((kind) => kind === coach["modality"]);
    const planned = text(row, "planned_at");
    const date = planned ? localDate(planned, zone) : addDaysToYmd(mondayOfYmd(start), count(row, "week_index") * 7 + count(row, "day_index"));
    const fromLayout = !!accepted.id && coach["proposalId"] === accepted.id;
    if (!modality || (!fromLayout && (date < weekStart || date > end))) continue;
    calendar.push({ date, modality, fromLayout, ...(count(coach, "minutes") > 0 ? { minutes: count(coach, "minutes") } : {}),
      status: row["skipped_at"] ? "skipped" : row["completed_session_id"] ? "completed" : "scheduled" });
  }
  const inactive = new Set(rowsOf(raw["swim_plans"]).flatMap((plan) =>
    typeof plan.id === "string" && ["finished", "archived", "paused"].includes(String(plan.status)) ? [plan.id] : []));
  for (const swim of rowsOf(raw["swim_workouts"])) {
    if (swim.status === "scheduled" && typeof swim.plan_id === "string" && inactive.has(swim.plan_id)) continue;
    const date = text(swim, "scheduled_date");
    if (date && date >= weekStart && date <= end) calendar.push({ date, modality: "swim", status: text(swim, "status") ?? "unknown" });
  }
  review.calendar = calendar.sort((a, b) => a.date.localeCompare(b.date));
  return review;
}
