import type { Evidence } from "../../../../coach/src/training";
import { limitSnapshot, type LimitRequest } from "./head-coach-limits";
import { commitmentListFromIntake } from "./intake";
import { sessionLimitsFromIntake, unavailableFromIntake } from "./limits";
import { applyTell, TellError, type Tell } from "./tell";

type Row = Record<string, unknown>;
const isRow = (entry: unknown): entry is Row => entry !== null && typeof entry === "object" && !Array.isArray(entry);
const held = (intake: Row) => commitmentListFromIntake(intake).filter(entry => entry.held);

export function readLimits(intake: Row, athlete: Evidence, version: string) {
  const { asOf, weeklyLimit, allowsDoubles, limits, absences } = athlete;
  const reserved = held(intake).map(({ modality, minutesPerWeek, what }) => ({ modality, minutesPerWeek, what }));
  return limitSnapshot.parse({ version, asOf, weeklyLimit, allowsDoubles, limits, absences, reserved });
}

export function editLimit(intake: Row, change: LimitRequest["change"], today: string): Row {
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
