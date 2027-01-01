import { outside, type Evidence, type Journal } from "../../../../coach/src/training";
import { limitSnapshot, needsConfirmation, type LimitRequest } from "./head-coach-limits";
import { commitmentListFromIntake, EXTERNAL_PROGRAM_MINUTES_MAX } from "./intake";
import { sessionLimitsFromIntake, unavailableFromIntake } from "./limits";
import { applyTell, TellError, type Tell } from "./tell";
import { bookingTime, type ProgramBooking } from "./head-coach-program-bookings";

type Row = Record<string, unknown>;
const isRow = (entry: unknown): entry is Row => entry !== null && typeof entry === "object" && !Array.isArray(entry);
const held = (intake: Row) => commitmentListFromIntake(intake).filter(entry => entry.held);

export function readLimits(intake: Row, athlete: Evidence, state: Journal, version: string, workouts?: ProgramBooking[]) {
  const { asOf, weeklyLimit, allowsDoubles, limits, absences } = athlete;
  const reserved = held(intake).map(({ modality, minutesPerWeek, what }) => ({ modality, minutesPerWeek, what }));
  const external = outside(athlete, state).map(({ sport, minutes }) => ({ modality: sport, minutesPerWeek: minutes }));
  return limitSnapshot.parse({ version, asOf, weeklyLimit, allowsDoubles, limits, absences, reserved,
    ...(external.length && { external }), ...(workouts && { workouts }) });
}

export function editLimit(intake: Row, change: LimitRequest["change"], athlete: Evidence, state: Journal, workouts: ProgramBooking[] = []): Row {
  const today = athlete.asOf;
  if (change.action === "bookingTime") {
    if (workouts.filter(workout => workout.key === change.key && workout.date >= today).length !== 1)
      throw new TellError("This workout changed. Reload availability.");
    const saved = intake.headCoachBookingTimes;
    if (saved !== undefined && !Array.isArray(saved)) throw new TellError("Check the saved workout times.");
    const active = new Set(workouts.map(workout => workout.key));
    const times = (saved ?? []).map(time => bookingTime.parse(time)).filter(time =>
      time.key !== change.key && active.has(time.key));
    if (change.value !== null) times.push({ key: change.key, minutes: change.value, provenance: "reported", reportedOn: today });
    return { ...intake, headCoachBookingTimes: times };
  }
  if (change.action === "confirmNone") {
    if (!needsConfirmation(athlete.limitations) || intake.restrictions != null)
      throw new TellError("Review your current limitations before making a change.");
    const { restrictions } = applyTell(intake, { kind: "no-restrictions" }, today);
    return { ...intake, restrictions };
  }
  if (change.action === "external") {
    const { modality, value } = change;
    const program = outside(athlete, state).find(p => p.sport === modality);
    if (!program) throw new TellError("Choose training planned elsewhere.");
    if (value !== null && value > EXTERNAL_PROGRAM_MINUTES_MAX)
      throw new TellError(`Enter between 1 and ${EXTERNAL_PROGRAM_MINUTES_MAX} minutes a week.`);
    if (value === program.minutes) throw new TellError("Change the weekly time before saving.");
    const saved = intake.externalPrograms;
    if (saved !== undefined && !Array.isArray(saved)) throw new TellError("Check the saved training schedule.");
    const programs: unknown[] = [...(saved ?? [])];
    const matches = programs.flatMap((row, index) => isRow(row) && row.modality === modality && row.provenance === "reported"
      ? [{ row, index }] : []);
    if (matches.length > 1) throw new TellError("More than one program is saved for this sport.");
    const existing = matches[0];
    const updated: Row = { ...existing?.row, modality, provenance: "reported", reportedOn: today };
    if (!existing) {
      // Older running schedules own the source and day details. Keep the day lookup there.
      const schedule = intake.runSchedule;
      if (modality !== "run" || !isRow(schedule) || schedule.provenance !== "reported" ||
        typeof schedule.source !== "string" || !schedule.source.trim()) throw new TellError("Check the saved training schedule.");
      updated.source = schedule.source;
    }
    if (value === null) delete updated.minutesPerWeek;
    else updated.minutesPerWeek = value;
    programs[existing?.index ?? programs.length] = updated;
    return { ...intake, externalPrograms: programs };
  }
  if (change.action === "weeklyLimit") {
    if (intake.availability !== undefined && !isRow(intake.availability)) throw new TellError("Check the saved schedule.");
    const result = applyTell(intake, change.value === null ? { kind: "clear-weekly-hours" }
      : { kind: "weekly-hours", hours: change.value / 60 }, today);
    const next = { ...intake };
    if (result.availability === undefined) delete next.availability;
    else next.availability = result.availability;
    return next;
  }
  if (change.action === "allowsDoubles") {
    const previous = intake.sameDayTraining;
    if (previous !== undefined && !isRow(previous)) throw new TellError("Check the saved schedule.");
    const sameDay: Row = { ...previous, provenance: "reported", reportedOn: today };
    // The quote that supported the previous answer must not contradict its replacement.
    if (typeof sameDay.allowsTwoADays === "boolean" && sameDay.allowsTwoADays !== change.value) delete sameDay.athleteStatement;
    if (change.value === null) delete sameDay.allowsTwoADays;
    else sameDay.allowsTwoADays = change.value;
    return { ...intake, sameDayTraining: sameDay };
  }

  // UI indexes address only reported, unexpired rows in the versioned projection.
  const key = { absences: "unavailable", limits: "sessionLimits", reserved: "commitments" }[change.action];
  const saved = intake[key];
  if (saved !== undefined && !Array.isArray(saved)) throw new TellError("Check the saved limits.");
  const rows: unknown[] = [...(saved ?? [])];
  const visible = change.action === "absences" ? unavailableFromIntake : change.action === "limits" ? sessionLimitsFromIntake : held;
  const at = change.index === undefined ? rows.length : rows.flatMap((row, i) =>
    isRow(row) && visible({ [key]: [row] }, today).length ? [i] : [])[change.index];
  if (at === undefined || (change.index === undefined && !change.value)) throw new TellError("Choose a saved limit.");
  const [original] = rows.splice(at, 1);
  if (change.value) {
    const tell: Tell = change.action === "absences" ? { kind: "unavailable", ...change.value }
      : change.action === "limits" ? { kind: "session-limit", ...change.value }
      : { kind: "commitment", ...change.value, what: change.value.what ?? undefined, held: true };
    // applyTell normally replaces overlapping entries. An indexed edit must never replace a second row.
    const reported = rows.filter(row => isRow(row) && row.provenance === "reported");
    const updated = applyTell({ [key]: reported }, tell, today)[key];
    if (!Array.isArray(updated) || updated.length !== reported.length + 1 || !isRow(updated.at(-1)))
      throw new TellError("This overlaps another entry. Edit that entry instead.");
    const extra = isRow(original) ? { ...original } : {};
    for (const field of Object.keys(limitSnapshot.shape[change.action].element.shape)) delete extra[field];
    rows.splice(at, 0, { ...extra, ...updated.at(-1) });
  }
  return { ...intake, [key]: rows };
}
