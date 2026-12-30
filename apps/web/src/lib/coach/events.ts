import { addDaysToYmd, mondayOfYmd } from "../dates";
import { eventIdFrom } from "./event-id";
import type { Modality } from "./plan-eval";

/**
 * What an athlete is training towards, as data. An event has a kind, which says what it asks of the body, a priority, which says how
 * much the rest of the plan gives way to it, and a date. The coach is told about events by the athlete; nothing about a particular
 * sport is written into the planning, only into what a kind asks for.
 */
/** What a kind of event is: the sport it is done in, `triathlon` for the three together, and `general` for one that is none of these, which the planner treats as HYROX work until the athlete says what it is. */
export type EventKind = "general" | "hyrox" | "ride" | "run" | "swim" | "triathlon";
export const EVENT_KINDS: readonly EventKind[] = ["general", "hyrox", "ride", "run", "swim", "triathlon"];
export const isEventKind = (value: unknown): value is EventKind => EVENT_KINDS.includes(value as EventKind);
export type EventPriority = "A" | "B" | "C";
export const EVENT_NAME_MAX = 80;

/** The distances a triathlon is raced over, by the name athletes give them. `custom` is a course whose three segments the athlete gives. */
export const TRI_DISTANCES = ["super-sprint", "sprint", "olympic", "half", "full", "custom"] as const;
export type TriDistance = (typeof TRI_DISTANCES)[number];
export const TRI_LABEL: Record<TriDistance, string> = { "super-sprint": "Super sprint", sprint: "Sprint", olympic: "Olympic", half: "Half (70.3)", full: "Full (140.6)", custom: "Custom" };
/** The three segments of a course: the swim in metres, the ride and the run in kilometres. */
export type TriCourse = { swimM: number; bikeKm: number; runKm: number };
/**
 * The lengths a race of each name is, as the bodies that set them give them: World Triathlon's competition rules for the sprint (750 m, 20 km, 5 km) and the standard, or Olympic, distance (1.5 km, 40 km, 10 km); IRONMAN for the 70.3 (1.9 km, 90 km,
 * 21.1 km) and the full distance (3.8 km, 180 km, 42.2 km); and, for the super sprint, which no body sets, the length most races of that name are (400 m, 10 km, 2.5 km). They are facts about a course and not about an athlete, and a race that is not
 * run to them is told with its own three lengths.
 */
export const TRI_STANDARD: Record<Exclude<TriDistance, "custom">, TriCourse> = {
  "super-sprint": { swimM: 400, bikeKm: 10, runKm: 2.5 },
  sprint: { swimM: 750, bikeKm: 20, runKm: 5 },
  olympic: { swimM: 1500, bikeKm: 40, runKm: 10 },
  half: { swimM: 1900, bikeKm: 90, runKm: 21.1 },
  full: { swimM: 3800, bikeKm: 180, runKm: 42.2 },
};
/** What a segment of a course may be: wide enough for every race that is run as a triathlon, and no wider. */
export const TRI_RANGE = { swimM: { min: 100, max: 10_000 }, bikeKm: { min: 2, max: 500 }, runKm: { min: 1, max: 100 } } as const;
/** A triathlon's course: where each length comes from, either the standard lengths of its name or what the athlete said. */
export type Triathlon = TriCourse & { distance: TriDistance; basis: "standard" | "stated" };

export type TrainingEvent = {
  /** Which event it is, whatever day it is on: kept when it moves or is renamed. Optional for an event built by hand; `eventIdOf` is the one way to read it. */
  id?: string;
  date: string;
  name?: string;
  kind: EventKind;
  priority: EventPriority;
  distanceKm?: number;
  target?: string;
  /** How long the event takes the athlete, in minutes: what an endurance event asks them to keep doing. */
  minutes?: number;
  /** Where `minutes` comes from: what the athlete said, their own riding pace, or the pace assumed for want of either. */
  minutesBasis?: "stated" | "rides" | "assumed";
  /** The level of what the coach says the event asks that the athlete has chosen to be built towards. */
  buildTo?: "minimum" | "recommended";
  /** The course of a triathlon, when it is known: the athlete said how long it is, or its name says. A triathlon with no course is one whose length is not known. */
  triathlon?: Triathlon;
  /** The athlete has no race, only a day they want to be ready by: the plan builds towards it and ends on it, and it has no race day, no taper and no recovery after it. */
  goal?: true;
  horizon?: true;
  /** A goal's first day, a Monday, when they said it starts after something and not this week: the weeks before it are for the other events. */
  from?: string;
};

/** The id an event that has none yet is given: worked out from the day and name it has, so that reading it twice, or reading it and then writing it, gives the same id. */
export const derivedEventId = (event: { date: string; name?: string }): string => eventIdFrom(`${event.date}|${event.name ?? ""}`);
/** Which event this is: the id it was given, or for an event kept before ids the one worked out from its day and name. */
export const eventIdOf = (event: { id?: string; date: string; name?: string }): string => (event.id !== undefined && event.id !== "" ? event.id : derivedEventId(event));

export function intakeEventId(entry: Row) {
  if (typeof entry.id === "string" && entry.id) return entry.id;
  if (typeof entry.date === "string") return derivedEventId({ date: entry.date, name: typeof entry.name === "string" ? entry.name : undefined });
}

/** A move or rename preserves the training demand; a different course or goal need not. */
export function demandChanged(before: TrainingEvent, after: TrainingEvent): boolean {
  return before.kind !== after.kind || before.distanceKm !== after.distanceKm || before.target !== after.target
    || before.triathlon?.swimM !== after.triathlon?.swimM || before.triathlon?.bikeKm !== after.triathlon?.bikeKm
    || before.triathlon?.runKm !== after.triathlon?.runKm;
}

/** The training type an event itself is done in, which is what its race day is in the plan. A triathlon is done in three: its race day is taken as its longest leg, the ride. */
export const EVENT_MODALITY: Record<EventKind, Modality> = { general: "hyrox", hyrox: "hyrox", ride: "bike", run: "run", swim: "swim", triathlon: "bike" };

/** The kinds of training an event is done in, all of them: a triathlon is done in swimming, riding and running. */
export const eventLegs = (event: Pick<TrainingEvent, "kind">): readonly Modality[] => (event.kind === "triathlon" ? ["swim", "bike", "run"] : [EVENT_MODALITY[event.kind]]);

/** The pace a long ride is taken to be ridden at when the athlete has not said and has no long rides to show it, in km an hour. */
export const DEFAULT_RIDE_KMH = 22;

const trimmed = (value: number): string => String(Math.round(value * 10) / 10);
/** What an event is called when the athlete gave it no name: its kind, and a triathlon's distance. */
export const eventName = (event: Pick<TrainingEvent, "name" | "kind" | "triathlon">): string =>
  event.name?.trim() || (event.kind === "triathlon" && event.triathlon ? `${TRI_LABEL[event.triathlon.distance]} triathlon` : event.kind.charAt(0).toUpperCase() + event.kind.slice(1));
/** A swim's length as a person says it: "750 m", "1.9 km". */
export const swimText = (metres: number): string => (metres >= 1000 ? `${trimmed(metres / 1000)} km` : `${Math.round(metres)} m`);
/** A course as it is read out: "1.9 km swim, 90 km ride, 21.1 km run". */
export const courseText = (course: TriCourse): string => `${swimText(course.swimM)} swim, ${trimmed(course.bikeKm)} km ride, ${trimmed(course.runKm)} km run`;

/** What the coach is told of an event beyond its kind and priority: the kinds of training it is done in when it is more than one, a triathlon's course and where each length comes from (or that it is not known), that it is a goal and no race, and the day a goal starts when they said it starts later than this week. */
export function eventBrief(event: Pick<TrainingEvent, "kind" | "triathlon" | "goal" | "from" | "horizon" | "distanceKm" | "target">): { statedDistanceKm?: number; statedTarget?: string; goal?: true; horizon?: true; startsOn?: string; legs?: Modality[]; course?: { distance: string; swimMetres: number; rideKm: number; runKm: number; from: string } | "not known" } {
  const goal = {
    ...(event.distanceKm !== undefined ? { statedDistanceKm: event.distanceKm } : {}),
    ...(event.target ? { statedTarget: event.target } : {}),
    ...(event.goal === true ? { goal: true as const, ...(event.horizon ? { horizon: true as const } : {}), ...(event.from ? { startsOn: event.from } : {}) } : {}),
  };
  if (event.kind !== "triathlon") return goal;
  const legs = [...eventLegs(event)];
  const tri = event.triathlon;
  if (!tri) return { ...goal, legs, course: "not known" };
  return { ...goal, legs, course: { distance: TRI_LABEL[tri.distance], swimMetres: tri.swimM, rideKm: tri.bikeKm, runKm: tri.runKm, from: tri.basis === "stated" ? "stated by the athlete" : "the standard lengths of this distance" } };
}

/** Only the first block ends on this date. Keep it for editing and review, not as a race or deadline. */
export const isOngoingGoal = (event: Pick<TrainingEvent, "goal" | "horizon">) => event.goal === true && event.horizon === true;
export const relevantFrom = (event: TrainingEvent, start: string) => isOngoingGoal(event) || event.date >= start;

export function ongoingGoalBrief(event: TrainingEvent) {
  return { name: eventName(event), kind: event.kind, priority: event.priority, ...eventBrief(event), blockThrough: event.date };
}

/** Older weekly rolls removed a goal from the plan when its first block ended.
 * Restore the stated objective for planning without rewriting past prescriptions. */
export function withOngoingGoals(events: readonly TrainingEvent[], intake: Row, start: string): readonly TrainingEvent[] {
  const missing = eventsFromIntake(intake).filter((goal) => isOngoingGoal(goal) && goal.date < start &&
    !events.some((event) => event.date === goal.date));
  return missing.length ? [...events, ...missing].sort((a, b) => a.date.localeCompare(b.date)) : events;
}

/** The events the plan is built towards: those of priority A or B, a goal among them. The last of them is where the plan ends. */
export const plannedEvents = <T extends Pick<TrainingEvent, "priority">>(events: readonly T[]): T[] => events.filter((event) => event.priority !== "C");
/** The ones of them that are raced, with a race day, a taper before it and a recovery after it. A goal is a date to be ready by, and has none of them. */
export const racedEvents = <T extends Pick<TrainingEvent, "priority" | "goal">>(events: readonly T[]): T[] => plannedEvents(events).filter((event) => event.goal !== true);

/** The last day of a stretch of training of this many weeks, the week it is said in counted as the first: the Sunday that ends the week `weeks` - 1 weeks after this one. */
export const goalDateAfter = (today: string, weeks: number): string => addDaysToYmd(mondayOfYmd(today), weeks * 7 - 1);

/** The first Monday after `day`: the day a stretch that starts after it begins, which is never `day` itself. */
export const mondayAfter = (day: string): string => mondayOfYmd(addDaysToYmd(day, 7));

/** The last day of a stretch of training of this many weeks that starts on the first Monday after `day`, for a goal they said starts after an event or a date. */
export const goalDateFrom = (day: string, weeks: number): string => addDaysToYmd(mondayAfter(day), weeks * 7 - 1);

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const positive = (value: unknown): number | undefined => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined);

/** The distance a triathlon's name says it is, when it says: "Ironman 70.3 Aix" is the half, "Ironman Copenhagen" the full, "Sprint triathlon" the sprint. */
export function triDistanceFromName(name: string): Exclude<TriDistance, "custom"> | undefined {
  if (/super[- ]?sprint/i.test(name)) return "super-sprint";
  if (/70\.3|half[- ]?(iron|distance)|middle[- ]?distance/i.test(name)) return "half";
  if (/140\.6|full[- ]?(iron|distance)|long[- ]?distance/i.test(name)) return "full";
  if (/olympic|standard[- ]distance/i.test(name)) return "olympic";
  if (/sprint/i.test(name)) return "sprint";
  if (/iron ?man/i.test(name)) return "full";
  return undefined;
}

/** The course of a triathlon as an event of the athlete's holds it: the lengths they gave, else the standard lengths of the distance they or its name gave. None when neither gives all three. */
export function triathlonOf(entry: Row, name: string): Triathlon | undefined {
  const given = entry["triDistance"];
  const distance: TriDistance | undefined = TRI_DISTANCES.find((candidate) => candidate === given) ?? triDistanceFromName(name);
  if (!distance) return undefined;
  const standard = distance === "custom" ? undefined : TRI_STANDARD[distance];
  const [swimM, bikeKm, runKm] = [positive(entry["swimM"]), positive(entry["bikeKm"]), positive(entry["runKm"])];
  const course = { swimM: swimM ?? standard?.swimM, bikeKm: bikeKm ?? standard?.bikeKm, runKm: runKm ?? standard?.runKm };
  if (course.swimM === undefined || course.bikeKm === undefined || course.runKm === undefined) return undefined;
  return { distance, swimM: course.swimM, bikeKm: course.bikeKm, runKm: course.runKm, basis: swimM !== undefined || bikeKm !== undefined || runKm !== undefined ? "stated" : "standard" };
}

export function kindOf(entry: Row): EventKind {
  const stated = entry["kind"];
  if (isEventKind(stated)) return stated;
  const name = String(entry["name"] ?? "");
  if (/hyrox/i.test(name)) return "hyrox";
  if (/triathlon|iron ?man|\b70\.3\b|\b140\.6\b|\btri\b(?!-)/i.test(name)) return "triathlon";
  if (/\b(ride|bike|cycl|gravel|sportive|gran ?fondo)/i.test(name)) return "ride";
  return "general";
}

/** The most the athlete has said they can train in a week, in minutes, when they have said it. */
export function maxWeeklyMinutesFromIntake(intake: Row): number | undefined {
  const value = isRow(intake["availability"]) ? intake["availability"]["maxWeeklyMinutes"] : undefined;
  return typeof value === "number" && value > 0 ? value : undefined;
}

/**
 * The events the athlete has reported, in date order. A kind they did not give is read from the name, a priority they did not give is A for
 * the last event and B for the rest, and the time a ride takes is what they said in hours, or its distance at the pace of their own long rides when
 * they have ridden enough of them (`options.rideKmh`), or at DEFAULT_RIDE_KMH.
 */
export function eventsFromIntake(intake: Row, options: { rideKmh?: number } = {}): TrainingEvent[] {
  return eventsWithSources(intake, options).map(({ event }) => event);
}

/** The planning default is not a priority the athlete stated. */
export function eventsWithSources(intake: Row, options: { rideKmh?: number } = {}) {
  const goals = isRow(intake["goals"]) ? intake["goals"] : {};
  const entries = (Array.isArray(goals["events"]) ? goals["events"] : []).filter(isRow).filter((entry) => entry["provenance"] === "reported" && typeof entry["date"] === "string");
  const sorted = [...entries].sort((a, b) => String(a["date"]).localeCompare(String(b["date"])));
  const lastDated = sorted.findLastIndex((entry) => entry["goal"] !== true || entry["horizon"] !== true);
  return sorted.map((entry, index) => {
    const kind = kindOf(entry);
    const statedPriority: EventPriority | undefined = entry.priority === "A" || entry.priority === "B" || entry.priority === "C" ? entry.priority : undefined;
    const priority = statedPriority ?? (index === lastDated || index === sorted.length - 1 ? "A" : "B");
    const hours = entry["expectedHours"];
    const distance = entry["distanceKm"];
    const stated = typeof hours === "number" && hours > 0;
    const kmh = options.rideKmh !== undefined && options.rideKmh > 0 ? options.rideKmh : DEFAULT_RIDE_KMH;
    const minutes = stated ? Math.round(hours * 60) : kind === "ride" && typeof distance === "number" && distance > 0 ? Math.round((distance / kmh) * 60) : undefined;
    const minutesBasis = minutes === undefined ? undefined : stated ? "stated" : options.rideKmh !== undefined && options.rideKmh > 0 ? "rides" : "assumed";
    const triathlon = kind === "triathlon" ? triathlonOf(entry, String(entry["name"] ?? "")) : undefined;
    const from = entry["goal"] === true && typeof entry["from"] === "string" && /^\d{4}-\d{2}-\d{2}$/.test(entry["from"]) && entry["from"] < String(entry["date"]) ? entry["from"] : undefined;
    const name = typeof entry["name"] === "string" ? entry["name"] : undefined;
    const event: TrainingEvent = { id: intakeEventId(entry), date: String(entry["date"]), ...(name !== undefined ? { name } : {}), kind, priority,
      ...(kind !== "triathlon" && typeof distance === "number" && Number.isFinite(distance) && distance > 0 ? { distanceKm: distance } : {}),
      ...(typeof entry.target === "string" && entry.target.trim() ? { target: entry.target.trim() } : {}),
      ...(minutes ? { minutes, minutesBasis } : {}), ...(entry["buildTo"] === "minimum" || entry["buildTo"] === "recommended" ? { buildTo: entry["buildTo"] } : {}), ...(triathlon ? { triathlon } : {}), ...(entry["goal"] === true ? { goal: true as const, ...(entry["horizon"] === true ? { horizon: true as const } : {}) } : {}), ...(from ? { from } : {}) };
    return { event, statedPriority, entry };
  });
}
