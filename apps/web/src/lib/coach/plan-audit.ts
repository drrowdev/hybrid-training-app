import { addDaysISO } from "@hta/domain";
import { absentWeek, limitOn, unavailableOn, type SessionLimit, type Unavailable } from "./limits";
import { RISE_WARN_NOTE } from "./rise";
import { DAYS, type CoachPlan, type Day, type Modality, type PlanPhase, type PlanSession, type PlanWeek } from "./plan-eval";

export type Scope = "macro" | "meso" | "micro" | "baseline" | "grounding";
export type Level = "fail" | "warn" | "info";
export type Finding = { level: Level; scope: Scope; code: string; detail: string };

/** A movement or practice to look for in session text; `pattern` is a case-insensitive regular expression source. */
export type AuditTerm = { label: string; pattern: string };

export type AuditFacts = {
  planStart: string;
  /** `modality` is what the race day is done in; a HYROX race when not given. */
  races: { date: string; name: string; modality?: Modality }[];
  /** The day the plan ends, when that is not the last race: the day of a goal with no race. */
  planEnd?: string;
  /** The longest a session of a modality may be before it is a finding, in minutes, where it is not the 120 of any session: a long ride. */
  maxSessionMinutes?: Partial<Record<Modality, number>>;
  /** What the athlete said they cannot fit in: no session of the kind is longer on those days. */
  sessionLimits?: readonly SessionLimit[];
  /** Dates the athlete said they cannot do a kind of training, or any: no session of it is on them. */
  unavailable?: readonly Unavailable[];
  /** What the first week is read against when the plan does not start from the athlete's typical week: the larger of the last two weeks they lived, for a plan carried on from weeks gone by. */
  startFromMinutes?: number;
  /** From this rise on a week fails, in place of the fixed ones below; those then only warn, and so does the average of a phase. A first week above the recent weeks fails from here too. */
  riseFail?: number;
  /** The most minutes a week the athlete said they can train, when they said it. An assumed amount is not held against the plan. */
  statedWeeklyMinutes?: number;
  /** How far above the recent week the peak phase may be before it is a finding, as a multiple; 1.3 when not given. A plan for a long event needs more. */
  peakAllowance?: number;
  /** Mean weekly minutes over the last complete weeks, from the app and the watch together. */
  baselineWeekMinutes: number | null;
  maxTrainingDays: number;
  maxSessionsPerDay: number;
  minRunsPerWeek: number;
  minSwimsPerWeek: number;
  /** Things the athlete must not be given. */
  restricted: AuditTerm[];
  /** Things the plan may hold back for its own reasons; counted, never failed. */
  held: AuditTerm[];
  /** Something prescribed that has to stay in every detailed week. */
  mustKeep: AuditTerm | null;
  /** Every number the coach was given, for the figure triage. */
  evidence: readonly number[];
};

const RAMP_WARN = 1.15;
const RAMP_FAIL = 1.25;
const RAMP_FLOOR_MINUTES = 30;
/** What a ramp warning says of its guideline: a convention, so that it is not read as evidence. A fail says nothing of it. */
const guideline = (level: "fail" | "warn") => (level === "warn" ? `; the ${Math.round((RAMP_WARN - 1) * 100)}% guideline is ${RISE_WARN_NOTE}` : "");
/** A session this long or longer counts towards a heavy double; shorter ones are add-ons to a session. */
export const DOUBLE_MIN_MINUTES = 30;
const BASELINE_LOW = 0.7;
const BASELINE_HIGH = 1.15;
const PEAK_LOW = 0.8;
const PEAK_HIGH = 1.3;
const HOURS_TOLERANCE = 0.25;

const RACE_WEEK_WARN = 0.8;
/** A week may go this far over the time the athlete said they have before it fails: a tenth, and at least the half hour by which the skeleton itself can pass a small cap, in rounding and a first step. */
const STATED_TIME_SLACK = 0.1;
const STATED_TIME_SLACK_MINUTES = 30;
/** A taper phase should sit clearly below the build before it, in training time: an event is not training load, however long it takes. */
export const TAPER_MAX_SHARE = 0.8;
/** The phase after an event is at most this share of the weekly hours of the phase before it. */
export const RECOVERY_MAX_SHARE = 0.75;
const MAX_SESSION_MINUTES = 120;
const MIN_SESSION_MINUTES = 10;
const NEGATION = /\b(no|not|never|avoid|without|omit|skip|don't|do not|hold|held)\b[^.;:]{0,30}$/i;

const weekdayOf = (date: string): Day => DAYS[(new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7]!;
const sessionsOf = (week: PlanWeek): PlanSession[] => DAYS.flatMap((day) => week.days[day] ?? []);
const weeksOf = (plan: CoachPlan): PlanWeek[] => plan.detailedWeeks;
/** The week's training time. An event's own time is kept apart from it: it says nothing about how hard the athlete is training. */
const minutesOf = (week: PlanWeek) => sessionsOf(week).reduce((sum, session) => sum + (session.race ? 0 : session.minutes), 0);
const raceOf = (week: PlanWeek, races: AuditFacts["races"]) =>
  races.find((race) => race.date >= week.weekStart && race.date <= addDaysISO(week.weekStart, 6));
const isRecoveryPhase = (phase: PlanPhase) => /recover|taper|deload|return/i.test(phase.name);

function macro(plan: CoachPlan, facts: AuditFacts, out: Finding[]): void {
  const add = (level: Level, code: string, detail: string): void => { out.push({ level, scope: "macro", code, detail }); };
  const phases = [...plan.phases].sort((a, b) => a.startDate.localeCompare(b.startDate));
  const lastRace = facts.races.at(-1);
  if (phases.length === 0) return add("fail", "no_phases", "The plan has no phases.");

  if (phases[0]!.startDate !== facts.planStart) add("fail", "phase_start", `Starts ${phases[0]!.startDate}, not ${facts.planStart}.`);
  phases.forEach((phase, index) => {
    if (phase.endDate < phase.startDate) add("fail", "phase_range", `${phase.name} ends before it starts.`);
    if (index > 0 && phase.startDate !== addDaysISO(phases[index - 1]!.endDate, 1)) add("fail", "phase_gap", `${phase.name} does not follow ${phases[index - 1]!.name} directly.`);
  });
  const end = facts.planEnd ?? lastRace?.date;
  if (end && phases.at(-1)!.endDate !== end) add("fail", "plan_end", `Ends ${phases.at(-1)!.endDate}, ${facts.planEnd ? "the plan ends" : "the last race is"} ${end}.`);

  facts.races.forEach((race, raceIndex) => {
    const index = phases.findIndex((phase) => phase.startDate <= race.date && race.date <= phase.endDate);
    if (index < 0) return add("fail", "race_outside_phases", `${race.name} on ${race.date} falls in no phase.`);
    const phase = phases[index]!;
    let referenceIndex = index - 1;
    while (referenceIndex >= 0 && /taper|race week/i.test(phases[referenceIndex]!.name)) referenceIndex--;
    const reference = phases[referenceIndex];
    if (reference && phase.weeklyHours >= reference.weeklyHours) {
      add("fail", "no_taper", `The phase holding ${race.name} (${phase.weeklyHours} h) is not lighter than the build before it (${reference.name}, ${reference.weeklyHours} h).`);
    } else if (reference && phase.weeklyHours > reference.weeklyHours * TAPER_MAX_SHARE && !weeksOf(plan).some((week) => raceOf(week, [race]))) {
      add("warn", "shallow_taper", `The phase holding ${race.name} is ${(phase.weeklyHours / reference.weeklyHours * 100).toFixed(0)}% of the build before it (${phase.weeklyHours} h against ${reference.weeklyHours} h); the ${Math.round(TAPER_MAX_SHARE * 100)}% guideline is ${RISE_WARN_NOTE}.`);
    }
    const previous = phases[index - 1];
    const after = phases[index + 1];
    if (raceIndex < facts.races.length - 1 && after && previous && after.weeklyHours > previous.weeklyHours * RECOVERY_MAX_SHARE) {
      add("warn", "shallow_recovery", `After ${race.name} the next phase is ${after.weeklyHours} h against ${previous.weeklyHours} h before it; the ${Math.round(RECOVERY_MAX_SHARE * 100)}% guideline is ${RISE_WARN_NOTE}.`);
    }
  });

  phases.forEach((phase, index) => {
    const previous = phases[index - 1];
    if (!previous || isRecoveryPhase(previous) || facts.races.some((race) => previous.startDate <= race.date && race.date <= previous.endDate)) return;
    // Against the higher of the last two phases, so a rebuild after a light phase is not read as a jump.
    const reference = Math.max(previous.weeklyHours, phases[index - 2]?.weeklyHours ?? 0);
    const ratio = phase.weeklyHours / reference;
    if (ratio > RAMP_WARN) {
      // Weekly rises that are each within the bound can average more than it across a phase, so under a cited weekly bound the average of a phase only warns.
      const level = facts.riseFail === undefined && ratio > RAMP_FAIL ? "fail" : "warn";
      add(level, "phase_ramp", `${phase.name} is ${(ratio * 100 - 100).toFixed(0)}% above the higher of the two phases before it${guideline(level)}.`);
    }
  });

  if (facts.baselineWeekMinutes !== null) {
    const baselineHours = facts.baselineWeekMinutes / 60;
    const peak = Math.max(...phases.map((phase) => phase.weeklyHours));
    const note = `Peak phase ${peak.toFixed(1)} h against a recent ${baselineHours.toFixed(1)} h a week.`;
    if (peak < baselineHours * PEAK_LOW) add("warn", "peak_below_baseline", note);
    else if (peak > baselineHours * (facts.peakAllowance ?? PEAK_HIGH)) add("warn", "peak_above_baseline", note);
  }
}

/** Whether the plan details every week the phase holds. */
function fullyDetailed(phase: PlanPhase, weeks: readonly PlanWeek[]): boolean {
  const have = new Set(weeks.map((week) => week.weekStart));
  for (let start = addDaysISO(phase.startDate, -DAYS.indexOf(weekdayOf(phase.startDate))); start <= phase.endDate; start = addDaysISO(start, 7)) if (!have.has(start)) return false;
  return true;
}

function meso(plan: CoachPlan, facts: AuditFacts, out: Finding[]): void {
  const add = (level: Level, code: string, detail: string): void => { out.push({ level, scope: "meso", code, detail }); };
  const weeks = [...plan.detailedWeeks].sort((a, b) => a.weekStart.localeCompare(b.weekStart));
  const phases = [...plan.phases].sort((a, b) => a.startDate.localeCompare(b.startDate));
  if (weeks.length === 0) return add("fail", "no_detailed_weeks", "The plan has no detailed weeks.");

  if (weeks[0]!.weekStart !== facts.planStart) add("fail", "first_week", `The first detailed week starts ${weeks[0]!.weekStart}, not ${facts.planStart}.`);
  const unavailable = facts.unavailable ?? [];
  // The weeks the athlete said they cannot train in part are not judged, and are not the weeks another is read against.
  const live = weeks.filter((week) => !absentWeek(unavailable, week.weekStart));
  weeks.forEach((week, index) => {
    if (index > 0 && week.weekStart !== addDaysISO(weeks[index - 1]!.weekStart, 7)) add("fail", "week_gap", `Detailed week ${week.weekStart} does not follow ${weeks[index - 1]!.weekStart}.`);
    const minutes = minutesOf(week);
    if (facts.statedWeeklyMinutes !== undefined && minutes > facts.statedWeeklyMinutes) {
      const over = minutes > facts.statedWeeklyMinutes + Math.max(facts.statedWeeklyMinutes * STATED_TIME_SLACK, STATED_TIME_SLACK_MINUTES);
      add(over ? "fail" : "warn", "over_stated_time", `Week ${week.weekStart} is ${minutes} min, the athlete said they have ${facts.statedWeeklyMinutes}.`);
    }
    const before = live.filter((entry) => entry.weekStart < week.weekStart);
    const previous = before.at(-1);
    if (previous && !absentWeek(unavailable, week.weekStart) && !raceOf(previous, facts.races) && !raceOf(week, facts.races)) {
      // Against the higher of the last two weeks, and only for a rise of more than half an hour, so a rebuild after a light week or a small base is not read as a jump.
      const reference = Math.max(minutesOf(previous), before.at(-2) ? minutesOf(before.at(-2)!) : 0);
      const ratio = minutes / reference;
      if (ratio > RAMP_WARN && minutes - reference > RAMP_FLOOR_MINUTES) {
        const level = ratio > (facts.riseFail ?? RAMP_FAIL) ? "fail" : "warn";
        add(level, "week_ramp", `Week ${week.weekStart} is ${minutes} min, ${(ratio * 100 - 100).toFixed(0)}% above the higher of the two weeks before${guideline(level)}.`);
      }
    }
    const phase = phases.find((entry) => entry.startDate <= week.weekStart && week.weekStart <= entry.endDate);
    if (phase && !fullyDetailed(phase, weeks) && !absentWeek(unavailable, week.weekStart)) {
      const ratio = minutes / (phase.weeklyHours * 60);
      if (Math.abs(ratio - 1) > HOURS_TOLERANCE) add("warn", "phase_hours_mismatch", `Week ${week.weekStart} is ${minutes} min but ${phase.name} says ${phase.weeklyHours} h.`);
    }
    const sessions = sessionsOf(week);
    const runs = sessions.filter((session) => session.modality === "run").length;
    const swims = sessions.filter((session) => session.modality === "swim").length;
    if (runs < facts.minRunsPerWeek) add("fail", "runs_below_minimum", `Week ${week.weekStart} has ${runs} runs, the athlete keeps ${facts.minRunsPerWeek}.`);
    if (swims < facts.minSwimsPerWeek && !raceOf(week, facts.races)) add("warn", "swims_below_minimum", `Week ${week.weekStart} has ${swims} swims, the athlete wants ${facts.minSwimsPerWeek}.`);
  });

  for (const phase of phases) {
    if (!fullyDetailed(phase, weeks)) continue;
    const own = live.filter((week) => phase.startDate <= week.weekStart && week.weekStart <= phase.endDate);
    if (own.length === 0) continue;
    const mean = own.reduce((sum, week) => sum + minutesOf(week), 0) / own.length;
    // A phase's hours are the mean of its weeks, so a phase whose every week is detailed is judged as that mean, and its weeks are not each held to it: a taper steps down by design.
    // The tolerance is the one a single week has, since the weeks it is the mean of may each differ from their budget by what the budget check allows.
    if (Math.abs(mean / (phase.weeklyHours * 60) - 1) > HOURS_TOLERANCE) add("warn", "phase_hours_mismatch", `${phase.name} says ${phase.weeklyHours} h a week but its ${own.length} week${own.length === 1 ? "" : "s"} average ${Math.round(mean)} min.`);
  }

  if (facts.baselineWeekMinutes !== null) {
    const first = minutesOf(weeks[0]!);
    const reference = facts.startFromMinutes ?? facts.baselineWeekMinutes;
    const ratio = first / reference;
    const detail = `First week ${first} min against ${facts.startFromMinutes !== undefined ? "the last weeks" : "a recent"} ${reference} min a week (${(ratio * 100).toFixed(0)}%).`;
    // A rise of half an hour or less is a start from a small base, as in the week-to-week ramp, and not a jump.
    if (ratio > (facts.riseFail ?? BASELINE_HIGH) && first - reference > RAMP_FLOOR_MINUTES) add("fail", "load_jump_from_baseline", detail);
    else if (facts.riseFail !== undefined && ratio > BASELINE_HIGH && first - reference > RAMP_FLOOR_MINUTES) add("warn", "load_jump_from_baseline", `${detail} The ${Math.round((BASELINE_HIGH - 1) * 100)}% guideline is ${RISE_WARN_NOTE}.`);
    else if (ratio < BASELINE_LOW) add("warn", "load_drop_from_baseline", `${detail} The ${Math.round(BASELINE_LOW * 100)}% guideline is ${RISE_WARN_NOTE}.`);
  }
}

function micro(plan: CoachPlan, facts: AuditFacts, out: Finding[]): void {
  const add = (level: Level, code: string, detail: string): void => { out.push({ level, scope: "micro", code, detail }); };
  const weeks = [...plan.detailedWeeks].sort((a, b) => a.weekStart.localeCompare(b.weekStart));
  const held = new Map<string, number>();

  weeks.forEach((week, index) => {
    const raced = raceOf(week, facts.races);
    const trainingDays = DAYS.filter((day) => (week.days[day] ?? []).length > 0);
    if (trainingDays.length > facts.maxTrainingDays) add("fail", "too_many_days", `Week ${week.weekStart} trains ${trainingDays.length} days, the limit is ${facts.maxTrainingDays}.`);
    if (trainingDays.length === 7) add("fail", "no_rest_day", `Week ${week.weekStart} has no rest day.`);
    for (const day of DAYS) {
      const sessions = week.days[day] ?? [];
      const dayMinutes = sessions.reduce((sum, session) => sum + session.minutes, 0);
      if (sessions.length > 0 && dayMinutes < MIN_SESSION_MINUTES) add("warn", "tiny_session", `${week.weekStart} ${day}: ${dayMinutes} min in total.`);
      if (sessions.length > facts.maxSessionsPerDay) add("fail", "too_many_sessions", `${week.weekStart} ${day} has ${sessions.length} sessions, the limit is ${facts.maxSessionsPerDay}.`);
      if (sessions.filter((session) => session.intensity !== "easy" && session.minutes >= DOUBLE_MIN_MINUTES).length > 1) add("warn", "heavy_double", `${week.weekStart} ${day} pairs two sessions that are not easy.`);
      for (const session of sessions) {
        const isRace = raced?.date === addDaysISO(week.weekStart, DAYS.indexOf(day));
        if (!isRace && unavailableOn(facts.unavailable ?? [], session.modality, addDaysISO(week.weekStart, DAYS.indexOf(day)))) add("fail", "scheduled_while_unavailable", `${week.weekStart} ${day}: a ${session.modality} session on a day the athlete said they cannot do it.`);
        const limit = isRace ? null : limitOn(facts.sessionLimits ?? [], session.modality, day, addDaysISO(week.weekStart, DAYS.indexOf(day)));
        if (limit !== null && session.minutes > limit) add("fail", "over_session_limit", `${week.weekStart} ${day}: a ${session.modality} session of ${session.minutes} min, the athlete can fit in ${limit}.`);
        if (!isRace && session.minutes > (facts.maxSessionMinutes?.[session.modality] ?? MAX_SESSION_MINUTES)) add("warn", "long_session", `${week.weekStart} ${day}: ${session.minutes} min.`);
        for (const term of facts.restricted) {
          const match = new RegExp(term.pattern, "i").exec(session.title);
          if (match && !NEGATION.test(session.title.slice(0, match.index))) add("fail", "restricted_movement", `${week.weekStart} ${day} mentions ${term.label}: "${match[0]}".`);
        }
        for (const term of facts.held) {
          const match = new RegExp(term.pattern, "i").exec(session.title);
          if (match && !NEGATION.test(session.title.slice(0, match.index))) held.set(term.label, (held.get(term.label) ?? 0) + 1);
        }
      }
    }

    const hardDays = DAYS.map((day) => (week.days[day] ?? []).some((session) => session.intensity === "hard"));
    hardDays.forEach((hard, position) => {
      const next = position === 6 ? weeks[index + 1]?.days.Mon : week.days[DAYS[position + 1]!];
      if (hard && (next ?? []).some((session) => session.intensity === "hard")) add("fail", "hard_back_to_back", `Hard sessions on consecutive days around ${week.weekStart} ${DAYS[position]}.`);
    });
    const hardSessions = sessionsOf(week).filter((session) => session.intensity === "hard").length;
    if (hardSessions > (raced ? 3 : 2)) add("warn", "many_hard_sessions", `Week ${week.weekStart} has ${hardSessions} hard sessions.`);

    if (facts.mustKeep) {
      const pattern = new RegExp(facts.mustKeep.pattern, "i");
      if (!sessionsOf(week).some((session) => pattern.test(session.title))) add("warn", "must_keep_missing", `Week ${week.weekStart} has no ${facts.mustKeep.label}.`);
    }

    if (raced) {
      const day = weekdayOf(raced.date);
      const raceSessions = week.days[day] ?? [];
      const raceModality = raced.modality ?? "hyrox";
      if (!raceSessions.some((session) => session.modality === raceModality && session.intensity === "hard")) add("fail", "race_not_scheduled", `${raced.name} on ${raced.date} (${day}) is not a hard ${raceModality} session.`);
      const dayIndex = DAYS.indexOf(day);
      const before = dayIndex === 0 ? weeks[index - 1]?.days.Sun : week.days[DAYS[dayIndex - 1]!];
      const heavy = (before ?? []).filter((session) => session.minutes > 30 || session.intensity !== "easy");
      // A run another coach programs is not the head coach's to move, so it is noted and not held against the plan.
      if (heavy.some((session) => !session.external)) add("warn", "day_before_race", `The day before ${raced.name} is not rest or a short easy session.`);
      else if (heavy.length > 0) add("info", "external_run_day_before_race", `A run the athlete's other coach programs falls the day before ${raced.name}.`);
      // The week before is the last one the athlete could train in on every day: a week they could not is lighter for that, not for the plan.
      const previousWeek = weeks.slice(0, index).reverse().find((entry) => !absentWeek(facts.unavailable ?? [], entry.weekStart));
      if (previousWeek) {
        const trainingMinutes = minutesOf(week);
        const ratio = trainingMinutes / minutesOf(previousWeek);
        const before = previousWeek.weekStart === addDaysISO(week.weekStart, -7) ? "the week before" : `the week of ${previousWeek.weekStart}`;
        if (ratio >= 1) add("fail", "race_week_not_reduced", `Race week training is ${trainingMinutes} min against ${minutesOf(previousWeek)} min ${before}.`);
        else if (ratio > RACE_WEEK_WARN) add("warn", "race_week_shallow", `Race week training is ${(ratio * 100).toFixed(0)}% of ${before}.`);
        else add("info", "race_week_reduction", `Race week training is ${(ratio * 100).toFixed(0)}% of ${before}.`);
      }
    }
  });
  for (const [label, count] of held) add("info", "held_movement", `${label} appears in ${count} session${count === 1 ? "" : "s"}.`);
}

const NARRATIVE = (plan: CoachPlan): string => [plan.goalAssessment, ...plan.assumptions, ...plan.lifestyle, ...plan.monitoring, ...plan.phases.map((phase) => phase.rationale)].join("\n");
const FIGURE = /(\d+(?:[.,]\d+)?)\s?(km|kg|bpm|ms|hours?|h)\b/gi;
const PACE = /\b(\d{1,2}):(\d{2})\s?\/\s?km/gi;

/** Figures the coach cites about the athlete that match nothing it was given; each needs a human look, since a sum or a ratio is legitimate. */
export function groundingTriage(plan: CoachPlan, evidence: readonly number[]): Finding[] {
  const known = new Set<number>();
  for (const value of evidence) { known.add(value); known.add(Math.round(value)); known.add(Math.round(value * 10) / 10); known.add(Math.round(value * 100) / 100); }
  const text = NARRATIVE(plan);
  const out: Finding[] = [];
  const seen = new Set<string>();
  const check = (token: string, value: number) => {
    if (seen.has(token)) return;
    seen.add(token);
    if (!known.has(value) && !known.has(Math.round(value * 10) / 10)) out.push({ level: "info", scope: "grounding", code: "unmatched_figure", detail: `"${token}" matches no figure the coach was given.` });
  };
  for (const match of text.matchAll(FIGURE)) check(match[0], Number(match[1]!.replace(",", ".")));
  for (const match of text.matchAll(PACE)) check(match[0], Number(match[1]) * 60 + Number(match[2]));
  return out;
}

/** Deterministic checks of a plan against facts about the athlete. Whether the plan is wise is for a reviewer. */
export function auditPlan(plan: CoachPlan, facts: AuditFacts): Finding[] {
  const out: Finding[] = [];
  macro(plan, facts, out);
  meso(plan, facts, out);
  micro(plan, facts, out);
  out.push(...groundingTriage(plan, facts.evidence));
  return out;
}

export function summariseFindings(findings: readonly Finding[]): Record<Level, number> {
  return { fail: findings.filter((finding) => finding.level === "fail").length, warn: findings.filter((finding) => finding.level === "warn").length, info: findings.filter((finding) => finding.level === "info").length };
}
