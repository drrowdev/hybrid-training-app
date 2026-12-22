import { addDaysISO } from "@hta/domain";
import { mondayOfYmd } from "../dates";
import { classifyActivity, type WatchRule } from "./garmin-modality";
import { profileTimeZone } from "./effort-facts";
import type { SpecialistBrief } from "./outbound";
import { RIDE_LONG_OF_WEEK } from "./progression-skeleton";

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
  longestOnRecord?: Ride;
  /** The middle of the rides' lengths in minutes. */
  typicalMinutes: number | null;
  /** Kilometres an hour over their long rides with a distance, all of them together; null with fewer than MIN_PACE_RIDES, since a pace from one ride says little. */
  longRidePaceKmh: number | null;
};
const MIN_PACE_RIDES = 3;

/** The athlete's recorded rides between two dates, indoors and out. */
function recordedRides(raw: Row, from: string, asOf: string, rules?: readonly WatchRule[]): Ride[] {
  const rides: Ride[] = [];
  for (const row of rowsOf(raw["garmin_activities"])) {
    const startedAt = text(row, "started_at");
    if (!startedAt || classifyActivity(text(row, "sport") ?? "", startedAt, rules, profileTimeZone(raw), row.garmin_activity_id) !== "bike") continue;
    const durationS = num(row, "duration_s");
    if (!startedAt || durationS === null || durationS <= 0) continue;
    const date = startedAt.slice(0, 10);
    if (date > asOf || date < from) continue;
    const meters = num(row, "distance_m");
    rides.push({ date, minutes: Math.round(durationS / 60), km: meters !== null && meters > 0 ? Math.round(meters / 100) / 10 : null });
  }
  return rides;
}

/** What the athlete's own recorded rides, indoors and out, say about their riding in the last year. Pure; reads a personal export and sends nothing. */
export function ridingFromExport(raw: Row, asOf: string, rules?: readonly WatchRule[]): RidingHistory {
  const all = recordedRides(raw, "0000-01-01", asOf, rules);
  const from = addDaysISO(asOf, -RIDING_DAYS);
  const rides = all.filter(({ date }) => date >= from);
  const longestOnRecord = all.reduce<Ride | undefined>((best, ride) => !best || ride.minutes > best.minutes ? ride : best, undefined);
  const measured = rides.filter((ride) => ride.minutes >= LONG_RIDE_MINUTES && ride.km !== null);
  const hours = measured.reduce((sum, ride) => sum + ride.minutes / 60, 0);
  const lengths = rides.map((ride) => ride.minutes).sort((a, b) => a - b);
  const mid = Math.floor(lengths.length / 2);
  return {
    asOf,
    rides: rides.length,
    longRides: rides.filter((ride) => ride.minutes >= LONG_RIDE_MINUTES).length,
    longest: [...rides].sort((a, b) => b.minutes - a.minutes).slice(0, LONGEST),
    ...(longestOnRecord ? { longestOnRecord } : {}),
    typicalMinutes: lengths.length === 0 ? null : lengths.length % 2 ? lengths[mid]! : Math.round((lengths[mid - 1]! + lengths[mid]!) / 2),
    longRidePaceKmh: measured.length >= MIN_PACE_RIDES && hours > 0 ? Math.round((measured.reduce((sum, ride) => sum + ride.km!, 0) / hours) * 10) / 10 : null,
  };
}

/** The riding history added to the training tier of whatever brief the plan already has. */
export function withRiding(brief: SpecialistBrief | undefined, riding: RidingHistory): SpecialistBrief {
  const training = { ...(brief?.training !== null && typeof brief?.training === "object" ? brief.training : {}), riding };
  return { ...(brief ?? { kind: "plan-riding" }), training };
}

/** Weeks with a long ride that a share needs before it says anything of how the athlete rides; with fewer the default stands. */
export const MIN_LONG_RIDE_WEEKS = 3;
export type LongRideShare = { share: number; basis: "measured" | "assumed"; weeks: number };

/**
 * The most of a week's riding a long ride may be for this athlete. In every week of their recorded rides that has a long ride in it, the share the longest
 * ride was of the week's riding; the middle of those is how they ride. It can only raise the allowance above RIDE_LONG_OF_WEEK, since a week the athlete rode
 * more often than they had to is no reason to ask less of a long one. With fewer than MIN_LONG_RIDE_WEEKS the default stands, and says it is assumed.
 */
export function longRideShareFromExport(raw: Row, asOf: string, rules?: readonly WatchRule[]): LongRideShare {
  const byWeek = new Map<string, number[]>();
  for (const ride of recordedRides(raw, "0000-01-01", asOf, rules)) byWeek.set(mondayOfYmd(ride.date), [...(byWeek.get(mondayOfYmd(ride.date)) ?? []), ride.minutes]);
  const shares = [...byWeek.values()].filter((minutes) => Math.max(...minutes) >= LONG_RIDE_MINUTES).map((minutes) => Math.max(...minutes) / minutes.reduce((sum, value) => sum + value, 0)).sort((a, b) => a - b);
  if (shares.length < MIN_LONG_RIDE_WEEKS) return { share: RIDE_LONG_OF_WEEK, basis: "assumed", weeks: shares.length };
  const mid = Math.floor(shares.length / 2);
  const middle = shares.length % 2 ? shares[mid]! : (shares[mid - 1]! + shares[mid]!) / 2;
  const share = Math.min(1, Math.round(middle * 20) / 20);
  return share > RIDE_LONG_OF_WEEK ? { share, basis: "measured", weeks: shares.length } : { share: RIDE_LONG_OF_WEEK, basis: "assumed", weeks: shares.length };
}