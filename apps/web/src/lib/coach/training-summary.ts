import { z } from "zod";
import { addDaysToYmd, mondayOfYmd } from "../dates";
import { liftFrame } from "./lift-progress";

const rows = z.array(z.record(z.string(), z.unknown()));
type Row = Record<string, unknown>;
const text = (row: Row, key: string) => (typeof row[key] === "string" ? (row[key] as string) : null);
const num = (row: Row, key: string) => (typeof row[key] === "number" && Number.isFinite(row[key]) ? (row[key] as number) : null);
const day = (value: string) => value.slice(0, 10);
const round = (value: number, places = 1) => Math.round(value * 10 ** places) / 10 ** places;

export const SUMMARY_WEEKS = 12;
const RECENT_DAYS = 28;
const MAX_LIFTS = 30;
const LONG_RUN_KM = 3;

export type Modality = "strength" | "run" | "bike" | "row" | "other";
export type WeekLoad = { weekStart: string; sessions: number; minutes: Record<Modality, number>; avgSessionRpe: number | null };
export type LiftTrend = {
  movement: string; sets: number; bestSet: { weightKg: number; reps: number }; bestE1rmKg: number;
  /** The heaviest working set of the most recent session that had one, and how many sets that session did at that weight. */
  lastSet: { weightKg: number; reps: number; on: string; sets: number };
  /** Change in best estimated max over the last four weeks against the weeks before them. */
  trendPct: number | null; trainingMaxKg: number | null;
};
export type CardioTrend = {
  modality: Modality; sessions: number; sessionsLast28Days: number; totalKm: number; kmLast28Days: number;
  avgPaceSecPerKm: number | null; fastestPaceSecPerKm: number | null; longestKm: number | null;
};

/** Numbers about training only. No titles, notes or other free text ever enter it. */
export type TrainingSummary = {
  asOf: string;
  /** Only what the athlete said: it is filled in when the payload is made, from their own statement. Never a setting of the app. */
  schedule: { twoADays: boolean | null };
  weeks: WeekLoad[];
  lifts: LiftTrend[];
  cardio: CardioTrend[];
  upcoming: { date: string; kind: string }[];
};

/** Body measurements; sent only with health consent. */
export type BiometricSummary = {
  bodyweightKg: number | null;
  /** From the profile, when set. */
  sex?: "male" | "female";
  /** The profile's declared experience tier, for example highly_advanced_10y_plus, when set. */
  declaredExperience?: string;
  avgHeartRateBpm: { modality: Modality; bpm: number }[];
};

function modalityOf(value: unknown): Modality {
  return value === "run" || value === "bike" || value === "row" ? value : "other";
}

type Context = {
  asOf: string;
  profile: Row;
  /** Completed sessions in the window that carry no Strava data. */
  sessions: Row[];
  sessionDate: Map<string, string>;
  /** Cardio that did not come from Strava. */
  cardio: (Row & { date: string })[];
  /** Sets the athlete logged, including on sessions that are linked to Strava. */
  sets: (Row & { date: string })[];
  raw: Record<string, unknown>;
};

/**
 * Strava's API policy forbids using Strava data, or anything derived from it, to operate an AI
 * application, even with the user's consent. Anything the app learned from Strava is therefore left
 * out: sessions linked to a Strava activity and cardio that came from Strava. Sets the athlete typed
 * in themselves stay, because they are not Strava data.
 */
export const fromStrava = (row: Row): boolean => row["strava_activity_id"] != null || row["external_source"] === "strava";

function read(raw: Record<string, unknown>): Context {
  const table = (name: string) => rows.parse(raw[name] ?? []);
  const asOf = day(z.string().parse(raw["exported_at"]));
  const from = mondayOfYmd(addDaysToYmd(asOf, -(SUMMARY_WEEKS - 1) * 7));
  const inWindow = table("sessions").filter((row) => row["deleted_at"] == null && row["completed_at"] != null)
    .filter((row) => day(text(row, "performed_at") ?? "") >= from && day(text(row, "performed_at") ?? "") <= asOf);
  const sessionDate = new Map(inWindow.map((row) => [text(row, "id")!, day(text(row, "performed_at")!)]));
  const stravaSessions = new Set(inWindow.filter(fromStrava).map((row) => text(row, "id")!));
  const dated = (list: Row[]) => list.filter((row) => sessionDate.has(text(row, "session_id") ?? ""))
    .map((row) => ({ ...row, date: sessionDate.get(text(row, "session_id")!)! }));
  return {
    asOf, sessionDate, raw,
    sessions: inWindow.filter((row) => !stravaSessions.has(text(row, "id")!)),
    profile: z.record(z.string(), z.unknown()).parse(raw["profile"] ?? {}),
    cardio: dated(table("cardio_logs")).filter((row) => !fromStrava(row) && !stravaSessions.has(text(row, "session_id") ?? "")),
    sets: dated(table("set_logs")),
  };
}

function weeklyLoad(context: Context): WeekLoad[] {
  const start = mondayOfYmd(addDaysToYmd(context.asOf, -(SUMMARY_WEEKS - 1) * 7));
  const weeks = new Map<string, { sessions: number; minutes: Record<Modality, number>; rpe: number[] }>();
  for (let index = 0; index < SUMMARY_WEEKS; index++) {
    weeks.set(addDaysToYmd(start, index * 7), { sessions: 0, minutes: { strength: 0, run: 0, bike: 0, row: 0, other: 0 }, rpe: [] });
  }
  for (const session of context.sessions) {
    const id = text(session, "id")!;
    const week = weeks.get(mondayOfYmd(context.sessionDate.get(id)!));
    if (!week) continue;
    week.sessions++;
    const rpe = num(session, "session_rpe");
    if (rpe !== null) week.rpe.push(rpe);
    let cardioMinutes = 0;
    for (const log of context.cardio.filter((entry) => text(entry, "session_id") === id)) {
      const minutes = (num(log, "duration_sec") ?? 0) / 60;
      week.minutes[modalityOf(log["modality"])] += minutes;
      cardioMinutes += minutes;
    }
    const duration = num(session, "duration_min");
    if (duration !== null && context.sets.some((entry) => text(entry, "session_id") === id)) {
      week.minutes.strength += Math.max(0, duration - cardioMinutes);
    }
  }
  return [...weeks].map(([weekStart, week]) => ({
    weekStart, sessions: week.sessions,
    minutes: Object.fromEntries(Object.entries(week.minutes).map(([key, value]) => [key, Math.round(value)])) as Record<Modality, number>,
    avgSessionRpe: week.rpe.length === 0 ? null : round(week.rpe.reduce((sum, value) => sum + value, 0) / week.rpe.length),
  }));
}

function lifts(context: Context): LiftTrend[] {
  const maxes = new Map<string, number>();
  // What the program prescribes from: the stored max times its training-max percent.
  const working = new Map<string, number>();
  for (const row of rows.parse(context.raw["training_maxes"] ?? [])) {
    const slug = (row["movement"] as Row | null)?.["slug"];
    const kg = num(row, "one_rm_kg");
    if (typeof slug === "string" && kg !== null) { maxes.set(slug, kg); working.set(slug, (kg * (num(row, "tm_percent") ?? 100)) / 100); }
  }
  const recentFrom = addDaysToYmd(context.asOf, -RECENT_DAYS);
  const bodyweightKg = num(context.profile, "bodyweight_kg");
  const bySlug = new Map<string, { weightKg: number; reps: number; e1rm: number; recent: boolean; date: string; prescribedPct: number | null }[]>();
  for (const set of context.sets) {
    const slug = (set["movement"] as Row | null)?.["slug"];
    const weightKg = num(set, "weight_kg");
    const reps = num(set, "reps");
    if (typeof slug !== "string" || weightKg === null || reps === null || weightKg <= 0 || reps < 1 || reps > 12) continue;
    if (set["set_kind"] === "warmup" || set["skipped"] === true) continue;
    const list = bySlug.get(slug) ?? [];
    list.push({ weightKg, reps, e1rm: weightKg * (1 + reps / 30), recent: set.date > recentFrom, date: set.date, prescribedPct: set["prescribed"] && typeof set["prescribed"] === "object" ? num(set["prescribed"] as Row, "percentTm") : null });
    bySlug.set(slug, list);
  }
  return [...bySlug].sort((a, b) => b[1].length - a[1].length).slice(0, MAX_LIFTS).map(([movement, entries]) => {
    // A lift whose training max counts the body is estimated from the body and the load added: the logged weight alone would read as a collapse. The weight shown as the best and last set stays as logged.
    const frame = liftFrame(entries.map((entry) => ({ date: entry.date, weightKg: entry.weightKg, reps: entry.reps, rpe: null, prescribedPct: entry.prescribedPct })), working.get(movement) ?? null, bodyweightKg);
    const list = frame === "bodyweight-plus" ? entries.map((entry) => ({ ...entry, e1rm: (entry.weightKg + bodyweightKg!) * (1 + entry.reps / 30) })) : entries;
    const best = list.reduce((top, entry) => (entry.e1rm > top.e1rm ? entry : top));
    const lastDate = list.reduce((latest, entry) => (entry.date > latest ? entry.date : latest), "");
    const last = list.filter((entry) => entry.date === lastDate).reduce((top, entry) => (entry.weightKg > top.weightKg ? entry : top));
    const recent = Math.max(0, ...list.filter((entry) => entry.recent).map((entry) => entry.e1rm));
    const prior = Math.max(0, ...list.filter((entry) => !entry.recent).map((entry) => entry.e1rm));
    return {
      movement, sets: list.length, bestSet: { weightKg: best.weightKg, reps: best.reps }, bestE1rmKg: round(best.e1rm),
      lastSet: { weightKg: last.weightKg, reps: last.reps, on: last.date, sets: list.filter((entry) => entry.date === lastDate && entry.weightKg === last.weightKg).length },
      trendPct: recent > 0 && prior > 0 ? round(((recent - prior) / prior) * 100) : null,
      trainingMaxKg: maxes.get(movement) ?? null,
    };
  });
}

function cardio(context: Context): CardioTrend[] {
  const recentFrom = addDaysToYmd(context.asOf, -RECENT_DAYS);
  const groups = new Map<Modality, (Row & { date: string })[]>();
  for (const log of context.cardio) {
    const key = modalityOf(log["modality"]);
    groups.set(key, [...(groups.get(key) ?? []), log]);
  }
  return [...groups].map(([modality, logs]) => {
    const km = (log: Row) => num(log, "distance_km") ?? 0;
    const withDistance = logs.filter((log) => km(log) > 0 && (num(log, "duration_sec") ?? 0) > 0);
    const totalKm = withDistance.reduce((sum, log) => sum + km(log), 0);
    const totalSec = withDistance.reduce((sum, log) => sum + (num(log, "duration_sec") ?? 0), 0);
    const efforts = withDistance.filter((log) => km(log) >= LONG_RUN_KM).map((log) => (num(log, "duration_sec") ?? 0) / km(log));
    const recent = logs.filter((log) => log.date > recentFrom);
    return {
      modality, sessions: new Set(logs.map((log) => text(log, "session_id"))).size,
      sessionsLast28Days: new Set(recent.map((log) => text(log, "session_id"))).size,
      totalKm: round(totalKm), kmLast28Days: round(recent.reduce((sum, log) => sum + km(log), 0)),
      avgPaceSecPerKm: totalKm > 0 ? Math.round(totalSec / totalKm) : null,
      fastestPaceSecPerKm: efforts.length > 0 ? Math.round(Math.min(...efforts)) : null,
      longestKm: withDistance.length > 0 ? round(Math.max(...withDistance.map(km))) : null,
    };
  }).sort((a, b) => b.totalKm - a.totalKm);
}

export function scheduledTrainingOf(raw: Record<string, unknown>, from: string, through: string) {
  const table = (name: string) => rows.parse(raw[name] ?? []);
  const blocks = table("training_blocks").filter((block) => block["status"] === "active" && block["deleted_at"] == null);
  const monday = new Map(blocks.map((block) => [text(block, "id"), mondayOfYmd(text(block, "started_on")!)]));
  const excludedCompletions = new Set(table("sessions").filter(fromStrava).map((session) => text(session, "id")));
  return table("planned_sessions")
    .filter((row) => monday.has(text(row, "block_id")) && row["role"] !== "rest")
    .map((row) => ({
      date: addDaysToYmd(monday.get(text(row, "block_id"))!, (num(row, "week_index") ?? 0) * 7 + (num(row, "day_index") ?? 0)),
      kind: typeof row["session_modality"] === "string" ? (row["session_modality"] as string) : "unknown",
      title: text(row, "title"),
      status: row["completed_session_id"] != null
        ? excludedCompletions.has(text(row, "completed_session_id")) ? "unknown" : "completed"
        : row["skipped_at"] != null ? "skipped" : "scheduled",
    }))
    .filter((entry) => entry.date >= from && entry.date <= through)
    .sort((a, b) => a.date.localeCompare(b.date));
}

function upcoming(context: Context): TrainingSummary["upcoming"] {
  return scheduledTrainingOf(context.raw, context.asOf, addDaysToYmd(context.asOf, 14))
    .filter((entry) => entry.status === "scheduled")
    .map(({ date, kind }) => ({ date, kind }));
}

/** The completed in-app sessions the coach summary counts: in the window and not linked to Strava. */
export function sessionsInCoachSummary(raw: Record<string, unknown>): Record<string, unknown>[] {
  return read(raw).sessions;
}

/** Pure: reads a parsed personal export. The same shape is what the database will supply. */
export function trainingSummaryFromExport(raw: Record<string, unknown>): TrainingSummary {
  const context = read(raw);
  return {
    asOf: context.asOf,
    // What the coach reads of how they train is what they said and what their record shows: nothing of the app's settings (days a week, two-a-days, training windows). The athlete's own word on two-a-days is added when it is sent.
    schedule: { twoADays: null },
    weeks: weeklyLoad(context), lifts: lifts(context), cardio: cardio(context), upcoming: upcoming(context),
  };
}

export function biometricsFromExport(raw: Record<string, unknown>): BiometricSummary {
  const context = read(raw);
  const weights = rows.parse(raw["wellness"] ?? []).filter((row) => num(row, "bodyweight_kg") !== null)
    .sort((a, b) => (text(a, "date") ?? "").localeCompare(text(b, "date") ?? ""));
  const recentFrom = addDaysToYmd(context.asOf, -RECENT_DAYS);
  const byModality = new Map<Modality, number[]>();
  for (const log of context.cardio.filter((entry) => entry.date > recentFrom)) {
    const bpm = num(log, "avg_hr_bpm");
    if (bpm !== null) byModality.set(modalityOf(log["modality"]), [...(byModality.get(modalityOf(log["modality"])) ?? []), bpm]);
  }
  return {
    bodyweightKg: num(weights.at(-1) ?? {}, "bodyweight_kg") ?? num(context.profile, "bodyweight_kg"),
    ...(text(context.profile, "gender") === "male" || text(context.profile, "gender") === "female" ? { sex: text(context.profile, "gender") as "male" | "female" } : {}),
    ...(text(context.profile, "training_experience") !== null ? { declaredExperience: text(context.profile, "training_experience") as string } : {}),
    avgHeartRateBpm: [...byModality].map(([modality, list]) => ({ modality, bpm: Math.round(list.reduce((sum, value) => sum + value, 0) / list.length) })),
  };
}
