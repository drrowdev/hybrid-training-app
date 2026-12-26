import { addDaysToYmd, mondayOfYmd } from "../dates";
import { classifyActivity, isLeftOut, type WatchRule } from "./garmin-modality";
import { exportDay, localDate, profileTimeZone } from "./effort-facts";

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const rowsOf = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRow) : []);
const text = (row: Row, key: string) => (typeof row[key] === "string" ? (row[key] as string) : null);
const num = (row: Row | undefined, key: string) => (row && typeof row[key] === "number" && Number.isFinite(row[key]) ? (row[key] as number) : null);
const round = (value: number, places = 0) => Math.round(value * 10 ** places) / 10 ** places;
const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length === 0 ? null : sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

export const PROFILE_WEEKS = 8;
const MIN_PACE_KM = 3;
const MIN_LAP_M = 800;
const USABLE_RUNS = 6;
const THIN_RUNS = 3;
/** A run whose average heart rate is this share of the highest recorded was run hard. */
const HARD_HR_SHARE = 0.85;
/** Without heart rate, a run this much faster than the typical one shows the athlete has run harder than usual. */
const HARD_EFFORT_SHARE = 0.94;
const LONG_GAP_DAYS = 10;

export type PaceRange = { n: number; fastSecPerKm: number; slowSecPerKm: number };
/** Heart-rate bands as beats a minute, from the highest rate the watch has recorded: a floor for the athlete's true maximum. */
export type HrBands = { easy: [number, number]; tempo: [number, number]; hard: [number, number] };
/** The paces the athlete actually ran, in seconds per kilometre, on runs whose average heart rate fell in each band, with the number of runs; null with none. */
export type PaceAtHr = { easy: PaceRange | null; tempo: PaceRange | null; hard: PaceRange | null };

export type RunnerProfile = {
  asOf: string;
  /** The last weeks, oldest first. */
  weeks: { weekStart: string; runs: number; minutes: number; km: number }[];
  /** Mean minutes over the last three complete weeks, zero weeks included; null with no run in them. */
  recentWeeklyMinutes: number | null;
  peakWeeklyMinutes: number;
  longestRun: { minutes: number; km: number | null; date: string } | null;
  daysSinceLastRun: number | null;
  /** The weekdays the athlete most often runs in these weeks (at least two runs each), most frequent first. */
  usualRunDays: ("Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat" | "Sun")[];
  /** The middle of the runs' lengths in minutes. */
  typicalRunMinutes: number | null;
  /** The middle of the runs' lengths in minutes on a weekday, for a weekday with at least two runs in these weeks. */
  typicalMinutesByDay: Partial<Record<"Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat" | "Sun", number>>;
  runsLast28Days: number;
  typicalPaceSecPerKm: number | null;
  fastestPaceSecPerKm: number | null;
  fastestLapPaceSecPerKm: number | null;
  hr: { typicalAvgBpm: number | null; maxObservedBpm: number | null; avgShareOfMax: number | null };
  /** How far the data supports zones: none, thin (no run at a hard heart rate) or usable. */
  evidence: "none" | "thin" | "usable";
  hrBands: HrBands | null;
  paceAtHr: PaceAtHr | null;
  /** Plain statements the data supports, for the coach to use and the athlete to read. */
  notes: string[];
  recentRuns: { date: string; minutes: number; km: number | null; paceSecPerKm: number | null; avgBpm: number | null }[];
};

type Run = { date: string; minutes: number; km: number | null; pace: number | null; avgBpm: number | null; maxBpm: number | null; laps: { durationS: number; distanceM: number }[] };

function runsFromExport(raw: Record<string, unknown>, asOf: string, from: string, rules?: readonly WatchRule[]): Run[] {
  const out: Run[] = [];
  const zone = profileTimeZone(raw);
  const cutoff = Date.parse(text(raw, "exported_at") ?? "");
  for (const row of rowsOf(raw["garmin_activities"])) {
    const startedAt = text(row, "started_at");
    const sport = text(row, "sport") ?? "";
    if (!startedAt || !Number.isFinite(Date.parse(startedAt)) || Date.parse(startedAt) > cutoff || isLeftOut(sport, startedAt, rules, zone) ||
      classifyActivity(sport, startedAt, rules, zone, row.garmin_activity_id) !== "run") continue;
    const durationS = num(row, "duration_s");
    if (durationS === null || durationS <= 0) continue;
    const date = localDate(startedAt, zone);
    if (date > asOf || date < from) continue;
    const summary = isRow(row["summary"]) ? row["summary"] : {};
    const meters = num(row, "distance_m");
    const km = meters !== null && meters > 0 ? meters / 1000 : null;
    const laps = rowsOf(summary["laps"]).flatMap((lap) => {
      const duration = num(lap, "duration");
      const distance = num(lap, "distance");
      return duration === null || distance === null || distance <= 0 ? [] : [{ durationS: duration, distanceM: distance }];
    });
    out.push({ date, minutes: Math.round(durationS / 60), km, pace: km !== null ? durationS / km : null, avgBpm: num(summary, "averageHR"), maxBpm: num(summary, "maxHR"), laps });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/**
 * What the athlete's own recorded runs say about their running: how much they run, how long and fast
 * they have gone, how hard their usual runs are for their heart, and how far that supports training
 * zones. Pure; reads a personal export and sends nothing.
 */
export function runnerProfileFromExport(raw: Record<string, unknown>, asOfOverride?: string, rules?: readonly WatchRule[]): RunnerProfile {
  const asOf = asOfOverride ?? exportDay(raw) ?? "";
  const firstWeek = mondayOfYmd(addDaysToYmd(asOf, -(PROFILE_WEEKS - 1) * 7));
  const runs = runsFromExport(raw, asOf, firstWeek, rules);

  const weeks = Array.from({ length: PROFILE_WEEKS }, (_, index) => {
    const weekStart = addDaysToYmd(firstWeek, index * 7);
    const inWeek = runs.filter((run) => run.date >= weekStart && run.date < addDaysToYmd(weekStart, 7));
    return { weekStart, runs: inWeek.length, minutes: inWeek.reduce((sum, run) => sum + run.minutes, 0), km: round(inWeek.reduce((sum, run) => sum + (run.km ?? 0), 0), 1) };
  });
  const thisWeek = mondayOfYmd(asOf);
  const complete = weeks.filter((week) => week.weekStart < thisWeek).slice(-3);
  const recentTotal = complete.reduce((sum, week) => sum + week.minutes, 0);

  const measured = runs.filter((run) => run.pace !== null && (run.km ?? 0) >= MIN_PACE_KM);
  const paces = measured.map((run) => run.pace!);
  const typical = median(paces);
  const fastest = paces.length > 0 ? Math.min(...paces) : null;
  const lapPaces = runs.flatMap((run) => run.laps.filter((lap) => lap.distanceM >= MIN_LAP_M).map((lap) => lap.durationS / (lap.distanceM / 1000)));
  const fastestLap = lapPaces.length > 0 ? Math.min(...lapPaces) : null;
  const heartRuns = runs.filter((run) => run.avgBpm !== null);
  const typicalBpm = median(heartRuns.map((run) => run.avgBpm!));
  const maxBpm = runs.reduce((top, run) => Math.max(top, run.maxBpm ?? 0), 0) || null;
  const share = typicalBpm !== null && maxBpm !== null ? typicalBpm / maxBpm : null;

  const hardSeen = share !== null && heartRuns.length > 0 && maxBpm !== null
    ? heartRuns.some((run) => run.avgBpm! >= maxBpm * HARD_HR_SHARE)
    : typical !== null && ((fastest !== null && fastest <= typical * HARD_EFFORT_SHARE) || (fastestLap !== null && fastestLap <= typical * HARD_EFFORT_SHARE));
  const evidence: RunnerProfile["evidence"] = runs.length < THIN_RUNS ? "none" : runs.length >= USABLE_RUNS && hardSeen ? "usable" : "thin";

  const hrBands: HrBands | null = maxBpm === null || maxBpm < 150 ? null : {
    easy: [round(maxBpm * 0.68), round(maxBpm * 0.8)], tempo: [round(maxBpm * 0.85), round(maxBpm * 0.92)], hard: [round(maxBpm * 0.9), round(maxBpm * 0.97)],
  };
  const paceIn = (band: [number, number] | undefined): PaceRange | null => {
    const inBand = band ? measured.filter((run) => run.avgBpm !== null && run.avgBpm >= band[0] && run.avgBpm <= band[1]).map((run) => run.pace!) : [];
    return inBand.length === 0 ? null : { n: inBand.length, fastSecPerKm: round(Math.min(...inBand)), slowSecPerKm: round(Math.max(...inBand)) };
  };
  const paceAtHr: PaceAtHr | null = hrBands ? { easy: paceIn(hrBands.easy), tempo: paceIn(hrBands.tempo), hard: paceIn(hrBands.hard) } : null;

  const last = runs.at(-1);
  const daysSince = last ? daysBetween(last.date, asOf) : null;
  const longest = runs.reduce<Run | null>((top, run) => (!top || run.minutes > top.minutes ? run : top), null);
  const notes: string[] = [];
  if (share !== null && share > 0.85) notes.push(`The typical run averaged ${Math.round(share * 100)}% of the highest heart rate recorded, so most recent runs were harder than easy running.`);
  if (evidence === "thin") notes.push("No recent run was at a hard heart rate, so tempo and interval targets cannot be set from the data; a calibration run would settle them.");
  if (daysSince !== null && daysSince >= LONG_GAP_DAYS) notes.push(`No run for ${daysSince} days.`);
  if (runs.length === 0) notes.push("No runs recorded in the last eight weeks.");

  return {
    asOf, weeks,
    recentWeeklyMinutes: complete.length > 0 && recentTotal > 0 ? round(recentTotal / complete.length) : null,
    peakWeeklyMinutes: Math.max(0, ...weeks.map((week) => week.minutes)),
    longestRun: longest ? { minutes: longest.minutes, km: longest.km !== null ? round(longest.km, 1) : null, date: longest.date } : null,
    daysSinceLastRun: daysSince,
    usualRunDays: usualDays(runs), typicalMinutesByDay: minutesByDay(runs), typicalRunMinutes: median(runs.map((run) => run.minutes)) !== null ? Math.round(median(runs.map((run) => run.minutes))!) : null,
    runsLast28Days: runs.filter((run) => run.date > addDaysToYmd(asOf, -28)).length,
    typicalPaceSecPerKm: typical !== null ? round(typical) : null,
    fastestPaceSecPerKm: fastest !== null ? round(fastest) : null,
    fastestLapPaceSecPerKm: fastestLap !== null ? round(fastestLap) : null,
    hr: { typicalAvgBpm: typicalBpm !== null ? round(typicalBpm) : null, maxObservedBpm: maxBpm, avgShareOfMax: share !== null ? round(share, 2) : null },
    evidence, hrBands, paceAtHr, notes,
    recentRuns: [...runs].reverse().slice(0, 10).map((run) => ({ date: run.date, minutes: run.minutes, km: run.km !== null ? round(run.km, 1) : null, paceSecPerKm: run.pace !== null ? round(run.pace) : null, avgBpm: run.avgBpm })),
  };
}

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const USUAL_DAY_RUNS = 2;

function minutesByDay(runs: readonly Run[]): RunnerProfile["typicalMinutesByDay"] {
  const byDay = new Map<number, number[]>();
  for (const run of runs) {
    const day = (new Date(`${run.date}T00:00:00Z`).getUTCDay() + 6) % 7;
    byDay.set(day, [...(byDay.get(day) ?? []), run.minutes]);
  }
  const out: RunnerProfile["typicalMinutesByDay"] = {};
  for (const [day, minutes] of byDay) if (minutes.length >= USUAL_DAY_RUNS) out[DAY_NAMES[day]!] = Math.round(median(minutes)!);
  return out;
}

function usualDays(runs: readonly Run[]): RunnerProfile["usualRunDays"] {
  const counts = new Map<number, number>();
  for (const run of runs) {
    const day = (new Date(`${run.date}T00:00:00Z`).getUTCDay() + 6) % 7;
    counts.set(day, (counts.get(day) ?? 0) + 1);
  }
  return [...counts].filter(([, count]) => count >= USUAL_DAY_RUNS).sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([day]) => DAY_NAMES[day]!);
}

/** 372 -> "6:12". */
export function formatPace(secPerKm: number): string {
  return `${Math.floor(secPerKm / 60)}:${String(Math.round(secPerKm % 60)).padStart(2, "0")}`;
}
