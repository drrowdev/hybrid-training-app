import type { SupabaseClient } from "@supabase/supabase-js";
import { addDaysToYmd, mondayOfYmd } from "@/lib/dates";
import { coachStore } from "@/lib/coach/coach-store";
import { activityIdOf } from "@/lib/coach/effort-ask";
import { localDate } from "@/lib/coach/effort-facts";
import { classifyActivity, classSlotOf, SAME_SESSION_MINUTES, type GarminModality, type WatchRule } from "@/lib/coach/garmin-modality";
import { watchRulesFromIntake } from "@/lib/coach/intake";
import { watchLinks } from "@/lib/coach/load-fusion";

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (row: Row, key: string) => (typeof row[key] === "string" ? (row[key] as string) : null);
const num = (row: Row, key: string) => (typeof row[key] === "number" && Number.isFinite(row[key]) ? (row[key] as number) : null);

/** At most this many rows of a kind are read of the days in question. */
const READ_LIMIT = 200;

/** A convention with no source, named so that it can be changed in one place: a watch activity shorter than this is not a workout to list. */
export const WEEK_WATCH_MIN_MINUTES = 10;

/** The kinds of program a week row is coloured by, for the sports that are one. */
export type WeekWatchKind = "strength" | "running" | "swimming" | "hybrid";

/** A workout the watch recorded in the week that nothing in the athlete's week accounts for: the day it was on where they live, what it was and how long. */
export type WeekWatchRow = { id: string; date: string; startedAt: string; label: string; minutes: number; kind: WeekWatchKind | null };

const LABEL: Partial<Record<GarminModality, string>> = { run: "Run", bike: "Cycling", swim: "Swim", strength: "Strength training", hyrox: "HYROX", row: "Row" };
const KIND: Partial<Record<GarminModality, WeekWatchKind>> = { run: "running", swim: "swimming", strength: "strength", hyrox: "hybrid" };
/** Watch sports that are not read as one of the sports the coach plans, named the way an athlete would. */
const SPORT_LABEL: Record<string, string> = { hiking: "Hike", paddelball: "Padel", padel: "Padel", indoor_cardio: "Cardio" };

const capitalised = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

/** What a watch activity is called in the week: its sport as a person says it; for a class, left out of the plan or not, the name the athlete gave the class, else "Class". */
export function watchLabel(sport: string, startedAt: string, rules: readonly WatchRule[] | undefined, timeZone: string, id?: string): string {
  const modality = classifyActivity(sport, startedAt, rules, timeZone, id);
  const slot = classSlotOf(sport, startedAt, rules, timeZone);
  if (modality === "class" || slot?.ignored === true) return capitalised(slot?.name.trim() || "Class");
  const known = LABEL[modality];
  if (known) return known;
  const key = sport.toLowerCase();
  return SPORT_LABEL[key] ?? (capitalised(key.replace(/[_\s]+/g, " ").trim()) || "Workout");
}

/**
 * The watch's workouts of the athlete's current week, Monday to `today` in their time zone, that no other row of the week already is. A row is made for an activity of at least {@link WEEK_WATCH_MIN_MINUTES} that is not a walk, and that is not
 * a session of the athlete's in the app: the one `watchLinks` takes it for, or any session of theirs that is not in the Trash, finished or not, from Strava or not, that starts within {@link SAME_SESSION_MINUTES} of it (a planned session the
 * watch marked done is one, and so is a swim recorded as a swim of the plan, a quick workout and a workout still going), nor a swim the swimming module imported (`imported`, by the watch's activity number). The week lists the app's own
 * sessions already, planned or not, so a workout the athlete logged is never listed twice: what is added is only what has no session of the app. Oldest first. Pure: `activities` are the watch's rows, `sessions`, `cardio` and `sets` the athlete's rows of the same days.
 */
export function weekWatchRows(input: {
  activities: readonly unknown[]; sessions: readonly unknown[]; cardio: readonly unknown[]; sets: readonly unknown[];
  imported?: ReadonlySet<string>; today: string; timeZone: string; rules?: readonly WatchRule[];
}): WeekWatchRow[] {
  const monday = mondayOfYmd(input.today);
  const activities = input.activities.filter(isRow);
  const sessions = input.sessions.filter(isRow);
  const links = watchLinks({
    exported_at: `${addDaysToYmd(input.today, 1)}T00:00:00Z`, profile: { timezone: input.timeZone },
    sessions, cardio_logs: input.cardio.filter(isRow), set_logs: input.sets.filter(isRow), garmin_activities: activities,
  }, input.rules);
  const starts = sessions.filter((row) => row["deleted_at"] == null).map((row) => Date.parse(text(row, "performed_at") ?? "")).filter((at) => !Number.isNaN(at));
  const out: WeekWatchRow[] = [];
  for (const row of activities) {
    const id = activityIdOf(row);
    const startedAt = text(row, "started_at");
    const seconds = num(row, "duration_s");
    if (id === null || startedAt === null || Number.isNaN(Date.parse(startedAt)) || seconds === null || seconds < WEEK_WATCH_MIN_MINUTES * 60) continue;
    const date = localDate(startedAt, input.timeZone);
    if (date < monday || date > input.today) continue;
    const sport = text(row, "sport") ?? "";
    const modality = classifyActivity(sport, startedAt, input.rules, input.timeZone, id);
    if (modality === "walk") continue;
    const at = Date.parse(startedAt);
    if (links.activities.has(row) || input.imported?.has(id) || starts.some((start) => Math.abs(start - at) <= SAME_SESSION_MINUTES * 60_000)) continue;
    out.push({ id, date, startedAt, label: watchLabel(sport, startedAt, input.rules, input.timeZone, id), minutes: Math.round(seconds / 60), kind: KIND[modality] ?? null });
  }
  return out.sort((a, b) => a.startedAt.localeCompare(b.startedAt));
}

const MISSING_TABLE = new Set(["42P01", "PGRST205"]);

/** What the athlete has said of their watch sports (a class they go to, what indoor cardio is), read with their own client. */
export const athleteWatchRules = (own: SupabaseClient, userId: string) => async (): Promise<readonly WatchRule[]> => {
  const state = await coachStore(own, userId).state();
  return state ? watchRulesFromIntake(state.intake) : [];
};

/**
 * Reads, with the athlete's own client, what {@link weekWatchRows} depends on, and gives the rows. Only the watch's activities of the week, the sessions of the same days with the cardio and sets they hold, and the swims the swimming module
 * imported from those activities are read, at most {@link READ_LIMIT} of a kind, and the sessions only when the watch has an activity to list. Nothing when any of it cannot be read: a week listed without the sessions it is checked against could list a workout twice.
 * What the athlete has said of their sports is read only for an activity to list, and not at all when it cannot be read.
 */
export async function loadWeekWatch(own: SupabaseClient, userId: string, input: { today: string; timeZone: string; rules?: () => Promise<readonly WatchRule[]> }): Promise<WeekWatchRow[]> {
  // A day more on the early side, for the day an activity is on where the athlete lives against where it was recorded.
  const since = `${addDaysToYmd(mondayOfYmd(input.today), -1)}T00:00:00Z`;
  const activities = await own.from("garmin_activities").select("garmin_activity_id, started_at, sport, duration_s").eq("user_id", userId).gte("started_at", since).order("started_at", { ascending: true }).limit(READ_LIMIT);
  if (activities.error || !(activities.data ?? []).some((row) => isRow(row) && (num(row, "duration_s") ?? 0) >= WEEK_WATCH_MIN_MINUTES * 60)) return [];
  const ids = (activities.data ?? []).flatMap((row) => (isRow(row) ? [activityIdOf(row)] : [])).filter((id): id is string => id !== null);
  const [sessions, imports, rules] = await Promise.all([
    own.from("sessions").select("id, performed_at, completed_at, deleted_at, duration_min, strava_activity_id").eq("user_id", userId).is("deleted_at", null).gte("performed_at", since).limit(READ_LIMIT),
    own.from("swim_imports").select("activity_id").eq("user_id", userId).in("activity_id", ids),
    (input.rules ?? athleteWatchRules(own, userId))().catch(() => undefined),
  ]);
  if (sessions.error || (imports.error && !MISSING_TABLE.has(imports.error.code))) return [];
  const sessionIds = (sessions.data ?? []).flatMap((row) => (isRow(row) && typeof row["id"] === "string" ? [row["id"]] : []));
  const none = { data: [] as unknown[], error: null };
  const [cardio, sets] = sessionIds.length === 0 ? [none, none] : await Promise.all([
    own.from("cardio_logs").select("session_id, modality, duration_sec, strava_activity_id, external_source").in("session_id", sessionIds),
    own.from("set_logs").select("session_id").in("session_id", sessionIds),
  ]);
  if (cardio.error || sets.error) return [];
  const imported = new Set((imports.data ?? []).flatMap((row) => (isRow(row) && typeof row["activity_id"] === "string" ? [row["activity_id"]] : [])));
  return weekWatchRows({
    activities: activities.data ?? [], sessions: sessions.data ?? [], cardio: cardio.data ?? [], sets: sets.data ?? [], imported,
    today: input.today, timeZone: input.timeZone, ...(rules ? { rules } : {}),
  });
}
