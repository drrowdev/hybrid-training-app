import { derivedEventId, EVENT_KINDS, EVENT_NAME_MAX, kindOf, TRI_DISTANCES, TRI_RANGE, triDistanceFromName, type EventKind, type EventPriority, type TriDistance } from "./events";
import { eventIdFrom } from "./event-id";
import { parsePoolLengthInput } from "@hta/domain";
import { MAX_CARDIO_MINUTES } from "../cardio/units";
import { focusFromIntake, SPORT, sportLabel, STANCES, type Stance } from "./focus";
import { injuryKind, injuryName, injuryProblem, isInjuryTell, SEVERITIES, type ActiveInjury, type InjuryTells } from "./injuries";
import { isExternallyProgrammed, noteKey, runScheduleFromIntake } from "./intake";
import { describeWindow, type SessionLimit } from "./limits";
import { resultsOf, type ActivityResult } from "./activity-result";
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
  | ActivityResult
  | { kind: "add-event"; name: string; date: string; eventKind?: EventKind; priority?: EventPriority; distanceKm?: number; expectedHours?: number; target?: string; triathlon?: TriathlonTell; goal?: true; /** An ongoing goal's planning end, not a readiness deadline. */ horizon?: true; /** A goal's first day, a Monday, when they said it starts after something and not this week. */ from?: string }
  | { kind: "remove-event"; date: string }
  /** An event they have, changed where it stands: its name, its day or its priority, whichever they said. `label` is what the card calls it, set by the code and never read from words. */
  | { kind: "change-event"; date: string; name?: string; to?: string; priority?: EventPriority; label?: string }
  | { kind: "weekly-hours"; hours: number }
  /** They have no limit on the time they can train in a week, or want the one they gave taken away. */
  | { kind: "clear-weekly-hours" }
  /** The level of what the coach says an event asks that the athlete wants to be built towards: the least, what is recommended, or none. */
  | { kind: "build-to"; date: string; level: "minimum" | "recommended" | "none" }
  /** A movement or kind of work the athlete cannot or will not do, named by catalog slug parts and movement patterns, until a date if they gave one. */
  | { kind: "avoid"; label: string; slugs?: string[]; patterns?: string[]; from?: string; until?: string }
  | { kind: "clear-avoid"; label: string }
  /** The longest a session of a kind can be, on the days named or on every day. */
  | ({ kind: "session-limit" } & SessionLimit)
  | ({ kind: "clear-limit" } & Omit<SessionLimit, "maxMinutes">)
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
  /** The days their runs are on, and what each is, as they say it, and who sets them when someone does. Runs that someone else sets are held in every week. */
  | { kind: "run-schedule"; source?: string; days: { day: Day; kind?: "quality" | "long" }[] }
  /** Their runs are not set on days they have given: the coach places them. */
  | { kind: "clear-run-schedule" }
  /** The athlete assigns this modality's programming to someone or something else. */
  | { kind: "external-program"; modality: Modality; source?: string; days?: Day[]; minutesPerWeek?: number }
  | { kind: "clear-external-program"; modality: Modality }
  /** Minutes a week they spend on a kind of training whatever the plan is, such as a class; `held` is that it stays as it is in every week. One is told by its kind and what it is. */
  | { kind: "commitment"; modality: Modality; minutesPerWeek: number; what?: string; held?: boolean }
  | { kind: "clear-commitment"; modality: Modality; what?: string }
  /** A class they go to at a time, which the watch records as another sport: told by the watch's name for the sport (`sport`, given only when there is no rule for it yet), the weekday and the hours. `ignored` leaves it out of their plan: what the watch records in those hours is no class and is not planned or counted, and the regular minutes they told for the class go. */
  | { kind: "class"; name: string; weekday: Day; from: string; to: string; sport?: string; ignored?: true }
  | { kind: "clear-class"; name: string; weekday: Day }
  /** Who they are: what the coach reads of the athlete beyond their training. */
  | { kind: "athlete"; sex?: string; birthYear?: number; heightCm?: number; trainingYears?: number; trainingBackground?: string }
  /** How they swim: the strokes they know, the kit they have, how they call their level and how far they swim without stopping. Kept with them in their profile, each with the words it rests on when it was read from what they said. */
  | SwimFactsTell
  /** The target for the total distance of the longest swim workout, not continuous distance. */
  | { kind: "swim-session-goal"; metres: number; from?: string }
  | { kind: "clear-swim-session-goal" }
  /** An injury they have, one that is better or worse, or one that has healed: kept on their injuries list in the app. */
  | InjuryTells
  /** That nothing hurts or restricts them, as they said it: kept with the day, which the coach holds for as long as it takes a report to go out of date. */
  | { kind: "no-restrictions" }
  | { kind: "note"; text: string }
  | { kind: "replace-note"; previous: string; text: string }
  | { kind: "clear-note"; text: string };

export type SwimFactsTell = {
  kind: "swim-facts"; strokes?: SwimStrokeFact[]; equipment?: SwimKitFact[]; experience?: SwimExperienceFact; comfortableMetres?: number;
  /** What they said they no longer have or do. The strokes and the equipment the change holds are then what is left of what they held. */
  without?: { strokes?: SwimStrokeFact[]; equipment?: SwimKitFact[] };
  from?: Partial<Record<SwimFactKey | "without", string>>;
};
export type SwimFactKey = "strokes" | "equipment" | "experience" | "comfortableMetres";
export const SWIM_FACT_KEYS: readonly SwimFactKey[] = ["strokes", "equipment", "experience", "comfortableMetres"];

/** A tell that moves nothing the season is worked out from: where they swim, how they swim, what is on their injuries list, and who they are. It is taken in any week. */
export const isNoteTell = (tell: Tell): boolean => tell.kind === "note" || tell.kind === "replace-note" || tell.kind === "clear-note";
export const isRecordTell = (tell: Tell): boolean => tell.kind === "activity-result" || tell.kind === "pool" || tell.kind === "swim-facts" || tell.kind === "athlete" || tell.kind === "no-restrictions" || isNoteTell(tell) || isInjuryTell(tell);

/** The changes a form on the Season page makes: each is one a person can state exactly, so none is read by the model. */
export const FORM_KINDS: readonly Tell["kind"][] = [
  "pool", "swim-facts", "swim-session-goal", "clear-swim-session-goal", "weekly-hours", "clear-weekly-hours", "add-event", "remove-event", "build-to", "unavailable", "clear-unavailable",
  "session-limit", "clear-limit", "focus", "clear-focus", "clear-avoid", "injury-change", "injury-resolved", "note", "clear-note",
  "run-schedule", "clear-run-schedule", "commitment", "clear-commitment", "class", "clear-class", "athlete",
];
/** The most changes one form sends. */
export const MAX_FORM_CHANGES = 4;

/** What a tell says, in plain words, for the athlete to check before it is kept. */
export function describeTell(tell: Tell): string {
  const days = (list?: readonly Day[]) => (list && list.length > 0 && list.length < 7 ? ` on ${list.join(", ")}` : "");
  switch (tell.kind) {
    case "activity-result": return `${tell.title} · ${tell.date} ${tell.time}`;
    case "add-event": return `${tell.goal ? "goal" : "event"}: ${tell.name} on ${tell.date}${tell.from ? ` from ${tell.from}` : ""}${tell.eventKind ? `, ${tell.eventKind}` : ""}${tell.priority ? `, priority ${tell.priority}` : ""}${tell.triathlon ? `, ${tell.triathlon.distance}${tell.triathlon.swimM ? `, ${tell.triathlon.swimM} m swim` : ""}${tell.triathlon.bikeKm ? `, ${tell.triathlon.bikeKm} km ride` : ""}${tell.triathlon.runKm ? `, ${tell.triathlon.runKm} km run` : ""}` : ""}${tell.distanceKm ? `, ${tell.distanceKm} km` : ""}${tell.expectedHours ? `, ${tell.expectedHours} h` : ""}`;
    case "remove-event": return `no event on ${tell.date}`;
    case "change-event": return `the event on ${tell.date}${tell.name !== undefined ? ` is called ${tell.name}` : ""}${tell.to !== undefined ? ` moves to ${tell.to}` : ""}${tell.priority !== undefined ? `, priority ${tell.priority}` : ""}`;
    case "weekly-hours": return `at most ${tell.hours} hours a week`;
    case "clear-weekly-hours": return "no limit on the hours a week";
    case "build-to": return tell.level === "none" ? `no level chosen to build towards for the event on ${tell.date}` : `build towards ${tell.level === "minimum" ? "the least" : "what is recommended"} for the event on ${tell.date}`;
    case "session-limit": return `a ${tell.modality} session is at most ${tell.maxMinutes} minutes${days(tell.days)}${describeWindow(tell)}`;
    case "unavailable": return `cannot do ${tell.modality ?? "any training"} from ${tell.from} until ${tell.until}`;
    case "clear-unavailable": return `can do ${tell.modality ?? "any training"} again from ${tell.from} until ${tell.until}`;
    case "clear-limit": return `remove the limit on ${tell.modality} sessions${days(tell.days)}${describeWindow(tell)}`;
    case "avoid": return `cannot do ${tell.label}${tell.from ? ` from ${tell.from}` : ""}${tell.until ? ` until ${tell.until}` : ""} (${[...(tell.slugs ?? []), ...(tell.patterns ?? [])].join(", ")})`;
    case "clear-avoid": return `can do ${tell.label} again`;
    case "focus": return `wants to ${tell.stance === "maintain" ? "keep" : tell.stance} ${SPORT[tell.modality]}${tell.stance === "maintain" ? " where it is" : ""}${tell.until ? ` until ${tell.until}` : ""}`;
    case "clear-focus": return `no stance on ${SPORT[tell.modality]}: the coach decides`;
    case "runs": return `runs set for them: ${tell.runs.map((run) => `${run.date} ${run.text}`).join("; ")}`;
    case "pool": return `swims in a ${tell.lengthM} m pool${tell.from ? ` from ${tell.from}` : ""}`;
    case "run-schedule": return `runs on ${tell.days.map((entry) => `${entry.day}${entry.kind ? ` (${entry.kind})` : ""}`).join(", ")}${tell.source ? `, set in ${tell.source}` : ""}`;
    case "clear-run-schedule": return "runs are not set on days they have given";
    case "external-program": return `${SPORT[tell.modality]} is programmed elsewhere${tell.source ? ` by ${tell.source}` : ""}${tell.days?.length ? ` on ${tell.days.join(", ")}` : ""}${tell.minutesPerWeek !== undefined ? `, ${tell.minutesPerWeek} minutes a week` : ""}`;
    case "clear-external-program": return `${SPORT[tell.modality]} is planned by the Coach again`;
    case "commitment": return `${tell.minutesPerWeek} minutes a week of ${tell.modality}${tell.what ? ` (${tell.what})` : ""}${tell.held ? ", the same every week" : ""}`;
    case "clear-commitment": return `no ${tell.modality}${tell.what ? ` (${tell.what})` : ""} that is in every week`;
    case "class": return `${tell.name} on ${tell.weekday} from ${tell.from} to ${tell.to}${tell.ignored ? ", left out of the plan" : ""}`;
    case "clear-class": return `no ${tell.name} on ${tell.weekday}`;
    case "athlete": return `athlete: ${[tell.sex ? tell.sex : null, tell.birthYear !== undefined ? `born ${tell.birthYear}` : null, tell.heightCm !== undefined ? `${tell.heightCm} cm` : null, tell.trainingYears !== undefined ? `${tell.trainingYears} years of training` : null, tell.trainingBackground ? tell.trainingBackground : null].filter(Boolean).join(", ")}`;
    case "swim-facts": return `swimming: ${[tell.strokes ? `strokes ${tell.strokes.join(", ")}` : null, tell.equipment ? `equipment ${tell.equipment.length > 0 ? tell.equipment.join(", ") : "none"}` : null, tell.without ? `no longer ${[...(tell.without.strokes ?? []), ...(tell.without.equipment ?? [])].join(", ")}` : null, tell.experience ? `level ${tell.experience}` : null, tell.comfortableMetres !== undefined ? `${tell.comfortableMetres} m without stopping` : null].filter(Boolean).join("; ")}`;
    case "swim-session-goal": return `longest swim workout total: ${tell.metres} m${tell.from ? `, from "${tell.from}"` : ""}`;
    case "clear-swim-session-goal": return "no longest swim workout distance goal";
    case "injury": return `injury: ${injuryName({ region: tell.region, side: tell.side ?? null, kind: injuryKind(tell.region, tell.what) })}, ${tell.severity}`;
    case "injury-change": return `injury ${tell.area ?? tell.id} is ${tell.severity}`;
    case "injury-resolved": return `injury ${tell.area ?? tell.id} has healed`;
    case "note": return `note: ${tell.text}`;
    case "no-restrictions": return "no pain or restrictions";
    case "replace-note": return `corrected note: ${tell.text}`;
    case "clear-note": return `no note: ${tell.text}`;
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
export const WEEKLY_HOURS_RANGE = { min: 1 / 60, max: 40 } as const;
export { EVENT_NAME_MAX };
const PRIORITIES: readonly EventPriority[] = ["A", "B", "C"];
const BUILD_LEVELS: readonly string[] = ["minimum", "recommended", "none"];

export const SESSION_MINUTES_RANGE = { min: 10, max: MAX_CARDIO_MINUTES } as const;
/** The longest a name for who sets their runs is: it is shown beside the runs. A bound on what a form takes. */
export const RUN_SOURCE_MAX = 40;
/** Minutes a week a fixed session is held to: from a short mobility slot to a long training day. Bounds on what a form takes. */
export const COMMITMENT_MINUTES_RANGE = { min: 10, max: 1200 } as const;
export const COMMITMENT_WHAT_MAX = 60;
/** What a fixed session in the week can be: any kind of training. The one list; the intake reads commitments by it. */
export const COMMITMENT_MODALITIES: readonly Modality[] = MODALITIES;
export const CLASS_NAME_MAX = 40;
/** The longest a note a form takes is: the words of one thing the coach is to know. */
export const NOTE_MAX = 300;
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
export const ATHLETE_SEX_MAX = 20;
export const BACKGROUND_MAX = 120;
/** Heights the athlete's record takes: a bound on what a form takes, not a statement of what a person is. */
export const HEIGHT_CM = { min: 100, max: 250 } as const;
const sameText = (held: unknown, given: string): boolean => (typeof held === "string" ? held : "").trim().toLowerCase() === given.trim().toLowerCase();
/** Whether the words of a regular session name a class: the class's name is in them as a whole word or words, in any case. */
const namesClass = (what: unknown, name: string): boolean => {
  const words = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return typeof what === "string" && words(name) !== "" && ` ${words(what)} `.includes(` ${words(name)} `);
};
/** A note against the words it is told in: the same words with other spacing or capitals are the same note. */
const sameNote = (held: unknown, given: string): boolean => typeof held === "string" && noteKey(held) === noteKey(given);
/** An event's entry with the id it holds, or the one worked out from its day and name when it holds none. */
const withEventId = (event: Row): Row => {
  const date = event["date"];
  if ((typeof event["id"] === "string" && event["id"] !== "") || typeof date !== "string") return event;
  return { id: derivedEventId({ date, ...(typeof event["name"] === "string" ? { name: event["name"] } : {}) }), ...event };
};
/** The longest a single absence is taken to be: beyond it the athlete's plan or events are what has changed. */
export const MAX_ABSENCE_DAYS = 180;
/** The longest a stance is held to an end date: a convention with no source. After it the sport is the coach's to decide again, and a longer wish is said again when it nears. */
export const MAX_STANCE_DAYS = 366;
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
 * on the same date, the hours a week, a session limit for the same kind, days and dates. Pure: the intake given is not changed. With the movement catalog, what the athlete
 * cannot do is checked against it: a movement that matches nothing is refused, not recorded as something that would never apply.
 */
export function applyTell(intake: Row, tell: Tell, today: string, catalog?: readonly Pick<CatalogMovement, "slug" | "pattern">[], world?: TellWorld): Row {
  const next = structuredClone(intake) as Row;
  if (tell.kind === "activity-result") {
    next.activityResults = [...resultsOf(intake).filter((entry) => entry.activityId !== tell.activityId), { ...tell, reportedOn: today }];
    return next;
  }
  const goals: Row = isRow(next["goals"]) ? next["goals"] : {};
  next["goals"] = goals;
  const recorded: Row[] = (Array.isArray(goals["events"]) ? goals["events"] : []).filter(isRow);
  // An event kept before events had ids gets the one worked out from its day and name the first time events are written, and keeps it after.
  const events: Row[] = tell.kind === "add-event" || tell.kind === "remove-event" || tell.kind === "build-to" || tell.kind === "change-event" ? recorded.map(withEventId) : recorded;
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
    if (tell.from !== undefined && (tell.goal !== true || !isCalendarDay(tell.from) || tell.from < today || tell.from >= tell.date)) throw new TellError("A goal starts on a day to come before the day it is ready by, as YYYY-MM-DD.");
    const distanceKm = positive(tell.distanceKm, "The distance");
    const expectedHours = positive(tell.expectedHours, "The time");
    const eventKind = tell.eventKind ?? (tell.triathlon ? "triathlon" : undefined);
    // An event told on a day that has one takes its place, and is the same event when both are goals or both are races: it keeps its id and what the athlete chose for it, and a goal its start when the words give none.
    const replaced = events.find((event) => event["date"] === tell.date);
    if (replaced && (tell.horizon === true || replaced["horizon"] === true) && (replaced["horizon"] !== tell.horizon || replaced["name"] !== name)) {
      throw new TellError(`There is already an event or goal on ${tell.date}. Choose a different date.`);
    }
    const kept = replaced !== undefined && (replaced["goal"] === true) === (tell.goal === true) ? replaced : undefined;
    const ids = new Set(events.map((event) => event["id"]));
    let id = eventIdFrom(`${today}|${name}|${tell.date}`);
    for (let again = 2; ids.has(id); again++) id = eventIdFrom(`${today}|${name}|${tell.date}|${again}`);
    const from = tell.from ?? (tell.goal === true && typeof kept?.["from"] === "string" ? kept["from"] : undefined);
    const entry: Row = {
      id: kept ? kept["id"] : id, name, date: tell.date,
      ...(eventKind ? { kind: eventKind } : {}), ...(tell.priority ? { priority: tell.priority } : {}), ...(tell.goal === true ? { goal: true, ...(tell.horizon ? { horizon: true } : {}) } : {}), ...(from !== undefined ? { from } : {}),
      ...(kindOf({ ...(eventKind ? { kind: eventKind } : {}), name }) === "triathlon" ? triathlonFields(tell.triathlon, name) : {}),
      ...(distanceKm ? { distanceKm } : {}), ...(expectedHours ? { expectedHours } : {}), ...(tell.target?.trim() ? { target: tell.target.trim() } : {}),
      ...(kept?.["buildTo"] !== undefined ? { buildTo: kept["buildTo"] } : {}), ...(kept?.["buildToOn"] !== undefined ? { buildToOn: kept["buildToOn"] } : {}),
      ...stamp,
    };
    goals["events"] = [...events.filter((event) => event["date"] !== tell.date), entry].sort((a, b) => String(a["date"]).localeCompare(String(b["date"])));
  } else if (tell.kind === "remove-event") {
    if (!events.some((event) => event["date"] === tell.date)) throw new TellError(`There is no event on ${tell.date}.`);
    goals["events"] = events.filter((event) => event["date"] !== tell.date);
  } else if (tell.kind === "change-event") {
    const at = events.find((event) => event["date"] === tell.date);
    if (!at) throw new TellError(`There is no event on ${tell.date}.`);
    const name = tell.name?.trim();
    if (name === undefined && tell.to === undefined && tell.priority === undefined) throw new TellError("Say what changes about the event: its name, its day or its priority.");
    if (name !== undefined && name === "") throw new TellError("The event needs a name.");
    if (name !== undefined && name.length > EVENT_NAME_MAX) throw new TellError(`The event's name is at most ${EVENT_NAME_MAX} characters.`);
    if (tell.to !== undefined) {
      if (!isCalendarDay(tell.to)) throw new TellError("The new day must be a day, as YYYY-MM-DD.");
      if (tell.to < today) throw new TellError(`${tell.to} has passed.`);
      if (tell.to !== tell.date && events.some((event) => event["date"] === tell.to)) throw new TellError(`There is already an event on ${tell.to}.`);
      if (at["goal"] === true && typeof at["from"] === "string" && tell.to <= at["from"]) throw new TellError(`A goal that starts on ${at["from"]} is ready by a day after it.`);
    }
    if (tell.priority !== undefined && !PRIORITIES.includes(tell.priority)) throw new TellError(`A priority is one of ${PRIORITIES.join(", ")}.`);
    if (tell.priority === "C" && at["goal"] === true) throw new TellError("A goal is what the plan ends on, so it is A or B.");
    goals["events"] = events
      .map((event) => (event === at ? { ...event, ...(name !== undefined ? { name } : {}), ...(tell.to !== undefined ? { date: tell.to } : {}), ...(tell.priority !== undefined ? { priority: tell.priority } : {}) } : event))
      .sort((a, b) => String(a["date"]).localeCompare(String(b["date"])));
  } else if (tell.kind === "build-to") {
    if (!events.some((event) => event["date"] === tell.date)) throw new TellError(`There is no event on ${tell.date}.`);
    if (!BUILD_LEVELS.includes(tell.level)) throw new TellError(`A level is one of ${BUILD_LEVELS.join(", ")}.`);
    goals["events"] = events.map((event) => {
      if (event["date"] !== tell.date) return event;
      const rest = Object.fromEntries(Object.entries(event).filter(([key]) => key !== "buildTo" && key !== "buildToOn"));
      return tell.level === "none" ? rest : { ...rest, buildTo: tell.level, buildToOn: today };
    });
  } else if (tell.kind === "weekly-hours") {
    if (!Number.isFinite(tell.hours) || tell.hours < WEEKLY_HOURS_RANGE.min || tell.hours > WEEKLY_HOURS_RANGE.max) throw new TellError(`Weekly time must be between 1 minute and ${WEEKLY_HOURS_RANGE.max} hours.`);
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
      next["unavailable"] = [...held.filter((entry) => !overlaps(entry)), { ...(tell.modality !== undefined ? { modality: tell.modality } : {}), from: tell.from, until: tell.until, ...stamp }];
    }
  } else if (tell.kind === "session-limit" || tell.kind === "clear-limit") {
    if (!MODALITY_LIST.includes(tell.modality)) throw new TellError(`A session is one of ${MODALITY_LIST.join(", ")}.`);
    const { from, until } = tell;
    if ((from !== undefined && !isCalendarDay(from)) || (until !== undefined && !isCalendarDay(until))) throw new TellError("The dates are given as YYYY-MM-DD.");
    if (from && until && from > until) throw new TellError("The first day is after the last.");
    const days = tell.days === undefined ? [] : DAYS.filter((day) => tell.days!.includes(day));
    if (tell.days !== undefined && days.length === 0) throw new TellError(`A day is one of ${DAYS.join(", ")}.`);
    const sameDays = (existing: Row) => JSON.stringify(Array.isArray(existing["days"]) ? DAYS.filter((day) => (existing["days"] as unknown[]).includes(day)) : []) === JSON.stringify(days.length === 7 ? [] : days);
    const before = Array.isArray(next["sessionLimits"]) ? next["sessionLimits"] : [];
    const kept = before.filter((existing) => !isRow(existing) || existing["modality"] !== tell.modality ||
      existing.from !== from || existing.until !== until || !sameDays(existing));
    if (tell.kind === "clear-limit") {
      if (kept.length === before.length) throw new TellError(`There is no ${tell.modality} limit${days.length > 0 ? ` for ${days.join(", ")}` : ""} to remove.`);
      next["sessionLimits"] = kept;
    } else {
      if (!Number.isFinite(tell.maxMinutes) || tell.maxMinutes < SESSION_MINUTES_RANGE.min || tell.maxMinutes > SESSION_MINUTES_RANGE.max) throw new TellError(`A session limit is between ${SESSION_MINUTES_RANGE.min} and ${SESSION_MINUTES_RANGE.max} minutes.`);
      if (until && until < today) throw new TellError(`${until} has passed.`);
      next["sessionLimits"] = [...kept, { modality: tell.modality, maxMinutes: Math.round(tell.maxMinutes), ...(days.length > 0 && days.length < 7 ? { days } : {}),
        ...(from && { from }), ...(until && { until }), ...stamp }];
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
  } else if (tell.kind === "swim-session-goal" || tell.kind === "clear-swim-session-goal") {
    const swimming = isRow(next["swimming"]) ? next["swimming"] : {};
    const previous = swimming["longestSessionGoalMetres"];
    if (tell.kind === "clear-swim-session-goal") {
      if (!isRow(previous) || previous["provenance"] !== "reported") throw new TellError("There is no swim distance goal to remove.");
      const kept = Object.fromEntries(Object.entries(swimming).filter(([key]) => key !== "longestSessionGoalMetres"));
      if (Object.keys(kept).length === 0) delete next["swimming"];
      else next["swimming"] = kept;
    } else {
      if (!Number.isInteger(tell.metres) || tell.metres < 25 || tell.metres > 50_000) throw new TellError("A swim workout total is a whole number from 25 to 50,000 metres.");
      const from = tell.from?.trim();
      if (from !== undefined && (from === "" || from.length > NOTE_MAX)) throw new TellError(`The words this goal rests on are at most ${NOTE_MAX} characters.`);
      if (isRow(previous) && previous["provenance"] === "reported" && previous["value"] === tell.metres) throw new TellError("That's already saved.");
      next["swimming"] = {
        ...swimming,
        longestSessionGoalMetres: { value: tell.metres, ...(from ? { from } : {}), ...stamp },
      };
    }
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
    const previous = toldRunsOf(next);
    const moved = new Set<string>();
    const told = new Map<string, ToldRun>();
    for (const run of tell.runs) {
      const text = run.text.trim();
      if (!isCalendarDay(run.date)) throw new TellError(`${run.date} is not a day, as YYYY-MM-DD.`);
      if (run.date < first || run.date > last) throw new TellError(`A run can be told for ${first} to ${last}, and ${run.date} is not in them.`);
      if (text === "" || text.length > TOLD_RUN_TEXT_MAX) throw new TellError(`The run on ${run.date} is told in 1 to ${TOLD_RUN_TEXT_MAX} characters.`);
      if (run.movedFrom !== undefined) {
        if (!isCalendarDay(run.movedFrom) || run.movedFrom < first || run.movedFrom > last || run.movedFrom === run.date || moved.has(run.movedFrom)) throw new TellError("Give the previous date of each moved run once.");
        moved.add(run.movedFrom);
      }
      const movedFrom = previous.find((entry) => entry.date === (run.movedFrom ?? run.date))?.movedFrom ?? run.movedFrom;
      told.set(run.date, { date: run.date, text, ...(movedFrom && movedFrom !== run.date ? { movedFrom } : {}) });
    }
    const oldest = addDays(today, -TOLD_RUN_KEEP_DAYS);
    next["toldRuns"] = [...previous.filter((run) => run.date >= oldest && !told.has(run.date) && !moved.has(run.date)), ...told.values()]
      .sort((a, b) => a.date.localeCompare(b.date)).map((run) => ({ ...run, provenance: "reported" }));
  } else if (tell.kind === "run-schedule") {
    if (tell.days.length < 1) throw new TellError("Say which days you run. To take them away, remove them.");
    const listed = tell.days.map((entry) => entry.day);
    if (listed.some((day) => !DAYS.includes(day))) throw new TellError(`A day is one of ${DAYS.join(", ")}.`);
    if (new Set(listed).size !== listed.length) throw new TellError("A day is given once.");
    if (tell.days.some((entry) => entry.kind !== undefined && entry.kind !== "quality" && entry.kind !== "long")) throw new TellError("A run is a quality run or the long run.");
    const source = tell.source?.trim();
    if (source !== undefined && source.length > RUN_SOURCE_MAX) throw new TellError(`Who sets your runs is at most ${RUN_SOURCE_MAX} characters.`);
    const days = DAYS.flatMap((day) => tell.days.filter((entry) => entry.day === day).map((entry) => ({ day, ...(entry.kind ? { kind: entry.kind } : {}) })));
    next["runSchedule"] = { ...(source ? { source } : {}), days, ...stamp };
    const programs = (Array.isArray(next["externalPrograms"]) ? next["externalPrograms"] : []).filter((entry) => !(isRow(entry) && entry["modality"] === "run"));
    next["externalPrograms"] = source
      ? [...programs, { modality: "run", source, days: days.map((entry) => entry.day), ...stamp }]
      : programs;
  } else if (tell.kind === "clear-run-schedule") {
    if (!runScheduleFromIntake(next).length && !isExternallyProgrammed(next, "run")) throw new TellError("There are no run days to remove.");
    // Keep the date of the handoff even when there are no preferred days.
    next["runSchedule"] = { days: [], ...stamp };
    const programs = (Array.isArray(next["externalPrograms"]) ? next["externalPrograms"] : []).filter((entry) => !(isRow(entry) && entry["modality"] === "run"));
    if (programs.length === 0) delete next["externalPrograms"];
    else next["externalPrograms"] = programs;
  } else if (tell.kind === "external-program" || tell.kind === "clear-external-program") {
    if (!MODALITIES.includes(tell.modality)) throw new TellError(`A modality is one of ${MODALITIES.join(", ")}.`);
    const programs = (Array.isArray(next["externalPrograms"]) ? next["externalPrograms"] : []).filter(isRow);
    const existing = programs.filter((entry) => entry["modality"] === tell.modality && entry["provenance"] === "reported");
    const legacySchedule = tell.modality === "run" && isRow(next["runSchedule"]) && next["runSchedule"]["provenance"] === "reported"
      ? next["runSchedule"]
      : undefined;
    const hasLegacyRunOwner = tell.modality === "run" && typeof legacySchedule?.["source"] === "string" && legacySchedule["source"].trim() !== "";
    if (tell.kind === "clear-external-program") {
      if (existing.length === 0 && !hasLegacyRunOwner) throw new TellError(`There is no ${SPORT[tell.modality]} program set elsewhere to remove.`);
      const kept = programs.filter((entry) => !(entry["modality"] === tell.modality && entry["provenance"] === "reported"));
      if (kept.length === 0) delete next["externalPrograms"];
      else next["externalPrograms"] = kept;
      if (tell.modality === "run") {
        const preferred = runScheduleFromIntake(next);
        next["runSchedule"] = { days: preferred.length ? preferred : runScheduleFromIntake(intake), ...stamp };
      }
    } else {
      const source = tell.source?.trim();
      if (source !== undefined && source.length > RUN_SOURCE_MAX) throw new TellError(`Who programs this modality is at most ${RUN_SOURCE_MAX} characters.`);
      if (tell.days !== undefined) {
        if (tell.days.some((day) => !DAYS.includes(day))) throw new TellError(`A day is one of ${DAYS.join(", ")}.`);
        if (new Set(tell.days).size !== tell.days.length) throw new TellError("A day is given once.");
      }
      if (tell.minutesPerWeek !== undefined && (!Number.isInteger(tell.minutesPerWeek) || tell.minutesPerWeek < 1 || tell.minutesPerWeek > 3000)) {
        throw new TellError("Weekly minutes are a whole number from 1 to 3000.");
      }
      const kept = programs.filter((entry) => !(entry["modality"] === tell.modality && entry["provenance"] === "reported"));
      next["externalPrograms"] = [
        ...kept,
        { modality: tell.modality, ...(source ? { source } : {}), ...(tell.days?.length ? { days: DAYS.filter((day) => tell.days!.includes(day)) } : {}), ...(tell.minutesPerWeek !== undefined ? { minutesPerWeek: tell.minutesPerWeek } : {}), ...stamp },
      ];
      if (tell.modality === "run" && legacySchedule && hasLegacyRunOwner) {
        const schedule = { ...legacySchedule };
        delete schedule["source"];
        if (Array.isArray(schedule["days"]) && schedule["days"].length > 0) next["runSchedule"] = { ...schedule, ...stamp };
        else delete next["runSchedule"];
      }
    }
  } else if (tell.kind === "commitment" || tell.kind === "clear-commitment") {
    if (!COMMITMENT_MODALITIES.includes(tell.modality)) throw new TellError(`A fixed session is one of ${COMMITMENT_MODALITIES.join(", ")}.`);
    const what = tell.what?.trim() ?? "";
    if (what.length > COMMITMENT_WHAT_MAX) throw new TellError(`What it is is at most ${COMMITMENT_WHAT_MAX} characters.`);
    const before = Array.isArray(next["commitments"]) ? next["commitments"] : [];
    const kept = before.filter((existing) => !(isRow(existing) && existing["modality"] === tell.modality && sameText(existing["what"], what)));
    if (tell.kind === "clear-commitment") {
      if (kept.length === before.length) throw new TellError(`There is no ${tell.modality}${what ? ` (${what})` : ""} fixed in your week to remove.`);
      if (kept.length === 0) delete next["commitments"];
      else next["commitments"] = kept;
    } else {
      if (!Number.isFinite(tell.minutesPerWeek) || tell.minutesPerWeek < COMMITMENT_MINUTES_RANGE.min || tell.minutesPerWeek > COMMITMENT_MINUTES_RANGE.max) throw new TellError(`A fixed session is between ${COMMITMENT_MINUTES_RANGE.min} and ${COMMITMENT_MINUTES_RANGE.max} minutes a week.`);
      next["commitments"] = [...kept, { modality: tell.modality, minutesPerWeek: Math.round(tell.minutesPerWeek), ...(what ? { what } : {}), ...(tell.held === true ? { held: true } : {}), ...stamp }];
    }
  } else if (tell.kind === "class" || tell.kind === "clear-class") {
    const name = tell.name.trim();
    if (name === "" || name.length > CLASS_NAME_MAX) throw new TellError(`A class has a name of 1 to ${CLASS_NAME_MAX} characters.`);
    if (!DAYS.includes(tell.weekday)) throw new TellError(`A weekday is one of ${DAYS.join(", ")}.`);
    const rules = (Array.isArray(next["watchClassification"]) ? next["watchClassification"] : []).filter(isRow);
    const isSlot = (slot: unknown) => isRow(slot) && sameText(slot["name"], name) && slot["weekday"] === tell.weekday;
    if (tell.kind === "clear-class") {
      const held = rules.find((rule) => Array.isArray(rule["classes"]) && rule["classes"].some(isSlot));
      if (!held) throw new TellError(`There is no ${name} on ${tell.weekday} to remove.`);
      next["watchClassification"] = rules.map((rule) => (rule === held ? { ...rule, classes: (rule["classes"] as unknown[]).filter((slot) => !isSlot(slot)) } : rule));
    } else {
      if (!CLOCK.test(tell.from) || !CLOCK.test(tell.to) || tell.from >= tell.to) throw new TellError("A class is from one time to a later one, as HH:MM.");
      const sport = tell.sport?.trim().toLowerCase();
      const own = rules.filter((rule) => rule["provenance"] === "reported" && typeof rule["sport"] === "string");
      const rule = sport ? own.find((entry) => String(entry["sport"]).toLowerCase() === sport) : own.length === 1 ? own[0] : own.find((entry) => Array.isArray(entry["classes"]) && entry["classes"].some(isSlot));
      if (!rule) throw new TellError(own.length === 0 || sport ? "The watch has no activity set up for this class." : "Say which of the watch's activities records this class.");
      const slot = { name, weekday: tell.weekday, from: tell.from, to: tell.to, ...(tell.ignored === true ? { ignored: true } : {}) };
      const classified = rules.map((entry) => (entry === rule ? { ...entry, classes: [...(Array.isArray(entry["classes"]) ? entry["classes"] : []).filter((existing) => !isSlot(existing)), slot], ...stamp } : entry));
      next["watchClassification"] = classified;
      // The minutes they told for a class they now leave out go with it, unless another class of that name is still counted.
      const stillCounted = classified.some((entry) => Array.isArray(entry["classes"]) && entry["classes"].some((other) => isRow(other) && sameText(other["name"], name) && other["ignored"] !== true));
      if (tell.ignored === true && !stillCounted) {
        const before = Array.isArray(next["commitments"]) ? next["commitments"] : [];
        const kept = before.filter((existing) => !(isRow(existing) && existing["modality"] === "mobility" && namesClass(existing["what"], name)));
        if (kept.length !== before.length) {
          if (kept.length === 0) delete next["commitments"];
          else next["commitments"] = kept;
        }
      }
    }
  } else if (tell.kind === "athlete") {
    const sex = tell.sex?.trim() || undefined;
    const background = tell.trainingBackground?.trim() || undefined;
    if ([sex, tell.birthYear, tell.heightCm, tell.trainingYears, background].every((value) => value === undefined)) throw new TellError("Say what to change.");
    const thisYear = Number(today.slice(0, 4));
    if (sex !== undefined && sex.length > ATHLETE_SEX_MAX) throw new TellError(`Sex is at most ${ATHLETE_SEX_MAX} characters.`);
    if (tell.birthYear !== undefined && (!Number.isInteger(tell.birthYear) || tell.birthYear < thisYear - 100 || tell.birthYear > thisYear - 10)) throw new TellError(`A birth year is from ${thisYear - 100} to ${thisYear - 10}.`);
    if (tell.heightCm !== undefined && (!Number.isFinite(tell.heightCm) || tell.heightCm < HEIGHT_CM.min || tell.heightCm > HEIGHT_CM.max)) throw new TellError(`A height is from ${HEIGHT_CM.min} to ${HEIGHT_CM.max} cm.`);
    if (tell.trainingYears !== undefined && (!Number.isInteger(tell.trainingYears) || tell.trainingYears < 0 || tell.trainingYears > 80)) throw new TellError("Years of training are a whole number from 0 to 80.");
    if (background !== undefined && background.length > BACKGROUND_MAX) throw new TellError(`Training background is at most ${BACKGROUND_MAX} characters.`);
    next["athlete"] = {
      ...(isRow(next["athlete"]) ? next["athlete"] : {}),
      ...(sex ? { sex } : {}), ...(tell.birthYear !== undefined ? { birthYear: tell.birthYear } : {}), ...(tell.heightCm !== undefined ? { heightCm: tell.heightCm } : {}),
      ...(tell.trainingYears !== undefined ? { trainingYears: tell.trainingYears } : {}), ...(background ? { trainingBackground: background } : {}), ...stamp,
    };
  } else if (tell.kind === "no-restrictions") {
    // The coach holds a report that nothing restricts them for a while, then asks again: what it reads is that they said so, and on which day. An earlier report is replaced whole, with whatever words it was kept with, which are of the day it was made.
    next["restrictions"] = { none: true, ...stamp };
  } else if (tell.kind === "clear-note" || tell.kind === "replace-note") {
    const previous = tell.kind === "replace-note" ? tell.previous : tell.text;
    const held = Array.isArray(goals["constraints"]) ? goals["constraints"] : [];
    const matches = (entry: unknown) => isRow(entry) && sameNote(entry["text"], previous);
    const index = held.findIndex(matches);
    if (index < 0) throw new TellError("That note isn't there.");
    const kept = held.filter((entry) => !matches(entry));
    if (tell.kind === "replace-note") {
      const text = tell.text.trim();
      if (text === "" || text.length > NOTE_MAX) throw new TellError(`Use 1 to ${NOTE_MAX} characters for the note.`);
      if (sameNote(previous, text)) throw new TellError("That note already says this.");
      if (!kept.some((entry) => isRow(entry) && sameNote(entry["text"], text))) kept.splice(index, 0, { text, ...stamp });
    }
    if (kept.length === 0) delete goals["constraints"];
    else goals["constraints"] = kept;
  } else {
    const text = tell.text.trim();
    if (text === "") throw new TellError("The note is empty.");
    const held = Array.isArray(goals["constraints"]) ? goals["constraints"] : [];
    // The same note told again is the same note.
    goals["constraints"] = held.some((entry) => isRow(entry) && sameNote(entry["text"], text)) ? held : [...held, { text, ...stamp }];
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
