import { formatSwimDistance, isISODate, isLoadedStationSlug, isRepMaxMovementSlug, isSystemLoadMovementSlug, SWIM_EFFORTS, swimDistanceLabel, swimSectionLengths, swimWorkoutLengths, type SwimWorkout } from "@hta/domain";
import { historyWeeks, maxSource, type Evidence, type RecordedSet } from "../../../../coach/src/training";
import { goalLift, type GoalLift, type Live } from "../../../../coach/src/live";
import { directEngineKeysForSlug } from "../platform/movement-keys";
import { CARDIO_LABEL, MACHINE_LABEL, parseEquipment } from "../settings/equipment-schema";
import { COMMERCIAL_GYM_PRESET, PRESET_LABEL, resolveEquipment, type LegacyProfile } from "../settings/equipment-presets";
import { asTrainingExperience, EXPERIENCE_LABEL } from "../settings/training-experience";
import { needsConfirmation, unknownRestriction } from "./head-coach-limits";
import { addDaysToYmd, mondayOfYmd } from "../dates";
import { performanceSchema } from "../events/schema";
import { swimProfileOfRow } from "../settings/swim-profile";
import { matchesRecording, recordings, resultEvidence, resultsOf, type ActivityResult } from "./activity-result";
import { exercisesOf, loggedCardioOf, watchCardioOf } from "./done-detail";
import { activityIdOf } from "./effort-ask";
import { localDate, profileTimeZone } from "./effort-facts";
import { marksFromExport, statedEffort } from "./effort-ratings";
import { eventBrief, eventName, eventsWithSources, isOngoingGoal, maxWeeklyMinutesFromIntake, relevantFrom } from "./events";
import { describeFocus, focusFromIntake, SPORT, STANCE_LABEL } from "./focus";
import { classifyActivity, isLeftOut } from "./garmin-modality";
import { injuryName, type AffectedSide } from "./injuries";
import {
  commitmentListFromIntake, commitmentsFromIntake, externalProgramsFromIntake, intakeToLedger, notesFromIntake, runScheduleFromIntake,
  swimSessionGoalFromIntake, watchRulesFromIntake,
} from "./intake";
import { describeAbsence, describeLimit, describeWindow, sessionLimitsFromIntake, unavailableFromIntake } from "./limits";
import { fusedSessionsWithSources } from "./load-fusion";
import { recordedIntervals } from "./run-kind";
import { movingSecondsOf, poolLengthM, statedPoolFromIntake } from "./swim-facts";
import { swimPlanWeek } from "./swim-plan";
import { effectivePool, kitWords, levelWords, statedPoolFromProfile, strokesWords } from "./swim-profile-facts";
import { watchSessionIdOf } from "./workout-id";

type Row = Record<string, unknown>;
export type EvidenceTables = Record<string, Row[]>;

export type HeadCoachEvidence = {
  asOf: string;
  goals: Evidence["goals"];
  recentEvents?: Evidence["recentEvents"];
  weeklyLimit: number | null;
  fixedMinutes?: Evidence["fixedMinutes"];
  preferences: string[];
  external: { sport: string; days: string[]; minutes: number | null }[];
  limits: ReturnType<typeof sessionLimitsFromIntake>;
  absences: ReturnType<typeof unavailableFromIntake>;
  allowsDoubles: boolean | null;
  limitations: string[];
  history: Evidence["history"];
  bookings: Evidence["bookings"];
  maxes: Evidence["maxes"];
};

/** The message is a fixed code and never holds any of the athlete's data. */
export class EvidenceError extends Error {}

const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const positive = (value: unknown): number | null => {
  const parsed = typeof value === "string" && value.trim() ? Number(value) : value;
  return typeof parsed === "number" && Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};
const unique = (values: string[]) => [...new Set(values.filter(Boolean))];

/** Free text is the athlete's own; identifiers, addresses and coordinates typed into it do not leave. */
const scrub = (value: string): string => value
  .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+|\bwww\.\S+/gi, "[removed]")
  .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "[removed]")
  .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "[removed]")
  .replace(/-?\d{1,3}\.\d{4,}\s*[,;]\s*-?\d{1,3}\.\d{4,}/g, "[removed]")
  .replace(/\b(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{24,}\b/g, "[removed]")
  .trim();

function eventTargets(row: Row): Pick<Evidence["goals"][number], "eventRecord"> {
  const target = isRow(row.target_performance) ? row.target_performance : {};
  const fields = performanceSchema.shape;
  const cardio = ["run", "bike", "swim", "row", "ski"].includes(text(row.modality));
  const distance = cardio && fields.targetDistanceKm.safeParse(target.targetDistanceKm).data;
  const time = cardio && fields.targetTime.safeParse(target.targetTime).data;
  const pace = cardio && fields.paceSecPerKm.safeParse(target.paceSecPerKm).data;
  const watts = row.modality === "bike" && fields.avgPowerW.safeParse(target.avgPowerW).data;
  const total = row.modality === "strength" && fields.targetTotal.safeParse(target.targetTotal).data;
  const lifts = row.modality === "strength" && isRow(target.lifts) ? target.lifts : {};
  const targetLiftsKg = Object.fromEntries(["squat", "bench", "deadlift"].flatMap(name => {
    const kg = fields.targetTotal.safeParse(lifts[name]).data;
    return kg ? [[name, kg]] : [];
  }));
  const eventRecord: NonNullable<Evidence["goals"][number]["eventRecord"]> = {
    ...((row.priority === "A" || row.priority === "B" || row.priority === "C") && { priority: row.priority }),
    ...(distance && { targetDistanceKm: distance }), ...(time && { targetTime: scrub(time) }),
    ...(pace && { paceSecPerKm: pace }), ...(watts && { avgPowerW: watts }), ...(total && { targetTotalKg: total }),
    ...(Object.keys(targetLiftsKg).length && { targetLiftsKg }),
  };
  return Object.keys(eventRecord).length ? { eventRecord } : {};
}

export type GoalOrigin = "settings" | "note" | (ReturnType<typeof eventsWithSources>[number] & { settings?: true });

function goalsOf(intake: Row, tables: EvidenceTables, asOf: string, results: ActivityResult[]) {
  const sportOf = (kind: string) => (kind === "ride" ? "bike" : kind);
  const key = (date: string, name: string) => `${date}|${name.toLowerCase()}`;
  const events = eventsWithSources(intake);
  const since = addDaysToYmd(mondayOfYmd(asOf), -historyWeeks * 7);
  const recent = new Map<string, NonNullable<Evidence["recentEvents"]>[number]>();
  const words = (value: string) => value.toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const sameTitle = (a: string, b: string) => {
    const left = words(a), right = words(b);
    return left.length > 0 && left.join(" ") === right.join(" ");
  };
  const candidates = new Map<string, { date: string; title: string; sport: string }>();
  for (const row of tables.priority_events!) {
    const date = text(row.event_date).slice(0, 10), title = text(row.name);
    const sport = sportOf(text(row.modality) || "general");
    if (date && title) candidates.set(`${key(date, title)}|${sport}`, { date, title, sport });
  }
  for (const { event } of events) if (!event.goal) {
    const title = eventName(event), sport = sportOf(event.kind), id = `${key(event.date, title)}|${sport}`;
    if (!candidates.has(id)) candidates.set(id, { date: event.date, title, sport });
  }
  const possible = (event: { date: string; title: string; sport: string }, result: ActivityResult) =>
    result.competition && !!result.finish && result.date === event.date && result.modality === event.sport &&
    sameTitle(event.title, result.title);
  const finished = (date: string, title: string, sport: string) => {
    const event = { date, title, sport };
    const matching = results.filter(result => possible(event, result));
    return matching.length === 1 && [...candidates.values()].filter(candidate => possible(candidate, matching[0]!)).length === 1;
  };
  for (const row of tables.priority_events!) {
    const name = text(row.name);
    const date = text(row.event_date).slice(0, 10);
    if (!name || date < since || date > asOf) continue;
    const id = key(date, name);
    const sport = sportOf(text(row.modality) || "general");
    const finish = finished(date, name, sport);
    if (date === asOf && row.completed !== true && !finish) continue;
    if (recent.has(id) && recent.get(id)?.completion !== "unknown") continue;
    recent.set(id, { title: scrub(name), date, sport,
      completion: finish ? "reported finish" : row.completed === true ? "marked complete" : "unknown" });
  }
  for (const { event } of events) {
    const name = eventName(event);
    const id = key(event.date, name);
    if (event.goal || event.date < since || event.date > asOf || recent.has(id)) continue;
    const sport = sportOf(event.kind);
    const finish = finished(event.date, name, sport);
    if (event.date === asOf && !finish) continue;
    recent.set(id, { title: scrub(name), date: event.date, sport, completion: finish ? "reported finish" : "unknown" });
  }
  const planned = events.filter(({ event }) => relevantFrom(event, asOf) &&
    (event.goal || !recent.has(key(event.date, eventName(event)))));
  const origins: GoalOrigin[] = [...planned];
  const goals: HeadCoachEvidence["goals"] = planned.map(({ event, statedPriority }) => {
    const { startsOn, course } = eventBrief(event);
    const ongoing = isOngoingGoal(event);
    return {
      title: scrub([eventName(event), event.target, event.distanceKm !== undefined ? `${event.distanceKm} km` : ""].filter(Boolean).join(" — ")),
      ...(event.distanceKm !== undefined && { distanceKm: event.distanceKm }),
      date: ongoing ? null : event.date, sport: sportOf(event.kind),
      ...(statedPriority && { statedPriority }),
      ...(event.minutesBasis === "stated" && event.minutes && Number.isFinite(event.minutes) && { statedExpectedMinutes: event.minutes }),
      ...(ongoing && { blockThrough: event.date }),
      ...(event.goal && !ongoing && { targetOnly: true as const }),
      ...(startsOn && { startsOn }),
      ...(course && course !== "not known" && { course }),
    };
  });
  for (const row of tables.priority_events!) {
    const name = text(row.name);
    const date = text(row.event_date).slice(0, 10);
    if (!name || row.completed === true || date < asOf || recent.has(key(date, name))) continue;
    const sport = sportOf(text(row.modality) || "general");
    const match = planned.findIndex(({ event }) => key(event.date, eventName(event)) === key(date, name) &&
      (sport === "general" || sport === "other" || event.kind === "general" || sportOf(event.kind) === sport));
    const goal = goals[match];
    if (goal && !goal.eventRecord) {
      Object.assign(goal, eventTargets(row));
      origins[match] = { ...planned[match]!, settings: true };
    } else {
      goals.push({ title: scrub(name), date, sport, ...eventTargets(row) });
      origins.push("settings");
    }
  }
  const freeText = isRow(intake.goals) ? intake.goals : {};
  const said = text(freeText.reportedOn);
  // These stay until the athlete replaces them; the date says how old they are.
  const current = freeText.provenance === "reported" && /^\d{4}-\d\d-\d\d$/.test(said) && said <= asOf;
  for (const value of current ? [freeText.main, ...list(freeText.alsoWants)] : []) {
    if (text(value)) {
      goals.push({ title: scrub(text(value)), date: null, sport: "general", statedOn: said });
      origins.push("note");
    }
  }
  return { origins, goals, ...(recent.size && { recentEvents: [...recent.values()].sort((a, b) => a.date.localeCompare(b.date)) }) };
}

function preferencesOf(intake: Row, profile: Row, asOf: string, includeRunSchedule = true, dated = false): string[] {
  const out: string[] = [];
  out.push(...notesFromIntake(intake).flatMap(note => {
    const on = text(note.reportedOn);
    if (dated && isISODate(on) && on > asOf) return [];
    return [dated ? `${note.text} (stated ${isISODate(on) ? on : "date unknown"})` : note.text];
  }));
  if (text(profile.ai_notes)) out.push(dated ? `${text(profile.ai_notes)} (saved profile, date unknown)` : text(profile.ai_notes));
  out.push(...sessionLimitsFromIntake(intake, asOf).map((limit) => `Session limit: ${describeLimit(limit)}`));
  out.push(...unavailableFromIntake(intake, asOf).map((absence) => `Unavailable: ${describeAbsence(absence)}`));
  out.push(...focusFromIntake(intake).filter((focus) => !focus.until || focus.until >= asOf).map((focus) => describeFocus(focus)));
  for (const commitment of commitmentListFromIntake(intake)) {
    out.push(`Regular ${commitment.modality}: ${commitment.minutesPerWeek} min a week${commitment.what ? `, ${commitment.what}` : ""}${commitment.held ? ", fixed" : ""}`);
  }
  const runs = runScheduleFromIntake(intake);
  if (includeRunSchedule && runs.length) out.push(`Run days: ${runs.map((run) => `${run.day}${run.kind ? ` (${run.kind})` : ""}`).join(", ")}`);
  const sameDay = isRow(intake.sameDayTraining) && intake.sameDayTraining.provenance === "reported" ? intake.sameDayTraining : {};
  if (typeof sameDay.allowsTwoADays === "boolean") out.push(sameDay.allowsTwoADays ? "Two sessions a day are fine" : "No two sessions a day");
  if (text(sameDay.athleteStatement)) out.push(text(sameDay.athleteStatement));
  return unique([...out, ...swimPreferences(intake, profile, asOf)].map(scrub));
}

export function modelPreferences(intake: Row, profile: Row, asOf: string) {
  return preferencesOf(intake, profile, asOf, !externalProgramsFromIntake(intake).some(program => program.modality === "run"), true);
}

function swimPreferences(intake: Row, profile: Row, asOf: string, display = false) {
  const out: string[] = [];
  const swim = swimProfileOfRow(profile);
  const pool = effectivePool([statedPoolFromProfile(swim), statedPoolFromIntake(intake)], asOf);
  if (pool) out.push(`Pool length: ${pool.poolM} m`);
  const swimGoal = swimSessionGoalFromIntake(intake);
  if (swimGoal) out.push(`Target distance for one swim workout: ${swimGoal.metres} m`);
  const swimming = isRow(intake.swimming) ? intake.swimming : {};
  const saved = new Set<string>();
  function include(key: string, on: string, label: string, value: string) {
    const reported = swimming[key];
    const date = isRow(reported) && reported.provenance === "reported" ? text(reported.reportedOn) : "";
    if (!value || on > asOf || (date > on && date <= asOf)) return;
    saved.add(key);
    out.push(`${label}: ${value}${display ? "" : ` (${on})`}`);
  }
  if (swim?.comfortableMetres) include("continuousDistance", swim.comfortableMetres.on, "Comfortable continuous swim", `${swim.comfortableMetres.value} m`);
  if (swim?.experience) include("experience", swim.experience.on, "Swim experience", levelWords(swim.experience.value));
  if (swim?.strokes) include("strokes", swim.strokes.on, "Swim strokes", strokesWords(swim.strokes.value));
  if (swim?.equipment) include("equipment", swim.equipment.on, "Swim equipment", kitWords(swim.equipment.value));
  for (const [key, value] of Object.entries(swimming)) {
    if (key === "pool" || key === "longestSessionGoalMetres" || !isRow(value) || value.provenance !== "reported") continue;
    if (saved.has(key) || text(value.reportedOn) > asOf) continue;
    const said = Array.isArray(value.value) ? value.value.join(", ") : String(value.value ?? "");
    if (!said) continue;
    if (!display) out.push(`Swimming ${key}: ${said}`);
    else {
      const labels: Record<string, string> = { continuousDistance: "Continuous swim", typicalDistance: "Usual workout",
        experience: "Experience", equipment: "Equipment", strokes: "Strokes" };
      if (Object.hasOwn(labels, key)) out.push(`${labels[key]}: ${said.replaceAll("_", " ")}`);
    }
  }
  return unique(out.map(scrub));
}

/** A restriction that cannot be read or confirmed is listed, never dropped. */
function limitationsOf(intake: Row, tables: EvidenceTables, asOf: string, capturedAt: string): string[] {
  const out: string[] = [];
  const names = new Map(tables.movements!.map((row) => [row.id, text(row.display_name) || text(row.slug)]));
  const movementNames = (value: unknown) => list(value).map((id) => names.get(id) || "an unresolved movement").join(", ");
  for (const row of tables.limitations!) {
    if (row.resolved_at != null && Date.parse(text(row.resolved_at)) <= Date.parse(capturedAt)) continue;
    const muscles = list(row.affected_muscles).map(String);
    const name = injuryName({ region: text(row.region) || null, side: (text(row.affected_side) || null) as AffectedSide | null, muscles, kind: text(row.kind) });
    out.push([
      `Active limitation: ${name || "unspecified"} (${text(row.severity) || "severity unknown"})`,
      muscles.length ? `muscles: ${muscles.join(", ")}` : "",
      list(row.affected_movement_ids).length ? `avoid: ${movementNames(row.affected_movement_ids)}` : "",
      list(row.allowed_movement_ids).length ? `still allowed: ${movementNames(row.allowed_movement_ids)}` : "",
      text(row.notes) ? "has a note that is not included; review it" : "",
    ].filter(Boolean).join("; "));
  }

  const ledger = intakeToLedger({ ...intake, limitations: list(intake.limitations).filter(isRow) }, asOf);
  const status = ledger.find((entry) => entry.topic === "limitation_status")?.data as Row | undefined;
  // As the coach reads it: a dated "none" stands until something newer is reported.
  const confirmedNone = status?.restricted === false;
  const restrictions = isRow(intake.restrictions) && intake.restrictions.provenance === "reported" ? intake.restrictions : {};
  if (restrictions.none === false) out.push(`Athlete reported a restriction${status ? ` on ${text(status.reportedOn)}` : ""}`);

  for (const entry of ledger) {
    if (entry.topic !== "limitation" || confirmedNone) continue;
    const data = entry.data as Row;
    out.push([
      `Reported limitation: ${text(data.area) || "area unknown"}`,
      text(data.status) ? `status: ${text(data.status)}` : "",
      list(data.aggravators).length ? `aggravated by: ${list(data.aggravators).join(", ")}` : "",
      list(data.tolerated).length ? `tolerated: ${list(data.tolerated).join(", ")}` : "",
    ].filter(Boolean).join("; "));
  }

  for (const key of ["limitations", "avoid"] as const) {
    const value = intake[key];
    if (value !== undefined && (!Array.isArray(value) || !value.every(isRow))) out.push("A restriction on record is unreadable");
  }
  for (const entry of list(intake.avoid)) {
    if (!isRow(entry) || entry.provenance !== "reported" || (text(entry.until) && text(entry.until) < asOf)) continue;
    const covered = [...list(entry.slugs), ...list(entry.patterns)].map(String);
    out.push(`Cannot do: ${text(entry.label) || "unnamed movement"}${describeWindow(entry)}${covered.length ? ` (${covered.join(", ")})` : ""}`);
  }

  if (!out.length && !confirmedNone) out.push(unknownRestriction);
  return unique(out.map(scrub));
}

const UNREADABLE_KIT = "Check your equipment settings.";

function equipmentDetails(profile: LegacyProfile) {
  if (!profile.equipment) {
    const legacy = resolveEquipment(profile);
    if (legacy.preset !== "custom") return [];
    return [profile.barbell_kg && `Barbell: ${legacy.bars.barbellKg} kg`,
      legacy.bars.trapBarKg && `Trap bar: ${legacy.bars.trapBarKg} kg`,
      legacy.plates.length && `Plates: ${legacy.plates.join(", ")} kg`].filter((s): s is string => !!s);
  }
  let kit;
  try { kit = parseEquipment(profile.equipment); }
  catch { return [UNREADABLE_KIT]; }
  const { bars, plates, dumbbells, kettlebells, machines, cardio, accessories } = kit;
  const rawBars = isRow(profile.equipment) && isRow(profile.equipment.bars) ? profile.equipment.bars : {};
  return [PRESET_LABEL[kit.preset], rawBars.barbellKg != null && bars.barbellKg && `Barbell: ${bars.barbellKg} kg`,
    bars.trapBarKg && `Trap bar: ${bars.trapBarKg} kg`, bars.safetyBarKg && `Safety bar: ${bars.safetyBarKg} kg`,
    plates.length && `Plates: ${plates.join(", ")} kg`, dumbbells && `Dumbbells: ${dumbbells.minKg}–${dumbbells.maxKg} kg`,
    kettlebells.length && `Kettlebells: ${kettlebells.join(", ")} kg`, machines.map(k => MACHINE_LABEL[k]).join(", "),
    cardio.map(k => CARDIO_LABEL[k]).join(", "),
    [accessories.pullUpBar && "Pull-up bar", accessories.dipBelt && "Dip belt", accessories.rings && "Rings",
      accessories.bands && "Bands", accessories.sled && "Sled", accessories.wallBall && "Wall ball",
      accessories.ankleWeights && "Ankle weights", accessories.weightedVest.length && "Weighted vest",
      accessories.sandbag.length && "Sandbag"].filter(Boolean).join(", "),
  ].filter((s): s is string => !!s);
}

export function planningProfile(intake: Row, profile: Row, asOf: string) {
  const background = isRow(intake.athlete) && intake.athlete.provenance === "reported" &&
    isISODate(text(intake.athlete.reportedOn)) && text(intake.athlete.reportedOn) <= asOf
    ? intake.athlete : {};
  const experience = asTrainingExperience(profile.training_experience);
  const years = typeof background.trainingYears === "number" && Number.isInteger(background.trainingYears) &&
    background.trainingYears >= 0 && background.trainingYears <= 80 ? background.trainingYears : null;
  const description = text(background.trainingBackground);
  let equipment = equipmentDetails(profile);
  if (!profile.equipment) {
    const defaultPlates = COMMERCIAL_GYM_PRESET.plates;
    const plates = list(profile.plate_inventory_kg).flatMap(p => isRow(p) && positive(p.weight_kg) ? [positive(p.weight_kg)!] : []);
    equipment = equipment.filter(line =>
      (!line.startsWith("Barbell:") || Number(profile.barbell_kg) !== COMMERCIAL_GYM_PRESET.bars.barbellKg) &&
      (!line.startsWith("Trap bar:") || Number(profile.trap_bar_kg) !== COMMERCIAL_GYM_PRESET.bars.trapBarKg) &&
      (!line.startsWith("Plates:") || plates.length !== defaultPlates.length || !defaultPlates.every(n => plates.includes(n))));
  }
  if (isRow(profile.equipment) && !text(profile.equipment.preset) && equipment[0] === PRESET_LABEL.custom) equipment.shift();
  if (equipment[0] === UNREADABLE_KIT) equipment = [];
  return {
    equipment,
    ...(experience && { experience: EXPERIENCE_LABEL[experience] }),
    ...(years !== null && { trainingYears: years }),
    ...(description && { background: scrub(description) }),
    ...(years !== null || description ? { backgroundReportedOn: text(background.reportedOn) } : {}),
  };
}

/** The profile display is separate from the planner's evidence and approval fingerprint. */
export function profileDetails(intake: Row, profile: Row, athlete: Pick<Evidence, "asOf" | "limitations">): NonNullable<Live["profileDetails"]> {
  const { asOf, limitations } = athlete;
  const background = isRow(intake.athlete) && intake.athlete.provenance === "reported" && text(intake.athlete.reportedOn) <= asOf
    ? intake.athlete : {};
  const unknown = needsConfirmation(limitations);
  const experience = asTrainingExperience(profile.training_experience);
  return {
    equipment: equipmentDetails(profile),
    swimming: swimPreferences(intake, profile, asOf, true),
    background: unique([experience && EXPERIENCE_LABEL[experience], text(profile.ai_notes), text(background.trainingBackground),
      positive(background.trainingYears) ? `${background.trainingYears} years of training` : ""].map(scrub)),
    preferences: unique([...notesFromIntake(intake).map(note => note.text),
      ...focusFromIntake(intake).filter(f => !f.until || f.until >= asOf).map(f =>
        `${STANCE_LABEL[f.stance]} ${SPORT[f.modality]}${f.until ? ` until ${f.until}` : ""}`)].map(scrub)),
    limitationStatus: !limitations.length ? "none" : unknown && intake.restrictions == null ? "unknown" : "active",
    limitations: unknown ? intake.restrictions == null ? [] : ["Check the restriction you reported."] :
      limitations.map(line => line.replace(/^(Active|Reported) limitation: /, "").replace(/^Athlete reported a restriction/, "You reported a restriction")
        .replace("has a note that is not included; review it", "review your note in Limitations")
        .replaceAll("_", " ").replace(/^./, c => c.toUpperCase())),
  };
}

/**
 * Finishing a Head Coach cardio workout copies its one block's time and effort onto the session,
 * and editing the block leaves those copies behind. For such a workout the block is the result.
 */
function loggedSessions(tables: EvidenceTables): Row[] {
  const owned = new Set([...tables.set_logs!.map((row) => row.session_id),
    ...tables.planned_sessions!.map((row) => row.completed_session_id), ...tables.swim_workouts!.map((row) => row.session_id)]);
  const blocks = new Map<unknown, Row[]>();
  for (const log of tables.cardio_logs!) blocks.set(log.session_id, [...blocks.get(log.session_id) ?? [], log]);
  return tables.sessions!.map((row) => {
    const meta = isRow(row.prescription) ? row.prescription.meta : undefined;
    const head = isRow(meta) && isRow(meta.headCoach) && isRow(meta.headCoach.item) ? meta.headCoach.item : undefined;
    const sport = row.headSport ?? head?.sport;
    const lifts = row.headLifts ?? head?.lifts;
    if (!sport || sport === "strength" || (Array.isArray(lifts) && lifts.length) || row.completed_at == null ||
      row.strava_activity_id != null || owned.has(row.id)) return row;
    const [block, ...others] = blocks.get(row.id) ?? [];
    const seconds = positive(block?.duration_sec);
    if (!block || others.length || !seconds || Number(block.block_index) !== 0 ||
      block.strava_activity_id != null || block.external_source != null) return row;
    // A null effort was cleared. A capture without the field says nothing about it.
    return { ...row, duration_min: Math.max(1, Math.round(seconds / 60)), session_rpe: block.rpe === undefined ? row.session_rpe : block.rpe };
  });
}

/** The export the coach's readers take, without the watch activities the athlete put in Trash. */
export function recordOf(profile: Row, tables: EvidenceTables, capturedAt: string): Row {
  const movements = new Map(tables.movements!.map((row) => [row.id, row]));
  const withMovement = (row: Row) => {
    const movement = movements.get(row.movement_id);
    return movement ? { ...row, movement: { slug: movement.slug, display_name: movement.display_name } } : row;
  };
  const trashed = new Set(tables.sessions!.filter((row) => row.deleted_at != null).map((row) => row.id));
  return {
    exported_at: capturedAt, profile,
    sessions: loggedSessions(tables), planned_sessions: tables.planned_sessions, coach_memory: tables.coach_memory,
    set_logs: tables.set_logs!.map(withMovement), cardio_logs: tables.cardio_logs!.map(withMovement),
    training_maxes: tables.training_maxes!.map(withMovement), limitations: tables.limitations, priority_events: tables.priority_events,
    garmin_activities: tables.garmin_activities!.filter((row) => !trashed.has(watchSessionIdOf(Number(row.garmin_activity_id)))),
    swim_plans: tables.swim_plans, swim_workouts: tables.swim_workouts,
  };
}

function watchConditions(activity: Row, sport: string) {
  if (!["run", "bike", "swim", "row", "walk"].includes(sport)) return;
  const summary = isRow(activity.summary) ? activity.summary : {};
  const recordedSeconds = positive(activity.duration_s);
  const movingSeconds = recordedSeconds && movingSecondsOf(summary, recordedSeconds);
  const openWater = sport === "swim" && /open/i.test(text(activity.sport));
  const pool = sport === "swim" && !openWater ? poolLengthM(summary) : null;
  const watts = sport === "bike" ? positive(summary.avgPower) ?? positive(summary.averagePower) : null;
  const gain = summary.elevationGain;
  const intervals = recordedSeconds && (sport === "run" || sport === "bike") &&
    recordedIntervals(summary.laps, recordedSeconds, positive(activity.distance_m));
  const watch = {
    ...(intervals && { intervals }),
    ...(movingSeconds && recordedSeconds && { recordedSeconds, movingSeconds }),
    ...(openWater && { openWater: true as const }),
    ...(pool && { poolLengthM: pool }),
    ...(watts && { averageWatts: watts }),
    ...(["run", "bike", "walk"].includes(sport) && typeof gain === "number" && Number.isFinite(gain) && gain >= 0 && { ascentM: gain }),
  };
  return Object.keys(watch).length ? watch : undefined;
}

function settingOf(activity: Row) {
  const type = text(activity.sport);
  if (/indoor|virtual|treadmill/.test(type)) return "indoor" as const;
  if (/^(trail_running|mountain_biking|gravel_cycling)$/.test(type)) return "off-road" as const;
}

function watchStrengthOf(activity: Row) {
  const summary = isRow(activity.summary) ? activity.summary : {};
  const counts = Object.fromEntries((["activeSets", "totalSets", "totalReps"] as const).flatMap(key => {
    const value = positive(summary[key]);
    return value && Number.isInteger(value) ? [[key, value]] : [];
  }));
  return Object.keys(counts).length ? counts : undefined;
}

/** Quick HYROX records one cardio block, not the individual stations. A format alone is not a result. */
function mixedSessions(tables: EvidenceTables) {
  const mixed = new Set<unknown>();
  const formats = new Map(tables.sessions!.map(row => {
    const meta = isRow(row.prescription) ? row.prescription.meta : undefined;
    return [row.id, row.quickFormat ?? (isRow(meta) ? meta.hyroxQuickFormat : undefined)];
  }));
  for (const block of tables.cardio_logs!) {
    if (!block.session_id || !positive(block.duration_sec)) continue;
    const format = formats.get(block.session_id);
    if ((format === "circuit" && block.modality === "other_cardio") || (format === "compromised" && block.modality === "run"))
      mixed.add(block.session_id);
  }
  return mixed;
}

/** A correction can change the sport itself. Recheck the recording before applying that rule. */
function currentReports(intake: Row, raw: Row, asOf: string) {
  const results = resultsOf(intake).filter(r => r.date <= asOf && (!r.reportedOn || r.reportedOn <= asOf));
  if (!results.length) return [];
  const from = results.reduce((date, r) => r.date < date ? r.date : date, asOf);
  const activities = recordings(raw, watchRulesFromIntake(intake), from);
  return results.filter(r => matchesRecording(r, activities));
}

function historyOf(intake: Row & { activityResults: ActivityResult[] }, raw: Row, tables: EvidenceTables, asOf: string,
  reference?: (key: string) => string) {
  const exerciseNames = new Map(tables.movements!.map((row) => [text(row.slug), text(row.display_name)]));
  const rules = watchRulesFromIntake(intake);
  const marks = marksFromExport(raw);
  const timeZone = profileTimeZone(raw);
  const mixed = mixedSessions(tables);
  // Completion (0148) can derive duration from the first and last set and RPE from rated sets.
  // Warm-ups count. A later manual edit has no provenance flag, so neither derivation is certain.
  const setCounts = new Map<unknown, number>();
  const ratedSets = new Set<unknown>();
  for (const row of tables.set_logs!) {
    if (row.skipped === true) continue;
    setCounts.set(row.session_id, (setCounts.get(row.session_id) ?? 0) + 1);
    if (row.rpe != null && positive(row.weight_kg) && positive(row.reps)) ratedSets.add(row.session_id);
  }
  const out: HeadCoachEvidence["history"] = [];
  const reportedCompetitions: { date: string; sport: string; title: string; finishSeconds: number; basis: "stated" }[] = [];
  const lifts = new Map<RecordedSet, GoalLift>();
  const reports = new Map(intake.activityResults.map(r => [r.activityId, r]));
  for (const source of fusedSessionsWithSources(raw, rules, { timed: true })) {
    const { day, activity, session } = source;
    if (day > asOf || (activity && isLeftOut(text(activity.sport), text(activity.started_at), rules, timeZone))) continue;
    const modality = !session || !mixed.has(session.id) ? source.modality : activity
      ? classifyActivity(text(activity.sport), text(activity.started_at), rules, timeZone, activity.garmin_activity_id, "hyrox")
      : "hyrox";
    // A lift the watch filed under another sport still has its logged sets.
    // Equal doses can be compressed together even when only one is a main set.
    const kinds = new Map<string, unknown[]>();
    const exercises = typeof session?.id === "string" ? exercisesOf(raw, session.id, true, (slug, kind) => {
      kinds.set(slug, [...kinds.get(slug) ?? [], kind]);
    }) : [];
    const skippedMain = new Map<string, number>();
    for (const row of session ? tables.set_logs! : []) {
      if (row.session_id !== session!.id || row.skipped !== true || row.set_kind !== "main") continue;
      const movement = tables.movements!.find((m) => m.id === row.movement_id);
      const name = movement && scrub(text(movement.display_name) || text(movement.slug));
      if (name) skippedMain.set(name, (skippedMain.get(name) ?? 0) + 1);
    }
    const sets = exercises.flatMap(exercise => {
      const keys = directEngineKeysForSlug(exercise.slug);
      const lift = goalLift.options.find(key => keys.includes(key));
      const done = kinds.get(exercise.slug)!;
      let index = 0;
      return exercise.sets.flatMap(({ n, reps, kg, seconds, metres, rpe }) => Array.from({ length: n ?? 1 }, () => {
        const kind = done[index++];
        const set = {
          exercise: scrub(exerciseNames.get(exercise.slug) || exercise.slug),
          ...(reps !== undefined && { reps }), ...(kg !== undefined && { kg }), ...(seconds !== undefined && { seconds }),
          ...(metres !== undefined && { metres }), ...(rpe !== undefined && { rpe }),
          ...(kind === "accessory" && { accessory: true as const }),
        };
        if (kind === "main" && lift && reps && kg && !seconds && !metres) lifts.set(set, lift);
        return set;
      }));
    });
    // Cardio inside a strength or mixed session (a row of 200 m or of 1000 m) is part of it, not more training.
    const logged = (modality === "strength" || modality === "hyrox") && session
      ? tables.cardio_logs!.filter(block => block.session_id === session.id)
        .sort((a, b) => Number(a.block_index) - Number(b.block_index)) : [];
    const blocks = logged.flatMap(block => {
      const km = positive(block.distance_km);
      const duration = positive(block.duration_sec);
      // One second marks a station done without a time.
      const seconds = duration && duration > 1 ? Math.round(duration) : undefined;
      const movement = tables.movements!.find((m) => m.id === block.movement_id);
      // Without a distance, the first block may only be the whole session's time.
      if (!km && (!seconds || (Number(block.block_index) === 0 && (!movement || logged.length === 1)))) return [];
      // A loaded station's block is already the metres of its sets.
      if (movement && sets.length && isLoadedStationSlug(text(movement.slug)) &&
        tables.set_logs!.some(row => row.session_id === session!.id && row.movement_id === movement.id)) return [];
      return [{ name: scrub((movement && text(movement.display_name)) || text(block.modality) || "cardio"),
        ...(km && { metres: Math.round(km * 1000) }), ...(seconds && { seconds }) }];
    });
    const distance = ["run", "bike", "swim", "row", "walk"].includes(modality)
      ? (activity ? watchCardioOf(activity) : loggedCardioOf(tables.cardio_logs!.filter((row) => row.session_id === session?.id)))?.distanceM
      : undefined;
    const minutes = Math.round(source.minutes);
    const watch = activity && watchConditions(activity, modality);
    // The same lifting as any logged sets, which may be only part of it: never a sum of the two.
    const watchStrength = activity && modality === "strength" ? watchStrengthOf(activity) : undefined;
    const setting = activity && settingOf(activity);
    const rating = statedEffort(source, marks);
    const effort = rating?.source === "session" && session && ratedSets.has(session.id)
      ? { unverifiedLogRpe: rating.rpe } : rating ? { effort: rating.rpe } : {};
    const refs = reference ? [
      ...(activity?.garmin_activity_id ? [reference(`watch:${activity.garmin_activity_id}`)] : []),
      ...(session?.id ? [reference(`log:${session.id}`)] : []),
    ] : [];
    const start = text(activity?.started_at) || text(session?.performed_at);
    const report = activity && reports.get(activityIdOf(activity) ?? "");
    const result = report && resultEvidence(report);
    if (result?.competition && result.finishSeconds !== undefined) reportedCompetitions.push({
      date: day, sport: modality, title: scrub(result.title), finishSeconds: result.finishSeconds, basis: "stated",
    });
    out.push({
      date: day, sport: modality, minutes: minutes > 0 ? minutes : null,
      ...(result && { reportedResult: {
        competition: result.competition,
        ...(result.finishSeconds !== undefined && { finishSeconds: result.finishSeconds }),
        splits: result.splits.map(({ label, seconds }) => ({ label: scrub(label), seconds })),
      } }),
      ...(!activity && session && positive(session.duration_min) && (setCounts.get(session.id) ?? 0) >= 2 && { mayBeSetSpan: true as const }),
      ...(watch && { watch }),
      ...(watchStrength && { watchStrength }),
      ...(setting && { setting }),
      ...(refs.length && { refs, time: new Date(start).toLocaleTimeString("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" }) }),
      ...(distance ? { metres: distance } : {}), ...effort, ...(sets.length ? { sets } : {}),
      ...(skippedMain.size && { skippedMain: [...skippedMain].map(([exercise, count]) => ({ exercise, sets: count })) }),
      ...(blocks.length && { blocks }),
      ...(source.possibly && { maybeRecorded: {
        time: new Date(text(source.possibly.started_at)).toLocaleTimeString("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" }),
        ...(reference && source.possibly.garmin_activity_id ? { ref: reference(`watch:${source.possibly.garmin_activity_id}`) } : {}),
      } }),
    });
  }
  const history = out.sort((a, b) => a.date.localeCompare(b.date));
  const liftTargets: Live["liftTargets"] = history.flatMap((row, workout) => row.sets?.flatMap((entry, set) => {
    const lift = lifts.get(entry);
    return lift ? [{ workout, set, lift }] : [];
  }) ?? []);
  return { history, liftTargets, reportedCompetitions: reportedCompetitions.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12) };
}

function plannedMainOf(workout: SwimWorkout) {
  const main = workout.sections.filter(section => section.kind === "main");
  if (swimWorkoutLengths(workout) !== workout.totalLengths ||
    main.some(section => section.items.some(item => !SWIM_EFFORTS.includes(item.effort)))) return [];
  return SWIM_EFFORTS.flatMap(effort => {
    const lengths = main.reduce((sum, section) => sum + swimSectionLengths({
      ...section, items: section.items.filter(item => item.effort === effort),
    }), 0);
    const distance = swimDistanceLabel(lengths, workout.snapshot.course);
    return lengths > 0 && distance.ok ? [{ effort, distance: distance.value }] : [];
  });
}

/** Only the signed-in view links to the source. Never copy the earlier plan's title or sets. */
function bookingsOf(intake: Row, raw: Row, tables: EvidenceTables, asOf: string, live: boolean): HeadCoachEvidence["bookings"] {
  const active = new Map(tables.swim_plans!.filter((plan) => plan.status === "active").map((plan) => [plan.id, text(plan.ends_on)]));
  return tables.swim_workouts!.filter((row) => {
    const date = text(row.scheduled_date);
    if (!active.has(row.plan_id) || date < asOf || date > active.get(row.plan_id)!) return false;
    return row.status === "scheduled" || (row.status === "started" && tables.sessions!.some(s =>
      s.id === row.session_id && s.deleted_at == null && s.completed_at == null));
  }).map((row) => {
    const date = text(row.scheduled_date);
    // One row at a time, so the estimate is this booking's; a workout the reader cannot read has none.
    const swim = swimPlanWeek({ ...raw, swim_workouts: [row] }, mondayOfYmd(date), asOf, intake)?.sessions[0];
    const workout = swim && (row.definition as { issued: SwimWorkout }).issued;
    const plannedMain = workout ? plannedMainOf(workout) : [];
    return {
      date, sport: "swim",
      ...(plannedMain.length && { plannedMain }),
      ...(live && workout && { id: text(row.id) }),
      title: workout ? `Pool swim · ${formatSwimDistance(workout.totalLengths, workout.snapshot.course)}` : "Pool swim",
      minutes: swim?.minutes ?? null,
    };
  }).sort((a, b) => a.date.localeCompare(b.date));
}

/** The evidence of one athlete's records, from a capture or a live read. `tables.profiles` holds their one profile. */
export function projectEvidence(capturedAt: string, intake: Row, tables: EvidenceTables, reference?: (key: string) => string): HeadCoachEvidence {
  return projectWithOrigins(capturedAt, intake, tables, reference).athlete;
}

/** Keep the editor's source references out of evidence, including the model brief and live snapshot. */
export function projectWithOrigins(capturedAt: string, intake: Row, tables: EvidenceTables, reference?: (key: string) => string) {
  const profile = tables.profiles![0]!;
  const timeZone = profileTimeZone({ profile });
  const asOf = localDate(capturedAt, timeZone);
  const availability = isRow(intake.availability) && intake.availability.provenance === "reported";
  const sameDay = isRow(intake.sameDayTraining) && intake.sameDayTraining.provenance === "reported" ? intake.sameDayTraining : {};
  const movements = new Map(tables.movements!.map((row) => [row.id, text(row.display_name) || text(row.slug)]));
  // A bar weight can only be worked out for an external-load compound lift with a weight max.
  const loadable = new Set(tables.movements!.filter((row) => row.is_compound === true &&
    !isRepMaxMovementSlug(text(row.slug)) && !isSystemLoadMovementSlug(text(row.slug))).map((row) => row.id));
  const raw = recordOf(profile, tables, capturedAt);
  const current = { ...intake, activityResults: currentReports(intake, raw, asOf) };
  const fixedMinutes = commitmentsFromIntake(intake, { held: true });
  const { origins, ...goals } = goalsOf(intake, tables, asOf, current.activityResults);
  const { history, liftTargets, reportedCompetitions } = historyOf(current, raw, tables, asOf, reference);
  const athlete: HeadCoachEvidence = {
    asOf,
    ...goals,
    ...(Object.keys(fixedMinutes).length && { fixedMinutes }),
    weeklyLimit: availability ? maxWeeklyMinutesFromIntake(intake) ?? null : null,
    external: externalProgramsFromIntake(intake).map(p => ({ sport: p.modality, days: p.days ?? [], minutes: p.minutesPerWeek ?? null })),
    limits: sessionLimitsFromIntake(intake, asOf),
    absences: unavailableFromIntake(intake, asOf),
    allowsDoubles: typeof sameDay.allowsTwoADays === "boolean" ? sameDay.allowsTwoADays : null,
    preferences: preferencesOf(intake, profile, asOf),
    limitations: limitationsOf(intake, tables, asOf, capturedAt),
    history,
    bookings: bookingsOf(current, raw, tables, asOf, !!reference),
    maxes: tables.training_maxes!.flatMap((row) => {
      const kg = positive(row.one_rm_kg);
      const source = maxSource.safeParse(row.source);
      const updated = text(row.updated_at);
      return kg === null ? [] : [{
        exercise: scrub(movements.get(row.movement_id)!), kg,
        ...(source.success && { source: source.data }),
        ...(Date.parse(updated) <= Date.parse(capturedAt) && { updatedOn: localDate(updated, timeZone) }),
        ...(loadable.has(row.movement_id) && kg <= 1000 && { loadable: true as const }),
      }];
    }).sort((a, b) => a.exercise.localeCompare(b.exercise)),
  };
  return { athlete, origins, liftTargets, reportedCompetitions };
}
