import type { Modality } from "./plan-eval";

/**
 * What an athlete is training towards, as data. An event has a kind, which says what it asks of the body, a priority, which says how
 * much the rest of the plan gives way to it, and a date. The coach is told about events by the athlete; nothing about a particular
 * sport is written into the planning, only into what a kind asks for.
 */
export type EventKind = "general" | "hyrox" | "ride";
export type EventPriority = "A" | "B" | "C";
export type TrainingEvent = {
  date: string;
  name?: string;
  kind: EventKind;
  priority: EventPriority;
  /** How long the event takes the athlete, in minutes: what an endurance event asks them to keep doing. */
  minutes?: number;
  /** Where `minutes` comes from: what the athlete said, their own riding pace, or the pace assumed for want of either. */
  minutesBasis?: "stated" | "rides" | "assumed";
  /** The level of what the coach says the event asks that the athlete has chosen to be built towards. */
  buildTo?: "minimum" | "recommended";
};

/** The training type an event itself is done in, which is what its race day is in the plan. */
export const EVENT_MODALITY: Record<EventKind, Modality> = { general: "hyrox", hyrox: "hyrox", ride: "bike" };

/** The pace a long ride is taken to be ridden at when the athlete has not said and has no long rides to show it, in km an hour. */
export const DEFAULT_RIDE_KMH = 22;

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);

function kindOf(entry: Row): EventKind {
  const stated = entry["kind"];
  if (stated === "general" || stated === "hyrox" || stated === "ride") return stated;
  const name = String(entry["name"] ?? "");
  if (/hyrox/i.test(name)) return "hyrox";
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
  const goals = isRow(intake["goals"]) ? intake["goals"] : {};
  const entries = (Array.isArray(goals["events"]) ? goals["events"] : []).filter(isRow).filter((entry) => entry["provenance"] === "reported" && typeof entry["date"] === "string");
  const sorted = [...entries].sort((a, b) => String(a["date"]).localeCompare(String(b["date"])));
  return sorted.map((entry, index) => {
    const kind = kindOf(entry);
    const priority = entry["priority"] === "A" || entry["priority"] === "B" || entry["priority"] === "C" ? entry["priority"] : index === sorted.length - 1 ? "A" : "B";
    const hours = entry["expectedHours"];
    const distance = entry["distanceKm"];
    const stated = typeof hours === "number" && hours > 0;
    const kmh = options.rideKmh !== undefined && options.rideKmh > 0 ? options.rideKmh : DEFAULT_RIDE_KMH;
    const minutes = stated ? Math.round(hours * 60) : kind === "ride" && typeof distance === "number" && distance > 0 ? Math.round((distance / kmh) * 60) : undefined;
    const minutesBasis = minutes === undefined ? undefined : stated ? "stated" : options.rideKmh !== undefined && options.rideKmh > 0 ? "rides" : "assumed";
    return { date: String(entry["date"]), ...(typeof entry["name"] === "string" ? { name: entry["name"] } : {}), kind, priority, ...(minutes ? { minutes, minutesBasis } : {}), ...(entry["buildTo"] === "minimum" || entry["buildTo"] === "recommended" ? { buildTo: entry["buildTo"] } : {}) };
  });
}
