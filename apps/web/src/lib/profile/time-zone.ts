/**
 * The athlete's time zone: what is accepted as one, and when the profile moves to the computer's.
 * Every day boundary in the app (today, this week, a workout's day) is the day in this zone, so a wrong one moves them all.
 */

/** What a profile holds until the app has seen the computer's zone. */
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

/** The zone the profile should move to so that it follows the computer: the computer's, when it reports one the platform knows and the profile is on another; otherwise null. */
export function zoneToFollow(stored: string, computer: string | null): string | null {
  return computer !== null && computer !== stored && isTimeZone(computer) ? computer : null;
}
