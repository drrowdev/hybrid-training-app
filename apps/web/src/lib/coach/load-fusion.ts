import { addDaysToYmd, mondayOfYmd } from "../dates";
import { exportDay, localDate, profileTimeZone } from "./effort-facts";
import { watchRecordEnds } from "./garmin-health";
import { classifyActivity, isLeftOut, type GarminModality, SAME_ACTIVITY_DURATION_RATIO, SAME_SESSION_MINUTES, type WatchRule } from "./garmin-modality";
import { fromStrava } from "./training-summary";
import { SAVED_TOPIC, SWIM_RECORDED_TOPIC } from "./observation-topics";
import { watchSessionIdOf } from "./workout-id";

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => value !== null && typeof value === "object" && !Array.isArray(value);
const rowsOf = (value: unknown): Row[] => (Array.isArray(value) ? value.filter((item): item is Row => typeof item === "object" && item !== null) : []);
const text = (row: Row, key: string) => (typeof row[key] === "string" ? (row[key] as string) : null);
const num = (row: Row, key: string) => (typeof row[key] === "number" && Number.isFinite(row[key]) ? (row[key] as number) : null);

export type LoadWeek = {
  /** Calendar padding and a failed sync are not observed weeks off. */
  unavailable?: true;
  weekStart: string; sessions: number; minutes: number; byModality: Partial<Record<GarminModality, number>>;
};

/**
 * One session of the athlete's record: a watch activity, or an app session the watch did not record. `day` is the day it was on where the athlete lives, which is the day they would call it, and is what the weekly load
 * and a session placed in a week count it on; `date` is the day it started in UTC.
 */
export type FusedSession = { date: string; day: string; modality: GarminModality; minutes: number };

/** The watch sport an app cardio modality is: the app's `cardio_logs.modality` for the sports the watch records. The swimming module keeps a swim as `swimming`; `swim` is what older swims were kept as. */
export const APP_CARDIO_AS_WATCH: Record<string, GarminModality> = { run: "run", bike: "bike", row: "row", swim: "swim", swimming: "swim", walk: "walk" };

/** Which app sessions are a watch activity, and which watch activities are an app session; and the app session each of those activities is. */
export type WatchLinks = { sessions: ReadonlySet<string>; activities: ReadonlySet<Row>; sessionOf: ReadonlyMap<Row, Row>;
  /** Timed matching only: a session and a recording that may be one workout, kept as two. */
  possible?: ReadonlyMap<Row, Row> };

/** How a session is named in {@link WatchLinks}: its id. */
const sessionKey = (session: Row, index: number): string => text(session, "id") ?? `#${index}`;

function historicalSessions(raw: Row): Row[] {
  const until = Date.parse(text(raw, "exported_at") ?? "");
  const excluded = new Set(rowsOf(raw["cardio_logs"]).filter(fromStrava).map((row) => text(row, "session_id")));
  return rowsOf(raw["sessions"]).filter((row) => row["deleted_at"] == null && Date.parse(text(row, "completed_at") ?? "") <= until &&
    !fromStrava(row) && !excluded.has(text(row, "id")) && Date.parse(text(row, "performed_at") ?? "") <= until);
}

/** A session of the app that is cardio of one watch sport and nothing else: the sport, and the seconds of it. */
export type CardioOnlySession = { key: string; id: string; performedAt: string; sport: GarminModality; seconds: number };

/** The sessions of the app that hold cardio of one watch sport and no sets, the ones a watch activity of that sport can be. */
export function cardioOnlySessions(raw: Record<string, unknown>): CardioOnlySession[] {
  const hasSets = new Set(rowsOf(raw["set_logs"]).map((row) => text(row, "session_id")));
  const cardio = new Map<string, { sports: Set<GarminModality | null>; seconds: number }>();
  for (const row of rowsOf(raw["cardio_logs"])) {
    const id = text(row, "session_id");
    const seconds = num(row, "duration_sec");
    if (!id || seconds === null) continue;
    const entry = cardio.get(id) ?? { sports: new Set(), seconds: 0 };
    entry.sports.add(APP_CARDIO_AS_WATCH[text(row, "modality") ?? ""] ?? null);
    entry.seconds += seconds;
    cardio.set(id, entry);
  }
  const out: CardioOnlySession[] = [];
  historicalSessions(raw).forEach((session, index) => {
    const id = text(session, "id");
    const performedAt = text(session, "performed_at");
    const entry = id ? cardio.get(id) : undefined;
    if (!id || !performedAt || hasSets.has(id) || !entry || entry.sports.size !== 1 || entry.seconds <= 0) return;
    const sport = [...entry.sports][0];
    if (!sport) return;
    out.push({ key: sessionKey(session, index), id, performedAt, sport, seconds: entry.seconds });
  });
  return out;
}

/** The watch sports a logged lift is never taken to be when the two did not overlap: an activity of one of them that began after the lift ended is a session of its own. */
const LIFT_IS_NOT: ReadonlySet<GarminModality> = new Set<GarminModality>(["run", "bike", "swim", "walk"]);

/**
 * Whether a watch activity of a sport could be an app session of a kind: a session with sets is a lift, which is not a run, a ride, a swim or a walk; cardio of one sport is not an activity of another sport;
 * a session of no kind the app can tell, and an activity the watch could not name, could be either.
 */
export function couldBeSameSession(app: GarminModality | null, watch: GarminModality): boolean {
  if (app === null || watch === "other") return true;
  if (app === "strength") return !LIFT_IS_NOT.has(watch);
  return app === watch;
}

/** How much of the shorter of two sessions of different sports must have gone on at the same time for them to be taken as one that was recorded under the wrong sport. */
const OVERLAP_SAME_SESSION = 0.5;

/**
 * Explicit saved links are reserved first. Of the rest, an app session that starts within {@link SAME_SESSION_MINUTES} of a watch activity's start and could be it
 * ({@link couldBeSameSession}), or is not told apart by its sport and was going on for half of the shorter of the two at the same time: a lift the watch recorded under the wrong sport is the lift, and a run that
 * began after the lift ended is a run. Second, an app session of cardio only
 * whose time is only when it was logged (a workout the coach saved before the watch synced, or one logged after) and the one watch activity of the same sport on the same day that is not linked yet and whose length is within
 * {@link SAME_ACTIVITY_DURATION_RATIO} of it; the closest lengths pair first, and a session and an activity pair once. Pure, on the same export the coach summary reads.
 */
export function watchLinks(raw: Record<string, unknown>, rules?: readonly WatchRule[], pendingRunCutoffs: readonly number[] = [],
  { timed = false }: { timed?: boolean } = {}): WatchLinks {
  const timeZone = profileTimeZone(raw);
  const window = SAME_SESSION_MINUTES * 60_000;
  const until = Date.parse(text(raw, "exported_at") ?? "");
  const activities = rowsOf(raw["garmin_activities"]).filter((activity) => Date.parse(text(activity, "started_at") ?? "") <= until && (num(activity, "duration_s") ?? 0) > 0);
  const sessions = historicalSessions(raw);
  const startsOf = sessions.map((session) => Date.parse(text(session, "performed_at") ?? ""));
  const linkedSessions = new Set<string>();
  const linkedActivities = new Set<Row>();
  const sessionOf = new Map<Row, Row>();
  const sessionByKey = new Map(sessions.map((session, index) => [sessionKey(session, index), session] as const));
  const matchAfter = new Map<string, number>();
  const runCutoffs = [...pendingRunCutoffs];
  for (const plan of rowsOf(raw.planned_sessions)) {
    const coach = isRow(plan.prescription) && isRow(plan.prescription.meta) ? plan.prescription.meta.coachSession : null;
    if (plan.deleted_at != null || plan.skipped_at != null || !isRow(coach) || coach.modality !== "run" || !coach.matchAfter) continue;
    const after = Date.parse(text(coach, "matchAfter") ?? "");
    if (!Number.isFinite(after)) continue;
    runCutoffs.push(after);
    const id = text(plan, "completed_session_id");
    if (id) matchAfter.set(id, after);
  }

  const watchStarts = activities.map((activity) => Date.parse(text(activity, "started_at")!));
  // Match existing app sessions by the original recording. A corrected sport
  // changes how the pair counts, not whether it is the same workout.
  const watchKinds = activities.map((activity) => classifyActivity(text(activity, "sport") ?? "", text(activity, "started_at")!, rules, timeZone));
  const hasSets = new Set(rowsOf(raw["set_logs"]).map((row) => text(row, "session_id")));
  const solo = cardioOnlySessions(raw);
  const cardioSport = new Map(solo.map((cardio) => [cardio.id, cardio.sport] as const));
  const appKinds = sessions.map((session): GarminModality | null => {
    const id = text(session, "id");
    return id && hasSets.has(id) ? "strength" : (id ? cardioSport.get(id) : undefined) ?? null;
  });
  // A session whose length is not known could have been going on at the same time: it is not told apart on that.
  const together = (session: number, activity: number): boolean => {
    const minutes = num(sessions[session]!, "duration_min");
    const seconds = num(activities[activity]!, "duration_s")!;
    if (minutes === null || minutes <= 0 || seconds <= 0) return true;
    const [own, theirs] = [minutes * 60_000, seconds * 1000];
    const both = Math.min(startsOf[session]! + own, watchStarts[activity]! + theirs) - Math.max(startsOf[session]!, watchStarts[activity]!);
    return both >= OVERLAP_SAME_SESSION * Math.min(own, theirs);
  };
  const near = (session: number, activity: number) => Math.abs(watchStarts[activity]! - startsOf[session]!) <= window && (couldBeSameSession(appKinds[session]!, watchKinds[activity]!) || together(session, activity));
  const pair = (key: string, activity: Row) => {
    const session = sessionByKey.get(key);
    if (!session || linkedSessions.has(key) || linkedActivities.has(activity)) return;
    linkedSessions.add(key);
    linkedActivities.add(activity);
    sessionOf.set(activity, session);
  };
  // Saved links take precedence even if another workout started closer.
  const byId = new Map(activities.map((activity) => [String(activity["garmin_activity_id"]), activity]));
  for (const mark of rowsOf(raw["coach_memory"])) {
    if (mark["kind"] !== "observation" || !mark["data"] || typeof mark["data"] !== "object") continue;
    const data = mark["data"] as Row;
    const key = text(data, "sessionId");
    if (!key) continue;
    if (mark["topic"] === SWIM_RECORDED_TOPIC) {
      const activity = byId.get(String(data["activityId"] ?? ""));
      if (activity) pair(key, activity);
    } else if (mark["topic"] === SAVED_TOPIC && data["watch"] && typeof data["watch"] === "object") {
      const watch = data["watch"] as Row;
      const at = Date.parse(text(watch, "startedAt") ?? "");
      const activity = activities.find((_, i) => watchStarts[i] === at && watchKinds[i] === watch["modality"]);
      if (activity) pair(key, activity);
    }
  }
  const candidates: { key: string; activity: Row; apart: number; sameSport: boolean; durationGap: number }[] = [];
  const byDay = new Map<string, Row[]>();
  activities.forEach((activity, index) => {
    const id = Number(activity["garmin_activity_id"]);
    if (Number.isSafeInteger(id) && id > 0) pair(watchSessionIdOf(id), activity);
    const day = localDate(text(activity, "started_at")!, timeZone);
    const bucket = byDay.get(day) ?? [];
    bucket.push(activity);
    byDay.set(day, bucket);
    startsOf.forEach((start, at) => {
      if (!near(at, index)) return;
      const minutes = num(sessions[at]!, "duration_min");
      const durationGap = minutes === null ? Infinity : Math.abs(minutes * 60 - num(activity, "duration_s")!);
      candidates.push({ key: sessionKey(sessions[at]!, at), activity, apart: Math.abs(start - watchStarts[index]!), sameSport: appKinds[at] === watchKinds[index], durationGap });
    });
  });
  candidates.sort((a, b) => Number(b.sameSport) - Number(a.sameSport) || a.apart - b.apart || a.durationGap - b.durationGap || a.key.localeCompare(b.key));
  // Explicit links above win, but a guessed pair cannot cross an additional run's confirmation.
  // A guessed pair cannot be a recording that began after the session was completed.
  // A session started and finished in the app also holds the time it happened: the recording must have gone on then.
  // One whose start and finish do not bracket its length was logged at another time, so its start says no more.
  const apartInTime = (session: Row, activity: Row) => {
    if (!timed) return false;
    const minutes = num(session, "duration_min");
    const start = Date.parse(text(session, "performed_at") ?? "");
    const completed = Date.parse(text(session, "completed_at") ?? "");
    const span = (completed - start) / 60_000;
    const began = Date.parse(text(activity, "started_at")!);
    if (span > 0 && began >= completed) return true;
    // A Head Coach workout's start is when it was started in the app: a recording already over by then is not it.
    const meta = isRow(session.prescription) ? session.prescription.meta : undefined;
    const head = session.headSport ?? (isRow(meta) && isRow(meta.headCoach) && isRow(meta.headCoach.item) ? meta.headCoach.item.sport : null);
    if (head && began + num(activity, "duration_s")! * 1000 <= start) return true;
    if (minutes === null || minutes <= 0 || !(span >= minutes / 2 && span <= minutes * 2 + SAME_SESSION_MINUTES)) return false;
    const [own, theirs] = [minutes * 60_000, num(activity, "duration_s")! * 1000];
    return Math.min(start + own, began + theirs) - Math.max(start, began) < OVERLAP_SAME_SESSION * Math.min(own, theirs);
  };
  const eligible = (key: string, activity: Row) => {
    const session = sessionByKey.get(key)!;
    if (apartInTime(session, activity)) return false;
    if (!runCutoffs.length || cardioSport.get(key) !== "run") return true;
    const start = Date.parse(text(activity, "started_at")!);
    const completed = Date.parse(text(session, "completed_at")!);
    return start > (matchAfter.get(key) ?? -Infinity) && !runCutoffs.some((cutoff) => completed <= cutoff && cutoff < start);
  };
  for (const { key, activity } of candidates) if (eligible(key, activity)) pair(key, activity);

  const pairs: { key: string; activity: Row; ratio: number }[] = [];
  for (const { key, performedAt, sport, seconds: ownSeconds } of solo) {
    if (linkedSessions.has(key)) continue;
    const day = localDate(performedAt, timeZone);
    for (const activity of byDay.get(day) ?? []) {
      const startedAt = text(activity, "started_at")!;
      if (!eligible(key, activity)) continue;
      const seconds = num(activity, "duration_s")!;
      if (linkedActivities.has(activity) || classifyActivity(text(activity, "sport") ?? "", startedAt, rules, timeZone) !== sport) continue;
      const ratio = Math.max(seconds, ownSeconds) / Math.min(seconds, ownSeconds);
      if (ratio <= SAME_ACTIVITY_DURATION_RATIO) pairs.push({ key, activity, ratio });
    }
  }
  pairs.sort((a, b) => a.ratio - b.ratio);
  // Same day and a similar length don't show it was one workout. The timed record keeps both and says so.
  const possible = new Map<Row, Row>();
  const offered = new Set<Row>();
  for (const { key, activity } of pairs) {
    if (!timed) { pair(key, activity); continue; }
    const session = sessionByKey.get(key)!;
    if (linkedActivities.has(activity) || possible.has(session) || offered.has(activity)) continue;
    possible.set(session, activity);
    offered.add(activity);
  }
  return { sessions: linkedSessions, activities: linkedActivities, sessionOf, possible };
}

/** A session of the athlete's record with the records it was made from: the watch activity, and the app session it is or holds, when there are such. */
export type FusedSource = FusedSession & { activity?: Row; session?: Row; possibly?: Row };

/**
 * The athlete's sessions from the app's log and the watch together, one each. A watch activity that is an app session ({@link watchLinks}) is that session and its timer duration counts;
 * app sessions with no watch activity count at their logged duration. `rules` say what the athlete has told us about a watch sport
 * (for example that indoor cardio is a class on Wednesday evenings). Pure, and it reads the same export the coach summary reads.
 */
export function fusedSessions(raw: Record<string, unknown>, rules?: readonly WatchRule[]): FusedSession[] {
  return fusedSessionsWithSources(raw, rules).map(({ date, day, modality, minutes }) => ({ date, day, modality, minutes }));
}

/** The sessions of {@link fusedSessions}, each with the records it was made from. */
export function fusedSessionsWithSources(raw: Record<string, unknown>, rules?: readonly WatchRule[], match?: { timed?: boolean }): FusedSource[] {
  const timeZone = profileTimeZone(raw);
  const out: FusedSource[] = [];
  const links = watchLinks(raw, rules, [], match);
  // Only explicit completion links identify the session. Calendar proximity
  // and the existence of a prescription do not establish work performed.
  const completed = new Map(rowsOf(raw.planned_sessions).flatMap((plan) => {
    const id = text(plan, "completed_session_id");
    return id && plan.deleted_at == null ? [[id, plan.prescription] as const] : [];
  }));
  const prescribedKind = (prescription: unknown) => {
    const meta = isRow(prescription) ? prescription.meta : undefined;
    const coach = isRow(meta) ? meta.coachSession : undefined;
    if (!isRow(coach) || coach.recorded === true || coach.setElsewhere === true) return;
    const kind = coach.modality;
    if (kind === "mobility") return "class";
    return kind === "hyrox" || kind === "strength" ? kind : undefined;
  };
  const coachKind = (session?: Row) => {
    const id = session && text(session, "id");
    return prescribedKind(session?.prescription) ?? (id ? prescribedKind(completed.get(id)) : undefined);
  };
  const until = Date.parse(text(raw, "exported_at") ?? "");
  for (const activity of rowsOf(raw["garmin_activities"])) {
    const startedAt = text(activity, "started_at");
    const seconds = num(activity, "duration_s");
    if (!startedAt || !(Date.parse(startedAt) <= until) || seconds === null || seconds <= 0) continue;
    const session = links.sessionOf.get(activity);
    out.push({ date: startedAt.slice(0, 10), day: localDate(startedAt, timeZone), modality: classifyActivity(text(activity, "sport") ?? "", startedAt, rules, timeZone, activity.garmin_activity_id, coachKind(session)), minutes: seconds / 60, activity, ...(session ? { session } : {}) });
  }

  const linked = links.sessions;
  const hasSets = new Set(rowsOf(raw["set_logs"]).map((row) => text(row, "session_id")));
  // A session of theirs with no watch activity that holds cardio of one sport and nothing else is that sport; a session with sets is strength; any other is not a kind the watch records.
  const cardioSport = new Map(cardioOnlySessions(raw).map((cardio) => [cardio.id, cardio] as const));
  historicalSessions(raw).forEach((session, index) => {
    const performedAt = text(session, "performed_at");
    if (!performedAt || linked.has(sessionKey(session, index))) return;
    const id = text(session, "id");
    const cardio = id ? cardioSport.get(id) : undefined;
    const modality: GarminModality = coachKind(session) ?? (hasSets.has(id) ? "strength" : cardio?.sport ?? "other");
    const possibly = links.possible?.get(session);
    out.push({ date: performedAt.slice(0, 10), day: localDate(performedAt, timeZone), modality, minutes: num(session, "duration_min") ?? (cardio?.seconds ?? 0) / 60, session, ...(possibly && { possibly }) });
  });
  return out;
}

/** One weekly training load from the sessions of {@link fusedSessions}, for the last `weeks` weeks to the day the export was made, each session counted on the day it was on where the athlete lives. A class the athlete leaves out of their plan is not in it. */
export function fusedWeeklyLoad(raw: Record<string, unknown>, weeks = 12, rules?: readonly WatchRule[], sources?: readonly FusedSource[]): LoadWeek[] {
  const asOf = exportDay(raw);
  if (!asOf) return [];
  const timeZone = profileTimeZone(raw);
  const from = mondayOfYmd(addDaysToYmd(asOf, -(weeks - 1) * 7));
  const table = new Map<string, LoadWeek>();
  for (let index = 0; index < weeks; index++) {
    const weekStart = addDaysToYmd(from, index * 7);
    table.set(weekStart, { weekStart, sessions: 0, minutes: 0, byModality: {} });
  }
  let first: string | undefined;
  for (const { day, modality, minutes, activity } of sources ?? fusedSessionsWithSources(raw, rules)) {
    if (day <= asOf && minutes > 0 && (!first || day < first)) first = day;
    const week = table.get(mondayOfYmd(day));
    if (!week || day > asOf || minutes <= 0) continue;
    if (activity && isLeftOut(text(activity, "sport") ?? "", text(activity, "started_at") ?? "", rules, timeZone)) continue;
    week.sessions++;
    week.minutes += minutes;
    week.byModality[modality] = (week.byModality[modality] ?? 0) + minutes;
  }
  const sync = rowsOf(raw["garmin_sync_state"])[0];
  const endsOn = sync?.["last_status"] && sync["last_status"] !== "ok" ? watchRecordEnds(raw, timeZone) : null;
  return [...table.values()].map((week) => {
    const end = addDaysToYmd(week.weekStart, 6);
    const unavailable = !first || end < first || (endsOn && end >= endsOn && week.sessions === 0);
    return { ...week, minutes: Math.round(week.minutes), ...(unavailable ? { unavailable: true as const } : {}) };
  });
}

/** The mean of the last `count` complete weeks, or null without that many weeks of history. */
export function baselineWeekMinutes(load: readonly LoadWeek[], asOf: string, count = 3): number | null {
  const complete = load.filter((week) => addDaysToYmd(week.weekStart, 6) <= asOf);
  const recent = complete.slice(-count);
  if (recent.length < count || recent.some((week) => week.unavailable) || recent.every((week) => week.sessions === 0)) return null;
  return Math.round(recent.reduce((sum, week) => sum + week.minutes, 0) / count);
}
