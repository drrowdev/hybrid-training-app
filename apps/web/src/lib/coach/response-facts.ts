import { addDaysToYmd, mondayOfYmd } from "../dates";
import { EFFORT_RECENT_WEEKS, EFFORT_WEEKS, exportDay, localDate, profileTimeZone } from "./effort-facts";
import { classifyActivity, type WatchRule } from "./garmin-modality";

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (row: Row, key: string) => (typeof row[key] === "string" ? (row[key] as string) : null);
const num = (row: Row, key: string) => (typeof row[key] === "number" && Number.isFinite(row[key]) ? (row[key] as number) : null);
const round = (value: number, places = 1) => Math.round(value * 10 ** places) / 10 ** places;
const median = (values: readonly number[]): number | null => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

/**
 * What the watch's record shows of how the athlete is responding, as a trend in their own sessions: how far they travel or how much power they hold for each heartbeat on steady aerobic
 * sessions, and the best efforts they have put in. The latest EFFORT_RECENT_WEEKS complete weeks are set against the weeks before them (the rest of EFFORT_WEEKS). It is read from what is stored of
 * each activity and nothing is fetched. The sports are the ones whose heart rate and pace or power the watch records sensibly; swimming and lifting have their own readings.
 *
 * What is conventions and not findings, and said so to the coach: the zones a steady session is held to, its length, how many sessions make a reading and how many scatters a change has to be to count.
 * What the sources give: the day-to-day variation of heart rate at one pace is about 3 beats a minute under controlled conditions and more in heat (Lamberts 2009, Perard 2021); self-paced efforts repeat to about
 * 2 to 3% (Paton and Hopkins 2001); a training gain over 8 to 16 weeks in trained athletes is of the order of 1.5 to 8% (Stoggl and Sperlich 2014, Filipas 2022). So a trend of a few percent in a handful of sessions is
 * often not distinguishable from scatter, and is then said to be within noise and not a finding.
 */
export const STEADY_MIN_MINUTES = 20;
/** The share of a steady session's time that is in the watch's heart-rate zones 1 to 3. */
export const STEADY_EASY_SHARE = 0.8;
export const MIN_RECENT_SESSIONS = 3;
export const MIN_BEFORE_SESSIONS = 4;
/** How many of the athlete's own session-to-session scatters (of the mean, from the sessions in each window) a change has to be before it is called a change. */
export const NOISE_MULTIPLE = 2;
/** A watch cannot repeat a steady session's figure better than this share of it, whatever the sessions held. */
export const SCATTER_FLOOR = 0.01;
/** A best effort is better when it is faster or stronger than the earlier best by more than the 2 to 3% a self-paced effort repeats to. */
export const BEST_EFFORT_NOISE = 0.03;

export type EfficiencyModality = "run" | "bike";
export type Reading = "rising" | "falling" | "within noise" | "too few sessions";
export type Window = { sessions: number; median: number | null };
export type EfficiencyTrend = {
  modality: EfficiencyModality;
  /** What is divided by the session's average heart rate: the speed on level ground, in metres a minute, for running; the normalised power, in watts, for riding. */
  measure: "metres per heartbeat, grade-adjusted" | "watts per heartbeat";
  recent: Window;
  before: Window;
  /** The change of the middle of the recent sessions from the middle of the earlier ones; null when either window has none. */
  changePct: number | null;
  /** The athlete's own scatter from one session to the next across both windows, as a share of the middle; null with too few sessions. */
  scatterPct: number | null;
  reading: Reading;
};

export type BestEffort = { modality: EfficiencyModality; effort: "fastest 1 km" | "fastest 5 km" | "best 20 min power"; unit: "seconds" | "watts"; recent: number | null; before: number | null; efforts: { recent: number; before: number }; reading: "better" | "no better" | "not tried recently" | "no earlier effort" };

export type ModalityResponse = { efficiency: EfficiencyTrend[]; bestEfforts: BestEffort[]; windows?: { recent: string; before: string } };

type Session = { date: string; modality: EfficiencyModality; efficiency: number | null; best: Partial<Record<BestEffort["effort"], number>> };

const BEST_KEYS: { effort: BestEffort["effort"]; modality: EfficiencyModality; key: string; unit: BestEffort["unit"]; lowerIsBetter: boolean }[] = [
  { effort: "fastest 1 km", modality: "run", key: "fastestSplit_1000", unit: "seconds", lowerIsBetter: true },
  { effort: "fastest 5 km", modality: "run", key: "fastestSplit_5000", unit: "seconds", lowerIsBetter: true },
  { effort: "best 20 min power", modality: "bike", key: "maxAvgPower_1200", unit: "watts", lowerIsBetter: false },
];

/** The share of a session's heart-rate time spent in zones 1 to 3; null when the watch recorded no zone time. */
function easyShare(summary: Row): number | null {
  const zones = [1, 2, 3, 4, 5].map((zone) => num(summary, `hrTimeInZone_${zone}`) ?? 0);
  const total = zones.reduce((sum, seconds) => sum + seconds, 0);
  return total > 0 ? (zones[0]! + zones[1]! + zones[2]!) / total : null;
}

export function steadyEfficiency(modality: EfficiencyModality, seconds: number, summary: Row): number | null {
  const heart = num(summary, "averageHR");
  const share = easyShare(summary);
  if (seconds < STEADY_MIN_MINUTES * 60 || heart === null || heart < 60 || heart > 220 || share === null || share < STEADY_EASY_SHARE) return null;
  if (modality === "run") {
    const speed = num(summary, "avgGradeAdjustedSpeed") ?? num(summary, "averageSpeed");
    return speed !== null && speed > 0 ? (speed * 60) / heart : null;
  }
  const power = num(summary, "normPower") ?? num(summary, "normalizedPower") ?? num(summary, "avgPower");
  return power !== null && power > 0 ? power / heart : null;
}

function sessionsOf(raw: Row, rules: readonly WatchRule[] | undefined, from: string, until: string): Session[] {
  const timeZone = profileTimeZone(raw);
  const rows = Array.isArray(raw["garmin_activities"]) ? (raw["garmin_activities"] as unknown[]).filter(isRow) : [];
  const out: Session[] = [];
  for (const row of rows) {
    const startedAt = text(row, "started_at");
    const seconds = num(row, "duration_s");
    if (!startedAt || seconds === null || seconds <= 0) continue;
    const date = localDate(startedAt, timeZone);
    if (date < from || date > until) continue;
    const modality = classifyActivity(text(row, "sport") ?? "", startedAt, rules, timeZone, row.garmin_activity_id);
    if (modality !== "run" && modality !== "bike") continue;
    const summary = isRow(row["summary"]) ? row["summary"] : {};
    const efficiency = steadyEfficiency(modality, seconds, summary);
    const best: Session["best"] = {};
    for (const entry of BEST_KEYS) {
      const value = entry.modality === modality ? num(summary, entry.key) : null;
      if (value !== null && value > 0) best[entry.effort] = value;
    }
    out.push({ date, modality, efficiency, best });
  }
  return out;
}

/** Scatter of the sessions about their own middle, as the median absolute deviation scaled to a standard deviation: robust to the odd session, and inflated rather than hidden by a real trend. */
function scatterOf(values: readonly number[]): number | null {
  const middle = median(values);
  if (middle === null) return null;
  const spread = median(values.map((value) => Math.abs(value - middle)));
  return spread === null ? null : 1.4826 * spread;
}

export function efficiencyTrend(modality: EfficiencyModality, recent: readonly number[], before: readonly number[]): EfficiencyTrend {
  const measure = modality === "run" ? "metres per heartbeat, grade-adjusted" : "watts per heartbeat";
  const recentMedian = median(recent);
  const beforeMedian = median(before);
  const base = { modality, measure, recent: { sessions: recent.length, median: recentMedian === null ? null : round(recentMedian, 3) }, before: { sessions: before.length, median: beforeMedian === null ? null : round(beforeMedian, 3) } } as const;
  if (recentMedian === null || beforeMedian === null || beforeMedian <= 0) return { ...base, changePct: null, scatterPct: null, reading: "too few sessions" };
  const changePct = round(((recentMedian - beforeMedian) / beforeMedian) * 100);
  if (recent.length < MIN_RECENT_SESSIONS || before.length < MIN_BEFORE_SESSIONS) return { ...base, changePct, scatterPct: null, reading: "too few sessions" };
  const all = [...recent, ...before];
  const middle = median(all)!;
  const scatter = Math.max(scatterOf(all) ?? 0, middle * SCATTER_FLOOR);
  const standardError = scatter * Math.sqrt(1 / recent.length + 1 / before.length);
  const change = recentMedian - beforeMedian;
  const reading: Reading = change > NOISE_MULTIPLE * standardError ? "rising" : change < -NOISE_MULTIPLE * standardError ? "falling" : "within noise";
  return { ...base, changePct, scatterPct: round((scatter / middle) * 100), reading };
}

/**
 * The response trend from the watch's record as of the export, or null when the weeks hold no run or ride the watch recorded. A modality with sessions but not enough of them to read is
 * still listed, with its counts, so that the absence of a reading is told and not mistaken for a flat line.
 */
export function responseFromExport(raw: Row, rules?: readonly WatchRule[]): ModalityResponse | null {
  const asOf = exportDay(raw);
  if (!asOf) return null;
  const thisWeek = mondayOfYmd(asOf);
  const from = addDaysToYmd(thisWeek, -EFFORT_WEEKS * 7);
  const recentFrom = addDaysToYmd(thisWeek, -EFFORT_RECENT_WEEKS * 7);
  const until = addDaysToYmd(thisWeek, -1);
  const all = sessionsOf(raw, rules, from, until);
  if (all.length === 0) return null;
  const efficiency: EfficiencyTrend[] = [];
  for (const modality of ["run", "bike"] as const) {
    const mine = all.filter((session) => session.modality === modality);
    const steady = mine.filter((session) => session.efficiency !== null);
    if (steady.length === 0) continue;
    efficiency.push(efficiencyTrend(modality, steady.filter((session) => session.date >= recentFrom).map((session) => session.efficiency!), steady.filter((session) => session.date < recentFrom).map((session) => session.efficiency!)));
  }
  const bestEfforts: BestEffort[] = [];
  for (const entry of BEST_KEYS) {
    const mine = all.filter((session) => session.modality === entry.modality && session.best[entry.effort] !== undefined);
    const recent = mine.filter((session) => session.date >= recentFrom).map((session) => session.best[entry.effort]!);
    const before = mine.filter((session) => session.date < recentFrom).map((session) => session.best[entry.effort]!);
    if (recent.length + before.length === 0) continue;
    const pick = (values: readonly number[]) => (values.length === 0 ? null : entry.lowerIsBetter ? Math.min(...values) : Math.max(...values));
    const recentBest = pick(recent);
    const beforeBest = pick(before);
    let reading: BestEffort["reading"];
    if (recentBest === null) reading = "not tried recently";
    else if (beforeBest === null) reading = "no earlier effort";
    else {
      const improvement = entry.lowerIsBetter ? (beforeBest - recentBest) / beforeBest : (recentBest - beforeBest) / beforeBest;
      reading = improvement > BEST_EFFORT_NOISE ? "better" : "no better";
    }
    bestEfforts.push({ modality: entry.modality, effort: entry.effort, unit: entry.unit, recent: recentBest === null ? null : round(recentBest), before: beforeBest === null ? null : round(beforeBest), efforts: { recent: recent.length, before: before.length }, reading });
  }
  return efficiency.length === 0 && bestEfforts.length === 0 ? null : {
    efficiency, bestEfforts, windows: { recent: `${recentFrom} to ${until}`, before: `${from} to ${addDaysToYmd(recentFrom, -1)}` },
  };
}

/** The modalities whose steady-session efficiency has fallen by more than the athlete's own scatter. */
export const fallingEfficiency = (response: ModalityResponse | null | undefined): ReadonlySet<EfficiencyModality> =>
  new Set((response?.efficiency ?? []).filter((trend) => trend.reading === "falling").map((trend) => trend.modality));

/** What the coach is told of `response`, once, for every brief that carries it. */
export const RESPONSE_PROMPT = [
  `brief.health.progress.efficiency, when present, is measured from the watch and is derived from heart rate: for each modality (run or bike) a measure, metres per heartbeat on level ground for running and watts per heartbeat for riding, as the median of their steady sessions (at least ${STEADY_MIN_MINUTES} minutes, ${Math.round(STEADY_EASY_SHARE * 100)}% or more of it in the watch's heart-rate zones 1 to 3) in the last ${EFFORT_RECENT_WEEKS} weeks (recent) against the ${EFFORT_WEEKS - EFFORT_RECENT_WEEKS} weeks before (before), each with its sessions. changePct is the change; scatterPct is how far their own sessions move from one to the next; reading is rising or falling when the change is more than ${NOISE_MULTIPLE} times what that scatter allows for, within noise when it is not, and too few sessions when there are fewer than ${MIN_RECENT_SESSIONS} recent or ${MIN_BEFORE_SESSIONS} before. A change within noise is no change, and too few sessions is no reading: say nothing of either. It is not corrected for heat, wind, hills beyond the grade adjustment, a hard day before or the watch's heart-rate error, so a fall is a question to ask them and never a verdict, and no reading says anything of an event.`,
  `brief.garmin.progress.bestEfforts, when present, is measured: for a modality, an effort (their fastest 1 km or 5 km, or best 20 minutes of power) in its unit (seconds or watts), the best of the last ${EFFORT_RECENT_WEEKS} weeks (recent) against the best of the weeks before (before), with how many efforts (efforts) were in each. reading is better beyond the ${Math.round(BEST_EFFORT_NOISE * 100)}% a self-paced effort repeats to; no better and not tried recently say nothing of their fitness, since a hard effort may not have been tried: never read either as a decline. The sessions, shares and multiples above are conventions with no source, which you may say when asked.`,
].join(" ");

/** The response as the coach is shown it, in the tier each part travels in: efficiency is derived from heart rate and goes with the Garmin and health consents; the best efforts are pace and power and go with the Garmin consent alone. */
export function responseForBrief(response: ModalityResponse): { garmin?: Record<string, unknown>; health?: Record<string, unknown> } {
  const health = response.efficiency.length > 0 ? { basis: "measured", efficiency: response.efficiency } : undefined;
  const garmin = response.bestEfforts.length > 0 ? { basis: "measured", bestEfforts: response.bestEfforts } : undefined;
  return { ...(garmin ? { garmin } : {}), ...(health ? { health } : {}) };
}
