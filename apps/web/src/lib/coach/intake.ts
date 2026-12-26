import { isISODate } from "@hta/domain";
import { GARMIN_MODALITIES, WATCH_WEEKDAYS, type GarminModality, type WatchRule } from "./garmin-modality";
import { appendMemory, type MemoryEntry, type MemoryLedger } from "./memory";
import { describeFocus, focusFromIntake, SPORT } from "./focus";
import { avoidedAfter, avoidFromIntake, describeAbsence, describeLimit, describeWindow, sessionLimitsFromIntake, unavailableFromIntake } from "./limits";
import { DAYS, type Day, type Modality } from "./plan-eval";
import { MODALITIES } from "./progression-eval";
import { resultEvidence, resultsOf } from "./activity-result";
import { eventsFromIntake, isOngoingGoal, ongoingGoalBrief } from "./events";

type Row = Record<string, unknown>;
const pick = (source: Row, keys: string[]) => Object.fromEntries(keys.filter((key) => source[key] !== undefined).map((key) => [key, source[key]]));
const reported = (item: Row) => item["provenance"] === "reported";
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
export const noteKey = (text: string): string => text.trim().replace(/\s+/g, " ").toLowerCase();

/** A stated target for the total distance of one swim workout, distinct from how far the athlete swims without stopping. */
export function swimSessionGoalFromIntake(intake: Row): { metres: number; from?: string; reportedOn?: string } | null {
  const swimming = isRow(intake["swimming"]) ? intake["swimming"] : {};
  const goal = swimming["longestSessionGoalMetres"];
  if (!isRow(goal) || !reported(goal) || !Number.isInteger(goal["value"]) || (goal["value"] as number) < 25 || (goal["value"] as number) > 50_000) return null;
  return {
    metres: goal["value"] as number,
    ...(typeof goal["from"] === "string" ? { from: goal["from"] } : {}),
    ...(typeof goal["reportedOn"] === "string" ? { reportedOn: goal["reportedOn"] } : {}),
  };
}

export function notesFromIntake(intake: Row): (Row & { text: string })[] {
  const goals = intake["goals"];
  const notes = isRow(goals) ? goals["constraints"] : undefined;
  return Array.isArray(notes) ? notes.filter((note): note is Row & { text: string } => isRow(note) && reported(note) && typeof note["text"] === "string") : [];
}
export const EXTERNAL_PROGRAM_SOURCE_MAX = 40;
export const EXTERNAL_PROGRAM_MINUTES_MAX = 3000;

/** Keeps the body region and drops a parenthesised label, which is where diagnoses tend to sit. */
const region = (area: unknown): string => String(area).replace(/\s*\([^)]*\)/g, "").trim();

/** What a run another coach programs is: a quality run (easy, tempo or intervals) or the long run of the week. */
export type RunKind = "quality" | "long";
export type StatedRun = { day: Day; kind: RunKind | null };
export type ExternalProgram = { modality: Modality; source?: string; days?: Day[]; minutesPerWeek?: number };

/** The reported run days, kept for existing run-schedule tells. */
function statedRunSchedule(intake: Row): StatedRun[] {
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

/** Reported training programs the athlete has assigned outside the Coach. */
function ownExternalPrograms(intake: Row): ExternalProgram[] {
  const entries = Array.isArray(intake["externalPrograms"]) ? (intake["externalPrograms"] as Row[]) : [];
  const byModality = new Map<Modality, ExternalProgram>();
  for (const entry of entries) {
    if (!reported(entry) || !MODALITIES.includes(entry["modality"] as Modality)) continue;
    const modality = entry["modality"] as Modality;
    const source = typeof entry["source"] === "string" && entry["source"].trim() !== ""
      ? entry["source"].trim().slice(0, EXTERNAL_PROGRAM_SOURCE_MAX)
      : undefined;
    const days = Array.isArray(entry["days"])
      ? DAYS.filter((day) => (entry["days"] as unknown[]).includes(day))
      : undefined;
    const minutes = entry["minutesPerWeek"];
    const minutesPerWeek = typeof minutes === "number" && Number.isInteger(minutes) && minutes > 0 && minutes <= EXTERNAL_PROGRAM_MINUTES_MAX
      ? minutes
      : undefined;
    byModality.set(modality, {
      modality,
      ...(source ? { source } : {}),
      ...(days && days.length > 0 ? { days } : {}),
      ...(minutesPerWeek !== undefined ? { minutesPerWeek } : {}),
    });
  }
  return MODALITIES.flatMap((modality) => {
    const program = byModality.get(modality);
    if (!program) return [];
    if (modality !== "run" || program.days) return [program];
    const days = statedRunSchedule(intake).map((run) => run.day);
    return [days.length > 0 ? { ...program, days } : program];
  });
}

/**
 * The days the athlete says their runs are on, and what each is, as `runSchedule.days`: a day name, or `{ day, kind }`. These beat the
 * days the watch history suggests. Only a reported schedule counts.
 */
export function runScheduleFromIntake(intake: Row): StatedRun[] {
  const external = ownExternalPrograms(intake).find((program) => program.modality === "run");
  if (external?.days) {
    const stated = statedRunSchedule(intake);
    return external.days.map((day) => ({ day, kind: stated.find((run) => run.day === day)?.kind ?? null }));
  }
  return statedRunSchedule(intake);
}

/** Every modality the athlete says is programmed outside the Coach, including the legacy running preference. */
export function externalProgramsFromIntake(intake: Row): ExternalProgram[] {
  const programs = ownExternalPrograms(intake);
  if (programs.some((program) => program.modality === "run")) return programs;
  const schedule = (intake["runSchedule"] ?? {}) as Row;
  const source = reported(schedule) ? schedule["source"] : undefined;
  if (typeof source !== "string" || source.trim() === "") return programs;
  const days = statedRunSchedule(intake).map((run) => run.day);
  return MODALITIES.flatMap((modality) => modality === "run"
    ? [{ modality, source: source.trim().slice(0, EXTERNAL_PROGRAM_SOURCE_MAX), ...(days.length > 0 ? { days } : {}) }]
    : programs.filter((program) => program.modality === modality));
}

export function isExternallyProgrammed(intake: Row, modality: Modality): boolean {
  return externalProgramsFromIntake(intake).some((program) => program.modality === modality);
}

/** Who the athlete says programs their runs, by the name they give it, when they say. */
export function runSourceFromIntake(intake: Row): string | undefined {
  return externalProgramsFromIntake(intake).find((program) => program.modality === "run")?.source;
}

export function runDaysFromIntake(intake: Row): Day[] | undefined {
  const days = runScheduleFromIntake(intake).map((run) => run.day);
  return days.length > 0 ? days : undefined;
}

/** A saved owner selection supersedes older conversation, including messages on the same day. */
export function coachRunChoice(intake: Row, today: string) {
  if (isExternallyProgrammed(intake, "run")) return undefined;
  const schedule = intake.runSchedule;
  const on = isRow(schedule) && reported(schedule) ? schedule.reportedOn : undefined;
  return { plannedBy: "Coach" as const, preferredDays: runScheduleFromIntake(intake),
    ...(typeof on === "string" && isISODate(on) && on <= today && { reportedOn: on }) };
}

/** The regular commitments the athlete told the coach, each with what it is and whether it stays as it is in every week. */
export type Commitment = { modality: Modality; minutesPerWeek: number; what: string | null; held: boolean };
export function commitmentListFromIntake(intake: Row): Commitment[] {
  const out: Commitment[] = [];
  for (const entry of Array.isArray(intake["commitments"]) ? (intake["commitments"] as Row[]) : []) {
    const minutes = entry["minutesPerWeek"];
    if (!reported(entry) || typeof minutes !== "number" || !(minutes > 0) || !MODALITIES.includes(entry["modality"] as Modality)) continue;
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
  const rules: WatchRule[] = entries.filter((entry) => reported(entry) && typeof entry["sport"] === "string" && GARMIN_MODALITIES.includes(entry["otherwise"] as GarminModality) && entry["otherwise"] !== "class").map((entry) => ({
    sport: String(entry["sport"]).toLowerCase(),
    otherwise: entry["otherwise"] as GarminModality,
    classes: (Array.isArray(entry["classes"]) ? (entry["classes"] as Row[]) : []).filter((slot) =>
      typeof slot["name"] === "string" && WATCH_WEEKDAYS.includes(slot["weekday"] as string) && clock.test(String(slot["from"])) && clock.test(String(slot["to"]))).map((slot) => ({
      name: String(slot["name"]), weekday: slot["weekday"] as WatchRule["classes"][number]["weekday"], from: String(slot["from"]), to: String(slot["to"]), ...(slot["ignored"] === true ? { ignored: true as const } : {}),
    })),
  }));
  for (const result of resultsOf(intake)) rules.push({ activityId: result.activityId, competition: result.competition, sport: result.originalSport, classes: [], otherwise: result.modality });
  return rules;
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
  // A fact is recorded on the day the athlete said it when the record has that day, and not on the day it is read: an old report of pain is not one made today.
  const said = (row: Row | undefined): string | undefined => {
    const on = row?.["reportedOn"];
    return typeof on === "string" && isISODate(on) && on <= today ? on : undefined;
  };
  const add = (topic: string, data: unknown, on?: string) => {
    const entry: MemoryEntry = { id: `intake-${ledger.length + 1}`, kind: "statement", topic, source: "athlete", recordedAt: on ?? today, standing: true, data };
    ledger = appendMemory(ledger, entry);
  };
  const athlete = (intake["athlete"] ?? {}) as Row;
  if (reported(athlete)) {
    const birthYear = typeof athlete["birthYear"] === "number" ? athlete["birthYear"] : null;
    const year = Number(today.slice(0, 4));
    // Only an age leaves, never the birth year; without the birthday it is one of two ages, so it is given as both.
    add("athlete", { ...pick(athlete, ["sex", "heightCm", "trainingYears", "trainingBackground"]), ...(birthYear !== null ? { age: `${year - birthYear - 1} to ${year - birthYear}` } : {}) }, said(athlete));
  }
  // Legacy mustKeep described a programme. Neither the limitation's date nor its provenance establishes an exercise order.
  const limitations = (intake["limitations"] as Row[] | undefined ?? []).filter(reported);
  for (const limitation of limitations) {
    const reportedOn = said(limitation);
    add("limitation", { ...pick(limitation, ["status", "aggravators", "tolerated"]), area: region(limitation["area"]), reportedOn: reportedOn ?? null }, reportedOn);
  }
  // The athlete's own report of whether anything restricts them now, with its date: it is what confirms the limitations are none. It stops confirming once they say they cannot do something that still holds, which they said after it.
  const restrictions = (intake["restrictions"] ?? {}) as Row;
  const statusOn = said(restrictions);
  if (reported(restrictions) && typeof restrictions["none"] === "boolean" && statusOn
    && !(restrictions["none"] && (avoidedAfter(intake, today, statusOn) || limitations.some((row) => (said(row) ?? "") > statusOn)))) {
    add("limitation_status", { restricted: !restrictions["none"], reportedOn: statusOn }, statusOn);
  }
  const goals = (intake["goals"] ?? {}) as Row;
  add("goal", pick(goals, ["main", "alsoWants"]));
  const ongoing = new Map(eventsFromIntake(intake).filter(isOngoingGoal).map((event) => [event.date, ongoingGoalBrief(event)]));
  for (const event of (goals["events"] as Row[] | undefined ?? []).filter(reported)) {
    const goal = event.goal === true;
    const data = goal && typeof event.date === "string" ? ongoing.get(event.date) : undefined;
    add(goal ? "goal" : "race", data ?? pick(event, ["name", "date", "target", "kind", "priority", "distanceKm", "expectedHours", "goal", "from"]), said(event));
  }
  for (const result of resultsOf(intake)) add("activity_result", resultEvidence(result), result.date);
  for (const note of notesFromIntake(intake)) {
    const reportedOn = said(note);
    add("preference", { text: note.text, reportedOn: reportedOn ?? null }, reportedOn);
  }
  for (const limit of sessionLimitsFromIntake(intake, today)) add("preference", { text: `the athlete can fit in ${describeLimit(limit)}` });
  const rowsOf = (key: string): Row[] => (Array.isArray(intake[key]) ? (intake[key] as unknown[]).filter((entry): entry is Row => typeof entry === "object" && entry !== null && !Array.isArray(entry)) : []);
  const absenceDays = new Map(rowsOf("unavailable").map((row) => [`${row["modality"] ?? ""}|${row["from"]}|${row["until"]}`, said(row)]));
  for (const absence of unavailableFromIntake(intake, today)) add("preference", { text: `the athlete cannot do ${describeAbsence(absence)}; the training that falls in it is dropped and not made up` }, absenceDays.get(`${absence.modality ?? ""}|${absence.from}|${absence.until}`));
  const avoidDays = new Map(rowsOf("avoid").map((row) => [row["label"], said(row)]));
  for (const avoided of avoidFromIntake(intake, today)) add("preference", { text: `the athlete cannot do ${avoided.label}${describeWindow(avoided)}; none of it is prescribed` }, avoidDays.get(avoided.label));
  for (const focus of focusFromIntake(intake)) add("preference", { text: `${describeFocus(focus)}, as told on ${focus.on}` }, said({ reportedOn: focus.on }));
  const running = coachRunChoice(intake, today);
  if (running?.reportedOn) add("program_ownership", { modality: SPORT.run, ...running }, running.reportedOn);
  for (const program of externalProgramsFromIntake(intake)) {
    add("program_ownership", {
      modality: SPORT[program.modality],
      ...(program.source ? { source: program.source } : {}),
      ...(program.days ? { days: program.days } : {}),
      ...(program.minutesPerWeek !== undefined ? { minutesPerWeek: program.minutesPerWeek } : {}),
    });
  }

  const swimming = (intake["swimming"] ?? {}) as Row;
  const swim: Row = {};
  for (const [key, value] of Object.entries(swimming)) {
    if (value !== null && typeof value === "object" && !Array.isArray(value) && reported(value as Row)) swim[key] = (value as Row)["value"];
  }
  const swimGoal = swimSessionGoalFromIntake(intake);
  if (swimGoal) swim["longestSessionGoal"] = {
    totalMetres: swimGoal.metres, basis: "stated",
    meaning: "target for the total distance of one complete swim workout; not continuous distance and not a ceiling",
    ...(swimGoal.from ? { from: swimGoal.from } : {}),
  };
  if (swimming["notes"] !== undefined) swim["notes"] = swimming["notes"];
  add("swim", swim);

  const same = (intake["sameDayTraining"] ?? {}) as Row;
  if (reported(same)) add("schedule", pick(same, ["swimWithHybridWorkout", "allowsTwoADays", "athleteStatement", "reportedOn"]), said(same));
  return ledger;
}
