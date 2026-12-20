import { addDaysToYmd } from "../dates";
import { loggedCardioOf, watchCardioOf } from "./done-detail";
import { localDate, profileTimeZone } from "./effort-facts";
import { watchRecordEnds } from "./garmin-health";
import { classifyActivity, type GarminModality, type WatchRule } from "./garmin-modality";
import { APP_CARDIO_AS_WATCH, cardioOnlySessions, watchLinks } from "./load-fusion";
import { fromStrava, sessionsInCoachSummary } from "./training-summary";

type Row = Record<string, unknown>;
const rowsOf = (value: unknown): Row[] => Array.isArray(value) ? value.filter((row): row is Row => typeof row === "object" && row !== null && !Array.isArray(row)) : [];
const text = (value: unknown): string => typeof value === "string" ? value : "";
const SPORTS = ["run", "bike", "swim", "row"] as const;
type Sport = typeof SPORTS[number];
const isSport = (sport: GarminModality): sport is Sport => SPORTS.some((value) => value === sport);
const DAYS = 28;
const PER_SPORT = 12;

type Workout = {
  date: string;
  modality: Sport;
  seconds?: number;
  timeBasis?: "moving" | "recorded";
  distanceM?: number;
  loggedDistanceM?: number;
  scope?: "mixed-workout segment";
};
type DatedWorkout = { at: number; workout: Workout };
type RecentCardio = {
  training: { from: string; through: string; perSportLimit: number; sessions: Workout[] };
  garmin?: { recordEndsOn?: string; recentCardio: Workout[] };
};

function latestBySport(records: readonly DatedWorkout[]): Workout[] {
  const counts = new Map<Sport, number>();
  return records.toSorted((a, b) => b.at - a.at).flatMap(({ workout }) => {
    const count = counts.get(workout.modality) ?? 0;
    if (count >= PER_SPORT) return [];
    counts.set(workout.modality, count + 1);
    return [workout];
  });
}

/** A bounded reply brief, not an account of all training. Watch facts stay in the Garmin tier; heart data, raw rows and identifiers never enter it. */
export function recentCardioForReply(raw: Row, today: string, rules: readonly WatchRule[]): RecentCardio {
  const from = addDaysToYmd(today, 1 - DAYS);
  const timeZone = profileTimeZone(raw);
  const cutoff = Date.parse(text(raw["exported_at"]));
  const when = (stamp: string) => {
    const at = Date.parse(stamp);
    if (!(at <= cutoff)) return null;
    const date = localDate(stamp, timeZone);
    return date >= from && date <= today ? { at, date } : null;
  };
  const activities = rowsOf(raw["garmin_activities"]).filter((activity) => when(text(activity["started_at"])));
  const sessions = rowsOf(raw["sessions"]).filter((session) => when(text(session["performed_at"])) && Date.parse(text(session["completed_at"])) <= cutoff);
  const recent = { ...raw, sessions, garmin_activities: activities };
  const links = watchLinks(recent, rules);
  const logs = new Map<string, Row[]>();
  for (const log of rowsOf(raw["cardio_logs"])) {
    const id = text(log["session_id"]);
    if (id) (logs.get(id) ?? logs.set(id, []).get(id)!).push(log);
  }
  const app = new Map<string, DatedWorkout>();
  const solo = cardioOnlySessions(recent);
  for (const { id, performedAt, sport } of solo) {
    const time = when(performedAt);
    if (!time || !isSport(sport)) continue;
    const entries = logs.get(id) ?? [];
    if (entries.some(fromStrava)) continue;
    const cardio = loggedCardioOf(entries, true);
    if (cardio?.seconds === undefined) continue;
    app.set(id, { at: time.at, workout: {
      date: time.date, modality: sport, seconds: cardio.seconds, timeBasis: "recorded",
      ...(cardio.distanceM !== undefined ? { distanceM: cardio.distanceM } : {}),
    } });
  }

  const soloIds = new Set(solo.map(({ id }) => id));
  const mixed: DatedWorkout[] = [];
  for (const session of sessionsInCoachSummary(recent)) {
    const id = text(session["id"]);
    const time = when(text(session["performed_at"]));
    if (!id || !time || soloIds.has(id)) continue;
    const bySport = new Map<Sport, Row[]>();
    for (const log of logs.get(id) ?? []) {
      const sport = APP_CARDIO_AS_WATCH[text(log["inferred_kind"] ?? log["modality"]).toLowerCase()];
      if (sport && isSport(sport) && !fromStrava(log)) (bySport.get(sport) ?? bySport.set(sport, []).get(sport)!).push(log);
    }
    for (const [modality, entries] of bySport) {
      const cardio = loggedCardioOf(entries, true);
      if (!cardio?.seconds) continue;
      mixed.push({ at: time.at, workout: {
        date: time.date, modality, seconds: cardio.seconds, timeBasis: "recorded", scope: "mixed-workout segment",
        ...(cardio.distanceM !== undefined ? { distanceM: cardio.distanceM } : {}),
      } });
    }
  }

  const watch: DatedWorkout[] = [];
  for (const activity of activities) {
    const startedAt = text(activity["started_at"]);
    const time = when(startedAt);
    if (!time) continue;
    const modality = classifyActivity(text(activity["sport"]), startedAt, rules, timeZone, activity.garmin_activity_id);
    const linkedId = text(links.sessionOf.get(activity)?.["id"]);
    const logged = app.get(linkedId)?.workout;
    const sameWorkout = logged?.modality === modality;
    if (!sameWorkout && rules?.some((rule) => rule.activityId === String(activity.garmin_activity_id))) app.delete(linkedId);
    if (!isSport(modality)) continue;
    const { cardio: { seconds, distanceM }, moving } = watchCardioOf(activity);
    if (seconds === undefined && distanceM === undefined) continue;
    if (sameWorkout) app.delete(linkedId);
    watch.push({ at: time.at, workout: {
      date: time.date, modality,
      ...(seconds !== undefined ? { seconds, timeBasis: moving ? "moving" : "recorded" } : {}),
      ...(distanceM !== undefined ? { distanceM } : sameWorkout && logged.distanceM !== undefined ? { loggedDistanceM: logged.distanceM } : {}),
    } });
  }
  const recordEndsOn = watchRecordEnds(raw, timeZone);
  return {
    training: { from, through: today, perSportLimit: PER_SPORT, sessions: latestBySport([...app.values(), ...mixed]) },
    ...(watch.length > 0 || (recordEndsOn && recordEndsOn <= today) ? {
      garmin: { recentCardio: latestBySport(watch), ...(recordEndsOn && recordEndsOn <= today ? { recordEndsOn } : {}) },
    } : {}),
  };
}
