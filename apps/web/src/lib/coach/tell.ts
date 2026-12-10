import { kindOf, TRI_DISTANCES, TRI_RANGE, triDistanceFromName, type EventKind, type EventPriority, type TriDistance } from "./events";
import { parsePoolLengthInput } from "@hta/domain";
import { focusFromIntake, SPORT, sportLabel, STANCES, type Stance } from "./focus";
import { injuryKind, injuryName, injuryProblem, isInjuryTell, SEVERITIES, type ActiveInjury, type InjuryTells } from "./injuries";
import { DAYS, type Day, type Modality } from "./plan-eval";
import { MODALITIES } from "./progression-eval";
import type { Skeleton } from "./progression-skeleton";
import type { CatalogMovement } from "./session-parts";
import { POOL_METRES, YARD_POOL_M } from "./swim-facts";
import { COMFORTABLE_METRES_MAX, sameSwimProfile, SWIM_EXPERIENCE, SWIM_KIT, SWIM_STROKES, withSwimFacts, type SwimExperienceFact, type SwimFactsChange, type SwimKitFact, type SwimProfile, type SwimStrokeFact } from "../settings/swim-profile";
import { TOLD_RUN_DAYS_AHEAD, TOLD_RUN_DAYS_BACK, TOLD_RUN_KEEP_DAYS, TOLD_RUN_TEXT_MAX, TOLD_RUNS_MAX, toldRunsOf, type ToldRun } from "./told-runs";

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);

/** A triathlon as the athlete told it: the distance it is raced over and, when they gave them, the lengths of its three segments, which stand over the standard ones of the distance. A custom course has all three. */
export type TriathlonTell = { distance: TriDistance; swimM?: number; bikeKm?: number; runKm?: number };

/** Something the athlete tells the coach that changes what it plans for. */
export type Tell =
  | { kind: "add-event"; name: string; date: string; eventKind?: EventKind; priority?: EventPriority; distanceKm?: number; expectedHours?: number; target?: string; triathlon?: TriathlonTell; /** No race: a day they want to be ready by, which the plan builds towards and ends on. */ goal?: true }
  | { kind: "remove-event"; date: string }
  | { kind: "weekly-hours"; hours: number }
  /** They have no limit on the time they can train in a week, or want the one they gave taken away. */
  | { kind: "clear-weekly-hours" }
  /** The level of what the coach says an event asks that the athlete wants to be built towards: the least, what is recommended, or none. */
  | { kind: "build-to"; date: string; level: "minimum" | "recommended" | "none" }
  /** A movement or kind of work the athlete cannot or will not do, named by catalog slug parts and movement patterns, until a date if they gave one. */
  | { kind: "avoid"; label: string; slugs?: string[]; patterns?: string[]; from?: string; until?: string }
  | { kind: "clear-avoid"; label: string }
  /** The longest a session of a kind can be, on the days named or on every day. */
  | { kind: "session-limit"; modality: Modality; maxMinutes: number; days?: Day[] }
  | { kind: "clear-limit"; modality: Modality; days?: Day[] }
  /** Dates on which a kind of training, or any, cannot be done. What falls in them is not made up. */
  | { kind: "unavailable"; modality?: Modality; from: string; until: string }
  | { kind: "clear-unavailable"; modality?: Modality; from: string; until: string }
  /** What they want of a sport across the season: to build it, keep it where it is, or put it down, until a day when they gave one (only for keeping it or putting it down). */
  | { kind: "focus"; modality: Modality; stance: Stance; until?: string }
  /** They no longer want to say what they want of a sport: the coach decides. */
  | { kind: "clear-focus"; modality: Modality }
  /** The runs someone else, or an app, sets for them on days to come, in their words, each on its day. Shown on the week, never planned from. */
  | { kind: "runs"; runs: ToldRun[] }
  /** The pool they swim in, in metres, from the day they gave, or from the day they said it. */
  | { kind: "pool"; lengthM: number; from?: string }
  /** How they swim: the strokes they know, the kit they have, how they call their level and how far they swim without stopping. Kept with them in their profile, each with the words it rests on when it was read from what they said. */
  | SwimFactsTell
  /** An injury they have, one that is better or worse, or one that has healed: kept on their injuries list in the app. */
  | InjuryTells
  | { kind: "note"; text: string };

export type SwimFactsTell = {
  kind: "swim-facts"; strokes?: SwimStrokeFact[]; equipment?: SwimKitFact[]; experience?: SwimExperienceFact; comfortableMetres?: number;
  /** What they said they no longer have or do. The strokes and the equipment the change holds are then what is left of what they held. */
  without?: { strokes?: SwimStrokeFact[]; equipment?: SwimKitFact[] };
  from?: Partial<Record<SwimFactKey | "without", string>>;
};
export type SwimFactKey = "strokes" | "equipment" | "experience" | "comfortableMetres";
export const SWIM_FACT_KEYS: readonly SwimFactKey[] = ["strokes", "equipment", "experience", "comfortableMetres"];

/** A tell that moves nothing the season is worked out from: where they swim, how they swim, and what is on their injuries list. It is taken in any week. */
export const isRecordTell = (tell: Tell): boolean => tell.kind === "pool" || tell.kind === "swim-facts" || isInjuryTell(tell);

/** The changes a form on the Season page makes: each is one a person can state exactly, so none is read by the model. */
export const FORM_KINDS: readonly Tell["kind"][] = ["pool", "swim-facts", "weekly-hours", "clear-weekly-hours", "add-event", "remove-event", "build-to", "unavailable", "clear-unavailable"];
/** The most changes one form sends. */
export const MAX_FORM_CHANGES = 4;

/** What a tell says, in plain words, for the athlete to check before it is kept. */
export function describeTell(tell: Tell): string {
  const days = (list?: readonly Day[]) => (list && list.length > 0 && list.length < 7 ? ` on ${list.join(", ")}` : "");
  switch (tell.kind) {
    case "add-event": return `${tell.goal ? "goal" : "event"}: ${tell.name} on ${tell.date}${tell.eventKind ? `, ${tell.eventKind}` : ""}${tell.priority ? `, priority ${tell.priority}` : ""}${tell.triathlon ? `, ${tell.triathlon.distance}${tell.triathlon.swimM ? `, ${tell.triathlon.swimM} m swim` : ""}${tell.triathlon.bikeKm ? `, ${tell.triathlon.bikeKm} km ride` : ""}${tell.triathlon.runKm ? `, ${tell.triathlon.runKm} km run` : ""}` : ""}${tell.distanceKm ? `, ${tell.distanceKm} km` : ""}${tell.expectedHours ? `, ${tell.expectedHours} h` : ""}`;
    case "remove-event": return `no event on ${tell.date}`;
    case "weekly-hours": return `at most ${tell.hours} hours a week`;
    case "clear-weekly-hours": return "no limit on the hours a week";
    case "build-to": return tell.level === "none" ? `no level chosen to build towards for the event on ${tell.date}` : `build towards ${tell.level === "minimum" ? "the least" : "what is recommended"} for the event on ${tell.date}`;
    case "session-limit": return `a ${tell.modality} session is at most ${tell.maxMinutes} minutes${days(tell.days)}`;
    case "unavailable": return `cannot do ${tell.modality ?? "any training"} from ${tell.from} until ${tell.until}`;
    case "clear-unavailable": return `can do ${tell.modality ?? "any training"} again from ${tell.from} until ${tell.until}`;
    case "clear-limit": return `no limit on ${tell.modality} sessions${days(tell.days)}`;
    case "avoid": return `cannot do ${tell.label}${tell.from ? ` from ${tell.from}` : ""}${tell.until ? ` until ${tell.until}` : ""} (${[...(tell.slugs ?? []), ...(tell.patterns ?? [])].join(", ")})`;
    case "clear-avoid": return `can do ${tell.label} again`;
    case "focus": return `wants to ${tell.stance === "maintain" ? "keep" : tell.stance} ${SPORT[tell.modality]}${tell.stance === "maintain" ? " where it is" : ""}${tell.until ? ` until ${tell.until}` : ""}`;
    case "clear-focus": return `no stance on ${SPORT[tell.modality]}: the coach decides`;
    case "runs": return `runs set for them: ${tell.runs.map((run) => `${run.date} ${run.text}`).join("; ")}`;
    case "pool": return `swims in a ${tell.lengthM} m pool${tell.from ? ` from ${tell.from}` : ""}`;
    case "swim-facts": return `swimming: ${[tell.strokes ? `strokes ${tell.strokes.join(", ")}` : null, tell.equipment ? `equipment ${tell.equipment.length > 0 ? tell.equipment.join(", ") : "none"}` : null, tell.without ? `no longer ${[...(tell.without.strokes ?? []), ...(tell.without.equipment ?? [])].join(", ")}` : null, tell.experience ? `level ${tell.experience}` : null, tell.comfortableMetres !== undefined ? `${tell.comfortableMetres} m without stopping` : null].filter(Boolean).join("; ")}`;
    case "injury": return `injury: ${injuryName({ region: tell.region, side: tell.side ?? null, kind: injuryKind(tell.region, tell.what) })}, ${tell.severity}`;
    case "injury-change": return `injury ${tell.area ?? tell.id} is ${tell.severity}`;
    case "injury-resolved": return `injury ${tell.area ?? tell.id} has healed`;
    case "note": return `note: ${tell.text}`;
  }
}

/** A tell the coach cannot take, with what to say to the athlete. */
export class TellError extends Error {}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** A day on the calendar: the pattern alone lets 2027-13-01 through, and a date that is not one cannot be worked from. */
export const isCalendarDay = (value: string): boolean => {
  if (!DATE.test(value)) return false;
  const at = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(at) && new Date(at).toISOString().slice(0, 10) === value;
};
export const WEEKLY_HOURS_RANGE = { min: 3, max: 40 } as const;
export const EVENT_NAME_MAX = 80;
const EVENT_KINDS: readonly EventKind[] = ["general", "hyrox", "ride", "triathlon"];
const PRIORITIES: readonly EventPriority[] = ["A", "B", "C"];
const BUILD_LEVELS: readonly string[] = ["minimum", "recommended", "none"];

export const SESSION_MINUTES_RANGE = { min: 10, max: 720 } as const;
/** The longest a single absence is taken to be: beyond it the athlete's plan or events are what has changed. */
export const MAX_ABSENCE_DAYS = 180;
/** The longest a stance is held to an end date: a convention with no source. After it the sport is the coach's to decide again, and a longer wish is said again when it nears. */
export const MAX_STANCE_DAYS = 366;
/** A stop of all training longer than this is the four weeks the plan reads a week against, and changes where it starts from: what the athlete can do now is what to say. */
export const MAX_TOTAL_STOP_DAYS = 28;
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const MODALITY_LIST: readonly Modality[] = ["strength", "run", "hyrox", "swim", "mobility", "bike"];

const positive = (value: number | undefined, what: string): number | undefined => {
  if (value === undefined) return undefined;
  if (!Number.isFinite(value) || value <= 0) throw new TellError(`${what} must be more than zero.`);
  return value;
};

/** The fields of an event's entry that say which triathlon it is, held to what a course can be. A distance the athlete or the name gives is needed; a custom course needs all three lengths; a length given stands over the standard one. */
export function triathlonFields(tri: TriathlonTell | undefined, name: string): Row {
  const distance = tri?.distance ?? triDistanceFromName(name);
  if (!distance) throw new TellError("Say which triathlon distance it is: super sprint, sprint, Olympic, half or full, or the swim, ride and run lengths.");
  if (!TRI_DISTANCES.includes(distance)) throw new TellError(`A triathlon distance is one of ${TRI_DISTANCES.join(", ")}.`);
  const within = (value: number | undefined, key: keyof typeof TRI_RANGE, what: string, unit: string): number | undefined => {
    if (value === undefined) return undefined;
    const { min, max } = TRI_RANGE[key];
    if (!Number.isFinite(value) || value < min || value > max) throw new TellError(`The ${what} is between ${min} and ${max} ${unit}.`);
    return value;
  };
  const swimM = within(tri?.swimM, "swimM", "swim", "m");
  const bikeKm = within(tri?.bikeKm, "bikeKm", "ride", "km");
  const runKm = within(tri?.runKm, "runKm", "run", "km");
  if (distance === "custom" && (swimM === undefined || bikeKm === undefined || runKm === undefined)) throw new TellError("A custom triathlon needs the swim, ride and run lengths.");
  return { triDistance: distance, ...(swimM !== undefined ? { swimM } : {}), ...(bikeKm !== undefined ? { bikeKm } : {}), ...(runKm !== undefined ? { runKm } : {}) };
}

/** What a tell is checked against that the coach's own record does not hold: the injuries on the athlete's list in the app, and what they have kept of how they swim (where the database has a place for it). */
export type TellWorld = { injuries: readonly ActiveInjury[]; swim?: { available: boolean; profile: SwimProfile | null } };

/** The change of the profile that a tell of how they swim makes, with what is wrong with it said in words for the athlete. */
export function swimFactsChangeOfTell(tell: SwimFactsTell): SwimFactsChange {
  const change: SwimFactsChange = {};
  if (tell.strokes !== undefined) {
    if (!Array.isArray(tell.strokes) || tell.strokes.length === 0 || tell.strokes.some((stroke) => !SWIM_STROKES.includes(stroke))) throw new TellError(`Strokes are from ${SWIM_STROKES.join(", ")}, and at least one.`);
    change.strokes = tell.strokes;
  }
  if (tell.equipment !== undefined) {
    if (!Array.isArray(tell.equipment) || tell.equipment.some((item) => !SWIM_KIT.includes(item))) throw new TellError(`Equipment is from ${SWIM_KIT.join(", ")}, or none.`);
    change.equipment = tell.equipment;
  }
  if (tell.experience !== undefined) {
    if (!SWIM_EXPERIENCE.includes(tell.experience)) throw new TellError(`A level is one of ${SWIM_EXPERIENCE.join(", ")}.`);
    change.experience = tell.experience;
  }
  if (tell.comfortableMetres !== undefined) {
    if (!Number.isInteger(tell.comfortableMetres) || tell.comfortableMetres < 1 || tell.comfortableMetres > COMFORTABLE_METRES_MAX) throw new TellError("How far you swim without stopping is a whole number of metres.");
    change.comfortableMetres = tell.comfortableMetres;
  }
  if (Object.keys(change).length === 0) throw new TellError("Say which swimming detail changes.");
  return change;
}

/**
 * What the athlete's record says once they have told the coach this. A new thing is reported, dated, and replaces what it contradicts: an event
 * on the same date, the hours a week, a session limit for the same kind and days. Pure: the intake given is not changed. With the movement catalog, what the athlete
 * cannot do is checked against it: a movement that matches nothing is refused, not recorded as something that would never apply.
 */
export function applyTell(intake: Row, tell: Tell, today: string, catalog?: readonly Pick<CatalogMovement, "slug" | "pattern">[], world?: TellWorld): Row {
  const next = structuredClone(intake) as Row;
  const goals: Row = isRow(next["goals"]) ? next["goals"] : {};
  next["goals"] = goals;
  const events: Row[] = (Array.isArray(goals["events"]) ? goals["events"] : []).filter(isRow);
  const stamp = { provenance: "reported", reportedOn: today };

  if (tell.kind === "add-event") {
    const name = tell.name.trim();
    if (name === "") throw new TellError("The event needs a name.");
    if (name.length > EVENT_NAME_MAX) throw new TellError(`The event's name is at most ${EVENT_NAME_MAX} characters.`);
    if (!isCalendarDay(tell.date)) throw new TellError("The event needs a date, as YYYY-MM-DD.");
    if (tell.date < today) throw new TellError(`${tell.date} has passed.`);
    if (tell.eventKind !== undefined && !EVENT_KINDS.includes(tell.eventKind)) throw new TellError(`An event is one of ${EVENT_KINDS.join(", ")}.`);
    if (tell.triathlon !== undefined && tell.eventKind !== undefined && tell.eventKind !== "triathlon") throw new TellError("A triathlon distance goes with a triathlon.");
    if (tell.priority !== undefined && !PRIORITIES.includes(tell.priority)) throw new TellError(`A priority is one of ${PRIORITIES.join(", ")}.`);
    if (tell.goal === true && tell.priority === "C") throw new TellError("A goal is what the plan ends on, so it is A or B.");
    const distanceKm = positive(tell.distanceKm, "The distance");
    const expectedHours = positive(tell.expectedHours, "The time");
    const eventKind = tell.eventKind ?? (tell.triathlon ? "triathlon" : undefined);
    const entry: Row = {
      name, date: tell.date,
      ...(eventKind ? { kind: eventKind } : {}), ...(tell.priority ? { priority: tell.priority } : {}), ...(tell.goal === true ? { goal: true } : {}),
      ...(kindOf({ ...(eventKind ? { kind: eventKind } : {}), name }) === "triathlon" ? triathlonFields(tell.triathlon, name) : {}),
      ...(distanceKm ? { distanceKm } : {}), ...(expectedHours ? { expectedHours } : {}), ...(tell.target?.trim() ? { target: tell.target.trim() } : {}),
      ...stamp,
    };
    goals["events"] = [...events.filter((event) => event["date"] !== tell.date), entry].sort((a, b) => String(a["date"]).localeCompare(String(b["date"])));
  } else if (tell.kind === "remove-event") {
    if (!events.some((event) => event["date"] === tell.date)) throw new TellError(`There is no event on ${tell.date}.`);
    goals["events"] = events.filter((event) => event["date"] !== tell.date);
  } else if (tell.kind === "build-to") {
    if (!events.some((event) => event["date"] === tell.date)) throw new TellError(`There is no event on ${tell.date}.`);
    if (!BUILD_LEVELS.includes(tell.level)) throw new TellError(`A level is one of ${BUILD_LEVELS.join(", ")}.`);
    goals["events"] = events.map((event) => {
      if (event["date"] !== tell.date) return event;
      const rest = Object.fromEntries(Object.entries(event).filter(([key]) => key !== "buildTo" && key !== "buildToOn"));
      return tell.level === "none" ? rest : { ...rest, buildTo: tell.level, buildToOn: today };
    });
  } else if (tell.kind === "weekly-hours") {
    if (!Number.isFinite(tell.hours) || tell.hours < WEEKLY_HOURS_RANGE.min || tell.hours > WEEKLY_HOURS_RANGE.max) throw new TellError(`Hours a week are between ${WEEKLY_HOURS_RANGE.min} and ${WEEKLY_HOURS_RANGE.max}.`);
    next["availability"] = { ...(isRow(next["availability"]) ? next["availability"] : {}), maxWeeklyMinutes: Math.round(tell.hours * 60), ...stamp };
  } else if (tell.kind === "clear-weekly-hours") {
    const availability = isRow(next["availability"]) ? next["availability"] : {};
    if (availability["maxWeeklyMinutes"] === undefined) throw new TellError("There is no weekly time limit to remove.");
    const rest = Object.fromEntries(Object.entries(availability).filter(([key]) => key !== "maxWeeklyMinutes" && key !== "provenance" && key !== "reportedOn"));
    if (Object.keys(rest).length === 0) delete next["availability"];
    else next["availability"] = rest;
  } else if (tell.kind === "avoid") {
    const label = tell.label.trim();
    if (label === "") throw new TellError("Say what you cannot do.");
    const slugs = [...new Set((tell.slugs ?? []).map((slug) => slug.trim().toLowerCase()).filter(Boolean))];
    const patterns = [...new Set((tell.patterns ?? []).map((pattern) => pattern.trim().toLowerCase()).filter(Boolean))];
    if (slugs.length + patterns.length === 0) throw new TellError(`${label} does not name a movement the coach can avoid.`);
    if (tell.until !== undefined && (!isCalendarDay(tell.until) || tell.until < today)) throw new TellError("The date it lasts until must be a day to come, as YYYY-MM-DD.");
    if (tell.from !== undefined && (!isCalendarDay(tell.from) || (tell.until !== undefined && tell.from > tell.until))) throw new TellError("The date it starts from must be a day, as YYYY-MM-DD, and not after the day it ends.");
    if (catalog) {
      const lost = [...slugs.filter((slug) => !catalog.some((entry) => entry.slug.includes(slug))), ...patterns.filter((pattern) => !catalog.some((entry) => entry.pattern === pattern))];
      if (lost.length > 0) throw new TellError(`Nothing in the movement catalog matches ${lost.join(", ")}.`);
    }
    const entry: Row = { label, ...(slugs.length > 0 ? { slugs } : {}), ...(patterns.length > 0 ? { patterns } : {}), ...(tell.from ? { from: tell.from } : {}), ...(tell.until ? { until: tell.until } : {}), ...stamp };
    next["avoid"] = [...(Array.isArray(next["avoid"]) ? next["avoid"] : []).filter((existing) => !isRow(existing) || String(existing["label"]).toLowerCase() !== label.toLowerCase()), entry];
  } else if (tell.kind === "clear-avoid") {
    const before = Array.isArray(next["avoid"]) ? next["avoid"] : [];
    const kept = before.filter((existing) => !isRow(existing) || String(existing["label"]).toLowerCase() !== tell.label.trim().toLowerCase());
    if (kept.length === before.length) throw new TellError(`${tell.label} is not something you have said you cannot do.`);
    next["avoid"] = kept;
  } else if (tell.kind === "unavailable" || tell.kind === "clear-unavailable") {
    if (tell.modality !== undefined && !MODALITY_LIST.includes(tell.modality)) throw new TellError(`A kind of training is one of ${MODALITY_LIST.join(", ")}.`);
    if (!isCalendarDay(tell.from) || !isCalendarDay(tell.until)) throw new TellError("The dates are given as YYYY-MM-DD.");
    if (tell.from > tell.until) throw new TellError("The first day is after the last.");
    const held = Array.isArray(next["unavailable"]) ? next["unavailable"] : [];
    const overlaps = (entry: unknown) => isRow(entry) && entry["modality"] === tell.modality && String(entry["from"]) <= tell.until && String(entry["until"]) >= tell.from;
    if (tell.kind === "clear-unavailable") {
      if (!held.some(overlaps)) throw new TellError("There is nothing you said you cannot do in those dates.");
      next["unavailable"] = held.filter((entry) => !overlaps(entry));
    } else {
      if (tell.until < today) throw new TellError(`${tell.until} has passed.`);
      if (addDays(tell.from, MAX_ABSENCE_DAYS) < tell.until) throw new TellError(`An absence is at most ${MAX_ABSENCE_DAYS} days.`);
      if (tell.modality === undefined && addDays(tell.from, MAX_TOTAL_STOP_DAYS) < tell.until) throw new TellError(`A stop of all training is at most ${MAX_TOTAL_STOP_DAYS} days. For longer, say what you can do.`);
      next["unavailable"] = [...held.filter((entry) => !overlaps(entry)), { ...(tell.modality !== undefined ? { modality: tell.modality } : {}), from: tell.from, until: tell.until, ...stamp }];
    }
  } else if (tell.kind === "session-limit" || tell.kind === "clear-limit") {
    if (!MODALITY_LIST.includes(tell.modality)) throw new TellError(`A session is one of ${MODALITY_LIST.join(", ")}.`);
    const days = tell.days === undefined ? [] : DAYS.filter((day) => tell.days!.includes(day));
    if (tell.days !== undefined && days.length === 0) throw new TellError(`A day is one of ${DAYS.join(", ")}.`);
    const sameDays = (existing: Row) => JSON.stringify(Array.isArray(existing["days"]) ? DAYS.filter((day) => (existing["days"] as unknown[]).includes(day)) : []) === JSON.stringify(days.length === 7 ? [] : days);
    const before = Array.isArray(next["sessionLimits"]) ? next["sessionLimits"] : [];
    const kept = before.filter((existing) => !isRow(existing) || existing["modality"] !== tell.modality || !sameDays(existing));
    if (tell.kind === "clear-limit") {
      if (kept.length === before.length) throw new TellError(`There is no ${tell.modality} limit${days.length > 0 ? ` for ${days.join(", ")}` : ""} to remove.`);
      next["sessionLimits"] = kept;
    } else {
      if (!Number.isFinite(tell.maxMinutes) || tell.maxMinutes < SESSION_MINUTES_RANGE.min || tell.maxMinutes > SESSION_MINUTES_RANGE.max) throw new TellError(`A session limit is between ${SESSION_MINUTES_RANGE.min} and ${SESSION_MINUTES_RANGE.max} minutes.`);
      next["sessionLimits"] = [...kept, { modality: tell.modality, maxMinutes: Math.round(tell.maxMinutes), ...(days.length > 0 && days.length < 7 ? { days } : {}), ...stamp }];
    }
  } else if (tell.kind === "pool") {
    const metres = tell.lengthM;
    if (!Number.isFinite(metres) || metres < POOL_METRES.min || metres > POOL_METRES.max) throw new TellError(`A pool is from ${POOL_METRES.min} to ${POOL_METRES.max} metres long.`);
    if (Math.abs(metres - YARD_POOL_M) < 0.15) throw new TellError("The coach can't write swims for a yard pool yet.");
    if (Math.round(metres * 10) / 10 !== metres || !parsePoolLengthInput(String(metres), "m").ok) throw new TellError("A pool's length is given to one decimal at most, such as 33.3 m.");
    if (tell.from !== undefined && !isCalendarDay(tell.from)) throw new TellError("The day you start swimming in it is given as YYYY-MM-DD.");
    next["swimming"] = { ...(isRow(next["swimming"]) ? next["swimming"] : {}), pool: { value: `${metres} m`, lengthM: metres, ...(tell.from ? { from: tell.from } : {}), ...stamp } };
  } else if (tell.kind === "swim-facts") {
    // How they swim is kept in their profile, not in what they told the coach: here it is held to what the profile takes, and what the coach holds does not change.
    if (!world?.swim?.available) throw new TellError("Swimming details can't be saved yet.");
    const change = swimFactsChangeOfTell(tell);
    if (sameSwimProfile(world.swim.profile, withSwimFacts(world.swim.profile, change, today))) throw new TellError("That's already saved.");
  } else if (tell.kind === "injury" || tell.kind === "injury-change" || tell.kind === "injury-resolved") {
    // An injury is kept on the athlete's list in the app, not in what they told the coach: here it is held to what that list takes, and what the coach holds does not change.
    if (!world) throw new TellError("An injury can't be put on your list from here.");
    if (tell.kind === "injury") {
      const problem = injuryProblem(tell, world.injuries);
      if (problem) throw new TellError(problem);
    } else {
      const held = world.injuries.find((injury) => injury.id === tell.id);
      if (!held) throw new TellError("That injury isn't on your list.");
      if (tell.kind === "injury-change") {
        if (!SEVERITIES.includes(tell.severity)) throw new TellError("Say whether it is mild, moderate or severe.");
        if (held.severity === tell.severity) throw new TellError(`${injuryName(held)} is already ${tell.severity}.`);
      }
    }
  } else if (tell.kind === "focus" || tell.kind === "clear-focus") {
    if (!MODALITY_LIST.includes(tell.modality)) throw new TellError(`A sport is one of ${MODALITY_LIST.join(", ")}.`);
    const told = focusFromIntake(next);
    const held = told.find((entry) => entry.modality === tell.modality);
    if (tell.kind === "clear-focus") {
      if (!held) throw new TellError(`You haven't said what you want of ${SPORT[tell.modality]}.`);
    } else {
      if (!STANCES.includes(tell.stance)) throw new TellError(`A stance is one of ${STANCES.join(", ")}.`);
      if (tell.until !== undefined) {
        if (tell.stance === "build") throw new TellError("Only keeping a sport where it is, or putting it down, has an end date.");
        if (!isCalendarDay(tell.until) || tell.until < today) throw new TellError("The day it lasts until must be a day to come, as YYYY-MM-DD.");
        if (addDays(today, MAX_STANCE_DAYS) < tell.until) throw new TellError(`A stance lasts at most ${MAX_STANCE_DAYS} days; after that the coach decides again.`);
      }
      if (held?.stance === tell.stance && (held.until ?? null) === (tell.until ?? null)) throw new TellError(`${sportLabel(tell.modality)} is already set to ${tell.stance}${tell.until ? ` until ${tell.until}` : ""}.`);
    }
    const kept = told.filter((entry) => entry.modality !== tell.modality).map((entry) => ({ modality: entry.modality, stance: entry.stance, ...(entry.until ? { until: entry.until } : {}), provenance: "reported", reportedOn: entry.on }));
    const entries = tell.kind === "focus" ? [...kept, { modality: tell.modality, stance: tell.stance, ...(tell.until ? { until: tell.until } : {}), ...stamp }] : kept;
    if (entries.length === 0) delete next["focus"];
    else next["focus"] = entries;
  } else if (tell.kind === "runs") {
    if (tell.runs.length < 1 || tell.runs.length > TOLD_RUNS_MAX) throw new TellError(`Runs are told between 1 and ${TOLD_RUNS_MAX} at a time.`);
    const [first, last] = [addDays(today, -TOLD_RUN_DAYS_BACK), addDays(today, TOLD_RUN_DAYS_AHEAD)];
    // A day told twice in one telling is the last of them, as a day told again later is.
    const told = new Map<string, string>();
    for (const run of tell.runs) {
      const text = run.text.trim();
      if (!isCalendarDay(run.date)) throw new TellError(`${run.date} is not a day, as YYYY-MM-DD.`);
      if (run.date < first || run.date > last) throw new TellError(`A run can be told for ${first} to ${last}, and ${run.date} is not in them.`);
      if (text === "" || text.length > TOLD_RUN_TEXT_MAX) throw new TellError(`The run on ${run.date} is told in 1 to ${TOLD_RUN_TEXT_MAX} characters.`);
      told.set(run.date, text);
    }
    const oldest = addDays(today, -TOLD_RUN_KEEP_DAYS);
    next["toldRuns"] = [...toldRunsOf(next).filter((run) => run.date >= oldest && !told.has(run.date)), ...[...told].map(([date, text]) => ({ date, text }))]
      .sort((a, b) => a.date.localeCompare(b.date)).map((run) => ({ date: run.date, text: run.text, provenance: "reported" }));
  } else {
    const text = tell.text.trim();
    if (text === "") throw new TellError("The note is empty.");
    const held = Array.isArray(goals["constraints"]) ? goals["constraints"] : [];
    // The same note told again is the same note.
    goals["constraints"] = held.some((entry) => isRow(entry) && entry["text"] === text) ? held : [...held, { text, ...stamp }];
  }
  return next;
}

export type WeekShift = { weekStart: string; before: number; after: number };
export type WeekTotal = { weekStart: string; total: number };
export type SkeletonChange = {
  lastDay: { before: string; after: string };
  peak: { before: WeekTotal; after: WeekTotal };
  /** The weeks that start a plan again from here, as they are now and as they would be. */
  firstWeeks: WeekShift[];
  /** The share the first week changes by, rounded to a whole percent: how much of what the athlete is about to do is different. */
  firstWeekShare: number;
  modalityPeaks: Record<string, { before: number; after: number }>;
  longestLongRide: { before: number; after: number };
  /** Weeks that exist in both and differ by at least this many minutes. */
  changedWeeks: number;
};

/** Weeks of a total at least this different are changed. */
export const CHANGED_WEEK_MINUTES = 15;
const FIRST_WEEKS = 4;

const peakOf = (skeleton: Skeleton): WeekTotal => {
  const week = skeleton.weeks.reduce((best, entry) => (entry.total > best.total ? entry : best), skeleton.weeks[0]!);
  return { weekStart: week.weekStart, total: week.total };
};

/** What changes in a skeleton when the athlete tells the coach something: the numbers, not the story. */
export function compareSkeletons(before: Skeleton, after: Skeleton): SkeletonChange {
  const prior = new Map(before.weeks.map((week) => [week.weekStart, week]));
  const firstWeeks = after.weeks.slice(0, FIRST_WEEKS).map((week) => ({ weekStart: week.weekStart, before: prior.get(week.weekStart)?.total ?? 0, after: week.total }));
  const first = firstWeeks[0];
  return {
    lastDay: { before: before.phases.at(-1)?.endDate ?? "", after: after.phases.at(-1)?.endDate ?? "" },
    peak: { before: peakOf(before), after: peakOf(after) },
    firstWeeks,
    firstWeekShare: first && first.before > 0 ? Math.round(((first.after - first.before) / first.before) * 100) : 0,
    modalityPeaks: Object.fromEntries(MODALITIES.map((key) => [key, { before: Math.max(0, ...before.weeks.map((week) => week.minutes[key])), after: Math.max(0, ...after.weeks.map((week) => week.minutes[key])) }])),
    longestLongRide: { before: Math.max(0, ...before.weeks.map((week) => week.longRide ?? 0)), after: Math.max(0, ...after.weeks.map((week) => week.longRide ?? 0)) },
    changedWeeks: after.weeks.filter((week) => { const was = prior.get(week.weekStart); return was !== undefined && (Math.abs(was.total - week.total) >= CHANGED_WEEK_MINUTES || was.kind !== week.kind); }).length,
  };
}

/** The first week shifting by more than this share is said aloud before a change of plan is accepted. */
export const FIRST_WEEK_WARN_SHARE = 10;

/** What the athlete should be told before accepting a change: the part of it that reaches the week they are in. */
export function warningsOf(change: SkeletonChange): string[] {
  const warnings: string[] = [];
  if (Math.abs(change.firstWeekShare) > FIRST_WEEK_WARN_SHARE) warnings.push(`The first week changes by ${change.firstWeekShare > 0 ? "+" : ""}${change.firstWeekShare}%.`);
  return warnings;
}
