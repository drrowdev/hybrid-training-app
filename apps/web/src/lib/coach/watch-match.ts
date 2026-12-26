import type { Prescription } from "@hta/db";
import { localDate, profileTimeZone } from "./effort-facts";
import { classifyActivity, type GarminModality, type WatchRule } from "./garmin-modality";
import { cardioOnlySessions, watchLinks } from "./load-fusion";
import { rowDate, type StoredWeekRow } from "./week-write";

/**
 * Which watch activity a session of the coach's was. A ride, run or row the coach planned as cardio and nothing else is done when the athlete's watch recorded one of that sport on that day, or when
 * they logged one in the app; this says which, so the session in the plan can be marked done by the activity that did it. Pure, on the same export the coach summary reads.
 */

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const rowsOf = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRow) : []);
const text = (row: Row, key: string): string | null => (typeof row[key] === "string" ? (row[key] as string) : null);
const num = (row: Row, key: string): number | null => (typeof row[key] === "number" && Number.isFinite(row[key]) ? (row[key] as number) : null);

/**
 * A named default, and not a measurement: a watch activity shorter than this is not taken to be a planned session. The watch records a short ride to the shops as a ride, and it is not the ride the coach planned.
 * Whatever is longer is matched however much shorter than planned it was; the minutes the athlete did are what is recorded.
 */
export const MIN_MATCH_MINUTES = 10;

/** The cardio the app plans, by the modality of a cardio part, and the watch sport it is. A modality the watch has no sport for is not matched. */
const KIND_OF_MODALITY: Readonly<Record<string, GarminModality>> = { run: "run", bike: "bike", row: "row" };

/** A planned session of the coach's that is one cardio part and nothing else, with the day it is for. */
export type PlannedCardio = {
  id: string;
  title: string;
  /** The day it is planned for, the athlete's own. */
  date: string;
  /** Only for an additional run confirmed after the athlete already ran. */
  matchAfter?: number;
  /** What the coach planned, in minutes, when it said. */
  minutes: number | null;
  kind: GarminModality;
  /** The modality as the app logs it. */
  modality: string;
  movementId: string | null;
  /** The place of the cardio part in the prescription. */
  partIndex: number;
};

export type PlannedRow = Pick<StoredWeekRow, "id" | "week_index" | "day_index" | "planned_at" | "prescription"> & { title: string | null };

/**
 * A planned session of the coach's that a watch activity can be, or null when it is not one: it is not one the coach wrote, it holds anything but one cardio part (strength is logged by hand, and a session that also
 * holds cardio is finished when its strength is), or its cardio is a sport the watch has no activity for. `block.startedOn` is when the coach's program starts; a session the athlete moved is on the day they moved it to.
 */
export function plannedCardioOf(row: PlannedRow, block: { startedOn: string }, timeZone: string): PlannedCardio | null {
  const prescription: Prescription = row.prescription;
  const coach = prescription.meta?.["coachSession"];
  if (!isRow(coach)) return null;
  const items = prescription.items ?? [];
  const [item] = items;
  if (items.length !== 1 || !item || !item.kind.startsWith("cardio_")) return null;
  const modality = typeof item.meta?.["modality"] === "string" ? item.meta["modality"] : null;
  const kind = modality ? KIND_OF_MODALITY[modality] : undefined;
  if (!modality || !kind) return null;
  const planned = typeof coach["minutes"] === "number" && coach["minutes"] > 0 ? coach["minutes"] : typeof item.durationMin === "number" && item.durationMin > 0 ? item.durationMin : null;
  const matchAfter = "matchAfter" in coach ? Date.parse(text(coach, "matchAfter") ?? "") : undefined;
  if (matchAfter !== undefined && !Number.isFinite(matchAfter)) return null;
  return {
    id: row.id, title: row.title ?? "Session", date: row.planned_at ? localDate(row.planned_at, timeZone) : rowDate(block.startedOn, row),
    ...(matchAfter !== undefined && { matchAfter }),
    minutes: planned, kind, modality, movementId: item.movementId && item.movementId.length > 0 ? item.movementId : null, partIndex: 0,
  };
}

/** What a watch activity gave: the figures the cardio log of the session made from it holds. */
export type ActivityFigures = { activityId: number; startedAt: string; seconds: number; distanceM: number | null; avgHrBpm: number | null; maxHrBpm: number | null };

export type Match = {
  planned: PlannedCardio;
  /** What did it: a session the athlete already has, or a watch activity the app has no session of. */
  by: { source: "session"; sessionId: string } | ({ source: "activity" } & ActivityFigures);
};

type Candidate = { kind: GarminModality; day: string; minutes: number; start: number; by: Match["by"] };

const heartRate = (summary: unknown, key: string): number | null => {
  const value = isRow(summary) ? summary[key] : null;
  return typeof value === "number" && Number.isFinite(value) && value >= 30 && value <= 240 ? Math.round(value) : null;
};

/**
 * Pairs each planned session with the session or watch activity that did it. They are the same kind, on the same day of the athlete's, and at least {@link MIN_MATCH_MINUTES} long. A session and an activity pair once, and
 * the closest in length to what was planned pair first; between two that are as close, a session the athlete already has comes before a watch activity. An activity the athlete has taken out of the plan again is
 * `rejected` by its id, and a session already in the plan is `linked`.
 */
export function matchWatch(input: { planned: readonly PlannedCardio[]; raw: Row; rules?: readonly WatchRule[]; linked: ReadonlySet<string>; rejected: ReadonlySet<number> }): Match[] {
  const { planned, raw, rules } = input;
  const zone = profileTimeZone(raw);
  const candidates: Candidate[] = [];

  for (const session of cardioOnlySessions(raw)) {
    if (input.linked.has(session.id)) continue;
    candidates.push({ kind: session.sport, day: localDate(session.performedAt, zone), minutes: session.seconds / 60, start: Date.parse(session.performedAt), by: { source: "session", sessionId: session.id } });
  }
  // An activity that is already one of the athlete's sessions is that session, and is a candidate through it.
  const covered = watchLinks(raw, rules, planned.flatMap((plan) => plan.kind === "run" && plan.matchAfter !== undefined ? [plan.matchAfter] : [])).activities;
  const until = Date.parse(text(raw, "exported_at") ?? "");
  for (const activity of rowsOf(raw["garmin_activities"])) {
    const id = num(activity, "garmin_activity_id");
    const startedAt = text(activity, "started_at");
    const seconds = num(activity, "duration_s");
    if (covered.has(activity) || id === null || input.rejected.has(id) || !startedAt || seconds === null || seconds <= 0 || !(Date.parse(startedAt) <= until)) continue;
    const kind = classifyActivity(text(activity, "sport") ?? "", startedAt, rules, zone, id);
    const distance = num(activity, "distance_m");
    candidates.push({
      kind, day: localDate(startedAt, zone), minutes: seconds / 60, start: Date.parse(startedAt),
      by: {
        source: "activity", activityId: id, startedAt: new Date(startedAt).toISOString(), seconds: Math.round(seconds), distanceM: distance !== null && distance > 0 ? distance : null,
        avgHrBpm: heartRate(activity["summary"], "averageHR"), maxHrBpm: heartRate(activity["summary"], "maxHR"),
      },
    });
  }

  const pairs: { plan: PlannedCardio; candidate: Candidate; gap: number }[] = [];
  for (const plan of planned) {
    for (const candidate of candidates) {
      if (candidate.kind !== plan.kind || candidate.day !== plan.date || candidate.minutes < MIN_MATCH_MINUTES) continue;
      if (plan.matchAfter !== undefined && candidate.start <= plan.matchAfter) continue;
      pairs.push({ plan, candidate, gap: plan.minutes === null ? 0 : Math.abs(Math.log(candidate.minutes / plan.minutes)) });
    }
  }
  const sessionFirst = (pair: { candidate: Candidate }): number => (pair.candidate.by.source === "session" ? 0 : 1);
  pairs.sort((a, b) => a.gap - b.gap || sessionFirst(a) - sessionFirst(b) || a.candidate.start - b.candidate.start || a.plan.id.localeCompare(b.plan.id));

  const taken = new Set<Candidate>();
  const done = new Set<string>();
  const out: Match[] = [];
  for (const { plan, candidate } of pairs) {
    if (done.has(plan.id) || taken.has(candidate)) continue;
    done.add(plan.id);
    taken.add(candidate);
    out.push({ planned: plan, by: candidate.by });
  }
  return out.sort((a, b) => a.planned.date.localeCompare(b.planned.date) || a.planned.id.localeCompare(b.planned.id));
}
