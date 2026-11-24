import { addDaysToYmd, mondayOfYmd } from "../dates";
import type { GarminModality } from "./garmin-modality";
import type { GarminSummary } from "./garmin-summary";
import { readinessFromGarmin, type Readiness } from "./readiness";
import { DAYS, type CoachPlan, type Modality, type PlanSession } from "./plan-eval";
import type { TrainingSummary } from "./training-summary";

/** Which recorded activities count as having done a planned session of each kind. */
const COUNTS_AS: Record<Modality, readonly GarminModality[]> = {
  run: ["run"],
  strength: ["strength"],
  hyrox: ["hyrox", "strength", "row", "other"],
  swim: ["swim"],
  mobility: ["class", "other", "walk"],
  bike: ["bike"],
};
/** A session done a day early or late still counts. */
const SHIFT_DAYS = 1;
const MIN_PLANNED_FOR_ADHERENCE = 60;

export type Totals = { sessions: number; minutes: number };
export type WeekReview = {
  weekStart: string;
  /** Planned sessions on days before today. */
  planned: Totals;
  actual: Totals;
  missed: { where: string; title: string; modality: Modality; minutes: number }[];
  /** Recorded activities that no planned session accounts for. Walks are not counted. */
  extra: { date: string; modality: GarminModality; minutes: number }[];
  /** Actual minutes of matched sessions over planned minutes; null when little was planned. */
  adherence: number | null;
};

export type Signals = {
  hrv: { last7: number | null; baseline: number | null; changePct: number | null };
  restingHr: { last7: number | null; baseline: number | null; change: number | null };
  sleepHours: { last7: number | null; baseline: number | null };
  sessionRpe: { recent: number | null; before: number | null; change: number | null };
};

export type ReviewFlag = "hrv_down" | "resting_hr_up" | "sleep_short" | "rpe_up" | "low_adherence" | "ahead_of_plan" | "run_ramp_high";

/** The athlete's recorded running by week, whoever programs it, and how the last complete week compares with the larger of the two before it. */
export type Running = { weeklyMinutes: { weekStart: string; minutes: number }[]; lastWeekVsBeforePct: number | null };

export type PlanVsActual = { asOf: string; weeks: WeekReview[]; signals: Signals; flags: ReviewFlag[]; readiness: Readiness; running: Running };

const round = (value: number, places = 1) => Math.round(value * 10 ** places) / 10 ** places;
const mean = (values: number[]) => (values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length);
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

const HRV_DOWN_PCT = -10;
const RESTING_UP_BPM = 4;
const SLEEP_SHORT_HOURS = 6.5;
const RPE_UP = 1;
const LOW_ADHERENCE = 0.7;
const AHEAD_ADHERENCE = 0.95;
const RUN_RAMP_HIGH = 1.15;
const RUN_RAMP_FROM_MINUTES = 30;
const AHEAD_HRV_PCT = 3;
const AHEAD_RPE = -0.5;

function weekReview(weekStart: string, sessions: { day: number; session: PlanSession; index: number; day3: string }[], actual: GarminSummary["activities"], asOf: string): WeekReview {
  const past = sessions.filter((entry) => !entry.session.race && addDaysToYmd(weekStart, entry.day) < asOf);
  const free = actual.filter((activity) => activity.date >= weekStart && activity.date < addDaysToYmd(weekStart, 7) && activity.date <= asOf).map((activity) => ({ activity, used: false }));
  const done: { minutes: number }[] = [];
  const missed: WeekReview["missed"] = [];
  const plannedTotals: Totals = { sessions: 0, minutes: 0 };
  for (const entry of past) {
    plannedTotals.sessions++;
    plannedTotals.minutes += entry.session.minutes;
    const date = addDaysToYmd(weekStart, entry.day);
    const match = free
      .filter((candidate) => !candidate.used && COUNTS_AS[entry.session.modality].includes(candidate.activity.modality) && Math.abs(daysBetween(date, candidate.activity.date)) <= SHIFT_DAYS)
      .sort((a, b) => Math.abs(daysBetween(date, a.activity.date)) - Math.abs(daysBetween(date, b.activity.date)))[0];
    if (match) { match.used = true; done.push({ minutes: Math.min(match.activity.minutes, entry.session.minutes * 1.5) }); }
    else missed.push({ where: `${weekStart} ${entry.day3} #${entry.index}`, title: entry.session.title, modality: entry.session.modality, minutes: entry.session.minutes });
  }
  const actualMinutes = done.reduce((sum, entry) => sum + entry.minutes, 0);
  return {
    weekStart, planned: plannedTotals, actual: { sessions: done.length, minutes: Math.round(actualMinutes) }, missed,
    extra: free.filter((candidate) => !candidate.used && candidate.activity.modality !== "walk").map((candidate) => ({ date: candidate.activity.date, modality: candidate.activity.modality, minutes: candidate.activity.minutes })),
    adherence: plannedTotals.minutes >= MIN_PLANNED_FOR_ADHERENCE ? round(actualMinutes / plannedTotals.minutes, 2) : null,
  };
}

/**
 * What happened against a plan since it was written: which planned sessions were done, missed or
 * replaced, how hard they felt, and what recovery did. Pure; the signals are numbers with fixed
 * thresholds, and the judgement about what to change is the coach's.
 */
export function planVsActual(plan: Pick<CoachPlan, "detailedWeeks">, garmin: GarminSummary | null, training: TrainingSummary | null, asOf: string): PlanVsActual {
  const weeks = plan.detailedWeeks
    .filter((week) => week.weekStart <= asOf && garmin !== null)
    .map((week) => {
      const sessions = DAYS.flatMap((day3, day) => (week.days[day3] ?? []).map((session, index) => ({ day, session, index, day3 })));
      return weekReview(week.weekStart, sessions, garmin!.activities, asOf);
    });

  const health = garmin?.health ?? null;
  const change = (now: number | null | undefined, base: number | null | undefined) => (now == null || base == null ? null : round(now - base));
  const hrvChange = health?.avg7.hrvMs != null && health.avg28.hrvMs ? round((health.avg7.hrvMs - health.avg28.hrvMs) / health.avg28.hrvMs * 100) : null;
  const thisWeek = mondayOfYmd(asOf);
  const rpeWeeks = (training?.weeks ?? []).filter((week) => week.avgSessionRpe !== null && week.weekStart < thisWeek);
  const recentRpe = rpeWeeks.at(-1)?.avgSessionRpe ?? null;
  const before = mean(rpeWeeks.slice(-7, -1).map((week) => week.avgSessionRpe!));
  const signals: Signals = {
    hrv: { last7: health?.avg7.hrvMs ?? null, baseline: health?.avg28.hrvMs ?? null, changePct: hrvChange },
    restingHr: { last7: health?.avg7.restingBpm ?? null, baseline: health?.avg28.restingBpm ?? null, change: change(health?.avg7.restingBpm, health?.avg28.restingBpm) },
    sleepHours: { last7: health?.avg7.sleepHours ?? null, baseline: health?.avg28.sleepHours ?? null },
    sessionRpe: { recent: recentRpe, before: before === null ? null : round(before), change: recentRpe === null || before === null ? null : round(recentRpe - before) },
  };

  const flags: ReviewFlag[] = [];
  if (signals.hrv.changePct !== null && signals.hrv.changePct <= HRV_DOWN_PCT) flags.push("hrv_down");
  if (signals.restingHr.change !== null && signals.restingHr.change >= RESTING_UP_BPM) flags.push("resting_hr_up");
  if (signals.sleepHours.last7 !== null && signals.sleepHours.last7 < SLEEP_SHORT_HOURS) flags.push("sleep_short");
  if (signals.sessionRpe.change !== null && signals.sessionRpe.change >= RPE_UP) flags.push("rpe_up");
  const planned = weeks.reduce((sum, week) => sum + week.planned.minutes, 0);
  const done = weeks.reduce((sum, week) => sum + week.actual.minutes, 0);
  const overall = planned >= MIN_PLANNED_FOR_ADHERENCE ? done / planned : null;
  const lowestWeek = weeks.flatMap((week) => (week.adherence === null ? [] : [week.adherence])).sort((a, b) => a - b)[0];
  if ((overall !== null && overall < LOW_ADHERENCE) || (lowestWeek !== undefined && lowestWeek < LOW_ADHERENCE)) flags.push("low_adherence");
  const recovering = !flags.some((flag) => flag === "hrv_down" || flag === "resting_hr_up" || flag === "sleep_short" || flag === "rpe_up");
  if (overall !== null && overall >= AHEAD_ADHERENCE && recovering && signals.hrv.changePct !== null && signals.hrv.changePct >= AHEAD_HRV_PCT && signals.sessionRpe.change !== null && signals.sessionRpe.change <= AHEAD_RPE) flags.push("ahead_of_plan");
  const runWeeks = (garmin?.weeks ?? []).filter((week) => week.weekStart < thisWeek).sort((a, b) => a.weekStart.localeCompare(b.weekStart)).map((week) => ({ weekStart: week.weekStart, minutes: week.minutes.run }));
  const lastRun = runWeeks.at(-1);
  const before2 = Math.max(0, ...runWeeks.slice(-3, -1).map((week) => week.minutes));
  const running: Running = { weeklyMinutes: runWeeks.slice(-6), lastWeekVsBeforePct: lastRun && before2 > 0 ? round((lastRun.minutes - before2) / before2 * 100) : null };
  if (lastRun && lastRun.minutes >= RUN_RAMP_FROM_MINUTES && before2 > 0 && lastRun.minutes > before2 * RUN_RAMP_HIGH) flags.push("run_ramp_high");
  return { asOf, weeks, signals, flags, readiness: readinessFromGarmin(garmin, asOf), running };
}
