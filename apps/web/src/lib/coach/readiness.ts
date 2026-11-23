import { addDaysToYmd } from "../dates";
import type { GarminSummary } from "./garmin-summary";

export type ReadinessState = "ready" | "caution" | "recover" | "unknown";

export type Readiness = {
  asOf: string;
  state: ReadinessState;
  /** The share of the planned load to aim for over the next few days. */
  loadFactor: number;
  illnessSuspected: boolean;
  /** From how many recent days have both HRV and resting heart rate. */
  confidence: "low" | "medium" | "high";
  /** Plain statements, with the numbers, that the state rests on. */
  reasons: string[];
  figures: {
    hrvChange7Pct: number | null;
    hrvChange3Pct: number | null;
    restingChange7: number | null;
    restingChange3: number | null;
    sleepHours7: number | null;
    sleepDebtHours7: number | null;
    /** The last complete week's minutes over the mean of the three before it. */
    loadRatio: number | null;
  };
};

// heuristic, no calibration data: thresholds follow common practice for HRV, resting heart rate and sleep, and are
// the owner's to adjust once there is enough of his own history to see what a bad week looks like for him.
const HRV_DOWN_PCT = -10;
const RESTING_UP = 4;
const SLEEP_SHORT = 6.5;
const SLEEP_NEED = 7.5;
const DEBT_HOURS = 5;
const LOAD_SPIKE = 1.5;
const ILL_HRV_PCT = -15;
const ILL_RESTING = 6;
const DAYS_WINDOW = 10;
const MIN_DAYS = 3;
const HIGH_DAYS = 7;
const MEDIUM_DAYS = 4;
const LOAD_FACTOR = { ready: 1, caution: 0.85, recover: 0.7, ill: 0.5, unknown: 1 } as const;

const round = (value: number, places = 1) => Math.round(value * 10 ** places) / 10 ** places;
const mean = (values: number[]) => (values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length);
const pct = (now: number | null, base: number | null | undefined) => (now === null || !base ? null : round((now - base) / base * 100));
const diff = (now: number | null, base: number | null | undefined) => (now === null || base == null ? null : round(now - base));

/**
 * Turns the watch's sleep, HRV and resting heart rate into a state for the next few days: ready, caution,
 * recover or unknown, with the numbers behind it. Pure and deliberately plain; the coach reads it, and says what
 * it changes. Without enough recent days it says unknown rather than guess.
 */
export function readinessFromGarmin(garmin: GarminSummary | null, asOf: string): Readiness {
  const health = garmin?.health ?? null;
  const unknown = (reason: string): Readiness => ({
    asOf, state: "unknown", loadFactor: LOAD_FACTOR.unknown, illnessSuspected: false, confidence: "low", reasons: [reason],
    figures: { hrvChange7Pct: null, hrvChange3Pct: null, restingChange7: null, restingChange3: null, sleepHours7: null, sleepDebtHours7: null, loadRatio: null },
  });
  if (!garmin || !health) return unknown("No watch recovery data.");

  const recent = health.days.filter((day) => day.date > addDaysToYmd(asOf, -DAYS_WINDOW) && day.date <= asOf);
  const complete = recent.filter((day) => day.hrvMs !== null && day.restingBpm !== null).length;
  if (complete < MIN_DAYS) return unknown(`Only ${complete} recent day${complete === 1 ? "" : "s"} with HRV and resting heart rate.`);

  const last = (count: number) => recent.filter((day) => day.date > addDaysToYmd(asOf, -count));
  const values = (days: typeof recent, key: "hrvMs" | "restingBpm" | "sleepHours") => days.flatMap((day) => (day[key] === null ? [] : [day[key] as number]));
  const hrv7 = pct(health.avg7.hrvMs, health.avg28.hrvMs);
  const hrv3 = pct(mean(values(last(3), "hrvMs")), health.avg28.hrvMs);
  const rest7 = diff(health.avg7.restingBpm, health.avg28.restingBpm);
  const rest3 = diff(mean(values(last(3), "restingBpm")), health.avg28.restingBpm);
  const sleepNights = values(last(7), "sleepHours");
  const debt = sleepNights.length === 0 ? null : round(sleepNights.reduce((sum, hours) => sum + Math.max(0, SLEEP_NEED - hours), 0));

  const weeks = [...garmin.weeks].sort((a, b) => a.weekStart.localeCompare(b.weekStart));
  const totals = weeks.map((week) => Object.values(week.minutes).reduce((sum, minutes) => sum + minutes, 0));
  const thisWeekStart = addDaysToYmd(asOf, -((new Date(`${asOf}T00:00:00Z`).getUTCDay() + 6) % 7));
  const completeWeeks = totals.filter((_, index) => weeks[index]!.weekStart < thisWeekStart);
  const lastTotal = completeWeeks.at(-1);
  const before = mean(completeWeeks.slice(-4, -1));
  const loadRatio = lastTotal !== undefined && before !== null && before > 0 ? round(lastTotal / before, 2) : null;

  const reasons: string[] = [];
  let flags = 0;
  const flag = (condition: boolean, text: string) => { if (condition) { flags++; reasons.push(text); } };
  flag(hrv7 !== null && hrv7 <= HRV_DOWN_PCT, `HRV over the last 7 days is ${Math.abs(hrv7 ?? 0)}% below the 28-day average.`);
  flag(rest7 !== null && rest7 >= RESTING_UP, `Resting heart rate over the last 7 days is ${rest7} bpm above the 28-day average.`);
  flag(health.avg7.sleepHours !== null && health.avg7.sleepHours < SLEEP_SHORT, `Sleep over the last 7 days averages ${health.avg7.sleepHours} h.`);
  flag(debt !== null && debt >= DEBT_HOURS, `${debt} h less sleep than ${SLEEP_NEED} h a night over the last 7 nights.`);
  flag(loadRatio !== null && loadRatio >= LOAD_SPIKE, `Last week's training was ${loadRatio} times the three weeks before it.`);
  const illnessSuspected = hrv3 !== null && rest3 !== null && hrv3 <= ILL_HRV_PCT && rest3 >= ILL_RESTING;
  if (illnessSuspected) reasons.unshift(`The last 3 days show HRV ${Math.abs(hrv3!)}% below and resting heart rate ${rest3} bpm above the 28-day average, the pattern of an illness coming on.`);

  const state: ReadinessState = illnessSuspected || flags >= 2 ? "recover" : flags === 1 ? "caution" : "ready";
  if (state === "ready") reasons.push("HRV, resting heart rate, sleep and load are within the athlete's own recent range.");
  return {
    asOf, state, illnessSuspected, reasons,
    loadFactor: illnessSuspected ? LOAD_FACTOR.ill : LOAD_FACTOR[state],
    confidence: complete >= HIGH_DAYS ? "high" : complete >= MEDIUM_DAYS ? "medium" : "low",
    figures: { hrvChange7Pct: hrv7, hrvChange3Pct: hrv3, restingChange7: rest7, restingChange3: rest3, sleepHours7: health.avg7.sleepHours, sleepDebtHours7: debt, loadRatio },
  };
}
