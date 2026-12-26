import { COACH_PROGRAM_ID, compileAuthoredWorkout, isSystemLoadMovementSlug } from "@hta/domain";
import type { Prescription } from "@hta/db";
import { workoutClassification } from "../programs/classification";
import { addDaysToYmd, mondayOfYmd } from "../dates";
import { withoutLiftRamps } from "./layout-detail";
import { DAYS, type CoachPlan, type Day, type Modality, type PlanSession } from "./plan-eval";
import { partsToAuthored, readParts, type CatalogMovement, type CoachPart } from "./session-parts";
import type { LayoutSession, WeekLayout } from "./week-layout";

export { COACH_PROGRAM_ID };
const MAX_TITLE = 100;
const MAX_SESSIONS_PER_DAY = 2;

export type CoachProgramRow = {
  /** Stable identity of the session in the coach's plan: week, day and slot. */
  ref: string;
  date: string;
  week_index: number;
  day_index: number;
  slot: "single" | "am" | "pm";
  title: string;
  role: string;
  session_modality: string;
  effective_stress_load: number;
  prescription: Prescription;
  /** The session of the athlete's own that this row records: it is marked done by it once written. */
  linkSessionId?: string;
};

export type SkippedSession = { date: string; title: string; reason: "swim" | "no_parts" | "past" | "race" | "external" };
export type CoachProgramIssue = { where: string; code: string; detail: string };

export type CoachProgram = {
  startedOn: string;
  weeks: number;
  rows: CoachProgramRow[];
  /** Sessions the plan has that the program does not carry, and why. */
  skipped: SkippedSession[];
  /** Anything here means the plan cannot be applied as written. */
  issues: CoachProgramIssue[];
  trainingDays: number[];
  twoADay: boolean;
};

/** What the program keeps of the plan, so the coach can review exactly what the athlete is following. */
export type CoachProgramInstance = {
  version: 1;
  goalAssessment: string;
  phases: CoachPlan["phases"];
  detailedWeeks: CoachPlan["detailedWeeks"];
};

export function coachProgramInstance(plan: CoachPlan): CoachProgramInstance {
  return { version: 1, goalAssessment: plan.goalAssessment, phases: plan.phases, detailedWeeks: plan.detailedWeeks };
}

type Place = { weekStart: string; day: Day; dayIndex: number; weekIndex: number; date: string; slot: CoachProgramRow["slot"]; ref: string; title: string; proposalId?: string };

/** What a row of the program says of the session it is, beyond the coach's own: it records what the athlete did, or stands for a run someone else sets. */
type Basis = { recorded?: true; setElsewhere?: true };

/**
 * The items of a session with its warm-up parts as warm-up sets. The builder has no warm-up role, so a warm-up part is built as accessory work and is made a warm-up here, which is what the logger and the plan read:
 * a warm-up set is not one the athlete must log, is not counted as work and is not what a lift was last done at. What is left of the warm-ups once the lifts' own ramps are out (`withoutLiftRamps`) is a drill or an easier version of
 * a lift, which has its own place in the session. For a movement whose load counts the athlete's bodyweight (weighted pull-up, weighted dip) the warm-up is marked `systemLoad`: a warm-up of that kind without the mark is read as
 * a total and has the bodyweight taken from it, while the kilograms the coach gave are the load added to the belt, as they are on a lift's own sets.
 */
function withWarmups(items: Prescription["items"], converted: ReturnType<typeof partsToAuthored>): Prescription["items"] {
  if (converted.warmupIds.size === 0) return items;
  return items.map((item) => {
    const partId = item.meta?.authoredPartId;
    if (typeof partId !== "string" || !converted.warmupIds.has(partId)) return item;
    return { ...item, kind: "warmup" as const, ...(isSystemLoadMovementSlug(item.movementSlug) ? { systemLoad: true } : {}) };
  });
}

/** One session of the coach's as a workout the app can run: its exercises converted by the app's own range and load rules. A session that cannot be built says why and is not guessed. */
function sessionRow(session: PlanSession & { note?: string }, parts: readonly CoachPart[], at: Place, catalog: readonly CatalogMovement[], basis: Basis = {}): { row?: CoachProgramRow; issues: CoachProgramIssue[] } {
  const issues: CoachProgramIssue[] = [];
  let counter = 0;
  const converted = partsToAuthored(withoutLiftRamps(parts), catalog, () => `${at.ref}#${++counter}`);
  for (const problem of converted.problems) issues.push({ where: at.ref, code: problem.code, detail: problem.detail });
  if (converted.problems.length > 0 || converted.parts.length === 0) return { issues };
  const scheduled = !basis.recorded && !basis.setElsewhere;
  const note = scheduled ? session.note?.trim() : undefined;
  const [first] = converted.parts;
  // Structured cardio views read effort, not item notes.
  const standaloneEndurance = converted.parts.length === 1 && (session.modality === "run" || session.modality === "bike");
  if (scheduled && first?.kind === "cardio" && (note || standaloneEndurance)) {
    const cues = [note, first.notes.trim()].filter(Boolean);
    if (cues.length) first.effort = first.notes = [...new Set(cues)].join(" ");
  }
  let compiled: ReturnType<typeof compileAuthoredWorkout>;
  try { compiled = compileAuthoredWorkout({ id: at.ref, name: at.title, weekday: at.dayIndex, parts: converted.parts }, catalog); }
  catch (error) { return { issues: [...issues, { where: at.ref, code: "cannot_compile", detail: error instanceof Error ? error.message : "The session could not be built." }] }; }
  const prescription: Prescription = {
    items: withWarmups(compiled.items, converted),
    meta: { coachSession: { weekStart: at.weekStart, day: at.day, minutes: session.minutes, intensity: session.intensity, modality: session.modality, ...basis, ...(at.proposalId ? { proposalId: at.proposalId } : {}) } },
    programRef: at.ref,
  };
  // A movement's notes are repeated on every set/round, and the logger can
  // start on an automatically added ramp. Keep the workout cue separate.
  const [opening] = prescription.items;
  if (opening && note && first?.kind !== "cardio" &&
      !opening.cardioPlan?.segments?.some((segment) => segment.detail.trim() === note)) {
    opening.meta = { ...opening.meta, coachSessionNote: note };
  }
  const row: CoachProgramRow = { ref: at.ref, date: at.date, week_index: at.weekIndex, day_index: at.dayIndex, slot: at.slot, title: at.title, prescription, ...workoutClassification(prescription) };
  return { row, issues };
}

/** A session of an accepted week the program does not carry, and why. */
export type WeekSkip = { date: string; title: string; modality: Modality; reason: "swim" | "no_parts" | "past" | "external" | "cannot_build" | "preserved" };

/**
 * A session the athlete already did on a day of the week that has gone by, as the program records it: a run, ride or row, which the watch's activity of that day marks done once it is written, and a strength or HYROX
 * session they logged, whose exercises are what they did and which is marked done by that session.
 */
export type RecordedSession =
  | { kind: "cardio"; date: string; modality: "run" | "bike" | "row"; minutes: number; title: string }
  | { kind: "strength"; date: string; modality: "strength" | "hyrox"; minutes: number; title: string; parts: CoachPart[]; sessionId: string };

/** The part of a run, ride or row the program records or holds a place for: one steady interval of the session's length on the movement chosen for the kind. */
const cardioPartOf = (slug: string, minutes: number, label: string): CoachPart => ({
  kind: "cardio", slug, intensity: "z2", intervals: [{ label, effort: "steady", seconds: Math.max(60, Math.round(minutes) * 60) }],
});

/**
 * The sessions of one accepted week of the coach's as the rows of its program. Only what is a workout the app can run is written: a strength or HYROX session with exercises, and a ride that is one cardio part. A run, a mobility session or a ride
 * written as steps carries steps and no exercises, a swim is the swimming module's, and a day that has gone is not written from the layout. A session that cannot be built is left out and named; nothing here blocks the rest of the week.
 * Two more kinds of row are written when the movement for them is given: a place for a run someone else sets, on the day it is set (`cardioSlug`, one steady interval of the minutes given, which the watch's run of that day marks done), and, for the days that have
 * gone, what the athlete did on them (`recorded`).
 */
export function weekToRows(layout: WeekLayout, options: {
  today: string; catalog: readonly CatalogMovement[]; weekIndex: number; proposalId?: string;
  recorded?: readonly RecordedSession[]; cardioSlug?: (modality: "run" | "bike" | "row") => string | undefined;
}): { rows: CoachProgramRow[]; skipped: WeekSkip[]; sessions: Map<CoachProgramRow, LayoutSession> } {
  const rows: CoachProgramRow[] = [];
  const skipped: WeekSkip[] = [];
  const sessions = new Map<CoachProgramRow, LayoutSession>();
  DAYS.forEach((day: Day, dayIndex) => {
    const date = addDaysToYmd(layout.weekStart, dayIndex);
    const buildable: { session: LayoutSession; parts: CoachPart[]; title: string; basis?: Basis; linkSessionId?: string }[] = [];
    for (const session of layout.days[day] ?? []) {
      const title = session.title.trim().slice(0, MAX_TITLE) || `${day} ${session.modality}`;
      const skip = (reason: WeekSkip["reason"]) => skipped.push({ date, title, modality: session.modality, reason });
      // The swimming plan already holds this swim: it is neither added to the program nor left out of it.
      if (session.setBy === "swim_plan") continue;
      if (session.held) {
        const slug = session.modality === "run" && date >= options.today ? options.cardioSlug?.("run") : undefined;
        if (!slug) { skip("external"); continue; }
        if (buildable.length >= MAX_SESSIONS_PER_DAY) { skip("cannot_build"); continue; }
        buildable.push({ session, parts: [cardioPartOf(slug, session.minutes, "Run set in your other app")], title, basis: { setElsewhere: true } });
        continue;
      }
      if (session.modality === "swim") { skip("swim"); continue; }
      if (date < options.today) { skip("past"); continue; }
      const read = readParts(session.parts);
      if (read.problems.length > 0) { skip("cannot_build"); continue; }
      if (read.parts.length === 0) { skip("no_parts"); continue; }
      if (buildable.length >= MAX_SESSIONS_PER_DAY) { skip("cannot_build"); continue; }
      buildable.push({ session, parts: read.parts, title });
    }
    for (const done of (options.recorded ?? []).filter((entry) => entry.date === date && date < options.today)) {
      const title = done.title.trim().slice(0, MAX_TITLE) || `${day} ${done.modality}`;
      const slug = done.kind === "cardio" ? options.cardioSlug?.(done.modality) : undefined;
      const parts = done.kind === "strength" ? done.parts : slug ? [cardioPartOf(slug, done.minutes, "Recorded by your watch")] : [];
      if (parts.length === 0 || buildable.length >= MAX_SESSIONS_PER_DAY) { skipped.push({ date, title, modality: done.modality === "row" ? "hyrox" : done.modality, reason: "cannot_build" }); continue; }
      const modality: Modality = done.modality === "row" ? "hyrox" : done.modality;
      buildable.push({
        session: { modality, title, minutes: done.minutes, intensity: "moderate" }, parts, title, basis: { recorded: true },
        ...(done.kind === "strength" ? { linkSessionId: done.sessionId } : {}),
      });
    }
    buildable.forEach(({ session, parts, title, basis, linkSessionId }, index) => {
      const slot = buildable.length === 1 ? "single" : index === 0 ? "am" : "pm";
      const ref = `coach:${layout.weekStart}:${day}:${slot}`;
      const built = sessionRow(session, parts,
        { weekStart: layout.weekStart, day, dayIndex, weekIndex: options.weekIndex, date, slot, ref, title, ...(options.proposalId ? { proposalId: options.proposalId } : {}) }, options.catalog, basis);
      if (built.row) {
        const row = linkSessionId ? { ...built.row, linkSessionId } : built.row;
        rows.push(row);
        sessions.set(row, session);
      } else skipped.push({ date, title, modality: session.modality, reason: "cannot_build" });
    });
  });
  return { rows, skipped, sessions };
}

/**
 * Turns the detailed weeks of a coach plan into the sessions of a coach-owned program. Every
 * strength, HYROX and run session must carry exercises the app can run and log; a swim is left to
 * the swimming module and a session already in the past is left out. Nothing is guessed: a session
 * that cannot be built is an issue, and with any issue the plan is not applied.
 */
export function planToProgram(plan: CoachPlan, options: { today: string; catalog: readonly CatalogMovement[] }): CoachProgram {
  const weeks = [...plan.detailedWeeks].sort((a, b) => a.weekStart.localeCompare(b.weekStart));
  const issues: CoachProgramIssue[] = [];
  const skipped: SkippedSession[] = [];
  const rows: CoachProgramRow[] = [];
  const catalog = options.catalog;
  const startedOn = weeks[0]?.weekStart ?? options.today;

  if (weeks.length === 0) issues.push({ where: "plan", code: "no_weeks", detail: "The plan has no detailed weeks." });
  weeks.forEach((week, weekIndex) => {
    if (mondayOfYmd(week.weekStart) !== week.weekStart) issues.push({ where: week.weekStart, code: "not_monday", detail: "A week starts on a Monday." });
    if (weekIndex > 0 && week.weekStart !== addDaysToYmd(weeks[weekIndex - 1]!.weekStart, 7)) {
      issues.push({ where: week.weekStart, code: "week_gap", detail: "The weeks are not consecutive." });
    }
  });

  weeks.forEach((week, weekIndex) => {
    DAYS.forEach((day: Day, dayIndex) => {
      const sessions = week.days[day] ?? [];
      const date = addDaysToYmd(week.weekStart, dayIndex);
      if (sessions.length > MAX_SESSIONS_PER_DAY) {
        issues.push({ where: `${date}`, code: "too_many_sessions", detail: `${sessions.length} sessions in one day; two at most.` });
        return;
      }
      sessions.forEach((session, sessionIndex) => {
        const slot = sessions.length === 1 ? "single" : sessionIndex === 0 ? "am" : "pm";
        const ref = `coach:${week.weekStart}:${day}:${slot}`;
        const title = session.title.trim().slice(0, MAX_TITLE) || `${day} ${session.modality}`;
        if (date < options.today) { skipped.push({ date, title, reason: "past" }); return; }
        if (session.race) { skipped.push({ date, title, reason: "race" }); return; }
        if (session.external) { skipped.push({ date, title, reason: "external" }); return; }
        if (session.modality === "swim") { skipped.push({ date, title, reason: "swim" }); return; }
        const read = readParts(session.parts);
        for (const problem of read.problems) issues.push({ where: ref, code: problem.code, detail: problem.detail });
        if (read.parts.length === 0) {
          if (read.problems.length === 0) {
            if (session.modality === "mobility" || session.modality === "bike") skipped.push({ date, title, reason: "no_parts" });
            else issues.push({ where: ref, code: "no_parts", detail: `${title} has no exercises.` });
          }
          return;
        }
        const built = sessionRow(session, read.parts, { weekStart: week.weekStart, day, dayIndex, weekIndex, date, slot, ref, title }, catalog);
        issues.push(...built.issues);
        if (built.row) rows.push(built.row);
      });
    });
  });

  const trainingDays = [...new Set(rows.map((row) => row.day_index))].sort();
  return { startedOn, weeks: weeks.length, rows, skipped, issues, trainingDays, twoADay: rows.some((row) => row.slot !== "single") };
}
