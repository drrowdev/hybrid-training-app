import { DAYS, type CoachPlan, type Day, type PlanSession } from "./plan-eval";
import type { RunnerProfile } from "./run-profile";
import {
  LIMIT_SLACK_MINUTES, dayDate, effortMinutes, intensityRank, previousWeekMinutes, runMaxMinutes, weekMaxMinutes,
  type EffortMinutes, type RunFlag, type RunWeek,
} from "./run-specialist";
import { readParts, type CoachPart } from "./session-parts";

export type RunFinding = { level: "fail" | "warn"; code: string; where: string; detail: string };

const HARD_SHARE_MAX = 0.25;
const EASY_SHARE_MIN = 0.65;
const SHARES_FROM_MINUTES = 45;
const MODERATE_HARD_SHARE = 0.15;
const STRESS_HARD_MINUTES = 5;
const LONG_RUN_MINUTES = 45;
const LONG_RUN_VS_MEDIAN = 1.4;
const WARM_UP_MINUTES = 5;
const LENGTH_LOW = 0.8;
const LENGTH_HIGH = 1.2;
const HEAD_BUDGET_OVER = 1.1;
const CUT_UNEXPLAINED = 0.75;
const EASY_HR_SLACK = 5;
const EASY_PACE_SLACK_S = 15;
const FASTEST_LAP_SLACK_S = 5;
const RACE_BEFORE_DAYS = 3;
const RACE_AFTER_DAYS = 2;
const RACE_BEFORE_HARD_MINUTES = 5;
const RACE_BEFORE_RUN_MINUTES = 40;
const RACE_AFTER_RUN_MINUTES = 30;
const RETURN_NO_HARD_DAYS = 14;
const NOTE_FROM_MINUTES = 45;
const NOTE_WARN_CHARS = 400;
const NOTE_FAIL_CHARS = 650;
const GAP_DAYS = 14;
const RETURN_RUN_MINUTES = 30;

const PACE = /(\d{1,2}):([0-5]\d)(?:\s*(?:-|–|to)\s*(\d{1,2}):([0-5]\d))?\s*(?:min\s*)?\/\s*km/gi;
const HEART = /(\d{2,3})(?:\s*(?:-|–|to)\s*(\d{2,3}))?\s*bpm/gi;
const PLACEHOLDER = /^coach\s+(slot|quality|long)/i;
const CALIBRATION = /calibrat|test/i;

/** The paces, in seconds per kilometre, and heart rates a label states. */
export function targetsIn(text: string): { paces: number[]; heart: number[] } {
  const paces: number[] = [];
  for (const match of text.matchAll(PACE)) {
    paces.push(Number(match[1]) * 60 + Number(match[2]));
    if (match[3] !== undefined) paces.push(Number(match[3]) * 60 + Number(match[4]));
  }
  const heart: number[] = [];
  for (const match of text.matchAll(HEART)) {
    heart.push(Number(match[1]));
    if (match[2] !== undefined) heart.push(Number(match[2]));
  }
  return { paces, heart };
}

type Interval = { label: string; effort: string; seconds: number };

function intervalsOf(parts: readonly CoachPart[], typicalPace: number): Interval[] {
  return parts.flatMap((part) => part.kind !== "cardio" ? [] : Array.from({ length: part.repeats ?? 1 }, () =>
    part.intervals.map((interval) => ({
      label: interval.label, effort: interval.effort,
      seconds: interval.seconds ?? (interval.metres ?? 0) / 1000 * (interval.effort === "hard" ? typicalPace * 0.9 : typicalPace),
    }))).flat());
}

type Run = { day: Day; slot: number; date: string; session: PlanSession; effort: EffortMinutes; where: string };

/**
 * Judges the runs of a plan the running specialist wrote against the athlete's own running and the
 * head coach's allocation. `weeks` are the slots as the head coach set them, from `runWeeks` before the
 * specialist wrote anything. The limits are recomputed from the minutes the plan holds, so cutting a week
 * lowers the next week's allowance.
 */
export function checkRuns(plan: CoachPlan, profile: RunnerProfile, weeks: readonly RunWeek[], flags: readonly RunFlag[] = []): RunFinding[] {
  const findings: RunFinding[] = [];
  const add = (level: RunFinding["level"], code: string, where: string, detail: string) => { findings.push({ level, code, where, detail }); };
  const typical = profile.typicalPaceSecPerKm ?? 360;
  const actual = new Map<string, number>();
  const all: Run[] = [];
  let longestPlanned = 0;
  const flagged = flags.map((flag) => `${flag.where} ${flag.issue}`.toLowerCase()).join(" ");

  for (const head of weeks) {
    const week = plan.detailedWeeks.find((entry) => entry.weekStart === head.weekStart);
    if (!week) continue;
    const runs: Run[] = [];
    for (const day of DAYS) {
      (week.days[day] ?? []).forEach((session, index) => {
        if (session.modality !== "run" || session.race) return;
        const where = `${week.weekStart} ${day} #${index}`;
        const parts = readParts(session.parts).parts;
        runs.push({ day, slot: index, date: dayDate(week.weekStart, day), session, effort: effortMinutes(parts, typical), where });
      });
    }
    const total = runs.reduce((sum, run) => sum + run.session.minutes, 0);
    const slotFor = (run: Run) => head.slots.find((slot) => slot.day === run.day && slot.slot === run.slot);

    for (const run of runs) {
      const { session, effort, where } = run;
      const parts = readParts(session.parts).parts;
      if (parts.length === 0) { add("fail", "run_unfilled", where, "The run has no parts."); continue; }
      if (PLACEHOLDER.test(session.title.trim())) add("fail", "run_placeholder", where, `"${session.title.slice(0, 60)}" is a placeholder title.`);
      const slot = slotFor(run);
      if (slot && intensityRank(session.intensity) > intensityRank(slot.intensity)) add("fail", "run_slot_intensity", where, `The head coach allowed ${slot.intensity}, the run is ${session.intensity}.`);
      if (session.intensity === "easy" && (effort.hard > 0 || effort.steady > 0)) add("fail", "run_intensity_content", where, "An easy run holds steady or hard efforts.");
      if (session.intensity === "moderate" && effort.total > 0 && effort.hard > effort.total * MODERATE_HARD_SHARE + 0.5) add("fail", "run_intensity_content", where, `A moderate run holds ${Math.round(effort.hard)} min at hard effort.`);
      if (session.intensity === "hard" && effort.hard < 8) add("warn", "run_quality_thin", where, `A hard run holds ${Math.round(effort.hard)} min at hard effort.`);
      if (effort.total < session.minutes * LENGTH_LOW || effort.total > session.minutes * LENGTH_HIGH) add("fail", "run_length", where, `The parts add up to ${Math.round(effort.total)} min, the run says ${session.minutes}.`);

      const intervals = intervalsOf(parts, typical);
      if (effort.steady + effort.hard > 0) {
        const first = intervals[0];
        const last = intervals.at(-1);
        const easyEffort = (interval: Interval | undefined) => interval !== undefined && (interval.effort === "easy" || interval.effort === "recovery") && interval.seconds >= WARM_UP_MINUTES * 60;
        if (!easyEffort(first)) add("fail", "run_no_warmup", where, `A run with steady or hard efforts starts with at least ${WARM_UP_MINUTES} min easy.`);
        if (!easyEffort(last)) add("fail", "run_no_cooldown", where, `A run with steady or hard efforts ends with at least ${WARM_UP_MINUTES} min easy.`);
      }
      const noted = parts.some((part) => part.kind === "cardio" && (part.notes ?? "").trim() !== "");
      if (!noted && (effort.hard > 0 || session.minutes >= NOTE_FROM_MINUTES)) add("warn", "run_no_note", where, "A run with hard efforts or of 45 minutes or more has no note on how to know it went right and when to stop.");
      for (let at = 1; at < intervals.length; at++) {
        if (intervals[at]!.effort === "hard" && intervals[at - 1]!.effort === "hard") { add("fail", "run_no_recovery", where, "Hard efforts run back to back; program the recovery between them as an interval."); break; }
      }
      for (const part of parts) {
        const length = part.kind === "cardio" ? (part.notes ?? "").length : 0;
        if (length > NOTE_FAIL_CHARS) add("fail", "run_note_long", where, `A note of ${length} characters; keep it to the start check, the stop rule and the next step, under ${NOTE_WARN_CHARS}.`);
        else if (length > NOTE_WARN_CHARS) add("warn", "run_note_long", where, `A note of ${length} characters is longer than ${NOTE_WARN_CHARS}.`);
      }
      checkTargets(intervals, profile, where, add);
    }

    const cap = weekMaxMinutes(previousWeekMinutes(week.weekStart, profile, actual), profile);
    if (cap !== null && total > cap + LIMIT_SLACK_MINUTES) add("fail", "run_ramp", week.weekStart, `${total} min of running; the most this week allows is ${cap}.`);
    if (total > head.headMinutes * HEAD_BUDGET_OVER + LIMIT_SLACK_MINUTES) add("fail", "run_added_minutes", week.weekStart, `${total} min of running; the head coach gave ${head.headMinutes}.`);
    const target = cap === null ? head.headMinutes : Math.min(head.headMinutes, cap);
    if (target > 0 && total < target * CUT_UNEXPLAINED && !/cut|shorten|reduc|limit|ramp|cap/.test(flagged)) add("warn", "run_cut_unexplained", week.weekStart, `${total} min of running against ${target} allowed, with no flag saying why.`);
    const longCap = runMaxMinutes(profile, longestPlanned);
    for (const run of runs) if (run.session.minutes > longCap + LIMIT_SLACK_MINUTES) add("fail", "run_long_jump", run.where, `${run.session.minutes} min; the longest run this week allows is ${longCap}.`);
    longestPlanned = Math.max(longestPlanned, ...runs.map((run) => run.session.minutes));
    actual.set(week.weekStart, total);

    const sum = runs.reduce<EffortMinutes>((acc, run) => ({ easy: acc.easy + run.effort.easy, steady: acc.steady + run.effort.steady, hard: acc.hard + run.effort.hard, total: acc.total + run.effort.total }), { easy: 0, steady: 0, hard: 0, total: 0 });
    if (sum.total >= SHARES_FROM_MINUTES) {
      if (sum.hard > sum.total * HARD_SHARE_MAX) add("fail", "run_hard_share", week.weekStart, `${Math.round(sum.hard)} of ${Math.round(sum.total)} min at hard effort.`);
      if (sum.easy < sum.total * EASY_SHARE_MIN) add("fail", "run_easy_share", week.weekStart, `${Math.round(sum.easy)} of ${Math.round(sum.total)} min easy.`);
    }

    const sorted = runs.map((run) => run.session.minutes).sort((a, b) => a - b);
    const median = sorted.length === 0 ? 0 : sorted[Math.floor(sorted.length / 2)]!;
    const stress = runs.filter((run) => run.effort.hard >= STRESS_HARD_MINUTES || (run.session.minutes >= LONG_RUN_MINUTES && runs.length > 1 && run.session.minutes >= median * LONG_RUN_VS_MEDIAN));
    for (const a of stress) for (const b of stress) {
      if (a.date < b.date && Date.parse(b.date) - Date.parse(a.date) <= 86_400_000) add("fail", "run_spacing", `${a.where} and ${b.where}`, "Two hard or long runs on consecutive days.");
    }
    all.push(...runs);
  }

  const first = all.filter((run) => run.effort.hard > 0).sort((a, b) => a.date.localeCompare(b.date))[0];
  if (first && profile.evidence !== "usable") {
    const text = `${first.session.title} ${readParts(first.session.parts).parts.map((part) => (part.kind === "cardio" ? part.notes ?? "" : "")).join(" ")}`;
    if (!CALIBRATION.test(text)) add("fail", "run_no_calibration", first.where, `The data does not support hard-effort paces (evidence: ${profile.evidence}), so the first run with hard efforts is a calibration.`);
  }

  const raceDates = weeks.flatMap((week) => week.races.map((race) => race.date));
  for (const race of raceDates) {
    for (const run of all) {
      const offset = Math.round((Date.parse(race) - Date.parse(run.date)) / 86_400_000);
      if (offset > 0 && offset <= RACE_BEFORE_DAYS && (run.effort.hard > RACE_BEFORE_HARD_MINUTES || run.session.minutes > RACE_BEFORE_RUN_MINUTES)) add("fail", "run_race_before", run.where, `${offset} day${offset === 1 ? "" : "s"} before the race on ${race}: ${run.session.minutes} min with ${Math.round(run.effort.hard)} min hard.`);
      if (offset < 0 && -offset <= RACE_AFTER_DAYS && (run.effort.hard > 0 || run.session.minutes > RACE_AFTER_RUN_MINUTES)) add("fail", "run_race_after", run.where, `${-offset} day${offset === -1 ? "" : "s"} after the race on ${race}: ${run.session.minutes} min with ${Math.round(run.effort.hard)} min hard.`);
    }
  }

  if (profile.daysSinceLastRun !== null && all.length > 0) {
    const lastRun = new Date(Date.parse(`${profile.asOf}T00:00:00Z`) - profile.daysSinceLastRun * 86_400_000).toISOString().slice(0, 10);
    const next = [...all].sort((a, b) => a.date.localeCompare(b.date))[0]!;
    const gap = Math.round((Date.parse(next.date) - Date.parse(lastRun)) / 86_400_000);
    if (gap >= GAP_DAYS && (next.session.minutes > RETURN_RUN_MINUTES || next.effort.hard > 0 || next.effort.steady > 0)) add("fail", "run_return", next.where, `The first run after ${gap} days without running is ${next.session.minutes} min with efforts.`);
    if (gap >= GAP_DAYS) {
      for (const run of all) {
        if (run !== next && run.effort.hard > 0 && Date.parse(run.date) - Date.parse(next.date) < RETURN_NO_HARD_DAYS * 86_400_000) add("fail", "run_return_hard", run.where, `Hard efforts ${Math.round((Date.parse(run.date) - Date.parse(next.date)) / 86_400_000)} days into a return from ${gap} days without running.`);
      }
    }
  }
  return findings;
}

function checkTargets(intervals: readonly Interval[], profile: RunnerProfile, where: string, push: (level: RunFinding["level"], code: string, where: string, detail: string) => void): void {
  const easyFast = profile.paceAtHr?.easy?.fastSecPerKm ?? profile.typicalPaceSecPerKm;
  const lapFloor = profile.fastestLapPaceSecPerKm ?? profile.fastestPaceSecPerKm;
  for (const interval of intervals) {
    const { paces, heart } = targetsIn(interval.label);
    const easy = interval.effort === "easy" || interval.effort === "recovery";
    if (easy && interval.seconds >= WARM_UP_MINUTES * 60 && profile.hrBands && heart.length === 0 && paces.length === 0) push("warn", "run_no_target", where, `"${interval.label.slice(0, 50)}" has no heart-rate or pace target.`);
    if (!easy && heart.length === 0 && paces.length === 0) push("warn", "run_no_target", where, `"${interval.label.slice(0, 50)}" has no pace or heart-rate target.`);
    if (easy) {
      if (profile.hrBands && heart.some((bpm) => bpm > profile.hrBands!.easy[1] + EASY_HR_SLACK)) push("fail", "run_hr_easy", where, `"${interval.label.slice(0, 50)}" gives ${Math.max(...heart)} bpm; easy running stays under ${profile.hrBands.easy[1]}.`);
      if (easyFast !== null && paces.some((pace) => pace < easyFast - EASY_PACE_SLACK_S)) push("fail", "run_pace_easy", where, `"${interval.label.slice(0, 50)}" is faster than the athlete's easy running.`);
    } else {
      if (lapFloor === null && paces.length > 0) push("fail", "run_pace_unsupported", where, `"${interval.label.slice(0, 50)}" gives a pace with no running data behind it.`);
      else if (lapFloor !== null && paces.some((pace) => pace < lapFloor - FASTEST_LAP_SLACK_S)) push("fail", "run_pace_fast", where, `"${interval.label.slice(0, 50)}" is faster than the athlete has run.`);
      if (profile.hr.maxObservedBpm !== null && heart.some((bpm) => bpm > profile.hr.maxObservedBpm!)) push("fail", "run_hr_hard", where, `"${interval.label.slice(0, 50)}" gives more than the highest heart rate recorded.`);
    }
  }
}
