import { GARMIN_MODALITIES, WATCH_WEEKDAYS, type GarminModality, type WatchRule } from "./garmin-modality";
import { appendMemory, type MemoryEntry, type MemoryLedger } from "./memory";
import { describeFocus, focusFromIntake } from "./focus";
import { avoidFromIntake, describeAbsence, describeLimit, describeWindow, sessionLimitsFromIntake, unavailableFromIntake } from "./limits";
import type { Day, Modality } from "./plan-eval";

type Row = Record<string, unknown>;
const pick = (source: Row, keys: string[]) => Object.fromEntries(keys.filter((key) => source[key] !== undefined).map((key) => [key, source[key]]));
const reported = (item: Row) => item["provenance"] === "reported";

/** Keeps the body region and drops a parenthesised label, which is where diagnoses tend to sit. */
const region = (area: unknown): string => String(area).replace(/\s*\([^)]*\)/g, "").trim();

/** What a run another coach programs is: a quality run (easy, tempo or intervals) or the long run of the week. */
export type RunKind = "quality" | "long";
export type StatedRun = { day: Day; kind: RunKind | null };

/**
 * The days the athlete says their runs are on, and what each is, as `runSchedule.days`: a day name, or `{ day, kind }`. These beat the
 * days the watch history suggests. Only a reported schedule counts.
 */
export function runScheduleFromIntake(intake: Row): StatedRun[] {
  const schedule = (intake["runSchedule"] ?? {}) as Row;
  if (!reported(schedule) || !Array.isArray(schedule["days"])) return [];
  const out: StatedRun[] = [];
  for (const entry of schedule["days"] as unknown[]) {
    const day = typeof entry === "string" ? entry : entry !== null && typeof entry === "object" ? (entry as Row)["day"] : undefined;
    if (!WATCH_WEEKDAYS.includes(day as string) || out.some((run) => run.day === day)) continue;
    const kind = entry !== null && typeof entry === "object" ? (entry as Row)["kind"] : undefined;
    out.push({ day: day as Day, kind: kind === "quality" || kind === "long" ? kind : null });
  }
  return out;
}

/** Who the athlete says programs their runs, by the name they give it, when they say. */
export function runSourceFromIntake(intake: Row): string | undefined {
  const schedule = (intake["runSchedule"] ?? {}) as Row;
  const source = reported(schedule) ? schedule["source"] : undefined;
  return typeof source === "string" && source.trim() !== "" ? source.trim().slice(0, 40) : undefined;
}

export function runDaysFromIntake(intake: Row): Day[] | undefined {
  const days = runScheduleFromIntake(intake).map((run) => run.day);
  return days.length > 0 ? days : undefined;
}

/** The regular commitments the athlete told the coach, each with what it is and whether it stays as it is in every week. */
export type Commitment = { modality: Modality; minutesPerWeek: number; what: string | null; held: boolean };
export function commitmentListFromIntake(intake: Row): Commitment[] {
  const out: Commitment[] = [];
  for (const entry of Array.isArray(intake["commitments"]) ? (intake["commitments"] as Row[]) : []) {
    const minutes = entry["minutesPerWeek"];
    if (!reported(entry) || typeof minutes !== "number" || !(minutes > 0) || !["strength", "run", "hyrox", "swim", "mobility"].includes(entry["modality"] as string)) continue;
    const what = typeof entry["what"] === "string" && entry["what"].trim() !== "" ? entry["what"].trim() : null;
    out.push({ modality: entry["modality"] as Modality, minutesPerWeek: minutes, what, held: entry["held"] === true });
  }
  return out;
}

/**
 * Minutes a week the athlete says are a regular commitment in a modality, as `commitments`: a class they attend, the swims they do.
 * With `held` only the ones that stay as they are in every week, such as a booked class.
 */
export function commitmentsFromIntake(intake: Row, options: { held?: boolean } = {}): Partial<Record<Modality, number>> {
  const out: Partial<Record<Modality, number>> = {};
  for (const entry of commitmentListFromIntake(intake)) {
    if (options.held && !entry.held) continue;
    out[entry.modality] = (out[entry.modality] ?? 0) + entry.minutesPerWeek;
  }
  return out;
}

/**
 * What the athlete has said about a watch sport that does not say what the session was, as `watchClassification`: for example
 * indoor cardio is a gymnastics class on Wednesday evenings and HYROX-style work otherwise. Only reported entries count, and an
 * entry that does not parse is left out rather than guessed at.
 */
export function watchRulesFromIntake(intake: Row): WatchRule[] {
  const entries = Array.isArray(intake["watchClassification"]) ? (intake["watchClassification"] as Row[]) : [];
  const clock = /^([01]\d|2[0-3]):[0-5]\d$/;
  return entries.filter((entry) => reported(entry) && typeof entry["sport"] === "string" && GARMIN_MODALITIES.includes(entry["otherwise"] as GarminModality) && entry["otherwise"] !== "class").map((entry) => ({
    sport: String(entry["sport"]).toLowerCase(),
    otherwise: entry["otherwise"] as GarminModality,
    classes: (Array.isArray(entry["classes"]) ? (entry["classes"] as Row[]) : []).filter((slot) =>
      typeof slot["name"] === "string" && WATCH_WEEKDAYS.includes(slot["weekday"] as string) && clock.test(String(slot["from"])) && clock.test(String(slot["to"]))).map((slot) => ({
      name: String(slot["name"]), weekday: slot["weekday"] as WatchRule["classes"][number]["weekday"], from: String(slot["from"]), to: String(slot["to"]), ...(slot["ignored"] === true ? { ignored: true as const } : {}),
    })),
  }));
}

/** The sentences the application writes of what the athlete reported ("the athlete cannot do …"): they are marked as the athlete's in the ledger so that the coach reads them as such, and are not their words, which a fact is quoted from. */
export const DERIVED_STATEMENT = /^the athlete (can|cannot) /i;

/**
 * Turns an intake record into the athlete's own statements. Only what the athlete reported goes in, and
 * only functional facts about limitations: the imaging finding, the management decision and the
 * clinician's remarks are left out, so nothing downstream can send them.
 */
export function intakeToLedger(intake: Row, today: string): MemoryLedger {
  let ledger: MemoryLedger = [];
  const add = (topic: string, data: unknown) => {
    const entry: MemoryEntry = { id: `intake-${ledger.length + 1}`, kind: "statement", topic, source: "athlete", recordedAt: today, standing: true, data };
    ledger = appendMemory(ledger, entry);
  };
  const athlete = (intake["athlete"] ?? {}) as Row;
  if (reported(athlete)) {
    const birthYear = typeof athlete["birthYear"] === "number" ? athlete["birthYear"] : null;
    const year = Number(today.slice(0, 4));
    // Only an age leaves, never the birth year; without the birthday it is one of two ages, so it is given as both.
    add("athlete", { ...pick(athlete, ["sex", "heightCm", "trainingYears", "trainingBackground"]), ...(birthYear !== null ? { age: `${year - birthYear - 1} to ${year - birthYear}` } : {}) });
  }
  for (const limitation of (intake["limitations"] as Row[] | undefined ?? []).filter(reported)) {
    add("limitation", { ...pick(limitation, ["status", "aggravators", "tolerated", "mustKeep"]), area: region(limitation["area"]) });
  }
  // The athlete's own report of whether anything restricts them now, with its date: it is what confirms the limitations are none.
  const restrictions = (intake["restrictions"] ?? {}) as Row;
  if (reported(restrictions) && typeof restrictions["none"] === "boolean" && typeof restrictions["reportedOn"] === "string") {
    add("limitation_status", { restricted: !restrictions["none"], reportedOn: restrictions["reportedOn"] });
  }
  const goals = (intake["goals"] ?? {}) as Row;
  add("goal", pick(goals, ["main", "alsoWants"]));
  for (const event of (goals["events"] as Row[] | undefined ?? []).filter(reported)) add("race", pick(event, ["name", "date", "target", "kind", "priority", "distanceKm", "expectedHours"]));
  for (const constraint of (goals["constraints"] as Row[] | undefined ?? []).filter(reported)) add("preference", { text: constraint["text"] });
  for (const limit of sessionLimitsFromIntake(intake, today)) add("preference", { text: `the athlete can fit in ${describeLimit(limit)}` });
  for (const absence of unavailableFromIntake(intake, today)) add("preference", { text: `the athlete cannot do ${describeAbsence(absence)}; the training that falls in it is dropped and not made up` });
  for (const avoided of avoidFromIntake(intake, today)) add("preference", { text: `the athlete cannot do ${avoided.label}${describeWindow(avoided)}; none of it is prescribed` });
  for (const focus of focusFromIntake(intake)) add("preference", { text: `${describeFocus(focus)}, as told on ${focus.on}` });

  const swimming = (intake["swimming"] ?? {}) as Row;
  const swim: Row = {};
  for (const [key, value] of Object.entries(swimming)) {
    if (value !== null && typeof value === "object" && !Array.isArray(value) && reported(value as Row)) swim[key] = (value as Row)["value"];
  }
  if (swimming["notes"] !== undefined) swim["notes"] = swimming["notes"];
  add("swim", swim);

  const same = (intake["sameDayTraining"] ?? {}) as Row;
  if (reported(same)) add("schedule", pick(same, ["swimWithHybridWorkout", "allowsTwoADays", "athleteStatement", "reportedOn"]));
  return ledger;
}
