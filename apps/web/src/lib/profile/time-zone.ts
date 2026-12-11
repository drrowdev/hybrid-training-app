/**
 * The athlete's time zone: what is accepted as one, the list the control offers, and which zone it starts on.
 * Every day boundary in the app (today, this week, a workout's day) is the day in this zone, so a wrong one moves them all.
 */

/** What a profile holds until the athlete sets it. */
export const DEFAULT_TIME_ZONE = "UTC";

/** The shape of a zone's name (`Europe/Helsinki`, `UTC`): offsets such as `+02:00` are accepted by `Intl` but are not names the database reads the same way. */
const NAME = /^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)*$/;

/** True for a zone name the platform knows: anything `Intl.DateTimeFormat` throws on is not one. */
export function isTimeZone(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 64 || !NAME.test(value)) return false;
  try {
    new Intl.DateTimeFormat(undefined, { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** The zones to choose from, sorted: those the platform lists, `UTC`, and the one already stored when it is none of them. */
export function timeZoneOptions(current: string, supported?: readonly string[]): string[] {
  const listed = supported ?? (typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : []);
  return [...new Set([DEFAULT_TIME_ZONE, ...listed, ...(isTimeZone(current) ? [current] : [])])].sort((a, b) => a.localeCompare(b));
}

/**
 * The zone the control starts on: the stored one, except that a profile still on the default starts on the zone the browser reports, when that is a different one.
 * Nothing is saved by this; the athlete presses Save.
 */
export function startingTimeZone(stored: string, browser: string | null): string {
  return stored === DEFAULT_TIME_ZONE && browser !== null && browser !== DEFAULT_TIME_ZONE && isTimeZone(browser) ? browser : stored;
}
