import { addDaysISO } from "@hta/domain";
import { garminModality } from "./garmin-modality";
import type { SpecialistBrief } from "./outbound";

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const rowsOf = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRow) : []);
const text = (row: Row, key: string) => (typeof row[key] === "string" ? (row[key] as string) : null);
const num = (row: Row, key: string) => (typeof row[key] === "number" && Number.isFinite(row[key]) ? (row[key] as number) : null);

/** How far back the athlete's riding is read. */
export const RIDING_DAYS = 365;
/** Rides this long or longer are counted as long rides. */
export const LONG_RIDE_MINUTES = 120;
const LONGEST = 3;

export type Ride = { date: string; minutes: number; km: number | null };
export type RidingHistory = {
  asOf: string;
  rides: number;
  /** Rides of at least LONG_RIDE_MINUTES. */
  longRides: number;
  /** The longest rides of the last year, longest first. */
  longest: Ride[];
  /** The middle of the rides' lengths in minutes. */
  typicalMinutes: number | null;
  /** Kilometres an hour over their long rides with a distance, all of them together; null with fewer than MIN_PACE_RIDES, since a pace from one ride says little. */
  longRidePaceKmh: number | null;
};
const MIN_PACE_RIDES = 3;

/** What the athlete's own recorded rides, indoors and out, say about their riding in the last year. Pure; reads a personal export and sends nothing. */
export function ridingFromExport(raw: Row, asOf: string): RidingHistory {
  const from = addDaysISO(asOf, -RIDING_DAYS);
  const rides: Ride[] = [];
  for (const row of rowsOf(raw["garmin_activities"])) {
    if (garminModality(text(row, "sport") ?? "") !== "bike") continue;
    const startedAt = text(row, "started_at");
    const durationS = num(row, "duration_s");
    if (!startedAt || durationS === null || durationS <= 0) continue;
    const date = startedAt.slice(0, 10);
    if (date > asOf || date < from) continue;
    const meters = num(row, "distance_m");
    rides.push({ date, minutes: Math.round(durationS / 60), km: meters !== null && meters > 0 ? Math.round(meters / 100) / 10 : null });
  }
  const measured = rides.filter((ride) => ride.minutes >= LONG_RIDE_MINUTES && ride.km !== null);
  const hours = measured.reduce((sum, ride) => sum + ride.minutes / 60, 0);
  const lengths = rides.map((ride) => ride.minutes).sort((a, b) => a - b);
  const mid = Math.floor(lengths.length / 2);
  return {
    asOf,
    rides: rides.length,
    longRides: rides.filter((ride) => ride.minutes >= LONG_RIDE_MINUTES).length,
    longest: [...rides].sort((a, b) => b.minutes - a.minutes).slice(0, LONGEST),
    typicalMinutes: lengths.length === 0 ? null : lengths.length % 2 ? lengths[mid]! : Math.round((lengths[mid - 1]! + lengths[mid]!) / 2),
    longRidePaceKmh: measured.length >= MIN_PACE_RIDES && hours > 0 ? Math.round((measured.reduce((sum, ride) => sum + ride.km!, 0) / hours) * 10) / 10 : null,
  };
}

/** The riding history added to the training tier of whatever brief the plan already has. */
export function withRiding(brief: SpecialistBrief | undefined, riding: RidingHistory): SpecialistBrief {
  const training = { ...(brief?.training !== null && typeof brief?.training === "object" ? brief.training : {}), riding };
  return { ...(brief ?? { kind: "plan-riding" }), training };
}
