import { COACH_PROGRAM_ID, compileAuthoredWorkout } from "@hta/domain";
import type { Prescription } from "@hta/db";
import { workoutClassification } from "../programs/classification";
import { addDaysToYmd, mondayOfYmd } from "../dates";
import { DAYS, type CoachPlan, type Day } from "./plan-eval";
import { partsToAuthored, readParts, type CatalogMovement } from "./session-parts";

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
        let counter = 0;
        const converted = partsToAuthored(read.parts, catalog, () => `${ref}#${++counter}`);
        for (const problem of converted.problems) issues.push({ where: ref, code: problem.code, detail: problem.detail });
        if (converted.problems.length > 0 || converted.parts.length === 0) return;
        let compiled: ReturnType<typeof compileAuthoredWorkout>;
        try { compiled = compileAuthoredWorkout({ id: ref, name: title, weekday: dayIndex, parts: converted.parts }, catalog); }
        catch (error) { issues.push({ where: ref, code: "cannot_compile", detail: error instanceof Error ? error.message : "The session could not be built." }); return; }
        const prescription: Prescription = {
          items: compiled.items,
          meta: { coachSession: { weekStart: week.weekStart, day, minutes: session.minutes, intensity: session.intensity, modality: session.modality } },
          programRef: ref,
        };
        rows.push({ ref, date, week_index: weekIndex, day_index: dayIndex, slot, title, prescription, ...workoutClassification(prescription) });
      });
    });
  });

  const trainingDays = [...new Set(rows.map((row) => row.day_index))].sort();
  return { startedOn, weeks: weeks.length, rows, skipped, issues, trainingDays, twoADay: rows.some((row) => row.slot !== "single") };
}
