import { addDaysToYmd } from "../dates";
import type { GarminSummary } from "./garmin-summary";

export type ReadinessState = "ready" | "caution" | "recover" | "unknown";
/** What a recovery signal flagged, so that no one else judges the same readings again. */
export type ReadinessFlag = "hrv_down" | "resting_hr_up" | "sleep_short" | "sleep_debt" | "load_spike";

export type Readiness = {
  asOf: string;
  state: ReadinessState;
  /** The share of the planned load to aim for over the next few days. */
  loadFactor: number;
  illnessSuspected: boolean;
  /** From how many recent days have both HRV and resting heart rate. This is how much was measured, not how sure the recommendation is. */
  confidence: "low" | "medium" | "high";
  flags: ReadinessFlag[];
  /** What the flags were judged against: the athlete's own usual variation, or the default thresholds when their record is too short to give one. */
  basis: "own" | "defaults";
  /** Plain statements, with the numbers, that the state rests on. */
  reasons: string[];
  figures: {
    hrvChange7Pct: number | null;
    hrvChange3Pct: number | null;
    restingChange7: number | null;
    restingChange3: number | null;
    /** How many of the athlete's own usual week-to-week variations the last 7 days are from their usual; null without enough of their record. */
    hrvZ7?: number | null;
    restingZ7?: number | null;
    sleepZ7?: number | null;
    sleepHours7: number | null;
    sleepDebtHours7: number | null;
    /** The last complete week's minutes over the mean of the three before it. */
    loadRatio: number | null;
  };
};

// DEFAULTS, no calibration data. With enough of the athlete's own record a reading is judged against their own usual variation (OWN_Z and ILL_Z are
// distances from it, in the standard deviations of their own week-to-week variation); the fixed figures below are what is used when the record is too short to give one.
const OWN_Z = 1.5;
const ILL_Z = 2;
/** The least a reading can differ from usual to count, about what the watch can tell apart, so that a record with almost no variation does not make every reading a deviation. */
const MIN_SD = { hrvMs: 2, restingBpm: 1, sleepHours: 0.25 } as const;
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
    asOf, state: "unknown", loadFactor: LOAD_FACTOR.unknown, illnessSuspected: false, confidence: "low", reasons: [reason], flags: [], basis: "defaults",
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

  // Against the athlete's own usual week-to-week variation where their record gives one, and against the default thresholds where it does not.
  const own = health.own;
  const spreadOf = (spread: { mean: number; sd: number }, key: keyof typeof MIN_SD) => Math.max(spread.sd, MIN_SD[key]);
  const z = (now: number | null, spread: { mean: number; sd: number } | null | undefined, key: keyof typeof MIN_SD) => (now === null || !spread ? null : round((now - spread.mean) / spreadOf(spread, key)));
  const hrvZ7 = z(health.avg7.hrvMs, own?.hrvMs?.w7, "hrvMs");
  const restingZ7 = z(health.avg7.restingBpm, own?.restingBpm?.w7, "restingBpm");
  const sleepZ7 = z(health.avg7.sleepHours, own?.sleepHours?.w7, "sleepHours");
  // An illness is a sudden change, so the last three days are set against the 28 days just before them, in the athlete's own usual variation over three days;
  // a decline that has gone on for weeks is flagged by the week's readings against their usual, and is not the onset of an illness.
  const acute = (now: number | null, base: number | null | undefined, spread: { mean: number; sd: number } | null | undefined, key: keyof typeof MIN_SD) => (now === null || base == null || !spread ? null : round((now - base) / spreadOf(spread, key)));
  const hrvZ3 = acute(mean(values(last(3), "hrvMs")), health.avg28.hrvMs, own?.hrvMs?.w3, "hrvMs");
  const restingZ3 = acute(mean(values(last(3), "restingBpm")), health.avg28.restingBpm, own?.restingBpm?.w3, "restingBpm");
  const reasons: string[] = [];
  const raised: ReadinessFlag[] = [];
  const flag = (kind: ReadinessFlag, condition: boolean, text: string) => { if (condition) { raised.push(kind); reasons.push(text); } };
  flag("hrv_down", hrvZ7 !== null ? hrvZ7 <= -OWN_Z : hrv7 !== null && hrv7 <= HRV_DOWN_PCT, `HRV over the last 7 days is ${Math.abs(hrv7 ?? 0)}% below the 28-day average${hrvZ7 !== null ? `, ${Math.abs(hrvZ7)} of your own usual week-to-week variations below your usual` : ""}.`);
  flag("resting_hr_up", restingZ7 !== null ? restingZ7 >= OWN_Z : rest7 !== null && rest7 >= RESTING_UP, `Resting heart rate over the last 7 days is ${rest7} bpm above the 28-day average${restingZ7 !== null ? `, ${restingZ7} of your own usual week-to-week variations above your usual` : ""}.`);
  flag("sleep_short", sleepZ7 !== null ? sleepZ7 <= -OWN_Z : health.avg7.sleepHours !== null && health.avg7.sleepHours < SLEEP_SHORT, `Sleep over the last 7 days averages ${health.avg7.sleepHours} h${sleepZ7 !== null ? `, ${Math.abs(sleepZ7)} of your own usual week-to-week variations below your usual` : ""}.`);
  flag("sleep_debt", debt !== null && debt >= DEBT_HOURS, `${debt} h less sleep than ${SLEEP_NEED} h a night over the last 7 nights.`);
  flag("load_spike", loadRatio !== null && loadRatio >= LOAD_SPIKE, `Last week's training was ${loadRatio} times the three weeks before it.`);
  const flags = raised.length;
  const illnessSuspected = hrvZ3 !== null && restingZ3 !== null ? hrvZ3 <= -ILL_Z && restingZ3 >= ILL_Z : hrv3 !== null && rest3 !== null && hrv3 <= ILL_HRV_PCT && rest3 >= ILL_RESTING;
  if (illnessSuspected) reasons.unshift(`The last 3 days show HRV ${Math.abs(hrv3 ?? 0)}% below and resting heart rate ${rest3} bpm above the 28-day average${hrvZ3 !== null ? ", well outside your own usual variation" : ""}, the pattern of an illness coming on.`);

  const basis: Readiness["basis"] = own?.hrvMs?.w7 && own.restingBpm?.w7 ? "own" : "defaults";
  const state: ReadinessState = illnessSuspected || flags >= 2 ? "recover" : flags === 1 ? "caution" : "ready";
  if (state === "ready") reasons.push(basis === "own" ? "No flag from HRV, resting heart rate, sleep or load against your own usual variation." : "No flag from HRV, resting heart rate, sleep or load against the default thresholds: there is not enough of your own record to know your variation.");
  return {
    asOf, state, illnessSuspected, reasons, flags: raised, basis,
    loadFactor: illnessSuspected ? LOAD_FACTOR.ill : LOAD_FACTOR[state],
    confidence: complete >= HIGH_DAYS ? "high" : complete >= MEDIUM_DAYS ? "medium" : "low",
    figures: { hrvChange7Pct: hrv7, hrvChange3Pct: hrv3, restingChange7: rest7, restingChange3: rest3, hrvZ7, restingZ7, sleepZ7, sleepHours7: health.avg7.sleepHours, sleepDebtHours7: debt, loadRatio },
  };
}
