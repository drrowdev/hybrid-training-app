import { isDeepStrictEqual } from "node:util";
import { eventIdOf, intakeEventId, isOngoingGoal, kindOf, triathlonOf } from "./events";
import { goalFields, type GoalFields, type GoalRequest, type GoalRow } from "./head-coach-goals";
import type { GoalOrigin, HeadCoachEvidence } from "./head-coach-projection";
import { newEventId, TellError, triathlonFields } from "./tell";

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => value !== null && typeof value === "object" && !Array.isArray(value);
const storedFields = goalFields.strip();
const courseKeys = ["triDistance", "swimM", "bikeKm", "runKm"] as const;

function validate(fields: GoalFields, today: string, previous?: GoalFields) {
  const { date, from, type, priority, kind, triDistance, swimM, bikeKm, runKm, expectedHours } = fields;
  if (date < today && (date !== previous?.date || type !== "block")) throw new TellError("Choose today or a later date.");
  if (from && (type === "event" || from >= date || (from !== previous?.from && from < today)))
    throw new TellError("Choose a start date before the end date, today or later.");
  if (type !== "event" && priority === "C") throw new TellError("Choose A or B, or leave priority blank.");
  if (expectedHours !== undefined && (!Number.isSafeInteger(Math.round(expectedHours * 60)) || Math.round(expectedHours * 60) < 1))
    throw new TellError("Enter a duration of at least one minute.");
  if (kind === "triathlon") {
    if (fields.distanceKm !== undefined) throw new TellError("Use the course distances for a triathlon.");
    if (triDistance) triathlonFields({ distance: triDistance, swimM, bikeKm, runKm }, "");
    else if (previous?.kind !== "triathlon" || courseKeys.some(key => fields[key] !== previous[key]))
      throw new TellError("Choose a triathlon distance.");
  } else if (courseKeys.some(key => fields[key] !== undefined)) throw new TellError("Course distances are for triathlons.");
}

/** Use the same source objects that produced the brief. Never split a display title to identify a row. */
export function goalEditor(intake: Row, settings: Row[], athlete: Pick<HeadCoachEvidence, "asOf" | "goals">, origins: GoalOrigin[]) {
  const goals = intake.goals === undefined ? {} : intake.goals;
  const entries: unknown[] = isRow(goals) && Array.isArray(goals.events) ? goals.events : [];
  const events = entries.filter(isRow);
  const byId = Map.groupBy(events, intakeEventId);
  const byDate = Map.groupBy(events, entry => entry.date);
  const settingsDates = new Set(settings.map(row => row.event_date));
  const occupied = (date: string) => byDate.has(date) || settingsDates.has(date);
  const editable = new Map<string, { entry: Row; fields: GoalFields }>();
  const rows = athlete.goals.map((goal, i): GoalRow => {
    const origin = origins[i]!;
    if (typeof origin === "string") return { goal, source: origin };
    const { event, entry } = origin;
    if (origin.settings) return { goal, source: "both" };
    const id = eventIdOf(event);
    const type = isOngoingGoal(event) ? "block" : event.goal ? "target" : "event";
    const stated = Object.fromEntries(Object.entries(entry).filter(([, value]) => value !== null));
    const fields = storedFields.safeParse({ ...stated, type, name: entry.name ?? "", kind: entry.kind ?? event.kind });
    if (!fields.success || settingsDates.has(event.date) || byId.get(id)?.length !== 1 || byDate.get(event.date)?.length !== 1 ||
        (entry.id != null && typeof entry.id !== "string") || (entry.horizon === true && !event.goal))
      return { goal, source: "ambiguous" };
    editable.set(id, { entry, fields: fields.data });
    return { goal, source: "coach", id, fields: fields.data };
  });

  function apply(change: GoalRequest["change"]) {
    if (!isRow(goals) || (goals.events !== undefined && !Array.isArray(goals.events)))
      throw new TellError("The saved goals couldn’t be read.");
    const today = athlete.asOf;
    const next = [...entries];
    if (change.action === "create") {
      const { type, ...fields } = change.fields;
      validate(change.fields, today);
      if (occupied(fields.date)) throw new TellError("There’s already a goal or event on that date.");
      const id = newEventId(events, today, fields.name, fields.date);
      next.push({ ...fields, id, provenance: "reported", reportedOn: today,
        ...(type !== "event" && { goal: true }), ...(type === "block" && { horizon: true }) });
    } else {
      const held = editable.get(change.id);
      if (!held) throw new TellError("This goal can’t be changed here.");
      const { entry, fields } = held;
      const index = entries.indexOf(entry);
      if (index < 0) throw new TellError("The saved goal couldn’t be found.");
      if (change.action === "remove") next.splice(index, 1);
      else {
        const changed = goalFields.parse(Object.fromEntries(
          Object.entries({ ...fields, ...change.patch }).filter(([, value]) => value !== null)));
        if (isDeepStrictEqual(changed, fields)) throw new TellError("Change a goal detail before saving.");
        validate(changed, today, fields);
        if (changed.date !== fields.date && occupied(changed.date)) throw new TellError("There’s already a goal or event on that date.");
        const updated: Row = { ...entry, id: change.id };
        for (const [key, value] of Object.entries(change.patch)) {
          if (key === "type") continue;
          if (value === null) delete updated[key];
          else updated[key] = value;
        }
        if (changed.type !== fields.type) {
          if (changed.type === "event") delete updated.goal;
          else updated.goal = true;
          if (changed.type === "block") updated.horizon = true;
          else delete updated.horizon;
        }
        // A legacy name may be the only record of the sport or course. Don't silently reinterpret it on rename.
        if (kindOf(updated) !== changed.kind) throw new TellError("Choose the sport for this goal.");
        if (changed.kind === "triathlon" && !changed.triDistance &&
            triathlonOf(updated, changed.name)?.distance !== triathlonOf(entry, fields.name)?.distance)
          throw new TellError("Choose the triathlon distance.");
        next[index] = updated;
      }
    }
    return { ...intake, goals: { ...goals, events: next } };
  }
  return { rows, apply };
}
