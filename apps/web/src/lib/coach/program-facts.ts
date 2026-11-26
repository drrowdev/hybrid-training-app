import { isRepMaxMovementSlug, isSystemLoadMovementSlug, readAuthoredTestRule, resolveTargetLoadKg } from "@hta/domain";
import { addDaysToYmd, currentBlockWeekIndex, mondayOfYmd, ymdInTimezone } from "../dates";
import { conservativeEstimate } from "../training-maxes/e1rm";
import { E1RM_MAX_REPS, liftProgressFromExport, type LiftProgress } from "./lift-progress";

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const rowsOf = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRow) : []);
const text = (row: Row, key: string) => (typeof row[key] === "string" ? (row[key] as string) : null);
const num = (value: unknown) => {
  const parsed = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof parsed === "number" && Number.isFinite(parsed) ? parsed : null;
};
const count = (row: Row, key: string) => num(row[key]) ?? 0;
const round = (value: number, places = 1) => Math.round(value * 10 ** places) / 10 ** places;

export type ProgramWeekType = "Build" | "Deload" | "Test";
export type ProgramWeekFacts = {
  week: number;
  startsOn: string;
  /** What the program says the week is: its type and the share of the training max, sets and reps the lifts that follow the week are prescribed at. Absent for a program without week shapes. */
  shape?: { type: ProgramWeekType; sets: string; reps: string; pctOfTrainingMax: number };
  plannedSessions: number;
  loggedSessions: number;
  skippedSessions: number;
};
export type ProgramTestLift = {
  lift: string;
  sets: number;
  /** One number, or a range such as 3–5; null when the item prescribes none. */
  reps: string | null;
  /** How many of the week's sessions prescribe the lift this way. */
  sessions: number;
  /** The load as the app shows it: for a bodyweight lift, the load to add to body weight. Null when the stored max or the body weight it needs is not held. */
  loadKg: number | null;
  /** The one-rep max that load for those reps implies, by the lowest of the equations that apply; null without a load or for a range of reps. */
  impliedOneRepMaxKg: number | null;
  storedOneRepMaxKg: number | null;
  /** The best estimate from the lift's sets logged near failure; null without one or when the lift's logged weight cannot be read against its max. */
  bestNearFailureKg: number | null;
  /** True when the stored max, the implied max and the near-failure estimate include body weight, and `loadKg` is what is added to it. */
  bodyweightLift?: true;
  /** What the app proposes from a logged test set, for him to accept or dismiss; absent when a test set proposes nothing. */
  maxSuggestedAfterTest?: "fromLoggedSet" | "fixedIncrease";
};
export type ProgramTest = {
  week: number;
  startsOn: string;
  state: "now" | "ahead";
  lifts: ProgramTestLift[];
};
export type ProgramFacts = {
  /** The program's family, such as hybrid: what the app calls it, never what the athlete typed. */
  family?: string;
  startedOn: string;
  endsOn: string;
  weekCount: number;
  /** Where the export's date falls in the program: before it starts, in a week of it (0-based `currentWeek`), or after it ends. */
  state: "ahead" | "running" | "finished";
  currentWeek: number | null;
  weeks: ProgramWeekFacts[];
  /** Over the weeks that are over: sessions completed in the app against the program, of those it planned. */
  loggedOfPlanned: { logged: number; planned: number; weeks: number } | null;
  test: ProgramTest | null;
};

type Shape = { type: ProgramWeekType; sets: string; reps: string; pct: number };
const isShape = (value: unknown): value is Shape =>
  isRow(value) && (value["type"] === "Build" || value["type"] === "Deload" || value["type"] === "Test") &&
  typeof value["sets"] === "string" && typeof value["reps"] === "string" && typeof value["pct"] === "number";

/** The day of the export in the athlete's own time zone, which is the day they would call it; the day in UTC when the zone is not held or not valid. */
function dayOf(exportedAt: string, timezone: string | null): string {
  const instant = new Date(exportedAt);
  if (timezone && !Number.isNaN(instant.getTime())) {
    try { return ymdInTimezone(instant, timezone); } catch { /* an unknown zone falls back to the day in the export */ }
  }
  return exportedAt.slice(0, 10);
}

/** The authored week a planned session belongs to: the one its prescription records, else the week it is stored in. */
const authoredWeekOf = (row: Row): number => {
  const meta = isRow(row["prescription"]) && isRow(row["prescription"]["meta"]) ? row["prescription"]["meta"] : null;
  return num(meta?.["authoredWeekIndex"]) ?? count(row, "week_index");
};

type Max = { oneRepMaxKg: number; tmPercent: number };

/**
 * The main lifts the Test week's sessions prescribe, read from the prescriptions stored on those sessions (so an edit to one workout, or the same lift prescribed differently in two,
 * is what is shown) and resolved to a load by the application's own resolver, so that the coach is told the weight the athlete is shown.
 */
function testLifts(sessions: readonly Row[], maxes: ReadonlyMap<string, Max>, bodyweightKg: number | null, progress: readonly LiftProgress[]): ProgramTestLift[] {
  const found = new Map<string, ProgramTestLift>();
  for (const session of sessions) {
    const items = isRow(session["prescription"]) ? rowsOf(session["prescription"]["items"]).filter((item) => item["kind"] === "main") : [];
    const inSession = new Map<string, { item: Row; sets: number }>();
    for (const item of items) {
      const slug = text(item, "movementSlug");
      if (!slug) continue;
      const range = isRow(item["repRange"]) ? `${num(item["repRange"]["min"]) ?? ""}–${num(item["repRange"]["max"]) ?? ""}` : "";
      const key = JSON.stringify([slug, num(item["percentTm"]), num(item["targetWeightKg"]), num(item["reps"]), range, isRow(item["meta"]) ? item["meta"]["authoredTest"] ?? null : null]);
      const entry = inSession.get(key);
      if (entry) entry.sets++; else inSession.set(key, { item, sets: 1 });
    }
    for (const [key, { item, sets }] of inSession) {
      const slug = text(item, "movementSlug")!;
      const max = maxes.get(text(item, "movementId") ?? "") ?? maxes.get(`slug:${slug}`) ?? null;
      const system = isSystemLoadMovementSlug(slug);
      // A rep-max movement's stored max is a number of reps, which no load comes from.
      const usable = max !== null && !isRepMaxMovementSlug(slug);
      const meta = isRow(item["meta"]) ? item["meta"] : undefined;
      const loadKg = usable ? resolveTargetLoadKg(
        { percentTm: num(item["percentTm"]), targetWeightKg: num(item["targetWeightKg"]), kind: text(item, "kind"), ...(meta ? { meta } : {}) },
        { oneRmKg: max.oneRepMaxKg, tmKg: (max.oneRepMaxKg * max.tmPercent) / 100, isSystemLoad: system, bodyweightKg },
      ) : null;
      const total = loadKg === null ? null : system ? (bodyweightKg !== null ? loadKg + bodyweightKg : null) : loadKg;
      const reps = num(item["reps"]);
      const read = progress.find((lift) => lift.slug === slug);
      const rule = readAuthoredTestRule(meta?.["authoredTest"]);
      const lift: ProgramTestLift = {
        lift: slug, sets,
        reps: reps !== null ? String(reps) : isRow(item["repRange"]) ? `${num(item["repRange"]["min"]) ?? "?"}–${num(item["repRange"]["max"]) ?? "?"}` : null,
        sessions: 1, loadKg: loadKg !== null ? round(loadKg, 2) : null,
        impliedOneRepMaxKg: total !== null && total > 0 && reps !== null && Number.isInteger(reps) && reps >= 1 && reps <= E1RM_MAX_REPS ? round(conservativeEstimate(total, reps).value) : null,
        storedOneRepMaxKg: usable ? max.oneRepMaxKg : null,
        bestNearFailureKg: usable && read && read.frame !== "unknown" && (read.frame === "bodyweight-plus") === system ? read.bestNearFailure?.e1rmKg ?? null : null,
        ...(system ? { bodyweightLift: true as const } : {}),
        ...(rule ? { maxSuggestedAfterTest: rule.after === "updateFromLoggedSet" ? "fromLoggedSet" as const : "fixedIncrease" as const } : {}),
      };
      const same = JSON.stringify([key, sets]);
      const earlier = found.get(same);
      if (earlier) earlier.sessions++; else found.set(same, lift);
    }
  }
  return [...found.values()];
}

/**
 * The programs the athlete is running, as the app holds them: which week the date falls in, what each week prescribes, how much of it was completed against the program, and the Test week
 * with what it asks of each main lift against what his sets show. Measured from the record, no verdict. The weeks count from the Monday of the program's start, as the app counts them.
 * A session counts as logged when it is completed in the app against the program and is not one linked to another service; other training reaches the coach from the watch.
 * Carries no free text the athlete wrote.
 */
export function programFactsFromExport(raw: Record<string, unknown>): ProgramFacts[] {
  const exportedAt = text(raw, "exported_at");
  if (!exportedAt) return [];
  const profile = isRow(raw["profile"]) ? raw["profile"] : {};
  const today = dayOf(exportedAt, text(profile, "timezone"));
  const blocks = rowsOf(raw["training_blocks"]).filter((block) => block["status"] === "active" && block["deleted_at"] == null && text(block, "started_on") && count(block, "weeks") > 0);
  if (blocks.length === 0) return [];
  const planned = rowsOf(raw["planned_sessions"]);
  const completed = new Set(rowsOf(raw["sessions"]).filter((session) => session["deleted_at"] == null && session["completed_at"] != null && session["strava_activity_id"] == null).map((session) => text(session, "id")));
  const instances = rowsOf(raw["program_instances"]).filter((row) => row["status"] === "active" && row["deleted_at"] == null);
  const progress = liftProgressFromExport(raw);
  const bodyweightKg = num(profile["bodyweight_kg"]);
  const maxes = new Map<string, Max>();
  for (const row of rowsOf(raw["training_maxes"])) {
    const oneRepMaxKg = num(row["one_rm_kg"]);
    if (oneRepMaxKg === null || oneRepMaxKg <= 0) continue;
    const max = { oneRepMaxKg, tmPercent: num(row["tm_percent"]) ?? 100 };
    const id = text(row, "movement_id");
    const slug = isRow(row["movement"]) ? text(row["movement"], "slug") : null;
    if (id) maxes.set(id, max);
    if (slug) maxes.set(`slug:${slug}`, max);
  }
  return blocks.map((block) => {
    const id = text(block, "id");
    const startsOn = mondayOfYmd(text(block, "started_on")!);
    const weekCount = count(block, "weeks");
    const endsOn = addDaysToYmd(startsOn, weekCount * 7 - 1);
    const instance = instances.find((row) => text(row, "block_id") === id)?.["instance"] ?? null;
    const shapes = isRow(instance) && Array.isArray(instance["weeks"]) && instance["weeks"].every(isShape) ? (instance["weeks"] as Shape[]) : [];
    const days = Math.floor((Date.parse(today) - Date.parse(startsOn)) / 86_400_000);
    const state = days < 0 ? "ahead" as const : days >= weekCount * 7 ? "finished" as const : "running" as const;
    const currentWeek = state === "running" ? currentBlockWeekIndex(text(block, "started_on")!, weekCount, today) : null;
    const own = planned.filter((row) => text(row, "block_id") === id && row["role"] !== "rest");
    const weeks: ProgramWeekFacts[] = Array.from({ length: weekCount }, (_, week) => {
      const mine = own.filter((row) => count(row, "week_index") === week);
      const shape = shapes[week];
      return {
        week, startsOn: addDaysToYmd(startsOn, week * 7),
        ...(shape ? { shape: { type: shape.type, sets: shape.sets, reps: shape.reps, pctOfTrainingMax: shape.pct } } : {}),
        plannedSessions: mine.length,
        loggedSessions: mine.filter((row) => completed.has(text(row, "completed_session_id"))).length,
        skippedSessions: mine.filter((row) => row["skipped_at"] != null).length,
      };
    });
    const over = weeks.filter((week) => addDaysToYmd(week.startsOn, 7) <= today && week.plannedSessions > 0);
    const loggedOfPlanned = over.length > 0
      ? { logged: over.reduce((sum, week) => sum + week.loggedSessions, 0), planned: over.reduce((sum, week) => sum + week.plannedSessions, 0), weeks: over.length } : null;
    const testWeek = shapes.findIndex((shape, week) => shape.type === "Test" && addDaysToYmd(startsOn, week * 7 + 6) >= today);
    const test: ProgramTest | null = testWeek >= 0 ? {
      week: testWeek, startsOn: addDaysToYmd(startsOn, testWeek * 7), state: testWeek === currentWeek ? "now" : "ahead",
      lifts: testLifts(own.filter((row) => authoredWeekOf(row) === testWeek), maxes, bodyweightKg, progress),
    } : null;
    const family = text(block, "program_family");
    return { ...(family && /^[a-z0-9-]{1,32}$/.test(family) ? { family } : {}), startedOn: startsOn, endsOn, weekCount, state, currentWeek, weeks, loggedOfPlanned, test };
  });
}

/** What the coach is told of `program`, once, for every brief that carries it. */
export const PROGRAM_PROMPT = [
  "program, when present, is each program the athlete is running in the app, as the app holds it. currentWeek is the week (0-based) the date falls in; weeks lists every week with startsOn, shape (the week's type, Build, Deload or Test, and the sets, reps and share of the training max the lifts that follow the week are prescribed at) and the sessions the program planned, loggedSessions and skippedSessions.",
  "loggedSessions are sessions he completed in the app against the program: other training reaches you from the watch and is not in it, so fewer logged than planned says what was logged against the program and not that he rested. loggedOfPlanned is over the weeks that are over.",
  "test, when present, is the program's Test week, now or ahead, with each main lift it prescribes: sets, reps and loadKg as the app shows him the weight (for a bodyweightLift loadKg is what he adds to his body weight, and storedOneRepMaxKg, impliedOneRepMaxKg and bestNearFailureKg include his body weight). impliedOneRepMaxKg is the one-rep max that load for those reps implies by the lowest equation, to be read beside storedOneRepMaxKg and bestNearFailureKg, what his sets taken near failure show. maxSuggestedAfterTest, when present, says the app proposes a new max from a logged test set for him to accept or dismiss; when absent a test set proposes nothing.",
  "You may say where he is in the program, that a test week is now or ahead, and when a test load asks for more than his sets have shown; a test set and the training max are his to take and to change in the app. You never write a week, a weight or a program.",
].join(" ");
